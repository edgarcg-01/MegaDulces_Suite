/**
 * `[MCP.56]` Prueba de INTEGRACIÓN — el vendedor PIDE quitar un producto de un pedido que ya se está surtiendo, con
 * el código REAL del servicio contra Postgres real, como `app_runtime` (RLS, grants y el CHECK de la migración).
 *
 *   · antes del surtido no se pide: se quita con «Modificar» (409);
 *   · el pedido de otro vendedor no (403); un renglón de otro pedido no (404);
 *   · con el surtido empezado se guarda en el renglón (quién, cuándo, motivo, nota) y queda en la historia;
 *   · la Revisión de la caja lo lee en el renglón, con el nombre de quien lo pidió y el motivo en palabras;
 *   · retirarlo deja el renglón limpio, y retirarlo otra vez no escribe nada;
 *   · con la caja ya revisada, ya no (409).
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod (se compara el `system_identifier`). Sin la
 * variable se salta y lo DICE. Todo dentro de una transacción que se revierte.
 */
import knexFactory, { type Knex } from 'knex';
import { CommercialOrdersService } from './commercial-orders.service';
import { PresaleReviewService } from '../presale-picking/presale-review.service';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[MCP.56] NO MEDIDO: sin TP_IT_DB la prueba de integración de «Pedir quitar» no corre.');

suite('[MCP.56] el vendedor pide quitar un producto ya en surtido, contra Postgres real (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  const ids: Record<string, string> = {};
  let sesion = '';
  const ctx = {
    get: () => ({ userId: sesion, roleName: 'vendedor_ruta', tenantId: M, username: 'it_mcp56_vende' }),
    requireTenantId: () => M,
  };
  const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
  const noop = new Proxy({}, { get: () => async () => undefined }) as never;
  const pedidos = new CommercialOrdersService(tk as never, ctx as never, noop, noop, noop, noop, noop, noop);
  // `vivos` sólo usa la transacción: es lo que la Revisión lee de cada renglón.
  const vivos = (orderId: string) =>
    (PresaleReviewService.prototype as unknown as { vivos: (t: Knex.Transaction, id: string) => Promise<Array<Record<string, unknown>>> })
      .vivos.call({}, trx, orderId);

  const mensaje = async (p: Promise<unknown>): Promise<string> => {
    try {
      await p;
      return 'OK';
    } catch (e) {
      const err = e as { status?: number; message?: string };
      return `${err.status ?? '?'} ${err.message ?? ''}`;
    }
  };
  const quitar = { reason: 'quitar', reason_note: 'ya tiene de la semana pasada' };

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    // ── Siembra, como el dueño ──────────────────────────────────────────────────────────────────────
    const { role_name } = await trx('identity.users').where({ tenant_id: M }).whereNotNull('role_name').first('role_name');
    ids['yo'] = (await trx('identity.users').insert({ tenant_id: M, username: 'it_mcp56_vende', nombre: 'VENDEDORA IT 56', role_name, status: 'invited' }).returning('id'))[0].id;
    ids['otro'] = (await trx('identity.users').insert({ tenant_id: M, username: 'it_mcp56_otro', nombre: 'OTRO VENDEDOR IT 56', role_name, status: 'invited' }).returning('id'))[0].id;
    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: 'IT-56', name: 'IT MCP56 almacén' }).returning('id');
    ids['w'] = w.id;
    const [c] = await trx('commercial.customers').insert({ tenant_id: M, code: 'IT56CLI', name: 'Abarrotes IT 56' }).returning('id');
    const marca = (await trx.raw('SELECT id FROM catalog.brands LIMIT 1')).rows[0]?.id;
    const [p] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: 'SIM GOMITA 56', sku: 'SIMGO56' }).returning('id');
    const pedido = async (code: string, user: string) => {
      const [o] = await trx('commercial.orders').insert({
        tenant_id: M, code, customer_id: c.id, user_id: user, warehouse_id: w.id, status: 'confirmed', total: 20,
      }).returning('id');
      const [l] = await trx('commercial.order_lines').insert({
        tenant_id: M, order_id: o.id, product_id: p.id, line_number: 1, quantity: 2, unit_price: 10,
        line_subtotal: 20, line_tax: 0, line_total: 20, qty_unit: 'PAQ', qty_factor: 1,
      }).returning('id');
      return { o: o.id as string, l: l.id as string };
    };
    const a = await pedido('IT56-SINSURTIR', ids['yo']);
    const b = await pedido('IT56-SURTIENDO', ids['yo']);
    const d = await pedido('IT56-DEOTRO', ids['otro']);
    Object.assign(ids, { sinO: a.o, sinL: a.l, surO: b.o, surL: b.l, otroO: d.o, otroL: d.l });
    const surtir = (order_id: string) => trx('commercial.presale_picks').insert({
      tenant_id: M, order_id, warehouse_id: w.id, started_by: ids['otro'], started_by_name: 'SURTIDOR IT 56',
    });
    await surtir(b.o);
    await surtir(d.o);
    // ── De aquí en adelante, como la app ────────────────────────────────────────────────────────────
    await trx.raw('SET LOCAL ROLE app_runtime');
    sesion = ids['yo'];
  }, 120_000);

  afterAll(async () => {
    await trx?.rollback().catch(() => undefined);
    await knex?.destroy();
  });

  it('1 · sin surtir todavía: no se pide, se quita con «Modificar» (409) y no escribe', async () => {
    expect(await mensaje(pedidos.pedirQuitarRenglon(ids['sinO'], ids['sinL'], quitar))).toMatch(/^409 .*Modificar/);
    const l = await trx('commercial.order_lines').where({ id: ids['sinL'] }).first('removal_requested_at');
    expect(l.removal_requested_at).toBeNull();
  });

  it('2 · el pedido de otro vendedor (403) y un renglón que no es del pedido (404)', async () => {
    expect(await mensaje(pedidos.pedirQuitarRenglon(ids['otroO'], ids['otroL'], quitar))).toMatch(/^403 /);
    expect(await mensaje(pedidos.pedirQuitarRenglon(ids['surO'], ids['otroL'], quitar))).toMatch(/^404 /);
  });

  it('3 · surtiendo: se guarda en el renglón, queda en la historia y la Revisión lo lee', async () => {
    const r = await pedidos.pedirQuitarRenglon(ids['surO'], ids['surL'], quitar);
    expect(r.removal_request).toMatchObject({ reason: 'quitar', reason_label: 'El cliente quiere quitar productos', reason_note: quitar.reason_note });
    const l = await trx('commercial.order_lines').where({ id: ids['surL'] }).first();
    expect(l).toMatchObject({ removal_requested_by: ids['yo'], removal_reason: 'quitar', removal_reason_note: quitar.reason_note });
    expect(l.removal_requested_at).not.toBeNull();
    // La cantidad NO cambia: la aplica la cajera.
    expect(Number(l.quantity)).toBe(2);
    const h = await trx('commercial.order_status_history').where({ order_id: ids['surO'] }).orderBy('changed_at', 'desc').first('reason', 'from_status', 'to_status');
    expect(h).toMatchObject({ from_status: 'confirmed', to_status: 'confirmed' });
    expect(h.reason).toMatch(/^Pide quitar SIM GOMITA 56: El cliente quiere quitar productos: ya tiene/);
    const [v] = await vivos(ids['surO']);
    expect(v['removal_request']).toMatchObject({ by_name: 'VENDEDORA IT 56', reason: 'quitar', reason_label: 'El cliente quiere quitar productos' });
  });

  it('4 · retirarla deja el renglón limpio; retirarla otra vez no escribe', async () => {
    expect((await pedidos.pedirQuitarRenglon(ids['surO'], ids['surL'], null)).removal_request).toBeNull();
    const l = await trx('commercial.order_lines').where({ id: ids['surL'] }).first();
    expect([l.removal_requested_at, l.removal_requested_by, l.removal_reason, l.removal_reason_note]).toEqual([null, null, null, null]);
    const antes = await trx('commercial.order_status_history').where({ order_id: ids['surO'] }).count<{ count: string }[]>('* as count');
    expect((await pedidos.pedirQuitarRenglon(ids['surO'], ids['surL'], null)).removal_request).toBeNull();
    const despues = await trx('commercial.order_status_history').where({ order_id: ids['surO'] }).count<{ count: string }[]>('* as count');
    expect(despues[0].count).toBe(antes[0].count);
    const [v] = await vivos(ids['surO']);
    expect(v['removal_request']).toBeNull();
  });

  it('5 · con la caja ya revisada: ya no se pide (409)', async () => {
    await trx('commercial.presale_picks').where({ order_id: ids['surO'] }).update({
      finished_at: trx.fn.now(), finished_by: ids['otro'], finished_by_name: 'SURTIDOR IT 56', outcome: 'completo',
      reviewed_at: trx.fn.now(), reviewed_by: ids['otro'], reviewed_by_name: 'CAJERA IT 56', review: JSON.stringify({ it: true }),
    });
    expect(await mensaje(pedidos.pedirQuitarRenglon(ids['surO'], ids['surL'], quitar))).toMatch(/^409 Ya lo revisó la caja \(CAJERA IT 56/);
  });
});
