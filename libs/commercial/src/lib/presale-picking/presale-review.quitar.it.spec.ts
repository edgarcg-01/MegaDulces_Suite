/**
 * `[MCP.55]` «Quitar del pedido» en la revisión — contra Postgres real.
 *
 * Corre el SERVICIO REAL de la revisión (`PresaleReviewService`) como `app_runtime` (RLS), con el cuerpo que manda la
 * pantalla. Un producto que SÍ llegó (se contó) pero ya no se quiere: no se cobra, lo contado regresa al almacén y el
 * motivo es obligatorio. El ajuste del pedido (`orders.ajustarTrasRevision`) se registra en vez de ejecutarse: es el
 * mismo camino que ya usa «No hay» para quitar un renglón; aquí se prueba que el plan lo pida.
 * Todo va en UNA transacción que se revierte: no queda nada.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a localhost y NO a prod (se compara el `system_identifier`).
 */
import knexFactory, { type Knex } from 'knex';

import { PresalePickingService } from './presale-picking.service';
import { PresaleReviewService } from './presale-review.service';
import { PresaleControlService } from '../presale-control/presale-control.service';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[MCP.55] NO MEDIDO: sin TP_IT_DB «Quitar del pedido» no corre contra base real.');

async function mensaje(p: Promise<unknown>): Promise<string> {
  try { await p; return ''; } catch (e) { return `${(e as { getStatus?: () => number }).getStatus?.() ?? -1} ${(e as Error).message}`; }
}

suite('[MCP.55] la caja quita del pedido lo que llegó y ya no se quiere (base real)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let surtidor = '';
  let cajera = '';
  let pedido = '';
  const ajustes: Array<{ orderId: string; quitar: string[] }> = [];

  const tk = { run: <T>(a: unknown, b?: unknown) => trx.transaction((sp) => (typeof a === 'function' ? (a as (t: Knex.Transaction) => Promise<T>) : (b as (t: Knex.Transaction) => Promise<T>))(sp)) };
  const scope = { readParam: async () => null, warehouseIds: async () => null, current: async () => ({}), assertCanWrite: async () => undefined };
  const ctx = (userId: string) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId }) });
  const ordenes = {
    ajustarTrasRevision: async (_t: unknown, orderId: string, plan: { quitar: string[] }) => {
      ajustes.push({ orderId, quitar: [...plan.quitar] });
      return { total_before: 50, total_after: 30 };
    },
  };
  const mesa = (userId: string) => new PresaleControlService(tk as never, ctx(userId) as never, scope as never);
  const surtido = (userId: string) => new PresalePickingService(tk as never, ctx(userId) as never, scope as never, ordenes as never, mesa(userId),
    { emitTo: () => undefined } as never, { sendToUser: async () => undefined } as never);
  const revision = (userId: string) => new PresaleReviewService(tk as never, scope as never, ordenes as never, surtido(userId));

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    const us = (await trx.raw(`SELECT id FROM identity.users WHERE tenant_id = ? AND deleted_at IS NULL ORDER BY created_at LIMIT 2`, [M])).rows as Array<{ id: string }>;
    if (us.length < 2) throw new Error('NO MEDIDO: la base necesita al menos dos usuarios del tenant.');
    [surtidor, cajera] = [us[0].id, us[1].id];
    const hoy = (await trx.raw(`SELECT to_char((now() AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD') AS d`)).rows[0].d as string;
    const w = (await trx('commercial.warehouses').where({ tenant_id: M, kepler_code: '01' }).first('id'))
      ?? (await trx('commercial.warehouses').insert({ tenant_id: M, code: 'SIM01', name: 'SIM 01', kepler_code: '01' }).returning('id'))[0];
    const [ruta] = await trx('trade.catalogs').insert({ tenant_id: M, catalog_id: 'rutas', value: '9V955 SIM', erp_vendor_code: '9V955', erp_source_branch: '01' }).returning('id');
    await trx('identity.users').where({ id: surtidor }).update({ route_id: ruta.id });
    const marca = (await trx.raw('SELECT id FROM catalog.brands LIMIT 1')).rows[0]?.id;
    const [a] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: 'SIM CHICLE', sku: 'SIMCH55' }).returning('id');
    const [b] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: 'SIM PALETA', sku: 'SIMPA55' }).returning('id');
    const [c] = await trx('commercial.customers').insert({ tenant_id: M, code: 'K01-95501', name: 'SIM 95501', erp_customer_code: '95501', erp_source_branch: '01' }).returning('id');
    const [o] = await trx('commercial.orders').insert({
      tenant_id: M, code: 'PD-2026-95501', customer_id: c.id, user_id: surtidor, warehouse_id: w.id, status: 'confirmed', delivery_type: 'route', total: 50, requested_delivery_date: hoy,
    }).returning('id');
    await trx('commercial.order_lines').insert([
      { tenant_id: M, order_id: o.id, product_id: a.id, line_number: 1, quantity: 2, unit_price: 10, line_subtotal: 20, line_tax: 0, line_total: 20, qty_unit: 'PAQ', qty_factor: 1 },
      { tenant_id: M, order_id: o.id, product_id: b.id, line_number: 2, quantity: 3, unit_price: 10, line_subtotal: 30, line_tax: 0, line_total: 30, qty_unit: 'PAQ', qty_factor: 1 },
    ]);
    pedido = o.id as string;
    await trx.raw('SET LOCAL ROLE app_runtime');
    await surtido(surtidor).start(pedido);
    const d = await surtido(surtidor).detail(pedido);
    await surtido(surtidor).finish(pedido, { lines: d.lines.map((l) => ({ line_id: l.line_id, picked: l.qty })) });
  }, 240_000);

  afterAll(async () => {
    await trx?.rollback().catch(() => undefined);
    await knex?.destroy();
  });

  it('1 · [cajera] quitar sin motivo, sin contar, o cobrando algo: no se escribe nada', async () => {
    const svc = revision(cajera);
    const d = await svc.detail(pedido);
    const [ch, pa] = d.lines;
    const otro = { key: ch.key, final: 2, counted: 2, identified_by: 'codigo' as const };
    expect(await mensaje(svc.finish(pedido, { lines: [otro, { key: pa.key, final: 0, returned: 3, counted: 3, identified_by: 'codigo', remove: true }] })))
      .toMatch(/^400 /);
    expect(await mensaje(svc.finish(pedido, { lines: [otro, { key: pa.key, final: 0, returned: 0, counted: 0, identified_by: 'no_vino', remove: true, reason: 'lo_pidio_quitar' }] })))
      .toMatch(/^400 .*primero cuéntalo/);
    expect(await mensaje(svc.finish(pedido, { lines: [otro, { key: pa.key, final: 3, returned: 0, counted: 3, identified_by: 'codigo', remove: true, reason: 'lo_pidio_quitar' }] })))
      .toMatch(/^400 .*no se cobra nada/);
    expect(await mensaje(svc.finish(pedido, { lines: [{ ...otro, final: 0, returned: 2, remove: true, reason: 'lo_pidio_quitar' }, { key: pa.key, final: 0, returned: 3, counted: 3, identified_by: 'codigo', remove: true, reason: 'lo_pidio_quitar' }] })))
      .toMatch(/^400 .*quedaría vacío/);
    expect(ajustes).toHaveLength(0);
    const pick = await trx('commercial.presale_picks').where({ order_id: pedido }).first('reviewed_at');
    expect(pick.reviewed_at).toBeNull();
  });

  it('2 · [cajera] con su motivo: no se cobra, lo contado se devuelve, el pedido pide quitar el renglón y queda el porqué', async () => {
    const svc = revision(cajera);
    const d = await svc.detail(pedido);
    const [ch, pa] = d.lines;
    const r = await svc.finish(pedido, { lines: [
      { key: ch.key, final: 2, counted: 2, identified_by: 'codigo' },
      { key: pa.key, final: 0, returned: 3, counted: 3, identified_by: 'codigo', remove: true, reason: 'lo_pidio_quitar' },
    ] });
    const quitado = r.review.lines.find((l) => l.key === pa.key)!;
    expect(quitado).toMatchObject({ final: 0, returned: 3, counted: 3, removed: true, reason: 'lo_pidio_quitar', resolution: 'no_hubo' });
    const renglon = await trx('commercial.order_lines').where({ order_id: pedido, line_number: 2 }).first('id');
    expect(ajustes).toEqual([{ orderId: pedido, quitar: [renglon.id] }]);
    const pick = await trx('commercial.presale_picks').where({ order_id: pedido }).first('reviewed_at', 'review');
    expect(pick.reviewed_at).toBeTruthy();
    const guardado = (typeof pick.review === 'string' ? JSON.parse(pick.review) : pick.review) as { lines: Array<{ key: string; removed?: boolean; reason?: string }> };
    expect(guardado.lines.find((l) => l.key === pa.key)).toMatchObject({ removed: true, reason: 'lo_pidio_quitar' });
  });
});
