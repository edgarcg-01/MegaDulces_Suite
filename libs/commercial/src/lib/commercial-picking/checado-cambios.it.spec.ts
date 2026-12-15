/**
 * `[GP.ST.5]` Prueba de INTEGRACIÓN — **el checado con los cambios primero**, con los SERVICIOS REALES (`PickingService`,
 * `WarehouseCartsService`, `ChecadoService`, la bandeja de CHECADO a Kepler) contra Postgres real, como `app_runtime`
 * (RLS, ley 8), con el cuerpo que manda la pantalla (`almacen-checar.component.ts`).
 *
 * El recorrido: el surtidor de Telemarketing surte un pedido con dos cambios (caja por piezas y «no había»), Facturación
 * lo pasa a SURTIDO en el ODS con lo surtido, y la checadora lo abre por su carreta: ve «Con cambios (2)», no puede
 * terminar sin confirmarlos, y con un «No cuadra» el checado NO entra a la bandeja de Kepler (D27, segundo tiempo).
 * Un pedido de control con su cambio «Cuadra» SÍ entra: prueba que lo que lo frena es el «No cuadra».
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a localhost y NO a prod (se compara el `system_identifier`). Sin la variable se
 * salta y lo DICE. TODO dentro de una transacción que se revierte. No hay «Kepler»: la pasada no corre (sólo se mira
 * la bandeja, que es lo que decide `terminar`).
 *
 *   TP_IT_DB=postgresql://…@127.0.0.1:5432/<base local> npx vitest run src/lib/commercial-picking/checado-cambios.it.spec.ts
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';

import { PickingService } from './picking.service';
import { PickingCapturaService } from './picking-captura.service';
import { ChecadoService } from './checado.service';
import { ChecadoKeplerService } from './checado-kepler.service';
import { WarehouseCartsService } from '../warehouse-locations/warehouse-carts.service';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const SUC = '01';
const SERIE = 9;
const FD = '0990101';
const FE = '0990102';
const MIG = (f: string) => resolvePath(__dirname, `../../../../../database/migrations-newdb/${f}`);
const MIGS = [
  '20261008012049_ub1_ubicaciones_catalogo.js', '20261008040747_ub2_ubicaciones_captura_masiva.js', '20261010030108_ub3_ubicaciones_asignaciones.js',
  '20261120112959_gp11_1_carretas_en_catalogo.js', '20261120113241_gp11_2_ocupacion_de_carretas.js',
  '20261209110108_gp_st2_motivo_del_renglon_surtido.js',
  '20261028092626_pq20_interruptor_escritura_kepler.js', '20261214161838_gp12_4_checado_a_kepler.js',
  '20261214235707_gp_st5_revision_de_cambios_del_surtido.js',
];

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[GP.ST.5] NO MEDIDO: sin TP_IT_DB la prueba de integración del checado con cambios no corre.');

async function status(p: Promise<unknown>): Promise<number | null> {
  try { await p; return null; } catch (e) { return (e as { getStatus?: () => number }).getStatus?.() ?? -1; }
}
/** El SQLSTATE de lo que falló dentro de un SAVEPOINT; `null` si NO falló. */
async function falla(trx: Knex.Transaction, fn: (sp: Knex.Transaction) => Promise<unknown>): Promise<string | null> {
  try { await trx.transaction(async (sp) => { await fn(sp); }); return null; } catch (e) { return (e as { code?: string }).code ?? 'sin-codigo'; }
}

/** La bandeja real, sin la pasada de después del commit (no hay Kepler en esta prueba). */
class ChecadoKeplerSinPasada extends ChecadoKeplerService {
  override pasada() { return Promise.resolve({ candidatos: 0, escritos: 0, reintentos: 0, rechazados: 0, en_duda: 0, detenidas: [] }); }
}

suite('[GP.ST.5] Checado con los cambios primero, servicio real contra Postgres real como app_runtime (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  const u: Record<'surtidor' | 'checador' | 'otro', string> = { surtidor: '', checador: '', otro: '' };
  let wh = '';
  let sku: [string, string] = ['', ''];
  const ids: Record<string, string> = {};

  const tk = { run: <T>(a: unknown, b?: unknown) => trx.transaction((sp) => (typeof a === 'function' ? (a as (t: Knex.Transaction) => Promise<T>) : (b as (t: Knex.Transaction) => Promise<T>))(sp)) };
  const scope = { current: async () => ({}), intersect: () => null, assertCanWrite: async () => undefined, warehouseIds: async () => null, canWrite: () => true };
  const ctx = (userId: string) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId }) });
  const surtido = (userId: string) => new PickingService(tk as never, ctx(userId) as never, scope as never);
  const carretas = (userId: string) => new WarehouseCartsService(tk as never, ctx(userId) as never, scope as never);
  const checado = (userId: string) => new ChecadoService(tk as never, ctx(userId) as never, scope as never,
    new PickingCapturaService(tk as never, scope as never), { almacenes: async () => [] } as never, new ChecadoKeplerSinPasada(tk as never, {} as never));

  /** Facturación recaptura en Kepler lo surtido EN PIEZAS (Kepler borra y recrea el renglón, GP.12.0a) y pasa el pedido a SURTIDO (en el ODS, que es lo que lee la Suite). */
  async function facturacion(folio: string, surtidoPorRenglon: Record<string, number>) {
    await trx.raw('RESET ROLE');
    for (const [renglon, base] of Object.entries(surtidoPorRenglon)) {
      await trx.raw(`UPDATE kepler_ods.kdm2 SET c9 = ?, c13 = ?, c57 = ?, c56 = ?, c55 = 'PZA', c58 = '1' WHERE btrim(sucursal) = ? AND btrim(c6) = ? AND btrim(c7::text) = ?`, [String(base), String(base), String(base), String(base), SUC, folio, renglon]);
    }
    await trx.raw(`UPDATE kepler_ods.kdm1 SET c11 = 'SURTIDO' WHERE btrim(sucursal) = ? AND btrim(c5::text) = ? AND btrim(c6) = ?`, [SUC, String(SERIE), folio]);
    await trx.raw('SET LOCAL ROLE app_runtime');
  }

  /** El surtidor toma el pedido, lo deja en su carreta y surte cada renglón (con su motivo si no fue completo). */
  async function surtir(folio: string, carreta: string, cuanto: Record<string, { qty: number; reason_code?: string }>) {
    const s = surtido(u.surtidor);
    const r = await s.tomarPedido({ warehouse_id: wh, sucursal: SUC, serie: SERIE, folio, origen: 'TELEMARK' });
    if (r.estado !== 'asignada') throw new Error(`no se asignó ${folio}: ${JSON.stringify(r)}`);
    await carretas(u.surtidor).occupy({ warehouse_id: wh, carreta, pedido: { source: 'kepler', sucursal: SUC, serie: SERIE, folio } });
    const skuDe = new Map((await trx('catalog.products').whereIn('id', r.ola.lines.map((l: { product_id: string }) => l.product_id)).select('id', 'sku')).map((p: { id: string; sku: string }) => [p.id, p.sku]));
    for (const l of r.ola.lines as Array<{ id: string; product_id: string }>) {
      const c = cuanto[String(skuDe.get(l.product_id))];
      await s.pickLine(r.ola.id, l.id, { qty_picked: c.qty, reason_code: c.reason_code });
    }
    await s.finishPicking(r.ola.id);
  }

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    for (const m of MIGS) await (createRequire(__filename)(MIG(m)) as { up: (k: Knex) => Promise<void> }).up(trx);
    // Idempotente: correrla dos veces no truena.
    await (createRequire(__filename)(MIG(MIGS[MIGS.length - 1])) as { up: (k: Knex) => Promise<void> }).up(trx);

    const us = (await trx.raw(`SELECT id FROM identity.users WHERE tenant_id = ? AND deleted_at IS NULL ORDER BY created_at LIMIT 3`, [M])).rows as Array<{ id: string }>;
    if (us.length < 3) throw new Error('NO MEDIDO: la base local necesita tres usuarios del tenant.');
    [u.surtidor, u.checador, u.otro] = us.map((x) => x.id) as [string, string, string];
    wh = (await trx('commercial.warehouses').where({ tenant_id: M, code: SUC }).whereNull('deleted_at').first('id')).id;
    const s = (await trx.raw(
      `SELECT p.sku FROM catalog.products p WHERE p.tenant_id = ? AND p.deleted_at IS NULL AND p.sku ~ '^[0-9]{5}$'
          AND NOT EXISTS (SELECT 1 FROM kepler_ods.kdii k WHERE btrim(k.c1) = p.sku) ORDER BY p.sku LIMIT 2`, [M])).rows as Array<{ sku: string }>;
    if (s.length < 2) throw new Error('NO MEDIDO: faltan dos productos sin ficha kdii en la base local.');
    sku = [s[0].sku, s[1].sku];
    await trx('kepler_ods.kdii').insert([
      { sucursal: SUC, c1: sku[0], c2: 'ST5 Paleta (caja 24)', c11: 'PZA', c80: 'CJA', c81: '24', c7: 'ST5P0001', c82: 'ST5C0001' },
      { sucursal: SUC, c1: sku[1], c2: 'ST5 Chicle (caja 12)', c11: 'PZA', c80: 'CJA', c81: '12', c7: 'ST5P0002', c82: 'ST5C0002' },
    ]);
    const hoy = (await trx.raw(`SELECT (now() AT TIME ZONE 'America/Mexico_City')::date::text AS d`)).rows[0].d;
    const cab = (folio: string) => ({ sucursal: SUC, c1: SUC, c2: 'U', c3: 'D', c4: '40', c5: String(SERIE), c6: folio, c9: hoy, c10: 'ST5CLI', c11: 'AUTORIZADO', c16: '100.00', c27: 'TELEMARK', c32: 'ST5 Cliente', c43: 'N' });
    const ren = (folio: string, n: number, s0: string, base: number, un: 'CJA' | 'PZA', pres: number, factor: number) =>
      ({ sucursal: SUC, c1: SUC, c2: 'U', c3: 'D', c4: '40', c5: String(SERIE), c6: folio, c7: String(n), c8: s0, c9: String(base), c10: `ST5 ${s0}`, c11: 'PZA', c12: '1.000000', c13: String(base), c55: un, c56: String(pres), c57: String(base), c58: String(factor) });
    await trx('kepler_ods.kdm1').insert([cab(FD), cab(FE)]);
    await trx('kepler_ods.kdm2').insert([
      ren(FD, 1, sku[0], 48, 'CJA', 2, 24), ren(FD, 2, sku[1], 5, 'PZA', 5, 1), // D: 2 cajas + 5 piezas
      ren(FE, 1, sku[1], 24, 'CJA', 2, 12),                                       // E: 2 cajas (control)
    ]);
    await carretas(u.surtidor).bulk({ warehouse_id: wh, tipo: 'carreta', desde: 91, hasta: 92 });
    await trx('commercial.kepler_push_switch').where({ tenant_id: M, sucursal: SUC, tipo: 'checado_pedido' }).update({ encendida: true, tope_dia: 50 });
    await trx.raw('SET LOCAL ROLE app_runtime');
  }, 240_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    await knex?.destroy();
  });

  it('1 · [surtidor] D sale con dos cambios: caja por piezas (30 de 48) y «no había» (0 de 5); E, 18 de 24; Facturación recaptura', async () => {
    await surtir(FD, 'C91', { [sku[0]]: { qty: 30, reason_code: 'presentacion' }, [sku[1]]: { qty: 0, reason_code: 'sin_existencia' } });
    await surtir(FE, 'C92', { [sku[1]]: { qty: 18, reason_code: 'no_localizado' } });
    await facturacion(FD, { '1': 30, '2': 0 });
    await facturacion(FE, { '1': 18 });
  });

  it('2 · ⭐ [checador] la carreta abre D «Con cambios (2)»: pedido → surtido → motivo, sin confirmar', async () => {
    const ch = checado(u.checador);
    const t = await ch.tomarSiguiente({ warehouse_id: wh, carreta: 'C91' });
    if (t.estado !== 'asignado') throw new Error(`no abrió D: ${JSON.stringify(t)}`);
    ids['chkD'] = t.pedido.id;
    const cambios = t.pedido.cambios ?? [];
    expect(cambios).toHaveLength(2);
    const porSku = new Map(cambios.map((c) => [c.sku, c]));
    expect(porSku.get(sku[0])).toMatchObject({ pedido_texto: '2 CJA', surtido_texto: '1 CJA + 6 PZA', motivo_texto: 'No había en la presentación que pidió (caja, paquete, pieza)', revision: null });
    expect(porSku.get(sku[1])).toMatchObject({ pedido_texto: '5 PZA', surtido_texto: '0 PZA', motivo_texto: 'No había en la sucursal', revision: null });
    // Lo que no cambió se checa como hoy: sólo el renglón surtido entra a la lista de escaneo.
    expect(t.pedido.renglones.map((r) => r.sku)).toEqual([sku[0]]);
    ids['prodD0'] = cambios.find((c) => c.sku === sku[0])!.product_id;
    ids['prodD1'] = cambios.find((c) => c.sku === sku[1])!.product_id;
  });

  it('3 · ⭐ NEGATIVA: con lo escaneado completo pero dos cambios sin confirmar, «Terminar» es 409 y el checado sigue abierto', async () => {
    const ch = checado(u.checador);
    expect((await ch.escanear(ids['chkD'], { code: 'ST5C0001' })).resultado).toBe('ok');
    expect((await ch.escanear(ids['chkD'], { code: 'ST5P0001', cantidad: 6, sueltas: true })).resultado).toBe('ok');
    expect(await status(ch.terminar(ids['chkD'], {}))).toBe(409);
    expect((await trx('commercial.order_checks').where({ id: ids['chkD'] }).first('status')).status).toBe('en_checado');
  });

  it('4 · la revisión mal hecha no se guarda: «No cuadra» sin motivo, motivo de otro catálogo, producto sin cambio, otra persona', async () => {
    const ch = checado(u.checador);
    expect(await status(ch.revisarCambio(ids['chkD'], ids['prodD1'], { verdict: 'no_cuadra' }))).toBe(400);
    expect(await status(ch.revisarCambio(ids['chkD'], ids['prodD1'], { verdict: 'no_cuadra', reason_code: 'sin_existencia' }))).toBe(400);
    expect(await status(ch.revisarCambio(ids['chkD'], ids['prodD1'], { verdict: 'no_cuadra', reason_code: 'otro' }))).toBe(400);
    expect(await status(ch.revisarCambio(ids['chkD'], ids['prodD1'], { verdict: 'quien_sabe' as never }))).toBe(400);
    expect(await status(ch.revisarCambio(ids['chkD'], (await trx.raw('SELECT gen_random_uuid() u')).rows[0].u, { verdict: 'cuadra' }))).toBe(404);
    expect(await status(checado(u.otro).revisarCambio(ids['chkD'], ids['prodD1'], { verdict: 'cuadra' }))).toBe(409);
    expect((await trx('commercial.order_check_change_reviews').where({ check_id: ids['chkD'] })).length).toBe(0);
  });

  it('5 · confirmar uno deja el otro pendiente: Terminar sigue en 409; cambiar el veredicto no duplica', async () => {
    const ch = checado(u.checador);
    let p = await ch.revisarCambio(ids['chkD'], ids['prodD0'], { verdict: 'no_cuadra', reason_code: 'equivocado' });
    expect(p.cambios?.find((c) => c.product_id === ids['prodD0'])?.revision).toMatchObject({ verdict: 'no_cuadra', reason_code: 'equivocado', motivo_texto: 'Venía otro producto o presentación' });
    p = await ch.revisarCambio(ids['chkD'], ids['prodD0'], { verdict: 'cuadra', reason_code: 'equivocado' });
    expect(p.cambios?.find((c) => c.product_id === ids['prodD0'])?.revision).toMatchObject({ verdict: 'cuadra', reason_code: null, motivo_texto: null });
    expect((await trx('commercial.order_check_change_reviews').where({ check_id: ids['chkD'] })).length).toBe(1);
    expect(await status(ch.terminar(ids['chkD'], {}))).toBe(409);
  });

  it('6 · ⭐ con un «No cuadra» el checado termina CON diferencia y NO entra a la bandeja de Kepler', async () => {
    const ch = checado(u.checador);
    const p = await ch.revisarCambio(ids['chkD'], ids['prodD1'], { verdict: 'no_cuadra', reason_code: 'no_venia', note: '  ' });
    expect(p.cambios?.every((c) => c.revision)).toBe(true);
    const fin = await ch.terminar(ids['chkD'], {});
    expect(fin.diferencias).toEqual([]); // lo escaneado cuadra con lo surtido…
    expect(fin.cambios_no_cuadran).toEqual([{ sku: sku[1], producto: expect.anything(), pedido_texto: '5 PZA', surtido_texto: '0 PZA', motivo_texto: 'No venía en el carrito' }]);
    // …pero el «No cuadra» es diferencia: no se pide CHECADO a Kepler.
    expect(await trx('commercial.order_check_kepler_writes').where({ check_id: ids['chkD'] }).first()).toBeUndefined();
    // Terminado, ya no se revisa.
    expect(await status(ch.revisarCambio(ids['chkD'], ids['prodD1'], { verdict: 'cuadra' }))).toBe(409);
  });

  it('7 · control: E con su cambio «Cuadra» y lo escaneado completo SÍ entra a la bandeja (lo que frenó a D fue el «No cuadra»)', async () => {
    const ch = checado(u.checador);
    const t = await ch.tomarSiguiente({ warehouse_id: wh, carreta: 'C92' });
    if (t.estado !== 'asignado') throw new Error(`no abrió E: ${JSON.stringify(t)}`);
    expect(t.pedido.cambios).toHaveLength(1);
    expect(t.pedido.cambios?.[0]).toMatchObject({ pedido_texto: '2 CJA', surtido_texto: '1 CJA + 6 PZA', motivo_texto: 'El sistema dice que hay, pero no lo encontré' });
    await ch.escanear(t.pedido.id, { code: 'ST5C0002' });
    await ch.escanear(t.pedido.id, { code: 'ST5P0002', cantidad: 6, sueltas: true });
    await ch.revisarCambio(t.pedido.id, t.pedido.cambios![0].product_id, { verdict: 'cuadra' });
    const fin = await ch.terminar(t.pedido.id, {});
    expect(fin.diferencias).toEqual([]);
    expect(fin.cambios_no_cuadran).toBeUndefined();
    expect((await trx('commercial.order_check_kepler_writes').where({ check_id: t.pedido.id }).first('status'))?.status).toBe('pendiente');
  });

  it('8 · la BASE frena lo que el servicio no debe hacer: «No cuadra» sin motivo, veredicto inventado, nota larga, dos filas del mismo producto', async () => {
    const base = { tenant_id: M, check_id: ids['chkD'], product_id: ids['prodD0'], reviewed_by: u.checador };
    expect(await falla(trx, (sp) => sp('commercial.order_check_change_reviews').insert({ ...base, product_id: ids['prodD1'], verdict: 'no_cuadra' }))).toBe('23514');
    expect(await falla(trx, (sp) => sp('commercial.order_check_change_reviews').insert({ ...base, product_id: ids['prodD1'], verdict: 'cuadra', reason_code: 'no_venia' }))).toBe('23514');
    expect(await falla(trx, (sp) => sp('commercial.order_check_change_reviews').insert({ ...base, verdict: 'tal_vez' }))).toBe('23514');
    expect(await falla(trx, (sp) => sp('commercial.order_check_change_reviews').insert({ ...base, verdict: 'no_cuadra', reason_code: 'otro', note: 'x'.repeat(201) }))).toBe('23514');
    expect(await falla(trx, (sp) => sp('commercial.order_check_change_reviews').insert({ ...base, verdict: 'cuadra' }))).toBe('23505');
  });

  it('9 · RLS: otro tenant no ve las revisiones (app_runtime, FORCE)', async () => {
    await trx.raw(`SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-0000000e0e0e', true)`);
    const n = (await trx.raw(`SELECT count(*)::int n FROM commercial.order_check_change_reviews`)).rows[0].n;
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    expect(n).toBe(0);
    expect((await trx.raw(`SELECT count(*)::int n FROM commercial.order_check_change_reviews WHERE check_id = ?`, [ids['chkD']])).rows[0].n).toBe(2);
  });
});
