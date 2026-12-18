'use strict';
/**
 * `[PQ.99.1]` — Temporadas: la venta de CADA producto de la temporada-año, con el motivo por el que no
 * sale en la propuesta. Antes sólo se veía la venta de lo propuesto; lo confirmado que no salió en la
 * propuesta (casi todo lo de años anteriores) aparecía sin cifras, así que nadie podía ver por qué.
 *
 *   catalog.v_season_product_sales · NUEVA. El mismo cálculo de `v_season_candidates`, SIN el filtro,
 *                                    más `motivo`: NULL = entra a la propuesta; si no, por qué no.
 *   catalog.v_season_candidates     · se REDEFINE como «lo de arriba sin motivo». Mismas columnas, mismo
 *                                    orden y mismos tipos: la API y la pantalla de hoy no cambian.
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-12-17) ─────────────────────────────────────────────────
 *  · Navidad 2026: la mayor parte de lo confirmado para el año vino de la propuesta del año anterior y
 *    no sale en la de éste. La tira de la pantalla sólo contaba lo propuesto, así que decía muchos menos
 *    confirmados de los que Pedido marca (`decisionAplica`, `v_product_season_status`).
 *  · Por qué no salen, con la regla de hoy: sin venta en la ventana, venta menor a $5,000, menos del
 *    60 % de su año en la ventana, o sin nombre de temporada ni caída el mes siguiente.
 *  · Ninguna vista ni función depende de `v_season_candidates` (pg_depend): se puede redefinir. La
 *    leen la API (`temporadas.repo.ts`) y la prueba `test-newdb-pq94-temporadas*.js`; la bandeja de
 *    «Temporadas por confirmar» sólo la nombra en un comentario.
 *
 * ── El motivo, en el MISMO orden que el filtro de hoy y sobre las cifras SIN redondear ──────────────
 *  sin_venta     · no vendió en los meses de la ventana (NULL, nunca 0: no es lo mismo)
 *  venta_baja    · vendió menos de $5,000 en la ventana
 *  sin_base      · su año suma cero (devoluciones): la concentración no se puede calcular
 *  todo_el_anio  · menos del 60 % de su año cae en la ventana: se vende todo el año
 *  sin_senal     · ni su nombre es de la temporada ni se desplomó el mes siguiente (o ese mes no cerró)
 *  La prueba `test-newdb-pq991-temporadas-motivo.js` compara, renglón por renglón y en los dos sentidos,
 *  la vista vieja contra la nueva sobre la misma venta.
 *
 * ⚠️ DEUDA heredada (ley 5): los umbrales (5,000 · 0.6 · 0.25) siguen escritos en el SQL, como en PQ.94.
 *    Esta migración no los mueve: sólo dice cuál de ellos dejó fuera a cada producto.
 * ⚠️ DEUDA heredada (ley 2): `monto_neto` de `mv_sellout_monthly` mezcla Wincaja sin impuestos y Kepler
 *    con impuestos. La vista no afirma una base.
 *
 * Idempotente: CREATE OR REPLACE y GRANT se re-aplican. Corre en la transacción de la migración: crear,
 * dar permiso y redefinir pasan juntos o no pasa nada.
 *
 * @param { import("knex").Knex } knex
 */

const HOY_MX = `(now() AT TIME ZONE 'America/Mexico_City')::date`;

/** Las columnas de `v_season_candidates`, en su orden. ⛔ No se reordenan: CREATE OR REPLACE lo exige. */
const COLUMNAS = [
  'tenant_id', 'season_date_id', 'season_id', 'season_key', 'season_name', 'year', 'dates_status', 'sale_from', 'sale_to',
  'product_id', 'sku', 'nombre', 'sales_window', 'sales_12m', 'concentration', 'sales_next_month', 'collapsed_after',
  'name_match', 'decision', 'decided_at', 'base_months',
];

/** La proyección de PQ.94, tal cual (`20261110010537`, §5). */
const PROYECCION = `
    SELECT d.tenant_id, d.id AS season_date_id, d.season_id, s.key AS season_key, s.name AS season_name,
           d.year, d.status AS dates_status, d.sale_from, d.sale_to,
           v.product_id, v.sku, v.nombre,
           round(v.sales_window, 2) AS sales_window,
           round(v.sales_12m, 2) AS sales_12m,
           round(v.sales_window / NULLIF(v.sales_12m, 0), 4) AS concentration,
           round(coalesce(v.sales_next_month, 0), 2) AS sales_next_month,
           -- NULL = el mes siguiente no ha cerrado: no se puede decir si se desplomó.
           CASE WHEN m.post_closed THEN coalesce(v.sales_next_month, 0) < 0.25 * v.sales_window / m.n_months END AS collapsed_after,
           (s.name_hint IS NOT NULL AND v.nombre ~* s.name_hint) AS name_match,
           sp.decision, sp.decided_at,
           -- Con cuántos meses de venta se calculó «su año» (12 = completo). En las temporadas de 2025 sale menos:
           -- antes de 2025 no hay historia y la concentración sale INFLADA; la pantalla lo dice (revisión, hallazgo 3).
           m.base_months`;

/** El origen de PQ.94, tal cual: una LATERAL por temporada-año, para que filtrar por `season_date_id` calcule sólo esa. */
const ORIGEN = `
      FROM catalog.season_dates d
      JOIN catalog.seasons s ON s.tenant_id = d.tenant_id AND s.id = d.season_id AND s.deleted_at IS NULL AND s.active
      CROSS JOIN LATERAL (
        SELECT to_char(w.m_ini, 'YYYY-MM') AS m_ini,
               to_char(w.m_fin, 'YYYY-MM') AS m_fin,
               to_char(w.m_fin - interval '11 months', 'YYYY-MM') AS m_12,
               to_char(w.m_fin + interval '1 month', 'YYYY-MM') AS m_post,
               (w.m_fin + interval '2 months')::date <= ${HOY_MX} AS post_closed,
               ((date_part('year', w.m_fin) - date_part('year', w.m_ini)) * 12
                 + date_part('month', w.m_fin) - date_part('month', w.m_ini) + 1)::int AS n_months,
               -- Meses de la base con venta registrada: 12 preguntas por índice (no un conteo producto por producto,
               -- que llevaba la consulta de ~1 s a ~2-3 s, medido en prod el 2026-11-10).
               (SELECT count(*) FROM generate_series(w.m_fin - interval '11 months', w.m_fin, interval '1 month') gm
                 WHERE EXISTS (SELECT 1 FROM analytics.mv_sellout_monthly x
                                WHERE x.tenant_id = d.tenant_id AND x.year_month = to_char(gm, 'YYYY-MM')))::int AS base_months
          FROM catalog.fn_season_window_months(d.sale_from, d.sale_to) w
      ) m
      CROSS JOIN LATERAL (
        SELECT so.product_id, max(so.sku) AS sku, max(so.nombre) AS nombre,
               sum(so.monto_neto) FILTER (WHERE so.year_month BETWEEN m.m_ini AND m.m_fin) AS sales_window,
               sum(so.monto_neto) FILTER (WHERE so.year_month BETWEEN m.m_12 AND m.m_fin) AS sales_12m,
               sum(so.monto_neto) FILTER (WHERE so.year_month = m.m_post) AS sales_next_month
          FROM analytics.mv_sellout_monthly so
         WHERE so.tenant_id = d.tenant_id AND so.year_month BETWEEN m.m_12 AND m.m_post
         GROUP BY so.product_id
      ) v
      LEFT JOIN catalog.season_products sp
        ON sp.tenant_id = d.tenant_id AND sp.season_id = d.season_id AND sp.sku = v.sku AND sp.deleted_at IS NULL
     WHERE d.deleted_at IS NULL`;

/** El filtro de PQ.94, tal cual: lo que hoy entra a la propuesta. */
const FILTRO_PQ94 = `
       AND v.sales_window >= 5000
       AND v.sales_window / NULLIF(v.sales_12m, 0) >= 0.6
       AND ((s.name_hint IS NOT NULL AND v.nombre ~* s.name_hint)
            OR (m.post_closed AND coalesce(v.sales_next_month, 0) < 0.25 * v.sales_window / m.n_months))`;

/**
 * El motivo: la NEGACIÓN del filtro de PQ.94, condición por condición y en su orden, sobre las cifras SIN
 * redondear (4,999.999 no entra, como hoy). NULL ⇔ las tres condiciones del filtro dan TRUE: un NULL de SQL
 * en cualquiera de ellas deja fuera, igual que en el WHERE.
 */
const MOTIVO = `
           CASE WHEN v.sales_window IS NULL THEN 'sin_venta'
                WHEN NOT (v.sales_window >= 5000) THEN 'venta_baja'
                WHEN v.sales_12m IS NULL OR v.sales_12m = 0 THEN 'sin_base'
                WHEN NOT (v.sales_window / v.sales_12m >= 0.6) THEN 'todo_el_anio'
                WHEN NOT coalesce((s.name_hint IS NOT NULL AND v.nombre ~* s.name_hint)
                                  OR (m.post_closed AND coalesce(v.sales_next_month, 0) < 0.25 * v.sales_window / m.n_months), false)
                     THEN 'sin_senal'
           END AS motivo`;

/** La definición de PQ.94. El `down` la restaura y la prueba la compara contra la nueva. */
const CANDIDATOS_PQ94 = `
    CREATE OR REPLACE VIEW catalog.v_season_candidates WITH (security_invoker = true) AS${PROYECCION}${ORIGEN}${FILTRO_PQ94}`;

const COMENTARIO_CANDIDATOS_PQ94 = `COMMENT ON VIEW catalog.v_season_candidates IS
    '[PQ.94] Productos que la venta PROPONE para cada temporada-anio (sell-out canonico mv_sellout_monthly, grano mes; un mes entra si la ventana cubre la mitad de sus dias, fn_season_window_months): 60%+ de su venta de 12 meses en la ventana y $5,000+, y nombre de la temporada o desplome el mes siguiente. Propuesta, no decision: decide catalog.season_products. Filtrar por season_date_id.'`;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  await knex.raw(`
    CREATE OR REPLACE VIEW catalog.v_season_product_sales WITH (security_invoker = true) AS${PROYECCION},${MOTIVO}${ORIGEN}`);
  await knex.raw(`COMMENT ON VIEW catalog.v_season_product_sales IS
    '[PQ.99.1] La venta de cada producto en cada temporada-anio (mismo calculo que v_season_candidates, sin su filtro) y el motivo por el que no entra a la propuesta: sin_venta, venta_baja, sin_base, todo_el_anio, sin_senal; NULL = entra. Filtrar por season_date_id.'`);
  // `security_invoker`: quien lee `v_season_candidates` lee ESTA vista con sus permisos. Sin el GRANT, 42501.
  await knex.raw(`GRANT SELECT ON catalog.v_season_product_sales TO app_runtime`);

  await knex.raw(`
    CREATE OR REPLACE VIEW catalog.v_season_candidates WITH (security_invoker = true) AS
    SELECT ${COLUMNAS.join(', ')}
      FROM catalog.v_season_product_sales
     WHERE motivo IS NULL`);
  await knex.raw(`COMMENT ON VIEW catalog.v_season_candidates IS
    '[PQ.94 · PQ.99.1] Productos que la venta PROPONE para cada temporada-anio: los de v_season_product_sales sin motivo (60%+ de su venta de 12 meses en la ventana y $5,000+, y nombre de la temporada o desplome el mes siguiente). Propuesta, no decision: decide catalog.season_products. Filtrar por season_date_id.'`);
  await knex.raw(`GRANT SELECT ON catalog.v_season_candidates TO app_runtime`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`: la vista de candidatos vuelve a su definición de PQ.94 y la nueva se va. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(CANDIDATOS_PQ94);
  await knex.raw(COMENTARIO_CANDIDATOS_PQ94);
  await knex.raw(`GRANT SELECT ON catalog.v_season_candidates TO app_runtime`);
  await knex.raw(`DROP VIEW IF EXISTS catalog.v_season_product_sales`);
};
