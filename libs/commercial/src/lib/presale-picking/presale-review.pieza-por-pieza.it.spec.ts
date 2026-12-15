/**
 * `[MCP.54]` La revisión cuenta pieza por pieza lo corto y el pedido revisado sale con su lugar — contra Postgres real.
 *
 * Corre el SERVICIO REAL de la revisión (`PresaleReviewService`) como `app_runtime` (RLS), con el cuerpo que manda la
 * pantalla, sobre la migración real (`20261214224033_mcp54_…`). La regla sale de donde saldrá en prod: la pregunta a
 * Dirección en `platform.business_definitions`, contestada con 10. Los códigos de barras, de `kepler_ods.kdii`.
 * Todo va en UNA transacción que se revierte: no queda nada.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a localhost y NO a prod (se compara el `system_identifier`). Sin la variable se
 * salta y lo DICE.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';

import { PresalePickingService } from './presale-picking.service';
import { PresaleReviewService } from './presale-review.service';
import { PresaleControlService } from '../presale-control/presale-control.service';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const MIG = (f: string) => resolvePath(__dirname, `../../../../../database/migrations-newdb/${f}`);
const DP = '20261103153257_dp_business_definitions.js';
const MCP54 = '20261214224033_mcp54_revision_pieza_por_pieza_y_lugar.js';
const COD_MAZAPAN = '7500000054001';
const COD_PALETA = '7500000054002';

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[MCP.54] NO MEDIDO: sin TP_IT_DB la revisión pieza por pieza no corre contra base real.');

async function mensaje(p: Promise<unknown>): Promise<string> {
  try { await p; return ''; } catch (e) { return `${(e as { getStatus?: () => number }).getStatus?.() ?? -1} ${(e as Error).message}`; }
}

suite('[MCP.54] revisión pieza por pieza y lugar del pedido (base real)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let surtidor = '';
  let cajera = '';
  let wh = '';
  const pedido: Record<'mixto' | 'bolsa' | 'caja', string> = { mixto: '', bolsa: '', caja: '' };

  const tk = { run: <T>(a: unknown, b?: unknown) => trx.transaction((sp) => (typeof a === 'function' ? (a as (t: Knex.Transaction) => Promise<T>) : (b as (t: Knex.Transaction) => Promise<T>))(sp)) };
  const scope = { readParam: async () => null, warehouseIds: async () => null, current: async () => ({}), assertCanWrite: async () => undefined };
  const ctx = (userId: string) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId }) });
  const ordenes = new Proxy({}, { get: (_t, k) => () => { throw new Error(`no se esperaba orders.${String(k)}`); } });
  const mesa = (userId: string) => new PresaleControlService(tk as never, ctx(userId) as never, scope as never);
  const surtido = (userId: string) => new PresalePickingService(tk as never, ctx(userId) as never, scope as never, ordenes as never, mesa(userId),
    { emitTo: () => undefined } as never, { sendToUser: async () => undefined } as never);
  const revision = (userId: string) => new PresaleReviewService(tk as never, scope as never, ordenes as never, surtido(userId));

  /** Surte completo, como la pantalla del surtidor. */
  const surtir = async (orderId: string) => {
    await surtido(surtidor).start(orderId);
    const d = await surtido(surtidor).detail(orderId);
    await surtido(surtidor).finish(orderId, { lines: d.lines.map((l) => ({ line_id: l.line_id, picked: l.qty })) });
  };

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    const subir = (f: string) => (createRequire(__filename)(MIG(f)) as { up: (k: Knex) => Promise<void> }).up(trx);
    // Una base local atrasada puede no traer las definiciones de negocio (Fase DP); en el CI y en prod existen.
    if (!(await trx.raw(`SELECT to_regclass('platform.business_definitions') AS r`)).rows[0].r) await subir(DP);
    await subir(MCP54);

    const us = (await trx.raw(`SELECT id FROM identity.users WHERE tenant_id = ? AND deleted_at IS NULL ORDER BY created_at LIMIT 2`, [M])).rows as Array<{ id: string }>;
    if (us.length < 2) throw new Error('NO MEDIDO: la base necesita al menos dos usuarios del tenant.');
    [surtidor, cajera] = [us[0].id, us[1].id];

    // La regla, contestada como la contestaría Dirección: hasta 10 por renglón.
    const hoy = (await trx.raw(`SELECT to_char((now() AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD') AS d`)).rows[0].d as string;
    const def = await trx('platform.business_definitions').where({ tenant_id: M, key: 'preventa.revision_pieza_por_pieza_hasta' }).first('id');
    expect(def?.id).toBeTruthy();
    await trx('platform.business_definition_answers').insert({ tenant_id: M, definition_id: def.id, value: JSON.stringify(10), valid_from: hoy, note: 'prueba MCP.54', answered_by: cajera });

    const w = (await trx('commercial.warehouses').where({ tenant_id: M, kepler_code: '01' }).first('id'))
      ?? (await trx('commercial.warehouses').insert({ tenant_id: M, code: 'SIM01', name: 'SIM 01', kepler_code: '01' }).returning('id'))[0];
    wh = w.id;
    const [ruta] = await trx('trade.catalogs').insert({ tenant_id: M, catalog_id: 'rutas', value: '9V954 SIM', erp_vendor_code: '9V954', erp_source_branch: '01' }).returning('id');
    await trx('identity.users').where({ id: surtidor }).update({ route_id: ruta.id });
    const marca = (await trx.raw('SELECT id FROM catalog.brands LIMIT 1')).rows[0]?.id;
    const [mz] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: 'SIM MAZAPAN', sku: 'SIMMZ54' }).returning('id');
    const [pa] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: 'SIM PALETA', sku: 'SIMPA54' }).returning('id');
    await trx('kepler_ods.kdii').insert([
      { sucursal: '01', c1: 'SIMMZ54', c2: 'SIM MAZAPAN', c7: COD_MAZAPAN, c11: 'PAQ' },
      { sucursal: '01', c1: 'SIMPA54', c2: 'SIM PALETA', c7: COD_PALETA, c11: 'CJA' },
    ]);
    const crear = async (k: keyof typeof pedido, cliente: string, codigo: string, renglones: Array<{ p: string; q: number; u: string }>) => {
      const [c] = await trx('commercial.customers').insert({ tenant_id: M, code: `K01-${cliente}`, name: `SIM ${cliente}`, erp_customer_code: cliente, erp_source_branch: '01' }).returning('id');
      const [o] = await trx('commercial.orders').insert({
        tenant_id: M, code: codigo, customer_id: c.id, user_id: surtidor, warehouse_id: wh, status: 'confirmed', delivery_type: 'route', total: 100, requested_delivery_date: hoy,
      }).returning('id');
      await trx('commercial.order_lines').insert(renglones.map((r, i) => ({
        tenant_id: M, order_id: o.id, product_id: r.p, line_number: i + 1, quantity: r.q, unit_price: 10, line_subtotal: 10 * r.q, line_tax: 0, line_total: 10 * r.q, qty_unit: r.u, qty_factor: 1,
      })));
      pedido[k] = o.id as string;
    };
    await crear('mixto', '95401', 'PD-2026-95401', [{ p: mz.id, q: 3, u: 'PAQ' }, { p: pa.id, q: 1, u: 'CJA' }]);
    await crear('bolsa', '95402', 'PD-2026-95402', [{ p: mz.id, q: 2, u: 'PAQ' }]);
    await crear('caja', '95403', 'PD-2026-95403', [{ p: pa.id, q: 2, u: 'CJA' }]);

    await trx.raw('SET LOCAL ROLE app_runtime');
    for (const k of Object.keys(pedido) as Array<keyof typeof pedido>) await surtir(pedido[k]);
  }, 240_000);

  afterAll(async () => {
    await trx?.rollback().catch(() => undefined);
    await knex?.destroy();
  });

  it('1 · [quien administra] da de alta un lugar por nivel: E-libres, con su nivel', async () => {
    const svc = revision(cajera);
    for (const nivel of [1, 2, 3]) {
      const r = await svc.addPlaces({ nivel, cuantas: 1 }, { warehouse_id: wh });
      expect(r.added).toHaveLength(1);
      expect(r.added![0]).toMatch(/^E\d{2}$/);
    }
    const p = await svc.places({ warehouse_id: wh });
    expect(p.data.map((s) => s.nivel).sort()).toEqual([1, 2, 3]);
    expect(await mensaje(svc.addPlaces({ nivel: 4, cuantas: 1 }, { warehouse_id: wh }))).toMatch(/^400 /);
  });

  it('2 · [cajera] el detalle dice cómo se cuenta cada renglón y la regla vigente', async () => {
    const d = await revision(cajera).detail(pedido.mixto);
    expect(d.count_rule).toEqual({ umbral: 10 });
    const mz = d.lines.find((l) => l.unit === 'PAQ')!;
    const pa = d.lines.find((l) => l.unit === 'CJA')!;
    expect(mz.count_mode).toBe('pieza_por_pieza');
    expect(mz.codes?.map((c) => c.code)).toContain(COD_MAZAPAN);
    expect(pa.count_mode).toBe('una_pasada');
  });

  it('3 · [cajera] 3 paquetes tecleados o con 2 escaneos no se revisan; con 3 escaneos sí, y va al piso (lleva caja)', async () => {
    const svc = revision(cajera);
    const d = await svc.detail(pedido.mixto);
    const mz = d.lines.find((l) => l.unit === 'PAQ')!;
    const pa = d.lines.find((l) => l.unit === 'CJA')!;
    const caja = { key: pa.key, final: 1, counted: 1, identified_by: 'codigo' as const };
    expect(await mensaje(svc.finish(pedido.mixto, { lines: [{ key: mz.key, final: 3, counted: 3, identified_by: 'sku' }, caja] })))
      .toMatch(/^400 .*pieza por pieza/);
    expect(await mensaje(svc.finish(pedido.mixto, { lines: [{ key: mz.key, final: 3, counted: 3, identified_by: 'codigo', scans: 2 }, caja] })))
      .toMatch(/^400 .*se escanearon 2/);
    const r = await svc.finish(pedido.mixto, { lines: [{ key: mz.key, final: 3, counted: 3, identified_by: 'codigo', scans: 3 }, caja] });
    expect(r.review.lines.find((l) => l.key === mz.key)).toMatchObject({ count_mode: 'pieza_por_pieza', scans: 3 });
    expect(r.review.place).toMatchObject({ tier: 'piso', nivel: 1 });
    const pick = await trx('commercial.presale_picks').where({ order_id: pedido.mixto }).first('staging_code', 'staging_nivel', 'staging_tier', 'staging_bin_id');
    expect(pick).toMatchObject({ staging_code: r.review.place!.code, staging_nivel: 1, staging_tier: 'piso' });
    expect(pick.staging_bin_id).toBeTruthy();
  });

  it('4 · [cajera] todo en bolsa → repisa, en el nivel más bajo libre (N2)', async () => {
    const svc = revision(cajera);
    const d = await svc.detail(pedido.bolsa);
    const mz = d.lines[0];
    const r = await svc.finish(pedido.bolsa, { lines: [{ key: mz.key, final: 2, counted: 2, identified_by: 'codigo', scans: 2 }] });
    expect(r.review.place).toMatchObject({ tier: 'repisa', nivel: 2 });
    const p = await svc.places({ warehouse_id: wh });
    expect(p.data.find((s) => s.nivel === 1)?.pedidos).toBe(1);
    expect(p.data.find((s) => s.nivel === 2)?.pedidos).toBe(1);
    expect(p.data.find((s) => s.nivel === 3)?.pedidos).toBe(0);
  });

  it('5 · [cajera] sin lugar de piso activo, la revisión se cierra igual y el lugar lo DICE', async () => {
    await trx('commercial.warehouse_bins').where({ warehouse_id: wh, familia: 'espera', nivel: 1 }).update({ estado: 'bloqueada', motivo_estado: 'prueba MCP.54' });
    const svc = revision(cajera);
    const d = await svc.detail(pedido.caja);
    const r = await svc.finish(pedido.caja, { lines: d.lines.map((l) => ({ key: l.key, final: l.picked, counted: l.picked, identified_by: 'codigo' as const })) });
    expect(r.review.place).toMatchObject({ tier: 'piso', code: null, nivel: null });
    expect(r.review.place?.note).toMatch(/No hay posiciones N1/);
    const pick = await trx('commercial.presale_picks').where({ order_id: pedido.caja }).first('reviewed_at', 'staging_bin_id', 'staging_note');
    expect(pick.reviewed_at).toBeTruthy();
    expect(pick.staging_bin_id).toBeNull();
    expect(pick.staging_note).toMatch(/No hay posiciones N1/);
  });
});
