/**
 * `[MCP.78]` La caja cambia un producto duplicado («fantasma», sin clave de Kepler) por su versión activa — contra
 * Postgres real.
 *
 * Corre el SERVICIO REAL de la revisión (`PresaleReviewService`) como `app_runtime` (RLS), con el cuerpo que manda la
 * pantalla (`swaps`). Se prueba: el detalle propone la versión activa sólo cuando el gemelo está vigente (no la de un
 * gemelo descontinuado), un cambio a otro producto se rechaza sin escribir nada, y el cambio bueno deja el MISMO renglón
 * con su cantidad y su precio y sólo otro producto, dicho en la nota y en la revisión guardada. Los productos no se
 * borran. Todo va en UNA transacción que se revierte: no queda nada.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a localhost y NO a prod (se compara el `system_identifier`).
 */
import knexFactory, { type Knex } from 'knex';

import { PresalePickingService } from './presale-picking.service';
import { PresaleReviewService } from './presale-review.service';
import { PresaleControlService } from '../presale-control/presale-control.service';
import { versionesActivas } from './version-activa';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';

const suite = baseRealDisponible('«Cambiar por su versión activa» no corre contra base real', '[MCP.78]').medir ? describe : describe.skip;

async function mensaje(p: Promise<unknown>): Promise<string> {
  try { await p; return ''; } catch (e) { return `${(e as { getStatus?: () => number }).getStatus?.() ?? -1} ${(e as Error).message}`; }
}

suite('[MCP.78] la caja cambia un producto duplicado por su versión activa (base real)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let surtidor = '';
  let cajera = '';
  let pedido = '';
  let fantasma = '';
  let activo = '';
  let fantasmaDesc = '';
  let lineaFantasma = '';

  const tk = { run: <T>(a: unknown, b?: unknown) => trx.transaction((sp) => (typeof a === 'function' ? (a as (t: Knex.Transaction) => Promise<T>) : (b as (t: Knex.Transaction) => Promise<T>))(sp)) };
  const scope = { readParam: async () => null, warehouseIds: async () => null, current: async () => ({}), assertCanWrite: async () => undefined };
  const ctx = (userId: string) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId }) });
  const ordenes = {
    ajustarTrasRevision: async () => ({ total_before: 40, total_after: 40 }),
    escalerasDeAlmacen: async () => new Map(),
    agregarSustitutos: async () => [],
    recalcularTotalEnTrx: async () => 40,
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
    const [ruta] = await trx('trade.catalogs').insert({ tenant_id: M, catalog_id: 'rutas', value: '9V978 SIM', erp_vendor_code: '9V978', erp_source_branch: '01' }).returning('id');
    await trx('identity.users').where({ id: surtidor }).update({ route_id: ruta.id });
    const [{ id: marca }] = await trx('catalog.brands').insert({ tenant_id: M, nombre: 'MCP.78 marca' }).returning('id');
    // El activo (con clave) y su duplicado sin clave, cuyo artículo es esa clave.
    const [a] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: 'SIM GOMITA 78', sku: 'SIMGO78', activo: true }).returning('id');
    const [f] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: 'SIM GOMITA 78 (vieja)', sku: null, articulo: 'SIMGO78' }).returning('id');
    // Un duplicado cuyo gemelo está DESCONTINUADO: no tiene versión activa.
    await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: '* DESCONTINUADO', sku: 'SIMDE78', activo: true });
    const [fd] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: 'SIM CHICLE 78 (viejo)', sku: null, articulo: 'SIMDE78' }).returning('id');
    const [c] = await trx('commercial.customers').insert({ tenant_id: M, code: 'K01-97801', name: 'SIM 97801', erp_customer_code: '97801', erp_source_branch: '01' }).returning('id');
    const [o] = await trx('commercial.orders').insert({
      tenant_id: M, code: 'PD-2026-97801', customer_id: c.id, user_id: surtidor, warehouse_id: w.id, status: 'confirmed', delivery_type: 'route', total: 40, requested_delivery_date: hoy,
    }).returning('id');
    const [l1] = await trx('commercial.order_lines').insert([
      { tenant_id: M, order_id: o.id, product_id: f.id, line_number: 1, quantity: 2, unit_price: 10, line_subtotal: 20, line_tax: 0, line_total: 20, qty_unit: 'PZA', qty_factor: 1 },
      { tenant_id: M, order_id: o.id, product_id: fd.id, line_number: 2, quantity: 2, unit_price: 10, line_subtotal: 20, line_tax: 0, line_total: 20, qty_unit: 'PZA', qty_factor: 1 },
    ]).returning('id');
    pedido = o.id as string;
    fantasma = f.id as string;
    activo = a.id as string;
    fantasmaDesc = fd.id as string;
    lineaFantasma = l1.id as string;
    await trx.raw('SET LOCAL ROLE app_runtime');
    await surtido(surtidor).start(pedido);
    const d = await surtido(surtidor).detail(pedido);
    await surtido(surtidor).finish(pedido, { lines: d.lines.map((l) => ({ line_id: l.line_id, picked: l.qty })) });
  }, 240_000);

  afterAll(async () => {
    await trx?.rollback().catch(() => undefined);
    await knex?.destroy();
  });

  it('1 · la versión activa es el gemelo vigente; el de un gemelo descontinuado no existe', async () => {
    const v = await versionesActivas(trx, [fantasma, fantasmaDesc, activo]);
    expect(v.get(fantasma)).toEqual({ product_id: activo, sku: 'SIMGO78', product_name: 'SIM GOMITA 78' });
    expect(v.has(fantasmaDesc)).toBe(false);
    expect(v.has(activo)).toBe(false);
  });

  it('2 · [cajera] el detalle propone la versión activa sólo en el renglón que la tiene', async () => {
    const d = await revision(cajera).detail(pedido);
    const porProducto = new Map(d.lines.map((l) => [l.product_id, l]));
    expect(porProducto.get(fantasma)?.active_version).toEqual({ product_id: activo, sku: 'SIMGO78', product_name: 'SIM GOMITA 78' });
    expect(porProducto.get(fantasmaDesc)?.active_version).toBeUndefined();
  });

  it('3 · [cajera] cambiar por otro producto, o el que no tiene versión activa: 400 y no se escribe nada', async () => {
    const svc = revision(cajera);
    const d = await svc.detail(pedido);
    const lineas = d.lines.map((l) => ({ key: l.key, final: 2, counted: 2, identified_by: 'busqueda' as const }));
    const kDesc = d.lines.find((l) => l.product_id === fantasmaDesc)!.key;
    expect(await mensaje(svc.finish(pedido, { lines: lineas, swaps: [{ key: lineaFantasma, product_id: fantasmaDesc }] }))).toMatch(/^400 .*versión activa de/);
    expect(await mensaje(svc.finish(pedido, { lines: lineas, swaps: [{ key: kDesc, product_id: activo }] }))).toMatch(/^400 .*no tiene una versión activa/);
    const l = await trx('commercial.order_lines').where({ id: lineaFantasma }).first('product_id');
    expect(l.product_id).toBe(fantasma);
    const pick = await trx('commercial.presale_picks').where({ order_id: pedido }).first('reviewed_at');
    expect(pick.reviewed_at).toBeNull();
  });

  it('4 · [cajera] el cambio bueno: mismo renglón, misma cantidad y precio, otro producto; el duplicado no se borra', async () => {
    const svc = revision(cajera);
    const d = await svc.detail(pedido);
    const r = await svc.finish(pedido, {
      lines: d.lines.map((l) => ({ key: l.key, final: 2, counted: 2, identified_by: 'busqueda' as const })),
      swaps: [{ key: lineaFantasma, product_id: activo }],
    });
    expect(r.review.swapped).toEqual([{ key: lineaFantasma, from_product_id: fantasma, from_product_name: 'SIM GOMITA 78 (vieja)', product_id: activo, product_name: 'SIM GOMITA 78', sku: 'SIMGO78' }]);
    const l = await trx('commercial.order_lines').where({ id: lineaFantasma }).first('product_id', 'quantity', 'line_total', 'qty_unit', 'notes');
    expect(l.product_id).toBe(activo);
    expect(Number(l.quantity)).toBe(2);
    expect(Number(l.line_total)).toBe(20);
    expect(l.qty_unit).toBe('PZA');
    expect(l.notes).toMatch(/Cambiado en caja por su versión activa \(antes: SIM GOMITA 78 \(vieja\)\)/);
    const sigue = await trx('catalog.products').where({ id: fantasma }).first('id', 'deleted_at');
    expect(sigue?.deleted_at ?? null).toBeNull();
    const pick = await trx('commercial.presale_picks').where({ order_id: pedido }).first('review');
    const guardado = (typeof pick.review === 'string' ? JSON.parse(pick.review) : pick.review) as { swapped?: unknown[] };
    expect(guardado.swapped).toHaveLength(1);
  });
});
