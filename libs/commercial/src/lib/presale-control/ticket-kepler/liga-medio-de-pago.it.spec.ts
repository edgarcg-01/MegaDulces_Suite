/**
 * `[MCP.77]` D3: la liga del ticket que escribió la Suite guarda con qué medio se cobró — contra Postgres real.
 *
 * Corre el método REAL que liga (`PresaleControlService.ligarDesdeSuite`) como `app_runtime` (RLS), con la migración
 * `20261221003100_mcp77_medio_de_pago_en_la_liga_del_ticket` aplicada. Se lee la fila escrita, no la respuesta.
 * Todo va en UNA transacción que se revierte: no queda nada.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a localhost y NO a prod (se compara el `system_identifier`).
 */
import knexFactory, { type Knex } from 'knex';

import { PresaleControlService } from '../presale-control.service';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';

const suite = baseRealDisponible('El medio de pago de la liga no corre contra base real', '[MCP.77]').medir ? describe : describe.skip;

suite('[MCP.77] la liga del ticket guarda el medio de pago (base real)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let usuario = '';
  const pedidos: Array<{ id: string; code: string }> = [];

  const tk = { run: <T>(a: unknown, b?: unknown) => trx.transaction((sp) => (typeof a === 'function' ? (a as (t: Knex.Transaction) => Promise<T>) : (b as (t: Knex.Transaction) => Promise<T>))(sp)) };
  const scope = { readParam: async () => null, warehouseIds: async () => null, current: async () => ({}), assertCanWrite: async () => undefined };
  const mesa = () => new PresaleControlService(tk as never, { requireTenantId: () => M, get: () => ({ tenantId: M, userId: usuario }) } as never, scope as never);

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    usuario = (await trx.raw(`SELECT id FROM identity.users WHERE tenant_id = ? AND deleted_at IS NULL ORDER BY created_at LIMIT 1`, [M])).rows[0]?.id;
    if (!usuario) throw new Error('NO MEDIDO: la base necesita un usuario del tenant.');
    const w = (await trx('commercial.warehouses').where({ tenant_id: M, kepler_code: '01' }).first('id'))
      ?? (await trx('commercial.warehouses').insert({ tenant_id: M, code: 'SIM01', name: 'SIM 01', kepler_code: '01' }).returning('id'))[0];
    const [c] = await trx('commercial.customers').insert({ tenant_id: M, code: 'K01-97702', name: 'SIM 97702', erp_customer_code: '97702', erp_source_branch: '01' }).returning('id');
    for (const n of [1, 2, 3]) {
      const code = `PD-2026-9770${n}`;
      const [o] = await trx('commercial.orders').insert({
        tenant_id: M, code, customer_id: c.id, user_id: usuario, warehouse_id: w.id, status: 'confirmed', delivery_type: 'route', total: 10, requested_delivery_date: '2026-12-21',
      }).returning('id');
      pedidos.push({ id: o.id as string, code });
    }
    await trx.raw('SET LOCAL ROLE app_runtime');
  }, 120_000);

  afterAll(async () => {
    await trx?.rollback().catch(() => undefined);
    await knex?.destroy();
  });

  const fila = (n: number) => ({ id: pedidos[n].id, code: pedidos[n].code });

  it('1 · cobrado por la Suite con tarjeta de débito: la fila dice debit_card', async () => {
    await tk.run((t: Knex.Transaction) => mesa().ligarDesdeSuite(t, fila(0), '01UD1003-0977001', usuario, 'debit_card'));
    const r = await trx('commercial.order_kepler_documents').where({ order_id: pedidos[0].id }).first('payment_method', 'link_source');
    expect(r).toMatchObject({ payment_method: 'debit_card', link_source: 'suite' });
  });

  it('2 · ligado sin saber el medio (el ticket ya estaba en Kepler): queda NULL, no «efectivo»', async () => {
    await tk.run((t: Knex.Transaction) => mesa().ligarDesdeSuite(t, fila(1), '01UD1003-0977002', usuario));
    const r = await trx('commercial.order_kepler_documents').where({ order_id: pedidos[1].id }).first('payment_method');
    expect(r.payment_method).toBeNull();
  });

  it('3 · un medio que no es de los cuatro lo rechaza la base (prueba negativa del CHECK)', async () => {
    await expect(tk.run((t: Knex.Transaction) => mesa().ligarDesdeSuite(t, fila(2), '01UD1003-0977003', usuario, 'bitcoin')))
      .rejects.toThrow(/order_kepler_documents_payment_ck/);
  });
});
