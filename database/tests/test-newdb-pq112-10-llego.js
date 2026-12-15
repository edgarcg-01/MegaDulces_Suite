/* eslint-disable no-console */
/**
 * `[PQ.112.10]` R1.a — **«Llegó» es la orden de entrada VIVA**, con documentos de Kepler sembrados.
 *
 * Ficha de R1 firmada por Edgar el 2026-12-13 (anexo R de PQ). Siembra en `kepler_ods.kdm1` una sucursal
 * inventada (`96`) con los escenarios de la ficha y afirma, sobre `analytics.erp_purchase_orders`, lo que
 * la migración 20261214203429 promete:
 *
 *   ✓ `cerrada` sólo con una orden de entrada VIVA: una cancelada no cierra la OC (H2);
 *   ✓ `en_camino`: sin orden viva, no cancelada y, si Kepler la dio por F o R, con un vale vivo (H1);
 *   ✓ los escenarios: vale y orden cancelados juntos (§3h) · orden cancelada con el vale vivo · la OC con dos
 *     vales (D3: basta uno con orden) · la OC cancelada · la OC de vuelta en A tras la baja · F sin vale ·
 *     una orden con estatus vacío cuenta como viva;
 *   ✓ el control de Edgar (D1) sobre los mismos documentos: la regla vieja y la nueva, y TODA OC que entra a
 *     «en camino» tiene un vale vivo sin orden o sólo órdenes canceladas; ninguna sale;
 *   ✓ un lector real: `TRANSITO_SQL` del flujo del producto trae la F con vale sin orden y no la que ya llegó.
 *
 * Todo en UNA transacción que se revierte: no deja filas. ⛔ Siembra documentos del ERP: contra producción
 * aborta (`assertSafeTarget`, exit 2 = NO MEDIDO).
 */
const path = require('path');
const knexfile = require('../knexfile-newdb.js');   // carga el .env
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-pq112-10-llego');
const knex = require('knex')(knexfile.development);

const T = '00000000-0000-0000-0000-00000000d01c';
const SUC = '96';
const SKU = 'TEST-R1-1';

let pass = 0, fail = 0, nm = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ✓', msg); } else { fail++; console.log('  ✗', msg); } };
const noMedido = (msg) => { nm++; console.log('  ⊘ NO MEDIDO —', msg); };
const RB = '__rb__';

/** `TRANSITO_SQL` del flujo del producto, el TS real del repo (no una copia). */
function transitoSql() {
  require('ts-node').register({
    transpileOnly: true, skipProject: true,
    compilerOptions: { module: 'commonjs', target: 'es2020', esModuleInterop: true, moduleResolution: 'node', ignoreDeprecations: '6.0' },
  });
  return require(path.resolve(__dirname, '..', '..', 'libs/commercial/src/lib/commercial-products/product-flow.sql.ts')).TRANSITO_SQL;
}

(async () => {
  try {
    const o = (await knex.raw(`SELECT to_regclass('kepler_ods.kdm1') AS k, to_regclass('kepler_ods.kdm2') AS l,
                                      to_regclass('analytics.erp_purchase_orders') AS v`)).rows[0];
    if (!o.k || !o.l) { noMedido('sin kepler_ods.kdm1/kdm2 en esta base: no hay dónde sembrar documentos'); return; }
    if (!o.v) { ok(false, 'existe analytics.erp_purchase_orders'); return; }
    const cols = (await knex.raw(`SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'analytics' AND table_name = 'erp_purchase_orders'`)).rows.map((r) => r.column_name);
    ok(cols.includes('en_camino'), 'la vista expone en_camino (migración 20261214203429)');
    if (!cols.includes('en_camino')) return;
    const TRANSITO_SQL = transitoSql();

    await knex.transaction(async (trx) => {
      await trx.raw(`SET LOCAL app.tenant_id = '${T}'`);
      const ya = (await trx.raw(`SELECT count(*)::int n FROM kepler_ods.kdm1 WHERE sucursal = ?`, [SUC])).rows[0].n;
      if (ya) throw new Error(`la sucursal ${SUC} ya tiene ${ya} documentos en esta base: la prueba no la puede inventar`);

      const hace = (d) => trx.raw(`now() - (? || ' days')::interval`, [String(d)]);
      const doc = (c4, folio, extra = {}) => ({ sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4, c5: 1, c6: folio, c9: hace(5), ...extra });
      const oc = (folio, c43) => doc(35, folio, { c43, c16: 1000 });
      const vale = (folio, deOc, c43 = 'N') => doc(37, folio, { c37: 35, c39: deOc, c43 });
      const orden = (folio, deVale, c43 = 'N') => doc(40, folio, { c37: 37, c39: deVale, c43 });

      // Los escenarios. OC = Pnn · vale = Vnn · orden de entrada = Enn.
      await trx('kepler_ods.kdm1').insert([
        oc('P01', 'N'),                                                           // pendiente, sin vale
        oc('P02', 'F'), vale('V02', 'P02'), orden('E02', 'V02'),                  // llegó de verdad
        oc('P03', 'F'), vale('V03', 'P03'),                                       // F con vale vivo SIN orden (los 24)
        oc('P04', 'R'), vale('V04', 'P04'), orden('E04', 'V04', 'C'),             // H2: orden CANCELADA, vale vivo
        oc('P05', 'A'), vale('V05', 'P05', 'C'), orden('E05', 'V05', 'C'),        // §3h: vale y orden cancelados juntos
        oc('P06', 'C'),                                                           // cancelada en Kepler
        oc('P07', 'F'),                                                           // F sin ningún vale
        oc('P08', 'R'), vale('V08a', 'P08'), orden('E08', 'V08a'), vale('V08b', 'P08'), // D3: dos vales, uno con orden
        oc('P09', 'A'), vale('V09', 'P09', 'C'),                                  // de vuelta en A tras la baja
        oc('P10', 'F'), vale('V10', 'P10', 'C'), orden('E10', 'V10', 'C'),        // F sin vale vivo: Kepler la cerró
        oc('P11', 'F'), vale('V11', 'P11'), orden('E11', 'V11', ''),              // orden con estatus vacío = viva
      ]);
      const linea = (folio) => ({ sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4: 35, c5: 1, c6: folio, c7: 1, c8: SKU, c9: 6, c11: 'PZA', c32: hace(5) });
      await trx('kepler_ods.kdm2').insert([linea('P01'), linea('P02'), linea('P03'), linea('P06')]);

      const filas = (await trx.raw(`SELECT folio, estatus, cerrada, en_camino, estado_cadena, vales, vales_vivos
          FROM analytics.erp_purchase_orders WHERE sucursal = ? ORDER BY folio`, [SUC])).rows;
      const f = Object.fromEntries(filas.map((r) => [r.folio, r]));
      ok(filas.length === 11, `la vista ve las 11 OC sembradas (${filas.length})`);
      const es = (folio, cerrada, enCamino, estado, que) => {
        const r = f[folio];
        ok(!!r && r.cerrada === cerrada && r.en_camino === enCamino && r.estado_cadena === estado,
          `${folio} ${que}: cerrada ${cerrada}, en camino ${enCamino}, ${estado} (${r ? `${r.cerrada}, ${r.en_camino}, ${r.estado_cadena}` : 'no está'})`);
      };

      console.log('\n[1] La pieza: «llegó» = orden de entrada viva');
      es('P01', false, true, 'sin_vale', 'pendiente sin vale');
      es('P02', true, false, 'cerrada', 'con vale y orden viva: llegó');
      es('P03', false, true, 'vale_vivo', 'F con vale vivo sin orden: sigue en camino');
      es('P04', false, true, 'vale_vivo', 'R con la orden CANCELADA: no llegó (H2)');
      es('P05', false, true, 'vale_cancelado', 'vale y orden cancelados juntos (§3h)');
      es('P06', false, false, 'sin_vale', 'cancelada en Kepler: no está en camino');
      es('P07', false, false, 'sin_vale', 'F sin ningún vale: Kepler la cerró, fuera de en camino');
      es('P08', true, false, 'cerrada', 'dos vales, uno con orden viva: llegó (D3, por documento)');
      es('P09', false, true, 'vale_cancelado', 'de vuelta en A tras la baja del vale');
      es('P10', false, false, 'vale_cancelado', 'F con el vale y la orden cancelados: sin vale vivo, fuera');
      es('P11', true, false, 'cerrada', 'una orden con estatus vacío cuenta como viva');
      ok(f.P08?.vales === 2 && f.P08?.vales_vivos === 2, `P08 cuenta sus dos vales vivos (${f.P08?.vales}/${f.P08?.vales_vivos})`);

      console.log('\n[2] El control de Edgar (D1): la regla vieja y la nueva sobre los MISMOS documentos');
      // La regla vieja, aparte de la vista: cualquier orden de entrada (viva o cancelada) cierra; F/C/R fuera.
      const viejas = (await trx.raw(`
        SELECT btrim(h.c6) AS folio, t.ordenes, t.vivas,
               (t.ordenes = 0 AND COALESCE(NULLIF(btrim(h.c43), ''), 'N') NOT IN ('F','C','R')) AS camino_viejo
          FROM kepler_ods.kdm1 h
          CROSS JOIN LATERAL (
            SELECT count(e.*)::int AS ordenes,
                   count(e.*) FILTER (WHERE COALESCE(NULLIF(btrim(e.c43), ''), 'N') <> 'C')::int AS vivas
              FROM kepler_ods.kdm1 v JOIN kepler_ods.kdm1 e
                ON e.sucursal = v.sucursal AND e.c1 = v.c1 AND e.c2 = 'X' AND e.c3 = 'A' AND e.c4 = 40
               AND e.c37 = 37 AND e.c39 = v.c6
             WHERE v.sucursal = h.sucursal AND v.c1 = h.c1 AND v.c2 = 'X' AND v.c3 = 'A' AND v.c4 = 37
               AND v.c37 = 35 AND v.c39 = h.c6) t
         WHERE h.sucursal = ? AND h.c1 = ? AND h.c2 = 'X' AND h.c3 = 'A' AND h.c4 = 35`, [SUC, SUC])).rows;
      const testigo = Object.fromEntries(viejas.map((r) => [r.folio, r]));
      const viejo = new Set(viejas.filter((r) => r.camino_viejo).map((r) => r.folio));
      const nuevo = new Set(filas.filter((r) => r.en_camino).map((r) => r.folio));
      const entran = [...nuevo].filter((x) => !viejo.has(x)).sort();
      const salen = [...viejo].filter((x) => !nuevo.has(x)).sort();
      ok(JSON.stringify([...viejo].sort()) === JSON.stringify(['P01', 'P09']), `regla vieja: P01 y P09 (${[...viejo].sort()})`);
      ok(JSON.stringify(entran) === JSON.stringify(['P03', 'P04', 'P05']),
        `entran exactamente P03 (F, vale sin orden), P04 (R, orden cancelada) y P05 (A, sólo órdenes canceladas): ${entran}`);
      ok(salen.length === 0, `ninguna sale de en camino (${salen})`);
      // Explicada contra el testigo (kdm1), no contra la vista: un vale vivo sin orden viva en una F/R, o
      // órdenes de entrada que existen y están TODAS canceladas.
      const explicada = (x) => {
        const r = f[x], t = testigo[x];
        return t.vivas === 0 && ((['F', 'R'].includes(r.estatus) && r.vales_vivos > 0) || t.ordenes > 0);
      };
      ok(entran.length > 0 && entran.every(explicada), `toda OC que entra tiene un vale vivo sin orden o sólo órdenes canceladas (${entran.filter((x) => !explicada(x))} sin explicar)`);

      console.log('\n[3] Un lector real: TRANSITO_SQL del flujo del producto');
      const tr = (await trx.raw(TRANSITO_SQL, [SKU])).rows.filter((r) => r.plaza === SUC).map((r) => r.folio).sort();
      ok(JSON.stringify(tr) === JSON.stringify(['P01', 'P03']), `trae P01 y P03 (la F con vale sin orden), no P02 ni la cancelada P06: ${tr}`);

      throw new Error(RB);   // nada persiste
    });
  } catch (e) {
    if (e.message !== RB) { console.error('ERROR:', e.message); fail++; }
  } finally {
    await knex.destroy();
  }
  console.log(`\n[PQ.112.10] llegó = orden de entrada viva: ${pass} OK, ${fail} fallidos${nm ? `, ${nm} NO MEDIDOS` : ''}`);
  process.exit(fail ? 1 : nm ? 2 : 0);
})();
