import type { Knex } from 'knex';

import type { Periodicidad, PeriodoGlobal } from './factura-global-docnew.armador';

import type { VigenciaPeriodicidad } from './factura-global';
import type { ConfiguracionGlobal, CamposPedidoGlobal, EstadoPedidoGlobal, FilaPedidoGlobal, TicketsDelPedido } from './factura-global.pedido';
import { configuracionGlobal, OCUPAN_EL_DIA, TIPO_INTERRUPTOR_GLOBAL } from './factura-global.pedido';

/**
 * `[CSU.GL.3.2]` La bitácora de los pedidos de la factura global (`finance.global_invoice_kepler_writes`) y lo que la separa de la
 * conversión de tickets a factura no fiscal (`finance.ticket_invoice_kepler_writes`): las dos toman los tickets de contado
 * de un día. Toda función recibe la transacción de quien la llama.
 */
export const TABLA_GLOBALES = 'finance.global_invoice_kepler_writes';
/** `[CSU.GL.6.2]` La periodicidad de cada sucursal, con vigencia (ley 5). */
export const TABLA_PERIODICIDAD = 'finance.global_invoice_periodicity';
/**
 * `[CSU.GL.6.2]` El rango de un pedido, como lo lee la restricción de la base (`_periodo_sin_traslape`): el de antes, sin
 * `period_start`, es su día.
 */
const DESDE = 'coalesce(period_start, sale_date)';
const TABLA_CONVERSION = 'finance.ticket_invoice_kepler_writes';
/** Un ticket en cualquiera de éstos todavía puede convertirse. */
const CONVERSION_EN_CURSO = ['pendiente', 'escribiendo', 'en_duda', 'apagado'];
/** Con un pedido en éstos, los tickets del día son de la global. `escrito` no hace falta: en Kepler ya están facturados. */
const GLOBAL_EN_CURSO = ['pendiente', 'escribiendo', 'en_duda'];
const ISO = (col: string): string => `to_char(${col} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS ${col}`;

type Trx = Knex.Transaction;
export interface Quien { id: string | null; nombre: string }

/**
 * El candado del día de una sucursal, hasta que termine la transacción: pedir la global y confirmar una conversión preguntan
 * cada una por la otra, y sin él las dos podrían preguntar a la vez y pasar.
 */
export async function candadoDelDia(trx: Trx, tenantId: string, sucursal: string, dia: string): Promise<void> {
  await trx.raw('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', [`contado|${tenantId}|${sucursal}|${dia}`]);
}

/** Los días de un periodo, del primero al último. */
export function diasDelPeriodo(p: Pick<PeriodoGlobal, 'desde' | 'hasta'>): string[] {
  const dias: string[] = [];
  for (let ms = Date.parse(`${p.desde}T12:00:00Z`); ms <= Date.parse(`${p.hasta}T12:00:00Z`); ms += 86_400_000) dias.push(new Date(ms).toISOString().slice(0, 10));
  return dias;
}

/**
 * `[CSU.GL.6.2]` El candado de cada día del periodo, del primero al último: una conversión de cualquiera de sus días espera, o
 * la semana espera a la conversión. Siempre en el mismo orden, para que dos pedidos que comparten días no se esperen en cruz.
 */
export async function candadosDelPeriodo(trx: Trx, tenantId: string, sucursal: string, p: Pick<PeriodoGlobal, 'desde' | 'hasta'>): Promise<void> {
  for (const dia of diasDelPeriodo(p)) await candadoDelDia(trx, tenantId, sucursal, dia);
}

/** `false` = falta la migración: lo que lee la pantalla y la conversión de tickets siguen igual. */
export async function hayTablaDeGlobales(trx: Trx): Promise<boolean> {
  return !!(await trx.raw('SELECT to_regclass(?) AS r', [TABLA_GLOBALES])).rows[0]?.r;
}

/**
 * ¿Hay una global de ese día pedida y sin terminar? Sin la tabla, no. `[CSU.GL.6.2]` La de una semana cubre cada uno de sus
 * días: un ticket del lunes no se convierte mientras se pide la semana que lo lleva.
 */
export async function globalEnCurso(trx: Trx, tenantId: string, sucursal: string, dia: string): Promise<boolean> {
  if (!(await hayTablaDeGlobales(trx))) return false;
  return !!(await trx(TABLA_GLOBALES).where({ tenant_id: tenantId, sucursal }).whereIn('status', GLOBAL_EN_CURSO)
    .andWhereRaw(`${DESDE} <= ?::date AND sale_date >= ?::date`, [dia, dia]).first('id'));
}

/**
 * Cuántos tickets de CONTADO de ese día están en la cola de conversión a factura no fiscal (los de un cliente con nombre no entran
 * a la global). `[CSU.GL.6.2]` Con `hasta`, los del periodo.
 */
export async function ticketsEnConversion(trx: Trx, tenantId: string, sucursal: string, dia: string, hasta = dia): Promise<number> {
  const r = await trx(TABLA_CONVERSION).where({ tenant_id: tenantId, sucursal }).whereBetween('ticket_date', [dia, hasta]).whereNull('customer_code').whereIn('status', CONVERSION_EN_CURSO)
    .count<{ n: string }[]>('* as n');
  return Number(r[0]?.n ?? 0);
}

/**
 * `[CSU.GL.6.2]` La periodicidad de la sucursal en la semana de ese día: la del último cambio cuyo lunes no la pasa (ley 5). Sin
 * cambios, o sin la tabla, diaria. Se lee del lunes porque un cambio vale siempre desde una semana completa.
 */
export async function periodicidadDelDia(trx: Trx, tenantId: string, sucursal: string, dia: string): Promise<Periodicidad> {
  if (!(await trx.raw('SELECT to_regclass(?) AS r', [TABLA_PERIODICIDAD])).rows[0]?.r) return 'diaria';
  const r = await trx(TABLA_PERIODICIDAD).where({ tenant_id: tenantId, sucursal })
    .andWhereRaw(`valid_from <= date_trunc('week', ?::date::timestamp)::date`, [dia]).orderBy('valid_from', 'desc').first('periodicity');
  return r?.periodicity === 'semanal' ? 'semanal' : 'diaria';
}

/**
 * `[CSU.GL.6.3]` Los renglones de periodicidad de esas sucursales, para decidir día por día con `periodicidadEn` sin volver a la
 * base. Una sola consulta, del tenant de la sesión (RLS). Sin revisar si la tabla existe: R6c sale después de la migración de R6b
 * (`csugl62`), y el despliegue no corre con una migración pendiente.
 */
export async function leerVigencias(trx: Trx, sucursales: readonly string[]): Promise<VigenciaPeriodicidad[]> {
  if (!sucursales.length) return [];
  return (await trx.raw(
    `SELECT sucursal, to_char(valid_from, 'YYYY-MM-DD') AS valid_from, periodicity FROM ${TABLA_PERIODICIDAD}
      WHERE tenant_id = public.current_tenant_id() AND sucursal = ANY(?::text[]) ORDER BY sucursal, valid_from`,
    [[...sucursales]],
  )).rows as VigenciaPeriodicidad[];
}

/** `sinTickets`: la lista de la pantalla se lee cada pocos segundos y un día grande guarda cientos. */
export async function leerPedidos(trx: Trx, tenantId: string, f: {
  id?: string; sucursales?: readonly string[]; desde?: string; hasta?: string; estados?: readonly EstadoPedidoGlobal[]; sinTickets?: boolean;
  /** `[CSU.GL.6.2]` Los que tocan algún día de ese periodo (`desde`/`hasta` filtran por su último día). */
  traslapa?: Pick<PeriodoGlobal, 'desde' | 'hasta'>;
}): Promise<FilaPedidoGlobal[]> {
  const q = trx(TABLA_GLOBALES).where({ tenant_id: tenantId }).select(
    'id', 'sucursal', 'status', 'tickets', 'amount', f.sinTickets ? trx.raw(`'[]'::jsonb AS request`) : 'request', 'attempts', 'kepler_folio', 'kepler_uuid', 'kepler_policy', 'kepler_total', 'note', 'requested_by_name',
    trx.raw(`to_char(sale_date, 'YYYY-MM-DD') AS sale_date`), trx.raw(`to_char(${DESDE}, 'YYYY-MM-DD') AS period_start`), 'periodicity',
    trx.raw(ISO('requested_at')), trx.raw(ISO('updated_at')), trx.raw(ISO('written_at')),
  ).orderBy([{ column: 'requested_at' }, { column: 'id' }]);
  if (f.traslapa) q.andWhereRaw(`${DESDE} <= ?::date AND sale_date >= ?::date`, [f.traslapa.hasta, f.traslapa.desde]);
  if (f.id) q.andWhere('id', f.id);
  if (f.sucursales) q.whereIn('sucursal', [...f.sucursales]);
  if (f.desde) q.andWhere('sale_date', '>=', f.desde);
  if (f.hasta) q.andWhere('sale_date', '<=', f.hasta);
  if (f.estados) q.whereIn('status', [...f.estados]);
  return ((await q) as FilaPedidoGlobal[]).map((x) => ({ ...x, tickets: Number(x.tickets), amount: Number(x.amount), attempts: Number(x.attempts), kepler_total: x.kepler_total === null ? null : Number(x.kepler_total) }));
}

const historia = (trx: Trx, status: string, note: string, por: string, detalle?: string) =>
  trx.raw(`history || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('at', now(), 'status', ?::text, 'note', ?::text, 'by', ?::text, 'detail', ?::text)))`, [status, note, por, detalle?.slice(0, 500) ?? null] as never);

/** Las sucursales con el interruptor encendido. */
export async function sucursalesEncendidas(trx: Trx, tenantId: string, sucursales: readonly string[]): Promise<string[]> {
  return trx('commercial.kepler_push_switch').where({ tenant_id: tenantId, tipo: TIPO_INTERRUPTOR_GLOBAL, encendida: true }).whereIn('sucursal', [...sucursales])
    .orderBy('sucursal').pluck('sucursal');
}

/**
 * Guarda el pedido. `null` = el periodo ya tiene uno vivo que se le traslapa: lo decide la base, no una pregunta antes.
 * `[CSU.GL.6.2]` `ON CONFLICT DO NOTHING` sin nombrar la restricción: cubre la de rango (`_periodo_sin_traslape`) y el índice único
 * por día que se queda mientras haya código que lo nombre. La de rango no se puede nombrar en un `ON CONFLICT (columnas)`.
 */
export async function insertarPedido(
  trx: Trx, tenantId: string, p: { sucursal: string; periodo: PeriodoGlobal; tickets: number; amount: number; request: TicketsDelPedido }, quien: Quien,
): Promise<string | null> {
  const { periodo } = p;
  const note = `La pidió ${quien.nombre}`;
  const r = await trx.raw(
    `INSERT INTO ${TABLA_GLOBALES} (tenant_id, sucursal, sale_date, period_start, periodicity, status, tickets, amount, request, requested_by, requested_by_name, note, history, created_by, updated_by)
     VALUES (?, ?, ?::date, ?::date, ?, 'pendiente', ?, ?, ?::jsonb, ?, ?, ?, jsonb_build_array(jsonb_build_object('at', now(), 'status', 'pendiente', 'note', ?::text, 'by', ?::text)), ?, ?)
     ON CONFLICT DO NOTHING
     RETURNING id::text AS id`,
    [tenantId, p.sucursal, periodo.hasta, periodo.desde, periodo.periodicidad, p.tickets, p.amount, JSON.stringify(p.request), quien.id, quien.nombre, note, note, quien.nombre, quien.id, quien.id] as never,
  );
  return (r.rows[0]?.id as string | undefined) ?? null;
}

/**
 * Cambia de estado sólo si sigue como se leyó (estado e intentos): dos procesos con el mismo pedido no pueden ganarlo los
 * dos. `reclamar` suma el intento. `false` = alguien más lo movió.
 */
export async function moverPedido(
  trx: Trx, tenantId: string, f: Pick<FilaPedidoGlobal, 'id' | 'status' | 'attempts'>, campos: CamposPedidoGlobal, por: Quien, o: { reclamar?: boolean } = {},
): Promise<boolean> {
  const { detalle, ...c } = campos;
  const n = await trx(TABLA_GLOBALES).where({ tenant_id: tenantId, id: f.id, status: f.status, attempts: f.attempts }).update({
    ...c, history: historia(trx, c.status, c.note, por.nombre, detalle), updated_at: trx.fn.now(), updated_by: por.id,
    ...(o.reclamar ? { attempts: trx.raw('attempts + 1') } : {}),
  } as never);
  return n === 1;
}

/** El interruptor de la sucursal y las que ya se pidieron hoy (hora de México), sin contar `menos`. */
export async function configuracionDeLaSucursal(
  trx: Trx, tenantId: string, sucursal: string, hoy: string, motivosDelProceso: string[], menos?: string,
): Promise<ConfiguracionGlobal> {
  const sw = await trx('commercial.kepler_push_switch').where({ tenant_id: tenantId, sucursal, tipo: TIPO_INTERRUPTOR_GLOBAL }).first('encendida', 'tope_dia');
  const q = trx(TABLA_GLOBALES).where({ tenant_id: tenantId, sucursal }).whereIn('status', [...OCUPAN_EL_DIA, 'de_baja'])
    .andWhereRaw(`(requested_at AT TIME ZONE 'America/Mexico_City')::date = ?::date`, [hoy]);
  if (menos) q.whereNot('id', menos);
  const hoyVan = Number((await q.count<{ n: string }[]>('* as n'))[0]?.n ?? 0);
  return configuracionGlobal(
    sucursal, { motivos: motivosDelProceso },
    sw ? { encendida: !!sw.encendida, tope_dia: sw.tope_dia === null || sw.tope_dia === undefined ? null : Number(sw.tope_dia) } : null, hoyVan,
  );
}
