/**
 * `[MCP.92]` «Mi venta» contra Postgres REAL como `app_runtime` (RLS), en una transacción que se revierte: las consultas, la
 * liga pedido–ticket y que nadie vea lo de otro. Los tickets de Kepler se siembran en el ODS de la base local.
 *
 * ⛔ Sólo con `TP_IT_DB` local que no sea prod (`system_identifier`). Sin la variable se salta y lo dice.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { SellerSalesService } from './seller-sales.service';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const MIG = (f: string) => resolvePath(__dirname, `../../../../../database/migrations-newdb/${f}`);
const suite = baseRealDisponible('las consultas de «Mi venta»', '[MCP.92]').medir ? describe : describe.skip;

const D1 = '2026-01-12';
const D2 = '2026-01-13';

suite('[MCP.92] «Mi venta» (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let yo = '';
  let otro = '';
  const tk = { run: <T>(f: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => f(sp)) };
  const mi = (userId: string) => new SellerSalesService(tk as never, { get: () => ({ tenantId: M, userId }) } as never);

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    if (!(await trx.raw(`SELECT 1 FROM pg_roles WHERE rolname = 'dev_ro'`)).rows.length) await trx.raw('CREATE ROLE dev_ro');
    const up = (f: string) => (createRequire(__filename)(MIG(f)) as { up: (k: Knex) => Promise<void> }).up(trx);
    if (!(await trx.raw(`SELECT to_regclass('analytics.v_kepler_vecinal_sales_lines') AS r`)).rows[0].r) await up('20261006230000_vecinal_truth_ods_views.js');
    if (!(await trx.raw(`SELECT to_regclass('analytics.v_kepler_vecinal_sales_docs') AS r`)).rows[0].r) await up('20261015083043_vecinal_docs_ieps_y_neto.js');

    const us = (await trx.raw(`SELECT id FROM identity.users WHERE tenant_id = ? AND deleted_at IS NULL AND activo ORDER BY created_at LIMIT 2`, [M])).rows as { id: string }[];
    if (us.length < 2) throw new Error('NO MEDIDO: la base necesita al menos dos usuarios activos del tenant.');
    [yo, otro] = us.map((u) => u.id);
    await trx('public.daily_assignments').whereIn('user_id', [yo, otro]).del();
    await trx('commercial.vendor_route_day_picks').whereIn('user_id', [yo, otro]).del();
    const [ruta] = await trx('trade.catalogs').insert({ tenant_id: M, catalog_id: 'rutas', value: '9V992 MCP92', erp_vendor_code: '9V992', erp_source_branch: '01', route_kind: 'vecinal' }).returning('id');
    // Yo tuve la ruta el 12; el 13 la tuvo otra persona: esa venta no es mía.
    await trx('commercial.vendor_route_day_picks').insert([
      { tenant_id: M, user_id: yo, route_id: ruta.id, work_date: D1 }, { tenant_id: M, user_id: otro, route_id: ruta.id, work_date: D2 },
    ]);
    const ticket = async (folio: string, dia: string, cliente: string, total: number, lineas: [string, number, number][], estado = 'N') => {
      const llave = { sucursal: '01', c1: '01', c2: 'U', c3: 'D', c4: 10, c5: 4, c6: folio };
      await trx('kepler_ods.kdm1').insert({ ...llave, c9: dia, c10: cliente, c12: '9V992', c16: total, c43: estado });
      for (const [i, [sku, qty, importe]] of lineas.entries()) {
        await trx('kepler_ods.kdm2').insert({ ...llave, c7: i + 1, c8: sku, c9: qty, c10: `MCP92 ${sku}`, c11: 'PZA', c12: importe / qty, c13: importe });
      }
    };
    await ticket('9920001', D1, 'MCP92A', 100, [['P1', 2, 60], ['P2', 1, 40]]);
    await ticket('9920002', D1, '0001', 25.5, [['P1', 1, 25]]);
    await ticket('9920003', D2, 'MCP92A', 999, [['P1', 9, 999]]);
    await ticket('9920004', D1, 'MCP92A', 777, [['P1', 7, 777]], 'C');

    const [c] = await trx('commercial.customers').insert({ tenant_id: M, code: 'K01-MCP92A', name: 'MCP92 TIENDA', erp_customer_code: 'MCP92A', erp_source_branch: '01' }).returning('id');
    const w = (await trx('commercial.warehouses').where({ tenant_id: M }).first('id')) as { id: string };
    const pedido = async (code: string, user: string, total: number, status: string, creado: string) => {
      const [o] = await trx('commercial.orders').insert({
        tenant_id: M, code, customer_id: c.id, user_id: user, warehouse_id: w.id, status, delivery_type: 'route', total, requested_delivery_date: D2, created_at: creado,
      }).returning('id');
      return o.id as string;
    };
    const a = await pedido('MCP92-A', yo, 100, 'confirmed', `${D1}T12:00:00-06:00`);
    // 23:30 en México ya es el día siguiente en UTC: sigue siendo del 12.
    await pedido('MCP92-B', yo, 70, 'confirmed', `${D1}T23:30:00-06:00`);
    await pedido('MCP92-C', yo, 500, 'cancelled', `${D1}T13:00:00-06:00`);
    await pedido('MCP92-D', otro, 900, 'confirmed', `${D1}T13:00:00-06:00`);
    await trx('commercial.order_kepler_documents').insert({ tenant_id: M, order_id: a, sucursal: '01', folio_digital: '01UD1004-9920001', link_source: 'mesa', linked_by: yo });
    await trx('commercial.presale_picks').insert({
      tenant_id: M, order_id: a, warehouse_id: w.id, started_by: otro, started_by_name: 'x', started_at: trx.fn.now(), finished_at: trx.fn.now(),
      finished_by: otro, finished_by_name: 'x', outcome: 'con_faltantes', report: JSON.stringify({ total_before: 120, total_after: 100, removed: [], adjusted: [] }),
    });
    await trx.raw('SET LOCAL ROLE app_runtime');
  }, 60_000);

  afterAll(async () => {
    await trx?.rollback();
    await knex?.destroy();
  });

  it('⭐ cobra sólo mi ruta en mis días, sin cancelados, y el puente suma', async () => {
    const r = await mi(yo).sales('custom', D1, D2);
    expect(r.collected).toEqual({ amount: 125.5, tickets: 2, customers: 1, unmeasured_reason: null });
    expect(r.bridge).toEqual({
      raised: { orders: 2, amount: 190 }, short: { orders: 1, amount: 20 }, uncharged: { orders: 1, amount: 70 }, elsewhere: { orders: 0, amount: 0 },
      adjusted: 0, earlier: { tickets: 0, amount: 0 }, others: { tickets: 1, amount: 25.5 },
    });
    expect(r.customers).toEqual([{ key: '01|MCP92A', name: 'MCP92 TIENDA', tickets: 1, amount: 100 }, { key: 'sin-cliente', name: null, tickets: 1, amount: 25.5 }]);
    expect(r.days).toHaveLength(1);
    expect(r.days[0].tickets.map((x) => x.folio).sort()).toEqual(['01UD1004-9920002', 'MCP92-A']);
    expect(r.days[0].pending.map((x) => x.folio)).toEqual(['MCP92-B']);
    expect(r.target).toBeNull();
  });
  it('productos: suman lo cobrado, y lo que los renglones no explican se dice', async () => {
    const r = await mi(yo).products('custom', D1, D2);
    expect(r.products.map((x) => [x.sku, x.unit, x.qty, x.amount])).toEqual([['P1', 'PZA', 3, 85], ['P2', 'PZA', 1, 40]]);
    expect([r.unexplained, r.total]).toEqual([0.5, 125.5]);
  });
  it('la otra persona ve lo suyo, no lo mío', async () => {
    const r = await mi(otro).sales('custom', D1, D2);
    expect(r.collected.amount).toBe(999);
    expect(r.raised).toEqual({ orders: 1, amount: 900 });
  });
  it('sin ruta en esas fechas: sin cifra y con motivo, nunca $0', async () => {
    const r = await mi(yo).sales('custom', '2026-01-05', '2026-01-06');
    expect(r.collected.amount).toBeNull();
    expect(r.collected.unmeasured_reason).toMatch(/No tuviste ruta/);
    expect(r.bridge).toBeNull();
  });
  it('la meta se lee de la catorcena, y sólo ahí', async () => {
    const r = await mi(yo).sales('fortnight');
    expect(r.fortnight?.start).toBe(r.from);
    await trx('commercial.vendor_targets').where({ user_id: yo, period_start: r.from }).del();
    await trx('commercial.vendor_targets').insert({ tenant_id: M, user_id: yo, period_start: r.from, amount: 1500 });
    expect((await mi(yo).sales('fortnight')).target).toBe(1500);
    expect((await mi(yo).sales('month')).target).toBeNull();
  });
});
