/* eslint-disable no-console */
/**
 * `[CPK.1.9.1]` El mínimo entre unidades (`min_unit_gap_pct`) — prueba de la migración `*_cpk_1_9_1_minimo_entre_unidades`.
 * DB-direct, todo dentro de transacciones que se revierten: cero efecto real.
 *
 *   1. Corre dos veces más sin fallar, no enciende la regla ni toca la fila; el `down` quita la columna y deja el historial de antes.
 *   2. Como `app_runtime`: los valores que no caben, los que sí, el historial, y que otro tenant no la ve ni la cambia.
 *   3. Bajar con la regla encendida se niega; subir sin `[CPK.1.8.1]`, también.
 *
 * Cada negativa trae su control positivo (ADR-056).
 */
const fs = require('fs');
const path = require('path');
const knex = require('knex')(require('../knexfile-newdb.js').development);
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-cpk-1-9-minimo-entre-unidades');
const DIR = path.join(__dirname, '..', 'migrations-newdb');
const migracion = require(path.join(DIR, fs.readdirSync(DIR).find((f) => f.endsWith('_cpk_1_9_1_minimo_entre_unidades.js'))));

const T = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-4000-8000-0000000c0099';
const U1 = '00000000-0000-4000-8000-0000000c0001';
const U2 = '00000000-0000-4000-8000-0000000c0002';
const ROLLBACK = '__ROLLBACK__';
const P = 'commercial.pricing_settings';
const H = 'analytics.master_data_history';
const COL = 'min_unit_gap_pct';

let pass = 0;
let fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ✓', msg); } else { fail++; console.log('  ✗', msg); } };
const revertida = (fn) => knex.transaction(async (trx) => { await fn(trx); throw new Error(ROLLBACK); })
  .catch((e) => { if (e.message !== ROLLBACK) throw e; });

/** Corre `fn` en un savepoint; devuelve el error (o null si pasó). Siempre revierte. */
async function error(trx, fn) {
  await trx.raw('SAVEPOINT sp_cpk');
  let e = null;
  try { await fn(); } catch (x) { e = { code: x.code || null, message: String(x.message || '') }; }
  await trx.raw('ROLLBACK TO SAVEPOINT sp_cpk');
  return e;
}
const es = (e, code, texto) => !!e && e.code === code && e.message.includes(texto);
const hay = async (q) => (await q.raw(
  `SELECT 1 FROM information_schema.columns WHERE table_schema = 'commercial' AND table_name = 'pricing_settings' AND column_name = ?`, [COL])).rows.length === 1;
const vigila = async (q) => (await q.raw(
  `SELECT pg_get_triggerdef(oid) AS def FROM pg_trigger WHERE tgrelid = ?::regclass AND tgname = 'trg_master_data_history'`, [P])).rows[0]?.def ?? '';
const SIETE = ['cola_max_dia', 'escalon_minimo_pct', 'tope_cambio_pct', 'frecuencia_max_anual', 'redondeo_modo', 'manual_lock', 'redondeo_tope_pct'];
const como = (trx, tenant, quien) => trx.raw(`SELECT set_config('app.tenant_id', ?, true), set_config('app.actor', ?, true)`, [tenant, quien]);
/** La fila de reglas del tenant, con el mínimo apagado. En una base sin sembrar, se pone dentro de la transacción. */
const conAjustes = async (trx) => {
  await trx(P).insert({ tenant_id: T }).onConflict('tenant_id').ignore();
  await trx(P).where({ tenant_id: T }).update({ [COL]: null });
};

(async () => {
  try {
    console.log('\n1 — la migración');
    // La batería corre después de aplicar TODAS las migraciones: si la columna no está, no es «sin medir», es un defecto.
    const puesta = await hay(knex);
    ok(puesta, `${COL} existe: la migración está aplicada`);
    if (!puesta) return;
    await revertida(async (trx) => {
      await conAjustes(trx);
      const [antes] = await trx(P).where({ tenant_id: T });
      ok((await error(trx, async () => { await migracion.up(trx); await migracion.up(trx); })) === null, 'corre dos veces más sin fallar (idempotente)');
      await migracion.up(trx);
      const [despues] = await trx(P).where({ tenant_id: T });
      ok(JSON.stringify(antes) === JSON.stringify(despues) && despues[COL] === null, 'no enciende la regla ni toca la fila');
      await migracion.down(trx);
      const viejo = await vigila(trx);
      ok(!(await hay(trx)) && SIETE.every((c) => viejo.includes(`'${c}'`)) && !viejo.includes(COL), 'el down quita la columna y deja el historial con sus siete de antes');
      ok((await error(trx, () => trx(P).where({ tenant_id: T }).update({ cola_max_dia: 107 }))) === null, 'CONTROL: sin ella, las otras reglas se siguen pudiendo cambiar');
      await migracion.up(trx);
      const nuevo = await vigila(trx);
      ok((await hay(trx)) && [...SIETE, COL].every((c) => nuevo.includes(`'${c}'`)), 'CONTROL: el up la repone, con las ocho en el historial');
    });

    console.log('\n2 — la regla, como app_runtime');
    await revertida(async (trx) => {
      await conAjustes(trx);
      await trx.raw('SET LOCAL ROLE app_runtime');
      await como(trx, T, U1);
      const poner = (o) => trx(P).where({ tenant_id: T }).update(o);
      for (const v of [0, -0.5, 100.001])
        ok(es(await error(trx, () => poner({ [COL]: v })), '23514', 'min_unit_gap_ck'), `⛔ un mínimo de ${v} %`);
      for (const v of [0.001, 0.5, 100, null])
        ok((await error(trx, async () => { if ((await poner({ [COL]: v })) !== 1) throw new Error('no cambió la fila'); })) === null, `CONTROL: ${v ?? 'vacío'} sí cabe`);

      const n0 = (await trx(H).where({ tabla: P }).select('id')).length;
      await poner({ [COL]: 0.5 });
      await poner({ [COL]: 0.75 });
      const filas = await trx(H).where({ tabla: P }).select('pk', 'diff', 'actor');
      ok(filas.length === n0 + 2, 'cada cambio deja un renglón en el historial');
      ok(filas.some((r) => r.actor === U1 && r.pk === T && r.diff[COL]?.antes === 0.5 && r.diff[COL]?.despues === 0.75),
        'con el antes, el después y quién');

      await como(trx, OTRO, U2);
      ok((await trx(P).where({ tenant_id: T })).length === 0, '⛔ otro tenant no ve la regla');
      ok((await poner({ [COL]: 5 })) === 0, '⛔ ni la cambia');
      await como(trx, T, U1);
      ok(Number((await trx(P).where({ tenant_id: T }).first(COL))[COL]) === 0.75, 'CONTROL: el suyo la ve como la dejó');
    });

    console.log('\n3 — bajar con la regla viva, y subir sin su base');
    await revertida(async (trx) => {
      await como(trx, T, U1);
      await conAjustes(trx);
      ok((await error(trx, () => migracion.down(trx))) === null, 'CONTROL: apagada, el down corre');
      await trx(P).where({ tenant_id: T }).update({ [COL]: 0.5 });
      ok((await error(trx, () => migracion.down(trx)))?.message.includes('está encendida'), '⛔ encendida, el down se niega');
      await trx(P).where({ tenant_id: T }).update({ [COL]: null });
      ok((await error(trx, async () => {
        await trx.raw(`ALTER TABLE ${P} DROP COLUMN redondeo_tope_pct`);
        await migracion.up(trx);
      }))?.message.includes('se aplica primero 20261230005057'), '⛔ sin [CPK.1.8.1], el up se niega y dice cuál falta');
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
