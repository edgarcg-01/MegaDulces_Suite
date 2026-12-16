import type { Knex } from 'knex';

import type { ConfiguracionGlobal, CamposPedidoGlobal, EstadoPedidoGlobal, FilaPedidoGlobal, TicketsDelPedido } from './factura-global.pedido';
import { configuracionGlobal, OCUPAN_EL_DIA, TIPO_INTERRUPTOR_GLOBAL } from './factura-global.pedido';

/**
 * `[CSU.GL.3.2]` La bitácora de los pedidos de la factura global (`finance.global_invoice_kepler_writes`) y lo que la separa de la
 * conversión de tickets a factura no fiscal (`finance.ticket_invoice_kepler_writes`): las dos toman los tickets de contado
 * de un día. Toda función recibe la transacción de quien la llama.
 */
export const TABLA_GLOBALES = 'finance.global_invoice_kepler_writes';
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

/** `false` = falta la migración: lo que lee la pantalla y la conversión de tickets siguen igual. */
export async function hayTablaDeGlobales(trx: Trx): Promise<boolean> {
  return !!(await trx.raw('SELECT to_regclass(?) AS r', [TABLA_GLOBALES])).rows[0]?.r;
}

/** ¿Hay una global de ese día pedida y sin terminar? Sin la tabla, no. */
export async function globalEnCurso(trx: Trx, tenantId: string, sucursal: string, dia: string): Promise<boolean> {
  if (!(await hayTablaDeGlobales(trx))) return false;
  return !!(await trx(TABLA_GLOBALES).where({ tenant_id: tenantId, sucursal, sale_date: dia }).whereIn('status', GLOBAL_EN_CURSO).first('id'));
}

/** Cuántos tickets de CONTADO de ese día están en la cola de conversión a factura no fiscal (los de un cliente con nombre no entran a la global). */
export async function ticketsEnConversion(trx: Trx, tenantId: string, sucursal: string, dia: string): Promise<number> {
  const r = await trx(TABLA_CONVERSION).where({ tenant_id: tenantId, sucursal, ticket_date: dia }).whereNull('customer_code').whereIn('status', CONVERSION_EN_CURSO)
    .count<{ n: string }[]>('* as n');
  return Number(r[0]?.n ?? 0);
}

/** `sinTickets`: la lista de la pantalla se lee cada pocos segundos y un día grande guarda cientos. */
export async function leerPedidos(trx: Trx, tenantId: string, f: {
  id?: string; sucursales?: readonly string[]; desde?: string; hasta?: string; estados?: readonly EstadoPedidoGlobal[]; sinTickets?: boolean;
}): Promise<FilaPedidoGlobal[]> {
  const q = trx(TABLA_GLOBALES).where({ tenant_id: tenantId }).select(
    'id', 'sucursal', 'status', 'tickets', 'amount', f.sinTickets ? trx.raw(`'[]'::jsonb AS request`) : 'request', 'attempts', 'kepler_folio', 'kepler_uuid', 'kepler_policy', 'kepler_total', 'note', 'requested_by_name',
    trx.raw(`to_char(sale_date, 'YYYY-MM-DD') AS sale_date`), trx.raw(ISO('requested_at')), trx.raw(ISO('updated_at')), trx.raw(ISO('written_at')),
  ).orderBy([{ column: 'requested_at' }, { column: 'id' }]);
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

/** Guarda el pedido. `null` = el día ya tiene uno vivo (el índice único decide, no una pregunta antes). */
export async function insertarPedido(
  trx: Trx, tenantId: string, p: { sucursal: string; dia: string; tickets: number; amount: number; request: TicketsDelPedido }, quien: Quien,
): Promise<string | null> {
  const note = `La pidió ${quien.nombre}`;
  const r = await trx.raw(
    `INSERT INTO ${TABLA_GLOBALES} (tenant_id, sucursal, sale_date, status, tickets, amount, request, requested_by, requested_by_name, note, history, created_by, updated_by)
     VALUES (?, ?, ?::date, 'pendiente', ?, ?, ?::jsonb, ?, ?, ?, jsonb_build_array(jsonb_build_object('at', now(), 'status', 'pendiente', 'note', ?::text, 'by', ?::text)), ?, ?)
     ON CONFLICT (tenant_id, sucursal, sale_date) WHERE status IN (${OCUPAN_EL_DIA.map((e) => `'${e}'`).join(',')}) DO NOTHING
     RETURNING id::text AS id`,
    [tenantId, p.sucursal, p.dia, p.tickets, p.amount, JSON.stringify(p.request), quien.id, quien.nombre, note, note, quien.nombre, quien.id, quien.id] as never,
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
