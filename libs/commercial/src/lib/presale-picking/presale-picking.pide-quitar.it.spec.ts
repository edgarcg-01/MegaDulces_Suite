/**
 * `[MCP.56]` Lo que el vendedor pidió quitar LLEGA al surtidor mientras surte, contra Postgres real y el rol `app_runtime`.
 * Antes sólo lo leía la caja: el surtidor, que trae el carrito, nunca se enteraba.
 * Todo va en UNA transacción que se revierte. ⛔ Sólo con `TP_IT_DB` en localhost y que NO sea prod (`system_identifier`).
 */
import knexFactory, { type Knex } from 'knex';
import { PresalePickingService } from './presale-picking.service';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[MCP.56] NO MEDIDO: sin TP_IT_DB la petición de quitar no corre contra base real.');

suite('[MCP.56] el detalle del surtido trae lo que el vendedor pidió quitar (base real)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let orderId = '';
  let pedido = '';
  let sinPedir = '';

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    const u = (await trx.raw('SELECT id FROM identity.users WHERE tenant_id = ? AND deleted_at IS NULL LIMIT 1', [M])).rows[0];
    const prods = (await trx.raw('SELECT id FROM catalog.products WHERE tenant_id = ? AND sku IS NOT NULL LIMIT 2', [M])).rows as Array<{ id: string }>;
    if (!u || prods.length < 2) throw new Error('NO MEDIDO: la base necesita un usuario y dos productos del tenant.');
    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: 'SIMQ2', name: 'SIMQ2' }).returning('id');
    const [c] = await trx('commercial.customers').insert({ tenant_id: M, code: 'K01-95611', name: 'SIM 95611' }).returning('id');
    const [o] = await trx('commercial.orders').insert({
      tenant_id: M, code: 'PD-2026-95611', customer_id: c.id, user_id: u.id, warehouse_id: w.id, status: 'confirmed',
      delivery_type: 'route', total: 30, requested_delivery_date: '2026-11-03',
    }).returning('id');
    orderId = o.id;
    const linea = async (n: number, product_id: string, extra: Record<string, unknown>) => (await trx('commercial.order_lines').insert({
      tenant_id: M, order_id: o.id, product_id, line_number: n, quantity: n, unit_price: 10, line_subtotal: 10 * n, line_tax: 0, line_total: 10 * n,
      qty_unit: 'PZA', qty_factor: 1, ...extra,
    }).returning('id'))[0].id as string;
    sinPedir = await linea(1, prods[0].id, {});
    pedido = await linea(2, prods[1].id, { removal_requested_at: trx.fn.now(), removal_requested_by: u.id, removal_reason: 'quitar', removal_reason_note: 'ya tiene' });
    await trx('commercial.presale_picks').insert({
      tenant_id: M, order_id: o.id, warehouse_id: w.id, started_by: u.id, started_by_name: 'SIM', started_at: trx.fn.now(),
    });
    await trx.raw('SET LOCAL ROLE app_runtime');
  }, 120_000);
  afterAll(async () => { await trx?.rollback().catch(() => undefined); await knex?.destroy(); });

  const servicio = (): PresalePickingService => {
    const tk = { run: <T>(f: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => f(sp)) };
    const nada = {} as never;
    return new PresalePickingService(tk as never, nada, { warehouseIds: async () => null } as never, nada, nada, nada, nada);
  };

  it('⭐ surtiendo: el renglón pedido trae quién, motivo y nota; el que nadie pidió quitar, no', async () => {
    const { lines } = await servicio().detail(orderId);
    expect(lines).toHaveLength(2);
    expect(lines.find((l) => l.line_id === pedido)?.removal_request).toMatchObject({ reason: 'quitar', reason_note: 'ya tiene', by_name: expect.any(String) });
    expect(lines.find((l) => l.line_id === sinPedir)).not.toHaveProperty('removal_request');
  });

  it('NEGATIVO: ya terminado el surtido no se le pide nada al surtidor (lo quita la caja)', async () => {
    await trx('commercial.presale_picks').where({ order_id: orderId }).update({ finished_at: trx.fn.now(), finished_by_name: 'SIM', finished_by: trx.ref('started_by'), outcome: 'completo' });
    const { lines } = await servicio().detail(orderId);
    expect(lines.some((l) => 'removal_request' in l)).toBe(false);
  });
});
