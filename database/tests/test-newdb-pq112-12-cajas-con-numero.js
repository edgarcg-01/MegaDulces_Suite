/* eslint-disable no-console */
/**
 * `[PQ.112.12]` La caja tiene número — prueba de base de la migración `20261215123608_pq112_12_cajas_con_numero`.
 * DB-direct, todo dentro de transacciones que se revierten: cero efecto real.
 *
 *   1. Schema: las tres tablas con RLS FORZADO y su política; la migración corre otra vez sin fallar (idempotente).
 *   2. Siembra: el cartel del andén, 12 meses con 4 colores que se repiten cada 4 (si el tenant existe en el destino).
 *   3. Como `app_runtime`, con el tenant puesto:
 *      · la caja recibe un número del rango 4000000001–4999999999; fuera del rango → CHECK; repetido → único;
 *      · la caducidad SÍ se corrige; el SKU y el número NO (42501); la caja NO se borra (42501);
 *      · anular sin motivo → CHECK; con quién, cuándo y por qué SÍ;
 *      · los eventos se agregan y no se editan ni se borran; los colores no los escribe la app;
 *      · otro tenant no ve las cajas ni puede escribir en nombre de éste.
 *
 * Cada negativa trae su control positivo: «un gate sin prueba negativa es una intención» (ADR-056).
 */
const knex = require('knex')(require('../knexfile-newdb.js').development);
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-pq112-12-cajas-con-numero');
const migracion = require('../migrations-newdb/20261215123608_pq112_12_cajas_con_numero.js');

const T = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000000ab';
const ROLLBACK = '__ROLLBACK__';

let pass = 0;
let fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ✓', msg); } else { fail++; console.log('  ✗', msg); } };

/** Corre `fn` dentro de un savepoint y devuelve el código de error de Postgres (o null si pasó). Siempre revierte. */
async function codigo(trx, fn) {
  await trx.raw('SAVEPOINT sp_cajas');
  let code = null;
  try { await fn(); } catch (e) { code = e.code || e.message; }
  await trx.raw('ROLLBACK TO SAVEPOINT sp_cajas');
  return code;
}

const caja = (o = {}) => ({
  tenant_id: T, sucursal: '00', sku: 'C70106', nombre: 'Prueba PQ.112.12', unidad: 'CJA', unidad_base: 'PZA',
  uxc: 40, consecutivo: 1, caducidad: '2027-08-31', dia_recepcion: '2026-12-15', color_rollo: 'amarillo',
  oc_folio: 'X-A-35 0000001', created_by: 'prueba', ...o,
});

(async () => {
  try {
    console.log('\n1 — schema e idempotencia');
    const r = await knex.raw(
      `SELECT c.relname, c.relrowsecurity rls, c.relforcerowsecurity frz,
              EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'commercial' AND p.tablename = c.relname
                                                    AND p.policyname = 'tenant_isolation') pol
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'commercial' AND c.relname IN ('receiving_boxes', 'receiving_box_events', 'label_roll_colors')`,
    );
    ok(r.rows.length === 3, 'las tres tablas existen');
    ok(r.rows.length === 3 && r.rows.every((x) => x.rls && x.frz && x.pol), 'las tres con RLS activo, FORZADO y política tenant_isolation');
    const otraVez = await knex.transaction(async (trx) => {
      let err = null;
      try { await migracion.up(trx); await migracion.up(trx); } catch (e) { err = e.message; }
      throw new Error(`${ROLLBACK}${err ?? ''}`);
    }).catch((e) => (e.message.startsWith(ROLLBACK) ? e.message.slice(ROLLBACK.length) || null : e.message));
    ok(otraVez === null, `la migración corre dos veces más sin fallar (idempotente)${otraVez ? ` — ${otraVez}` : ''}`);

    console.log('\n2 — siembra del cartel');
    const tenant = await knex('public.tenants').where({ id: T }).first('id').catch(() => null);
    if (!tenant) {
      console.log('  ⓘ NO MEDIDO: el tenant mega_dulces no existe en este destino; la siembra no tenía a quién');
    } else {
      const colores = await knex('commercial.label_roll_colors').where({ tenant_id: T }).whereNull('vigente_hasta').orderBy('mes');
      ok(colores.length === 12, '12 meses sembrados');
      const porMes = Object.fromEntries(colores.map((c) => [c.mes, c.color]));
      ok(porMes[12] === 'amarillo' && porMes[1] === 'verde' && porMes[2] === 'rosa' && porMes[3] === 'gris',
        'diciembre amarillo, enero verde, febrero rosa, marzo gris (el cartel del andén)');
      ok(colores.every((c) => c.color === porMes[((c.mes - 1) % 4) + 1]), 'los 4 colores se repiten cada 4 meses');
    }

    console.log('\n3 — como app_runtime');
    await knex.transaction(async (trx) => {
      await trx.raw('SET LOCAL ROLE app_runtime');
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
      const B = 'commercial.receiving_boxes';

      const [c1] = await trx(B).insert(caja()).returning(['id', 'numero', 'estado']);
      const n = Number(c1.numero);
      ok(n >= 4000000001 && n <= 4999999999, `⭐ la caja recibe su número del rango (${n})`);
      ok(String(n).length === 10 && String(n)[0] === '4', 'son 10 dígitos y empieza con 4');
      ok(c1.estado === 'vigente', 'nace vigente');
      const [c2] = await trx(B).insert(caja({ consecutivo: 2 })).returning('numero');
      ok(Number(c2.numero) > n, 'la siguiente caja recibe otro número, mayor');

      ok((await codigo(trx, () => trx(B).insert(caja({ numero: 3999999999 })))) === '23514', '⛔ un número debajo del rango → CHECK');
      ok((await codigo(trx, () => trx(B).insert(caja({ numero: 5000000000 })))) === '23514', '⛔ un número arriba del rango → CHECK');
      ok((await codigo(trx, () => trx(B).insert(caja({ numero: 4999999998 })))) === null, 'CONTROL: un número dentro del rango SÍ entra');
      ok((await codigo(trx, () => trx(B).insert(caja({ numero: n })))) === '23505', '⛔ el número no se repite');
      ok((await codigo(trx, () => trx(B).insert(caja({ uxc: 0 })))) === '23514', '⛔ cero piezas por caja → CHECK');

      ok((await codigo(trx, () => trx(B).where({ id: c1.id }).update({ caducidad: '2027-11-30', updated_by: 'prueba' }))) === null,
        'CONTROL: la caducidad SÍ se corrige');
      ok((await codigo(trx, () => trx(B).where({ id: c1.id }).update({ sku: 'OTRO' }))) === '42501', '⛔ el SKU NO se cambia (queda como se imprimió)');
      ok((await codigo(trx, () => trx(B).where({ id: c1.id }).update({ numero: 4000000002 }))) === '42501', '⛔ el número NO se cambia');
      ok((await codigo(trx, () => trx(B).where({ id: c1.id }).del())) === '42501', '⛔ la caja NO se borra: se anula');

      ok((await codigo(trx, () => trx(B).where({ id: c1.id }).update({ estado: 'anulada' }))) === '23514', '⛔ anular sin quién, cuándo ni por qué → CHECK');
      ok((await codigo(trx, () => trx(B).where({ id: c1.id }).update({ estado: 'anulada', anulada_at: trx.fn.now(), anulada_by: 'prueba', anulada_motivo: '  ' }))) === '23514',
        '⛔ anular con motivo en blanco → CHECK');
      ok((await codigo(trx, () => trx(B).where({ id: c1.id }).update({ estado: 'anulada', anulada_at: trx.fn.now(), anulada_by: 'prueba', anulada_motivo: 'etiqueta dañada' }))) === null,
        'CONTROL: anular con quién, cuándo y por qué SÍ');

      const E = 'commercial.receiving_box_events';
      const [ev] = await trx(E).insert({ tenant_id: T, box_id: c1.id, evento: 'impresa', created_by: 'prueba' }).returning('id');
      ok(Boolean(ev?.id), 'CONTROL: el evento se agrega');
      ok((await codigo(trx, () => trx(E).where({ id: ev.id }).update({ evento: 'reimpresa' }))) === '42501', '⛔ el evento NO se edita');
      ok((await codigo(trx, () => trx(E).where({ id: ev.id }).del())) === '42501', '⛔ el evento NO se borra');
      ok((await codigo(trx, () => trx(E).insert({ tenant_id: T, box_id: c1.id, evento: 'otra_cosa' }))) === '23514', '⛔ un evento fuera del catálogo → CHECK');

      const C = 'commercial.label_roll_colors';
      ok((await codigo(trx, () => trx(C).select('id').limit(1))) === null, 'CONTROL: la app SÍ lee los colores');
      ok((await codigo(trx, () => trx(C).insert({ tenant_id: T, mes: 1, color: 'azul', hex: '#0000FF', vigente_desde: '2027-01-01', dueno: 'x', origen: 'x' }))) === '42501',
        '⛔ la app NO escribe colores: la regla tiene dueño (almacén)');

      ok((await codigo(trx, () => trx(B).insert(caja({ tenant_id: OTRO })))) !== null, '⛔ no escribe una caja en nombre de otro tenant (RLS WITH CHECK)');
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [OTRO]);
      const ajenas = await trx(B).count({ n: '*' }).first();
      ok(Number(ajenas.n) === 0, '⛔ con otro tenant puesto, las cajas de éste no se ven');
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
      const propias = await trx(B).count({ n: '*' }).first();
      ok(Number(propias.n) >= 2, 'CONTROL: con su tenant, sí se ven');

      await trx.raw('RESET ROLE');
      throw new Error(ROLLBACK);
    }).catch((e) => { if (e.message !== ROLLBACK) throw e; });
  } catch (e) {
    fail++;
    console.log('\n  ✗ EXCEPCIÓN:', e.message);
  } finally {
    await knex.destroy();
    console.log(`\n${pass} ✓ / ${fail} ✗`);
    process.exit(fail ? 1 : 0);
  }
})();
