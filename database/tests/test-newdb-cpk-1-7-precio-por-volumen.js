/* eslint-disable no-console */
/**
 * `[CPK.1.7.1]` El cambio de precio por volumen (`volume`) en la base — prueba de la migración
 * `*_cpk_1_7_1_precio_por_volumen`. DB-direct, todo dentro de transacciones que se revierten: cero efecto real.
 *
 *   1. La migración corre dos veces más sin fallar, y el `down` vuelve a los cuatro tipos (el `up` los repone).
 *   2. Como `app_runtime`:
 *      · `volume` se guarda; un tipo que no existe, no; los cuatro de R1 siguen entrando;
 *      · D19: quien propone no aprueba, tampoco con documento adjunto. CONTROL: un costo de lista con documento sí (D4);
 *      · un producto no tiene dos cambios activos, sean del tipo que sean;
 *      · «se quita» (valor vacío) cabe en las cuatro casillas de un nivel; en la ficha, en la lista o en la llave del
 *        nivel, no; NULL no es «se quita»;
 *      · con un cambio `volume` guardado, el `down` se niega: lo asentado no se borra.
 *
 * Cada negativa trae su control positivo (ADR-056).
 */
const fs = require('fs');
const path = require('path');
const knex = require('knex')(require('../knexfile-newdb.js').development);
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-cpk-1-7-precio-por-volumen');
const DIR = path.join(__dirname, '..', 'migrations-newdb');
const migracion = require(path.join(DIR, fs.readdirSync(DIR).find((f) => f.endsWith('_cpk_1_7_1_precio_por_volumen.js'))));

const T = '00000000-0000-0000-0000-00000000d01c';
const U1 = '00000000-0000-4000-8000-0000000c0001';
const U2 = '00000000-0000-4000-8000-0000000c0002';
const ROLLBACK = '__ROLLBACK__';
const C = 'commercial.product_price_changes';
const F = 'commercial.product_price_change_fields';

let pass = 0;
let fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ✓', msg); } else { fail++; console.log('  ✗', msg); } };
const revertida = (fn) => knex.transaction(async (trx) => { await fn(trx); throw new Error(ROLLBACK); })
  .catch((e) => { if (e.message !== ROLLBACK) throw e; });

/** Corre `fn` en un savepoint; devuelve el error de Postgres (o null si pasó). Siempre revierte. */
async function error(trx, fn) {
  await trx.raw('SAVEPOINT sp_cpk');
  let e = null;
  try { await fn(); } catch (x) { e = { code: x.code || null, message: String(x.message || '') }; }
  await trx.raw('ROLLBACK TO SAVEPOINT sp_cpk');
  return e;
}
const es = (e, code, texto) => !!e && e.code === code && e.message.includes(texto);
const tipos = async (q) => (await q.raw(
  `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid = ?::regclass AND conname = 'ppc_kind_ck'`, [C])).rows[0]?.def ?? '';

const cambio = (o = {}) => ({
  tenant_id: T, product_code: 'CPKVOL1', kind: 'volume',
  inputs: { '01': { tramos: [] } },
  proposed: { unidades: [{ unidad: 'PZA', niveles: [{ desde: 3, hasta: 999999, markup: '18.0000' }] }] },
  planner_version: 'cpk-armador@prueba', reason: 'precio por volumen de prueba', created_by: U1, ...o,
});

(async () => {
  try {
    console.log('\n1 — la migración');
    if (!(await tipos(knex)).includes('volume')) {
      // La batería corre después de aplicar TODAS las migraciones: si el tipo no está, no es «sin medir», es un defecto.
      ok(false, 'ppc_kind_ck admite volume: la migración está aplicada');
      return;
    }
    ok(true, 'ppc_kind_ck admite volume: la migración está aplicada');
    await revertida(async (trx) => {
      ok((await error(trx, async () => { await migracion.up(trx); await migracion.up(trx); })) === null, 'corre dos veces más sin fallar (idempotente)');
      await migracion.down(trx);
      const def = await tipos(trx);
      ok(!def.includes('volume') && ['supplier_cost', 'markup', 'price', 'branch_cost'].every((k) => def.includes(k)), 'el down vuelve a los cuatro tipos de R1');
      await migracion.up(trx);
      ok((await tipos(trx)).includes('volume'), 'CONTROL: el up lo repone');
    });

    console.log('\n2 — como app_runtime');
    await revertida(async (trx) => {
      await trx.raw('SET LOCAL ROLE app_runtime');
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true), set_config('app.actor', ?, true)`, [T, U1]);

      ok(es(await error(trx, () => trx(C).insert(cambio({ kind: 'volumen' }))), '23514', 'ppc_kind_ck'), '⛔ un tipo que no existe');
      for (const k of ['supplier_cost', 'markup', 'price'])
        ok((await error(trx, () => trx(C).insert(cambio({ kind: k })))) === null, `CONTROL: ${k} sigue entrando`);
      ok((await error(trx, () => trx(C).insert(cambio({ kind: 'branch_cost', branch: '05', evidence_url: 'cpk/acuerdo.pdf' })))) === null,
        'CONTROL: branch_cost sigue entrando');
      const [v] = await trx(C).insert(cambio({ evidence_url: 'cpk/lista.pdf' })).returning(['id', 'status']);
      ok(v.status === 'proposed', 'volume nace propuesto');
      ok(es(await error(trx, () => trx(C).insert(cambio({ kind: 'markup' }))), '23505', 'ux_ppc_activo'),
        '⛔ otro cambio activo del mismo producto, aunque sea de otro tipo');

      const aprobar = (id, quien) => trx(C).where({ id }).update({ status: 'approved', decided_by: quien, decided_at: trx.fn.now() });
      ok(es(await error(trx, () => aprobar(v.id, U1)), '23514', 'ppc_no_autoaprobacion_ck'),
        '⛔ D19: quien propone no aprueba, tampoco con documento adjunto');
      const [costo] = await trx(C).insert(cambio({ product_code: 'CPKVOL2', kind: 'supplier_cost', evidence_url: 'cpk/lista.pdf' })).returning(['id']);
      ok((await error(trx, () => aprobar(costo.id, U1))) === null, 'CONTROL: un costo de lista con documento sí se aplica solo (D4)');
      ok((await error(trx, () => aprobar(v.id, U2))) === null, 'CONTROL: lo aprueba otra persona');

      const casilla = (o = {}) => ({ tenant_id: T, change_id: v.id, server: '01', kepler_table: 'kdpv_prod_util', row_key: 'PZA|3',
        field: 'c6', old_value: '15.0000', planned_value: '', created_by: U1, ...o });
      ok((await error(trx, () => trx(F).insert(['c4', 'c5', 'c6', 'c7'].map((field) => casilla({ field }))))) === null,
        'un nivel se quita: sus cuatro casillas van vacías');
      ok(es(await error(trx, () => trx(F).insert(casilla({ field: 'c3' }))), '23514', 'ppcf_quita_ck'), '⛔ la llave del nivel no se vacía');
      ok(es(await error(trx, () => trx(F).insert(casilla({ kepler_table: 'kdii', row_key: '', field: 'c90' }))), '23514', 'ppcf_quita_ck'),
        '⛔ el precio de la ficha no se vacía');
      ok(es(await error(trx, () => trx(F).insert(casilla({ kepler_table: 'kdpv_prov_prod', row_key: '00010', field: 'c4' }))), '23514', 'ppcf_quita_ck'),
        '⛔ el costo de la lista tampoco');
      ok((await error(trx, () => trx(F).insert(casilla({ kepler_table: 'kdii', row_key: '', field: 'c90', planned_value: '0' })))) === null,
        'CONTROL: esa misma casilla con un valor sí entra');
      ok(((await error(trx, () => trx(F).insert(casilla({ planned_value: null })))) || {}).code === '23502', '⛔ NULL no es «se quita»');
    });

    console.log('\n3 — bajar con un cambio guardado');
    await revertida(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true), set_config('app.actor', ?, true)`, [T, U1]);
      await trx(C).insert(cambio());
      ok(es(await error(trx, () => migracion.down(trx)), '23514', 'ppc_kind_ck'), '⛔ el down se niega: lo asentado no se borra');
    });
  } catch (e) {
    fail++;
    console.log('  ✗ error inesperado:', e.message);
  } finally {
    console.log(`\n${pass} ✓ · ${fail} ✗`);
    await knex.destroy();
    process.exitCode = fail ? 1 : 0;
  }
})();
