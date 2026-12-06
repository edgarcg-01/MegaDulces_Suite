'use strict';
/**
 * `[PQ.112.9]` — El detector del costo dañado en Kepler: qué ENTRADAS de inventario se capturaron en
 * una unidad o a un precio que no son los de la ficha, cómo dispararon el costo promedio, y qué hay
 * que hacer en Kepler para dejar existencia y valor como deben estar. Dos vistas, derivadas en vivo
 * del ODS (`derive-no-copy`): nada se copia ni se refresca.
 *
 * POR QUÉ: `[PQ.112.7]` cerró la llave (la OC de la Suite ya nace en unidad base, medido en prod el
 * 2026-12-05), pero el daño de antes sigue en Kepler y se PROPAGA. Caso 17210 en la 00: el 28-nov
 * entraron 10 «CJA» que eran 10 bultos de 20 PAQ; Kepler los contó como 10 PAQ al costo del bulto, el
 * promedio saltó de $21.12 a $422.41, y el traspaso del 2-dic salió valuado $84,482.80 en vez de
 * $4,224.14. Cancelar la entrada mala y recapturarla (lo que hizo Compras con 3 casos) NO basta: el
 * 68514 de la 08 quedó con promedio NEGATIVO (−$188.30) porque las salidas de en medio ya se habían
 * llevado el valor.
 *
 * ── Lo medido antes (prod, sólo lectura, system_identifier 7688376744939610156, 2026-12-05) ──
 *  · Kepler valúa las salidas a VALOR / EXISTENCIA de `kdik` ((c7+c8−c9)/(c4+c5−c6)), no a `c16`:
 *    en 1,654 casos donde las dos difieren, la salida fue a valor/existencia en 1,634 y a `c16` en 3.
 *    `c16` es el costo de la última entrada (ERP_KEPLER §2.1 decía «promedio»).
 *  · Kepler no tiene movimientos de sólo valor (0 en 120 días): todo arreglo es un ajuste con
 *    cantidad. El ajuste N-A-30 entra al promedio vigente por defecto (668 de 782) pero acepta otro
 *    costo (146 de 782), así que «poner en cero y volver a cargar» se puede capturar en Kepler.
 *  · La ficha del día puede estar mal: 23 productos recibieron el mismo costo 61.28 / 61.28 / 1102.95
 *    en las 9 sucursales (2-dic 19:47–20:37 y 3-dic 18:26–19:01, hora de México), y otros tuvieron
 *    564.96 antes de corregirse. Por eso cada entrada se juzga contra DOS fichas (la del día, de
 *    `analytics.kepler_ficha_history`, y la de hoy) y sólo es anómala si NINGUNA la da por sana.
 *  · Controles: de los 42 costos dañados de la lista del 2-dic salen 39; los 3 restantes son entradas
 *    que Compras canceló (estado C, Kepler borró su kardex). Control negativo: los productos con ficha
 *    pegada (Snickers, Boing, Totis, agua, Kisses) no salen. Movimientos: 426 en ~15 s; plazas×producto
 *    con daño: 857 en ~21 s, de las que 88 tienen arreglo calculable y el resto pide conteo.
 *  · Sin juzgar, y se declara: 788 entradas en unidad base de 479 plaza×producto cuya ficha no tiene
 *    estándar (`.01` o vacío). Ninguna entrada FUERA de unidad base queda sin referencia.
 *
 * ── Qué crea ──────────────────────────────────────────────────────────────────────────────────
 *  · `analytics.v_kardex_entry_cost_anomaly`: una fila por ENTRADA anómala (almacén principal), con su
 *    patrón (`box_counted_as_base_unit` · `box_price_on_base_unit` · `smaller_unit_counted_as_base_unit`
 *    · `cost_out_of_range`), el promedio antes y después, si es un AJUSTE que sólo heredó el promedio
 *    vigente y, sólo para «caja contada como unidad base», la cantidad y el costo corregidos. De la
 *    unidad menor da un «n» sugerido, no una corrección: el precio no lo fija (los ZUKO salen 7 u 8).
 *  · `analytics.v_kepler_cost_repair`: una fila por plaza × producto con daño HOY (`root_anomaly` ·
 *    `avg_not_positive` · `avg_out_of_range` · `value_without_stock`), su estado en Kepler, el costo de
 *    referencia y de dónde sale, y el arreglo en dos pasos: (1) poner existencia y valor en cero al
 *    promedio vigente, (2) cargar la existencia que debe haber al costo de referencia. La meta y su
 *    efecto sólo se dibujan cuando son calculables; si no, `needs_count`.
 *
 * ⚠️ El SQL no lleva signos de interrogación ni barras: el cliente pg de knex convierte TODO signo de
 *    interrogación en $n (también dentro de una cadena o un comentario) y el literal de plantilla se
 *    come la barra. La prueba usa la conversión real de knex para que eso no vuelva a pasar en silencio.
 *
 * ⚠️ LÍMITES DECLARADOS: el kardex no trae hora, así que el orden dentro de un día no se conoce (el
 *    promedio «antes» y «después» usan días distintos); la ficha del día existe desde el 2026-11-04
 *    (antes se usa la primera versión registrada); sólo almacén principal (no rutas); si el mismo error
 *    está en varias sucursales, la mediana de la red también se contamina. Nada de esto escribe en
 *    Kepler: aplicar el arreglo desde la Suite es una decisión de Edgar (DR11).
 *
 * Sólo crea vistas (sin candado largo, sin datos). Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

/** Una fila por ENTRADA anómala del kardex (almacén principal, desde el 2026-09-01). */
const MOVIMIENTOS = `
CREATE OR REPLACE VIEW analytics.v_kardex_entry_cost_anomaly WITH (security_invoker = true) AS
WITH hoy AS (
  SELECT k.sucursal AS kepler_code, btrim(k.c1) AS sku, btrim(k.c2) AS product_name,
         CASE WHEN btrim(k.c77::text) ~ '^[0-9]*[.]{0,1}[0-9]+$' AND btrim(k.c77::text)::numeric > 0.01
              THEN btrim(k.c77::text)::numeric END AS standard_cost_today
    FROM kepler_ods.kdii k
), entrada AS (
  SELECT j.sucursal AS kepler_code, j.c1 AS warehouse_code, j.c3 AS sku_raw, btrim(j.c3) AS sku,
         j.c10 AS movement_at, j.c4 AS doc_genus, j.c4 || '-' || j.c5 || '-' || j.c6::text AS doc_type,
         j.c7 AS doc_series, j.c8 AS folio, j.c9 AS line, btrim(j.c15) AS counterparty,
         j.c11::numeric AS qty, upper(btrim(j.c12)) AS unit, j.c13 AS amount, j.c17::numeric AS stock_before
    FROM kepler_ods.kdij j
   WHERE j.c30 = 'E' AND btrim(j.c1) = btrim(j.sucursal) AND j.c2 = 1
     AND j.c11 > 0 AND j.c13 > 0
     AND j.c10 >= DATE '2026-09-01'
     AND btrim(j.c3) NOT IN ('00001', '00002', '00022')
     AND NOT EXISTS (
       SELECT 1 FROM kepler_ods.kdm1 m
        WHERE m.sucursal = j.sucursal AND m.c1 = j.c1 AND m.c2 = j.c4 AND m.c3 = j.c5
          AND m.c4::numeric = j.c6 AND m.c5::numeric = j.c7 AND m.c6 = j.c8 AND m.c43 = 'C')
), fichada AS (
  -- La ficha vigente al iniciar el día del movimiento; antes de la historia (2026-11-04), su primera
  -- versión. Se toma UNA versión entera, nunca columnas de dos versiones mezcladas.
  SELECT e.*, hy.product_name, hy.standard_cost_today,
         CASE WHEN v.id IS NOT NULL THEN v.u1 ELSE p0.u1 END AS base_unit,
         CASE WHEN v.id IS NOT NULL THEN v.u2 ELSE p0.u2 END AS u2,
         CASE WHEN v.id IS NOT NULL THEN v.f2 ELSE p0.f2 END AS f2,
         CASE WHEN v.id IS NOT NULL THEN v.u3 ELSE p0.u3 END AS u3,
         CASE WHEN v.id IS NOT NULL THEN v.f3 ELSE p0.f3 END AS f3,
         CASE WHEN (CASE WHEN v.id IS NOT NULL THEN v.costo1 ELSE p0.costo1 END) > 0.01
              THEN (CASE WHEN v.id IS NOT NULL THEN v.costo1 ELSE p0.costo1 END) END AS standard_cost_on_date,
         (v.id IS NULL) AS card_from_first_version
    FROM entrada e
    JOIN hoy hy ON hy.kepler_code = e.kepler_code AND hy.sku = e.sku
    LEFT JOIN LATERAL (
      SELECT h.id, h.u1, h.u2, h.f2, h.u3, h.f3, h.costo1 FROM analytics.kepler_ficha_history h
       WHERE h.sucursal = e.kepler_code AND h.sku = e.sku AND h.operacion <> 'baja'
         AND h.observado_at < (e.movement_at AT TIME ZONE 'America/Mexico_City')
       ORDER BY h.observado_at DESC, h.id DESC LIMIT 1) v ON true
    LEFT JOIN LATERAL (
      SELECT h.id, h.u1, h.u2, h.f2, h.u3, h.f3, h.costo1 FROM analytics.kepler_ficha_history h
       WHERE h.sucursal = e.kepler_code AND h.sku = e.sku AND h.operacion <> 'baja'
       ORDER BY h.observado_at ASC, h.id ASC LIMIT 1) p0 ON v.id IS NULL
), clasificada AS (
  SELECT f.*,
         CASE WHEN COALESCE(f.f3, 0) > 1 AND COALESCE(f.f3, 0) >= COALESCE(f.f2, 0) THEN f.u3
              WHEN COALESCE(f.f2, 0) > 1 THEN f.u2 END AS box_unit,
         CASE WHEN COALESCE(f.f3, 0) > 1 AND COALESCE(f.f3, 0) >= COALESCE(f.f2, 0) THEN f.f3
              WHEN COALESCE(f.f2, 0) > 1 THEN f.f2 END AS box_factor,
         f.amount / f.qty AS unit_cost,
         CASE WHEN f.unit = f.base_unit THEN 1::numeric
              WHEN f.unit = f.u2 THEN f.f2
              WHEN f.unit = f.u3 THEN f.f3 END AS unit_factor
    FROM fichada f
), candidata AS (
  -- Cada entrada se compara contra DOS fichas: la del día del movimiento y la de hoy.
  SELECT x.*, r.reference_source, r.reference_cost, r.ord,
         x.unit_cost / r.reference_cost AS ratio,
         COALESCE(NULLIF(x.unit_factor, 1), x.box_factor) AS implied_factor
    FROM clasificada x
    CROSS JOIN LATERAL (VALUES ('card_on_movement_date', x.standard_cost_on_date, 1),
                               ('card_today', x.standard_cost_today, 2)) r(reference_source, reference_cost, ord)
   WHERE r.reference_cost IS NOT NULL
), patron AS (
  SELECT c.*,
         CASE
           -- Kepler suma c11 como unidades base sin importar c12: un renglón en otra unidad, al costo de
           -- esa unidad, contó cajas como unidades base. Es la única corrección que se calcula.
           WHEN c.unit <> c.base_unit AND c.implied_factor > 1
                AND c.ratio BETWEEN 0.75 * c.implied_factor AND 1.25 * c.implied_factor
             THEN 'box_counted_as_base_unit'
           WHEN c.unit = c.base_unit AND c.box_factor > 1
                AND c.ratio BETWEEN 0.75 * c.box_factor AND 1.25 * c.box_factor
             THEN 'box_price_on_base_unit'
           -- Barato y fuera de la unidad base: parece una unidad menor contada como base. El «n» NO se
           -- infiere del precio (cualquier precio bajo da un entero): queda como señal, no como corrección.
           WHEN c.unit <> c.base_unit AND c.ratio < 1 / 3.0
             THEN 'smaller_unit_counted_as_base_unit'
         END AS pattern
    FROM candidata c
), estatus AS (
  SELECT p.*,
         CASE WHEN p.pattern IS NOT NULL THEN 'pattern'
              WHEN p.ratio > 3 OR p.ratio < 1 / 3.0 THEN 'out_of_range'
              ELSE 'ok' END AS status
    FROM patron p
), votada AS (
  SELECT s.*,
         bool_or(s.status = 'ok') OVER w AS some_card_says_ok,
         count(*) OVER w AS references_compared
    FROM estatus s
  WINDOW w AS (PARTITION BY s.kepler_code, s.warehouse_code, s.sku_raw, s.doc_type, s.doc_series, s.folio, s.line, s.movement_at)
), juzgada AS (
  -- Anómala sólo si NINGUNA ficha la da por sana (una ficha pegada no puede inventar un patrón). Gana
  -- un patrón (primero contra la ficha del día); sin patrón, se mide contra la ficha más cercana.
  SELECT DISTINCT ON (v.kepler_code, v.warehouse_code, v.sku_raw, v.doc_type, v.doc_series, v.folio, v.line, v.movement_at)
         v.*,
         COALESCE(v.pattern, 'cost_out_of_range') AS anomaly,
         CASE WHEN v.pattern = 'box_counted_as_base_unit' THEN v.implied_factor END AS correction_factor,
         CASE WHEN v.pattern = 'smaller_unit_counted_as_base_unit' THEN round(1 / v.ratio) END AS suggested_inverse_factor
    FROM votada v
   WHERE NOT v.some_card_says_ok
   ORDER BY v.kepler_code, v.warehouse_code, v.sku_raw, v.doc_type, v.doc_series, v.folio, v.line, v.movement_at,
            (v.pattern IS NULL), CASE WHEN v.pattern IS NOT NULL THEN v.ord END, abs(ln(v.ratio))
)
SELECT w.tenant_id, w.id AS warehouse_id, pr.id AS product_id,
       a.kepler_code, a.sku, a.product_name, a.movement_at::date AS movement_date,
       a.doc_type, a.doc_series, a.folio, a.line, a.counterparty,
       a.qty, a.unit, a.amount, round(a.unit_cost, 4) AS unit_cost,
       a.base_unit, a.box_unit, a.box_factor,
       a.standard_cost_on_date, a.standard_cost_today, a.card_from_first_version,
       a.reference_cost, a.reference_source, a.references_compared, round(a.ratio, 2) AS cost_ratio, a.anomaly,
       a.stock_before,
       round(antes.avg_cost, 4) AS avg_cost_before,
       -- El promedio de Kepler es acumulado (valor/existencia), también con existencia negativa.
       round(CASE WHEN a.stock_before = 0 THEN a.unit_cost
                  WHEN antes.avg_cost IS NOT NULL AND a.stock_before + a.qty <> 0
                    THEN (a.stock_before * antes.avg_cost + a.amount) / (a.stock_before + a.qty) END, 4)
         AS avg_cost_after_estimated,
       round(despues.avg_cost, 4) AS avg_cost_after_observed,
       -- Sólo un AJUSTE (documento N) entra al promedio vigente por defecto; una compra o un traspaso
       -- traen su propio costo, así que repetir el mismo error NO es «heredar».
       COALESCE(a.doc_genus = 'N' AND antes.avg_cost > 0
                AND abs(a.unit_cost - antes.avg_cost) <= 0.005 * antes.avg_cost, false) AS inherits_current_avg,
       a.correction_factor,
       round(a.qty * a.correction_factor, 4) AS corrected_qty_base,
       round(a.amount / (a.qty * a.correction_factor), 4) AS corrected_unit_cost,
       round(a.qty * a.correction_factor - a.qty, 4) AS missing_base_units,
       a.suggested_inverse_factor,
       round(a.amount - a.qty * a.reference_cost, 2) AS value_vs_reference,
       EXISTS (SELECT 1 FROM kepler_ods.kdij n
                WHERE n.sucursal = a.kepler_code AND n.c1 = a.warehouse_code AND n.c2 = 1 AND n.c3 = a.sku_raw
                  AND n.c4 = 'N' AND n.c10 > a.movement_at) AS adjusted_later
  FROM juzgada a
  LEFT JOIN LATERAL (
    SELECT s.c13 / NULLIF(s.c11::numeric, 0) AS avg_cost
      FROM kepler_ods.kdij s
     WHERE s.sucursal = a.kepler_code AND s.c1 = a.warehouse_code AND s.c2 = 1 AND s.c3 = a.sku_raw
       AND s.c30 = 'S' AND s.c11 > 0 AND s.c10 < a.movement_at
     ORDER BY s.c10 DESC, s.c8 DESC, s.c9 DESC LIMIT 1) antes ON true
  LEFT JOIN LATERAL (
    SELECT s.c13 / NULLIF(s.c11::numeric, 0) AS avg_cost
      FROM kepler_ods.kdij s
     WHERE s.sucursal = a.kepler_code AND s.c1 = a.warehouse_code AND s.c2 = 1 AND s.c3 = a.sku_raw
       AND s.c30 = 'S' AND s.c11 > 0 AND s.c10 > a.movement_at
     ORDER BY s.c10 ASC, s.c8 ASC, s.c9 ASC LIMIT 1) despues ON true
  LEFT JOIN commercial.warehouses w ON w.kepler_code = a.kepler_code AND w.deleted_at IS NULL
  LEFT JOIN catalog.products pr ON pr.tenant_id = w.tenant_id AND pr.sku::text = a.sku AND pr.deleted_at IS NULL`;

/** Una fila por plaza × producto con el costo dañado HOY, con el arreglo sugerido. */
const ARREGLO = `
CREATE OR REPLACE VIEW analytics.v_kepler_cost_repair WITH (security_invoker = true) AS
WITH raiz AS MATERIALIZED (
  SELECT m.kepler_code, m.sku,
         count(*) AS root_anomalies,
         string_agg(DISTINCT m.anomaly, ', ') AS anomalies,
         min(m.movement_date) AS first_root_date,
         max(m.movement_date) AS last_root_date,
         string_agg(m.doc_type || ' ' || m.folio, ', ' ORDER BY m.movement_date, m.folio) AS root_docs,
         COALESCE(sum(m.missing_base_units) FILTER (WHERE NOT m.adjusted_later), 0) AS unadjusted_missing_units,
         bool_or(m.adjusted_later) AS any_adjusted_later,
         bool_and(m.adjusted_later) AS all_adjusted_later,
         bool_and(m.anomaly = 'box_counted_as_base_unit') AS all_box_counted
    FROM analytics.v_kardex_entry_cost_anomaly m
   WHERE NOT m.inherits_current_avg
   GROUP BY m.kepler_code, m.sku
), ficha AS (
  SELECT k.sucursal AS kepler_code, btrim(k.c1) AS sku, btrim(k.c2) AS product_name,
         NULLIF(upper(btrim(k.c11)), '') AS base_unit,
         CASE WHEN btrim(k.c77::text) ~ '^[0-9]*[.]{0,1}[0-9]+$' AND btrim(k.c77::text)::numeric > 0.01
              THEN btrim(k.c77::text)::numeric END AS card_cost_today
    FROM kepler_ods.kdii k
), estado AS (
  SELECT x.kepler_code, x.sku, x.kepler_stock, x.kepler_value,
         -- ⭐ El promedio con que Kepler valúa las salidas es valor / existencia, NO c16 (c16 es el costo
         -- de la última entrada): medido 2026-12-05 en 1,654 casos donde difieren, la salida fue a
         -- valor/existencia en 1,634 y a c16 en 3.
         CASE WHEN x.kepler_stock <> 0 THEN round(x.kepler_value / x.kepler_stock, 4) END AS kepler_avg_cost,
         x.kepler_last_entry_cost
    FROM (
      SELECT k.sucursal AS kepler_code, btrim(k.c2) AS sku,
             round((k.c4 + k.c5 - k.c6)::numeric, 4) AS kepler_stock,
             round(k.c7 + k.c8 - k.c9, 2) AS kepler_value,
             CASE WHEN k.c16 = k.c16 AND k.c16 > '-Infinity'::double precision AND k.c16 < 'Infinity'::double precision
                  THEN round(k.c16::numeric, 4) END AS kepler_last_entry_cost
        FROM kepler_ods.kdik k
       WHERE k.sucursal = btrim(k.c1)) x
), red AS (
  -- El testigo de dinero de la RED: el promedio de Kepler en las OTRAS sucursales con existencia y valor
  -- positivos. El de la propia sucursal no sirve: es justo el que el error dañó.
  SELECT sku, array_agg(kepler_code) AS codes, array_agg(kepler_avg_cost) AS avgs
    FROM estado WHERE kepler_stock > 0 AND kepler_value > 0 GROUP BY sku
), base AS (
  SELECT e.kepler_code, e.sku, f.product_name, f.base_unit,
         e.kepler_stock, e.kepler_value, e.kepler_avg_cost, e.kepler_last_entry_cost,
         f.card_cost_today, pv.costo1 AS card_cost_previous, pv.observado_at AS card_previous_seen_at,
         round(n.med, 4) AS network_avg_cost, n.ramas AS network_branches,
         -- Si el costo de la ficha saltó 3x o más sin cambiar la unidad base (un costo pegado, o uno que
         -- se corrigió), la versión buena es la que respalda la red. Sin red, la de hoy, DECLARADA.
         (pv.costo1 IS NOT NULL AND n.med > 0
          AND abs(ln(n.med / pv.costo1)) < abs(ln(n.med / f.card_cost_today))) AS card_suspect,
         CASE WHEN pv.costo1 IS NOT NULL AND n.med > 0
                   AND abs(ln(n.med / pv.costo1)) < abs(ln(n.med / f.card_cost_today))
                THEN pv.costo1 ELSE f.card_cost_today END AS reference_cost,
         CASE WHEN f.card_cost_today IS NULL THEN NULL
              WHEN pv.costo1 IS NOT NULL AND n.med > 0
                   AND abs(ln(n.med / pv.costo1)) < abs(ln(n.med / f.card_cost_today))
                THEN 'card_previous_version'
              WHEN pv.costo1 IS NOT NULL AND n.med IS NULL THEN 'card_today_unverified'
              ELSE 'card_today' END AS reference_source,
         r.root_anomalies, r.anomalies, r.first_root_date, r.last_root_date, r.root_docs,
         COALESCE(r.unadjusted_missing_units, 0) AS unadjusted_missing_units,
         COALESCE(r.any_adjusted_later, false) AS any_adjusted_later,
         COALESCE(r.all_adjusted_later, false) AS all_adjusted_later,
         COALESCE(r.all_box_counted, false) AS all_box_counted
    FROM estado e
    JOIN ficha f ON f.kepler_code = e.kepler_code AND f.sku = e.sku
    -- La última versión de la ficha con OTRO costo (no la penúltima: un cambio posterior de otro campo
    -- escondería el salto), y sólo si el salto es de 3x o más.
    LEFT JOIN LATERAL (
      SELECT h.costo1, h.observado_at FROM analytics.kepler_ficha_history h
       WHERE h.sucursal = e.kepler_code AND h.sku = e.sku AND h.operacion <> 'baja'
         AND h.costo1 > 0.01 AND h.costo1 IS DISTINCT FROM f.card_cost_today
         AND h.u1 IS NOT DISTINCT FROM f.base_unit
       ORDER BY h.observado_at DESC, h.id DESC LIMIT 1) pv0 ON f.card_cost_today IS NOT NULL
    LEFT JOIN LATERAL (
      SELECT pv0.costo1, pv0.observado_at WHERE abs(ln(f.card_cost_today / pv0.costo1)) > ln(3)) pv ON pv0.costo1 IS NOT NULL
    LEFT JOIN red rd ON rd.sku = e.sku
    LEFT JOIN LATERAL (
      SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY o.a)::numeric AS med, count(*) AS ramas
        FROM unnest(rd.codes, rd.avgs) AS o(c, a) WHERE o.c <> e.kepler_code
      HAVING count(*) > 0) n ON pv.costo1 IS NOT NULL
    LEFT JOIN raiz r ON r.kepler_code = e.kepler_code AND r.sku = e.sku
   WHERE e.sku NOT IN ('00001', '00002', '00022')
), juzgado AS (
  SELECT b.*,
         round(b.kepler_avg_cost / NULLIF(b.reference_cost, 0), 2) AS avg_vs_reference,
         (b.kepler_stock < 0
          OR (b.kepler_stock > 0 AND b.kepler_value <= 0)
          -- Valor sin existencia: deforma el promedio de la próxima entrada. Se cuenta si vale al menos una
          -- unidad y al menos $100 (medido 2026-12-05: mediana $79; desde $1 eran 504 casos, casi todo residuo).
          OR (b.kepler_stock = 0 AND abs(b.kepler_value) >= GREATEST(100, COALESCE(b.reference_cost, 0)))
          OR (b.kepler_stock <> 0 AND b.kepler_value <> 0 AND b.reference_cost > 0
              AND (b.kepler_avg_cost / b.reference_cost > 3 OR b.kepler_avg_cost / b.reference_cost < 1 / 3.0))) AS damaged_now,
         b.kepler_stock + b.unadjusted_missing_units AS stock_target
    FROM base b
), veredicto AS (
  SELECT j.*,
         CASE
           -- Una causa raíz ya resuelta (todas sus entradas tuvieron un ajuste después) con el producto sano
           -- hoy no se lista: no es daño de hoy.
           WHEN j.root_anomalies > 0 AND (j.damaged_now OR NOT j.all_adjusted_later) THEN 'root_anomaly'
           WHEN j.kepler_stock = 0 AND abs(j.kepler_value) >= GREATEST(100, COALESCE(j.reference_cost, 0)) THEN 'value_without_stock'
           WHEN j.kepler_stock > 0 AND j.kepler_value <= 0 THEN 'avg_not_positive'
           WHEN j.kepler_stock <> 0 AND j.kepler_value <> 0 AND j.reference_cost > 0
                AND (j.kepler_avg_cost / j.reference_cost > 3 OR j.kepler_avg_cost / j.reference_cost < 1 / 3.0)
             THEN 'avg_out_of_range'
         END AS verdict
    FROM juzgado j
), plan AS (
  SELECT v.*,
         -- La meta sólo se CALCULA cuando toda la causa es «caja contada como unidad base» (la única con
         -- corrección derivable), sin ajuste después, con meta no negativa y con costo de referencia. Todo lo
         -- demás pide conteo: sin él no se sabe si está mal la cantidad o el costo, y revaluar inventa valor.
         (v.verdict = 'root_anomaly' AND v.all_box_counted AND NOT v.any_adjusted_later
          AND v.stock_target >= 0 AND v.reference_cost > 0) AS calculable
    FROM veredicto v
   WHERE v.verdict IS NOT NULL
)
SELECT w.tenant_id, w.id AS warehouse_id, pr.id AS product_id,
       p.kepler_code, p.sku, p.product_name, p.base_unit, p.verdict,
       p.kepler_stock, p.kepler_value, p.kepler_avg_cost, p.kepler_last_entry_cost,
       p.card_cost_today, p.card_cost_previous, p.card_suspect, p.card_previous_seen_at,
       p.network_avg_cost, p.network_branches,
       p.reference_cost, p.reference_source, p.avg_vs_reference,
       p.root_anomalies, p.anomalies, p.first_root_date, p.last_root_date, p.root_docs,
       p.unadjusted_missing_units, p.any_adjusted_later,
       CASE WHEN p.calculable THEN p.stock_target END AS stock_target,
       NOT p.calculable AS needs_count,
       -- Paso 1: poner existencia y valor en cero. Kepler saca (o mete) cada unidad a valor/existencia, así
       -- que con la existencia en cero queda en cero el valor. Sin existencia y con valor: meter 1 unidad (a
       -- cualquier costo) y sacarla deja los dos en cero.
       CASE WHEN p.kepler_stock > 0 THEN 'N-D-30'
            WHEN p.kepler_stock < 0 THEN 'N-A-30'
            WHEN p.kepler_value <> 0 THEN 'N-A-30 + N-D-30' END AS step1_doc,
       CASE WHEN p.kepler_stock <> 0 THEN abs(p.kepler_stock)
            WHEN p.kepler_value <> 0 THEN 1 END AS step1_qty,
       CASE WHEN p.kepler_stock <> 0 THEN p.kepler_avg_cost ELSE p.reference_cost END AS step1_unit_cost,
       -- Paso 2: cargar la existencia que debe haber al costo de referencia. Si pide conteo, la cantidad es
       -- la del conteo: no se dibuja.
       CASE WHEN p.reference_cost > 0 AND (NOT p.calculable OR p.stock_target > 0) THEN 'N-A-30' END AS step2_doc,
       CASE WHEN p.calculable AND p.stock_target > 0 THEN p.stock_target END AS step2_qty,
       CASE WHEN p.reference_cost > 0 AND (NOT p.calculable OR p.stock_target > 0) THEN p.reference_cost END AS step2_unit_cost,
       CASE WHEN p.calculable THEN round(p.stock_target * p.reference_cost, 2) END AS value_target,
       CASE WHEN p.calculable THEN round(p.stock_target * p.reference_cost - p.kepler_value, 2) END AS value_effect
  FROM plan p
  LEFT JOIN commercial.warehouses w ON w.kepler_code = p.kepler_code AND w.deleted_at IS NULL
  LEFT JOIN catalog.products pr ON pr.tenant_id = w.tenant_id AND pr.sku::text = p.sku AND pr.deleted_at IS NULL`;

const FUENTES = ['kepler_ods.kdij', 'kepler_ods.kdii', 'kepler_ods.kdik', 'kepler_ods.kdm1',
  'analytics.kepler_ficha_history', 'commercial.warehouses', 'catalog.products'];

async function faltantes(knex) {
  const r = await knex.raw(`SELECT f FROM unnest(?::text[]) f WHERE to_regclass(f) IS NULL`, [FUENTES]);
  return r.rows.map((x) => x.f);
}

async function asertar(knex) {
  const r = (await knex.raw(`
    SELECT
      (SELECT COALESCE(array_to_string(reloptions, ','), '') LIKE '%security_invoker=true%'
         FROM pg_class WHERE oid = 'analytics.v_kardex_entry_cost_anomaly'::regclass) AS inv_mov,
      (SELECT COALESCE(array_to_string(reloptions, ','), '') LIKE '%security_invoker=true%'
         FROM pg_class WHERE oid = 'analytics.v_kepler_cost_repair'::regclass) AS inv_rep,
      NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime')
        OR has_table_privilege('app_runtime', 'analytics.v_kardex_entry_cost_anomaly', 'SELECT') AS lee_mov,
      NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime')
        OR has_table_privilege('app_runtime', 'analytics.v_kepler_cost_repair', 'SELECT') AS lee_rep`)).rows[0];
  for (const [k, v] of Object.entries(r)) {
    if (v !== true) throw new Error(`[PQ.112.9] aserto fallido: ${k}`);
  }
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const faltan = await faltantes(knex);
  if (faltan.length) {
    // Sin ODS (entorno sin ingesta) no hay kardex que juzgar. No se falla: se dice.
    console.log(`[PQ.112.9] faltan ${faltan.join(', ')} — se omiten las vistas.`);
    return;
  }
  await knex.raw(MOVIMIENTOS);
  await knex.raw(ARREGLO);
  await knex.raw(`COMMENT ON VIEW analytics.v_kardex_entry_cost_anomaly IS
    '[PQ.112.9] Entradas de inventario capturadas en una unidad o a un precio que no son los de la ficha (del día o de hoy), con el promedio antes/después y la corrección. Derivada en vivo del ODS.'`);
  await knex.raw(`COMMENT ON VIEW analytics.v_kepler_cost_repair IS
    '[PQ.112.9] Plaza x producto con costo dañado en Kepler hoy y el arreglo sugerido en dos pasos (poner en cero al promedio vigente, cargar la existencia meta al costo de referencia). Sugerencia: no escribe en Kepler.'`);
  await knex.raw(`DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
      GRANT SELECT ON analytics.v_kardex_entry_cost_anomaly, analytics.v_kepler_cost_repair TO app_runtime;
    END IF;
  END $$`);
  await asertar(knex);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`DROP VIEW IF EXISTS analytics.v_kepler_cost_repair`);
  await knex.raw(`DROP VIEW IF EXISTS analytics.v_kardex_entry_cost_anomaly`);
};
