/**
 * `[MCP.72.1]` El candado contra Postgres REAL, como `app_runtime` (RLS y permisos de la app) y con el servicio de pedidos real.
 * Los tickets salen de la vista verdadera, sembrando `kepler_ods.kdm1/kdm2`. Todo en una transacción que se revierte.
 */
import knexFactory, { type Knex } from 'knex';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { CommercialOrdersService } from './commercial-orders.service';
import { SQL_TICKETS_POSIBLES } from './pedido-cobrado';

const { medir, URL } = baseRealDisponible('el candado de lo ya cobrado no se ejerce contra base real', '[MCP.72.1]');
const suite = medir ? describe : describe.skip;
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';

suite('[MCP.72.1] un pedido cobrado no se cancela (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  const id: Record<string, string> = {};
  let sesion = '';
  const ctx = { get: () => ({ userId: sesion, roleName: 'comercial', tenantId: M, username: 'it_mcp72' }), requireTenantId: () => M };
  const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
  const noop = new Proxy({}, { get: () => async () => undefined }) as never;
  const pedidos = new CommercialOrdersService(tk as never, ctx as never, noop, noop, noop, noop, noop, noop);
  const COMERCIAL = { motivoObligatorio: true };

  const falla = async (p: Promise<unknown>): Promise<{ status?: number; message: string; code?: string; tickets?: unknown[] }> => {
    try {
      await p;
      return { message: 'OK' };
    } catch (e) {
      const x = e as { status?: number; message: string; getResponse?: () => unknown };
      const r = x.getResponse?.();
      return { status: x.status, message: x.message, ...(typeof r === 'object' ? (r as object) : {}) };
    }
  };
  const estado = async (o: string) => (await trx('commercial.orders').where({ id: o }).first('status')).status as string;

  const pedido = async (code: string, mas: Record<string, unknown> = {}): Promise<string> => {
    const [o] = await trx('commercial.orders').insert({
      tenant_id: M, code, customer_id: id['cliente'], user_id: id['vende'], warehouse_id: id['alm'], status: 'confirmed', total: 20,
      requested_delivery_date: '2031-01-12', delivery_type: 'route', created_at: '2031-01-10T18:00:00Z', ...mas,
    }).returning('id');
    await trx('commercial.order_lines').insert({
      tenant_id: M, order_id: o.id, product_id: id['prod'], line_number: 1, quantity: 2, unit_price: 10,
      line_subtotal: 20, line_tax: 0, line_total: 20, qty_unit: 'PZA', qty_factor: 1,
    });
    return o.id as string;
  };
  const ligar = (order_id: string, folio: string) => trx('commercial.order_kepler_documents').insert({
    tenant_id: M, order_id, sucursal: '01', folio_digital: folio, link_source: 'mesa', linked_by: id['vende'],
  });
  const ticket = async (folio: string, cliente: string, sku: string, fecha = '2031-01-11') => {
    const b = { sucursal: '01', c1: '01', c2: 'U', c3: 'D', c4: 10, c5: 4, c6: folio };
    await trx('kepler_ods.kdm1').insert({ ...b, c9: fecha, c10: cliente, c16: 20 });
    await trx('kepler_ods.kdm2').insert({ ...b, c7: 1, c8: sku, c9: 2, c12: 10, c13: 20 });
  };
  /** Cada caso siembra como dueño y prueba como la app. */
  const comoApp = async <T>(fn: () => Promise<T>): Promise<T> => {
    await trx.raw('SET LOCAL ROLE app_runtime');
    try { return await fn(); } finally { await trx.raw('RESET ROLE'); }
  };

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    if ((await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()')).rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    const { role_name } = await trx('identity.users').where({ tenant_id: M }).whereNotNull('role_name').first('role_name');
    const usuario = async (u: string) => (await trx('identity.users').insert({ tenant_id: M, username: u, nombre: u, role_name, status: 'invited' }).returning('id'))[0].id;
    id['vende'] = await usuario('it_mcp72_vende');
    id['comercial'] = await usuario('it_mcp72_comercial');
    id['alm'] = ((await trx('commercial.warehouses').where({ tenant_id: M, kepler_code: '01' }).first('id'))
      ?? (await trx('commercial.warehouses').insert({ tenant_id: M, code: 'IT72', name: 'IT 72', kepler_code: '01' }).returning('id'))[0]).id;
    id['cliente'] = (await trx('commercial.customers').insert({ tenant_id: M, code: 'IT72CLI', name: 'IT 72', erp_customer_code: '09972', erp_source_branch: '01' }).returning('id'))[0].id;
    const marca = (await trx.raw('SELECT id FROM catalog.brands LIMIT 1')).rows[0]?.id;
    for (const [k, sku] of [['prod', '972001'], ['ajeno', '972002']]) {
      id[k] = (await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: `IT ${sku}`, sku, ...(await trx.schema.withSchema('catalog').hasColumn('products', 'articulo') ? { articulo: sku } : {}) }).returning('id'))[0].id;
    }
    sesion = id['comercial'];
  }, 120_000);
  afterAll(async () => {
    await trx?.rollback().catch(() => undefined);
    await knex?.destroy();
  });

  it('con su ticket ligado: no se cancela, dice el folio y el pedido sigue igual', async () => {
    const o = await pedido('IT72-LIGADO');
    await ligar(o, '01UD1004-9720001');
    const r = await comoApp(() => falla(pedidos.cancel(o, 'x', COMERCIAL)));
    expect(r.status).toBe(409);
    expect(r.message).toMatch(/01UD1004-9720001.*no se cancela.*devolución/);
    expect(await estado(o)).toBe('confirmed');
  });

  it('decir «ya revisé el ticket» no abre el candado de la liga, ni el cancelar interno del reparto', async () => {
    const o = await pedido('IT72-LIGADO2');
    await ligar(o, '01UD1004-9720002');
    expect((await comoApp(() => falla(pedidos.cancel(o, 'x', { ...COMERCIAL, ticketRevisado: true })))).status).toBe(409);
    expect((await comoApp(() => falla(pedidos.cancel(o, 'Rechazo en entrega')))).status).toBe(409);
  });

  it('tampoco se reabre, y un borrador que ya traía ticket tampoco se cancela', async () => {
    const o = await pedido('IT72-REABRE');
    await ligar(o, '01UD1004-9720003');
    sesion = id['vende'];
    const r = await comoApp(() => falla(pedidos.reopen(o, 'x')));
    sesion = id['comercial'];
    expect(r.status).toBe(409);
    expect(r.message).toMatch(/no se corrige/);
    const b = await pedido('IT72-BORRADOR', { status: 'draft' });
    await ligar(b, '01UD1004-9720004');
    expect((await comoApp(() => falla(pedidos.cancel(b, 'x', COMERCIAL)))).status).toBe(409);
  });

  it('tampoco cambia de día, ni por «Modificar» ni por la ruta de la fecha; y si una parte del grupo está cobrada, no se mueve ninguna', async () => {
    const dia = async (o: string) => (await trx.raw("SELECT to_char(requested_delivery_date, 'YYYY-MM-DD') AS d FROM commercial.orders WHERE id = ?", [o])).rows[0].d as string;
    const o = await pedido('IT72-MUEVE');
    await ligar(o, '01UD1004-9720006');
    sesion = id['vende'];
    try {
      const r = await comoApp(() => falla(pedidos.modificarAgendado(o, 'x', [], false, '2031-01-14')));
      expect(r.status).toBe(409);
      expect(r.message).toMatch(/01UD1004-9720006.*no se cambia de día/);
      expect(r.message).not.toMatch(/devolución/);
      expect(await dia(o)).toBe('2031-01-12');

      // El grupo: la principal sin liga, la otra parte cobrada. Mover la principal movería las dos.
      const g = await pedido('IT72-GRUPO');
      const parte = await pedido('IT72-GRUPO-B', { group_id: g });
      await trx('commercial.orders').where({ id: g }).update({ group_id: g });
      await ligar(parte, '01UD1004-9720007');
      expect((await comoApp(() => falla(pedidos.modificarAgendado(g, 'x', [], false, '2031-01-14')))).status).toBe(409);
      expect([await dia(g), await dia(parte)]).toEqual(['2031-01-12', '2031-01-12']);

      // El control: sin liga, el día se mueve como siempre.
      const libre = await pedido('IT72-MUEVE-LIBRE');
      expect((await comoApp(() => falla(pedidos.modificarAgendado(libre, 'x', [], false, '2031-01-14')))).message).toBe('OK');
      expect(await dia(libre)).toBe('2031-01-14');
    } finally {
      sesion = id['comercial'];
    }
  });

  it('con la liga ya cerrada (era una equivocación) se cancela', async () => {
    const o = await pedido('IT72-DESLIGADO');
    await ligar(o, '01UD1004-9720005');
    await trx('commercial.order_kepler_documents').where({ order_id: o }).update({ unlinked_at: trx.fn.now(), unlinked_by: id['vende'], unlink_reason: 'equivocada' });
    expect((await comoApp(() => falla(pedidos.cancel(o, 'x', COMERCIAL)))).message).toBe('OK');
    expect(await estado(o)).toBe('cancelled');
  });

  it('sin liga pero con un ticket del cliente y un producto en común: avisa con su folio; confirmándolo, cancela', async () => {
    const o = await pedido('IT72-POSIBLE');
    await ticket('9720010', '09972', '972001');
    const r = await comoApp(() => falla(pedidos.cancel(o, 'x', COMERCIAL)));
    // El control: si la vista no ligara el producto, el aviso nunca saldría y esta prueba no mediría nada.
    expect((await trx.raw(SQL_TICKETS_POSIBLES, [o])).rows).toHaveLength(1);
    expect(r).toMatchObject({ status: 409, code: 'ticket_posible', tickets: [{ folio_digital: '01UD1004-9720010', fecha: '2031-01-11', total: 20 }] });
    expect(await estado(o)).toBe('confirmed');
    expect((await comoApp(() => falla(pedidos.cancel(o, 'x', { ...COMERCIAL, ticketRevisado: true })))).message).toBe('OK');
    expect(await estado(o)).toBe('cancelled');
  });

  it('no avisa por un ticket anterior al pedido, de otro cliente, de otro producto o ya ligado a otro pedido', async () => {
    await trx('kepler_ods.kdm1').where({ sucursal: '01', c6: '9720010' }).del();
    await ticket('9720011', '09972', '972001', '2031-01-09');
    await ticket('9720012', '08888', '972001');
    await ticket('9720013', '09972', '972002');
    await ticket('9720014', '09972', '972001');
    await ligar(await pedido('IT72-DUENO'), '01UD1004-9720014');
    const o = await pedido('IT72-LIMPIO');
    expect((await trx.raw(SQL_TICKETS_POSIBLES, [o])).rows).toEqual([]);
    expect((await comoApp(() => falla(pedidos.cancel(o, 'x', COMERCIAL)))).message).toBe('OK');
  });

  it('si los tickets no se pueden leer, no frena y la transacción sigue sana', async () => {
    const o = await pedido('IT72-SINKEPLER');
    await trx.raw('REVOKE SELECT ON analytics.erp_sale_tickets FROM app_runtime');
    expect((await comoApp(() => falla(pedidos.cancel(o, 'x', COMERCIAL)))).message).toBe('OK');
    await trx.raw('GRANT SELECT ON analytics.erp_sale_tickets TO app_runtime');
    expect(await estado(o)).toBe('cancelled');
  });
});
