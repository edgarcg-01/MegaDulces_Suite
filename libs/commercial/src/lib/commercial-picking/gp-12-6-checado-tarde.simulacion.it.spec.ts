/**
 * `[GP.12.6]` — **SIMULACIÓN: el pedido cuyo CHECADO llegó tarde a Kepler también queda EMBARCADO.**
 *
 * El hueco: al terminar la carga, un pedido cuyo CHECADO seguía `pendiente` (Kepler no contestó) no entra a la bandeja
 * de EMBARCADO (`porQueNoSeEmbarca`). El reintento de GP.12.6 escribe el CHECADO después, pero nadie vuelve a terminar
 * esa carga. `encolarRezagados` lo recoge en la pasada de embarcado, que corre después de la del checado.
 *
 *   1. A se surte (SURTIDO en «Kepler») y se checa con Kepler sin contestar → CHECADO `pendiente`.
 *   2. A se carga y la carga se termina → A NO entra a la bandeja de EMBARCADO.
 *   3. B se surte: la vuelta de pasadas escribe el CHECADO de A y, en la misma vuelta, lo EMBARCA.
 *   4. Repetir la vuelta no duplica nada.
 *
 * ⚠️ Atajo declarado: la carga no se arma bulto por bulto con `EmbarqueCargaService`; se escribe como la deja
 * «Terminar carga» (`vehicle_loads` terminada + `vehicle_load_orders`) y se llama `EmbarcadoKeplerService.encolar`,
 * lo mismo que `terminar` llama dentro de su transacción. Lo del andén lo prueba `embarque-carga.it.spec.ts`.
 *
 * Mismas dos bases LOCALES que `gp-12-6-reintento-por-evento.simulacion.it.spec.ts`; «Kepler» es otra base desechable.
 * ⛔ Sólo con `TP_IT_DB` local que NO es prod (se compara el `system_identifier`). Nunca toca un Kepler real.
 *
 *   TP_IT_DB=postgresql://…@127.0.0.1:5432/<base local> npx vitest run --root libs/commercial gp-12-6-checado-tarde
 */
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';

import { PickingService } from './picking.service';
import { PickingCapturaService } from './picking-captura.service';
import { ChecadoService } from './checado.service';
import { ChecadoKeplerService } from './checado-kepler.service';
import { SurtidoKeplerService } from './surtido-kepler.service';
import { KeplerPasadasService } from './kepler-pasadas-en-orden.service';
import { EmbarcadoKeplerService } from './embarcado-kepler.service';
import { KeplerPedidoEmbarcadoAdapter } from './kepler-pedido-embarcado.adapter';
import { KeplerPedidoChecadoAdapter, type ChecadoAKepler } from './kepler-pedido-checado.adapter';
import { KeplerPedidoSurtidoAdapter } from './kepler-pedido-surtido.adapter';
import type { ResultadoEscritura } from './kepler-pedido-checado';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const SUC = '01';
const SERIE = 9;
const FA = '0991271'; // se surte, su CHECADO falla, se carga y la carga se termina con el CHECADO pendiente
const FB = '0991272'; // se surte después: su acto escribe el CHECADO de A y lo embarca
const BD_KEPLER = 'gp_sim_126b_kepler';
const ROL_KEPLER = 'gp_sim_push_126b';
const MIG = (f: string) => resolvePath(__dirname, `../../../../../database/migrations-newdb/${f}`);
const MIGS = [
  '20261008012049_ub1_ubicaciones_catalogo.js', '20261008040747_ub2_ubicaciones_captura_masiva.js', '20261010030108_ub3_ubicaciones_asignaciones.js',
  '20261120112959_gp11_1_carretas_en_catalogo.js', '20261120113241_gp11_2_ocupacion_de_carretas.js',
  '20261209110108_gp_st2_motivo_del_renglon_surtido.js',
  '20261028092626_pq20_interruptor_escritura_kepler.js',
  '20261214155909_gp15_carga_de_la_unidad.js',
  '20261214161838_gp12_4_checado_a_kepler.js', '20261214163941_gp12_5_embarcado_a_kepler.js',
  '20261215000107_gp12_1_surtido_a_kepler.js',
];

const suite = baseRealDisponible('la simulación del reintento por evento no corre', '[GP.12.6]').medir ? describe : describe.skip;

/** El escritor real de CHECADO, que la primera vez se comporta como un Kepler que no contesta. */
class ChecadoQueFallaUnaVez extends KeplerPedidoChecadoAdapter {
  fallas = 0;
  override escribir(e: ChecadoAKepler): Promise<ResultadoEscritura> {
    if (this.fallas > 0) { this.fallas--; return Promise.reject(new Error('Kepler no responde (simulado)')); }
    return super.escribir(e);
  }
}

suite('[GP.12.6] SIMULACIÓN: el CHECADO que llegó tarde a Kepler también embarca', () => {
  let knex: Knex;
  let admin: Knex;
  let kepler: Knex;
  let trx: Knex.Transaction;
  const u: Record<'surtidor' | 'checador', string> = { surtidor: '', checador: '' };
  let wh = '';
  let sku: [string, string] = ['', ''];
  const urlAntes = process.env['KEPLER_PUSH_URL_01'];

  const tk = { run: <T>(a: unknown, b?: unknown) => trx.transaction((sp) => (typeof a === 'function' ? (a as (t: Knex.Transaction) => Promise<T>) : (b as (t: Knex.Transaction) => Promise<T>))(sp)) };
  const scope = { current: async () => ({}), intersect: () => null, assertCanWrite: async () => undefined, warehouseIds: async () => null, canWrite: () => true };
  const ctx = (userId: string) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId }) });
  const escritores: Array<{ onModuleDestroy: () => Promise<void> }> = [];
  const conPool = <T extends { onModuleDestroy: () => Promise<void> }>(a: T): T => { escritores.push(a); return a; };

  // Las piezas como las arma Nest: UNA bandeja por etapa y UN orquestador que las corre en orden.
  let escritorChecado: ChecadoQueFallaUnaVez;
  let surtidoKepler: SurtidoKeplerService;
  let checadoKepler: ChecadoKeplerService;
  let embarcadoKepler: EmbarcadoKeplerService;
  let pasadas: KeplerPasadasService;
  let checkA = '';
  const surtidoCon = (userId: string) => new PickingService(tk as never, ctx(userId) as never, scope as never, surtidoKepler, pasadas);
  const checado = (userId: string) => new ChecadoService(tk as never, ctx(userId) as never, scope as never,
    new PickingCapturaService(tk as never, scope as never), { almacenes: async () => [] } as never, checadoKepler, pasadas);
  /** Espera a que termine la vuelta que disparó el último acto (el servicio la lanza sin `await`), sin pedir otra. */
  const esperarPasadas = () => pasadas.esperar(M);

  const enKepler = (sql: string, params: unknown[] = []) => kepler.raw(sql, params as never).then((r) => r.rows as Array<Record<string, string | null>>);
  const estatusEnKepler = async (folio: string) => (await enKepler(`SELECT c11 FROM md.kdm1 WHERE c6 = ?`, [folio]))[0]['c11'];
  async function comoDueno<T>(fn: () => Promise<T>): Promise<T> {
    await trx.raw('RESET ROLE');
    try { return await fn(); } finally { await trx.raw('SET LOCAL ROLE app_runtime'); }
  }
  async function odsCopiaKepler(folio: string) {
    const c11 = await estatusEnKepler(folio);
    await comoDueno(() => trx.raw(`UPDATE kepler_ods.kdm1 SET c11 = ? WHERE btrim(sucursal) = ? AND btrim(c5::text) = ? AND btrim(c6) = ?`, [c11, SUC, String(SERIE), folio]));
  }
  async function surtir(s: PickingService, folio: string) {
    const r = await s.tomarPedido({ warehouse_id: wh, sucursal: SUC, serie: SERIE, folio, origen: 'TELEMARK' });
    if (r.estado !== 'asignada') throw new Error(`no se asignó ${folio}: ${JSON.stringify(r)}`);
    for (const l of r.ola.lines) await s.pickLine(r.ola.id, l.id, { qty_picked: Number(l.qty_requested) });
    await s.finishPicking(r.ola.id);
  }
  const filaEmbarcado = (folio: string) => trx('commercial.order_ship_kepler_writes').where({ tenant_id: M, order_folio: folio }).first('status', 'attempts', 'shipped_by');
  const filaChecado = (folio: string) => trx('commercial.order_check_kepler_writes').where({ tenant_id: M, order_folio: folio }).first('status', 'attempts', 'note');
  const interruptor = (tipo: string) =>
    comoDueno(() => trx('commercial.kepler_push_switch').where({ tenant_id: M, sucursal: SUC, tipo }).update({ encendida: true, tope_dia: 10 }));

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');

    const clave = randomUUID();
    admin = knexFactory({ client: 'pg', connection: URL.replace(/\/[^/?]+(\?|$)/, '/postgres$1'), pool: { min: 0, max: 1 } });
    await admin.raw(`DROP DATABASE IF EXISTS ${BD_KEPLER}`);
    await admin.raw(`CREATE DATABASE ${BD_KEPLER}`);
    await admin.raw(`DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${ROL_KEPLER}') THEN EXECUTE 'DROP OWNED BY ${ROL_KEPLER}'; DROP ROLE ${ROL_KEPLER}; END IF; END $$`).catch(() => undefined);
    await admin.raw(`CREATE ROLE ${ROL_KEPLER} LOGIN PASSWORD '${clave}'`);
    const urlK = URL.replace(/\/[^/?]+(\?|$)/, `/${BD_KEPLER}$1`);
    kepler = knexFactory({ client: 'pg', connection: urlK, pool: { min: 0, max: 1 } });
    const cols = Array.from({ length: 110 }, (_, i) => `c${i + 1} text`).join(', ');
    await kepler.raw(`CREATE SCHEMA md; CREATE TABLE md.kdm1 (${cols}); CREATE TABLE md.kdm2 (${cols});`);
    await kepler.raw(`GRANT USAGE ON SCHEMA md TO ${ROL_KEPLER}; GRANT SELECT ON md.kdm1, md.kdm2 TO ${ROL_KEPLER};
      GRANT UPDATE (c11, c13, c14, c15, c16, c42, c43, c69) ON md.kdm1 TO ${ROL_KEPLER};
      GRANT UPDATE (c7, c52, c53, c54) ON md.kdm2 TO ${ROL_KEPLER}; GRANT DELETE ON md.kdm2 TO ${ROL_KEPLER};`);
    process.env['KEPLER_PUSH_URL_01'] = urlK.replace(/\/\/[^@]+@/, `//${ROL_KEPLER}:${clave}@`);

    escritorChecado = conPool(new ChecadoQueFallaUnaVez());
    surtidoKepler = new SurtidoKeplerService(tk as never, conPool(new KeplerPedidoSurtidoAdapter()));
    checadoKepler = new ChecadoKeplerService(tk as never, escritorChecado);
    embarcadoKepler = new EmbarcadoKeplerService(tk as never, conPool(new KeplerPedidoEmbarcadoAdapter()));
    pasadas = new KeplerPasadasService(surtidoKepler, checadoKepler, embarcadoKepler);

    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    // Sólo las que esta base no tenga: volver a correr una vieja sobre una base al día la rompe (la de PQ.20 redefine el
    // CHECK de tipos con dos tipos y choca con los que vinieron después). Así corre igual en una base local atrasada y
    // en la del CI, que ya trae todas.
    const hayLedger = (await trx.raw(`SELECT to_regclass('public.knex_migrations') IS NOT NULL AS hay`)).rows[0].hay === true;
    for (const m of MIGS) {
      const ya = hayLedger && (await trx.raw('SELECT 1 FROM public.knex_migrations WHERE name = ?', [m])).rows.length > 0;
      if (!ya) await (createRequire(__filename)(MIG(m)) as { up: (k: Knex) => Promise<void> }).up(trx);
    }

    const us = (await trx.raw(`SELECT id FROM identity.users WHERE tenant_id = ? AND deleted_at IS NULL ORDER BY created_at LIMIT 2`, [M])).rows as Array<{ id: string }>;
    if (us.length < 2) throw new Error('NO MEDIDO: la base local necesita dos usuarios del tenant.');
    [u.surtidor, u.checador] = us.map((x) => x.id) as [string, string];
    // Lo que la prueba necesita y una base vacía (la del CI) no trae: el almacén 01 y dos productos con clave de Kepler.
    // Se siembra DENTRO de la transacción, así que se revierte con todo lo demás.
    const almacen = await trx('commercial.warehouses').where({ tenant_id: M, code: SUC }).whereNull('deleted_at').first('id');
    wh = almacen ? almacen.id : (await trx('commercial.warehouses').insert({ tenant_id: M, code: SUC, name: 'SIM 01' }).returning('id'))[0].id;
    let s = (await trx.raw(
      `SELECT p.sku FROM catalog.products p WHERE p.tenant_id = ? AND p.deleted_at IS NULL AND p.sku ~ '^[0-9]{5}$'
          AND NOT EXISTS (SELECT 1 FROM kepler_ods.kdii k WHERE btrim(k.c1) = p.sku) ORDER BY p.sku LIMIT 2`, [M])).rows as Array<{ sku: string }>;
    if (s.length < 2) {
      const marca = await trx('catalog.brands').where({ tenant_id: M }).first('id');
      if (!marca) throw new Error('NO MEDIDO: la base no tiene ninguna marca para sembrar productos.');
      s = [{ sku: '99261' }, { sku: '99262' }];
      await trx('catalog.products').insert(s.map((x) => ({ tenant_id: M, brand_id: marca.id, nombre: `SIM ${x.sku}`, sku: x.sku })));
    }
    sku = [s[0].sku, s[1].sku];
    await trx('kepler_ods.kdii').insert([
      { sucursal: SUC, c1: sku[0], c2: 'SIM Paleta (caja 24)', c11: 'PZA', c80: 'CJA', c81: '24', c7: 'SUSP1261', c82: 'SUSC1261' },
      { sucursal: SUC, c1: sku[1], c2: 'SIM Chicle', c11: 'PZA', c7: 'SUSP1262' },
    ]);

    // Dos pedidos iguales, AUTORIZADOS: 1 CJA × 24 @ 10.00 = 240.00 · 2 PZA @ 5.00 = 10.00 → 250.00; IVA 34.48.
    const hoy = (await trx.raw(`SELECT (now() AT TIME ZONE 'America/Mexico_City')::date::text AS d`)).rows[0].d;
    const cab = (folio: string) => ({ c1: SUC, c2: 'U', c3: 'D', c4: '40', c5: String(SERIE), c6: folio, c9: hoy, c10: 'SIMCLI', c11: 'AUTORIZADO', c13: '0.00', c14: '34.48', c15: '0.00', c16: '250.00', c19: '0', c42: '250.00', c27: 'TELEMARK', c32: `SIM ${folio}`, c43: 'N' });
    const ren = (folio: string, n: number, s0: string, pres: number, un: 'CJA' | 'PZA', factor: number, precio: string) => {
      const base = pres * factor;
      return { c1: SUC, c2: 'U', c3: 'D', c4: '40', c5: String(SERIE), c6: folio, c7: String(n), c8: s0, c9: String(base), c10: `SIM ${s0}`, c11: 'PZA',
        c12: precio, c13: (Math.round(base * Number(precio) * 100) / 100).toFixed(2), c17: '-16', c18: '0', c51: String(pres), c55: un, c56: String(pres), c58: String(factor) };
    };
    const folios = [FA, FB];
    const cabs = folios.map(cab);
    const rens = folios.flatMap((f) => [ren(f, 1, sku[0], 1, 'CJA', 24, '10.00'), ren(f, 2, sku[1], 2, 'PZA', 1, '5.00')]);
    await trx('kepler_ods.kdm1').insert(cabs.map((c) => ({ sucursal: SUC, ...c })));
    await trx('kepler_ods.kdm2').insert(rens.map((r) => ({ sucursal: SUC, ...r })));
    await kepler('md.kdm1').insert(cabs);
    await kepler('md.kdm2').insert(rens);

    await trx.raw('SET LOCAL ROLE app_runtime');
    await interruptor('surtido_pedido');
    await interruptor('checado_pedido');
    await interruptor('embarcado_pedido');
  }, 240_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    await knex?.destroy();
    await Promise.all(escritores.map((a) => a.onModuleDestroy()));
    await kepler?.destroy();
    if (admin) {
      await admin.raw(`DROP DATABASE IF EXISTS ${BD_KEPLER} WITH (FORCE)`).catch(() => undefined);
      await admin.raw(`DROP ROLE IF EXISTS ${ROL_KEPLER}`).catch(() => undefined);
      await admin.destroy();
    }
    if (urlAntes === undefined) delete process.env['KEPLER_PUSH_URL_01'];
    else process.env['KEPLER_PUSH_URL_01'] = urlAntes;
  });

  it('1 · [surtidor] surte A y [checador] lo checa con Kepler sin contestar: CHECADO pendiente, Kepler en SURTIDO', async () => {
    await surtir(surtidoCon(u.surtidor), FA);
    await esperarPasadas();
    expect(await estatusEnKepler(FA)).toBe('SURTIDO');
    await odsCopiaKepler(FA);
    escritorChecado.fallas = 1;
    const ch = checado(u.checador);
    const tA = await ch.tomarSiguiente({ warehouse_id: wh });
    if (tA.estado !== 'asignado') throw new Error(`no abrió A: ${JSON.stringify(tA)}`);
    checkA = tA.pedido.id;
    await ch.escanear(checkA, { code: 'SUSC1261', cantidad: 1 });
    await ch.escanear(checkA, { code: 'SUSP1262', cantidad: 2 });
    expect((await ch.terminar(checkA, {})).diferencias).toEqual([]);
    await esperarPasadas();
    expect(await filaChecado(FA)).toMatchObject({ status: 'pendiente', attempts: 1 });
    expect(await estatusEnKepler(FA)).toBe('SURTIDO');
  });

  it('2 · [cargador] carga A y termina la carga: A NO entra al EMBARCADO (su CHECADO sigue pendiente)', async () => {
    const [v] = await comoDueno(() => trx('logistics.vehicles').insert({ tenant_id: M, plate: 'SIM126B', status: 'disponible' }).returning('id'));
    const [load] = await trx('commercial.vehicle_loads').insert({
      tenant_id: M, warehouse_id: wh, vehicle_id: v.id, vehicle_label: 'SIM126B', opened_by: u.surtidor, opened_by_name: 'SIM',
      created_by: u.surtidor, updated_by: u.surtidor,
    }).returning('id');
    const chk = await trx('commercial.order_checks').where({ id: checkA }).first('order_id', 'order_code');
    await trx('commercial.vehicle_load_orders').insert({
      tenant_id: M, load_id: load.id, check_id: checkA, order_id: chk.order_id, order_code: chk.order_code,
      assigned_by: u.surtidor, assigned_by_name: 'SIM', loaded_at: trx.fn.now(), created_by: u.surtidor, updated_by: u.surtidor,
    });
    // Lo que hace «Terminar carga» dentro de su transacción (embarque-carga.service.ts · terminar).
    await trx('commercial.vehicle_loads').where({ id: load.id }).update({
      status: 'terminada', finished_at: trx.fn.now(), finished_by: u.surtidor, finished_by_name: 'SIM', updated_by: u.surtidor,
    });
    expect(await embarcadoKepler.encolar(trx, M, load.id, u.surtidor)).toBe(0);
    expect(await filaEmbarcado(FA)).toBeUndefined();
  });

  it('3 · [surtidor] surte B: la misma vuelta escribe el CHECADO de A y lo EMBARCA, sin que nadie apriete nada', async () => {
    await surtir(surtidoCon(u.surtidor), FB);
    await esperarPasadas();
    expect(await estatusEnKepler(FB)).toBe('SURTIDO');
    expect(await filaChecado(FA)).toMatchObject({ status: 'escrito', attempts: 2 });
    expect(await filaEmbarcado(FA)).toMatchObject({ status: 'escrito', attempts: 1, shipped_by: u.surtidor });
    expect(await estatusEnKepler(FA)).toBe('EMBARCADO');
    const l = await enKepler(`SELECT c53, c54 FROM md.kdm2 WHERE c6 = ? ORDER BY c7`, [FA]);
    expect(l.every((x) => x['c54'] === x['c53'] && x['c54'] != null)).toBe(true);
  });

  it('4 · otra vuelta no duplica: una sola fila de EMBARCADO para A, y Kepler sigue EMBARCADO', async () => {
    await pasadas.correr(M, 'simulación: otra vuelta');
    await esperarPasadas();
    const n = await trx('commercial.order_ship_kepler_writes').where({ tenant_id: M, order_folio: FA }).count('* as n').first();
    expect(Number(n?.n)).toBe(1);
    expect(await estatusEnKepler(FA)).toBe('EMBARCADO');
  });
});
