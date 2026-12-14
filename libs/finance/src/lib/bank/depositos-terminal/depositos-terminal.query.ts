import type { Knex } from 'knex';

import { depositoDeTarjeta, esSuDeposito, llaveDeTerminal, type RenglonDescarga } from '../comisiones-kepler/comisiones-kepler.armador';
import { acreedoresDeLasCuentas, terminalesDeLaVentana } from '../comisiones-kepler/comisiones-kepler.query';
import { versionVigente, type IngresoVersion } from '../../budget/income-forecast.sql';
import {
  depositosYaCobrados, diaDeDeposito, diceTarjeta, referenciaDeCorte, sumaQueLoCobra, TOLERANCIA_CANDADO, vecinosDelDeposito, VENTANA_DIAS,
  type CalendarioBancario, type CorteKepler, type DepositoTerminal, type EntradaDepositosTerminal, type TurnoArqueo,
} from './detector';

/**
 * `[CB.103.1]` — **Lo que la pasada lee de la base para el detector de `[CB.102]`.** Dos piezas, a propósito:
 *
 *  1. `leerHechosDeDepositosTerminal` lee los HECHOS, sin decidir nada: los depósitos de terminal de la descarga, el mapa
 *     de terminales (`terminalesDeLaVentana`, el de `[CB.62.33]`), el arqueo del POS, los cortes `U-D-23-1` con CADA
 *     aplicación que recibieron y quién la capturó, los `U-A-5` de las cuentas de terminal y hasta dónde llega la
 *     descarga de cada cuenta. Todo de una vista o tabla principal del ODS (regla 1): nada se copia.
 *  2. `entradaDelDetector` (pura) decide con eso la entrada del detector, **apartando lo que escribió la Suite**: un
 *     cobro de la Suite no es «la tienda ya lo tecleó», y el saldo de un corte se mide sin lo que la Suite le aplicó.
 *     Sin eso, el depósito que la pasada escribió hoy detendría mañana a los demás depósitos de su día.
 *
 * ── Las ventanas ────────────────────────────────────────────────────────────────────────────────────────────────
 * Los días de venta que se evalúan van de `desde − VENTANA_DIAS` a `hasta + VENTANA_DIAS`: los cinco de cada lado no se
 * publican (los descarta el servicio), pero se evalúan para que un depósito que cuadra con un día vecino se vea en los
 * dos (`deposito_en_dos_dias`) y no se le atribuya a uno por no haber mirado el otro. Los depósitos, de un día después
 * del primer día evaluado a `hasta + VENTANA_DIAS`; los `U-A-5`, siete días más a cada lado (el candado mira ±7).
 * `[CB.104]` ⛔ Medido en vivo el 2026-12-07: con los depósitos topados en `hasta`, en un mes ya cerrado los últimos cinco
 * días salían SIEMPRE «falta la descarga» (39 en noviembre) aunque diciembre ya estuviera subido: sus depósitos llegan
 * de D+1 a D+5. En la pasada `hasta` es hoy, así que la ventana de la derecha cae en el futuro y no cambia nada.
 */

type Db = Knex | Knex.Transaction;

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const masDias = (f: string, n: number): string => new Date(Date.parse(`${f}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const t = (v: unknown): string => String(v ?? '').trim();
const r2 = (n: number): number => Math.round(n * 100) / 100;

/** Un depósito de terminal, con la liga a su movimiento del libro (`bank_movements`) para la pantalla. */
export interface DepositoLeido extends DepositoTerminal {
  movimiento: string | null;
}

/** Una aplicación (`kdm5` vigente) que recibió un corte, con el documento que la hizo. */
export interface AplicacionLeida {
  /** `U-A-5`, `U-A-7`, …: `c2-c3-c4` del documento que aplica. */
  doc: string;
  folio: string;
  /** `kdm1.c45` del documento (la clave de tesorería de Kepler). */
  clave: string;
  /** `kdm1.c67`. */
  capturista: string;
  /** `[CB.103.2]` `kdm1.c11` del documento: la tienda rotula ahí si el cobro es tarjeta (`diceTarjeta`). */
  referencia: string;
  aplicado: number;
}

export interface CorteLeido {
  sucursal: string;
  folio: string;
  referencia: string;
  importe: number;
  estatus: string;
  aplicaciones: AplicacionLeida[];
}

/** Un `U-A-5` vivo de una cuenta de terminal. */
export interface CobroLeido {
  sucursal: string;
  folio: string;
  clave: string;
  importe: number;
  fecha: string;
  capturista: string;
}

export interface HechosDepositosTerminal {
  /** El rango que se pidió: los días de venta que el servicio puede escribir. */
  desde: string;
  hasta: string;
  depositos: DepositoLeido[];
  terminales: Map<string, { sucursal: string }>;
  turnos: TurnoArqueo[];
  cortes: CorteLeido[];
  cobros: CobroLeido[];
  descargaHasta: Map<string, string>;
  /** Etiqueta de la cuenta en la Suite (`account_label`) → su clave en Kepler (`kdb1.c1` = `kdm1.c45`). */
  claveDe: Map<string, string>;
  /** `[CB.102.3]` Los días inhábiles bancarios declarados (`calendarioBancarioDe`); `null` si nadie los declaró. */
  calendario?: CalendarioBancario | null;
}

/**
 * `[CB.102.3]` El calendario bancario de la versión vigente del pronóstico de ingresos, que es donde Finanzas declara
 * los días inhábiles (`parametros.inhabiles`, el mismo dato que usa la capacidad de pago). ⛔ Si la versión no trae la
 * lista, no es «ningún feriado»: es que nadie lo dijo, y la regla de calendario no se aplica (`null`).
 */
export function calendarioBancarioDe(v: IngresoVersion | null): CalendarioBancario | null {
  const x = (v?.parametros as { inhabiles?: unknown } | undefined)?.inhabiles;
  if (!v || !Array.isArray(x) || !FECHA.test(v.desde) || !FECHA.test(v.hasta)) return null;
  return { desde: v.desde, hasta: v.hasta, inhabiles: new Set(x.filter((d): d is string => typeof d === 'string' && FECHA.test(d))), fuente: v.nombre };
}

/** El capturista con el que firma el escritor (`CAPTURISTA_SUITE` del armador). Literal para no importar el armador aquí. */
const SUITE = 'SUITE';

/**
 * Los hechos, del ODS y de la descarga del banco. Sólo lee. Las consultas entran a los índices medidos el 2026-12-06:
 * `kdm1` por `c9::date` (cortes, parcial `U-D`) y por `btrim(c45)` (cobros); `kdm5` por su llave de cargo; el arqueo y
 * las aplicaciones son tablas chicas (≈7 mil y ≈82 mil filas).
 */
export async function leerHechosDeDepositosTerminal(
  db: Db, tenantId: string, rango: { desde: string; hasta: string },
): Promise<HechosDepositosTerminal> {
  const { desde, hasta } = rango;
  if (!FECHA.test(desde) || !FECHA.test(hasta) || desde > hasta) throw new Error(`Rango inválido: ${desde} a ${hasta}`);
  const d0 = masDias(desde, -VENTANA_DIAS);
  // [CB.104] El último día que se lee: los depósitos de los días del rango llegan hasta D+5.
  const d9 = masDias(hasta, VENTANA_DIAS);
  const vacio: HechosDepositosTerminal = {
    desde, hasta, depositos: [], terminales: new Map(), turnos: [], cortes: [], cobros: [], descargaHasta: new Map(), claveDe: new Map(),
  };

  // 1) Los depósitos de terminal: los reconoce `depositoDeTarjeta` (`[CB.62.9]`), la misma regla de las comisiones.
  const lineas = (await db.raw(`
    SELECT l.id::text AS id, ba.account_label AS cuenta, to_char(l.movement_date, 'YYYY-MM-DD') AS fecha, l.seq,
           l.concept AS concepto, l.amount_in::float AS entra, l.amount_out::float AS sale, bm.id::text AS movimiento
      FROM finance.bank_statement_lines l
      JOIN finance.bank_accounts ba ON ba.id = l.bank_account_id
      LEFT JOIN finance.bank_movements bm ON bm.tenant_id = l.tenant_id AND bm.client_uuid = 'banco:' || l.line_key AND bm.deleted_at IS NULL
     WHERE l.tenant_id = ? AND l.movement_date BETWEEN ?::date AND ?::date AND ba.account_label IS NOT NULL AND l.amount_in > 0`,
  [tenantId, masDias(d0, 1), d9])).rows as (RenglonDescarga & { movimiento: string | null })[];
  const depositos: DepositoLeido[] = [];
  for (const r of lineas) {
    const tj = depositoDeTarjeta({ concepto: r.concepto, entra: Number(r.entra), sale: Number(r.sale) });
    if (!tj) continue;
    depositos.push({
      id: r.id, cuenta: t(r.cuenta), fecha: r.fecha, importe: Number(r.entra), terminal: tj.terminal, clase: tj.clase, movimiento: r.movimiento ?? null,
    });
  }
  if (!depositos.length) return vacio;
  const cuentas = [...new Set(depositos.map((x) => x.cuenta))].sort();

  // 2) Hasta dónde llegó la descarga de cada cuenta (cualquier renglón, no sólo depósitos). ⛔ Topado en `d9`: los
  //    depósitos se leyeron hasta ahí, y decirle al detector que la descarga sigue le haría buscar combinaciones sin
  //    los depósitos que faltan (un día al final del rango «cuadraría» con lo que sí se leyó).
  const descargaHasta = new Map<string, string>(((await db.raw(`
    SELECT ba.account_label AS cuenta, to_char(least(max(l.movement_date), ?::date), 'YYYY-MM-DD') AS hasta
      FROM finance.bank_statement_lines l JOIN finance.bank_accounts ba ON ba.id = l.bank_account_id
     WHERE l.tenant_id = ? AND ba.account_label = ANY(?) GROUP BY 1`, [d9, tenantId, cuentas])).rows as { cuenta: string; hasta: string }[])
    .map((r) => [t(r.cuenta), r.hasta]));

  // 3) La clave de Kepler de cada cuenta: la misma resolución que `analytics.kepler_bank_movements` y los traspasos
  //    (la clave igual a la etiqueta, o la que termina en ella). El escritor busca la plantilla y el candado por `c45`.
  const claveDe = new Map<string, string>(((await db.raw(`
    WITH kb AS (
      SELECT DISTINCT ON (btrim(c1)) btrim(c1) AS clave FROM kepler_ods.kdb1
       WHERE btrim(coalesce(c1, '')) <> '' AND btrim(c5) LIKE '102%' ORDER BY btrim(c1), sucursal)
    SELECT e.etiqueta, (SELECT kb.clave FROM kb WHERE kb.clave = e.etiqueta OR (length(e.etiqueta) >= 3 AND kb.clave LIKE '%' || e.etiqueta)
                         ORDER BY (kb.clave = e.etiqueta) DESC, length(kb.clave) LIMIT 1) AS clave
      FROM unnest(?::text[]) AS e(etiqueta)`, [cuentas])).rows as { etiqueta: string; clave: string | null }[])
    .filter((r) => r.clave).map((r) => [t(r.etiqueta), t(r.clave)]));
  const etiquetaDe = new Map([...claveDe].map(([e, c]) => [c, e]));
  const claves = [...etiquetaDe.keys()];

  // 4) Qué sucursal es cada terminal: el mapa de las comisiones, derivado en su ventana ancha y guardado una hora.
  const terminales = await terminalesDeLaVentana(db, tenantId, cuentas, hasta, await acreedoresDeLasCuentas(db, cuentas, hasta));
  const sucursales = [...new Set([...terminales.values()].map((x) => x.sucursal))].sort();
  if (!sucursales.length) return { ...vacio, depositos, descargaHasta, claveDe };

  // 5) El arqueo del POS: lo que cada caja cobró con tarjeta cada día (crédito y débito sumados).
  const turnos: TurnoArqueo[] = ((await db.raw(`
    SELECT btrim(sucursal) AS sucursal, to_char(c5::date, 'YYYY-MM-DD') AS dia, btrim(c2::text) AS caja, btrim(c3::text) AS folio,
           (coalesce(c16, 0)::numeric + coalesce(c17, 0)::numeric)::float AS tarjeta, to_char(c10::date, 'YYYY-MM-DD') AS cierre
      FROM kepler_ods.kdpv_folio_caja
     WHERE btrim(c1) = btrim(sucursal) AND btrim(sucursal) = ANY(?) AND c5::date BETWEEN ?::date AND ?::date`,
  [sucursales, d0, d9])).rows as { sucursal: string; dia: string; caja: string; folio: string; tarjeta: number; cierre: string | null }[])
    .map((r) => ({
      sucursal: r.sucursal, dia: r.dia, caja: r.caja, folio: r.folio, tarjeta: Number(r.tarjeta),
      cerrado: !!r.cierre && r.cierre !== '1800-01-01',
    }));

  // 6) Los cortes de esos días (un día más a cada lado: el corte puede fecharse al cerrar) y lo que recibió cada uno.
  const cabeceras = (await db.raw(`
    SELECT btrim(h.sucursal) AS sucursal, btrim(h.c6) AS folio, btrim(coalesce(h.c11, '')) AS referencia, h.c16::float AS importe,
           btrim(coalesce(h.c43, '')) AS estatus
      FROM kepler_ods.kdm1 h
     WHERE h.c2 = 'U' AND h.c3 = 'D' AND h.c9::date BETWEEN ?::date AND ?::date AND h.c4::integer = 23 AND h.c5::integer = 1
       AND btrim(h.c1) = btrim(h.sucursal) AND btrim(h.sucursal) = ANY(?)`,
  [masDias(d0, -1), masDias(d9, 1), sucursales])).rows as Omit<CorteLeido, 'aplicaciones'>[];
  const cortes = new Map<string, CorteLeido>(cabeceras.map((c) => [`${c.sucursal}|${c.folio}`, { ...c, importe: Number(c.importe), aplicaciones: [] }]));
  if (cortes.size) {
    const apl = (await db.raw(`
      SELECT k.sucursal AS sucursal, btrim(k.c11) AS corte, k.c13::float AS aplicado,
             btrim(k.c2) || '-' || btrim(k.c3) || '-' || btrim(k.c4::text) AS doc, btrim(k.c6) AS folio,
             btrim(coalesce(h.c45, '')) AS clave, btrim(coalesce(h.c67, '')) AS capturista, btrim(coalesce(h.c11, '')) AS referencia
        FROM analytics.kepler_kdm5_vigente k
        LEFT JOIN kepler_ods.kdm1 h ON h.sucursal = k.sucursal AND h.c1 = k.c1 AND h.c2 = k.c2 AND h.c3 = k.c3 AND h.c4 = k.c4
                                   AND h.c5 = k.c5 AND h.c6 = k.c6
       WHERE k.c2 = 'U' AND btrim(k.c1) = ANY(?) AND btrim(k.c8) = 'D' AND btrim(k.c9::text) = '23' AND btrim(k.c10::text) = '1'
         AND btrim(k.c11) = ANY(?)`,
    [sucursales, [...new Set(cabeceras.map((c) => c.folio))]])).rows as (AplicacionLeida & { sucursal: string; corte: string })[];
    for (const a of apl) {
      cortes.get(`${t(a.sucursal)}|${a.corte}`)?.aplicaciones.push({
        doc: a.doc, folio: a.folio, clave: a.clave, capturista: a.capturista, referencia: a.referencia ?? '', aplicado: Number(a.aplicado),
      });
    }
  }

  // 7) Los U-A-5 vivos de las cuentas de terminal (el candado de [CB.102.2]), con quién los capturó.
  const cobros: CobroLeido[] = !claves.length ? [] : ((await db.raw(`
    SELECT btrim(sucursal) AS sucursal, btrim(c6) AS folio, btrim(c45) AS clave, c16::float AS importe,
           to_char(c9::date, 'YYYY-MM-DD') AS fecha, btrim(coalesce(c67, '')) AS capturista
      FROM kepler_ods.kdm1
     WHERE btrim(coalesce(c45, '')) <> '' AND btrim(c45) = ANY(?) AND c2 = 'U' AND c3 = 'A' AND c4::integer = 5
       AND btrim(c1) = btrim(sucursal) AND btrim(coalesce(c43, '')) <> 'C' AND c9::date BETWEEN ?::date AND ?::date`,
  [claves, masDias(d0, -7), masDias(d9, 7)])).rows as CobroLeido[]).map((c) => ({ ...c, importe: Number(c.importe) }));

  // 8) [CB.102.3] El calendario bancario declarado (sólo lectura; una tabla chica).
  const calendario = calendarioBancarioDe(await versionVigente(db as Knex.Transaction, tenantId));

  return { desde, hasta, depositos, terminales, turnos, cortes: [...cortes.values()], cobros, descargaHasta, claveDe, calendario };
}

/** Los cobros que escribió la Suite: firmados con su capturista, o con su folio en la bitácora. */
export interface LoDeLaSuite {
  /** `sucursal|folio` de los `U-A-5` que la bitácora tiene escritos. */
  folios: ReadonlySet<string>;
}

const esUA5 = (doc: string): boolean => doc === 'U-A-5';

/**
 * La entrada del detector, desde los hechos. Pura.
 *
 * ⛔ **Lo de la Suite se aparta en tres lugares**, y en los tres por la misma razón —un cobro de la Suite no es un
 * hecho de la tienda—: no cuenta como depósito ya cobrado (`cobrados`), no marca el corte como cobrado con tarjeta
 * (`conTarjeta`), y lo que aplicó se le devuelve al saldo del corte (el saldo «antes de la Suite»). El escritor relee
 * todo en el Kepler vivo antes de escribir: aquí sólo se decide qué intentar.
 *
 * `[CB.103.2]` **Sólo la tarjeta detiene un día**, nunca el efectivo que la tienda sigue tecleando al corte:
 *  - `conTarjeta` = el corte recibió un `U-A-5` de la tienda **rotulado tarjeta** (`diceTarjeta`), de cualquier cuenta.
 *    Antes era cualquier `U-A-5` desde una cuenta de terminal, y esas cuentas reciben también Practicaja,
 *    transferencias y efectivo: con DDT1 habría detenido 30 de 54 días de noviembre; ahora, ninguno.
 *  - `cobrados` = el candado de un depósito y el **sumado** (`depositosYaCobrados` con la sucursal de cada depósito).
 */
export function entradaDelDetector(
  h: HechosDepositosTerminal, suite: LoDeLaSuite,
  /** `[CB.102.3]` Las sucursales con la regla de calendario encendida. Sin calendario declarado, no se aplica en ninguna. */
  conCalendario: ReadonlySet<string> = new Set(),
): EntradaDepositosTerminal {
  const deLaSuite = (sucursal: string, folio: string, capturista: string): boolean =>
    capturista === SUITE || suite.folios.has(`${sucursal}|${folio}`);
  const etiquetaDe = new Map([...h.claveDe].map(([e, c]) => [c, e]));

  const cortes: CorteKepler[] = h.cortes.filter((c) => c.estatus !== 'C').map((c) => {
    let aplicado = 0;
    let conTarjeta = false;
    for (const a of c.aplicaciones) {
      const suya = esUA5(a.doc) && deLaSuite(c.sucursal, a.folio, a.capturista);
      if (!suya) aplicado += a.aplicado;
      if (esUA5(a.doc) && !suya && diceTarjeta(a.referencia)) conTarjeta = true;
    }
    return { sucursal: c.sucursal, folio: c.folio, referencia: c.referencia, saldo: r2(c.importe - aplicado), conTarjeta };
  });

  const deLaTienda = h.cobros
    .filter((c) => !deLaSuite(c.sucursal, c.folio, c.capturista) && etiquetaDe.has(c.clave))
    .map((c) => ({ cuenta: etiquetaDe.get(c.clave) as string, importe: c.importe, fecha: c.fecha, sucursal: c.sucursal }));

  return {
    depositos: h.depositos,
    terminales: h.terminales,
    turnos: h.turnos,
    cortes,
    cobrados: depositosYaCobrados(h.depositos, deLaTienda, undefined, { sucursalDe: sucursalDelDeposito(h) }),
    descargaHasta: h.descargaHasta,
    calendario: h.calendario && conCalendario.size
      ? { bancario: h.calendario, sucursales: conCalendario, diasConDeposito: new Set(h.depositos.map((x) => diaDeDeposito(x.cuenta, x.terminal, x.fecha))) }
      : null,
  };
}

/** `[CB.103.3]` Un depósito que la Suite ya escribió en Kepler, para el vigía. */
export interface EscritoDeLaSuite {
  /** El renglón del banco (`statement_line_id`). */
  deposito: string;
  sucursal: string;
  /** El `U-A-5` de la Suite. */
  folio: string;
  diaVenta: string;
}

/** Con qué regla se vio que la tienda volvió a cobrar un depósito: las mismas tres del candado. */
export type ReglaCobroDoble = 'mismo_importe' | 'sumado' | 'rotulo_en_el_corte';

/** `[CB.103.3]` Un depósito que la Suite cobró en Kepler y que la tienda volvió a cobrar. */
export interface CobroDobleTerminal {
  deposito: DepositoLeido;
  sucursal: string;
  diaVenta: string;
  folioSuite: string;
  /**
   * Los `U-A-5` de la tienda que lo cobran otra vez, con la sucursal de su Kepler (cada sucursal tiene su base) y su
   * importe —el del documento; en el rótulo, lo que aplicó a ese corte—, para descartar un aviso falso de un vistazo.
   */
  cobrosTienda: CobroDeLaTiendaVisto[];
  regla: ReglaCobroDoble;
}

export interface CobroDeLaTiendaVisto { sucursal: string; folio: string; importe: number }

export interface VigiaCobrosDobles {
  /** Escritos de la Suite cuyo depósito está en los hechos leídos: los únicos que se pudieron vigilar. */
  vigilados: number;
  /** Escritos cuyo depósito quedó fuera de la ventana leída: NO se vigilaron (se dice, no se cuenta como limpio). */
  fueraDeLaVentana: number;
  dobles: CobroDobleTerminal[];
}

/**
 * `[CB.103.3]` — **El vigía del cobro doble: lo que la Suite escribió y la tienda volvió a teclear.** Pura.
 *
 * El candado (`depositosYaCobrados` y el escritor, `[CB.102.2]`–`[CB.103.2]`) cubre un solo orden: la tienda teclea
 * ANTES y la Suite cede. El otro orden —la Suite escribe y después la tienda teclea el mismo depósito, por costumbre, o
 * porque se apagó su sucursal y volvió a capturar— sobrecobra el corte y **ningún candado lo puede impedir**: la Suite
 * ya escribió. Se ve con las mismas tres reglas del candado, al revés, sobre cada depósito que la Suite escribió:
 *  1. `mismo_importe`: un `U-A-5` de la tienda que es «su depósito» (`esSuDeposito`, $1, ±7 días);
 *  2. `sumado`: uno que lo cobra sumado con 1 o 2 vecinos de su misma sucursal (`sumaQueLoCobra`);
 *  3. `rotulo_en_el_corte`: uno rotulado «tarjeta» (`diceTarjeta`) aplicado a un corte de la sucursal y el día de venta
 *     que la Suite cobró —a cualquier caja del día: la tienda aplica a una caja cualquiera (anexo DT §2.2, punto 5)—.
 *
 * ⛔ Errar aquí es avisar de más, nunca callar: un aviso falso lo descarta una persona en un minuto; un cobro doble
 * callado deja el corte sobrecobrado. Lo de la Suite se aparta como en `entradaDelDetector` (capturista o folio en la
 * bitácora). Un escrito cuyo depósito no está en los hechos leídos se cuenta aparte (`fueraDeLaVentana`), no como
 * vigilado: el recorte se declara.
 */
export function cobrosDoblesDeLaSuite(h: HechosDepositosTerminal, escritos: readonly EscritoDeLaSuite[]): VigiaCobrosDobles {
  const folios = new Set(escritos.map((e) => `${e.sucursal}|${e.folio}`));
  const deLaSuite = (sucursal: string, folio: string, capturista: string): boolean =>
    capturista === SUITE || folios.has(`${sucursal}|${folio}`);
  const etiquetaDe = new Map([...h.claveDe].map(([e, c]) => [c, e]));
  const tienda = h.cobros
    .filter((c) => !deLaSuite(c.sucursal, c.folio, c.capturista) && etiquetaDe.has(c.clave))
    .map((c) => ({ cuenta: etiquetaDe.get(c.clave) as string, importe: c.importe, fecha: c.fecha, sucursal: c.sucursal, folio: c.folio }));
  const porId = new Map(h.depositos.map((d) => [d.id, d]));
  const sucursalDe = sucursalDelDeposito(h);
  const corteDe = new Map(h.cortes.map((c) => [`${c.sucursal}|${c.referencia}`, c]));
  const cortesDelDia = (sucursal: string, dia: string): CorteLeido[] => h.turnos
    .filter((x) => x.sucursal === sucursal && x.dia === dia)
    .map((x) => corteDe.get(`${sucursal}|${referenciaDeCorte(x.caja, x.folio)}`))
    .filter((c): c is CorteLeido => !!c);

  const out: VigiaCobrosDobles = { vigilados: 0, fueraDeLaVentana: 0, dobles: [] };
  for (const e of escritos) {
    const d = porId.get(e.deposito);
    if (!d) { out.fueraDeLaVentana++; continue; }
    out.vigilados++;
    const caso = (regla: ReglaCobroDoble, cobros: CobroDeLaTiendaVisto[]): void => {
      const unicos = [...new Map(cobros.map((c) => [`${c.sucursal}|${c.folio}`, { sucursal: c.sucursal, folio: c.folio, importe: c.importe }])).values()]
        .sort((a, b) => a.sucursal.localeCompare(b.sucursal) || a.folio.localeCompare(b.folio));
      out.dobles.push({ deposito: d, sucursal: e.sucursal, diaVenta: e.diaVenta, folioSuite: e.folio, cobrosTienda: unicos, regla });
    };
    const uno = tienda.filter((u) => esSuDeposito(u, d, TOLERANCIA_CANDADO));
    if (uno.length) { caso('mismo_importe', uno); continue; }
    const s = sucursalDe(d);
    const vecinos = s ? vecinosDelDeposito(d, h.depositos, sucursalDe) : [];
    const suma = vecinos.length ? tienda.filter((u) => u.sucursal === s && sumaQueLoCobra(d, vecinos, u)) : [];
    if (suma.length) { caso('sumado', suma); continue; }
    const rotulados = cortesDelDia(e.sucursal, e.diaVenta).flatMap((c) => c.aplicaciones)
      .filter((a) => esUA5(a.doc) && !deLaSuite(e.sucursal, a.folio, a.capturista) && diceTarjeta(a.referencia));
    if (rotulados.length) caso('rotulo_en_el_corte', rotulados.map((a) => ({ sucursal: e.sucursal, folio: a.folio, importe: a.aplicado })));
  }
  return out;
}

/** `[CB.103.6]` Un corte que quedó cobrado de más por la tarjeta que la Suite ya le había aplicado. */
export interface CorteCobradoDeMas {
  sucursal: string;
  corte: string;
  /** `Caja k-f`: la caja y el turno del corte. */
  referencia: string;
  importe: number;
  /** Lo aplicado al corte por todos los documentos vigentes. */
  aplicado: number;
  /** Cuánto pasa del corte, hasta lo que aplicó la Suite (lo que la Suite explica). */
  deMas: number;
  /** La tarjeta que la Suite aplicó a ese corte, y con qué folios. */
  tarjetaSuite: number;
  foliosSuite: string[];
  /** Lo que aplicó la tienda (u otro documento que no es de la Suite) a ese corte. */
  deLaTienda: { doc: string; folio: string; aplicado: number; referencia: string }[];
}

/** `[CB.103.6]` Lo que tiene que pasarse un corte para avisar: un peso (los redondeos de Kepler no gritan). */
export const TOLERANCIA_CORTE_DE_MAS = 1;

/**
 * `[CB.103.6]` — **El corte cobrado de más por la tarjeta que la Suite ya cobró.** Pura.
 *
 * El vigía (`cobrosDoblesDeLaSuite`) ve a la tienda volver a teclear el DEPÓSITO. No ve otra forma del mismo error,
 * medida en la 06 el 2026-12-09: la tienda aplica su depósito de EFECTIVO al corte completo —efectivo y tarjeta—
 * después de que la Suite ya le aplicó la tarjeta, y Kepler lo deja pasar del saldo. El corte queda en negativo por
 * exactamente la tarjeta de la Suite (las cajas 1 y 2 del 2-dic: −$19,233.65 y −$1,712.31, los dos iguales al arqueo),
 * y la caja a la que la tienda mandó la tarjeta queda debiendo lo mismo. Por día se compensa; por corte, no, y nadie lo
 * reasigna solo.
 *
 * Avisa de un corte cuando: la Suite le aplicó tarjeta, quedó en negativo por más de `TOLERANCIA_CORTE_DE_MAS`, y ningún
 * cobro doble del vigía lo explica (si la tienda volvió a teclear el depósito, el aviso es ése y el cancelador lo
 * arregla). Lo de más se cuenta hasta lo que aplicó la Suite: lo que pase de eso no es de la tarjeta.
 * ⛔ Errar aquí es avisar de más, como el vigía: no escribe nada, sólo nombra el corte y los dos documentos.
 */
export function cortesCobradosDeMas(
  h: Pick<HechosDepositosTerminal, 'cortes'>, escritos: readonly EscritoDeLaSuite[], dobles: readonly CobroDobleTerminal[],
): CorteCobradoDeMas[] {
  const folios = new Set(escritos.map((e) => `${e.sucursal}|${e.folio}`));
  const deLaSuite = (sucursal: string, a: AplicacionLeida): boolean =>
    esUA5(a.doc) && (a.capturista === SUITE || folios.has(`${sucursal}|${a.folio}`));
  const yaNombrados = new Set(dobles.flatMap((d) => d.cobrosTienda.map((c) => `${c.sucursal}|${c.folio}`)));
  const cent = (n: number): number => Math.round(n * 100);
  const out: CorteCobradoDeMas[] = [];
  for (const c of h.cortes) {
    if (c.estatus === 'C') continue;
    const suite = c.aplicaciones.filter((a) => deLaSuite(c.sucursal, a));
    const tarjeta = suite.reduce((s, a) => s + cent(a.aplicado), 0);
    if (tarjeta <= 0) continue;
    const otros = c.aplicaciones.filter((a) => !deLaSuite(c.sucursal, a));
    if (otros.some((a) => yaNombrados.has(`${c.sucursal}|${a.folio}`))) continue;
    const aplicado = c.aplicaciones.reduce((s, a) => s + cent(a.aplicado), 0);
    const pasa = aplicado - cent(c.importe);
    if (pasa <= cent(TOLERANCIA_CORTE_DE_MAS)) continue;
    out.push({
      sucursal: c.sucursal, corte: c.folio, referencia: c.referencia, importe: c.importe, aplicado: aplicado / 100,
      deMas: Math.min(pasa, tarjeta) / 100, tarjetaSuite: tarjeta / 100,
      foliosSuite: [...new Set(suite.map((a) => a.folio))].sort(),
      deLaTienda: otros.map((a) => ({ doc: a.doc, folio: a.folio, aplicado: a.aplicado, referencia: a.referencia }))
        .sort((a, b) => b.aplicado - a.aplicado),
    });
  }
  return out.sort((a, b) => a.sucursal.localeCompare(b.sucursal) || a.corte.localeCompare(b.corte));
}

/** `[CB.103.2]` La sucursal de un depósito: la de su terminal (`[CB.62.33]`). La usan el candado sumado y la pasada. */
export function sucursalDelDeposito(h: Pick<HechosDepositosTerminal, 'terminales'>): (d: DepositoTerminal) => string | undefined {
  return (d) => h.terminales.get(llaveDeTerminal(d.cuenta, d.terminal))?.sucursal;
}
