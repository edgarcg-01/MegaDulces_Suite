/**
 * `[MCP.77]` D1 «Agregar un producto» en la revisión — contra Postgres real.
 *
 * Corre el SERVICIO REAL de la revisión (`PresaleReviewService`) como `app_runtime` (RLS), con el cuerpo que manda la
 * pantalla (`additions`). Lo que se prueba aquí es lo nuevo: la validación antes de escribir, la unidad que pone el
 * servidor con la escalera de Kepler y que la revisión guardada (`presale_picks.review.added`) lleve lo agregado con su
 * motivo, que es lo que lee el Monitoreo vecinal. La escritura del renglón (`orders.agregarSustitutos`) se registra en vez
 * de ejecutarse: es el mismo camino del cambio de producto (MCP.46), que ya se ejerce en su propia prueba.
 * Todo va en UNA transacción que se revierte: no queda nada.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a localhost y NO a prod (se compara el `system_identifier`).
 */
import knexFactory, { type Knex } from 'knex';

import { PresalePickingService } from './presale-picking.service';
import { PresaleReviewService } from './presale-review.service';
import { PresaleControlService } from '../presale-control/presale-control.service';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';

const suite = baseRealDisponible('«Agregar un producto» no corre contra base real', '[MCP.77]').medir ? describe : describe.skip;

async function mensaje(p: Promise<unknown>): Promise<string> {
  try { await p; return ''; } catch (e) { return `${(e as { getStatus?: () => number }).getStatus?.() ?? -1} ${(e as Error).message}`; }
}

suite('[MCP.77] la caja agrega un producto que no venía en el pedido (base real)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let surtidor = '';
  let cajera = '';
  let pedido = '';
  let extra = '';
  let enPedido = '';
  const escritos: Array<{ product_id: string; quantity: number; qty_unit: string; qty_factor: number; notes?: string }> = [];

  const tk = { run: <T>(a: unknown, b?: unknown) => trx.transaction((sp) => (typeof a === 'function' ? (a as (t: Knex.Transaction) => Promise<T>) : (b as (t: Knex.Transaction) => Promise<T>))(sp)) };
  const scope = { readParam: async () => null, warehouseIds: async () => null, current: async () => ({}), assertCanWrite: async () => undefined };
  const ctx = (userId: string) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId }) });
  const ordenes = {
    ajustarTrasRevision: async () => ({ total_before: 20, total_after: 20 }),
    // La escalera de Kepler de la sucursal: el producto extra se vende por pieza ($5) y por paquete de 6 ($28).
    escalerasDeAlmacen: async () => new Map([['SIMEX77', { unit_base: 'PZA', rungs: { base: { label: 'PZA', price: 5 }, pack: { label: 'PAQ', size: 6, price: 28 } } }]]),
    agregarSustitutos: async (_t: unknown, _o: string, items: typeof escritos) => {
      escritos.push(...items);
      return items.map((it, i) => ({ line_id: `l${i}`, product_id: it.product_id, line_total: 56 }));
    },
    recalcularTotalEnTrx: async () => 76,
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
    const [ruta] = await trx('trade.catalogs').insert({ tenant_id: M, catalog_id: 'rutas', value: '9V977 SIM', erp_vendor_code: '9V977', erp_source_branch: '01' }).returning('id');
    await trx('identity.users').where({ id: surtidor }).update({ route_id: ruta.id });
    const [{ id: marca }] = await trx('catalog.brands').insert({ tenant_id: M, nombre: 'MCP.77 marca' }).returning('id');
    const [a] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: 'SIM BOL AMARILLO', sku: 'SIMBA77' }).returning('id');
    const [x] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: 'SIM GOMITA', sku: 'SIMEX77' }).returning('id');
    const [c] = await trx('commercial.customers').insert({ tenant_id: M, code: 'K01-97701', name: 'SIM 97701', erp_customer_code: '97701', erp_source_branch: '01' }).returning('id');
    const [o] = await trx('commercial.orders').insert({
      tenant_id: M, code: 'PD-2026-97701', customer_id: c.id, user_id: surtidor, warehouse_id: w.id, status: 'confirmed', delivery_type: 'route', total: 20, requested_delivery_date: hoy,
    }).returning('id');
    await trx('commercial.order_lines').insert([
      { tenant_id: M, order_id: o.id, product_id: a.id, line_number: 1, quantity: 2, unit_price: 10, line_subtotal: 20, line_tax: 0, line_total: 20, qty_unit: 'PZA', qty_factor: 1 },
    ]);
    pedido = o.id as string;
    extra = x.id as string;
    enPedido = a.id as string;
    await trx.raw('SET LOCAL ROLE app_runtime');
    await surtido(surtidor).start(pedido);
    const d = await surtido(surtidor).detail(pedido);
    await surtido(surtidor).finish(pedido, { lines: d.lines.map((l) => ({ line_id: l.line_id, picked: l.qty })) });
  }, 240_000);

  afterAll(async () => {
    await trx?.rollback().catch(() => undefined);
    await knex?.destroy();
  });

  it('1 · [cajera] sin motivo, «otro» sin nota, o lo que ya está en el pedido: 400 y no se escribe nada', async () => {
    const svc = revision(cajera);
    const d = await svc.detail(pedido);
    const lineas = d.lines.map((l) => ({ key: l.key, final: 2, counted: 2, identified_by: 'codigo' as const }));
    const add = { product_id: extra, quantity: 2, qty_unit: 'PAQ', qty_factor: 1, identified_by: 'codigo' as const, reason: 'cliente_lo_pidio' };
    expect(await mensaje(svc.finish(pedido, { lines: lineas, additions: [{ ...add, reason: '' }] }))).toMatch(/^400 .*por qué/);
    expect(await mensaje(svc.finish(pedido, { lines: lineas, additions: [{ ...add, reason: 'otro' }] }))).toMatch(/^400 .*Otro motivo/);
    expect(await mensaje(svc.finish(pedido, { lines: lineas, additions: [{ ...add, product_id: enPedido }] }))).toMatch(/^400 .*ya está en el pedido/);
    expect(escritos).toHaveLength(0);
    const pick = await trx('commercial.presale_picks').where({ order_id: pedido }).first('reviewed_at');
    expect(pick.reviewed_at).toBeNull();
  });

  it('2 · [cajera] con su motivo: entra con la unidad de Kepler (paquete de 6) y la revisión guarda lo agregado con su porqué', async () => {
    const svc = revision(cajera);
    const d = await svc.detail(pedido);
    const r = await svc.finish(pedido, {
      lines: d.lines.map((l) => ({ key: l.key, final: 2, counted: 2, identified_by: 'codigo' as const })),
      // El factor que manda la pantalla se ignora: lo pone la escalera (6).
      additions: [{ product_id: extra, quantity: 2, qty_unit: 'PAQ', qty_factor: 999, identified_by: 'busqueda', reason: 'cliente_lo_pidio' }],
    });
    expect(escritos).toEqual([expect.objectContaining({ product_id: extra, quantity: 2, qty_unit: 'PAQ', qty_factor: 6, notes: 'Agregado en caja: El cliente lo pidió al recoger' })]);
    expect(r.review.added).toEqual([{ product_id: extra, product_name: 'SIM GOMITA', quantity: 2, unit: 'PAQ', line_total: 56, reason: 'cliente_lo_pidio' }]);
    expect(r.review.total_after).toBe(76);
    const pick = await trx('commercial.presale_picks').where({ order_id: pedido }).first('review');
    const guardado = (typeof pick.review === 'string' ? JSON.parse(pick.review) : pick.review) as { added?: unknown[] };
    expect(guardado.added).toHaveLength(1);
  });
});
