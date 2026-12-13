/**
 * `[MCP.40.4.4]` Prueba de INTEGRACIÓN — «Por entregar» de la app del vendedor (`list` con `pending_delivery`), con el
 * código REAL del servicio contra Postgres real, como `app_runtime` (RLS, grants, FKs y los CHECK de la guía).
 *
 * La entrega en una guía de carga no cambia el estado del pedido (`[MCP.6]`): sigue `confirmed`. Sin la marca, la
 * lista ofrecía «Marcar entregado» en lo ya entregado en su guía (19 en prod el 2026-12-12) y en lo que va cargado
 * (el canario del 2026-12-11 se atascó así). Con la marca:
 *   · lo ENTREGADO en una guía queda fuera, también del `total`;
 *   · lo CARGADO trae el folio y el estado de su guía (impresa o abierta), quién la reparte y si es quien pregunta;
 *   · lo de una guía cancelada, lo que regresó y lo que nunca fue a una guía sigue entregable, sin guía;
 *   · un pedido que regresó de una guía y se cargó en otra va en la nueva (el regreso no cuenta);
 *   · el freno de «Marcar entregado» (`frenoGuiaDeCarga`) dice lo mismo que la lista: niega lo cargado y lo entregado.
 * Sin la marca, la lista no cambia.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod (se compara el `system_identifier`). Sin la
 * variable se salta y lo DICE. Todo dentro de una transacción que se revierte.
 */
import knexFactory, { type Knex } from 'knex';
import { CommercialOrdersService } from './commercial-orders.service';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[MCP.40.4.4] NO MEDIDO: sin TP_IT_DB la prueba de integración de «Por entregar» no corre.');

suite('[MCP.40.4.4] «Por entregar» con las guías de carga, contra Postgres real (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  const ids: Record<string, string> = {};
  let sesion = '';
  const ctx = { get: () => ({ userId: sesion, roleName: 'vendedor_ruta', tenantId: M }), requireTenantId: () => M };
  const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
  const noop = new Proxy({}, { get: () => async () => undefined }) as never;
  const pedidos = new CommercialOrdersService(tk as never, ctx as never, noop, noop, noop, noop, noop, noop);

  type Fila = {
    code: string; load_guide_folio?: string | null; load_guide_status?: string | null;
    load_guide_rider_name?: string | null; load_guide_is_mine?: boolean | null;
  };
  const listar = async (pending_delivery?: boolean) => {
    const r = (await pedidos.list({ statuses: 'confirmed', customer_id: ids['cliente'], pageSize: 200, pending_delivery })) as {
      data: Fila[]; total: number;
    };
    const porCodigo = new Map(r.data.map((f) => [f.code, f]));
    return { r, porCodigo, codigos: r.data.map((f) => f.code).sort() };
  };

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    // ── Siembra, como el dueño ──────────────────────────────────────────────────────────────────────
    const { role_name } = await trx('identity.users').where({ tenant_id: M }).whereNotNull('role_name').first('role_name');
    ids['yo'] = (await trx('identity.users').insert({ tenant_id: M, username: 'it_mcp4044_yo', nombre: 'REPARTIDORA IT 4044', role_name, status: 'invited' }).returning('id'))[0].id;
    ids['otro'] = (await trx('identity.users').insert({ tenant_id: M, username: 'it_mcp4044_otro', nombre: 'OTRO REPARTIDOR IT 4044', role_name, status: 'invited' }).returning('id'))[0].id;
    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: 'IT-4044', name: 'IT MCP40.4.4 almacén' }).returning('id');
    ids['cliente'] = (await trx('commercial.customers').insert({ tenant_id: M, code: 'IT4044CLI', name: 'Abarrotes IT 4044' }).returning('id'))[0].id;
    const pedido = async (code: string) =>
      (await trx('commercial.orders').insert({ tenant_id: M, code, customer_id: ids['cliente'], user_id: ids['yo'], warehouse_id: w.id, status: 'confirmed', total: 100 }).returning('id'))[0].id;
    for (const k of ['SIN', 'CARGADO', 'ENTREGADO', 'ABIERTA', 'CANCELADA', 'REGRESO']) ids[k] = await pedido(`IT4044-${k}`);

    const guia = async (folio: string, status: 'impresa' | 'abierta' | 'cancelada', ruta: string, rider = ids['yo']) => {
      const impresa = status === 'impresa' ? { snapshot: JSON.stringify({ it: true }), printed_at: trx.fn.now(), printed_by: ids['yo'] } : {};
      return (await trx('commercial.load_guides').insert({
        tenant_id: M, folio, rider_user_id: rider, branch: '01', sales_route: ruta, business_date: '2026-12-11', status, ...impresa,
      }).returning('id'))[0].id;
    };
    const gImpresa = await guia('IT-GDC-0001', 'impresa', 'IT RUTA A');
    const gAbierta = await guia('IT-GDC-0002', 'abierta', 'IT RUTA B', ids['otro']); // la reparte otra persona
    const gCancelada = await guia('IT-GDC-0003', 'cancelada', 'IT RUTA C');
    const renglon = (guide_id: string, order: string, status: string, added_at: string, extra: Record<string, unknown> = {}) =>
      trx('commercial.load_guide_orders').insert({ tenant_id: M, guide_id, order_id: ids[order], status, added_by: ids['yo'], added_at, ...extra });
    const sacado = { removed_at: '2026-12-11T20:00:00Z', removed_by: ids['yo'], removed_reason: 'no estaba el cliente' };
    await renglon(gImpresa, 'CARGADO', 'cargado', '2026-12-11T15:00:00Z');
    await renglon(gImpresa, 'ENTREGADO', 'entregado', '2026-12-11T15:00:00Z', {
      delivered_at: '2026-12-11T19:00:00Z', delivered_by: ids['yo'], delivery_outcome: 'completo',
      delivered_folio_digital: '01UD1004-0009999', cash_amount: 100, transfer_amount: 0,
    });
    // Regresó de la guía impresa y después se cargó en la abierta: el regreso no cuenta, va en la abierta.
    await renglon(gImpresa, 'ABIERTA', 'regreso', '2026-12-10T15:00:00Z', sacado);
    await renglon(gAbierta, 'ABIERTA', 'cargado', '2026-12-11T16:00:00Z');
    await renglon(gCancelada, 'CANCELADA', 'cargado', '2026-12-11T15:00:00Z');
    await renglon(gImpresa, 'REGRESO', 'regreso', '2026-12-11T15:00:00Z', sacado);
    // ── De aquí en adelante, como la app ────────────────────────────────────────────────────────────
    await trx.raw('SET LOCAL ROLE app_runtime');
    sesion = ids['yo'];
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('lo entregado en su guía queda fuera de la lista y del total', async () => {
    const { r, codigos } = await listar(true);
    expect(codigos).toEqual(['IT4044-ABIERTA', 'IT4044-CANCELADA', 'IT4044-CARGADO', 'IT4044-REGRESO', 'IT4044-SIN']);
    expect(r.total).toBe(5);
  });

  it('lo cargado trae su guía y quién la reparte; lo de una guía cancelada, lo que regresó y lo que nunca fue, no', async () => {
    const { porCodigo } = await listar(true);
    const guia = (code: string) => {
      const f = porCodigo.get(code);
      return f
        ? [f.load_guide_folio ?? null, f.load_guide_status ?? null, f.load_guide_rider_name ?? null, f.load_guide_is_mine]
        : ['no está'];
    };
    // La sesión es la repartidora de la impresa: «tu guía», y la pantalla la manda a «Llevar pedidos».
    expect(guia('IT4044-CARGADO')).toEqual(['IT-GDC-0001', 'impresa', 'REPARTIDORA IT 4044', true]);
    // El regreso de la otra guía no cuenta; ésta la reparte otra persona.
    expect(guia('IT4044-ABIERTA')).toEqual(['IT-GDC-0002', 'abierta', 'OTRO REPARTIDOR IT 4044', false]);
    expect(guia('IT4044-CANCELADA')).toEqual([null, null, null, false]);
    expect(guia('IT4044-REGRESO')).toEqual([null, null, null, false]);
    expect(guia('IT4044-SIN')).toEqual([null, null, null, false]);
  });

  it('NEGATIVA: sin la marca, la lista no cambia (los seis, sin ninguna columna de guía)', async () => {
    const { r, codigos } = await listar();
    expect(codigos).toHaveLength(6);
    expect(r.total).toBe(6);
    expect(r.data.every((f) => Object.keys(f).every((k) => !k.startsWith('load_guide_')))).toBe(true);
  });

  it('el freno de «Marcar entregado» dice lo mismo que la lista: niega lo cargado y lo entregado', async () => {
    const motivo = async (k: string) => {
      try {
        await pedidos.fulfill(ids[k]);
        return 'pasó';
      } catch (e) {
        return (e as Error).message;
      }
    };
    expect(await motivo('CARGADO')).toContain('va en la guía IT-GDC-0001: su entrega la registra el repartidor en «Llevar»');
    expect(await motivo('ABIERTA')).toContain('va en la guía IT-GDC-0002, que todavía no se imprime');
    expect(await motivo('ENTREGADO')).toBe('Este pedido ya se entregó en la guía IT-GDC-0001: no se marca entregado otra vez.');
  });
});
