/**
 * `[MCP.94]` Los tickets para reimprimir contra Postgres REAL como `app_runtime` (RLS), en una transacción que se revierte:
 * qué entra a la lista, de quién es y qué contesta el detalle. Los tickets de Kepler se siembran en el ODS de la base local.
 *
 * ⛔ Sólo con `TP_IT_DB` local que no sea prod (`system_identifier`). Sin la variable se salta y lo dice.
 */
import knexFactory, { type Knex } from 'knex';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { CommercialTicketsService } from '../commercial-tickets/commercial-tickets.service';
import { PresaleTicketsService } from './presale-tickets.service';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const suite = baseRealDisponible('los tickets para reimprimir', '[MCP.94]').medir ? describe : describe.skip;
const D1 = '2026-01-12';
const D2 = '2026-01-13';

suite('[MCP.94] tickets de preventa para reimprimir (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  const tk = { run: <T>(f: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => f(sp)) };
  const con = (sucursales: string[] | null) =>
    new PresaleTicketsService(tk as never, { readParam: async () => sucursales } as never, new CommercialTicketsService(tk as never, { requireTenantId: () => M } as never));
  const estado = async (p: Promise<unknown>): Promise<number> => { try { await p; return 200; } catch (e) { return (e as { getStatus?: () => number }).getStatus?.() ?? -1; } };

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    const u = (await trx.raw('SELECT id FROM identity.users WHERE tenant_id = ? AND deleted_at IS NULL LIMIT 1', [M])).rows[0];
    const w = await trx('commercial.warehouses').where({ tenant_id: M }).first('id');
    if (!u || !w) throw new Error('NO MEDIDO: la base necesita un usuario y un almacén del tenant.');
    const ticket = async (sucursal: string, folio: string, dia: string, lineas: [string, number, number][]) => {
      const llave = { sucursal, c1: sucursal, c2: 'U', c3: 'D', c4: 10, c5: 4, c6: folio };
      await trx('kepler_ods.kdm1').insert({ ...llave, c9: dia, c10: 'MCP94', c16: lineas.reduce((s, l) => s + l[2], 0), c43: 'N' });
      for (const [i, [sku, qty, importe]] of lineas.entries()) {
        await trx('kepler_ods.kdm2').insert({ ...llave, c7: i + 1, c8: sku, c9: qty, c10: `MCP94 ${sku}`, c11: 'PZA', c12: importe / qty, c13: importe });
      }
    };
    await ticket('01', '9940001', D1, [['P1', 2, 60], ['P2', 1, 40]]);
    await ticket('01', '9940002', D1, [['P1', 1, 30]]);
    await ticket('02', '9940003', D1, [['P1', 1, 77]]);
    await ticket('01', '9940004', D1, [['P1', 1, 55]]); // venta de mostrador: sin pedido
    await ticket('01', '9940005', D1, [['P1', 1, 88]]); // su liga se deshizo
    const [c] = await trx('commercial.customers').insert({ tenant_id: M, code: 'K01-MCP94', name: 'MCP94 TIENDA ÁGUILA' }).returning('id');
    const pedido = async (code: string, liga: Record<string, unknown>, entrega: string | null = D2) => {
      const [o] = await trx('commercial.orders').insert({
        tenant_id: M, code, customer_id: c.id, user_id: u.id, warehouse_id: w.id, status: 'fulfilled', delivery_type: entrega ? 'route' : 'pickup', total: 1, requested_delivery_date: entrega,
      }).returning('id');
      await trx('commercial.order_kepler_documents').insert({ tenant_id: M, order_id: o.id, linked_by: u.id, ...liga });
    };
    // Cobrado aquí a las 23:30 de México: en UTC ya es el 13, y sigue siendo del 12.
    await pedido('PD-2026-94001', { sucursal: '01', folio_digital: '01UD1004-9940001', link_source: 'suite', payment_method: 'cash', linked_at: `${D1}T23:30:00-06:00` });
    // Cobrado a mano el 12 y ligado el 13: es del 12.
    await pedido('PD-2026-94002', { sucursal: '01', folio_digital: '01UD1004-9940002', link_source: 'mesa', linked_at: `${D2}T10:00:00-06:00` });
    await pedido('PD-2026-94003', { sucursal: '02', folio_digital: '02UD1004-9940003', link_source: 'suite', payment_method: 'transfer', linked_at: `${D1}T12:00:00-06:00` });
    await pedido('PD-2026-94005', { sucursal: '01', folio_digital: '01UD1004-9940005', link_source: 'mesa', linked_at: `${D1}T12:00:00-06:00`, unlinked_at: `${D1}T13:00:00-06:00`, unlinked_by: u.id });
    // Recién cobrado: Kepler todavía no lo replica.
    await pedido('PD-2026-94006', { sucursal: '01', folio_digital: '01UD1004-9940006', link_source: 'suite', payment_method: 'cash', linked_at: `${D1}T09:00:00-06:00` });
    await trx.raw('SET LOCAL ROLE app_runtime');
  }, 60_000);
  afterAll(async () => { await trx?.rollback().catch(() => undefined); await knex?.destroy(); });

  it('⭐ los de MI sucursal ese día, el último cobrado arriba; sin mostrador, sin otra sucursal y sin ligas deshechas', async () => {
    const r = await con(['01']).list({ date: D1 });
    expect(r).toMatchObject({ date: D1, scope: 'propios', truncated: false, incomplete: false });
    expect(r.data.map((f) => [f.ticket, f.order_code, f.date, f.charged_at, f.total_with_taxes])).toEqual([
      ['01UD1004-9940001', 'PD-2026-94001', D1, '2026-01-13T05:30:00.000Z', 100],
      ['01UD1004-9940006', 'PD-2026-94006', D1, '2026-01-12T15:00:00.000Z', null],
      ['01UD1004-9940002', 'PD-2026-94002', D1, null, 30],
    ]);
  });
  it('el día siguiente no los repite, y un día sin tickets sale vacío', async () => {
    expect((await con(['01']).list({ date: D2 })).data).toEqual([]);
    expect((await con(['01']).list({ date: '2026-01-02' })).data).toEqual([]);
  });
  it('busca en cualquier día por pedido, folio completo o a medias y cliente sin acentos; nunca lo de otra sucursal', async () => {
    const q = async (t: string, s: string[] | null = ['01']) => (await con(s).list({ q: t })).data.map((f) => f.order_code);
    expect(await q('PD-2026-94001')).toEqual(['PD-2026-94001']);
    expect(await q('01UD10049940002')).toEqual(['PD-2026-94002']);
    expect(await q('9940002')).toEqual(['PD-2026-94002']);
    expect((await q('mcp94 aguila')).sort()).toEqual(['PD-2026-94001', 'PD-2026-94002', 'PD-2026-94006']);
    expect(await q('PD-2026-94003')).toEqual([]);
    expect(await q('9940004')).toEqual([]);
    expect(await q('PD-2026-94003', null)).toEqual(['PD-2026-94003']);
  });
  it('⭐ el ticket completo sale con los renglones y el total de Kepler', async () => {
    const r = await con(['01']).one('01UD1004-9940001');
    expect(r.document.lineas.map((l) => [l.sku, l.cantidad, l.importe])).toEqual([['P1', 2, 60], ['P2', 1, 40]]);
    expect([r.document.cascada.total, r.row.total_with_taxes, r.row.payment_method]).toEqual([100, 100, 'cash']);
  });
  it('⛔ de otra sucursal, de mostrador, con la liga deshecha o inexistente: 404; sin llegar de Kepler: 409', async () => {
    for (const t of ['02UD1004-9940003', '01UD1004-9940004', '01UD1004-9940005', '01UD1004-9999999']) expect(await estado(con(['01']).one(t)), t).toBe(404);
    expect(await estado(con(['01']).one('01UD1004-9940006'))).toBe(409);
  });
});
