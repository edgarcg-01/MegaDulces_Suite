/**
 * `[MCP.57]` El QR de un pedido → su ticket de Kepler, contra Postgres real con el SERVICIO REAL y el rol `app_runtime`.
 * Todo va en UNA transacción que se revierte. ⛔ Sólo con `TP_IT_DB` en localhost y que NO sea prod (`system_identifier`).
 */
import knexFactory, { type Knex } from 'knex';
import { PresaleReviewService } from './presale-review.service';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[MCP.57] NO MEDIDO: sin TP_IT_DB el ticket por QR no corre contra base real.');

suite('[MCP.57] el ticket de un pedido por su folio (base real)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let mio = '';
  let ajeno = '';
  const tk = { run: <T>(f: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => f(sp)) };
  const con = (almacenes: string[] | null) => new PresaleReviewService(tk as never, { warehouseIds: async () => almacenes } as never, {} as never, {} as never);
  const estado = async (p: Promise<unknown>): Promise<number> => { try { await p; return 200; } catch (e) { return (e as { getStatus?: () => number }).getStatus?.() ?? -1; } };

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    const u = (await trx.raw('SELECT id FROM identity.users WHERE tenant_id = ? AND deleted_at IS NULL LIMIT 1', [M])).rows[0];
    if (!u) throw new Error('NO MEDIDO: la base necesita un usuario del tenant.');
    const almacen = async (code: string) => (await trx('commercial.warehouses').insert({ tenant_id: M, code, name: code }).returning('id'))[0].id as string;
    [mio, ajeno] = [await almacen('SIMT1'), await almacen('SIMT2')];
    const [c] = await trx('commercial.customers').insert({ tenant_id: M, code: 'K01-95701', name: 'SIM 95701' }).returning('id');
    // Uno ya ENTREGADO con ticket (y una liga vieja deshecha) y otro sin ticket.
    const pedido = async (code: string, status: string) => (await trx('commercial.orders').insert({
      tenant_id: M, code, customer_id: c.id, user_id: u.id, warehouse_id: mio, status, delivery_type: 'route', total: 50, requested_delivery_date: '2026-11-03',
    }).returning('id'))[0].id as string;
    const a = await pedido('PD-2026-95701', 'fulfilled');
    await pedido('PD-2026-95702', 'confirmed');
    const liga = { tenant_id: M, order_id: a, sucursal: '01', link_source: 'mesa', linked_by: u.id };
    await trx('commercial.order_kepler_documents').insert({ ...liga, folio_digital: '01UD1004-9957000', unlinked_at: trx.fn.now(), unlinked_by: u.id });
    await trx('commercial.order_kepler_documents').insert({ ...liga, folio_digital: '01UD1004-9957001' });
    await trx.raw('SET LOCAL ROLE app_runtime');
  }, 120_000);
  afterAll(async () => { await trx?.rollback().catch(() => undefined); await knex?.destroy(); });

  it('da el ticket vigente aunque el pedido ya se entregó y es de otro día', async () => {
    expect(await con([mio]).ticketOf('PD-2026-95701')).toMatchObject({ code: 'PD-2026-95701', customer_name: 'SIM 95701', ticket: '01UD1004-9957001' });
  });
  it('sin ticket ligado lo dice', async () => {
    expect(await con(null).ticketOf('PD-2026-95702')).toMatchObject({ reviewed: false, ticket: null });
  });
  it('NEGATIVO: de otra sucursal, sin sucursal o un texto que no es folio, no contesta el ticket', async () => {
    expect(await estado(con([ajeno]).ticketOf('PD-2026-95701'))).toBe(404);
    expect(await estado(con([]).ticketOf('PD-2026-95701'))).toBe(403);
    expect(await estado(con(null).ticketOf('7501234'))).toBe(400);
  });
});
