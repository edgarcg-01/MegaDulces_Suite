import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import { normalizarSucursal, reservarFolioKepler, urlDeServidor, valorDeEnv, type Env, type Resolucion } from '@megadulces/platform-core';

import { clonarFila, setDe } from '../shared/kepler-filas';
import { columnasKdc126, periodoSinAbrir, tablaCuentasDe } from '../shared/kepler-contable';
import { esSuDeposito } from '../bank/comisiones-kepler/comisiones-kepler.armador';
import { TOLERANCIA_CANDADO, diceTarjeta, sumaQueLoCobra } from '../bank/depositos-terminal/detector';
import { planDeCancelacion, referenciaDeCancelacion, type CobroDeTiendaVivo } from '../bank/depositos-terminal/cancelar-duplicado';
import type { ReasignacionCorte } from '../bank/depositos-terminal/reasignar-corte-de-mas';
import { planCancelacionSinTimbre, referenciaSinTimbre, type CobroSinTimbreVivo } from './cancelar-cobro-sin-timbre';
import {
  CAPTURISTA_SUITE, POLIZA_INGRESOS, SERIE_COBRO, SERIE_CORTE, TIPO_COBRO, TIPO_COBRO_TERMINAL, TIPO_CORTE,
  armarCobro, referenciaDeCobroTerminal, tablaDePoliza, type FacturaDelCobro, type PlanCobro,
} from './cobro.armador';

/**
 * `[CC.33]` **Escribe un COBRO `U-A-7` en el Kepler de la sucursal, desde la pantalla.**
 * `[CB.103]` **Y el cobro de la venta con tarjeta (`U-A-5`), desde el depósito del banco** (`entregarTerminal`).
 *
 * Es la versión de producto del guion `ops/prod/ensayo-cobro-kepler/insertar-cobro.ts`, que el 2026-11-27 escribió
 * el cobro `06/U-A-7/0000900` de verdad: la factura `8-1-0001446` pasó de $15,539.63 a cero y el cliente bajó
 * exactamente ese importe. Aquí vive lo mismo, con interruptor, idempotencia y verificación del efecto.
 *
 * ── ⛔⛔ Lo que NO hace, y hay que decirlo en cada pantalla que lo use ───────────────────────────────────────────
 * **NO TIMBRA.** El complemento de pago lo emite el programa `FE4Cobro` de Kepler llamando al PAC (`SMARTERWEB`)
 * con el CSD; escribir las tablas **no lo dispara** (`CC.26`, medido). El `U-A-7` nace **sin complemento**, igual que
 * los 6 que el propio Kepler dejó así en Canindo el 22 y 23 de septiembre (`CC.32`). Mientras no se cierre el
 * timbre por el camino de Kepler, **queda una obligación fiscal abierta** — por eso el resultado la DECLARA en vez
 * de devolver un «listo» que no es cierto. El `U-A-5` no lleva CFDI (0 de 695 en noviembre, `[CB.101.3]`).
 *
 * ── Lo que escribe, medido sobre cobros reales ─────────────────────────────────────────────────────────────────
 * | `kdm1` | el documento `U-A-<tipo>-01-<folio>` |
 * | `kdue` | UN renglón de abono en la cartera |
 * | `kdm5` | una aplicación por documento (factura o corte) |
 * | `kdc2AAMM` | ⭐ la póliza `I`: un abono a `115` por documento (renglones 1…n) y el cargo a `102` (n+1) |
 * | `kdc126` | ⭐ `[CC.36]` lo que esa póliza suma a la `102` y la `115`, en los dos juegos del mes |
 *
 * ── `[CB.103]` Lo que cambió para los DOS tipos al generalizarlo ────────────────────────────────────────────────
 *  - `[CC.37]` un abono `115` por documento, en el orden de `kdm5`, con su `c7` (referencia o folio) y su `c23`;
 *    `c9 = c5` y el renglón (`c10`) de cada uno: todo lo decide el armador, el escritor ya no clona esos campos.
 *  - `[CC.36]` el escritor suma `kdc126` (Kepler no tiene disparadores: si no lo suma, nadie lo hace).
 *  - La póliza base se toma de la tabla del mes de la PLANTILLA (si no, del mes del cobro): el cobro anterior del
 *    cliente puede ser de otro mes, y buscarla en la del cobro la dejaba sin renglones.
 *  - Antes de confirmar se comprueba que nadie más tomó el número de póliza (es MAX+1 del mes, como el traspaso).
 *  - El documento al que se aplica tiene que estar vivo (`c43` ≠ `C`).
 *  - `kdm1.c68` es el día de CAPTURA (hoy), no el del depósito; y un cobro de otro año se niega (`kdc126` es del año).
 *  - Si el COMMIT falla, no se sabe si llegó: se rechaza como reintentable, y el reintento lo encuentra por su
 *    referencia (`kdm1.c11`) en vez de escribirlo dos veces.
 */

/** Lo que la pantalla pide escribir. Los saldos NO vienen de ella: se releen de Kepler. */
export interface EntregaCobro {
  sucursal: string;
  cliente: string;
  /** La llave de idempotencia de la Suite (`kdm1.c11`, `varchar(20)`). */
  referencia: string;
  /** ⭐ La fecha del DEPÓSITO (`YYYY-MM-DD`). */
  fecha: string;
  facturas: { tipo: number; serie: number; folio: string; monto: number }[];
}

/**
 * `[CB.103]` Un depósito de terminal con su día de venta probado (`[CB.102]`, `CobroProbado`) y su reparto entre los
 * cortes de ese día. La referencia del cobro se deriva del renglón del banco (`referenciaDeCobroTerminal`).
 */
export interface EntregaCobroTerminal {
  sucursal: string;
  /** El renglón del banco. `cuenta` es la de tesorería tal como Kepler la guarda en `kdm1.c45` del cobro. */
  deposito: { id: string; cuenta: string; fecha: string; importe: number };
  /** `YYYY-MM-DD`: el día de venta que probaron juntos el banco y el arqueo. */
  diaVenta: string;
  /** Los cortes `U-D-23-1` a los que se aplica: su folio, su referencia («Caja k-f») y cuánto. */
  aplicaciones: readonly { corte: string; referencia: string; importe: number }[];
  /**
   * `[CB.103.2]` Los otros depósitos de terminal de la MISMA cuenta y sucursal a ±3 días: con ellos el candado sumado ve
   * el `U-A-5` que la tienda tecleó por la suma de varios (`sumaQueLoCobra`). Vacío = no hay con quién sumar.
   */
  vecinos: readonly { id: string; fecha: string; importe: number }[];
}

export interface KeplerCobroEscrito {
  sucursal: string;
  folio: string;
  caja: string;
  poliza: number;
  tablaPoliza: string;
  facturas: number;
  total: number;
  /** El saldo de cada documento ANTES y DESPUÉS, dentro de la transacción. */
  saldos: { factura: string; antes: number; aplicado: number; despues: number }[];
  /** ⛔ Siempre `false` al escribir: el timbre es un acto del programa de Kepler. */
  timbrado: false;
}

export type ResultadoCobroKepler =
  | { estado: 'escrito'; ya_estaba?: boolean; kepler: KeplerCobroEscrito }
  | { estado: 'apagado'; motivo: string }
  | { estado: 'rechazado'; motivo: string; reintentable: boolean };

/**
 * `[CB.103]` El resultado del cobro de terminal. `cede` es la regla del anexo DT §2.3: si la tienda ya cobró este
 * depósito (solo o sumado con otros), o ya aplicó al corte un cobro que rotuló «tarjeta», la Suite no escribe — el hecho
 * capturado gana. El motivo dice cuál de las tres vio y con qué folio.
 */
export type ResultadoCobroTerminalKepler =
  | { estado: 'escrito'; kepler: KeplerCobroEscrito; referencia: string }
  | { estado: 'ya_estaba'; folio: string; referencia: string }
  | { estado: 'cede'; motivo: string; folio: string }
  | { estado: 'apagado'; motivo: string }
  | { estado: 'rechazado'; motivo: string; reintentable: boolean };

/** Lo que `confirmar` pasa de las temporales a Kepler. Aparte, para que un ensayo lo revise en su lugar. */
export interface EscrituraCobroKepler {
  sucursal: string;
  tipo: typeof TIPO_COBRO | typeof TIPO_COBRO_TERMINAL;
  folio: string;
  /** La llave del contador en `sqliov` que avanzó la reserva del folio. */
  contador: string;
  poliza: number;
  /** De dónde salieron los renglones base de la póliza (la tabla del mes de la plantilla, o la del cobro). */
  tablaBase: string;
  /** El documento que se clonó. */
  plantilla: string;
  referencia: string;
  plan: PlanCobro;
  facturas: FacturaDelCobro[];
}

/** `[CC.33]` El interruptor de proceso: apagado salvo que diga exactamente `encendida`. */
export function escrituraDeCobroEncendida(env: Readonly<Record<string, string | undefined>>): boolean {
  return (env['KEPLER_COBRO_ESCRITURA'] ?? '').trim() === 'encendida';
}

/**
 * `[CB.103]` El interruptor del cobro de terminal, **por sucursal**: `KEPLER_COBRO_TERMINAL_ESCRITURA_<NN>=encendida`.
 * ⛔ Sin default: nace apagado en las nueve, y se enciende una por una (el canario es una sucursal).
 */
export function escrituraDeCobroTerminalEncendida(sucursal: string, env: Env): Resolucion<string> {
  const n = normalizarSucursal(sucursal);
  if (!n.ok) return n;
  const k = `KEPLER_COBRO_TERMINAL_ESCRITURA_${n.valor}`;
  return valorDeEnv(env, k) === 'encendida'
    ? { ok: true, valor: n.valor }
    : { ok: false, motivo: `${k} no está «encendida»: el cobro de terminal de la ${n.valor} nace apagado` };
}

/**
 * `[CB.103.5]` El interruptor del cancelador del duplicado de la tienda, **por sucursal**:
 * `KEPLER_COBRO_TERMINAL_CANCELAR_<NN>=encendida`. Aparte del de escribir: cancelar el documento de una persona se
 * enciende después de su ensayo con `ROLLBACK`, y se puede apagar sin dejar de escribir.
 */
export function cancelacionDeDuplicadoEncendida(sucursal: string, env: Env): Resolucion<string> {
  const n = normalizarSucursal(sucursal);
  if (!n.ok) return n;
  const k = `KEPLER_COBRO_TERMINAL_CANCELAR_${n.valor}`;
  return valorDeEnv(env, k) === 'encendida'
    ? { ok: true, valor: n.valor }
    : { ok: false, motivo: `${k} no está «encendida»: el cancelador del duplicado de la ${n.valor} nace apagado` };
}

/**
 * `[CB.102.3]` El interruptor de la regla de calendario del detector, **por sucursal**:
 * `KEPLER_COBRO_TERMINAL_CALENDARIO_<NN>=encendida`. Apagada, el día sólo se prueba por combinación. Nace apagada en
 * todas; la 06 se queda apagada hasta medir por qué ahí falla (6 de las 7 fallas medidas).
 */
export function calendarioDeTerminalEncendido(sucursal: string, env: Env): Resolucion<string> {
  const n = normalizarSucursal(sucursal);
  if (!n.ok) return n;
  const k = `KEPLER_COBRO_TERMINAL_CALENDARIO_${n.valor}`;
  return valorDeEnv(env, k) === 'encendida'
    ? { ok: true, valor: n.valor }
    : { ok: false, motivo: `${k} no está «encendida»: la regla de calendario de la ${n.valor} nace apagada` };
}

/** `[CB.103.5]` Cancelar el `U-A-5` que la tienda tecleó de un depósito que la Suite ya cobró. */
export interface CancelacionDuplicado {
  sucursal: string;
  folioTienda: string;
  folioSuite: string;
  importeDeposito: number;
  /** Los folios de los cortes del día de venta: el cobro de la tienda tiene que estar aplicado sólo a ellos. */
  cortesDelDia: readonly string[];
}

/**
 * `[CB.103.7]` El interruptor del reasignador del corte cobrado de más, **por sucursal**:
 * `KEPLER_COBRO_TERMINAL_REASIGNAR_<NN>=encendida`. Aparte de escribir y de cancelar: mover el dinero de un documento
 * que tecleó una persona se enciende después de su ensayo con `ROLLBACK`, y se apaga sin tocar lo demás.
 */
export function reasignacionDeCorteEncendida(sucursal: string, env: Env): Resolucion<string> {
  const n = normalizarSucursal(sucursal);
  if (!n.ok) return n;
  const k = `KEPLER_COBRO_TERMINAL_REASIGNAR_${n.valor}`;
  return valorDeEnv(env, k) === 'encendida'
    ? { ok: true, valor: n.valor }
    : { ok: false, motivo: `${k} no está «encendida»: el reasignador del corte cobrado de más de la ${n.valor} nace apagado` };
}

export type ResultadoReasignacionKepler =
  | {
    estado: 'reasignado'; poliza: number; tabla: string;
    desde: { corte: string; antes: number; despues: number }; hacia: { corte: string; antes: number; despues: number };
  }
  | { estado: 'apagado'; motivo: string }
  | { estado: 'rechazado'; motivo: string; reintentable: boolean };

/** `[CC.38]` Cancelar un cobro `U-A-7` de la Suite que Kepler no pudo timbrar. */
export interface CancelacionSinTimbre {
  sucursal: string;
  folio: string;
  /** La referencia con que la Suite lo escribió (`kdm1.c11`): sin ella, no se toca. */
  referencia: string;
}

export type ResultadoCancelacionSinTimbre =
  | { estado: 'cancelado'; folio: string; poliza: number; tabla: string; documentos: { documento: string; antes: number; despues: number }[] }
  | { estado: 'ya_estaba'; folio: string }
  | { estado: 'apagado'; motivo: string }
  | { estado: 'rechazado'; motivo: string; reintentable: boolean };

export type ResultadoCancelacionKepler =
  | { estado: 'cancelado'; folio: string; poliza: number; tabla: string; cortes: { folio: string; antes: number; despues: number }[] }
  | { estado: 'ya_estaba'; folio: string }
  | { estado: 'apagado'; motivo: string }
  | { estado: 'rechazado'; motivo: string; reintentable: boolean };

/**
 * ⭐ El saldo de un documento se DERIVA: Kepler no lo guarda. Es el importe menos la suma de sus aplicaciones.
 * Misma fórmula que el Ajuste Abono y que el guion con el que se escribió `0000900`. `[CB.103]` Trae además su
 * referencia (la del corte va a `kdm5.c14`) y su estatus (no se cobra un documento cancelado).
 */
const SALDO_SQL = `
  SELECT round(k.c16::numeric, 2) AS importe,
         round(k.c16::numeric - coalesce((SELECT sum(m.c12::numeric) FROM md.kdm5 m
            WHERE m.c1 = k.c1 AND m.c8 = 'D' AND m.c9 = k.c4 AND m.c10 = k.c5 AND btrim(m.c11) = btrim(k.c6)), 0), 2) AS saldo,
         btrim(coalesce(k.c11, '')) AS referencia, btrim(coalesce(k.c43, '')) AS estatus
    FROM md.kdm1 k
   WHERE k.c1 = $1 AND k.c2 = 'U' AND k.c3 = 'D' AND k.c4 = $2::numeric AND k.c5 = $3::numeric AND btrim(k.c6) = $4`;

/**
 * ⛔⛔ La plantilla del `U-A-7` es el cobro ANTERIOR DEL MISMO CLIENTE, y de ahí sale la caja (`kdm1.c12`), que **no
 * se adivina**: es un código por sucursal. Si el cliente no tiene uno, este adaptador se niega.
 */
const PLANTILLA_SQL = `
  SELECT btrim(c6) AS folio, btrim(coalesce(c12, '')) AS caja, to_char(c9, 'YYYY-MM-DD') AS fecha FROM md.kdm1
   WHERE c1 = $1 AND c2 = 'U' AND c3 = 'A' AND c4 = $2::numeric AND c5 = $3::numeric
     AND btrim(c10) = $4 AND btrim(coalesce(c43, '')) <> 'C'
   ORDER BY c9 DESC LIMIT 1`;

/**
 * `[CB.103]` La plantilla del `U-A-5`: el cobro de terminal anterior **de la misma cuenta** (`c45`), aplicado a un corte,
 * no cancelado y **capturado por una persona** (no por la Suite: lo que se clona es lo que el programa de Kepler
 * aceptó). De ella salen la caja (`c12`) y el cliente (`c10`): una sola caja y una sola cuenta por terminal en las 10.
 * ⭐ La última **capturada** (folio), no la de fecha más alta: la cuenta de la 04 tiene un `U-A-5` fechado el 13 de
 * diciembre, tecleado el 6 (medido 2026-12-06); por fecha, ése sería la plantilla.
 */
const PLANTILLA_TERMINAL_SQL = `
  SELECT btrim(k.c6) AS folio, btrim(coalesce(k.c12, '')) AS caja, btrim(k.c10) AS cliente,
         btrim(k.c45) AS cuenta, to_char(k.c9, 'YYYY-MM-DD') AS fecha
    FROM md.kdm1 k
   WHERE k.c1 = $1 AND k.c2 = 'U' AND k.c3 = 'A' AND k.c4 = $2::numeric AND k.c5 = $3::numeric
     AND btrim(k.c45) = $4 AND btrim(coalesce(k.c43, '')) <> 'C' AND btrim(coalesce(k.c67, '')) <> $5
     AND EXISTS (SELECT 1 FROM md.kdm5 m WHERE m.c1 = k.c1 AND m.c2 = k.c2 AND m.c3 = k.c3 AND m.c4 = k.c4
                    AND m.c5 = k.c5 AND m.c6 = k.c6 AND m.c8 = 'D' AND m.c9 = $6::numeric)
   ORDER BY k.c6 DESC LIMIT 1`;

const YA_ESCRITO_SQL = `
  SELECT btrim(c6) AS folio FROM md.kdm1
   WHERE c1 = $1 AND c2 = 'U' AND c3 = 'A' AND c4 = $2::numeric AND btrim(c11) = $3`;

/**
 * `[CB.103]` El candado del escritor, en el Kepler VIVO: los `U-A-5` de la misma cuenta en ±7 días. Se decide con el
 * predicado del detector y su tolerancia (`esSuDeposito`, `TOLERANCIA_CANDADO`: $1, ±7 días), así que ve también lo que
 * la tienda tecleó DESPUÉS de que corrió el detector, y lo que la propia Suite escribió.
 */
const CANDADO_SQL = `
  SELECT btrim(c6) AS folio, to_char(c9, 'YYYY-MM-DD') AS fecha, round(c16::numeric, 2) AS importe
    FROM md.kdm1
   WHERE c1 = $1 AND c2 = 'U' AND c3 = 'A' AND c4 = $2::numeric AND btrim(c45) = $3 AND btrim(coalesce(c43, '')) <> 'C'
     AND c9::date BETWEEN $4::date - $5::int AND $4::date + $5::int`;

/**
 * `[CB.103]` Los `U-A-5` vivos que la TIENDA (no la Suite) aplicó a este corte, de cualquier cuenta, con su referencia.
 * `[CB.103.2]` Sólo cede el que la tienda rotuló «tarjeta» (`diceTarjeta`, la misma regla del detector): el efectivo,
 * la Practicaja y las transferencias que sigue tecleando al corte no son la tarjeta. Antes cedía ante cualquiera, y con
 * DDT1 habría detenido 52 de 54 días de noviembre.
 */
const COBROS_DE_LA_TIENDA_AL_CORTE_SQL = `
  SELECT btrim(k.c6) AS folio, btrim(coalesce(k.c11, '')) AS referencia, round(k.c16::numeric, 2) AS importe
    FROM md.kdm5 m
    JOIN md.kdm1 k ON k.c1 = m.c1 AND k.c2 = m.c2 AND k.c3 = m.c3 AND k.c4 = m.c4 AND k.c5 = m.c5 AND k.c6 = m.c6
   WHERE m.c1 = $1 AND m.c2 = 'U' AND m.c3 = 'A' AND m.c4 = $2::numeric AND m.c8 = 'D' AND m.c9 = $3::numeric
     AND m.c10 = $4::numeric AND btrim(m.c11) = $5
     AND btrim(coalesce(k.c43, '')) <> 'C' AND btrim(coalesce(k.c67, '')) <> $6
   ORDER BY k.c6`;

const NOMBRE_SQL = `SELECT btrim(coalesce(c3, '')) AS nombre, btrim(coalesce(c10, '')) AS rfc FROM md.kdud WHERE btrim(c2) = $1 LIMIT 1`;

/**
 * `[CC.35]` La ficha de CFDI anterior **del mismo cliente**, que es la plantilla de la quinta tabla.
 *
 * ⛔⛔ Del mismo cliente y de nadie más: ahí viven su RFC, su nombre y su régimen fiscal, y **esos datos no
 * se inventan ni se traen de otro**. Se llega a ella por el cobro al que pertenece (`c13` = folio del cobro),
 * porque `kdfe33m1` no guarda la clave del cliente.
 */
const FICHA_PREVIA_SQL = `
  SELECT btrim(f.c13) AS folio, btrim(coalesce(f.c34, '')) AS rfc
    FROM md.kdfe33m1 f
    JOIN md.kdm1 k ON k.c1 = f.c1 AND k.c2 = 'U' AND k.c3 = 'A' AND k.c4 = 7
                  AND btrim(k.c6) = btrim(f.c13)
   WHERE f.c1 = $1 AND btrim(f.c9) = 'U' AND btrim(f.c10) = 'A' AND btrim(f.c11::text) = '7'
     AND btrim(k.c10) = $2
   ORDER BY f.c7 DESC LIMIT 1`;

/** `kdc2AAMM`: sólo eso se interpola en el SQL. */
const TABLA_POLIZA = /^kdc2[0-9]{4}$/;

/**
 * Un fallo de red, de candado o de carrera (otro tomó el folio o el número de póliza) se puede reintentar; uno de
 * reglas, no. `COMMIT en duda` también: el reintento encuentra lo escrito por la referencia.
 */
const REINTENTABLE = /timeout|ECONNRESET|ECONNREFUSED|terminating connection|deadlock|could not obtain lock|lock timeout|duplicate key|tomó el número de póliza|COMMIT en duda/i;

type Escrito = { ok: true; kepler: KeplerCobroEscrito } | { ok: false; motivo: string; reintentable: boolean; /** `[PGP.267]` El periodo no está abierto: no gasta intentos. */ apagado?: true };

@Injectable()
export class KeplerCobroSinkAdapter implements OnModuleDestroy {
  private readonly logger = new Logger(KeplerCobroSinkAdapter.name);
  private readonly pools = new Map<string, Pool>();

  /** Las variables de entorno en un método, no en el constructor (el caso de #414). */
  protected get env(): Env { return process.env; }
  /** `HH:MM` en México, como lo guarda `kdm1.c69`. */
  protected get ahora(): string {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit', hour12: false,
    }).format(new Date());
  }
  /** `YYYY-MM-DD` en México: el día de captura (`kdm1.c68`). */
  protected get hoy(): string {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());
  }

  private poolDe(url: string): Pool {
    let p = this.pools.get(url);
    if (!p) {
      p = new Pool({ connectionString: url, max: 2, connectionTimeoutMillis: 8000, statement_timeout: 30000 });
      this.pools.set(url, p);
    }
    return p;
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all([...this.pools.values()].map((p) => p.end().catch(() => undefined)));
  }

  /** `[CB.103]` ¿Está encendido y configurado el cobro de terminal en esa sucursal? Para decirlo sin intentar escribir. */
  configuracionTerminal(sucursal: string): { encendida: boolean; motivos: string[] } {
    const motivos: string[] = [];
    const on = escrituraDeCobroTerminalEncendida(sucursal, this.env);
    if (!on.ok) motivos.push(on.motivo);
    const srv = urlDeServidor(sucursal, this.env);
    if (!srv.ok) motivos.push(srv.motivo);
    return { encendida: !motivos.length, motivos };
  }

  /**
   * `[CB.103.1]` Las sucursales con el cobro de terminal encendido Y configurado (con su URL). La pasada la pregunta
   * antes de leer nada: con las nueve apagadas no toca la base.
   */
  sucursalesTerminalEncendidas(): string[] {
    const out = new Set<string>();
    for (const k of Object.keys(this.env)) {
      const m = /^KEPLER_COBRO_TERMINAL_ESCRITURA_(\d{2})$/.exec(k);
      if (m && this.configuracionTerminal(m[1]).encendida) out.add(m[1]);
    }
    return [...out].sort();
  }

  private async saldoDe(c: PoolClient, sucursal: string, f: { tipo: number; serie: number; folio: string }) {
    const r = await c.query(SALDO_SQL, [sucursal, f.tipo, f.serie, f.folio]);
    if (r.rowCount !== 1) return null;
    const x = r.rows[0];
    return { importe: Number(x.importe), saldo: Number(x.saldo), referencia: String(x.referencia), estatus: String(x.estatus) };
  }

  /**
   * El único paso que ESCRIBE. Aparte, para que un ensayo corra todo el SQL real y termine en ROLLBACK (en `cerrar`).
   * ⭐ Antes de confirmar comprueba: que nadie más tomó el número de póliza, que cada documento bajó **exactamente lo
   * aplicado** (no que quedó en cero: un cobro puede ser parcial), que **la póliza cuadra** y que `kdc126` tiene UNA
   * fila por cuenta.
   */
  protected async confirmar(c: PoolClient, w: EscrituraCobroKepler): Promise<KeplerCobroEscrito['saldos']> {
    const { plan } = w;
    const t = plan.tablaPoliza;
    if (!TABLA_POLIZA.test(t)) throw new Error(`Tabla de pólizas inválida: ${t}`);
    const pares: [string, string][] = [
      ['kdm1', '_kdm1'], ['kdue', '_kdue'], ['kdm5', '_kdm5'], [t, '_pol'], ...(plan.cfdi ? [['kdfe33m1', '_kdfe33m1'] as [string, string]] : []),
    ];
    for (const [destino, origen] of pares) {
      const r = await c.query(`INSERT INTO md.${destino} SELECT * FROM ${origen}`);
      if (!r.rowCount) throw new Error(`El INSERT en md.${destino} no tocó ninguna fila`);
    }

    // ⛔⛔ El control que impide falsificar: la ficha que acabamos de escribir NO puede traer folio fiscal
    //    ni sellos. Si trae alguno, es que la plantilla los filtró y la transacción se cae aquí.
    if (plan.cfdi) {
      const f = (await c.query(
        `SELECT btrim(coalesce(c54, '')) AS uuid, btrim(coalesce(c46, '')) AS sello, btrim(coalesce(c15, '')) AS version
           FROM md.kdfe33m1 WHERE c1 = $1 AND btrim(c13) = $2 AND btrim(c25) = 'P'`, [w.sucursal, w.folio])).rows[0];
      if (!f) throw new Error('La ficha de CFDI no quedó escrita');
      if (f.uuid || f.sello) throw new Error(`La ficha del cobro ${w.folio} salió con folio fiscal o sello: eso lo pone el PAC, no la Suite`);
      if (f.version !== '4.0') throw new Error(`La ficha del cobro ${w.folio} quedó con versión «${f.version}» y Kepler exige 4.0`);
    }

    // El número de póliza se leyó como MAX+1 del mes: si otro documento lo tomó mientras tanto, no se escribe.
    const ajenas = Number((await c.query(
      `SELECT count(*)::int AS n FROM md.${t}
        WHERE c8 = $1 AND c1 = $2
          AND NOT (btrim(c15) = 'U' AND btrim(c16) = 'A' AND btrim(c17::text) = $3 AND btrim(c19) = $4)`,
      [POLIZA_INGRESOS, w.poliza, String(w.tipo), w.folio])).rows[0].n);
    if (ajenas) throw new Error(`Otro documento tomó el número de póliza ${POLIZA_INGRESOS} ${w.poliza} en ${t}`);

    const saldos: KeplerCobroEscrito['saldos'] = [];
    for (const f of w.facturas) {
      const id = `${f.tipo}-${f.serie}-${f.folio}`;
      const s = await this.saldoDe(c, w.sucursal, f);
      if (!s) throw new Error(`El documento ${id} dejó de existir en Kepler a mitad del cobro`);
      const esperado = Math.round((f.saldo - f.monto) * 100) / 100;
      if (Math.abs(s.saldo - esperado) > 0.005) {
        throw new Error(
          `El documento ${id} quedó debiendo ${s.saldo.toFixed(2)} y debía quedar en ${esperado.toFixed(2)}: algo más se movió`,
        );
      }
      saldos.push({ factura: id, antes: f.saldo, aplicado: f.monto, despues: s.saldo });
    }

    const cuadre = (await c.query(
      `SELECT round(sum(c5::numeric) FILTER (WHERE c4 = 'C'), 2) AS cargo,
              round(sum(c5::numeric) FILTER (WHERE c4 = 'A'), 2) AS abono
         FROM md.${t}
        WHERE c1 = $1 AND c8 = $2 AND btrim(c15) = 'U' AND btrim(c16) = 'A' AND btrim(c17::text) = $3 AND btrim(c19) = $4`,
      [w.poliza, POLIZA_INGRESOS, String(w.tipo), w.folio])).rows[0];
    if (cuadre?.cargo == null || String(cuadre.cargo) !== String(cuadre.abono)) {
      throw new Error(`La póliza no cuadra: cargo ${cuadre?.cargo} contra abono ${cuadre?.abono}`);
    }

    // `[CC.36]` Lo que la póliza suma a kdc126, en los dos juegos del mes. Una fila por cuenta, o no se escribe.
    const tablaCuentas = tablaCuentasDe(t);
    const k = columnasKdc126(plan.kdc126.mes);
    for (const m of plan.kdc126.movimientos) {
      const r = await c.query(
        `UPDATE md.${tablaCuentas} SET ${k.cargo[0]} = ${k.cargo[0]} + $1, ${k.cargo[1]} = ${k.cargo[1]} + $1,
                              ${k.abono[0]} = ${k.abono[0]} + $2, ${k.abono[1]} = ${k.abono[1]} + $2
          WHERE btrim(c1) = $3`, [m.cargo, m.abono, m.cuenta]);
      if (r.rowCount !== 1) throw new Error(`El acumulado de la cuenta ${m.cuenta} (${tablaCuentas}) trae ${r.rowCount} filas en ${w.sucursal}: se esperaba una`);
    }

    try {
      await this.cerrar(c);
    } catch (err) {
      throw new Error(`COMMIT en duda: ${(err as Error).message}`);
    }
    return saldos;
  }

  /**
   * El último acto. Aparte **para que un ensayo pueda correr TODO el SQL de producción y terminar en
   * `ROLLBACK` aquí**: así lo que se prueba contra el Kepler vivo es este código, no una copia suya.
   */
  protected async cerrar(c: PoolClient): Promise<void> {
    await c.query('COMMIT');
  }

  /**
   * El tramo común de los dos cobros, de `BEGIN` a `confirmar`: clona la plantilla (documento, cartera, aplicación y
   * los renglones base de la póliza), reserva el folio del contador de Kepler y le pisa lo que decidió el armador.
   */
  private async escribir(c: PoolClient, x: {
    sucursal: string; plantilla: { folio: string; fecha: string }; referencia: string;
    plan: PlanCobro; facturas: FacturaDelCobro[]; fichaPrevia?: string;
  }): Promise<Escrito> {
    const { plan } = x;
    const tipo = plan.tipo;
    if (!TABLA_POLIZA.test(plan.tablaPoliza)) return { ok: false, motivo: `Tabla de pólizas inválida: ${plan.tablaPoliza}`, reintentable: false };
    const no = async (motivo: string, reintentable = false): Promise<Escrito> => {
      await c.query('ROLLBACK');
      return { ok: false, motivo, reintentable };
    };

    await c.query('BEGIN');
    await c.query(`SET LOCAL lock_timeout = '5s'`);
    // `[PGP.267]` Antes de tocar nada: en enero Kepler estrena la póliza del mes y el acumulado del año.
    const sinAbrir = await periodoSinAbrir(c, x.sucursal, plan.tablaPoliza);
    if (sinAbrir) { await c.query('ROLLBACK'); return { ok: false, motivo: sinAbrir, reintentable: true, apagado: true }; }

    // ⛔ `clonarFila` INSERTA y después pisa: clonar directo a `md.kdm1` chocaría con su llave. Se arma en
    //    temporales sin llave y se vuelca al final — patrón de la casa.
    const plantilla = async (t: string, filtro: string, params: unknown[]): Promise<number> => {
      await c.query(`CREATE TEMP TABLE _${t}0 ON COMMIT DROP AS SELECT * FROM md.${t} WHERE ${filtro}`, params);
      await c.query(`CREATE TEMP TABLE _${t} ON COMMIT DROP AS SELECT * FROM md.${t} WHERE false`);
      return Number((await c.query(`SELECT count(*)::int AS n FROM _${t}0`)).rows[0].n);
    };
    const base = x.plantilla.folio;
    const llave = [x.sucursal, tipo, SERIE_COBRO, base];
    const nH = await plantilla('kdm1', `c1 = $1 AND c2 = 'U' AND c3 = 'A' AND c4 = $2::numeric AND c5 = $3::numeric AND btrim(c6) = $4`, llave);
    const nE = await plantilla('kdue', `c1 = $1 AND c3 = 'A' AND c4 = $2::numeric AND c5 = $3::numeric AND btrim(c6) = $4`, llave);
    const nM = await plantilla('kdm5', `c1 = $1 AND c2 = 'U' AND c3 = 'A' AND c4 = $2::numeric AND c5 = $3::numeric AND btrim(c6) = $4 LIMIT 1`, llave);
    if (nH !== 1 || nE !== 1 || nM !== 1) {
      return no(`La plantilla U-A-${tipo} ${x.sucursal}/${base} está incompleta (kdm1 ${nH} · kdue ${nE} · kdm5 ${nM}): no se inventan sus columnas.`);
    }

    // ── Los renglones base de la póliza: UNO por cuenta (la `102` y la `115`), de la póliza de la plantilla ─────────
    // En la tabla del mes de la plantilla (que puede no ser el del cobro), y si no, en la del cobro. Las tablas de
    // póliza tienen las mismas 51 columnas; se pregunta el permiso antes de leer (es tabla por tabla).
    let tablaBase = '';
    for (const tb of [...new Set([tablaDePoliza(x.plantilla.fecha), plan.tablaPoliza])]) {
      if (!TABLA_POLIZA.test(tb)) continue;
      const ok = (await c.query(
        `SELECT to_regclass($1) IS NOT NULL AND has_table_privilege($1, 'SELECT') AS ok`, [`md.${tb}`])).rows[0].ok;
      if (!ok) continue;
      await c.query(
        `CREATE TEMP TABLE _pol0 ON COMMIT DROP AS SELECT DISTINCT ON (btrim(c3)) * FROM md.${tb}
          WHERE c8 = $1 AND btrim(c15) = 'U' AND btrim(c16) = 'A' AND btrim(c17::text) = $2 AND btrim(c18::text) = $3
            AND btrim(c19) = $4
          ORDER BY btrim(c3), c10`, [POLIZA_INGRESOS, String(tipo), String(SERIE_COBRO), base]);
      const cuentas = (await c.query(`SELECT string_agg(btrim(c3), ',' ORDER BY btrim(c3)) AS s FROM _pol0`)).rows[0].s;
      if (cuentas === '102,115') { tablaBase = tb; break; }
      await c.query('DROP TABLE _pol0');
    }
    if (!tablaBase) return no(`La póliza de la plantilla U-A-${tipo} ${x.sucursal}/${base} no trae un renglón 102 y uno 115 que clonar.`);
    await c.query(`CREATE TEMP TABLE _pol ON COMMIT DROP AS SELECT * FROM md.${plan.tablaPoliza} WHERE false`);

    const reserva = await reservarFolioKepler(c, { sucursal: x.sucursal, grupo: 'U', naturaleza: 'A', tipo, serie: SERIE_COBRO });
    if (!reserva.ok) return no(`Folio Kepler U-A-${tipo} (${x.sucursal}): ${reserva.motivo}`, true);
    const { folio, llave: contador, contadorAntes, contadorNuevo } = reserva.valor;

    await clonarFila(c, '_kdm10', '_kdm1', { ...plan.kdm1, c6: folio });
    await clonarFila(c, '_kdue0', '_kdue', { ...plan.kdue, c6: folio });
    for (const r of plan.kdm5) await clonarFila(c, '_kdm50', '_kdm5', { ...r, c6: folio });

    // ── `[CC.35]` La quinta tabla (sólo `U-A-7`): la ficha del CFDI, en el estado «creada, sin timbrar» ─────────
    // ⛔⛔ El folio fiscal y los sellos quedan VACÍOS: los pone el PAC a través de Kepler. Escribirlos
    //    sería falsificar un comprobante. Esto sólo deja el documento como Kepler lo deja antes de llamar.
    if (plan.cfdi) {
      const nF = await plantilla('kdfe33m1',
        `c1 = $1 AND btrim(c9) = 'U' AND btrim(c10) = 'A' AND btrim(c11::text) = '7' AND btrim(c13) = $2`,
        [x.sucursal, String(x.fichaPrevia ?? '')]);
      if (nF !== 1) return no(`La ficha de CFDI plantilla ${x.sucursal}/${x.fichaPrevia} apareció ${nF} veces: no se clona a ciegas.`);
      const vacias = Object.fromEntries(plan.cfdi.vaciar.map((k) => [k, '']));
      await clonarFila(c, '_kdfe33m10', '_kdfe33m1', { ...plan.cfdi.campos, ...vacias, c3: folio, c13: folio });
    }

    // ── La póliza: el siguiente número de ingresos del mes, y los renglones que decidió el armador ───────────────
    const poliza = Number((await c.query(
      `SELECT coalesce(max(c1), 0)::int AS m FROM md.${plan.tablaPoliza} WHERE c8 = $1`, [POLIZA_INGRESOS])).rows[0].m) + 1;
    for (const r of plan.poliza) {
      const ins = await c.query(
        `INSERT INTO _pol SELECT * FROM _pol0 WHERE btrim(c3) = $1 RETURNING ctid::text AS t`, [r.cuenta]);
      if (ins.rowCount !== 1) return no(`La póliza plantilla trae ${ins.rowCount} renglones de la cuenta ${r.cuenta}: se esperaba uno.`);
      const s = setDe({
        ...r.campos, c1: poliza, c2: plan.kdm1['c9'], c19: folio, c7: r.c7 === 'referencia' ? x.referencia : folio,
      }, 2);
      await c.query(`UPDATE _pol SET ${s.sql} WHERE ctid = $1::tid`, [ins.rows[0].t, ...s.valores]);
    }

    const saldos = await this.confirmar(c, {
      sucursal: x.sucursal, tipo, folio, contador, poliza, tablaBase, plantilla: base, referencia: x.referencia,
      plan, facturas: x.facturas,
    });
    const paso = saldos.map((s) => `${s.factura} ${s.antes.toFixed(2)}→${s.despues.toFixed(2)}`).join(', ');
    this.logger.log(
      `Cobro ${x.referencia} → Kepler ${x.sucursal}/U-A-${tipo}/${folio}: ${plan.facturas} documento(s) por ` +
      `${plan.total.toFixed(2)} (caja ${String(plan.kdm1['c12'])}, póliza ${POLIZA_INGRESOS} ${poliza} en ${plan.tablaPoliza}, ` +
      `contador ${contador} ${contadorAntes} → ${contadorNuevo}; ${paso}).` +
      (tipo === TIPO_COBRO ? ' ⛔ SIN COMPLEMENTO: el timbre lo pone el programa de Kepler, no esto (CC.26).' : ''),
    );
    return {
      ok: true,
      kepler: {
        sucursal: x.sucursal, folio, caja: String(plan.kdm1['c12']), poliza, tablaPoliza: plan.tablaPoliza,
        facturas: plan.facturas, total: plan.total, saldos, timbrado: false,
      },
    };
  }

  async entregar(e: EntregaCobro): Promise<ResultadoCobroKepler> {
    if (!escrituraDeCobroEncendida(this.env)) {
      return { estado: 'apagado', motivo: 'La escritura de cobros a Kepler está apagada (KEPLER_COBRO_ESCRITURA).' };
    }
    const srv = urlDeServidor(e.sucursal, this.env);
    if (!srv.ok) return { estado: 'apagado', motivo: srv.motivo };

    const c = await this.poolDe(srv.valor).connect();
    try {
      // ── Idempotencia: la misma referencia no entra dos veces ────────────────────────────────────────────────
      const previos = await c.query(YA_ESCRITO_SQL, [e.sucursal, TIPO_COBRO, e.referencia]);
      if (previos.rowCount) {
        return {
          estado: 'escrito', ya_estaba: true,
          kepler: {
            sucursal: e.sucursal, folio: String(previos.rows[0].folio), caja: '', poliza: 0, tablaPoliza: '',
            facturas: e.facturas.length, total: 0, saldos: [], timbrado: false,
          },
        };
      }

      // ── La plantilla y la caja: del cobro anterior del mismo cliente ────────────────────────────────────────
      const pl = await c.query(PLANTILLA_SQL, [e.sucursal, TIPO_COBRO, SERIE_COBRO, e.cliente]);
      if (pl.rowCount !== 1) {
        return {
          estado: 'rechazado', reintentable: false,
          motivo: `El cliente ${e.cliente} no tiene un cobro anterior en ${e.sucursal}: sin él no se sabe por qué caja entra y no se inventa.`,
        };
      }
      const plantilla = { folio: String(pl.rows[0].folio), fecha: String(pl.rows[0].fecha) };
      const caja = String(pl.rows[0].caja);

      // ── Lo vivo: el saldo de HOY de cada factura, derivado de Kepler ────────────────────────────────────────
      const facturas: FacturaDelCobro[] = [];
      for (const f of e.facturas) {
        const s = await this.saldoDe(c, e.sucursal, f);
        const id = `${f.tipo}-${f.serie}-${f.folio}`;
        if (!s) return { estado: 'rechazado', reintentable: false, motivo: `Kepler (${e.sucursal}) no tiene la factura ${id}.` };
        if (s.estatus === 'C') return { estado: 'rechazado', reintentable: false, motivo: `La factura ${id} está cancelada en Kepler: no se le aplica un cobro.` };
        facturas.push({ tipo: f.tipo, serie: f.serie, folio: f.folio, monto: f.monto, saldo: s.saldo });
      }
      const kdud = (await c.query(NOMBRE_SQL, [e.cliente])).rows[0] ?? {};
      const nombre = String(kdud.nombre ?? '');

      // ── `[CC.35]` La quinta tabla: ¿hay una ficha de CFDI previa de ESTE cliente para clonar? ───────────
      const previa = (await c.query(FICHA_PREVIA_SQL, [e.sucursal, e.cliente])).rows[0];
      // ⛔ Y su RFC tiene que seguir siendo el del cliente HOY: una ficha vieja timbraría datos rancios.
      const rfcHoy = String(kdud.rfc ?? '').toUpperCase();
      const rfcFicha = String(previa?.rfc ?? '').toUpperCase();
      const fichaUsable = !!previa && !!rfcHoy && rfcFicha === rfcHoy;
      if (previa && !fichaUsable) {
        this.logger.warn(
          `Cobro ${e.referencia}: la ficha de CFDI previa del cliente ${e.cliente} trae RFC ${rfcFicha || '(vacío)'} ` +
          `y hoy es ${rfcHoy || '(vacío)'}: no se clona, el cobro nace sin ficha.`,
        );
      }

      const armado = armarCobro({
        sucursal: e.sucursal, cliente: e.cliente, nombre, referencia: e.referencia,
        fecha: e.fecha, hora: this.ahora, capturado: this.hoy, caja, facturas, hayFichaPrevia: fichaUsable,
      });
      if (!armado.ok) return { estado: 'rechazado', motivo: armado.motivo, reintentable: false };

      const r = await this.escribir(c, {
        sucursal: e.sucursal, plantilla, referencia: e.referencia, plan: armado.valor, facturas,
        fichaPrevia: fichaUsable ? String(previa.folio) : undefined,
      });
      if (!r.ok && r.apagado) return { estado: 'apagado', motivo: r.motivo };
      return r.ok ? { estado: 'escrito', kepler: r.kepler } : { estado: 'rechazado', motivo: r.motivo, reintentable: r.reintentable };
    } catch (err) {
      await c.query('ROLLBACK').catch(() => undefined);
      const motivo = (err as Error).message;
      this.logger.error(`Cobro ${e.referencia} rechazado por Kepler: ${motivo}`);
      return { estado: 'rechazado', motivo, reintentable: REINTENTABLE.test(motivo) };
    } finally {
      c.release();
    }
  }

  /**
   * `[CB.103]` **Escribe el `U-A-5` de un depósito de terminal**, aplicado a los cortes de su día de venta.
   *
   * ⛔ Cede ante la tienda en tres lugares, releyendo el Kepler vivo justo antes de escribir: si ya hay un `U-A-5` de
   * ese depósito (el candado de `[CB.102.2]`, que también ve lo que escribió la Suite), si un `U-A-5` lo cobró sumado
   * con 1 o 2 de sus vecinos (`[CB.103.2]`), o si la tienda ya aplicó a uno de sus cortes un cobro que rotuló «tarjeta»
   * (`[CB.103.2]`). Y nunca aplica más de lo que el corte debe hoy (el armador se niega).
   */
  async entregarTerminal(e: EntregaCobroTerminal): Promise<ResultadoCobroTerminalKepler> {
    const conf = this.configuracionTerminal(e.sucursal);
    if (!conf.encendida) return { estado: 'apagado', motivo: conf.motivos.join(' · ') };
    const srv = urlDeServidor(e.sucursal, this.env);
    if (!srv.ok) return { estado: 'apagado', motivo: srv.motivo };

    const d = e.deposito;
    const cuenta = String(d.cuenta ?? '').trim();
    const referencia = referenciaDeCobroTerminal(d.id);
    const suma = Math.round(e.aplicaciones.reduce((s, a) => s + Number(a.importe), 0) * 100);
    if (!e.aplicaciones.length || suma !== Math.round(Number(d.importe) * 100)) {
      return {
        estado: 'rechazado', reintentable: false,
        motivo: `El reparto entre cortes suma ${(suma / 100).toFixed(2)} y el depósito es de ${Number(d.importe).toFixed(2)}: no se escribe un cobro que no es el depósito.`,
      };
    }

    let c: PoolClient;
    try {
      c = await this.poolDe(srv.valor).connect();
    } catch (err) {
      return { estado: 'rechazado', motivo: `No se pudo conectar a Kepler ${e.sucursal}: ${(err as Error).message}`, reintentable: true };
    }
    try {
      // ── Idempotencia: el cobro de este renglón del banco ya está (lo escribió la Suite) ───────────────────────
      const previos = await c.query(YA_ESCRITO_SQL, [e.sucursal, TIPO_COBRO_TERMINAL, referencia]);
      if (previos.rowCount) return { estado: 'ya_estaba', folio: String(previos.rows[0].folio), referencia };

      // ── El candado, en vivo: ¿hay un U-A-5 de este depósito (de la tienda o de la Suite)? ─────────────────────
      const vivos = (await c.query(CANDADO_SQL, [e.sucursal, TIPO_COBRO_TERMINAL, cuenta, d.fecha, TOLERANCIA_CANDADO.dias])).rows;
      const suyo = vivos.find((u) => esSuDeposito(
        { cuenta, importe: Number(u.importe), fecha: String(u.fecha) }, { cuenta, importe: Number(d.importe), fecha: d.fecha }, TOLERANCIA_CANDADO));
      if (suyo) {
        return { estado: 'cede', folio: String(suyo.folio), motivo: `Kepler ya tiene el cobro U-A-5 ${suyo.folio} de este depósito (${suyo.fecha}, ${Number(suyo.importe).toFixed(2)}).` };
      }
      // ── [CB.103.2] El candado sumado: ¿un U-A-5 de esta cuenta es este depósito más 1 o 2 de sus vecinos? ─────────
      const deposito = { id: d.id, cuenta, fecha: d.fecha, importe: Number(d.importe) };
      for (const u of vivos) {
        const con = sumaQueLoCobra(deposito, e.vecinos ?? [], { cuenta, importe: Number(u.importe), fecha: String(u.fecha) });
        if (con) {
          return {
            estado: 'cede', folio: String(u.folio),
            motivo: `La tienda cobró este depósito sumado con otros: el U-A-5 ${u.folio} (${u.fecha}, ${Number(u.importe).toFixed(2)}) es este ${Number(d.importe).toFixed(2)} + ${con.map((v) => `${Number(v.importe).toFixed(2)} del ${v.fecha}`).join(' + ')}.`,
          };
        }
      }

      // ── La plantilla: el cobro de terminal anterior de la misma cuenta; de él salen la caja y el cliente ─────────
      const pl = (await c.query(PLANTILLA_TERMINAL_SQL,
        [e.sucursal, TIPO_COBRO_TERMINAL, SERIE_COBRO, cuenta, CAPTURISTA_SUITE, TIPO_CORTE])).rows[0];
      if (!pl) {
        return {
          estado: 'rechazado', reintentable: false,
          motivo: `La cuenta ${cuenta} no tiene un cobro de terminal anterior en ${e.sucursal}: sin él no se sabe la caja ni el cliente, y no se inventan.`,
        };
      }

      // ── Lo vivo de cada corte: existe, está vivo, es el de esa referencia, y la tienda no le tecleó la tarjeta ────
      const facturas: FacturaDelCobro[] = [];
      for (const a of e.aplicaciones) {
        const id = `${TIPO_CORTE}-${SERIE_CORTE}-${a.corte}`;
        const s = await this.saldoDe(c, e.sucursal, { tipo: TIPO_CORTE, serie: SERIE_CORTE, folio: a.corte });
        if (!s) return { estado: 'rechazado', reintentable: false, motivo: `Kepler (${e.sucursal}) no tiene el corte ${id}.` };
        if (s.estatus === 'C') return { estado: 'rechazado', reintentable: false, motivo: `El corte ${id} está cancelado en Kepler.` };
        if (s.referencia !== String(a.referencia).trim()) {
          return { estado: 'rechazado', reintentable: false, motivo: `El corte ${id} es «${s.referencia}» en Kepler, no «${a.referencia}»: no se aplica contra otro corte.` };
        }
        const tienda = (await c.query(COBROS_DE_LA_TIENDA_AL_CORTE_SQL,
          [e.sucursal, TIPO_COBRO_TERMINAL, TIPO_CORTE, SERIE_CORTE, a.corte, CAPTURISTA_SUITE])).rows as { folio: string; referencia: string; importe: string }[];
        const tarjeta = tienda.find((u) => diceTarjeta(u.referencia));
        if (tarjeta) {
          return {
            estado: 'cede', folio: String(tarjeta.folio),
            motivo: `La tienda ya tecleó la tarjeta del corte ${a.referencia}: el U-A-5 ${tarjeta.folio} dice «${tarjeta.referencia}» (${Number(tarjeta.importe).toFixed(2)}).`,
          };
        }
        facturas.push({ tipo: TIPO_CORTE, serie: SERIE_CORTE, folio: a.corte, monto: Number(a.importe), saldo: s.saldo, referencia: s.referencia });
      }
      const nombre = String((await c.query(NOMBRE_SQL, [String(pl.cliente)])).rows[0]?.nombre ?? '');

      const armado = armarCobro({
        tipo: TIPO_COBRO_TERMINAL, sucursal: e.sucursal, cliente: String(pl.cliente), nombre, referencia,
        fecha: d.fecha, hora: this.ahora, capturado: this.hoy, caja: String(pl.caja), cuenta: String(pl.cuenta),
        diaVenta: e.diaVenta, facturas,
      });
      if (!armado.ok) return { estado: 'rechazado', motivo: armado.motivo, reintentable: false };

      const r = await this.escribir(c, {
        sucursal: e.sucursal, plantilla: { folio: String(pl.folio), fecha: String(pl.fecha) }, referencia, plan: armado.valor, facturas,
      });
      if (!r.ok && r.apagado) return { estado: 'apagado', motivo: r.motivo };
      return r.ok ? { estado: 'escrito', kepler: r.kepler, referencia } : { estado: 'rechazado', motivo: r.motivo, reintentable: r.reintentable };
    } catch (err) {
      await c.query('ROLLBACK').catch(() => undefined);
      const motivo = (err as Error).message;
      this.logger.error(`Cobro de terminal ${referencia} rechazado por Kepler: ${motivo}`);
      return { estado: 'rechazado', motivo, reintentable: REINTENTABLE.test(motivo) };
    } finally {
      c.release();
    }
  }

  /** `[CB.102.3]` ¿Está encendida la regla de calendario del detector en esa sucursal? No escribe: no pide URL. */
  configuracionCalendario(sucursal: string): { encendida: boolean; motivos: string[] } {
    const on = calendarioDeTerminalEncendido(sucursal, this.env);
    return on.ok ? { encendida: true, motivos: [] } : { encendida: false, motivos: [on.motivo] };
  }

  /** `[CB.103.5]` ¿Está encendido y configurado el cancelador del duplicado en esa sucursal? */
  configuracionCancelador(sucursal: string): { encendida: boolean; motivos: string[] } {
    const motivos: string[] = [];
    const on = cancelacionDeDuplicadoEncendida(sucursal, this.env);
    if (!on.ok) motivos.push(on.motivo);
    const srv = urlDeServidor(sucursal, this.env);
    if (!srv.ok) motivos.push(srv.motivo);
    return { encendida: !motivos.length, motivos };
  }

  /**
   * `[CB.103.5]` Relee con candado el cobro de la Suite: tiene que seguir vigente, ser de la Suite (capturista y referencia
   * `SUITE-DT-…`) y valer lo que el depósito. Devuelve el motivo para no cancelar, o `null`. Si no, cancelar el de la tienda
   * dejaría el depósito sin cobro. Es un método aparte sólo para que el ensayo pueda ejercer la cancelación sobre un cobro
   * real de la tienda que no tiene pareja de la Suite; en producción nadie lo sustituye.
   */
  protected async verificarCobroDeLaSuite(c: PoolClient, e: CancelacionDuplicado): Promise<string | null> {
    const suite = (await c.query(
      `SELECT btrim(coalesce(c43, '')) AS estatus, btrim(coalesce(c67, '')) AS capturista, round(c16::numeric, 2) AS total,
              btrim(coalesce(c11, '')) AS referencia
         FROM md.kdm1 WHERE c1 = $1 AND c2 = 'U' AND c3 = 'A' AND c4 = $2::numeric AND c5 = $3::numeric AND btrim(c6) = $4
          FOR UPDATE`, [e.sucursal, TIPO_COBRO_TERMINAL, SERIE_COBRO, e.folioSuite])).rows[0];
    if (!suite) return `El cobro de la Suite U-A-5 ${e.folioSuite} no está en Kepler ${e.sucursal}: no se cancela el de la tienda.`;
    if (suite.estatus === 'C' || suite.capturista !== CAPTURISTA_SUITE || !String(suite.referencia).startsWith('SUITE-DT-')) {
      return `El cobro U-A-5 ${e.folioSuite} ya no es un cobro vigente de la Suite (estado «${suite.estatus}», capturista «${suite.capturista}»): no se cancela el de la tienda.`;
    }
    if (Math.abs(Number(suite.total) - e.importeDeposito) > 0.005) {
      return `El cobro de la Suite U-A-5 ${e.folioSuite} es por ${Number(suite.total).toFixed(2)} y el depósito por ${e.importeDeposito.toFixed(2)}.`;
    }
    return null;
  }

  /**
   * `[CB.103.5]` **Cancela en Kepler el `U-A-5` que la tienda tecleó de un depósito que la Suite ya cobró**, como lo
   * cancela el programa de Kepler (`cancelar-duplicado.ts` dice cómo se midió): el documento a `C` con total, saldo y
   * referencia en cero, la cartera en cero, su aplicación a los cortes y su póliza borradas, y `kdc126` restado en los
   * dos juegos. Deja `c67 = 'SUITE'` y la referencia `DUP SUITE <folio>`: en el ODS se lee quién lo canceló y por qué.
   *
   * ⛔ Antes de tocar nada relee los dos documentos con candado: el de la Suite tiene que seguir vigente (si no, cancelar
   * el de la tienda dejaría el depósito sin cobro) y el de la tienda tiene que ser exactamente lo que Kepler deja al
   * capturar un cobro de terminal (`planDeCancelacion`). Antes de confirmar comprueba el efecto: cada corte recuperó
   * exactamente lo aplicado y la póliza ya no está. Un ensayo cambia `cerrar` por `ROLLBACK`.
   */
  async cancelarDuplicadoDeTienda(e: CancelacionDuplicado): Promise<ResultadoCancelacionKepler> {
    const conf = this.configuracionCancelador(e.sucursal);
    if (!conf.encendida) return { estado: 'apagado', motivo: conf.motivos.join(' · ') };
    const srv = urlDeServidor(e.sucursal, this.env);
    if (!srv.ok) return { estado: 'apagado', motivo: srv.motivo };
    const tipo = TIPO_COBRO_TERMINAL;
    const llave = [e.sucursal, tipo, SERIE_COBRO];

    let c: PoolClient;
    try {
      c = await this.poolDe(srv.valor).connect();
    } catch (err) {
      return { estado: 'rechazado', motivo: `No se pudo conectar a Kepler ${e.sucursal}: ${(err as Error).message}`, reintentable: true };
    }
    const no = async (motivo: string, reintentable = false): Promise<ResultadoCancelacionKepler> => {
      await c.query('ROLLBACK');
      return { estado: 'rechazado', motivo, reintentable };
    };
    try {
      await c.query('BEGIN');
      await c.query(`SET LOCAL lock_timeout = '5s'`);

      // ── El de la Suite: vigente, de la Suite y de este depósito ──────────────────────────────────────────
      const sinSuite = await this.verificarCobroDeLaSuite(c, e);
      if (sinSuite) return no(sinSuite);

      // ── El de la tienda, con candado: documento, cartera, aplicaciones y póliza ─────────────────────────────
      const h = (await c.query(
        `SELECT btrim(coalesce(c43, '')) AS estatus, btrim(coalesce(c67, '')) AS capturista, round(c16::numeric, 2) AS total,
                to_char(c9, 'YYYY-MM-DD') AS fecha, to_char(c68, 'YYYY-MM-DD') AS capturado
           FROM md.kdm1 WHERE c1 = $1 AND c2 = 'U' AND c3 = 'A' AND c4 = $2::numeric AND c5 = $3::numeric AND btrim(c6) = $4
            FOR UPDATE`, [...llave, e.folioTienda])).rows[0];
      if (!h) return no(`El U-A-5 ${e.folioTienda} de la tienda no está en Kepler ${e.sucursal}.`);
      const aplicaciones = (await c.query(
        `SELECT btrim(c8) AS c8, c9::int AS c9, c10::int AS c10, btrim(c11) AS c11, round(c12::numeric, 2)::float AS c12
           FROM md.kdm5 WHERE c1 = $1 AND c2 = 'U' AND c3 = 'A' AND c4 = $2::numeric AND c5 = $3::numeric AND btrim(c6) = $4`,
        [...llave, e.folioTienda])).rows as CobroDeTiendaVivo['aplicaciones'];
      const kdue = Number((await c.query(
        `SELECT count(*)::int AS n FROM md.kdue WHERE c1 = $1 AND c3 = 'A' AND c4 = $2::numeric AND c5 = $3::numeric AND btrim(c6) = $4`,
        [...llave, e.folioTienda])).rows[0].n);
      const poliza: CobroDeTiendaVivo['poliza'] = [];
      for (const tb of [...new Set([h.fecha, h.capturado].filter(Boolean).map((f: string) => tablaDePoliza(f)))]) {
        if (!TABLA_POLIZA.test(tb)) continue;
        const ok = (await c.query(`SELECT to_regclass($1) IS NOT NULL AND has_table_privilege($1, 'SELECT') AS ok`, [`md.${tb}`])).rows[0].ok;
        if (!ok) continue;
        const r = (await c.query(
          `SELECT c1::int AS poliza, btrim(c3) AS cuenta, btrim(c4) AS ca, round(c5::numeric, 2)::float AS importe FROM md.${tb}
            WHERE c8 = $1 AND btrim(c15) = 'U' AND btrim(c16) = 'A' AND btrim(c17::text) = $2 AND btrim(c18::text) = $3 AND btrim(c19) = $4`,
          [POLIZA_INGRESOS, String(tipo), String(SERIE_COBRO), e.folioTienda])).rows as { poliza: number; cuenta: string; ca: string; importe: number }[];
        for (const p of r) poliza.push({ tabla: tb, ...p });
      }
      const p = planDeCancelacion(
        { estatus: h.estatus, capturista: h.capturista, total: Number(h.total), aplicaciones, poliza, kdue },
        { importeDeposito: e.importeDeposito, cortesDelDia: e.cortesDelDia, folio: e.folioTienda, hoy: this.hoy },
      );
      if (!p.ok) {
        await c.query('ROLLBACK');
        return p.yaCancelado ? { estado: 'ya_estaba', folio: e.folioTienda } : { estado: 'rechazado', motivo: p.motivo, reintentable: false };
      }
      const plan = p.plan;
      if (!TABLA_POLIZA.test(plan.tabla)) return no(`Tabla de pólizas inválida: ${plan.tabla}`);

      const antes = new Map<string, number>();
      for (const k of plan.cortes) {
        const s = await this.saldoDe(c, e.sucursal, { tipo: TIPO_CORTE, serie: k.serie, folio: k.folio });
        if (!s) return no(`El corte U-D-${TIPO_CORTE}-${k.serie}-${k.folio} no está en Kepler ${e.sucursal}.`);
        antes.set(`${k.serie}|${k.folio}`, s.saldo);
      }

      // ── Lo que hace el programa de Kepler al cancelar ──────────────────────────────────────────────────────
      const borradas = await c.query(
        `DELETE FROM md.kdm5 WHERE c1 = $1 AND c2 = 'U' AND c3 = 'A' AND c4 = $2::numeric AND c5 = $3::numeric AND btrim(c6) = $4`,
        [...llave, e.folioTienda]);
      if (borradas.rowCount !== aplicaciones.length) throw new Error(`Se borraron ${borradas.rowCount} aplicaciones (kdm5) y se esperaban ${aplicaciones.length}`);
      const pol = await c.query(
        `DELETE FROM md.${plan.tabla}
          WHERE c1 = $1 AND c8 = $2 AND btrim(c15) = 'U' AND btrim(c16) = 'A' AND btrim(c17::text) = $3 AND btrim(c18::text) = $4 AND btrim(c19) = $5`,
        [plan.poliza, POLIZA_INGRESOS, String(tipo), String(SERIE_COBRO), e.folioTienda]);
      if (pol.rowCount !== plan.renglonesPoliza) throw new Error(`Se borraron ${pol.rowCount} renglones de la póliza y se esperaban ${plan.renglonesPoliza}`);
      const tablaCuentas = tablaCuentasDe(plan.tabla);
      const k = columnasKdc126(plan.mes);
      for (const m of plan.kdc126) {
        const r = await c.query(
          `UPDATE md.${tablaCuentas} SET ${k.cargo[0]} = ${k.cargo[0]} - $1, ${k.cargo[1]} = ${k.cargo[1]} - $1,
                                ${k.abono[0]} = ${k.abono[0]} - $2, ${k.abono[1]} = ${k.abono[1]} - $2
            WHERE btrim(c1) = $3`, [m.cargo, m.abono, m.cuenta]);
        if (r.rowCount !== 1) throw new Error(`El acumulado de la cuenta ${m.cuenta} (${tablaCuentas}) trae ${r.rowCount} filas en ${e.sucursal}: se esperaba una`);
      }
      const doc = await c.query(
        `UPDATE md.kdm1 SET c43 = 'C', c16 = 0, c42 = 0, c11 = $5, c67 = $6, c68 = $7::date, c69 = $8
          WHERE c1 = $1 AND c2 = 'U' AND c3 = 'A' AND c4 = $2::numeric AND c5 = $3::numeric AND btrim(c6) = $4`,
        [...llave, e.folioTienda, referenciaDeCancelacion(e.folioSuite), CAPTURISTA_SUITE, this.hoy, this.ahora]);
      if (doc.rowCount !== 1) throw new Error(`El documento U-A-5 ${e.folioTienda} se actualizó ${doc.rowCount} veces`);
      const car = await c.query(
        `UPDATE md.kdue SET c11 = 0, c17 = 0, c16 = $5
          WHERE c1 = $1 AND c3 = 'A' AND c4 = $2::numeric AND c5 = $3::numeric AND btrim(c6) = $4`,
        [...llave, e.folioTienda, referenciaDeCancelacion(e.folioSuite)]);
      if (car.rowCount !== 1) throw new Error(`La cartera (kdue) del U-A-5 ${e.folioTienda} se actualizó ${car.rowCount} veces`);

      // ── El efecto, antes de confirmar ──────────────────────────────────────────────────────────────────────
      const cortes: { folio: string; antes: number; despues: number }[] = [];
      for (const x of plan.cortes) {
        const s = await this.saldoDe(c, e.sucursal, { tipo: TIPO_CORTE, serie: x.serie, folio: x.folio });
        const a = antes.get(`${x.serie}|${x.folio}`) as number;
        const esperado = Math.round((a + x.aplicado) * 100) / 100;
        if (!s || Math.abs(s.saldo - esperado) > 0.005) {
          throw new Error(`El corte ${x.folio} quedó debiendo ${s?.saldo.toFixed(2)} y debía quedar en ${esperado.toFixed(2)}: algo más se movió`);
        }
        cortes.push({ folio: x.folio, antes: a, despues: s.saldo });
      }
      const quedan = Number((await c.query(
        `SELECT count(*)::int AS n FROM md.${plan.tabla} WHERE c8 = $1 AND btrim(c15) = 'U' AND btrim(c16) = 'A' AND btrim(c17::text) = $2 AND btrim(c19) = $3`,
        [POLIZA_INGRESOS, String(tipo), e.folioTienda])).rows[0].n);
      if (quedan) throw new Error(`La póliza del U-A-5 ${e.folioTienda} sigue con ${quedan} renglones`);

      try {
        await this.cerrar(c);
      } catch (err) {
        throw new Error(`COMMIT en duda: ${(err as Error).message}`);
      }
      this.logger.log(
        `Duplicado de la tienda cancelado: Kepler ${e.sucursal}/U-A-5/${e.folioTienda} por ${plan.total.toFixed(2)} repetía el ` +
        `U-A-5 ${e.folioSuite} de la Suite (póliza ${POLIZA_INGRESOS} ${plan.poliza} en ${plan.tabla}; ` +
        `${cortes.map((x) => `corte ${x.folio} ${x.antes.toFixed(2)}→${x.despues.toFixed(2)}`).join(', ')}).`,
      );
      return { estado: 'cancelado', folio: e.folioTienda, poliza: plan.poliza, tabla: plan.tabla, cortes };
    } catch (err) {
      await c.query('ROLLBACK').catch(() => undefined);
      const motivo = (err as Error).message;
      this.logger.error(`Cancelar el duplicado ${e.sucursal}/U-A-5/${e.folioTienda} rechazado por Kepler: ${motivo}`);
      return { estado: 'rechazado', motivo, reintentable: REINTENTABLE.test(motivo) };
    } finally {
      c.release();
    }
  }

  /**
   * `[CC.38]` **Cancela un cobro `U-A-7` que escribió la Suite y que Kepler no pudo timbrar**, como Kepler cancela
   * los suyos (`cancelar-cobro-sin-timbre.ts` dice cómo se midió): sus aplicaciones y su póliza fuera, `kdc126`
   * restado, `kdm1` en `C` con total y saldo en cero, la cartera en cero y la ficha sin timbrar intacta.
   *
   * ⛔ Antes de tocar nada relee con candado y exige que sea de la Suite, con esa referencia, y que su ficha **no tenga
   * folio fiscal ni sello** (un CFDI vivo se cancela por Kepler ante el SAT). Antes de confirmar comprueba que cada
   * documento recuperó exactamente lo aplicado y que la póliza ya no está. Un ensayo cambia `cerrar` por `ROLLBACK`.
   * Interruptor por sucursal: `KEPLER_COBRO_CANCELAR_SIN_TIMBRE_<NN>=encendida`.
   */
  async cancelarCobroSinTimbre(e: CancelacionSinTimbre): Promise<ResultadoCancelacionSinTimbre> {
    const n = normalizarSucursal(e.sucursal);
    if (!n.ok) return { estado: 'apagado', motivo: n.motivo };
    const sw = `KEPLER_COBRO_CANCELAR_SIN_TIMBRE_${n.valor}`;
    if (valorDeEnv(this.env, sw) !== 'encendida') return { estado: 'apagado', motivo: `${sw} no está «encendida»` };
    const srv = urlDeServidor(e.sucursal, this.env);
    if (!srv.ok) return { estado: 'apagado', motivo: srv.motivo };
    const llave = [e.sucursal, TIPO_COBRO, SERIE_COBRO];

    let c: PoolClient;
    try {
      c = await this.poolDe(srv.valor).connect();
    } catch (err) {
      return { estado: 'rechazado', motivo: `No se pudo conectar a Kepler ${e.sucursal}: ${(err as Error).message}`, reintentable: true };
    }
    const no = async (motivo: string, reintentable = false): Promise<ResultadoCancelacionSinTimbre> => {
      await c.query('ROLLBACK');
      return { estado: 'rechazado', motivo, reintentable };
    };
    try {
      await c.query('BEGIN');
      await c.query(`SET LOCAL lock_timeout = '5s'`);

      const h = (await c.query(
        `SELECT btrim(coalesce(c43, '')) AS estatus, btrim(coalesce(c67, '')) AS capturista, btrim(coalesce(c11, '')) AS referencia,
                round(c16::numeric, 2) AS total, to_char(c9, 'YYYY-MM-DD') AS fecha, to_char(c68, 'YYYY-MM-DD') AS capturado
           FROM md.kdm1 WHERE c1 = $1 AND c2 = 'U' AND c3 = 'A' AND c4 = $2::numeric AND c5 = $3::numeric AND btrim(c6) = $4
            FOR UPDATE`, [...llave, e.folio])).rows[0];
      if (!h) return no(`El U-A-7 ${e.folio} no está en Kepler ${e.sucursal}.`);
      const aplicaciones = (await c.query(
        `SELECT btrim(c8) AS c8, c9::int AS c9, c10::int AS c10, btrim(c11) AS c11, round(c12::numeric, 2)::float AS c12
           FROM md.kdm5 WHERE c1 = $1 AND c2 = 'U' AND c3 = 'A' AND c4 = $2::numeric AND c5 = $3::numeric AND btrim(c6) = $4`,
        [...llave, e.folio])).rows as CobroSinTimbreVivo['aplicaciones'];
      const kdue = Number((await c.query(
        `SELECT count(*)::int AS n FROM md.kdue WHERE c1 = $1 AND c3 = 'A' AND c4 = $2::numeric AND c5 = $3::numeric AND btrim(c6) = $4`,
        [...llave, e.folio])).rows[0].n);
      const fichas = (await c.query(
        `SELECT btrim(coalesce(c54, '')) AS uuid, btrim(coalesce(c46, '')) AS sello FROM md.kdfe33m1
          WHERE c1 = $1 AND btrim(c9) = 'U' AND btrim(c10) = 'A' AND btrim(c11::text) = $2 AND btrim(c13) = $3`,
        [e.sucursal, String(TIPO_COBRO), e.folio])).rows as CobroSinTimbreVivo['fichas'];
      const poliza: CobroSinTimbreVivo['poliza'] = [];
      for (const tb of [...new Set([h.fecha, h.capturado].filter(Boolean).map((f: string) => tablaDePoliza(f)))]) {
        if (!TABLA_POLIZA.test(tb)) continue;
        const ok = (await c.query(`SELECT to_regclass($1) IS NOT NULL AND has_table_privilege($1, 'SELECT') AS ok`, [`md.${tb}`])).rows[0].ok;
        if (!ok) continue;
        const r = (await c.query(
          `SELECT c1::int AS poliza, btrim(c3) AS cuenta, btrim(c4) AS ca, round(c5::numeric, 2)::float AS importe FROM md.${tb}
            WHERE c8 = $1 AND btrim(c15) = 'U' AND btrim(c16) = 'A' AND btrim(c17::text) = $2 AND btrim(c18::text) = $3 AND btrim(c19) = $4`,
          [POLIZA_INGRESOS, String(TIPO_COBRO), String(SERIE_COBRO), e.folio])).rows as { poliza: number; cuenta: string; ca: string; importe: number }[];
        for (const p of r) poliza.push({ tabla: tb, ...p });
      }
      const p = planCancelacionSinTimbre(
        { estatus: h.estatus, capturista: h.capturista, referencia: h.referencia, total: Number(h.total), aplicaciones, poliza, kdue, fichas },
        { folio: e.folio, referencia: e.referencia, hoy: this.hoy },
      );
      if (!p.ok) {
        await c.query('ROLLBACK');
        return p.yaCancelado ? { estado: 'ya_estaba', folio: e.folio } : { estado: 'rechazado', motivo: p.motivo, reintentable: false };
      }
      const plan = p.plan;
      if (!TABLA_POLIZA.test(plan.tabla)) return no(`Tabla de pólizas inválida: ${plan.tabla}`);

      const antes = new Map<string, number>();
      for (const d of plan.documentos) {
        const s = await this.saldoDe(c, e.sucursal, d);
        if (!s) return no(`El documento U-D-${d.tipo}-${d.serie}-${d.folio} no está en Kepler ${e.sucursal}.`);
        antes.set(`${d.tipo}|${d.serie}|${d.folio}`, s.saldo);
      }

      // ── Lo que hace el programa de Kepler al cancelar ──────────────────────────────────────────────────────
      const borradas = await c.query(
        `DELETE FROM md.kdm5 WHERE c1 = $1 AND c2 = 'U' AND c3 = 'A' AND c4 = $2::numeric AND c5 = $3::numeric AND btrim(c6) = $4`,
        [...llave, e.folio]);
      if (borradas.rowCount !== plan.aplicaciones) throw new Error(`Se borraron ${borradas.rowCount} aplicaciones (kdm5) y se esperaban ${plan.aplicaciones}`);
      const pol = await c.query(
        `DELETE FROM md.${plan.tabla}
          WHERE c1 = $1 AND c8 = $2 AND btrim(c15) = 'U' AND btrim(c16) = 'A' AND btrim(c17::text) = $3 AND btrim(c18::text) = $4 AND btrim(c19) = $5`,
        [plan.poliza, POLIZA_INGRESOS, String(TIPO_COBRO), String(SERIE_COBRO), e.folio]);
      if (pol.rowCount !== plan.renglonesPoliza) throw new Error(`Se borraron ${pol.rowCount} renglones de la póliza y se esperaban ${plan.renglonesPoliza}`);
      const tablaCuentas = tablaCuentasDe(plan.tabla);
      const k = columnasKdc126(plan.mes);
      for (const m of plan.kdc126) {
        const r = await c.query(
          `UPDATE md.${tablaCuentas} SET ${k.cargo[0]} = ${k.cargo[0]} - $1, ${k.cargo[1]} = ${k.cargo[1]} - $1,
                                ${k.abono[0]} = ${k.abono[0]} - $2, ${k.abono[1]} = ${k.abono[1]} - $2
            WHERE btrim(c1) = $3`, [m.cargo, m.abono, m.cuenta]);
        if (r.rowCount !== 1) throw new Error(`El acumulado de la cuenta ${m.cuenta} (${tablaCuentas}) trae ${r.rowCount} filas en ${e.sucursal}: se esperaba una`);
      }
      const doc = await c.query(
        `UPDATE md.kdm1 SET c43 = 'C', c16 = 0, c42 = 0, c11 = $5, c67 = $6, c68 = $7::date, c69 = $8
          WHERE c1 = $1 AND c2 = 'U' AND c3 = 'A' AND c4 = $2::numeric AND c5 = $3::numeric AND btrim(c6) = $4`,
        [...llave, e.folio, referenciaSinTimbre(e.folio), CAPTURISTA_SUITE, this.hoy, this.ahora]);
      if (doc.rowCount !== 1) throw new Error(`El documento U-A-7 ${e.folio} se actualizó ${doc.rowCount} veces`);
      const car = await c.query(
        `UPDATE md.kdue SET c11 = 0, c17 = 0, c16 = $5
          WHERE c1 = $1 AND c3 = 'A' AND c4 = $2::numeric AND c5 = $3::numeric AND btrim(c6) = $4`,
        [...llave, e.folio, referenciaSinTimbre(e.folio)]);
      if (car.rowCount !== 1) throw new Error(`La cartera (kdue) del U-A-7 ${e.folio} se actualizó ${car.rowCount} veces`);

      // ── El efecto, antes de confirmar ──────────────────────────────────────────────────────────────────────
      const documentos: { documento: string; antes: number; despues: number }[] = [];
      for (const d of plan.documentos) {
        const s = await this.saldoDe(c, e.sucursal, d);
        const a = antes.get(`${d.tipo}|${d.serie}|${d.folio}`) as number;
        const esperado = Math.round((a + d.aplicado) * 100) / 100;
        if (!s || Math.abs(s.saldo - esperado) > 0.005) {
          throw new Error(`El documento ${d.tipo}-${d.serie}-${d.folio} quedó debiendo ${s?.saldo.toFixed(2)} y debía quedar en ${esperado.toFixed(2)}: algo más se movió`);
        }
        documentos.push({ documento: `${d.tipo}-${d.serie}-${d.folio}`, antes: a, despues: s.saldo });
      }
      const quedan = Number((await c.query(
        `SELECT count(*)::int AS n FROM md.${plan.tabla} WHERE c8 = $1 AND btrim(c15) = 'U' AND btrim(c16) = 'A' AND btrim(c17::text) = $2 AND btrim(c19) = $3`,
        [POLIZA_INGRESOS, String(TIPO_COBRO), e.folio])).rows[0].n);
      if (quedan) throw new Error(`La póliza del U-A-7 ${e.folio} sigue con ${quedan} renglones`);

      try {
        await this.cerrar(c);
      } catch (err) {
        throw new Error(`COMMIT en duda: ${(err as Error).message}`);
      }
      this.logger.log(
        `Cobro sin timbre cancelado: Kepler ${e.sucursal}/U-A-7/${e.folio} por ${plan.total.toFixed(2)} (${e.referencia}; ` +
        `póliza ${POLIZA_INGRESOS} ${plan.poliza} en ${plan.tabla}; ` +
        `${documentos.map((x) => `${x.documento} ${x.antes.toFixed(2)}→${x.despues.toFixed(2)}`).join(', ')}). La ficha sin timbrar queda, como la deja Kepler.`,
      );
      return { estado: 'cancelado', folio: e.folio, poliza: plan.poliza, tabla: plan.tabla, documentos };
    } catch (err) {
      await c.query('ROLLBACK').catch(() => undefined);
      const motivo = (err as Error).message;
      this.logger.error(`Cancelar el cobro sin timbre ${e.sucursal}/U-A-7/${e.folio} rechazado por Kepler: ${motivo}`);
      return { estado: 'rechazado', motivo, reintentable: REINTENTABLE.test(motivo) };
    } finally {
      c.release();
    }
  }

  /** `[CB.103.7]` ¿Está encendido y configurado el reasignador del corte cobrado de más en esa sucursal? */
  configuracionReasignador(sucursal: string): { encendida: boolean; motivos: string[] } {
    const motivos: string[] = [];
    const on = reasignacionDeCorteEncendida(sucursal, this.env);
    if (!on.ok) motivos.push(on.motivo);
    const srv = urlDeServidor(sucursal, this.env);
    if (!srv.ok) motivos.push(srv.motivo);
    return { encendida: !motivos.length, motivos };
  }

  /**
   * `[CB.103.7]` **Corrige en Kepler el corte cobrado de más**: mueve `monto` de la aplicación del cobro de la tienda al
   * corte de más a la aplicación del MISMO cobro a la caja que quedó debiendo (`planDeReasignacion` dice cuándo). Toca
   * sólo dos renglones de `kdm5` (`c12` y `c13`) y sus dos abonos `115` en la póliza (`c5` y `c9`, el renglón `c10` =
   * el `c7` de la aplicación, como los arma Kepler: 6 de 6 en los cobros de la 06 medidos el 2026-12-09). El total del
   * cobro, su cartera, el cargo a `102` y `kdc126` no se mueven: la cuenta es la misma `115` de los dos lados.
   *
   * ⛔ Antes de tocar nada relee con candado el documento y sus aplicaciones: tienen que ser exactamente lo que se planeó
   * (si la tienda ya lo corrigió, o cambió algo, no se toca). Antes de confirmar comprueba el efecto: el corte de más
   * recuperó `monto`, la caja destino lo debe de menos, las aplicaciones siguen sumando el total y la póliza sigue
   * cuadrada. No cambia el capturista ni la referencia del documento: es de la tienda; quién lo movió queda en la
   * bitácora de la Suite. Un ensayo cambia `cerrar` por `ROLLBACK`.
   */
  async reasignarCorteDeMas(e: ReasignacionCorte): Promise<ResultadoReasignacionKepler> {
    const conf = this.configuracionReasignador(e.sucursal);
    if (!conf.encendida) return { estado: 'apagado', motivo: conf.motivos.join(' · ') };
    const srv = urlDeServidor(e.sucursal, this.env);
    if (!srv.ok) return { estado: 'apagado', motivo: srv.motivo };
    const tipo = TIPO_COBRO_TERMINAL;
    const llave = [e.sucursal, tipo, SERIE_COBRO, e.folioTienda];
    const cent = (n: number): number => Math.round(Number(n) * 100);
    const monto = cent(e.monto);

    let c: PoolClient;
    try {
      c = await this.poolDe(srv.valor).connect();
    } catch (err) {
      return { estado: 'rechazado', motivo: `No se pudo conectar a Kepler ${e.sucursal}: ${(err as Error).message}`, reintentable: true };
    }
    const no = async (motivo: string, reintentable = false): Promise<ResultadoReasignacionKepler> => {
      await c.query('ROLLBACK');
      return { estado: 'rechazado', motivo, reintentable };
    };
    try {
      if (monto <= 0) return { estado: 'rechazado', motivo: 'No hay nada que mover', reintentable: false };
      await c.query('BEGIN');
      await c.query(`SET LOCAL lock_timeout = '5s'`);

      // ── El cobro de la tienda, con candado ─────────────────────────────────────────────────────────────────
      const h = (await c.query(
        `SELECT btrim(coalesce(c43, '')) AS estatus, btrim(coalesce(c67, '')) AS capturista, round(c16::numeric, 2) AS total,
                to_char(c9, 'YYYY-MM-DD') AS fecha, to_char(c68, 'YYYY-MM-DD') AS capturado
           FROM md.kdm1 WHERE c1 = $1 AND c2 = 'U' AND c3 = 'A' AND c4 = $2::numeric AND c5 = $3::numeric AND btrim(c6) = $4
            FOR UPDATE`, llave)).rows[0];
      if (!h) return no(`El U-A-5 ${e.folioTienda} de la tienda no está en Kepler ${e.sucursal}.`);
      if (h.estatus === 'C') return no(`El U-A-5 ${e.folioTienda} está cancelado: no se reparte.`);
      if (h.capturista === CAPTURISTA_SUITE) return no(`El U-A-5 ${e.folioTienda} es de la Suite, no de la tienda.`);
      const total = cent(h.total);

      // ── Sus aplicaciones, con candado: tienen que ser las que se planearon ───────────────────────────────────
      const apps = (await c.query(
        `SELECT c7::int AS renglon, btrim(c8) AS c8, c9::int AS c9, c10::int AS c10, btrim(c11) AS c11,
                round(c12::numeric, 2)::float AS c12, round(c13::numeric, 2)::float AS c13
           FROM md.kdm5 WHERE c1 = $1 AND c2 = 'U' AND c3 = 'A' AND c4 = $2::numeric AND c5 = $3::numeric AND btrim(c6) = $4
            FOR UPDATE`, llave)).rows as { renglon: number; c8: string; c9: number; c10: number; c11: string; c12: number; c13: number }[];
      const aplicacion = (corte: string) => apps.filter((a) => a.c8 === 'D' && a.c9 === TIPO_CORTE && a.c10 === SERIE_CORTE && a.c11 === corte);
      const [aD, ...dD] = aplicacion(e.desde.corte);
      const [aH, ...dH] = aplicacion(e.hacia.corte);
      if (!aD || !aH) return no(`El U-A-5 ${e.folioTienda} ya no está aplicado a los cortes ${e.desde.corte} y ${e.hacia.corte}: no se toca.`);
      if (dD.length || dH.length) return no(`El U-A-5 ${e.folioTienda} trae más de una aplicación al mismo corte: no se adivina cuál mover.`);
      if (cent(aD.c12) !== cent(e.desde.aplicado) || cent(aH.c12) !== cent(e.hacia.aplicado)) {
        return no(`Las aplicaciones del U-A-5 ${e.folioTienda} cambiaron desde que se leyeron (${aD.c12.toFixed(2)} y ${aH.c12.toFixed(2)} en Kepler; `
          + `${e.desde.aplicado.toFixed(2)} y ${e.hacia.aplicado.toFixed(2)} en el plan): no se toca.`);
      }
      if (cent(aD.c13) !== cent(aD.c12) || cent(aH.c13) !== cent(aH.c12)) return no(`El U-A-5 ${e.folioTienda} trae c12 distinto de c13 en kdm5: no es como lo deja Kepler.`);
      if (cent(aD.c12) < monto) return no(`El U-A-5 ${e.folioTienda} aplicó ${aD.c12.toFixed(2)} al corte ${e.desde.corte}, menos de lo que se iba a mover.`);
      if (apps.reduce((x, a) => x + cent(a.c12), 0) !== total) return no(`Las aplicaciones del U-A-5 ${e.folioTienda} no suman su total: no es como lo deja Kepler.`);

      // ── Los dos cortes: el de más sigue de más, la caja destino sigue debiendo ──────────────────────────────
      const sD = await this.saldoDe(c, e.sucursal, { tipo: TIPO_CORTE, serie: SERIE_CORTE, folio: e.desde.corte });
      const sH = await this.saldoDe(c, e.sucursal, { tipo: TIPO_CORTE, serie: SERIE_CORTE, folio: e.hacia.corte });
      if (!sD || !sH) return no(`Kepler ${e.sucursal} no tiene el corte ${!sD ? e.desde.corte : e.hacia.corte}.`);
      if (sD.estatus === 'C' || sH.estatus === 'C') return no(`El corte ${sD.estatus === 'C' ? e.desde.corte : e.hacia.corte} está cancelado.`);
      if (sD.referencia !== e.desde.referencia || sH.referencia !== e.hacia.referencia) {
        return no(`Los cortes son «${sD.referencia}» y «${sH.referencia}» en Kepler, no «${e.desde.referencia}» y «${e.hacia.referencia}».`);
      }
      if (cent(sD.saldo) > -monto) return no(`El corte ${e.desde.corte} ya no está cobrado de más por ${(monto / 100).toFixed(2)} (debe ${sD.saldo.toFixed(2)}): no se toca.`);
      if (cent(sH.saldo) < monto) return no(`La caja ${e.hacia.referencia} ya no debe ${(monto / 100).toFixed(2)} (debe ${sH.saldo.toFixed(2)}): no se toca.`);

      // ── La póliza del cobro: un abono 115 por aplicación, en su renglón ─────────────────────────────────────
      const renglones: { tabla: string; poliza: number; renglon: number; cuenta: string; ca: string; importe: number }[] = [];
      for (const tb of [...new Set([h.fecha, h.capturado].filter(Boolean).map((f: string) => tablaDePoliza(f)))]) {
        if (!TABLA_POLIZA.test(tb)) continue;
        const ok = (await c.query(`SELECT to_regclass($1) IS NOT NULL AND has_table_privilege($1, 'SELECT') AS ok`, [`md.${tb}`])).rows[0].ok;
        if (!ok) continue;
        const r = (await c.query(
          `SELECT c1::int AS poliza, c10::int AS renglon, btrim(c3) AS cuenta, btrim(c4) AS ca, round(c5::numeric, 2)::float AS importe FROM md.${tb}
            WHERE c8 = $1 AND btrim(c15) = 'U' AND btrim(c16) = 'A' AND btrim(c17::text) = $2 AND btrim(c18::text) = $3 AND btrim(c19) = $4
            FOR UPDATE`,
          [POLIZA_INGRESOS, String(tipo), String(SERIE_COBRO), e.folioTienda])).rows as { poliza: number; renglon: number; cuenta: string; ca: string; importe: number }[];
        for (const p of r) renglones.push({ tabla: tb, ...p });
      }
      const polizas = new Set(renglones.map((p) => `${p.tabla}|${p.poliza}`));
      if (polizas.size !== 1) return no(`El U-A-5 ${e.folioTienda} tiene ${polizas.size} pólizas de ingresos: se esperaba una.`);
      const { tabla, poliza } = renglones[0];
      if (!TABLA_POLIZA.test(tabla)) return no(`Tabla de pólizas inválida: ${tabla}`);
      const abonos = renglones.filter((p) => p.cuenta === '115' && p.ca === 'A');
      const cargos = renglones.filter((p) => p.cuenta === '102' && p.ca === 'C');
      const sum = (xs: { importe: number }[]): number => xs.reduce((x, p) => x + cent(p.importe), 0);
      if (cargos.length !== 1 || sum(cargos) !== total || sum(abonos) !== total) {
        return no(`La póliza ${poliza} del U-A-5 ${e.folioTienda} no cuadra con el cobro (${abonos.length} abonos 115, ${cargos.length} cargos 102): no se toca.`);
      }
      const pD = abonos.filter((p) => p.renglon === aD.renglon);
      const pH = abonos.filter((p) => p.renglon === aH.renglon);
      if (pD.length !== 1 || pH.length !== 1 || cent(pD[0].importe) !== cent(aD.c12) || cent(pH[0].importe) !== cent(aH.c12)) {
        return no(`Los abonos 115 de la póliza ${poliza} no corresponden renglón por renglón a las aplicaciones del U-A-5 ${e.folioTienda}: no se toca.`);
      }

      // ── El acto: dos aplicaciones y sus dos abonos ──────────────────────────────────────────────────────────
      const m = monto / 100;
      for (const [renglon, signo] of [[aD.renglon, -1], [aH.renglon, 1]] as const) {
        const k = await c.query(
          `UPDATE md.kdm5 SET c12 = c12 + $6, c13 = c13 + $6
            WHERE c1 = $1 AND c2 = 'U' AND c3 = 'A' AND c4 = $2::numeric AND c5 = $3::numeric AND btrim(c6) = $4 AND c7 = $5::numeric`,
          [...llave, renglon, signo * m]);
        if (k.rowCount !== 1) throw new Error(`La aplicación ${renglon} del U-A-5 ${e.folioTienda} se actualizó ${k.rowCount} veces`);
        const p = await c.query(
          `UPDATE md.${tabla} SET c5 = c5 + $6, c9 = c9 + $6
            WHERE c1 = $1 AND c8 = $2 AND btrim(c15) = 'U' AND btrim(c16) = 'A' AND btrim(c17::text) = $3 AND btrim(c19) = $4
              AND c10 = $5::numeric AND btrim(c3) = '115' AND btrim(c4) = 'A'`,
          [poliza, POLIZA_INGRESOS, String(tipo), e.folioTienda, renglon, signo * m]);
        if (p.rowCount !== 1) throw new Error(`El abono ${renglon} de la póliza ${poliza} se actualizó ${p.rowCount} veces`);
      }

      // ── El efecto, antes de confirmar ──────────────────────────────────────────────────────────────────────
      const sD2 = await this.saldoDe(c, e.sucursal, { tipo: TIPO_CORTE, serie: SERIE_CORTE, folio: e.desde.corte });
      const sH2 = await this.saldoDe(c, e.sucursal, { tipo: TIPO_CORTE, serie: SERIE_CORTE, folio: e.hacia.corte });
      if (!sD2 || cent(sD2.saldo) !== cent(sD.saldo) + monto) throw new Error(`El corte ${e.desde.corte} quedó debiendo ${sD2?.saldo.toFixed(2)} y debía quedar en ${((cent(sD.saldo) + monto) / 100).toFixed(2)}: algo más se movió`);
      if (!sH2 || cent(sH2.saldo) !== cent(sH.saldo) - monto) throw new Error(`La caja ${e.hacia.corte} quedó debiendo ${sH2?.saldo.toFixed(2)} y debía quedar en ${((cent(sH.saldo) - monto) / 100).toFixed(2)}: algo más se movió`);
      const suma = (await c.query(
        `SELECT round(coalesce(sum(c12::numeric), 0), 2)::float AS s FROM md.kdm5
          WHERE c1 = $1 AND c2 = 'U' AND c3 = 'A' AND c4 = $2::numeric AND c5 = $3::numeric AND btrim(c6) = $4`, llave)).rows[0].s;
      if (cent(suma) !== total) throw new Error(`Las aplicaciones del U-A-5 ${e.folioTienda} suman ${Number(suma).toFixed(2)} y el cobro es por ${(total / 100).toFixed(2)}`);
      const cuadre = (await c.query(
        `SELECT round(coalesce(sum(CASE WHEN btrim(c4) = 'A' THEN c5::numeric ELSE 0 END), 0), 2)::float AS abonos,
                round(coalesce(sum(CASE WHEN btrim(c4) = 'C' THEN c5::numeric ELSE 0 END), 0), 2)::float AS cargos
           FROM md.${tabla} WHERE c1 = $1 AND c8 = $2 AND btrim(c15) = 'U' AND btrim(c16) = 'A' AND btrim(c17::text) = $3 AND btrim(c19) = $4`,
        [poliza, POLIZA_INGRESOS, String(tipo), e.folioTienda])).rows[0];
      if (cent(cuadre.abonos) !== total || cent(cuadre.cargos) !== total) throw new Error(`La póliza ${poliza} quedó con abonos ${cuadre.abonos} y cargos ${cuadre.cargos}: no cuadra`);

      try {
        await this.cerrar(c);
      } catch (err) {
        throw new Error(`COMMIT en duda: ${(err as Error).message}`);
      }
      this.logger.log(
        `Corte cobrado de más corregido: Kepler ${e.sucursal}/U-A-5/${e.folioTienda} movió ${m.toFixed(2)} del corte ${e.desde.corte} `
        + `(${sD.saldo.toFixed(2)}→${sD2.saldo.toFixed(2)}) a la caja ${e.hacia.corte} (${sH.saldo.toFixed(2)}→${sH2.saldo.toFixed(2)}); póliza ${POLIZA_INGRESOS} ${poliza} en ${tabla}.`,
      );
      return {
        estado: 'reasignado', poliza, tabla,
        desde: { corte: e.desde.corte, antes: sD.saldo, despues: sD2.saldo },
        hacia: { corte: e.hacia.corte, antes: sH.saldo, despues: sH2.saldo },
      };
    } catch (err) {
      await c.query('ROLLBACK').catch(() => undefined);
      const motivo = (err as Error).message;
      this.logger.error(`Reasignar el corte ${e.desde.corte} (${e.sucursal}/U-A-5/${e.folioTienda}) rechazado por Kepler: ${motivo}`);
      return { estado: 'rechazado', motivo, reintentable: REINTENTABLE.test(motivo) };
    } finally {
      c.release();
    }
  }
}
