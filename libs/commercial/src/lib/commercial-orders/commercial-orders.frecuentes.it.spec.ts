/**
 * `[MCP.75.3]` Integración, contra Postgres REAL local (transacción que se revierte): los frecuentes del cliente ofrecen el
 * producto que HOY se vende. El legado sin sku (el «fantasma») sale como su gemelo de Kepler y lo desactivado no sale
 * (PD-2026-04801, 23-dic: la app volvió a ofrecer el MACHINE BALL dado de baja y el pedido se tomó con él).
 *
 * Sólo con `TP_IT_DB` LOCAL que no sea prod (`system_identifier`). Sin base, se salta y lo dice (NO MEDIDO), nunca pasa en verde.
 */
import knexFactory, { type Knex } from 'knex';

import { CommercialOrdersService } from './commercial-orders.service';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const suite = baseRealDisponible('la prueba de integración de los frecuentes no corre', '[MCP.75.3]').medir ? describe : describe.skip;

suite('[MCP.75.3] los frecuentes ofrecen el gemelo y no lo desactivado (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let svc: CommercialOrdersService;
  let cliente = '';
  const ids: Record<'gemelo' | 'fantasma' | 'deBaja' | 'vigente', string> = { gemelo: '', fantasma: '', deBaja: '', vigente: '' };

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    const usuario = (await trx.raw('SELECT id FROM identity.users LIMIT 1')).rows[0]?.id;
    if (!usuario) throw new Error('NO MEDIDO: la base local no tiene usuarios.');
    const marca = (await trx.raw('SELECT id FROM catalog.brands LIMIT 1')).rows[0]?.id;
    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: 'MCP753IT', name: 'MCP753IT Sucursal', kepler_code: '06' }).returning('id');
    const [cli] = await trx('commercial.customers').insert({
      tenant_id: M, code: 'K06-MCP753IT', name: 'MCP753IT Abarrotes', erp_customer_code: '10476', erp_source_branch: '06',
    }).returning('id');
    cliente = cli.id as string;

    const alta = async (nombre: string, sku: string | null, articulo: string | null, activo: boolean): Promise<string> =>
      (await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre, sku, articulo, activo }).returning('id'))[0].id as string;
    ids.gemelo = await alta('MCP753IT MACHINE BALL /16', 'MCP753IT1', null, true);
    ids.fantasma = await alta('MCP753IT MACHINE BALL', null, 'MCP753IT1', false);
    ids.deBaja = await alta('MCP753IT DE BAJA', 'MCP753IT2', null, false);
    ids.vigente = await alta('MCP753IT VIGENTE', 'MCP753IT3', null, true);

    // Un pedido confirmado con los cuatro: el fantasma, lo de baja y lo vigente (el gemelo no se pidió nunca).
    const [o] = await trx('commercial.orders').insert({
      tenant_id: M, code: 'PD-2026-94753', customer_id: cliente, user_id: usuario, warehouse_id: w.id, status: 'confirmed',
      delivery_type: 'route', total: 30, requested_delivery_date: trx.raw('current_date'),
    }).returning('id');
    const renglon = (n: number, productId: string) => ({
      tenant_id: M, order_id: o.id, product_id: productId, line_number: n, quantity: 1, unit_price: 10, line_subtotal: 10,
      line_tax: 0, line_total: 10, qty_unit: 'PZA', qty_factor: 1,
    });
    await trx('commercial.order_lines').insert([renglon(1, ids.fantasma), renglon(2, ids.deBaja), renglon(3, ids.vigente)]);

    svc = Object.create(CommercialOrdersService.prototype) as CommercialOrdersService;
    Object.assign(svc, {
      tk: { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) },
      tenantCtx: { requireTenantId: () => M, get: () => ({ tenantId: M, userId: usuario }) },
    });
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('NEGATIVO: ni el fantasma ni lo desactivado salen en los frecuentes', async () => {
    const f = await svc.frequentProducts(cliente);
    const salen = f.map((r) => r.product_id);
    expect(salen).not.toContain(ids.fantasma);
    expect(salen).not.toContain(ids.deBaja);
  });

  it('⭐ el fantasma sale como su gemelo con clave, y lo vigente sigue saliendo', async () => {
    const f = await svc.frequentProducts(cliente);
    expect(f.map((r) => [r.product_id, r.sku]).sort()).toEqual([[ids.gemelo, 'MCP753IT1'], [ids.vigente, 'MCP753IT3']].sort());
  });
});
