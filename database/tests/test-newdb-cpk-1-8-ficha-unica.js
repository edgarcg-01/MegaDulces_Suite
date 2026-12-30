/* eslint-disable no-console */
/**
 * `[CPK.1.8.1]` La ficha única (`price_sheet`) y la regla de redondeo en la base — prueba de la migración
 * `*_cpk_1_8_1_ficha_unica`. DB-direct, todo dentro de transacciones que se revierten: cero efecto real.
 *
 *   1. La migración corre dos veces más sin fallar; el `down` regresa los tipos, los modos y el historial de antes.
 *   2. Como `app_runtime`, el tipo: entra, no convive con otro cambio activo del producto y pide siempre otra persona.
 *   3. Como `app_runtime`, la regla: el modo que sube pide su tope; el historial guarda el modo y el tope (antes de esta
 *      migración, cambiar cualquier regla tronaba: la prueba lo fija después del `down`); otro tenant no la ve ni la cambia.
 *   4. Bajar con una ficha guardada o con la regla encendida se niega.
 *
 * Cada negativa trae su control positivo (ADR-056).
 */
const fs = require('fs');
const path = require('path');
const knex = require('knex')(require('../knexfile-newdb.js').development);
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-cpk-1-8-ficha-unica');
const DIR = path.join(__dirname, '..', 'migrations-newdb');
const migracion = require(path.join(DIR, fs.readdirSync(DIR).find((f) => f.endsWith('_cpk_1_8_1_ficha_unica.js'))));

const T = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-4000-8000-0000000c0099';
const U1 = '00000000-0000-4000-8000-0000000c0001';
const U2 = '00000000-0000-4000-8000-0000000c0002';
const ROLLBACK = '__ROLLBACK__';
const C = 'commercial.product_price_changes';
const P = 'commercial.pricing_settings';
const H = 'analytics.master_data_history';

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
const def = async (q, tabla, nombre) => (await q.raw(
  `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid = ?::regclass AND conname = ?`, [tabla, nombre])).rows[0]?.def ?? '';
const vigila = async (q) => (await q.raw(
  `SELECT pg_get_triggerdef(oid) AS def FROM pg_trigger WHERE tgrelid = ?::regclass AND tgname = 'trg_master_data_history'`, [P])).rows[0]?.def ?? '';
const hayTope = async (q) => (await q.raw(
  `SELECT 1 FROM information_schema.columns WHERE table_schema = 'commercial' AND table_name = 'pricing_settings' AND column_name = 'redondeo_tope_pct'`)).rows.length === 1;
const como = (trx, tenant, quien) => trx.raw(`SELECT set_config('app.tenant_id', ?, true), set_config('app.actor', ?, true)`, [tenant, quien]);
/** La fila de reglas del tenant, apagada. En una base sin sembrar, se pone dentro de la transacción. */
const conAjustes = async (trx) => {
  await trx(P).insert({ tenant_id: T }).onConflict('tenant_id').ignore();
  await trx(P).where({ tenant_id: T }).update({ redondeo_modo: null, redondeo_tope_pct: null });
};

const ficha = (o = {}) => ({
  tenant_id: T, product_code: 'CPKFIC1', kind: 'price_sheet',
  inputs: { '01': { tramos: [] } },
  proposed: { unidades: [{ unidad: 'PZA', markup: '18.7500', niveles: [{ desde: 3, hasta: 999999, markup: '12.5000' }] }] },
  planner_version: 'cpk-armador@prueba', reason: 'ficha única de prueba', created_by: U1, ...o,
});

(async () => {
  try {
    console.log('\n1 — la migración');
    if (!(await def(knex, C, 'ppc_kind_ck')).includes('price_sheet')) {
      // La batería corre después de aplicar TODAS las migraciones: si el tipo no está, no es «sin medir», es un defecto.
      ok(false, 'ppc_kind_ck admite price_sheet: la migración está aplicada');
      return;
    }
    ok(true, 'ppc_kind_ck admite price_sheet: la migración está aplicada');
    await revertida(async (trx) => {
      await conAjustes(trx);
      ok((await error(trx, async () => { await migracion.up(trx); await migracion.up(trx); })) === null, 'corre dos veces más sin fallar (idempotente)');
      const [antes] = await trx(P).where({ tenant_id: T });
      await migracion.up(trx);
      const [despues] = await trx(P).where({ tenant_id: T });
      ok(JSON.stringify(antes) === JSON.stringify(despues) && despues.redondeo_modo === null, 'no enciende la regla ni toca la fila');
      await migracion.down(trx);
      const tipos = await def(trx, C, 'ppc_kind_ck');
      ok(!tipos.includes('price_sheet') && ['supplier_cost', 'markup', 'price', 'branch_cost', 'volume'].every((k) => tipos.includes(`'${k}'`)),
        'el down vuelve a los cinco tipos de antes');
      ok(!(await def(trx, P, 'pricing_settings_redondeo_valido')).includes('50_arriba') && !(await hayTope(trx)), 'el down quita el modo y el tope');
      const viejo = await vigila(trx);
      ok(viejo.includes(`'redondeo_modo'`) && viejo.includes(`'manual_lock'`) && !viejo.includes('redondeo_tope_pct'), 'el down deja el historial con sus seis columnas');
      ok(es(await error(trx, () => trx(P).where({ tenant_id: T }).update({ cola_max_dia: 107 })), '23502', 'pk'),
        'sin la migración, cambiar cualquier regla truena: es el defecto que arregla');
      await migracion.up(trx);
      ok((await error(trx, () => trx(P).where({ tenant_id: T }).update({ cola_max_dia: 107 }))) === null, 'CONTROL: con ella, ya se puede');
      ok((await def(trx, C, 'ppc_kind_ck')).includes('price_sheet') && await hayTope(trx), 'CONTROL: el up lo repone');
    });

    console.log('\n2 — el tipo, como app_runtime');
    await revertida(async (trx) => {
      await trx.raw('SET LOCAL ROLE app_runtime');
      await como(trx, T, U1);
      ok(es(await error(trx, () => trx(C).insert(ficha({ kind: 'ficha' }))), '23514', 'ppc_kind_ck'), '⛔ un tipo que no existe');
      for (const kind of ['supplier_cost', 'markup', 'price', 'volume'])
        ok((await error(trx, () => trx(C).insert(ficha({ kind })))) === null, `CONTROL: ${kind} sigue entrando en la base`);
      const [f] = await trx(C).insert(ficha({ evidence_url: 'cpk/lista.pdf' })).returning(['id', 'status']);
      ok(f.status === 'proposed', 'price_sheet nace propuesta');
      ok(es(await error(trx, () => trx(C).insert(ficha({ kind: 'supplier_cost' }))), '23505', 'ux_ppc_activo'),
        '⛔ otro cambio activo del mismo producto, aunque sea de otro tipo');
      ok(es(await error(trx, () => trx(C).insert(ficha({ product_code: 'CPKFIC3', branch: '05' }))), '23514', 'ppc_branch_ck'),
        '⛔ una ficha única de una sola sucursal: es de las nueve (D3)');
      const aprobar = (id, quien) => trx(C).where({ id }).update({ status: 'approved', decided_by: quien, decided_at: trx.fn.now() });
      ok(es(await error(trx, () => aprobar(f.id, U1)), '23514', 'ppc_no_autoaprobacion_ck'), '⛔ quien propone no aprueba, tampoco con documento');
      ok((await error(trx, () => aprobar(f.id, U2))) === null, 'CONTROL: la aprueba otra persona');
    });

    console.log('\n3 — la regla de redondeo, como app_runtime');
    await revertida(async (trx) => {
      await conAjustes(trx);
      await trx.raw('SET LOCAL ROLE app_runtime');
      await como(trx, T, U1);
      const poner = (o) => trx(P).where({ tenant_id: T }).update(o);
      ok(es(await error(trx, () => poner({ redondeo_modo: '50_arriba' })), '23514', 'redondeo_tope_ck'), '⛔ el modo que sube, sin tope');
      ok(es(await error(trx, () => poner({ redondeo_modo: '51_arriba', redondeo_tope_pct: 2 })), '23514', 'redondeo_valido'), '⛔ un modo que no existe');
      for (const tope of [0, -1, 101])
        ok(es(await error(trx, () => poner({ redondeo_tope_pct: tope })), '23514', 'redondeo_tope_ck'), `⛔ un tope de ${tope} %`);
      for (const modo of ['00', '50', '90', '99', null])
        ok((await error(trx, () => poner({ redondeo_modo: modo }))) === null, `CONTROL: ${modo ?? 'vacío'} sigue entrando sin tope`);

      const cuenta = async () => Number((await trx(H).where({ tabla: P }).count('* as n'))[0].n);
      const n0 = await cuenta();
      const e = await error(trx, async () => {
        const n = await poner({ redondeo_modo: '50_arriba', redondeo_tope_pct: 2 });
        if (n !== 1) throw new Error(`cambió ${n} filas`);
      });
      ok(e === null, `CONTROL: con su tope de 2 % sí se enciende${e ? ` — ${e.message}` : ''}`);
      if (e) return;
      await poner({ redondeo_modo: '50_arriba', redondeo_tope_pct: 2 });
      await poner({ redondeo_tope_pct: 3 });
      const filas = await trx(H).where({ tabla: P }).select('pk', 'diff', 'actor');
      ok((await cuenta()) === n0 + 2, 'cada cambio de la regla deja un renglón en el historial');
      ok(filas.some((r) => r.actor === U1 && r.pk === T && r.diff.redondeo_tope_pct?.antes === 2 && r.diff.redondeo_tope_pct?.despues === 3),
        'cambiar sólo el tope también queda, con el antes, el después y quién');

      await como(trx, OTRO, U2);
      ok((await trx(P).where({ tenant_id: T })).length === 0, '⛔ otro tenant no ve la regla');
      ok((await poner({ redondeo_tope_pct: 50 })) === 0, '⛔ ni la cambia');
    });

    console.log('\n4 — bajar con algo vivo');
    await revertida(async (trx) => {
      await como(trx, T, U1);
      await trx(C).insert(ficha());
      ok(es(await error(trx, () => migracion.down(trx)), '23514', 'ppc_kind_ck'), '⛔ con una ficha guardada, el down se niega');
    });
    await revertida(async (trx) => {
      await como(trx, T, U1);
      await conAjustes(trx);
      ok((await error(trx, () => migracion.down(trx))) === null, 'CONTROL: con la regla apagada, el down corre');
      await trx(P).where({ tenant_id: T }).update({ redondeo_modo: '50_arriba', redondeo_tope_pct: 2 });
      ok(es(await error(trx, () => migracion.down(trx)), '23514', 'redondeo_valido'), '⛔ con la regla encendida, el down se niega');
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
