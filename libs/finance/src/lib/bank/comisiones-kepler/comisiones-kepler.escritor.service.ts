import { Injectable, Logger } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantContextService, TenantKnexService, toMxDateKey, todayMx } from '@megadulces/platform-core';

import { KeplerGastoSinkAdapter } from '../../expense-proofs/comprobacion-kepler/kepler-gasto-sink.adapter';
import { KeplerSolicitudGastoSinkAdapter } from '../../expense-proofs/solicitud-kepler/kepler-solicitud-gasto-sink.adapter';
import { KeplerPagoSinkAdapter } from '../../payment-calendar/kepler-pago/kepler-pago-sink.adapter';
import { entregasDelDia, marcaDeComisiones, type EntregasDelDia, type PagoDeCargo } from './comisiones-kepler.escritor';
import { ComisionesKeplerService } from './comisiones-kepler.service';
import { leerGastoDeFinanzas, type DiaPropuesta, type PropuestaComisiones } from './comisiones-kepler.query';
// `[CB.62.45]` tramo 2: el origen es parte de la LLAVE, así que su tipo se importa en vez de re-declararse.
import type { OrigenDelDia } from './comisiones-kepler.armador';
// `[CB.62.11b]` La decisión de qué pagos le faltan al gasto de Finanzas vive en su pieza pura, con sus pruebas.
import { gastoDeFinanzasDelDia, pagosQueFaltan, type GastoDeFinanzas } from './terminar-gasto-de-finanzas';
// `[CB.62.35]` El freno del reintento (escalera de esperas, tope y a quién espera) vive en su pieza pura.
import { ESTADO_DECLARADO, TOPE_INTENTOS, escaleraSql, notaDeDiaDeclarado } from './comisiones-kepler.reintento';

/**
 * `[CB.62.4]` C2 — **La Suite escribe en Kepler las comisiones de la terminal que nadie ha capturado.**
 *
 * Plan: `docs/IMPLEMENTACION/FASES/FASE_CB_CONCILIACION_BANCARIA.md` §9.5.
 *
 * ⛔ **Este servicio NO escribe en Kepler.** Encadena a los tres que ya saben hacerlo, cada uno con sus propios
 * candados, su plantilla por servidor y su `GRANT`:
 *
 *   1. `KeplerSolicitudGastoSinkAdapter` → la solicitud `X-A-15`, que **nace en `A`** (medido: 16 vivas así);
 *   2. `KeplerGastoSinkAdapter` → el gasto `X-A-10` con su póliza D y sus acumulados, que de paso **deja la
 *      solicitud en `F` con saldo 0** (por eso nace en `A` y no en `F`);
 *   3. `KeplerPagoSinkAdapter` → un `X-D-26` por cargo del banco, con su `kdm5`, su póliza E y su `kdxf`
 *      aplicado contra la CxP del gasto, que queda en 0.
 *
 * Lo que este servicio aporta es lo único que los tres no saben: **qué días van**, con qué cargos, de qué
 * sucursal y de qué día de venta. Eso lo decide el armador de CB.62 (C0/C1) y lo traduce `entregasDelDia`.
 *
 * ── Los diales, y los cinco tienen que estar abiertos ────────────────────────────────────────────────────────
 *   1. `KEPLER_COMISIONES_TERMINAL=encendida` (apagado por default): el freno de este proceso;
 *   2. los interruptores de los tres escritores (`KEPLER_GASTO_SOLICITUD`, `KEPLER_GASTO_COMPROBACION`,
 *      `KEPLER_PAGO_ESCRITURA`) — los revisa cada uno en su `entregar`, no este servicio;
 *   3. el renglón `comisiones_terminal` de `commercial.kepler_push_switch`, por sucursal, con su tope del día;
 *   4. ⭐ **D3: `finance.bank_accounts.comisiones_kepler_desde`, por CUENTA y con fecha.** Una cuenta sin fecha
 *      la sigue capturando Finanzas; un cargo anterior a esa fecha es atraso de Finanzas y no se escribe;
 *   5. los `GRANT` en el Kepler de la sucursal (`ops/prod/kepler-grants/cb62_comisiones_terminal.sql`).
 *
 * ── Qué tan cerrados están los tres candados contra duplicados ───────────────────────────────────────────────
 * `candadosDelDia` (pago capturado · comisión ya en un gasto de Finanzas · cualquier captura de Finanzas ese día)
 * corre sobre el **ODS**, que replica el Kepler de cada sucursal con minutos de retraso (medido el 2026-11-26:
 * trae documentos capturados HOY en 00, 05, 06 y 08). La propuesta se vuelve a leer **dentro de este método**,
 * nunca de una caché de la pantalla, y encima la solicitud se busca por su **marca en el Kepler vivo** antes de
 * escribir (eso sí es tiempo real, y es lo que impide que la Suite escriba dos veces).
 *
 * ⚠️ **Lo que queda abierto y se declara, no se dibuja como cerrado:** la ventana del retraso del ODS contra una
 * persona de Finanzas capturando ESE día en ESE minuto. Lo que de verdad la cierra es **D3**: la cuenta pasa a la
 * Suite y Finanzas deja de capturarla. Por eso el dial 4 es por cuenta, y por eso no se enciende una cuenta sin
 * avisarle a Finanzas.
 */

/** El tipo del renglón de `commercial.kepler_push_switch`. */
export const TIPO_INTERRUPTOR_COMISIONES = 'comisiones_terminal';

/** Los estados desde los que un día SE PUEDE retomar. `escrito` y `en_duda` no están, a propósito. */
export const ESTADOS_RETOMABLES = ['pendiente', 'reintento', 'rechazado'] as const;

/** `[CB.62.35]` ¿El día quedó en un estado que se vuelve a intentar solo? */
export function esRetomable(estado: string | undefined): boolean {
  return estado !== undefined && (ESTADOS_RETOMABLES as readonly string[]).includes(estado);
}

/**
 * `[CB.62.35]` Le pone CITA (`next_at`) al día que queda para reintentar, desde la misma escalera
 * que la pieza pura. Agotada la escalera el `CASE` devuelve NULL, `make_interval` propaga NULL y
 * el día queda sin cita: el próximo reclamo lo **declara** en vez de reintentarlo.
 * ⛔ Si quien llama ya trae su propio `next_at`, manda el suyo.
 */
export function conCita(trx: Trx, campos: Record<string, unknown>): Record<string, unknown> {
  if ('next_at' in campos || !esRetomable(campos['estado'] as string | undefined)) return campos;
  return { ...campos, next_at: trx.raw(`now() + make_interval(mins => ${escaleraSql()})`) };
}

/** Un renglón de la bitácora que quedó a medias. */
export interface DiaEnReintento {
  sucursal: string;
  /** ⛔ Viene de una columna `date`: puede llegar como `Date`. Normalizar con `toMxDateKey` antes de comparar. */
  dia_venta: string | Date;
  acreedor: string;
  /**
   * ⛔⛔ `[CB.62.45]` **Parte de la llave desde el tramo 2, y hace falta acá para no retomar el día
   * EQUIVOCADO.** `diasARetomar` casa el renglón de la bitácora contra la propuesta con un `find`, y
   * mientras la llave fue `sucursal|día|acreedor` ese `find` devolvía **el primero**. Cuando un mismo día
   * produce sus dos grupos, eso significa escribir los pagos de uno contra el gasto del otro.
   */
  origen: OrigenDelDia;
  gasto_folio: string | null;
  /** Los cargos cuyo pago YA se escribió, para no escribirlos dos veces. */
  pagos: ReadonlyArray<{ cargo: string; folio: string }> | null;
}

/**
 * ⭐ **Los días que la SUITE dejó a medias y hay que terminar.**
 *
 * Un día cuyo gasto ya está en Kepler deja de ser `lista` —el armador lo ve capturado, y es verdad—,
 * así que sin esto nadie escribe sus pagos nunca y la CxP queda abierta. Pasó el 2026-11-26: el gasto
 * `0000116` de la 05 se escribió, el pago reventó por el `c11`, y al reintentar el día ya no era
 * candidato. Peor: el motivo decía «Finanzas ya capturó», y no había sido Finanzas.
 *
 * ⛔ **El candado:** sólo se retoma un día cuyo gasto en Kepler es EL QUE NOSOTROS ESCRIBIMOS — el
 * folio de la bitácora tiene que aparecer entre los `kepler_gasto` que la propuesta ve. Si Finanzas
 * capturó otro gasto para ese día, NO se toca: se escribiría encima de su trabajo.
 */
export function diasARetomar(
  dias: readonly DiaPropuesta[],
  bitacora: readonly DiaEnReintento[],
): { dia: DiaPropuesta; yaPagados: Map<string, string>; gastoPropio: string }[] {
  const out: { dia: DiaPropuesta; yaPagados: Map<string, string>; gastoPropio: string }[] = [];
  for (const b of bitacora) {
    const folio = String(b.gasto_folio ?? '').trim();
    if (!folio) continue; // sin gasto escrito no hay nada a medias: el día vuelve por la vía normal
    // ⛔⛔ `dia_venta` es una columna `date`: `pg` la devuelve como objeto **Date**, y la propuesta trae
    //    un string `YYYY-MM-DD`. Compararlos con `===` falla SIEMPRE y en silencio — el día nunca se
    //    retoma y nada avisa. Es el mismo defecto que ya me mordió hoy con `comisiones_kepler_desde`
    //    («Tue Nov 1»), repetido en la misma sesión y en la misma frontera base→código.
    const diaVenta = toMxDateKey(b.dia_venta);
    const dia = dias.find((d) => d.sucursal === String(b.sucursal).trim()
      && d.dia_venta === diaVenta && d.acreedor === String(b.acreedor).trim()
      // ⛔ `[CB.62.45]` tramo 2: sin esto, el día medido por su depósito y el derivado de su terminal
      // son indistinguibles acá, y el primero que aparezca se lleva los pagos del otro.
      && d.origen === b.origen);
    if (!dia || dia.estado === 'lista') continue; // ya volverá como candidato normal
    // El gasto que ve la propuesta tiene que ser el nuestro (la query lo publica como «gasto 0000116»).
    const nuestro = dia.cargos.some((c) => String(c.kepler_gasto ?? '').includes(folio));
    if (!nuestro) continue;
    const yaPagados = new Map((b.pagos ?? []).map((p) => [String(p.cargo), String(p.folio)]));
    // Si TODOS los cargos ya tienen su pago, no hay nada que terminar.
    if (dia.cargos.every((c) => yaPagados.has(String(c.id)) || c.kepler_pago)) continue;
    out.push({ dia, yaPagados, gastoPropio: folio });
  }
  return out;
}

/** Por qué no se pudo reclamar el día, con su estado real. Puro, para probarlo solo. */
export function motivoDeNoReclamar(estado: string | undefined): string {
  switch (estado) {
    case 'escrito': return 'Este día ya se escribió en Kepler';
    case 'escribiendo': return 'Otro proceso está escribiendo este día ahora mismo';
    case 'en_duda': return '⛔ Este día quedó EN DUDA: la respuesta de Kepler no volvió. Búscalo en Kepler antes de reintentar';
    case 'declarado': return '⛔ Este día agotó sus intentos y está DECLARADO: no se reintenta solo, espera a quien dice su nota';
    case undefined: return 'No se pudo reclamar el día y su renglón desapareció: no se intentó escribir';
    default: return `No se pudo reclamar el día (quedó en «${estado}»)`;
  }
}

/** El freno global de este proceso. Nace apagado: sin él no se intenta nada. */
export function escrituraDeComisionesEncendida(env: Readonly<Record<string, string | undefined>>): boolean {
  return (env['KEPLER_COMISIONES_TERMINAL'] ?? '').trim() === 'encendida';
}

/**
 * `[CB.135]` El freno del COMPLEMENTO de un día ya escrito. Nace apagado y es distinto del general: encender la
 * escritura de comisiones no enciende, de paso, escribir un segundo gasto para un día que ya tiene uno.
 */
export function complementoDeComisionesEncendido(env: Readonly<Record<string, string | undefined>>): boolean {
  return (env['KEPLER_COMISIONES_COMPLEMENTO'] ?? '').trim() === 'encendida';
}

/** Lo que pasó con un día. `apagado` NO cuenta como intento: el día sigue esperando a que lo enciendan. */
export type ResultadoDia =
  | { estado: 'escrito'; llave: string; sucursal: string; dia_venta: string; solicitud: string; gasto: string; pagos: { cargo: string; folio: string }[]; total: number }
  | { estado: 'ya_estaba'; llave: string; sucursal: string; dia_venta: string; solicitud: string; nota: string }
  | { estado: 'apagado'; llave: string; sucursal: string; dia_venta: string; motivo: string }
  | { estado: 'rechazado'; llave: string; sucursal: string; dia_venta: string; motivo: string }
  /** El COMMIT salió y la respuesta no volvió. ⛔ NO se reintenta sin buscar antes la marca en Kepler. */
  | { estado: 'en_duda'; llave: string; sucursal: string; dia_venta: string; motivo: string };

export interface ResultadoGeneracion {
  /** Lo que la propuesta traía como `lista` al empezar. */
  candidatos: number;
  escritos: number;
  resultados: ResultadoDia[];
  /** La propuesta con la que se decidió, para que la pantalla no vuelva a pedirla. */
  propuesta: PropuestaComisiones;
}


/**
 * `[CB.62.11b]` El freno de terminar gastos de FINANZAS. ⛔ Nace apagado y es **distinto** del de `generar`:
 * encender la escritura de comisiones no debe encender, de paso, escribir contra documentos de otra persona.
 */
export function terminarDeFinanzasEncendido(env: Readonly<Record<string, string | undefined>>): boolean {
  return (env['KEPLER_COMISIONES_TERMINAR_FINANZAS'] ?? '').trim() === 'encendida';
}

/** Lo que pasó con un gasto de Finanzas. `en_seco` es la corrida del canario: decidió y no escribió. */
export type ResultadoGastoDeFinanzas =
  | { estado: 'escrito'; llave: string; sucursal: string; dia_venta: string; gasto: string; pagos: { cargo: string; folio: string }[]; total: number }
  | { estado: 'en_seco'; llave: string; sucursal: string; dia_venta: string; gasto: string; pagos: number; total: number }
  | { estado: 'apagado'; llave: string; sucursal: string; dia_venta: string; gasto: string; motivo: string }
  | { estado: 'rechazado'; llave: string; sucursal: string; dia_venta: string; gasto: string; motivo: string };

export interface ResultadoTerminarFinanzas {
  candidatos: number;
  escritos: number;
  dry_run: boolean;
  resultados: ResultadoGastoDeFinanzas[];
}

/**
 * `[CB.62.36]` **Lo que se deja dicho cuando ese día tenía una solicitud de Finanzas.**
 *
 * ⛔ La solicitud ajena **no se toca, no se adopta y no se borra**: son provisiones correctas que nadie
 * convirtió en gasto (`[CB.62.25]`), y borrarlas destruiría trabajo bueno. Pero tampoco puede quedar abierta
 * **en silencio**: la Suite escribe la suya, y el renglón de la bitácora dice **cuál quedó y quién la cierra**.
 * Un documento abierto que nadie nombra es exactamente lo que la Ley 0 prohíbe.
 *
 * Puro: se prueba sin base y sin Kepler.
 */
export function notaDeSolicitudAjena(folio: string, sucursal: string, dia: string): string {
  return `Finanzas dejó abierta la solicitud ${folio} de ${sucursal}/${dia}: la Suite escribió la SUYA y no tocó esa.`
    + ` La ajena sigue abierta en Kepler y la cierra el carril del rezago [CB.62.39], no una persona (D3)`;
}

/** `[CB.62.36]` Le engancha a un motivo la nota de lo ajeno, si la hay. */
export function conLaAjena(motivo: string, ajena: string | null): string {
  return ajena ? `${motivo} · ${ajena}` : motivo;
}

/**
 * `[CB.62.38]` **La anomalía que se reporta cuando Finanzas captura DESPUÉS del corte.**
 *
 * Antes del corte, un documento de Finanzas de esa fecha frena el día: es atraso suyo y la Suite no se mete.
 * Después del corte, D3 dice que Finanzas ya no se encarga — así que ese documento **no frena**, pero tampoco
 * se traga: el día se escribe y el renglón dice **qué apareció y de qué fecha**. ⚠️ Es lo único de esta fase
 * que el software no puede impedir (que alguien capture por costumbre), y por eso se avisa en vez de frenarse.
 *
 * `null` cuando no hay nada que reportar: una nota que se escribe siempre no informa nada.
 */
export function notaDeDocumentosAjenos(folios: readonly string[], sucursal: string, dia: string): string | null {
  const limpios = [...new Set(folios.map((f) => String(f ?? '').trim()).filter(Boolean))];
  if (!limpios.length) return null;
  return `⚠️ Después del corte, Finanzas capturó ${limpios.length} documento(s) de ${sucursal}/${dia}`
    + ` que no casan con estos cargos (${limpios.join(', ')}): la Suite escribió igual y lo reporta (D3)`;
}

/** `[CB.62.38]` Las dos cosas ajenas de un día —la solicitud y los documentos sueltos— en una sola nota. */
export function loAjenoDelDia(
  continuar: { folio: string; propia?: boolean } | null | undefined, ajenos: readonly string[] | null | undefined,
  sucursal: string, dia: string,
): string | null {
  // ⛔ `[CB.136]` La solicitud que la propia Suite dejó a medias no es «de Finanzas»: no se nombra como ajena.
  const folio = continuar?.folio && !continuar.propia ? String(continuar.folio).trim() : '';
  // ⛔⛔ `[CB.62.36c]` **Las dos listas no hablan el mismo idioma, y por eso este filtro nunca filtró nada.**
  // `continuar.folio` es el número pelado (`0000233`); `ajenos_del_dia` trae la etiqueta entera
  // (`solicitud 0000233 ($581.91)`). Comparados por igualdad **jamás** coinciden, así que la solicitud
  // continuada se nombraba dos veces en la misma nota: una como «Finanzas dejó abierta…» y otra dentro de
  // «Finanzas capturó N documento(s)», que además contaba de más. Se compara por el folio CONTENIDO.
  // Se compara contra el FOLIO de la etiqueta —`solicitud 0000233 ($581.91)` → `0000233`—, no por
  // `includes`: un importe como `$10000233.00` contiene el folio sin ser ese documento.
  const folioDe = (f: string): string => (f.split(' (')[0] ?? f).trim().split(/\s+/).pop() ?? '';
  const esElContinuado = (f: string): boolean => Boolean(folio) && folioDe(f) === folio;
  const sueltos = (ajenos ?? []).map((f) => String(f ?? '').trim()).filter((f) => f && !esElContinuado(f));
  const partes = [
    folio ? notaDeSolicitudAjena(folio, sucursal, dia) : null,
    notaDeDocumentosAjenos(sueltos, sucursal, dia),
  ].filter((x): x is string => Boolean(x));
  return partes.length ? partes.join(' · ') : null;
}

// `[CB.62.38]` El corte vive en su propia pieza: desde hoy lo necesitan el escritor Y la consulta,
// y el mismo primitivo escrito dos veces es el que se olvida de arreglar (ADR-056).
import { dialDeD3Cierra, fechaDelDial, type DialDeCuenta } from './comisiones-kepler.corte';
export { dialDeD3Cierra, fechaDelDial } from './comisiones-kepler.corte';
export type { DialDeCuenta } from './comisiones-kepler.corte';

type Trx = Knex | Knex.Transaction;

@Injectable()
export class ComisionesKeplerEscritorService {
  private readonly logger = new Logger(ComisionesKeplerEscritorService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly propuestaSvc: ComisionesKeplerService,
    private readonly solicitudes: KeplerSolicitudGastoSinkAdapter,
    private readonly gastos: KeplerGastoSinkAdapter,
    private readonly pagos: KeplerPagoSinkAdapter,
  ) {}

  /** Las variables de entorno en un método, no en el constructor: un parámetro sin token tumba el arranque (#414). */
  protected get env(): Readonly<Record<string, string | undefined>> { return process.env; }

  /**
   * Escribe en Kepler los días `lista` de la ventana. Nunca lanza hacia la pantalla: cada día devuelve lo que le
   * pasó, y lo que no se pudo escribir queda dicho con su motivo.
   */
  async generar(dias = 14, hoy = todayMx()): Promise<ResultadoGeneracion> {
    const tenantId = this.tenantCtx.requireTenantId();
    // ⛔ La propuesta se vuelve a leer AQUÍ: la que pintó la pantalla puede tener minutos y en ese rato Finanzas
    // pudo capturar el día. Nunca se escribe con lo que mandó el navegador.
    const propuesta = await this.propuestaSvc.propuesta(dias, hoy);
    // ⭐ Además de los días `lista`, los que la Suite dejó A MEDIAS: su gasto ya está escrito en Kepler y
    // faltan pagos. Esos días DEJAN de ser `lista` (el armador los ve capturados, que es verdad), así que
    // sin esto nadie los termina nunca y la CxP queda abierta — pasó con el gasto 0000116 de la 05 el
    // 2026-11-26. Ver `diasARetomar` para el candado que impide tocar un gasto de Finanzas.
    const bitacora = await this.diasEnReintento(tenantId);
    const retomes = diasARetomar(propuesta.dias, bitacora);
    const candidatos = [...propuesta.dias.filter((d) => d.estado === 'lista'), ...retomes.map((r) => r.dia)];
    const esRetome = new Set(retomes.map((r) => r.dia));
    const yaPagados = new Map(retomes.map((r) => [r.dia, r.yaPagados]));
    const gastoPropio = new Map(retomes.map((r) => [r.dia, r.gastoPropio]));
    const resultados: ResultadoDia[] = [];

    if (!propuesta.medido) {
      return { candidatos: 0, escritos: 0, resultados, propuesta };
    }
    if (!escrituraDeComisionesEncendida(this.env)) {
      for (const d of candidatos) resultados.push(this.apagado(d, 'La escritura de comisiones a Kepler está apagada (KEPLER_COMISIONES_TERMINAL)'));
      return { candidatos: candidatos.length, escritos: 0, resultados, propuesta };
    }

    const diales = await this.dialesDeCuenta(tenantId);
    const interruptores = await this.interruptores(tenantId);

    for (const d of candidatos) {
      if (d.origen === 'complemento' && !complementoDeComisionesEncendido(this.env)) {
        resultados.push(this.apagado(d, 'El complemento de un día ya escrito está apagado (KEPLER_COMISIONES_COMPLEMENTO)'));
        continue;
      }
      const r = await this.unDia(tenantId, d, diales, interruptores, hoy, esRetome.has(d), yaPagados.get(d) ?? new Map<string, string>(), gastoPropio.get(d) ?? null)
        .catch((e: unknown) => this.rechazo(d, `Falla inesperada: ${(e as Error)?.message ?? e}`));
      resultados.push(r);
    }
    return { candidatos: candidatos.length, escritos: resultados.filter((r) => r.estado === 'escrito').length, resultados, propuesta };
  }


  // ── `[CB.62.11b]` Terminar el gasto que Finanzas dejó a medias ───────────────────────────────────────────

  /**
   * ⭐ **Escribe los `X-D-26` que le faltan a un gasto de FINANZAS**, sin tocar el gasto.
   *
   * Pedido por Edgar el 2026-12-01 («hay que generar lo que le falta hacer a Finanzas») y autorizado el
   * 2026-12-02. Medido en prod ese día: de **42** gastos `X-A-10` a acreedor banco con la CxP abierta,
   * **25 se pueden terminar** y suman **$14,792.66**; en los 25 la suma de los pagos cierra la CxP **al
   * centavo**.
   *
   * ⛔⛔ **Esto escribe contra un documento que capturó otra persona.** Tres cosas lo contienen:
   *  1. un dial propio, `KEPLER_COMISIONES_TERMINAR_FINANZAS`, que nace apagado y es **distinto** del de
   *     `generar`: encender la escritura de comisiones NO enciende ésta;
   *  2. `pagosQueFaltan`, que es fail-closed y exige que la suma **cierre la CxP exactamente**;
   *  3. `dryRun`, que corre todo y no escribe — es como se hace el canario.
   *
   * ⚠️ Lo que el software **no** puede impedir: que Finanzas capture el mismo pago a mano al mismo tiempo.
   * Eso se avisa, no se programa.
   */
  async terminarDeFinanzas(opts: { dias?: number; dryRun?: boolean; solo?: readonly string[] } = {}): Promise<ResultadoTerminarFinanzas> {
    const tenantId = this.tenantCtx.requireTenantId();
    const dryRun = !!opts.dryRun;
    // ⛔ La propuesta se vuelve a leer ACÁ, igual que en `generar`: lo que mandó el navegador puede tener
    //    minutos, y en ese rato Finanzas pudo pagar el gasto.
    const propuesta = await this.propuestaSvc.propuesta(opts.dias);
    const resultados: ResultadoGastoDeFinanzas[] = [];
    if (!propuesta.medido) return { candidatos: 0, escritos: 0, dry_run: dryRun, resultados };

    const soloPedidos = new Set((opts.solo ?? []).map((s) => String(s).trim()).filter(Boolean));
    const interruptores = await this.interruptores(tenantId);
    const encendido = terminarDeFinanzasEncendido(this.env);

    // Candidatos: días cuyos cargos son renglones de UN gasto de Finanzas y a los que todavía les falta pago.
    for (const d of propuesta.dias) {
      const g = gastoDeFinanzasDelDia(d.cargos);
      if (!('folio' in g)) continue;
      if (!d.cargos.some((c) => !c.kepler_pago)) continue;
      const llave = `${d.sucursal}/${g.folio}`;
      if (soloPedidos.size && !soloPedidos.has(llave) && !soloPedidos.has(g.folio)) continue;

      const base = { llave, sucursal: d.sucursal, dia_venta: d.dia_venta, gasto: g.folio };
      const gasto = await this.tk.run((trx: Trx) => leerGastoDeFinanzas(trx, d.sucursal, g.folio));
      if (!gasto) { resultados.push({ ...base, estado: 'rechazado', motivo: `El gasto ${g.folio} no tiene una CxP viva en Kepler` }); continue; }

      const decision = pagosQueFaltan(gasto, d.cargos, d.banco);
      if (!decision.ok) { resultados.push({ ...base, estado: 'rechazado', motivo: decision.motivos.join(' · ') }); continue; }

      if (dryRun) {
        resultados.push({ ...base, estado: 'en_seco', pagos: decision.pagos.length, total: decision.total });
        continue;
      }
      if (!encendido) {
        resultados.push({ ...base, estado: 'apagado', motivo: 'Terminar gastos de Finanzas está apagado (KEPLER_COMISIONES_TERMINAR_FINANZAS)' });
        continue;
      }
      const sw = interruptores.get(d.sucursal);
      if (!sw?.encendida) {
        resultados.push({ ...base, estado: 'apagado', motivo: `La escritura a Kepler de la sucursal ${d.sucursal} está apagada` });
        continue;
      }
      // ⛔⛔ El MISMO tope del día que respeta `generar`, y por la misma cuenta (`escritosHoy`, que ya mira
      //    la bitácora de los dos caminos). Una puerta nueva que se salta un límite declarado lo deroga: el
      //    tope existe para acotar cuánto escribe la Suite en el Kepler de una sucursal en un día, y que al
      //    otro lado haya una persona apretando un botón no achica ese alcance.
      if (sw.tope_dia !== null && (await this.escritosHoy(tenantId, d.sucursal, todayMx())) >= sw.tope_dia) {
        resultados.push({ ...base, estado: 'apagado', motivo: `La sucursal ${d.sucursal} ya alcanzó su tope de ${sw.tope_dia} día(s) de comisiones hoy` });
        continue;
      }
      resultados.push(await this.escribirPagosDeFinanzas(tenantId, d, gasto, decision.pagos, decision.total, base)
        .catch((e: unknown) => ({ ...base, estado: 'rechazado' as const, motivo: `Falla inesperada: ${(e as Error)?.message ?? e}` })));
    }
    return {
      candidatos: resultados.length,
      escritos: resultados.filter((r) => r.estado === 'escrito').length,
      dry_run: dryRun,
      resultados,
    };
  }

  /**
   * Los pagos, uno por cargo, aplicados contra la CxP del gasto de Finanzas.
   *
   * ⛔ Cada pago escrito se anota ANTES de seguir con el siguiente: si el segundo falla, el primero ya está en
   * Kepler y tiene que quedar registrado, o el reintento lo escribe dos veces y la CxP queda en negativo. Es la
   * misma disciplina del retome de `[CB.62.4]`, que ya costó un gasto con la CxP abierta.
   */
  private async escribirPagosDeFinanzas(
    tenantId: string,
    d: DiaPropuesta,
    gasto: GastoDeFinanzas,
    pagos: readonly PagoDeCargo[],
    total: number,
    base: { llave: string; sucursal: string; dia_venta: string; gasto: string },
  ): Promise<ResultadoGastoDeFinanzas> {
    // ⭐ `[CB.62.45]` **El origen ES la quinta columna de la llave** — tramo 2. Un día medido por su
    // depósito y uno derivado de su terminal son dos renglones distintos: cada uno se reclama, se anota
    // y se marca escrito por su cuenta. Mientras fue sólo un dato, el segundo se perdía sin dejar rastro.
    const llaveBitacora = { tenant_id: tenantId, sucursal: d.sucursal, dia_venta: d.dia_venta, acreedor: d.acreedor, origen: d.origen };
    const escritos: { cargo: string; folio: string }[] = [];
    const anotar = async (campos: Record<string, unknown>): Promise<void> => {
      await this.tk.run(async (trx: Trx) => {
        await trx('finance.bank_commission_kepler_days').insert({
          ...llaveBitacora, cuenta: pagos[0]?.cuenta ?? null, estado: 'pendiente',
          total, iva: gasto.iva, cargos: pagos.length,
          // ⛔ `onConflict()` SIN columnas a propósito: emite `ON CONFLICT DO NOTHING`, que vale para
          // cualquier restricción. Nombrarlas ata este código a una llave concreta, y la llave está a
          // mitad de camino entre cuatro columnas y cinco (migración 20261205100337, tramo 1 de 2).
        }).onConflict().ignore();
        const conCampos = conCita(trx, campos);
        await trx('finance.bank_commission_kepler_days').where(llaveBitacora)
          .update({ ...conCampos, ...(campos['pagos'] ? { pagos: JSON.stringify(campos['pagos']) } : {}), updated_at: trx.fn.now() });
      });
    };

    await anotar({ estado: 'escribiendo', gasto_folio: gasto.folio, nota: `[CB.62.11b] terminando el gasto ${gasto.folio}, capturado por Finanzas` });
    for (const p of pagos) {
      const r = await this.pagos.entregar({
        sucursal: d.sucursal, fecha: p.fecha, hora: horaMx(),
        referencia: p.referencia, acreedor: gasto.acreedor, importe: p.importe,
        origen: { bank: p.banco, account_label: p.cuenta }, destino: null,
        facturas: [{ tipo: 10, subtipo: 1, folio: gasto.folio, aplicado: p.importe }],
      });
      if (r.estado === 'rechazado') {
        const nota = `[CB.62.11b] gasto ${gasto.folio} de Finanzas: el pago del cargo ${p.cargoId} falló: ${r.motivo}`;
        await anotar({ estado: 'reintento', gasto_folio: gasto.folio, pagos: escritos, nota });
        return { ...base, estado: 'rechazado', motivo: nota };
      }
      escritos.push(...r.kepler.folios.map((f) => ({ cargo: p.cargoId, folio: f })));
      await anotar({ estado: 'escribiendo', gasto_folio: gasto.folio, pagos: escritos, nota: null });
    }
    await anotar({ estado: 'escrito', gasto_folio: gasto.folio, pagos: escritos, nota: `[CB.62.11b] terminado el gasto ${gasto.folio}, que capturó Finanzas` });
    this.logger.log(`[CB.62.11b] ${base.llave}: ${escritos.length} pagos por $${total.toFixed(2)} contra el gasto ${gasto.folio} de Finanzas`);
    return { ...base, estado: 'escrito', pagos: escritos, total };
  }

  // ── Los diales ───────────────────────────────────────────────────────────────────────────────────────────

  private async dialesDeCuenta(tenantId: string): Promise<Map<string, DialDeCuenta>> {
    const filas = await this.tk.run((trx: Trx) => trx('finance.bank_accounts')
      .where({ tenant_id: tenantId })
      .select<DialDeCuenta[]>('account_label', 'comisiones_kepler_desde'));
    return new Map(filas.map((f) => [String(f.account_label).trim(), { ...f, comisiones_kepler_desde: fechaDelDial(f.comisiones_kepler_desde) }]));
  }

  /** Los días que quedaron a medias (`reintento`), con su gasto y los pagos que YA se escribieron. */
  private async diasEnReintento(tenantId: string): Promise<DiaEnReintento[]> {
    return this.tk.run((trx: Trx) => trx('finance.bank_commission_kepler_days')
      .where({ tenant_id: tenantId, estado: 'reintento' })
      .whereNotNull('gasto_folio')
      .select<DiaEnReintento[]>('sucursal', 'dia_venta', 'acreedor', 'origen', 'gasto_folio', 'pagos'));
  }

  private async interruptores(tenantId: string): Promise<Map<string, { encendida: boolean; tope_dia: number | null }>> {
    const filas = await this.tk.run((trx: Trx) => trx('commercial.kepler_push_switch')
      .where({ tenant_id: tenantId, tipo: TIPO_INTERRUPTOR_COMISIONES })
      .select<{ sucursal: string; encendida: boolean; tope_dia: number | null }[]>('sucursal', 'encendida', 'tope_dia'));
    return new Map(filas.map((f) => [String(f.sucursal).trim(), { encendida: !!f.encendida, tope_dia: f.tope_dia ?? null }]));
  }

  // ── Un día ───────────────────────────────────────────────────────────────────────────────────────────────

  private async unDia(
    tenantId: string, d: DiaPropuesta, diales: Map<string, DialDeCuenta>,
    interruptores: Map<string, { encendida: boolean; tope_dia: number | null }>, hoy: string,
    retome = false, yaPagados: Map<string, string> = new Map(), gastoPropio: string | null = null,
  ): Promise<ResultadoDia> {
    const sw = interruptores.get(d.sucursal);
    if (!sw?.encendida) return this.apagado(d, `El interruptor ${TIPO_INTERRUPTOR_COMISIONES} de la sucursal ${d.sucursal} está apagado`);
    const cerrado = dialDeD3Cierra(d.cargos, diales);
    if (cerrado) return this.apagado(d, cerrado);
    // El plan sólo lo arma el armador para los días `lista`, y `entregasDelDia` no lo usa: es la guarda de
    // que el día es escribible desde cero. Un RETOME ya tiene su gasto en Kepler, así que no la necesita.
    if (!d.plan && !retome) return this.rechazo(d, 'El armador no dejó plan para este día');

    // ⛔ La plantilla la publica la consulta, que la midió del último gasto real de esa sucursal con ese banco.
    // No se deduce del plan deshaciendo sus textos (ver `DiaPropuesta.plantilla`).
    if (!d.plantilla) return this.rechazo(d, 'El día no trae plantilla: sin un gasto de comisiones anterior no se copia de otra sucursal');
    const capturadaEn = { fecha: hoy, hora: horaMx() };
    const armado = entregasDelDia(d, d.plantilla, capturadaEn, gastoPropio);
    if (!armado.ok) return this.rechazo(d, armado.motivos.join(' · '));
    const e = armado.entregas;

    if (sw.tope_dia !== null && (await this.escritosHoy(tenantId, d.sucursal, hoy)) >= sw.tope_dia) {
      return this.apagado(d, `La sucursal ${d.sucursal} ya alcanzó su tope de ${sw.tope_dia} día(s) de comisiones hoy`);
    }

    // ⛔ El reclamo atómico ANTES de hablar con Kepler: dos pestañas o el cron a la vez no escriben dos veces.
    const noReclamado = await this.reclamar(tenantId, e);
    if (noReclamado) return this.apagado(d, noReclamado);

    try {
      return await this.escribir(tenantId, d, e, sw.tope_dia, yaPagados);
    } catch (err) {
      const motivo = `Falla al escribir: ${(err as Error)?.message ?? err}`;
      await this.anotar(tenantId, e, { estado: 'rechazado', nota: motivo });
      return this.rechazo(d, motivo);
    }
  }

  /** Los tres pasos, en orden. Cada escritor es idempotente por su cuenta; aquí sólo se encadenan. */
  private async escribir(tenantId: string, d: DiaPropuesta, e: EntregasDelDia, tope: number | null, yaPagados: Map<string, string> = new Map()): Promise<ResultadoDia> {
    const base = { llave: e.llave, sucursal: d.sucursal, dia_venta: d.dia_venta };

    // 1 · La solicitud X-A-15.
    //
    // `[CB.62.36]` ⛔⛔ **La Suite ya NO adopta la solicitud que capturó Finanzas: escribe la suya.**
    // Hasta hoy, un día con una solicitud ajena «completa» se continuaba (`[CB.62.25]`), y el gasto del paso 2
    // la cerraba. Con **D1 y D2 firmadas por Edgar el 2026-12-04** —nadie captura comisiones, las genera el
    // motor— eso deja de tener sentido y pasa a ser la causa de dos de las esperas:
    //
    //   · **E4** — la solicitud `0000208` de la 07 (2026-11-23) trae su **renglón 7 sin proyecto ni
    //     departamento**, y los otros seis sí; la Suite no puede completarla, así que el día lleva 57 intentos.
    //     Una solicitud NUESTRA los trae en todos sus renglones (medido: la `0000128` de la 05, 3 de 3).
    //   · **E2** — las `0000233` (01) y `0000156` (04) **cambiaron en Kepler después de que la Suite las leyó**
    //     (una de importe, $457.98 → $581.91; la otra de fecha, 28-nov → 30-nov). Un documento que otra persona
    //     sigue editando no se puede terminar sin carrera: 61 intentos cada uno.
    //
    // *Medido en prod el 2026-12-04 (sólo lectura): de los 4 días detenidos, **3 esperan a una solicitud que no
    // es nuestra** — `kdm1.c26` sin la marca `SUITE SG-`. Control de que el instrumento distingue: desde el
    // 31-oct hay 238 solicitudes con marca de la Suite contra 1,286 sin ella, en las 9 sucursales.*
    //
    // ⚠️ **La ajena no se toca ni se borra** (`[CB.62.25]`: son provisiones correctas que nadie convirtió en
    // gasto, y borrarlas destruiría trabajo bueno). Se **nombra** en la bitácora con su folio y su dueño, para
    // que no quede un documento abierto en silencio — Ley 0. Cerrarlas es `[CB.62.39]`, el carril del rezago.
    const ajena = loAjenoDelDia(d.continuar, d.ajenos_del_dia, d.sucursal, d.dia_venta);
    if (ajena) this.logger.warn(`[CB.62.36] ${ajena}`);

    // Si su marca ya está en el Kepler vivo, el escritor devuelve ese folio y no escribe otra.
    // `[CB.62.29]` ⭐ `tope_alcance: 'acreedor'` — el tope de ESTE interruptor cuenta las solicitudes al
    // acreedor banco del día, no todas las de la Suite. Sin eso lo consumían los vales de PGP, que llevan la
    // misma marca `SUITE SG-`: medido el 2026-12-04, con tope 1 y 2–21 solicitudes de la Suite ya escritas hoy
    // en cada sucursal, los 22 días listos quedaban frenados y el automatismo publicaba «0 de 16» cada minuto.
    const rs = await this.solicitudes.entregar({ ...e.solicitud, tope_dia: tope, tope_alcance: 'acreedor' });
    if (rs.estado === 'apagado' || rs.estado === 'rechazado') {
      await this.anotar(tenantId, e, { estado: rs.estado === 'apagado' ? 'pendiente' : 'rechazado', nota: conLaAjena(`Solicitud: ${rs.motivo}`, ajena) });
      return rs.estado === 'apagado' ? { ...base, estado: 'apagado', motivo: `Solicitud: ${rs.motivo}` } : { ...base, estado: 'rechazado', motivo: `Solicitud: ${rs.motivo}` };
    }
    if (rs.estado === 'en_duda') {
      await this.anotar(tenantId, e, { estado: 'en_duda', nota: conLaAjena(`Solicitud en duda: ${rs.motivo}`, ajena) });
      return { ...base, estado: 'en_duda', motivo: `Solicitud en duda: ${rs.motivo}` };
    }
    const solicitud = rs.folio;
    await this.anotar(tenantId, e, { estado: 'escribiendo', solicitud_folio: solicitud, nota: ajena });
    return await this.desdeLaSolicitud(tenantId, d, e, tope, yaPagados, solicitud);
  }

  /**
   * `[CB.62.25]` Los pasos 2 y 3 — el gasto y sus pagos — **a partir de una solicitud que ya existe**, la haya
   * escrito la Suite o la haya capturado Finanzas. Se separó para que los dos caminos corran por el MISMO código:
   * un segundo camino propio para las de Finanzas sería la frontera donde viven los defectos de este módulo.
   */
  private async desdeLaSolicitud(
    tenantId: string, d: DiaPropuesta, e: EntregasDelDia, tope: number | null,
    yaPagados: Map<string, string>, solicitud: string,
  ): Promise<ResultadoDia> {
    const base = { llave: e.llave, sucursal: d.sucursal, dia_venta: d.dia_venta };

    // 2 · El gasto X-A-10: clona esa solicitud, hace su póliza D y la deja en `F` con saldo 0.
    const rg = await this.gastos.entregar({
      sucursal: d.sucursal, solicitud, fecha: d.dia_venta, capturadoEn: e.solicitud.capturadaEn,
      vale: `CB62 ${e.llave}`, tope_dia: tope,
      esperado: e.gasto.esperado,
    });
    if (rg.estado === 'apagado' || rg.estado === 'rechazado') {
      await this.anotar(tenantId, e, { estado: 'reintento', solicitud_folio: solicitud, nota: `Gasto: ${rg.motivo}` });
      return { ...base, estado: rg.estado === 'apagado' ? 'apagado' : 'rechazado', motivo: `Gasto: ${rg.motivo}` };
    }
    if (rg.estado === 'en_duda') {
      await this.anotar(tenantId, e, { estado: 'en_duda', solicitud_folio: solicitud, nota: `Gasto en duda: ${rg.motivo}` });
      return { ...base, estado: 'en_duda', motivo: `Gasto en duda: ${rg.motivo}` };
    }
    const gasto = rg.folio;
    await this.anotar(tenantId, e, { estado: 'escribiendo', solicitud_folio: solicitud, gasto_folio: gasto, nota: null });

    // 3 · Un X-D-26 por cargo del banco, aplicado contra la CxP del gasto (kdxe c3='A', c4=10).
    // ⛔ Los pagos YA escritos en un intento anterior se conservan y NO se repiten: escribir dos veces el
    //    mismo X-D-26 dejaría la CxP en negativo. Vienen de la bitácora (`pagos`), que los guarda uno a uno.
    const escritos: { cargo: string; folio: string }[] = [...yaPagados].map(([cargo, folio]) => ({ cargo, folio }));
    for (const p of e.pagos) {
      if (yaPagados.has(String(p.cargoId))) continue;
      const rp = await this.pagos.entregar({
        sucursal: d.sucursal, fecha: p.fecha, hora: e.solicitud.capturadaEn.hora,
        // ⛔ La referencia va SOLA. Antes se le concatenaba la llave del día y el resultado medía 30
        //    caracteres («COMISIONES 05|2026-11-15|GB004») contra un `c11` de varchar(20): el pago
        //    reventaba DESPUÉS de que la solicitud y el gasto ya estaban escritos en Kepler, dejando
        //    una CxP abierta. Lo encontró el canario del 2026-11-26 (gasto 0000116 de la 05).
        //    Medido ese día, pagos X-D-26 a acreedor GB% desde septiembre: 1,761 dicen «IVA» y 1,713
        //    «COMISIONES», que es justo lo que devuelve `referenciaDelCargo`; el c11 más largo de los
        //    3,658 mide 20. La trazabilidad del día no vive aquí: vive en la bitácora (cargo → folio)
        //    y en la CxP del gasto contra la que se aplica cada pago.
        referencia: p.referencia, acreedor: e.solicitud.acreedor, importe: p.importe,
        origen: { bank: p.banco, account_label: p.cuenta }, destino: null,
        facturas: [{ tipo: 10, subtipo: 1, folio: gasto, aplicado: p.importe }],
      });
      if (rp.estado === 'rechazado') {
        const nota = `Gasto ${gasto} escrito; el pago del cargo ${p.cargoId} falló: ${rp.motivo}`;
        await this.anotar(tenantId, e, { estado: 'reintento', solicitud_folio: solicitud, gasto_folio: gasto, pagos: escritos, nota });
        return { ...base, estado: 'rechazado', motivo: nota };
      }
      escritos.push(...rp.kepler.folios.map((f) => ({ cargo: p.cargoId, folio: f })));
    }

    // ⛔ `[CB.62.36b]` **La nota de lo ajeno sobrevive al ÉXITO.** Acá decía `nota: null`, y eso borraba el
    // aviso de la solicitud de Finanzas justo en el caso que más importa: el día cerró, el documento ajeno
    // quedó **abierto en Kepler** y su renglón no lo nombraba. Medido en prod el 2026-12-04, a los 5 minutos
    // del despliegue: los 3 días de `[CB.62.36]` se escribieron con solicitud propia (`0000278`, `0000236`,
    // `0000178`, las tres con marca `SUITE SG-`) y los tres quedaron **«sin nota»** — las de Finanzas
    // (`0000233`, `0000208`, `0000156`) abiertas y en silencio. Un documento que nadie nombra es exactamente
    // lo que la Ley 0 prohíbe, y lo encontró la verificación contra prod, no una prueba.
    await this.anotar(tenantId, e, {
      estado: 'escrito', solicitud_folio: solicitud, gasto_folio: gasto, pagos: escritos,
      nota: loAjenoDelDia(d.continuar, d.ajenos_del_dia, d.sucursal, d.dia_venta),
    });
    this.logger.log(`[CB.62.4] ${e.llave}: solicitud ${solicitud}, gasto ${gasto}, ${escritos.length} pagos, $${e.total.toFixed(2)}`);
    return { ...base, estado: 'escrito', solicitud, gasto, pagos: escritos, total: e.total };
  }

  // ── La bitácora ──────────────────────────────────────────────────────────────────────────────────────────

  /** `true` si este proceso se quedó con el día. Falla cerrada: si ya está `escribiendo` o `escrito`, no. */
  /**
   * El reclamo atómico del día. Devuelve `null` si quedó reclamado, o **el motivo real** si no.
   *
   * ⭐ `rechazado` SE PUEDE RETOMAR, y antes no: un rechazo es «no se escribió nada» (la escritura va en
   * una transacción y el catch anota el motivo), así que reintentarlo es seguro. Sin esto, el primer
   * fallo dejaba el día **bloqueado para siempre** — y encima el aviso culpaba a «otro proceso», que no
   * existía. Lo encontró el canario del 2026-11-26: el día de la 05 falló por el renglón AMPARA, y al
   * reintentar con el arreglo ya puesto la pantalla seguía diciendo «Otro proceso está escribiendo este
   * día (o ya lo escribió)».
   *
   * ⛔ `en_duda` NO se retoma: ahí el COMMIT pudo salir y la respuesta no volvió, así que hay que buscar
   * los documentos en Kepler antes de tocar nada. `escrito` tampoco, obviamente.
   */
  private async reclamar(tenantId: string, e: EntregasDelDia): Promise<string | null> {
    return this.tk.run(async (trx: Trx) => {
      // ⭐ `[CB.62.45]` tramo 2: el origen entra en la llave, así que el reclamo de un grupo ya no bloquea
      // al otro. La PK de cinco (migración aparte) es la que lo hace cumplir en la base.
      const llave = { tenant_id: tenantId, sucursal: e.sucursal, dia_venta: e.solicitud.fechaSolicitud, acreedor: e.solicitud.acreedor, origen: e.origen };
      await trx('finance.bank_commission_kepler_days').insert({
        ...llave, cuenta: e.pagos[0]?.cuenta ?? null, estado: 'pendiente',
        total: e.total, iva: e.iva, cargos: e.pagos.length,
      }).onConflict().ignore();
      // `[CB.62.35]` Los dos frenos viven acá, en el reclamo: la CITA (`next_at`) y el TOPE de
      // intentos. Sin ellos el motor volvía a reclamar el mismo día cada 60 s para siempre —
      // medido en prod: 22 y 26 intentos, `next_at` NULL, en días que no pueden cuadrar solos.
      const n = await trx('finance.bank_commission_kepler_days').where(llave)
        .whereIn('estado', ESTADOS_RETOMABLES)
        .where('intentos', '<', TOPE_INTENTOS)
        .where((w: Knex.QueryBuilder) => w.whereNull('next_at').orWhere('next_at', '<=', trx.fn.now()))
        .update({ estado: 'escribiendo', intentos: trx.raw('intentos + 1'), next_at: null, updated_at: trx.fn.now() });
      if (n === 1) return null;
      // No se pudo reclamar: se dice POR QUÉ, con el estado real. Un aviso que inventa la causa manda
      // a buscar el problema donde no está.
      const [fila] = await trx('finance.bank_commission_kepler_days').where(llave)
        .select('estado', 'intentos', 'next_at', 'nota');
      const estado = fila?.['estado'] as string | undefined;
      const intentos = Number(fila?.['intentos'] ?? 0);

      // Agotó la escalera: el día se DECLARA y deja de reintentarse. ⛔ Con D3 («Finanzas sólo
      // observa») nadie va a reintentarlo a mano, así que el renglón tiene que decir A QUIÉN espera.
      if (esRetomable(estado) && intentos >= TOPE_INTENTOS) {
        const nota = notaDeDiaDeclarado(String(fila?.['nota'] ?? 'Sin motivo registrado'), intentos);
        await trx('finance.bank_commission_kepler_days').where(llave)
          .update({ estado: ESTADO_DECLARADO, next_at: null, nota, updated_at: trx.fn.now() });
        return nota;
      }
      // Tiene cita y todavía no llega: no es una falla, es el freno funcionando. Se dice así.
      const cita = fila?.['next_at'] as Date | string | null | undefined;
      if (esRetomable(estado) && cita) {
        return `El día espera su próximo intento (${new Date(cita as string).toISOString()}) · ${fila?.['nota'] ?? 'sin motivo registrado'}`;
      }
      return motivoDeNoReclamar(estado);
    });
  }

  private async anotar(tenantId: string, e: EntregasDelDia, campos: Record<string, unknown>): Promise<void> {
    // ⛔ `[CB.62.45]` tramo 2: la misma llave de cinco que el reclamo. Con cuatro, anotar el avance de un
    // grupo pisaba el renglón del otro — y el estado que quedaba era el del último que corrió.
    const llave = { tenant_id: tenantId, sucursal: e.sucursal, dia_venta: e.solicitud.fechaSolicitud, acreedor: e.solicitud.acreedor, origen: e.origen };
    await this.tk.run((trx: Trx) => trx('finance.bank_commission_kepler_days').where(llave)
      .update({ ...conCita(trx, campos), ...(campos['pagos'] ? { pagos: JSON.stringify(campos['pagos']) } : {}), updated_at: trx.fn.now() }));
  }

  /** Cuántos días de esa sucursal ya escribió la Suite hoy (el tope del interruptor). */
  private async escritosHoy(tenantId: string, sucursal: string, hoy: string): Promise<number> {
    const [r] = await this.tk.run((trx: Trx) => trx('finance.bank_commission_kepler_days')
      .where({ tenant_id: tenantId, sucursal, estado: 'escrito' })
      .whereRaw(`(updated_at AT TIME ZONE 'America/Mexico_City')::date = ?::date`, [hoy])
      .count<{ count: string }[]>('* as count'));
    return Number(r?.count ?? 0);
  }

  private apagado(d: DiaPropuesta, motivo: string): ResultadoDia {
    return { estado: 'apagado', llave: `${d.sucursal}|${d.dia_venta}|${d.acreedor}`, sucursal: d.sucursal, dia_venta: d.dia_venta, motivo };
  }

  private rechazo(d: DiaPropuesta, motivo: string): ResultadoDia {
    return { estado: 'rechazado', llave: `${d.sucursal}|${d.dia_venta}|${d.acreedor}`, sucursal: d.sucursal, dia_venta: d.dia_venta, motivo };
  }
}

/** `HH:MM` en México, para `c69`. */
function horaMx(d = new Date()): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(d).map((x) => [x.type, x.value]));
  return `${p['hour']}:${p['minute']}`;
}

/** Lo que la pantalla necesita saber del plan: re-exportado para que el controlador no importe el armador. */
export type { EntregasDelDia };
export { marcaDeComisiones };
