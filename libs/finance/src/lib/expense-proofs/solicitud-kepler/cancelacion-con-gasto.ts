import type { Knex } from 'knex';
import { CANCELADA_EN_KEPLER_DESDE_LA_SUITE, KIND_CANCELACION_SOLICITUD, textoGastoVivo } from '@megadulces/contracts';
import { keplerPayableId } from '@megadulces/contracts/finance/kepler-payable-key';

import type { OriginalDelGasto, ResultadoCancelacionGasto } from '../comprobacion-kepler/kepler-gasto-cancelacion.adapter';

/**
 * `[PGP.265]` R1 C2b — **El lado de la Suite de «Autorizar» cuando la solicitud ya tiene su gasto `X-A-10`**: qué gasto
 * es, el intento guardado en la petición, qué hacer con lo que contestó Kepler y cómo se cierra el vale. Lo puro se prueba
 * solo (`cancelacion-con-gasto.spec.ts`); el servicio (`cancelacion-solicitud.service.ts`) lee, reclama y escribe.
 * Plan: anexo de cancelación de gasto §5, «El plan de R1», los cuatro pasos del servicio
 * (`docs/IMPLEMENTACION/FASES/FASE_PGP_ANEXO_CANCELACION_DE_GASTO.md`).
 *
 *  1. **Reclamo**: la petición pasa de `pending_approval` a `approved` en la misma transacción que la lee con candado.
 *     Cierra la carrera entre «Autorizar» y «No autorizar», y entre dos que autorizan a la vez.
 *  2. **El intento y la identidad del gasto** viven en el `payload` de la petición (`intento`, `gasto`), que el lazo de
 *     G.5 no limpia. El intento lleva su propio `id`: sólo quien lo tiene cierra o suelta la petición.
 *  3. **En duda**: la petición se queda `approved` y a la vista. Volver a autorizarla llama otra vez al adaptador, que lee
 *     el Kepler vivo (`ya_estaba` / `solo_solicitud`): nunca repite la reversión.
 *  4. **El cierre** del vale es el del lazo (`cancelled`, sin folio, póliza ni fecha) más el de la F3 (`rechazada` con
 *     motivo de cancelación): el lazo no lo vuelve a tocar, porque sólo mira `written` y `seen_in_ods`.
 */

/** El renglón de `commercial.kepler_push_switch` de este carril (lo siembra `pgp265_interruptor_cancelacion_gasto`). */
export const TIPO_INTERRUPTOR_CANCELACION_GASTO = 'cancelacion_gasto';

/**
 * Un intento `en_curso` que no terminó en estos minutos se puede retomar: el proceso murió a la mitad. El adaptador tarda
 * a lo más ~1 min (8 s de conexión y 45 s por sentencia), y Kepler suelta sus candados a los 15 s de silencio.
 */
export const INTENTO_HUERFANO_MIN = 10;

const SUCURSAL = /^\d{2}$/;
const FOLIO = /^\d{1,7}$/;
const POLIZA = /^(kdc2\d{4})\/D\/(\d{1,9})$/;
const txt = (v: unknown): string => String(v ?? '').trim();
const folio7 = (v: unknown): string => (FOLIO.test(txt(v)) ? txt(v).padStart(7, '0') : '');

/** El gasto que esta petición cancela: lo que G.7 dejó en el vale, guardado en la petición antes de hablar con Kepler. */
export interface GastoDeLaPeticion {
  sucursal: string;
  /** El `X-A-10` (7 dígitos). */
  folio: string;
  /** Su `X-A-15` (7 dígitos). */
  solicitud: string;
  /** `kdc2AAMM` y el número de la póliza D, de `kepler_expense_policy` (`kdc22612/D/33478`). */
  tabla: string;
  poliza: number;
  poliza_texto: string;
  /** `kepler_expense_date`, `YYYY-MM-DD`. Sólo informa: D3 la decide Kepler (`c9`). */
  fecha: string | null;
  /** `kepler_request_mark`: la marca de la solicitud que escribió la Suite. */
  marca: string | null;
  /** `created_by`: el dueño del vale (D2). */
  dueno: string;
  /**
   * D8 (`kepler_expense_net_amount`): lo que este gasto sumó a los cargos sin IVA del acreedor. Ausente = no los sumó
   * (todo gasto escrito antes de D8): entonces no se restan.
   */
  sin_iva?: number;
}

/** Lo que hace falta del vale para saber qué gasto es. */
export interface ValeConGasto {
  sucursal: string | null;
  folio_solicitud: string | null;
  created_by: string | null;
  kepler_expense_folio?: string | null;
  kepler_expense_policy?: string | null;
  kepler_expense_date?: string | null;
  kepler_request_mark?: string | null;
  kepler_expense_net_amount?: number | string | null;
}

/** El cargo sin IVA que guarda el vale o la petición (pg da `numeric` como texto). Vacío = el gasto no lo sumó. */
function sinIvaDe(v: unknown): { sin_iva: number } | Record<string, never> {
  if (v === null || v === undefined || txt(v) === '') return {};
  return { sin_iva: Number(v) };
}

/** `kdc22612/D/33478` → la tabla y el número. `null` si no tiene esa forma. */
export function polizaDelVale(texto: unknown): { tabla: string; poliza: number } | null {
  const m = POLIZA.exec(txt(texto));
  if (!m) return null;
  const n = Number(m[2]);
  return n > 0 ? { tabla: m[1], poliza: n } : null;
}

/** El gasto del vale, o por qué no se puede saber cuál es (y entonces no se cancela desde aquí). */
export function gastoDelVale(v: ValeConGasto): { ok: true; gasto: GastoDeLaPeticion } | { ok: false; motivo: string } {
  const sucursal = txt(v.sucursal);
  const folio = folio7(v.kepler_expense_folio);
  const solicitud = folio7(v.folio_solicitud);
  const p = polizaDelVale(v.kepler_expense_policy);
  const dueno = txt(v.created_by);
  if (!SUCURSAL.test(sucursal)) return { ok: false, motivo: 'El vale no dice de qué sucursal es su gasto' };
  if (!folio) return { ok: false, motivo: 'El vale no guarda el folio del gasto que escribió la Suite: ese gasto se cancela en Kepler' };
  if (!solicitud) return { ok: false, motivo: 'El vale no guarda el folio de su solicitud' };
  if (!p) return { ok: false, motivo: `El vale no guarda la póliza del gasto ${folio}: se cancela en Kepler` };
  if (!dueno) return { ok: false, motivo: 'No se sabe de quién es el vale: no se cancela a ciegas' };
  const fecha = txt(v.kepler_expense_date).slice(0, 10);
  return {
    ok: true,
    gasto: {
      sucursal, folio, solicitud, tabla: p.tabla, poliza: p.poliza, poliza_texto: txt(v.kepler_expense_policy),
      fecha: /^\d{4}-\d{2}-\d{2}$/.test(fecha) ? fecha : null, marca: txt(v.kepler_request_mark) || null, dueno,
      ...sinIvaDe(v.kepler_expense_net_amount),
    },
  };
}

/** El gasto guardado en la petición por un intento anterior; `null` si no hay o no tiene forma. */
export function gastoGuardado(payload: unknown): GastoDeLaPeticion | null {
  const g = (payload as { gasto?: Partial<GastoDeLaPeticion> } | null)?.gasto;
  if (!g || typeof g !== 'object') return null;
  if (!SUCURSAL.test(txt(g.sucursal)) || !folio7(g.folio) || !folio7(g.solicitud) || !polizaDelVale(g.poliza_texto) || !txt(g.dueno)) return null;
  const p = polizaDelVale(g.poliza_texto) as { tabla: string; poliza: number };
  return {
    sucursal: txt(g.sucursal), folio: folio7(g.folio), solicitud: folio7(g.solicitud), tabla: p.tabla, poliza: p.poliza,
    poliza_texto: txt(g.poliza_texto), fecha: txt(g.fecha) || null, marca: txt(g.marca) || null, dueno: txt(g.dueno),
    ...sinIvaDe(g.sin_iva),
  };
}

// ── El intento ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** `en_curso` — hablando con Kepler · `en_duda` — el COMMIT no contestó · `cierre_pendiente` — Kepler quedó, falta la Suite · `hecho`. */
export type EstadoDelIntento = 'en_curso' | 'en_duda' | 'cierre_pendiente' | 'hecho';

export interface IntentoDeCancelacion {
  /** Lo que sólo tiene quien está intentando: cerrar o soltar la petición lo exige. */
  id: string;
  /** Quién autorizó (D2). Un reintento lo hace a su nombre: la decisión fue suya. */
  autoriza: string;
  /** Cuándo empezó este intento (ISO). */
  desde: string;
  estado: EstadoDelIntento;
  /** Quién lo retomó, si no fue quien autorizó. */
  reintento_por?: string | null;
  /** Lo último que pasó, en llano. */
  motivo?: string | null;
  /** Lo que contestó Kepler, si contestó. */
  kepler?: LoQueHizoKepler | null;
  /** La foto de Kepler antes de cancelar: la única que queda de los renglones que Kepler borra. */
  original?: OriginalDelGasto | null;
}

const ESTADOS_DEL_INTENTO: readonly EstadoDelIntento[] = ['en_curso', 'en_duda', 'cierre_pendiente', 'hecho'];

/** El intento guardado en el `payload` de la petición, o `null`. */
export function intentoDe(payload: unknown): IntentoDeCancelacion | null {
  const i = (payload as { intento?: Partial<IntentoDeCancelacion> } | null)?.intento;
  if (!i || typeof i !== 'object' || !txt(i.id) || !ESTADOS_DEL_INTENTO.includes(i.estado as EstadoDelIntento)) return null;
  return {
    id: txt(i.id), autoriza: txt(i.autoriza), desde: txt(i.desde), estado: i.estado as EstadoDelIntento,
    reintento_por: i.reintento_por ?? null, motivo: i.motivo ?? null, kepler: i.kepler ?? null, original: i.original ?? null,
  };
}

/**
 * **¿Se puede retomar una petición ya autorizada (`approved`)?** Sí si quedó en duda o con el cierre pendiente, o si su
 * intento lleva `INTENTO_HUERFANO_MIN` sin terminar. No mientras otro intento sigue vivo: el doble clic no repite.
 */
export function puedeRetomar(intento: IntentoDeCancelacion | null, ahora: Date): { puede: true } | { puede: false; explicacion: string } {
  if (!intento) return { puede: true };
  if (intento.estado === 'en_duda' || intento.estado === 'cierre_pendiente') return { puede: true };
  const desde = Date.parse(intento.desde);
  if (!Number.isFinite(desde) || ahora.getTime() - desde >= INTENTO_HUERFANO_MIN * 60_000) return { puede: true };
  return {
    puede: false,
    explicacion: `Ya se está cancelando: la autorizó ${intento.autoriza || 'otra persona'} hace un momento. Espera a que termine y actualiza la lista.`,
  };
}

// ── Lo que contestó Kepler ──────────────────────────────────────────────────────────────────────────────────────────

export type LoQueHizoKepler = 'cancelado' | 'solo_solicitud' | 'ya_estaba';

export type DesenlaceDeKepler =
  /** Kepler ya no tiene el gasto ni la solicitud vivos: se cierra en la Suite. */
  | { tipo: 'cerrar'; kepler: LoQueHizoKepler; resultado: string; original: OriginalDelGasto | null }
  /**
   * Este intento no escribió nada en Kepler. `leyoElGastoVivo`: Kepler contestó que no después de leer el gasto vivo con
   * candado (`rechazado` sin reintento), así que tampoco un intento anterior lo canceló (la transacción es una sola).
   */
  | { tipo: 'no_escribio'; motivo: string; leyoElGastoVivo: boolean }
  /** No se sabe si quedó: la petición se queda autorizada y a la vista; volver a autorizarla lee Kepler. */
  | { tipo: 'en_duda'; motivo: string; original: OriginalDelGasto | null };

/** Lo que pasó en Kepler, en una frase: queda en la petición y en el vale. */
export function textoDeKepler(kepler: LoQueHizoKepler, g: Pick<GastoDeLaPeticion, 'folio' | 'solicitud'>): string {
  if (kepler === 'cancelado') return `Cancelados en Kepler el gasto X-A-10 ${g.folio} y su solicitud ${g.solicitud}`;
  if (kepler === 'solo_solicitud') return `El gasto X-A-10 ${g.folio} ya estaba cancelado en Kepler; se canceló su solicitud ${g.solicitud}`;
  return `El gasto X-A-10 ${g.folio} y su solicitud ${g.solicitud} ya estaban cancelados en Kepler: se cerró en la Suite`;
}

export function desenlaceDeKepler(r: ResultadoCancelacionGasto, g: Pick<GastoDeLaPeticion, 'folio' | 'solicitud'>): DesenlaceDeKepler {
  switch (r.estado) {
    case 'cancelado':
    case 'solo_solicitud':
      return { tipo: 'cerrar', kepler: r.estado, resultado: textoDeKepler(r.estado, g), original: r.original };
    case 'ya_estaba':
      return { tipo: 'cerrar', kepler: 'ya_estaba', resultado: textoDeKepler('ya_estaba', g), original: null };
    case 'en_duda':
      return {
        tipo: 'en_duda', original: r.original ?? null,
        motivo: `Kepler no contestó al confirmar la cancelación del gasto X-A-10 ${g.folio} (${r.motivo}): no se sabe si quedó. Vuelve a autorizarla: se lee Kepler y no se repite`,
      };
    case 'apagado':
      return { tipo: 'no_escribio', motivo: r.motivo, leyoElGastoVivo: false };
    case 'rechazado':
      return r.reintentable
        ? { tipo: 'no_escribio', motivo: `${r.motivo}. Intenta de nuevo en un momento`, leyoElGastoVivo: false }
        : { tipo: 'no_escribio', motivo: r.motivo, leyoElGastoVivo: true };
    default:
      return { tipo: 'no_escribio', motivo: 'Kepler contestó algo que la Suite no conoce: no se escribió nada; avisa a Sistemas', leyoElGastoVivo: false };
  }
}

/**
 * **Cuando este intento no escribió nada en Kepler, ¿la petición vuelve a «por decidir»?**
 *  · Primer intento (no había otro): sí (`soltar`), con el porqué. Nada pudo quedar escrito antes.
 *  · Venía con el cierre pendiente: Kepler ya quedó cancelado; se queda así hasta cerrarlo.
 *  · Venía en duda (o de un intento que murió a la mitad): sólo si Kepler leyó el gasto vivo; si no contestó o está
 *    apagado, se queda en duda: soltarla perdería la foto de lo que Kepler pudo haber borrado.
 */
export function trasNoEscribir(anterior: IntentoDeCancelacion | null, leyoElGastoVivo: boolean): 'soltar' | 'en_duda' | 'cierre_pendiente' {
  if (!anterior) return 'soltar';
  if (anterior.estado === 'cierre_pendiente') return 'cierre_pendiente';
  return leyoElGastoVivo ? 'soltar' : 'en_duda';
}

/**
 * **El cierre de un reintento**: si un intento anterior ya canceló en Kepler (y faltó la Suite), el reintento lee
 * `ya_estaba`; lo que queda es lo que hizo el anterior y su foto, no «ya estaban cancelados».
 */
export function cierreConLoAnterior(
  d: { kepler: LoQueHizoKepler; original: OriginalDelGasto | null },
  anterior: IntentoDeCancelacion | null,
  g: Pick<GastoDeLaPeticion, 'folio' | 'solicitud'>,
): { kepler: LoQueHizoKepler; resultado: string; original: OriginalDelGasto | null } {
  const kepler = d.kepler === 'ya_estaba' && anterior?.kepler && anterior.kepler !== 'ya_estaba' ? anterior.kepler : d.kepler;
  return { kepler, resultado: textoDeKepler(kepler, g), original: d.original ?? anterior?.original ?? null };
}

/**
 * ¿El lazo de G.5 ya vio en el ODS el gasto y la solicitud cancelados? Entonces un reintento cierra sin hablar con
 * Kepler: es la salida de una petición en duda aunque el interruptor se haya apagado después.
 */
export function yaLoVioElOds(v: { kepler_expense_status?: string | null; kepler_request_status?: string | null }): boolean {
  return v.kepler_expense_status === 'cancelled' && v.kepler_request_status === 'cancelled';
}

/**
 * **El cierre del vale**: el del lazo de G.5 (`cancelled` y suelta folio, póliza y fecha, con la nota) y el de la F3
 * (`rechazada` con el motivo de cancelación, `kepler_request_status = cancelled`). Sin las marcas de tiempo: las pone el
 * servicio con la hora de la base.
 */
export function cierreDelVale(g: GastoDeLaPeticion, autoriza: string, motivo: string, resultado: string): Record<string, string | null> {
  return {
    status: 'rechazada',
    validated_by: autoriza || null,
    motivo_rechazo: `${CANCELADA_EN_KEPLER_DESDE_LA_SUITE}: ${motivo}`.slice(0, 500),
    kepler_request_status: 'cancelled',
    kepler_request_next_at: null,
    kepler_request_note: `${resultado}; lo autorizó ${autoriza}`.slice(0, 500),
    kepler_expense_status: 'cancelled',
    kepler_expense_folio: null,
    kepler_expense_policy: null,
    kepler_expense_date: null,
    kepler_expense_net_amount: null,
    kepler_expense_next_at: null,
    kepler_expense_note: `${resultado} (póliza ${g.poliza_texto}); lo autorizó ${autoriza}`.slice(0, 500),
  };
}

// ── Lo que frena antes de reclamar ──────────────────────────────────────────────────────────────────────────────────

/** Por qué la Suite no cancela el gasto hoy: lo de siempre («cancélalo en Kepler») más el porqué. */
export function textoGastoVivoSinCancelar(folio: string, porque: string): string {
  return `${textoGastoVivo(folio)} (${porque})`;
}

/** D4 en la Suite, en llano. Vacío = nada pagado ni apartado. `anticipos: null` = la tabla no existe en esta base. */
export function pagosEnPalabras(c: { caja: number; calendario: number; anticipos: number | null }): string[] {
  const out: string[] = [];
  if (c.caja > 0) out.push(`${c.caja} movimiento(s) en Caja General`);
  if (c.calendario > 0) out.push(`${c.calendario} renglón(es) en el Calendario de pagos`);
  if ((c.anticipos ?? 0) > 0) out.push(`${c.anticipos} anticipo(s) pedido(s)`);
  return out;
}

/**
 * **D4, lo que sólo sabe la Suite**: lo pagado o apartado contra el gasto. Kepler dice lo suyo (abono en la CxP,
 * aplicaciones en `kdxf`); esto es lo que todavía no llega a Kepler:
 *  · Caja General (`finance.cash_ledger`, `origen_tipo = 'gasto'`, `origen_ref = NN|XA1001|folio`, como `[CG.149]`);
 *  · el Calendario (`finance.payment_allocation_items` con la llave `kepler_payable` del gasto, en un pago no cancelado:
 *    pendiente o ya pagado);
 *  · los anticipos de gasto pedidos (`[PGP.186]`). Su tabla no está en todas las bases: sin ella no hay anticipos.
 * Si una lectura falla, falla todo (falla cerrado): quien llama no reclama.
 */
export async function pagosDelGastoEnLaSuite(trx: Knex | Knex.Transaction, tenantId: string, sucursal: string, folio: string): Promise<string[]> {
  const n = (r: Array<{ n: string | number }>) => Number(r[0]?.n ?? 0);
  const caja = n(await trx('finance.cash_ledger').where({ tenant_id: tenantId, origen_tipo: 'gasto', origen_ref: `${sucursal}|XA1001|${folio}` })
    .whereNull('deleted_at').whereNot('estado', 'cancelado').count({ n: '*' }) as Array<{ n: string }>);
  const calendario = n(await trx('finance.payment_allocation_items as i')
    .join('finance.payment_allocations as a', 'a.id', 'i.allocation_id')
    .where({ 'i.tenant_id': tenantId, 'i.obligation_source': 'kepler_payable', 'i.obligation_id': keplerPayableId(sucursal, 10, 1, folio) })
    .whereNot('a.status', 'cancelled').count({ n: '*' }) as Array<{ n: string }>);
  const hayAnticipos = Boolean((await trx.raw(`SELECT to_regclass('commercial.supplier_expense_advance_requests') IS NOT NULL AS ok`)).rows[0]?.ok);
  const anticipos = hayAnticipos
    ? n(await trx('commercial.supplier_expense_advance_requests')
      .where({ tenant_id: tenantId, status: 'requested', kepler_sucursal: sucursal, kepler_doc_tipo: 10, kepler_doc_sub: 1, kepler_folio: folio })
      .count({ n: '*' }) as Array<{ n: string }>)
    : null;
  return pagosEnPalabras({ caja, calendario, anticipos });
}

/**
 * Una fila por sucursal a la vez reclama una cancelación de gasto: sin esto, dos peticiones de la misma sucursal leen el
 * tope a la vez y pasan las dos. Candado de la transacción (no pide permiso de UPDATE sobre el interruptor).
 */
export async function turnoDeLaSucursal(trx: Knex.Transaction, tenantId: string, sucursal: string): Promise<void> {
  await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [`pgp265:cancelacion_gasto:${tenantId}:${sucursal}`]);
}

/** El renglón del interruptor de una sucursal; `null` si no existe (sin la migración, o sin renglón: apagado). */
export async function interruptorDeCancelacionGasto(trx: Knex.Transaction, sucursal: string): Promise<{ encendida: boolean; tope_dia: number | null } | null> {
  const sw = await trx.transaction(async (sp) => sp('commercial.kepler_push_switch')
    .where({ sucursal, tipo: TIPO_INTERRUPTOR_CANCELACION_GASTO })
    .first<{ encendida: boolean; tope_dia: number | null } | undefined>('encendida', 'tope_dia')).catch(() => undefined);
  return sw ? { encendida: sw.encendida === true, tope_dia: sw.tope_dia === null || sw.tope_dia === undefined ? null : Number(sw.tope_dia) } : null;
}

/** Las sucursales con el interruptor encendido (para la lista). Sin la tabla, ninguna. */
export async function sucursalesConCancelacionGasto(trx: Knex.Transaction): Promise<Set<string>> {
  const filas = await trx.transaction(async (sp) => sp('commercial.kepler_push_switch')
    .where({ tipo: TIPO_INTERRUPTOR_CANCELACION_GASTO, encendida: true }).pluck('sucursal')).catch(() => [] as string[]);
  return new Set((filas as string[]).map(String));
}

/**
 * **El tope del día**: los gastos que esta sucursal ya canceló hoy desde la Suite (hora de México), más los que están en
 * curso. Sin contar esta misma petición (un reintento no gasta otro cupo).
 */
export async function gastosCanceladosHoy(trx: Knex | Knex.Transaction, tenantId: string, sucursal: string, hoy: string, sinContar: string): Promise<number> {
  const r = await trx('finance.proposed_actions')
    .where({ tenant_id: tenantId, kind: KIND_CANCELACION_SOLICITUD }).whereNot('id', sinContar)
    .whereRaw(`payload->'gasto'->>'sucursal' = ?`, [sucursal])
    .where((w) => w.where('estado', 'approved')
      .orWhere((x) => x.where('estado', 'executed').whereRaw(`payload->'intento'->>'kepler' IN ('cancelado', 'solo_solicitud')`)))
    .whereRaw(`(coalesce(executed_at, decided_at, created_at) AT TIME ZONE 'America/Mexico_City')::date = ?::date`, [hoy])
    .count({ n: '*' }) as Array<{ n: string }>;
  return Number(r[0]?.n ?? 0);
}
