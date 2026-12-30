#!/usr/bin/env node
'use strict';
/**
 * [PGP.266] R1 — El freno no puede volver lenta la lista del Calendario. Servicio REAL (ts-node) como app_runtime, con volumen
 * sintético (unas 3,100 facturas vivas y 13 mil renglones de libro), todo en una transacción que se revierte.
 *
 * El caso (2026-12-29, en prod): con el freno la lista pasó a ~10 s. Dos causas: el libro se recorría entero por cada factura
 * (con RLS la llave calculada no usa el índice) y el costo estimado disparaba el JIT. Verifica:
 *   1. la lista, con el mismo volumen, responde muy por debajo de lo que tardaba (tope holgado: el CI es más lento que prod);
 *   2. la consulta corre sin JIT y sin recorrer el libro entero por cada factura (esto no depende de la máquina);
 *   3. CONTROL: el freno sigue frenando: las pagadas en caja no se ofrecen y las demás sí.
 */
const path = require('path');
try { require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true }); } catch { /* opcional */ }

process.env.JWT_SECRET = process.env.JWT_SECRET || `prueba-local-pgp266-${'x'.repeat(40)}`;
const T = '00000000-0000-0000-0000-00000000d01c';
const TOPE_MS = 4000;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };

let Servicio;
try {
  require('ts-node').register({
    transpileOnly: true, skipProject: true,
    compilerOptions: { module: 'commonjs', moduleResolution: 'node', target: 'es2021', experimentalDecorators: true, emitDecoratorMetadata: true, ignoreDeprecations: '6.0' },
  });
  const tsc = require('typescript');
  const base = tsc.readConfigFile(path.join(__dirname, '../../tsconfig.base.json'), tsc.sys.readFile).config;
  require('tsconfig-paths').register({ baseUrl: path.join(__dirname, '../..'), paths: base.compilerOptions.paths });
  require('reflect-metadata');
  ({ PaymentCalendarService: Servicio } = require(path.join(__dirname, '../../libs/finance/src/lib/payment-calendar/payment-calendar.service.ts')));
} catch (e) {
  console.log(`  ·  NO MEDIDO — no se pudo cargar el servicio real con ts-node: ${e.message}`);
  process.exit(2);
}

const knex = require('knex')(require('../knexfile-newdb.js').development);
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-pgp266-costo-lista');

const SUC = `unnest(ARRAY['00','01','02','03','04','05','06','07','08']) s`;

(async () => {
  console.log('\n[PGP.266] El freno no vuelve lenta la lista del Calendario — servicio real, rollback al final\n');
  const ROLLBACK = new Error('rollback');
  try {
    const hay = await knex.raw(`SELECT to_regclass('kepler_ods.kdxe') IS NOT NULL AND to_regclass('kepler_ods.kdxf') IS NOT NULL
                                       AND to_regclass('kepler_ods.kdm1') IS NOT NULL AND to_regclass('analytics.v_supplier_payables') IS NOT NULL
                                       AND to_regclass('finance.cash_ledger') IS NOT NULL AS ods`);
    if (!hay.rows[0].ods) { console.log('  · NO MEDIDO: este entorno no tiene kepler_ods, la vista de por pagar o el libro de caja'); await knex.destroy(); process.exit(2); }

    await knex.transaction(async (trx) => {
      await trx.raw("SELECT set_config('app.tenant_id', ?, true)", [T]);
      await trx.raw("SET LOCAL session_replication_role = replica; SET LOCAL statement_timeout = '60s'; SET LOCAL jit = on");
      // Por sucursal: 345 facturas vivas y 1,500 ya pagadas con su X-D-26 de banco.
      await trx.raw(`INSERT INTO kepler_ods.kdxe (sucursal, c1, c2, c3, c4, c5, c6, c7, c10, c11, c20)
        SELECT s, s, 'ZP' || (i % 700), 'A', 20, 1, '9' || lpad(i::text, 6, '0'), '2099-03-01', '2099-03-09', 1000, CASE WHEN i <= 345 THEN 1000 ELSE 0 END
          FROM ${SUC}, generate_series(1, 1845) i`);
      await trx.raw(`INSERT INTO kepler_ods.kdxe (sucursal, c1, c2, c3, c4, c5, c6, c7, c11, c20)
        SELECT s, s, 'ZP' || (i % 700), 'D', 26, 1, '9' || lpad(i::text, 6, '0'), '2099-03-05', 1000, 0 FROM ${SUC}, generate_series(346, 1845) i`);
      await trx.raw(`INSERT INTO kepler_ods.kdxf (sucursal, c1, c2, c3, c4, c5, c6, c7, c8, c9, c10)
        SELECT sucursal, c1, c2, c7, 26, 1, c6, 20, 1, c6, 1000 FROM kepler_ods.kdxe WHERE c3 = 'D' AND c2 LIKE 'ZP%'`);
      await trx.raw(`INSERT INTO kepler_ods.kdm1 (sucursal, c1, c2, c3, c4, c5, c6, c9, c10, c16, c43, c45)
        SELECT sucursal, c1, 'X', 'D', 26, 1, c6, '2099-03-05', c2, 1000, '', '0004' FROM kepler_ods.kdxe WHERE c3 = 'D' AND c2 LIKE 'ZP%'`);
      // El libro: 13 mil renglones, 52 ligados a una factura viva.
      await trx.raw(`INSERT INTO finance.cash_ledger (tenant_id, folio, tipo, sucursal, fecha, kepler_cuenta, kepler_concepto, glosa, monto, origen_tipo, origen_ref, created_by)
        SELECT ?::uuid, 'ZZ266-' || i, 'gasto', '00', '2099-03-02', '201-001', '001', 'costo de la lista pgp266', 1000,
               CASE WHEN i <= 52 THEN 'orden_entrada' ELSE 'pago_proveedor' END,
               CASE WHEN i <= 52 THEN '0' || (i % 9) || '|XA2001|9' || lpad(i::text, 6, '0') ELSE '00|X-D-26|Z' || lpad(i::text, 6, '0') || '|0011' END, gen_random_uuid()
          FROM generate_series(1, 13000) i`, [T]);
      await trx.raw('ANALYZE kepler_ods.kdxe; ANALYZE kepler_ods.kdxf; ANALYZE kepler_ods.kdm1; ANALYZE finance.cash_ledger');
      await trx.raw('SET LOCAL ROLE app_runtime');

      const consultas = [];
      let plan = null;
      const s = Object.create(Servicio.prototype);
      Object.assign(s, {
        logger: { log: () => undefined, warn: () => undefined, error: () => undefined, debug: () => undefined },
        tenantCtx: { requireTenantId: () => T, get: () => ({ tenantId: T, userId: null }) },
        tk: {
          run: (fn) => trx.transaction(async (sp) => {
            sp.on('query', (q) => consultas.push(q));
            const r = await fn(sp);
            // Dentro de la MISMA transacción: el plan sale con los ajustes que puso el servicio.
            const q = consultas.find((x) => /count\(\*\)/.test(x.sql) && /v_supplier_payables/.test(x.sql));
            if (q && !plan) plan = (await sp.raw(`EXPLAIN ANALYZE ${q.sql.replace(/\$\d+/g, '?')}`, q.bindings)).rows.map((x) => x['QUERY PLAN']);
            return r;
          }),
        },
      });
      const lista = s.listObligations.bind(s);
      let ms = 0;
      const run = s.tk.run;
      s.tk.run = (fn) => run(async (sp) => { const t = Date.now(); const r = await fn(sp); ms = Date.now() - t; return r; });
      const r = await lista({ orden: 'cercania', limit: 5000 });

      ok(ms < TOPE_MS, `1. la lista de ${r.total} facturas responde en ${ms} ms (tope ${TOPE_MS})`);
      ok(plan && !plan.some((l) => /^JIT:/.test(l.trim())), '2. ⛔ la consulta corre sin JIT');
      const recorridos = (plan ?? []).filter((l) => /Seq Scan on cash_ledger/.test(l) && Number((l.match(/loops=(\d+)/) ?? [])[1] ?? 0) > 100);
      ok(plan && recorridos.length === 0, `2. ⛔ no recorre el libro entero por cada factura (${recorridos.length} recorridos repetidos)`);
      const mias = r.rows.filter((x) => /^ZP/.test(x.payee_code));
      ok(mias.length === 345 * 9 - 52, `3. CONTROL: se ofrecen ${mias.length} = las 3,105 vivas menos las 52 pagadas en caja`);
      throw ROLLBACK;
    });
  } catch (e) {
    if (e !== ROLLBACK) { fail++; console.log('  ✗ se cayó:', String(e.stack || e).slice(-900)); }
  }
  console.log(`\n  ${pass} ✓ · ${fail} ✗\n`);
  await knex.destroy();
  process.exit(fail ? 1 : 0);
})();
