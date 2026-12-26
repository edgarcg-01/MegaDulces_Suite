/* eslint-disable no-console */
/**
 * `[CPK.1.1]` El cambio de costo o precio de un producto, propuesto y decidido en la Suite — prueba de base de la
 * migración `20261220214656_cpk_1_1_propuesta_de_costo_y_precio`. DB-direct, todo dentro de transacciones que se
 * revierten: cero efecto real.
 *
 *   1. Schema: las dos tablas con RLS FORZADO, sin DELETE para app_runtime, la máquina `product_price_change` en el
 *      mapa compartido con su disparador; la migración corre dos veces más sin fallar (idempotente).
 *   2. Como `app_runtime`, con el tenant y el actor puestos:
 *      · el cambio nace `proposed` y el nacimiento queda en el rastro, en el mapa y con su autor;
 *      · una sola operación activa por producto; cerrada la anterior, se admite otra;
 *      · quien propone no decide; aprobar exige quién y cuándo; rechazar exige nota;
 *      · lo propuesto no se edita (inputs, motivo, producto); el estado sí cambia;
 *      · de `approved` no se regresa a `proposed` (fuera del mapa: lo rechaza la base);
 *      · `captured` exige cuándo y la comparación;
 *      · el costo de una sola sucursal exige su lista o acuerdo, y la sucursal sólo va en ese tipo;
 *      · el registro va casilla × servidor (también `SC`), no se duplica, su plan no se edita, «igual» exige
 *        cuándo se vio, y no cuelga de un cambio de otro tenant;
 *      · app_runtime no borra nada; otro tenant no ve ni escribe.
 *
 * Cada negativa trae su control positivo: «un gate sin prueba negativa es una intención» (ADR-056). La misma
 * batería, contra una copia mutada de la migración (sin la autoaprobación ni la inmutabilidad), dio 4 rojos el
 * 2026-12-20 en Postgres local.
 */
const knex = require('knex')(require('../knexfile-newdb.js').development);
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-cpk-1-1-propuesta-de-precio');
const migracion = require('../migrations-newdb/20261220214656_cpk_1_1_propuesta_de_costo_y_precio.js');

const T = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000000ab';
const U1 = '00000000-0000-4000-8000-0000000c0001';
const U2 = '00000000-0000-4000-8000-0000000c0002';
const ROLLBACK = '__ROLLBACK__';
const C = 'commercial.product_price_changes';
const F = 'commercial.product_price_change_fields';

let pass = 0;
let fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ✓', msg); } else { fail++; console.log('  ✗', msg); } };

/** Corre `fn` en un savepoint; devuelve `{ code, message }` del error de Postgres (o null si pasó). Siempre revierte. */
async function error(trx, fn) {
  await trx.raw('SAVEPOINT sp_cpk');
  let e = null;
  try { await fn(); } catch (x) { e = { code: x.code || null, message: String(x.message || '') }; }
  await trx.raw('ROLLBACK TO SAVEPOINT sp_cpk');
  return e;
}
const es = (e, code, texto) => !!e && e.code === code && (!texto || e.message.includes(texto));

const cambio = (o = {}) => ({
  tenant_id: T, product_code: 'CPKPRUEBA1', kind: 'supplier_cost',
  inputs: { '01': { c77: '10.00', leido: '2026-12-20T12:00:00-06:00' } },
  proposed: { cost: { amount: '11.00', base: 'sin impuestos' } },
  planner_version: 'cpk-armador@prueba', reason: 'lista nueva del proveedor', created_by: U1, ...o,
});

(async () => {
  try {
    console.log('\n1 — schema e idempotencia');
    const r = await knex.raw(
      `SELECT c.relname, c.relrowsecurity rls, c.relforcerowsecurity frz,
              has_table_privilege('app_runtime', c.oid, 'DELETE') borra
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'commercial' AND c.relname IN ('product_price_changes', 'product_price_change_fields')`,
    );
    if (r.rows.length !== 2) {
      console.log('  NO MEDIDO: falta la migración 20261220214656 en esta base');
      process.exitCode = 0;
      return;
    }
    ok(r.rows.every((x) => x.rls && x.frz), 'las dos tablas con RLS activo y FORZADO');
    ok(r.rows.every((x) => !x.borra), 'app_runtime no tiene DELETE en ninguna');
    const mapa = await knex('analytics.state_machine_transitions')
      .where({ tenant_id: T, machine: 'product_price_change' }).count('* as n').first();
    ok(Number(mapa.n) === 8, `la máquina product_price_change está en el mapa del tenant (${mapa.n} de 8 transiciones)`);
    const trg = await knex.raw(`SELECT count(*)::int n FROM pg_trigger WHERE tgrelid = ?::regclass AND NOT tgisinternal`, [C]);
    ok(trg.rows[0].n === 2, `el cambio tiene sus dos disparadores, rastro e inmutable (${trg.rows[0].n})`);
    const otraVez = await knex.transaction(async (trx) => {
      let err = null;
      try { await migracion.up(trx); await migracion.up(trx); } catch (e) { err = e.message; }
      throw new Error(`${ROLLBACK}${err ?? ''}`);
    }).catch((e) => (e.message.startsWith(ROLLBACK) ? e.message.slice(ROLLBACK.length) || null : e.message));
    ok(otraVez === null, `la migración corre dos veces más sin fallar (idempotente)${otraVez ? ` — ${otraVez}` : ''}`);

    console.log('\n2 — como app_runtime');
    await knex.transaction(async (trx) => {
      await trx.raw('SET LOCAL ROLE app_runtime');
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true), set_config('app.actor', ?, true)`, [T, U1]);
      const actor = (u) => trx.raw(`SELECT set_config('app.actor', ?, true)`, [u || '']);

      // ── el cambio ──
      const [c1] = await trx(C).insert(cambio()).returning(['id', 'number', 'status']);
      ok(c1.status === 'proposed' && Number(c1.number) >= 1, `nace propuesto, con su número (${c1.number})`);
      const nac = await trx('analytics.state_transitions').where({ entity_id: c1.id }).first();
      ok(!!nac && nac.machine === 'product_price_change' && nac.in_map === true && nac.actor === U1 && nac.from_status === null,
        'el nacimiento queda en el rastro, dentro del mapa y con su autor');
      ok(es(await error(trx, () => trx(C).insert(cambio())), '23505', 'ux_ppc_activo'), '⛔ una segunda operación activa del mismo producto → único');
      ok(es(await error(trx, () => trx(C).where({ id: c1.id }).update({ status: 'approved', decided_by: U1, decided_at: trx.fn.now() })),
        '23514', 'ppc_no_autoaprobacion_ck'), '⛔ quien propone no aprueba');
      ok(es(await error(trx, () => trx(C).where({ id: c1.id }).update({ status: 'approved' })), '23514', 'ppc_decision_ck'),
        '⛔ aprobar sin quién ni cuándo → CHECK');
      ok(es(await error(trx, () => trx(C).where({ id: c1.id }).update({ inputs: { '01': { c77: '9.00' } } })), '23514', 'no se edita'),
        '⛔ lo que leyó la propuesta no se edita');
      ok(es(await error(trx, () => trx(C).where({ id: c1.id }).update({ reason: 'otro motivo' })), '23514', 'no se edita'),
        '⛔ el motivo tampoco');
      await actor(U2);
      ok((await error(trx, () => trx(C).where({ id: c1.id }).update({ status: 'approved', decided_by: U2, decided_at: trx.fn.now(), updated_by: U2 }))) === null,
        'CONTROL: aprueba otra persona');
      await trx(C).where({ id: c1.id }).update({ status: 'approved', decided_by: U2, decided_at: trx.fn.now(), updated_by: U2 });
      const apr = await trx('analytics.state_transitions').where({ entity_id: c1.id, to_status: 'approved' }).first();
      ok(!!apr && apr.actor === U2 && apr.from_status === 'proposed', 'la aprobación queda en el rastro con quien aprobó');
      ok(es(await error(trx, () => trx(C).where({ id: c1.id }).update({ status: 'proposed' })), '23514', 'FUERA_DEL_MAPA'),
        '⛔ aprobada no regresa a propuesta (fuera del mapa)');
      ok(es(await error(trx, () => trx(C).where({ id: c1.id }).update({ status: 'captured' })), '23514', 'ppc_captured_ck'),
        '⛔ capturada sin cuándo ni comparación → CHECK');
      await actor(null);
      await trx(C).where({ id: c1.id }).update({ status: 'captured', captured_at: trx.fn.now(), match: 'match' });
      ok((await trx(C).where({ id: c1.id }).first()).status === 'captured', 'CONTROL: capturada con su comparación');
      await actor(U1);
      const [c2] = await trx(C).insert(cambio()).returning(['id']);
      ok(!!c2, 'CONTROL: cerrada la anterior, el producto admite otra propuesta');
      ok(es(await error(trx, () => trx(C).where({ id: c2.id }).update({ status: 'rejected', decided_by: U2, decided_at: trx.fn.now() })),
        '23514', 'ppc_rechazo_ck'), '⛔ rechazar sin nota → CHECK');
      ok(es(await error(trx, () => trx(C).insert(cambio({ product_code: 'CPKPRUEBA2', kind: 'branch_cost', branch: '05' }))),
        '23514', 'ppc_evidence_ck'), '⛔ costo de una sucursal sin su lista o acuerdo');
      ok(es(await error(trx, () => trx(C).insert(cambio({ product_code: 'CPKPRUEBA3', branch: '05' }))), '23514', 'ppc_branch_ck'),
        '⛔ sucursal en un cambio de red');
      ok((await error(trx, () => trx(C).insert(cambio({ product_code: 'CPKPRUEBA4', kind: 'branch_cost', branch: '05', evidence_url: 'archivo://acuerdo.pdf' })))) === null,
        'CONTROL: costo de una sucursal con su acuerdo');
      ok(es(await error(trx, () => trx(C).where({ id: c2.id }).del()), '42501'), '⛔ app_runtime no borra un cambio');

      // ── el registro, casilla × servidor ──
      const casilla = (o = {}) => ({ tenant_id: T, change_id: c2.id, server: '01', kepler_table: 'kdii', field: 'c77',
        old_value: '10.00', planned_value: '11.00', created_by: U1, ...o });
      await trx(F).insert([casilla(), casilla({ server: 'SC' })]);
      ok(true, 'CONTROL: el plan entra casilla × servidor, también el Concentrador');
      ok(es(await error(trx, () => trx(F).insert(casilla())), '23505', 'ux_ppcf_casilla'), '⛔ repetir el plan no duplica');
      ok(es(await error(trx, () => trx(F).where({ change_id: c2.id, server: '01' }).update({ planned_value: '12.00' })), '23514', 'no se edita'),
        '⛔ el plan no se edita');
      ok(es(await error(trx, () => trx(F).where({ change_id: c2.id, server: '01' }).update({ result: 'equal' })), '23514', 'ppcf_observed_ck'),
        '⛔ «igual» sin cuándo se vio → CHECK');
      await trx(F).where({ change_id: c2.id, server: '01' }).update({ observed_value: '11.00', observed_at: trx.fn.now(), result: 'equal' });
      ok((await trx(F).where({ change_id: c2.id, server: '01' }).first()).result === 'equal', 'CONTROL: lo que dejó el Concentrador se anota');
      ok(es(await error(trx, () => trx(F).insert(casilla({ server: '1' }))), '23514', 'ppcf_server_ck'), '⛔ servidor mal formado');
      ok(es(await error(trx, () => trx(F).insert(casilla({ kepler_table: 'kdud' }))), '23514', 'ppcf_table_ck'), '⛔ una tabla de Kepler que no es de precios');
      ok(es(await error(trx, () => trx(F).where({ change_id: c2.id }).del()), '42501'), '⛔ app_runtime no borra el registro');

      // ── tenant (ley 8) ──
      const mios = await trx(C).count('* as n').first();
      ok(Number(mios.n) === 2, `CONTROL: el propio tenant ve los suyos, los dos que quedaron (${mios.n})`);
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [OTRO]);
      ok(Number((await trx(C).count('* as n').first()).n) === 0, 'otro tenant no ve ningún cambio');
      ok(Number((await trx(F).count('* as n').first()).n) === 0, 'ni el registro');
      ok(es(await error(trx, () => trx(C).insert(cambio({ product_code: 'CPKPRUEBA5' }))), '42501', 'row-level security'),
        '⛔ no se escribe con el tenant de otro');
      throw new Error(ROLLBACK);
    }).catch((e) => { if (e.message !== ROLLBACK) throw e; });

    console.log('\n3 — la llave compuesta (como dueño de la tabla, sin RLS)');
    await knex.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true), set_config('app.actor', ?, true)`, [T, U1]);
      const [c] = await trx(C).insert(cambio({ product_code: 'CPKPRUEBA6' })).returning(['id']);
      ok(es(await error(trx, () => trx(F).insert({ tenant_id: OTRO, change_id: c.id, server: '02', kepler_table: 'kdii', field: 'c77',
        planned_value: '1', created_by: U1 })), '23503', 'ppcf_change_fk'), '⛔ el registro no cuelga de un cambio de otro tenant');
      throw new Error(ROLLBACK);
    }).catch((e) => { if (e.message !== ROLLBACK) throw e; });
  } catch (e) {
    fail++;
    console.log('  ✗ error inesperado:', e.message);
  } finally {
    console.log(`\n${pass} ✓ · ${fail} ✗`);
    await knex.destroy();
    process.exitCode = fail ? 1 : 0;
  }
})();
