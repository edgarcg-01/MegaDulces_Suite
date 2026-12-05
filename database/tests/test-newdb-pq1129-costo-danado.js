#!/usr/bin/env node
/* eslint-disable no-console */
'use strict';
/**
 * `[PQ.112.9]` — El detector del costo dañado en Kepler: las dos vistas, contra Postgres real.
 *
 * Aplica la migración `20261205090001` DENTRO de una transacción, siembra un kardex sintético con
 * casos de respuesta conocida y al final hace ROLLBACK: la base queda como estaba. Si la base no
 * tiene las tablas del ODS (el CI no trae ODS), las crea con las columnas que las vistas leen —
 * también dentro de la transacción. ⛔ El SQL pasa por la conversión REAL de knex (cliente pg: todo
 * signo de interrogación se vuelve $n, también dentro de una cadena), no por una imitación.
 *
 * Qué prueba (cada caso es uno medido en prod el 2026-12-05):
 *   · A1 — el 17210 de la 00: 10 «CJA» de un producto en KG con bulto ×20 → caja contada como unidad
 *     base, promedio 21.12 → 422.40, faltan 190. Y el MISMO error repetido después (5 «CJA» a 2000)
 *     sigue siendo causa aunque su costo ya parezca el promedio (sólo un ajuste hereda). El arreglo es
 *     calculable: poner en cero 185 al promedio y cargar 100 KG a 21.12.
 *   · D1 — sobres contados como paquetes de 8 → unidad menor con «n» sugerido 8, SIN corrección
 *     calculada, y el arreglo pide conteo.
 *   · J1 — precio de caja en un renglón de unidad base → pide conteo (no se sabe si la cantidad o el precio).
 *   · F1 — promedio $2.26 contra $69 sin entrada culpable → fuera de rango, pide conteo, sin efecto dibujado.
 *   · K1 — caja contada como unidad, ajustada después y sana hoy → ya no se lista.
 *   · L1 — existencia 0 con $200 de valor → valor sin existencia.
 *   · B1 sana · E1 de documento cancelado · C1 renglón en «CJA» a costo de pieza, sana contra la ficha del
 *     día aunque la de HOY esté pegada → no salen; y en el arreglo C1 usa la versión previa porque la
 *     OTRA sucursal (Z2) la respalda.
 *   · ⛔ Mutantes de datos: (1) A1 capturada bien deja de salir; (2) con la ficha del día también pegada,
 *     C1 sí sale; (3) sin la otra sucursal, C1 ya no tiene testigo y queda «sin verificar» — prueba que la
 *     red no se cuenta a sí misma.
 *   · `up()` dos veces no falla; `down()` deja la base sin las vistas.
 *
 *   DATABASE_URL_NEW=postgresql://postgres:postgres@127.0.0.1:5432/pq1129_ensayo \
 *     node database/tests/test-newdb-pq1129-costo-danado.js
 */
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env') });
const URL = process.env.DATABASE_URL_NEW;
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-pq1129-costo-danado', { url: URL });
const { Client } = require('pg');
const knexPg = require('knex')({ client: 'pg' });
const migracion = require('../migrations-newdb/20261205090001_pq112_9_detector_costo_danado_kepler.js');

let ok = 0, bad = 0;
const t = (name, cond, extra) => {
  if (cond) { ok++; console.log(`  ✔ ${name}`); }
  else { bad++; console.log(`  ✘ ${name}${extra ? ' — ' + extra : ''}`); }
};
const n = (v) => (v === null || v === undefined ? null : Number(v));
const cerca = (a, b, tol = 0.01) => a !== null && Math.abs(a - b) <= tol;

const TABLAS = {
  'kepler_ods.kdij': `CREATE TABLE kepler_ods.kdij (sucursal text, c1 text, c2 numeric, c3 text, c4 text, c5 text,
      c6 numeric, c7 numeric, c8 text, c9 numeric, c10 timestamp, c11 double precision, c12 text, c13 numeric,
      c15 text, c17 double precision, c30 text)`,
  'kepler_ods.kdii': `CREATE TABLE kepler_ods.kdii (sucursal text, c1 text, c2 text, c11 text, c77 text,
      c80 text, c81 numeric, c83 text, c84 numeric)`,
  'kepler_ods.kdik': `CREATE TABLE kepler_ods.kdik (sucursal text, c1 text, c2 text, c4 double precision,
      c5 double precision, c6 double precision, c7 numeric, c8 numeric, c9 numeric, c16 double precision)`,
  'kepler_ods.kdm1': `CREATE TABLE kepler_ods.kdm1 (sucursal text, c1 text, c2 text, c3 text, c4 numeric,
      c5 numeric, c6 text, c43 text)`,
  'analytics.kepler_ficha_history': `CREATE TABLE analytics.kepler_ficha_history (id bigserial PRIMARY KEY,
      tenant_id uuid NOT NULL DEFAULT '00000000-0000-0000-0000-00000000d01c'::uuid, sucursal text NOT NULL,
      sku text NOT NULL, operacion text NOT NULL, u1 text, u2 text, f2 numeric, u3 text, f3 numeric,
      costo1 numeric, costo2 numeric, costo3 numeric, observado_at timestamptz NOT NULL DEFAULT clock_timestamp())`,
  'commercial.warehouses': `CREATE TABLE commercial.warehouses (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid, kepler_code text, deleted_at timestamptz)`,
  'catalog.products': `CREATE TABLE catalog.products (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid, sku text, deleted_at timestamptz)`,
};

(async () => {
  if (!URL) { console.error('falta DATABASE_URL_NEW'); process.exit(1); }
  const c = new Client({ connectionString: URL });
  await c.connect();
  const q = async (sql, b) => (await c.query(sql, b)).rows;
  // Lo que hace knex con el cliente pg: convierte cada signo de interrogación en $n, aunque no haya parámetros.
  const knexLike = { raw: (sql, binds) => c.query(knexPg.client.positionBindings(sql), binds || []) };
  const mov = async () => q(`SELECT * FROM analytics.v_kardex_entry_cost_anomaly WHERE kepler_code IN ('Z1', 'Z2') ORDER BY sku, folio`);
  const rep = async () => q(`SELECT * FROM analytics.v_kepler_cost_repair WHERE kepler_code IN ('Z1', 'Z2') ORDER BY sku, kepler_code`);

  console.log('\n=== [PQ.112.9] detector del costo dañado en Kepler ===\n');
  await c.query('BEGIN');
  try {
    for (const s of ['kepler_ods', 'analytics', 'commercial', 'catalog']) await c.query(`CREATE SCHEMA IF NOT EXISTS ${s}`);
    for (const [tabla, ddl] of Object.entries(TABLAS)) {
      const hay = (await q(`SELECT to_regclass($1) r`, [tabla]))[0].r;
      if (!hay) { await c.query(ddl); console.log(`  (${tabla} no existía: creada mínima dentro de la transacción)`); }
    }
    // Sólo las sucursales sintéticas Z1/Z2: si la base trae datos reales, no se tocan (ROLLBACK de todos modos).
    for (const tb of ['kdij', 'kdii', 'kdik', 'kdm1']) await c.query(`DELETE FROM kepler_ods.${tb} WHERE sucursal IN ('Z1', 'Z2')`);

    // La ficha de HOY. (Primero la ficha: si la base trae el trigger de [PQ.59], sus filas «alta» se borran abajo.)
    await c.query(`INSERT INTO kepler_ods.kdii (sucursal, c1, c2, c11, c77, c80, c81, c83, c84) VALUES
      ('Z1', 'A1', 'PRODUCTO A GRANEL', 'KG', '21.12', '', 0, 'BTO', 20),
      ('Z1', 'B1', 'PRODUCTO B SANO', 'PZA', '4.81', 'PZA', 1, 'CJA', 24),
      ('Z1', 'C1', 'PRODUCTO C FICHA PEGADA', 'PZA', '61.28', 'PAQ', 11, 'CJA', 198),
      ('Z2', 'C1', 'PRODUCTO C FICHA PEGADA', 'PZA', '61.28', 'PAQ', 11, 'CJA', 198),
      ('Z1', 'D1', 'PRODUCTO D SOBRES', 'PAQ', '36.49', 'PAQ', 1, 'CJA', 12),
      ('Z1', 'E1', 'PRODUCTO E CANCELADO', 'KG', '42.24', '', 0, 'BTO', 20),
      ('Z1', 'F1', 'PRODUCTO F SIN CAUSA', 'PZA', '69', 'PAQ', 10, '', 0),
      ('Z1', 'J1', 'PRODUCTO J PRECIO DE CAJA', 'PZA', '4.81', 'PZA', 1, 'CJA', 24),
      ('Z1', 'K1', 'PRODUCTO K YA AJUSTADO', 'KG', '10', '', 0, 'BTO', 20),
      ('Z1', 'L1', 'PRODUCTO L VALOR SIN EXISTENCIA', 'PZA', '5', '', 0, '', 0)`);
    await c.query(`DELETE FROM analytics.kepler_ficha_history WHERE sucursal IN ('Z1', 'Z2')`);
    // La historia de la ficha: C1 tenía 8.13 en las dos sucursales y el 3-dic le pegaron 61.28.
    await c.query(`INSERT INTO analytics.kepler_ficha_history (sucursal, sku, operacion, u1, u2, f2, u3, f3, costo1, observado_at) VALUES
      ('Z1', 'A1', 'inicial', 'KG', NULL, 0, 'BTO', 20, 21.12, '2026-11-04 12:00-06'),
      ('Z1', 'B1', 'inicial', 'PZA', 'PZA', 1, 'CJA', 24, 4.81, '2026-11-04 12:00-06'),
      ('Z1', 'C1', 'inicial', 'PZA', 'PAQ', 11, 'CJA', 198, 8.13, '2026-11-04 12:00-06'),
      ('Z1', 'C1', 'cambio', 'PZA', 'PAQ', 11, 'CJA', 198, 61.28, '2026-12-03 18:58-06'),
      ('Z2', 'C1', 'inicial', 'PZA', 'PAQ', 11, 'CJA', 198, 8.13, '2026-11-04 12:00-06'),
      ('Z2', 'C1', 'cambio', 'PZA', 'PAQ', 11, 'CJA', 198, 61.28, '2026-12-03 18:59-06'),
      ('Z1', 'D1', 'inicial', 'PAQ', 'PAQ', 1, 'CJA', 12, 36.49, '2026-11-04 12:00-06'),
      ('Z1', 'E1', 'inicial', 'KG', NULL, 0, 'BTO', 20, 42.24, '2026-11-04 12:00-06'),
      ('Z1', 'F1', 'inicial', 'PZA', 'PAQ', 10, NULL, 0, 69, '2026-11-04 12:00-06'),
      ('Z1', 'J1', 'inicial', 'PZA', 'PZA', 1, 'CJA', 24, 4.81, '2026-11-04 12:00-06'),
      ('Z1', 'K1', 'inicial', 'KG', NULL, 0, 'BTO', 20, 10, '2026-11-04 12:00-06'),
      ('Z1', 'L1', 'inicial', 'PZA', NULL, 0, NULL, 0, 5, '2026-11-04 12:00-06')`);
    // El kardex.
    await c.query(`INSERT INTO kepler_ods.kdij (sucursal, c1, c2, c3, c4, c5, c6, c7, c8, c9, c10, c11, c12, c13, c15, c17, c30) VALUES
      ('Z1', 'Z1', 1, 'A1', 'X', 'A', 40, 1, '0000001', 1, '2026-11-10', 200, 'KG', 4224.00, 'PRV', 0, 'E'),
      ('Z1', 'Z1', 1, 'A1', 'U', 'D', 41, 2, '0000002', 1, '2026-11-11', 200, 'KG', 4224.00, 'TI002', 200, 'S'),
      ('Z1', 'Z1', 1, 'A1', 'X', 'A', 40, 1, '0000003', 1, '2026-11-20', 10, 'CJA', 4224.00, 'PRV', 0, 'E'),
      ('Z1', 'Z1', 1, 'A1', 'U', 'D', 41, 2, '0000004', 1, '2026-11-25', 200, 'KG', 84480.00, 'TI009', 10, 'S'),
      ('Z1', 'Z1', 1, 'A1', 'X', 'A', 40, 1, '0000009', 1, '2026-11-27', 5, 'CJA', 2000.00, 'PRV', -190, 'E'),
      ('Z1', 'Z1', 1, 'B1', 'X', 'A', 40, 1, '0000005', 1, '2026-11-12', 48, 'PZA', 230.88, 'PRV', 0, 'E'),
      ('Z1', 'Z1', 1, 'C1', 'X', 'A', 40, 1, '0000006', 1, '2026-11-15', 110, 'CJA', 894.30, 'PRV', 0, 'E'),
      ('Z1', 'Z1', 1, 'D1', 'X', 'A', 40, 1, '0000007', 1, '2026-11-16', 960, 'PZA', 4379.23, 'PRV', 0, 'E'),
      ('Z1', 'Z1', 1, 'E1', 'X', 'A', 40, 1, '0000008', 1, '2026-11-18', 10, 'CJA', 8448.00, 'PRV', 0, 'E'),
      ('Z1', 'Z1', 1, 'J1', 'X', 'A', 40, 1, '0000010', 1, '2026-11-19', 10, 'PZA', 1154.40, 'PRV', 0, 'E'),
      ('Z1', 'Z1', 1, 'K1', 'X', 'A', 40, 1, '0000011', 1, '2026-11-05', 2, 'CJA', 400.00, 'PRV', 0, 'E'),
      ('Z1', 'Z1', 1, 'K1', 'N', 'A', 30, 1, '0000012', 1, '2026-11-06', 38, 'KG', 380.00, 'CONTEO', 2, 'E')`);
    await c.query(`INSERT INTO kepler_ods.kdm1 (sucursal, c1, c2, c3, c4, c5, c6, c43) VALUES
      ('Z1', 'Z1', 'X', 'A', 40, 1, '0000003', 'N'),
      ('Z1', 'Z1', 'X', 'A', 40, 1, '0000008', 'C')`);
    // El estado de Kepler hoy (c4+c5-c6 existencia; c7+c8-c9 valor; c16 última entrada).
    await c.query(`INSERT INTO kepler_ods.kdik (sucursal, c1, c2, c4, c5, c6, c7, c8, c9, c16) VALUES
      ('Z1', 'Z1', 'A1', 0, 215, 400, 0, 10448.00, 88704.00, 400),
      ('Z1', 'Z1', 'B1', 0, 48, 0, 0, 230.88, 0, 4.81),
      ('Z1', 'Z1', 'C1', 0, 110, 0, 0, 894.30, 0, 8.13),
      ('Z2', 'Z2', 'C1', 0, 50, 0, 0, 406.50, 0, 8.13),
      ('Z1', 'Z1', 'D1', 0, 960, 0, 0, 4379.23, 0, 4.5617),
      ('Z1', 'Z1', 'F1', 0, 11400, 0, 0, 25750.59, 0, 69),
      ('Z1', 'Z1', 'J1', 0, 10, 0, 0, 1154.40, 0, 115.44),
      ('Z1', 'Z1', 'K1', 0, 40, 0, 0, 780.00, 0, 10),
      ('Z1', 'Z1', 'L1', 0, 10, 10, 0, 2000.00, 1800.00, 5)`);

    await migracion.up(knexLike);
    await migracion.up(knexLike);
    t('up() dos veces no falla y deja las dos vistas',
      (await q(`SELECT to_regclass('analytics.v_kardex_entry_cost_anomaly') a, to_regclass('analytics.v_kepler_cost_repair') b`))
        .every((r) => r.a && r.b));

    const m = await mov();
    const de = (sku, folio) => m.find((r) => r.sku === sku && (!folio || r.folio === folio));
    t('A1: salen las dos entradas malas y no la sana del 10-nov',
      m.filter((r) => r.sku === 'A1').map((r) => r.folio).join(',') === '0000003,0000009',
      m.filter((r) => r.sku === 'A1').map((r) => r.folio).join(','));
    const a3 = de('A1', '0000003');
    t('A1 0000003: caja contada como unidad base, cociente 20', a3?.anomaly === 'box_counted_as_base_unit' && n(a3?.cost_ratio) === 20);
    t('A1 0000003: promedio 21.12 → 422.40 (calculado y observado)',
      n(a3?.avg_cost_before) === 21.12 && n(a3?.avg_cost_after_estimated) === 422.4 && n(a3?.avg_cost_after_observed) === 422.4,
      `${a3?.avg_cost_before} → ${a3?.avg_cost_after_estimated} / ${a3?.avg_cost_after_observed}`);
    t('A1 0000003: corrección 200 KG a $21.12, faltan 190',
      n(a3?.corrected_qty_base) === 200 && n(a3?.corrected_unit_cost) === 21.12 && n(a3?.missing_base_units) === 190);
    const a9 = de('A1', '0000009');
    t('A1 0000009: el MISMO error repetido es causa, no «hereda» (su costo ya parecía el promedio)',
      a9?.anomaly === 'box_counted_as_base_unit' && a9?.inherits_current_avg === false && n(a9?.missing_base_units) === 95,
      `${a9?.anomaly} hereda=${a9?.inherits_current_avg} faltan=${a9?.missing_base_units}`);
    t('A1 0000009: el promedio estimado sigue el modelo acumulado con existencia negativa ((−190×422.40+2000)/−185)',
      cerca(n(a9?.avg_cost_after_estimated), 423.0054, 0.0001), `${a9?.avg_cost_after_estimated}`);
    const d1 = de('D1');
    t('D1: unidad menor con «n» sugerido 8 y SIN corrección calculada',
      d1?.anomaly === 'smaller_unit_counted_as_base_unit' && n(d1?.suggested_inverse_factor) === 8 && d1?.corrected_qty_base === null,
      `${d1?.anomaly} n=${d1?.suggested_inverse_factor} corr=${d1?.corrected_qty_base}`);
    t('J1: precio de caja en unidad base', de('J1')?.anomaly === 'box_price_on_base_unit');
    t('K1: la entrada mala sale y dice que tuvo ajuste después', de('K1', '0000011')?.adjusted_later === true && !de('K1', '0000012'));
    t('B1 (sana), C1 (sana contra la ficha del día aunque hoy esté pegada) y E1 (cancelada) no salen',
      !m.some((r) => ['B1', 'C1', 'E1'].includes(r.sku)), JSON.stringify(m.filter((r) => ['B1', 'C1', 'E1'].includes(r.sku)).map((r) => [r.sku, r.anomaly])));

    const r = await rep();
    const fila = (sku, suc = 'Z1') => r.find((x) => x.sku === sku && x.kepler_code === suc);
    const ra = fila('A1');
    t('arreglo A1: raíz calculable, existencia −185 y valor −78,256',
      ra?.verdict === 'root_anomaly' && ra?.needs_count === false && n(ra?.kepler_stock) === -185 && n(ra?.kepler_value) === -78256,
      `${ra?.verdict} conteo=${ra?.needs_count} ${ra?.kepler_stock} ${ra?.kepler_value}`);
    t('arreglo A1: paso 1 = N-A-30 de 185 a 423.0054; paso 2 = N-A-30 de 100 KG a 21.12',
      ra?.step1_doc === 'N-A-30' && n(ra?.step1_qty) === 185 && cerca(n(ra?.step1_unit_cost), 423.0054, 0.0001)
      && ra?.step2_doc === 'N-A-30' && n(ra?.step2_qty) === 100 && n(ra?.step2_unit_cost) === 21.12,
      `${ra?.step1_doc} ${ra?.step1_qty}@${ra?.step1_unit_cost} → ${ra?.step2_doc} ${ra?.step2_qty}@${ra?.step2_unit_cost}`);
    t('arreglo A1: meta 100 (−185 + 190 + 95) y efecto +80,368 (100 × 21.12 + 78,256)',
      n(ra?.stock_target) === 100 && n(ra?.value_effect) === 80368, `${ra?.stock_target} ${ra?.value_effect}`);
    for (const [sku, ver] of [['D1', 'root_anomaly'], ['J1', 'root_anomaly'], ['F1', 'avg_out_of_range']]) {
      const x = fila(sku);
      t(`arreglo ${sku}: ${ver}, PIDE CONTEO y no dibuja cantidad ni efecto`,
        x?.verdict === ver && x?.needs_count === true && x?.step2_qty === null && x?.value_effect === null && x?.stock_target === null,
        `${x?.verdict} conteo=${x?.needs_count} p2=${x?.step2_qty} ef=${x?.value_effect}`);
    }
    t('arreglo K1: causa ya ajustada y producto sano hoy → no se lista', !fila('K1'));
    const rl = fila('L1');
    t('arreglo L1: valor sin existencia, meter 1 y sacarlo', rl?.verdict === 'value_without_stock' && rl?.step1_doc === 'N-A-30 + N-D-30'
      && n(rl?.step1_qty) === 1, `${rl?.verdict} ${rl?.step1_doc}`);
    t('arreglo: B1 no sale, y C1 (Z1 y Z2) tampoco porque la OTRA sucursal respalda la versión previa',
      !fila('B1') && !fila('C1') && !fila('C1', 'Z2'), JSON.stringify(r.filter((x) => ['B1', 'C1'].includes(x.sku)).map((x) => [x.kepler_code, x.sku, x.verdict, x.reference_source])));

    // ⛔ Mutante 1: la entrada de A1 capturada bien (200 KG) deja de salir.
    await c.query('SAVEPOINT m1');
    await c.query(`UPDATE kepler_ods.kdij SET c11 = 200, c12 = 'KG' WHERE sucursal = 'Z1' AND c3 = 'A1' AND c8 = '0000003'`);
    t('mutante 1: capturada bien, la 0000003 ya no sale', !(await mov()).some((x) => x.sku === 'A1' && x.folio === '0000003'));
    await c.query('ROLLBACK TO SAVEPOINT m1');

    // ⛔ Mutante 2: si la ficha del DÍA también trae el costo pegado, la entrada de C1 sí sale.
    await c.query('SAVEPOINT m2');
    await c.query(`UPDATE analytics.kepler_ficha_history SET costo1 = 61.28 WHERE sucursal = 'Z1' AND sku = 'C1'`);
    const c1 = (await mov()).find((x) => x.sku === 'C1');
    t('mutante 2: con las dos fichas pegadas, C1 sale (la regla de las dos fichas es la que la protegía)', !!c1?.anomaly, `${c1?.anomaly}`);
    await c.query('ROLLBACK TO SAVEPOINT m2');

    // ⛔ Mutante 3: sin la otra sucursal no hay testigo — la red NO se cuenta a sí misma.
    await c.query('SAVEPOINT m3');
    await c.query(`DELETE FROM kepler_ods.kdik WHERE sucursal = 'Z2'`);
    const sola = (await rep()).find((x) => x.sku === 'C1' && x.kepler_code === 'Z1');
    t('mutante 3: sin Z2, C1 de Z1 queda con la ficha de hoy «sin verificar» y pide conteo',
      sola?.reference_source === 'card_today_unverified' && sola?.needs_count === true, `${sola?.reference_source} ${sola?.verdict}`);
    await c.query('ROLLBACK TO SAVEPOINT m3');

    await migracion.down(knexLike);
    t('down() quita las dos vistas',
      (await q(`SELECT to_regclass('analytics.v_kardex_entry_cost_anomaly') a, to_regclass('analytics.v_kepler_cost_repair') b`))
        .every((x) => !x.a && !x.b));
  } catch (e) {
    bad++;
    console.log(`  ✘ excepción: ${e.message}`);
  } finally {
    await c.query('ROLLBACK');
    await c.end();
  }
  console.log(`\n${ok} ✔  ${bad} ✘\n`);
  process.exit(bad ? 1 : 0);
})();
