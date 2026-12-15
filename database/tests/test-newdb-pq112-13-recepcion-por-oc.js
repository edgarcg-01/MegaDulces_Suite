/* eslint-disable no-console */
/**
 * `[PQ.112.13]` Recibir contra la OC, en sombra — prueba de base de la migración `20261215170923_pq112_13_recepcion_por_oc`.
 * DB-direct, todo dentro de transacciones que se revierten: cero efecto real.
 *
 *   1. Schema: las dos tablas con RLS FORZADO y su política, la columna `scan_line_id`; la migración corre otra vez
 *      sin fallar (idempotente).
 *   2. Como `app_runtime`, con el tenant puesto:
 *      · lo recibido de un producto entra con sus kilos con decimal; cero kilos o sueltas negativas → CHECK;
 *      · repetir la llave del envío → único (no duplica);
 *      · la línea no se edita (SKU, kilos) ni se borra: se anula con quién, cuándo y por qué;
 *      · la caja se liga a su línea al insertarse y la liga no se cambia después;
 *      · un código vive ligado a UN producto por sucursal; rechazado, se puede ligar otra vez;
 *      · confirmar sin quién → CHECK; rechazar sin motivo → CHECK; el código y el SKU de la liga no se cambian;
 *      · otro tenant no ve nada de esto.
 *
 * Cada negativa trae su control positivo: «un gate sin prueba negativa es una intención» (ADR-056).
 */
const knex = require('knex')(require('../knexfile-newdb.js').development);
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-pq112-13-recepcion-por-oc');
const migracion = require('../migrations-newdb/20261215170923_pq112_13_recepcion_por_oc.js');

const T = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000000ab';
const ROLLBACK = '__ROLLBACK__';

let pass = 0;
let fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ✓', msg); } else { fail++; console.log('  ✗', msg); } };

/** Corre `fn` dentro de un savepoint y devuelve el código de error de Postgres (o null si pasó). Siempre revierte. */
async function codigo(trx, fn) {
  await trx.raw('SAVEPOINT sp_oc');
  let code = null;
  try { await fn(); } catch (e) { code = e.code || e.message; }
  await trx.raw('ROLLBACK TO SAVEPOINT sp_oc');
  return code;
}

let llave = 0;
const uuidDe = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const linea = (o = {}) => ({
  tenant_id: T, sucursal: '00', oc_folio: 'X-A-35 0000001', sku: 'C70106', nombre: 'Prueba PQ.112.13',
  unidad_base: 'PZA', codigo_escaneado: '7501234567890', request_key: uuidDe(++llave), dia_recepcion: '2026-12-15',
  created_by: 'prueba', ...o,
});
const caja = (o = {}) => ({
  tenant_id: T, sucursal: '00', sku: 'C70106', nombre: 'Prueba PQ.112.13', unidad: 'CJA', unidad_base: 'PZA',
  uxc: 40, consecutivo: 1, caducidad: '2027-08-31', dia_recepcion: '2026-12-15', color_rollo: 'amarillo',
  oc_folio: 'X-A-35 0000001', created_by: 'prueba', ...o,
});
const liga = (o = {}) => ({
  tenant_id: T, sucursal: '00', barcode: '17501234567897', sku: 'C70106', oc_folio: 'X-A-35 0000001', ligado_by: 'prueba', ...o,
});

(async () => {
  try {
    console.log('\n1 — schema e idempotencia');
    const r = await knex.raw(
      `SELECT c.relname, c.relrowsecurity rls, c.relforcerowsecurity frz,
              EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'commercial' AND p.tablename = c.relname
                                                    AND p.policyname = 'tenant_isolation') pol
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'commercial' AND c.relname IN ('receiving_scan_lines', 'receiving_barcode_links')`,
    );
    ok(r.rows.length === 2, 'las dos tablas existen');
    ok(r.rows.length === 2 && r.rows.every((x) => x.rls && x.frz && x.pol), 'las dos con RLS activo, FORZADO y política tenant_isolation');
    ok(await knex.schema.withSchema('commercial').hasColumn('receiving_boxes', 'scan_line_id'), 'receiving_boxes.scan_line_id existe');
    const otraVez = await knex.transaction(async (trx) => {
      let err = null;
      try { await migracion.up(trx); await migracion.up(trx); } catch (e) { err = e.message; }
      throw new Error(`${ROLLBACK}${err ?? ''}`);
    }).catch((e) => (e.message.startsWith(ROLLBACK) ? e.message.slice(ROLLBACK.length) || null : e.message));
    ok(otraVez === null, `la migración corre dos veces más sin fallar (idempotente)${otraVez ? ` — ${otraVez}` : ''}`);

    console.log('\n2 — como app_runtime');
    await knex.transaction(async (trx) => {
      await trx.raw('SET LOCAL ROLE app_runtime');
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
      const L = 'commercial.receiving_scan_lines';
      const B = 'commercial.receiving_boxes';
      const K = 'commercial.receiving_barcode_links';

      // ── lo recibido de un producto ──
      const [l1] = await trx(L).insert(linea({ kilos: '12.5', unidad_base: 'KG', sueltas: '0' })).returning(['id', 'kilos', 'estado', 'fuera_de_oc']);
      ok(Number(l1.kilos) === 12.5, `⭐ los kilos guardan su decimal (12.5 → ${l1.kilos}, no 125)`);
      ok(l1.estado === 'vigente' && l1.fuera_de_oc === false, 'nace vigente y, por omisión, dentro de la OC');
      ok((await codigo(trx, () => trx(L).insert(linea({ kilos: 0 })))) === '23514', '⛔ cero kilos → CHECK');
      ok((await codigo(trx, () => trx(L).insert(linea({ sueltas: -1 })))) === '23514', '⛔ sueltas negativas → CHECK');
      ok((await codigo(trx, () => trx(L).insert(linea({ sucursal: '0' })))) === '23514', '⛔ sucursal que no es de 2 dígitos → CHECK');
      ok((await codigo(trx, () => trx(L).insert(linea({ fuera_de_oc: true })))) === null, 'CONTROL: un producto que no venía en la OC SÍ entra, marcado');
      const llaveRepetida = uuidDe(9001);
      ok((await codigo(trx, async () => {
        await trx(L).insert(linea({ request_key: llaveRepetida }));
        await trx(L).insert(linea({ request_key: llaveRepetida }));
      })) === '23505', '⛔ la misma llave de envío dos veces → único (repetir no duplica)');

      ok((await codigo(trx, () => trx(L).where({ id: l1.id }).update({ sku: 'OTRO' }))) === '42501', '⛔ el SKU NO se cambia');
      ok((await codigo(trx, () => trx(L).where({ id: l1.id }).update({ kilos: 99 }))) === '42501', '⛔ los kilos NO se cambian: se anula y se captura otra vez');
      ok((await codigo(trx, () => trx(L).where({ id: l1.id }).del())) === '42501', '⛔ la línea NO se borra');
      ok((await codigo(trx, () => trx(L).where({ id: l1.id }).update({ estado: 'anulada' }))) === '23514', '⛔ anular sin quién, cuándo ni por qué → CHECK');
      ok((await codigo(trx, () => trx(L).where({ id: l1.id }).update({ estado: 'anulada', anulada_at: trx.fn.now(), anulada_by: 'prueba', anulada_motivo: 'kilos mal tecleados' }))) === null,
        'CONTROL: anular con quién, cuándo y por qué SÍ');

      // ── la caja apunta a su línea ──
      const [l2] = await trx(L).insert(linea()).returning('id');
      const [c1] = await trx(B).insert(caja({ scan_line_id: l2.id })).returning(['id', 'scan_line_id']);
      ok(c1.scan_line_id === l2.id, '⭐ la caja nace ligada a lo recibido de su producto');
      ok((await codigo(trx, () => trx(B).insert(caja({ scan_line_id: uuidDe(7777) })))) === '23503', '⛔ una caja no apunta a una línea que no existe (FK)');
      ok((await codigo(trx, () => trx(B).where({ id: c1.id }).update({ scan_line_id: null }))) === '42501', '⛔ la liga de la caja NO se cambia después');
      ok((await codigo(trx, () => trx(B).insert(caja()))) === null, 'CONTROL: una caja sin OC (E1) sigue entrando sin línea');

      // ── el código ligado ──
      const [k1] = await trx(K).insert(liga()).returning(['id', 'estado']);
      ok(k1.estado === 'pendiente', '⭐ la liga nace pendiente (la confirma Compras)');
      ok((await codigo(trx, () => trx(K).insert(liga({ sku: 'C99999' })))) === '23505', '⛔ el mismo código en la misma sucursal NO se liga a otro producto');
      ok((await codigo(trx, () => trx(K).insert(liga({ sucursal: '01' })))) === null, 'CONTROL: en otra sucursal SÍ se puede ligar');
      ok((await codigo(trx, () => trx(K).insert(liga({ barcode: '750 12' })))) === '23514', '⛔ un código con espacios → CHECK');
      ok((await codigo(trx, () => trx(K).where({ id: k1.id }).update({ estado: 'confirmado' }))) === '23514', '⛔ confirmar sin quién ni cuándo → CHECK');
      ok((await codigo(trx, () => trx(K).where({ id: k1.id }).update({ estado: 'rechazado', resuelto_by: 'compras', resuelto_at: trx.fn.now() }))) === '23514',
        '⛔ rechazar sin motivo → CHECK');
      ok((await codigo(trx, () => trx(K).where({ id: k1.id }).update({ sku: 'OTRO' }))) === '42501', '⛔ el SKU de la liga NO se cambia');
      ok((await codigo(trx, () => trx(K).where({ id: k1.id }).update({ barcode: '1' }))) === '42501', '⛔ el código de la liga NO se cambia');
      ok((await codigo(trx, () => trx(K).where({ id: k1.id }).del())) === '42501', '⛔ la liga NO se borra');
      await trx(K).where({ id: k1.id }).update({ estado: 'rechazado', resuelto_by: 'compras', resuelto_at: trx.fn.now(), motivo: 'es otro producto' });
      ok((await codigo(trx, () => trx(K).insert(liga({ sku: 'C99999' })))) === null, 'CONTROL: rechazada la liga, el código SÍ se liga a otro producto');

      // ── aislamiento ──
      ok((await codigo(trx, () => trx(L).insert(linea({ tenant_id: OTRO })))) !== null, '⛔ no escribe una línea en nombre de otro tenant (RLS WITH CHECK)');
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [OTRO]);
      const ajenas = await trx(L).count({ n: '*' }).first();
      const ligasAjenas = await trx(K).count({ n: '*' }).first();
      ok(Number(ajenas.n) === 0 && Number(ligasAjenas.n) === 0, '⛔ con otro tenant puesto, las líneas y las ligas de éste no se ven');
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
      const propias = await trx(L).count({ n: '*' }).first();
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
