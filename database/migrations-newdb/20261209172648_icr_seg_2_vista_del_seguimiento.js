'use strict';
/**
 * `[ICR.SEG.0.2]` — **El seguimiento después del inventario, derivado**: de cada producto de un folio cerrado con el
 * cierre del 13+13, qué le toca (buscar, recontar, merma o se queda como Kepler), cuánto pesa su diferencia, quién lo
 * contó, dónde se contó y dónde dice el mapa que vive. Es la capa C0 de las dos pantallas del anexo de Prevención
 * (`FASE_ICR_ANEXO_PREVENCION_Y_DEPURACION_2026-12-03.md`, «El seguimiento después del inventario»).
 *
 * ── La regla (Edgar, 2026-12-09) ────────────────────────────────────────────────────────────
 *  · Sólo entran productos **A** de la clase ABC del almacén (`analytics.v_abc_class`): «no mandar a recontar todo,
 *    darle prioridad a los A».
 *  · Y sólo con diferencia de **$500 o más sin IVA** (D1), al costo que el cierre guardó (`unit_cost`).
 *  · **buscar**: lo que el cierre escribió a cero porque nadie lo encontró (clase D ajustada).
 *  · **recontar**: lo que se ajustó a un solo conteo sin confirmar (C0, C1, C2, A2) y lo que se quedó como Kepler
 *    sin confirmar (CX, DV, U, N, y D cuando el cierre fue «sólo lo confirmado»).
 *  · **merma**: lo escrito que no entra a la lista (B y C, o menos de $500): la escritura se queda (D8, firmada).
 *  · **queda_kepler**: lo que no se escribió y no entra a la lista: Kepler se queda como estaba.
 *  · **sin_accion**: lo confirmado (A1, B), los negativos que se quedan (E1), sin clave (K) y sin diferencia.
 *  · ⛔ Lo que no se puede medir no se dibuja como cero (regla 11): sin costo, o con la unidad en duda (U, N), la
 *    diferencia no tiene valor (`variance_value` NULL) y un producto A así ENTRA a la lista en vez de quedarse fuera.
 *
 * ── Lo medido antes (sólo lectura contra pg-prod, 2026-12-09, INV-2026-00027) ───────────────
 *  · La consulta de esta vista para el folio tarda ~1 s (la clase ABC se calcula al momento) y da 3,287 renglones.
 *  · La lista sale de 132 productos A: 21 a buscar y 111 a recontar (50 contados una vez, 61 que se quedaron como
 *    Kepler). El plan del anexo contaba 138 con el costo escrito en Kepler y sin el corte de $500 en lo que se quedó
 *    como Kepler; la vista usa el costo que guardó el cierre y aplica el corte parejo.
 *  · 4 productos que se quedaron como Kepler no tienen clase ABC (sobrantes sin costo): quedan fuera y se ven con
 *    `abc_class` NULL.
 *
 * ⚠️ La clase ABC es la de HOY, no la del día del cierre: un producto puede entrar o salir de la lista si cambia su
 *    clase. La lista que la sucursal recibe se fija cuando se siembran sus tareas (C1), no aquí.
 * ⚠️ `counted_source` dice de dónde sale `counted_qty`: `cierre` (el modelo, guardado desde ICR.SEG.0.1),
 *    `nadie_lo_encontro` (0), `fijado_al_cierre` (lo que el cierre escribió) o `primera_captura` (`count_1`, la
 *    casilla de la captura: el folio que cerró antes de ICR.SEG.0.1 no guardó lo contado de lo que no ajustó).
 *
 * ⭐ Vista, no tabla (regla principal: derivar, no copiar). `security_invoker`: el RLS de las tablas del conteo
 *    aplica a quien la lea.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const VISTA = 'commercial.v_inventory_count_followup';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  await knex.raw(`
    CREATE OR REPLACE VIEW ${VISTA}
    WITH (security_invoker = true) AS
    WITH renglon AS (
      SELECT i.tenant_id, i.count_id, c.warehouse_id, i.id AS item_id, i.product_id,
             p.sku::text AS sku, coalesce(p.description, p.nombre)::text AS product_name,
             i.close_class, i.close_counted_qty, i.expected_qty, i.count_1, i.final_qty,
             i.adjustment_qty, i.adjustment_action, i.unit_cost
        FROM commercial.inventory_count_items i
        JOIN commercial.inventory_counts c ON c.id = i.count_id AND c.tenant_id = i.tenant_id
        LEFT JOIN catalog.products p ON p.id = i.product_id AND p.tenant_id = i.tenant_id
       WHERE i.close_class IS NOT NULL
    ), grupo AS (
      SELECT r.*,
             CASE
               WHEN r.close_class = 'D' AND r.adjustment_action = 'ajusta' THEN 'escrito_a_cero'
               WHEN r.close_class IN ('C0', 'C1', 'C2', 'A2') AND r.adjustment_action = 'ajusta' THEN 'contado_una_vez'
               WHEN r.close_class IN ('CX', 'DV', 'U', 'N', 'C0', 'C1', 'C2', 'A2', 'D') THEN 'quedo_como_kepler'
               WHEN r.close_class IN ('A1', 'B') THEN 'confirmado'
               WHEN r.close_class = 'E1' THEN 'negativo'
               WHEN r.close_class = 'K' THEN 'sin_clave'
               ELSE 'sin_diferencia'
             END AS follow_up_group,
             CASE
               WHEN r.close_counted_qty IS NOT NULL THEN r.close_counted_qty
               WHEN r.close_class IN ('D', 'DV') THEN 0::numeric
               WHEN r.adjustment_action = 'ajusta' THEN r.final_qty
               ELSE r.count_1
             END AS counted_qty,
             CASE
               WHEN r.close_counted_qty IS NOT NULL THEN 'cierre'
               WHEN r.close_class IN ('D', 'DV') THEN 'nadie_lo_encontro'
               WHEN r.adjustment_action = 'ajusta' THEN 'fijado_al_cierre'
               WHEN r.count_1 IS NOT NULL THEN 'primera_captura'
             END AS counted_source
        FROM renglon r
    ), valor AS (
      SELECT g.*,
             g.counted_qty - coalesce(g.expected_qty, 0) AS variance_qty,
             CASE WHEN g.close_class IN ('U', 'N') THEN NULL
                  ELSE round(abs(g.counted_qty - coalesce(g.expected_qty, 0)) * g.unit_cost, 2)
             END AS variance_value
        FROM grupo g
    ), capturas AS (
      -- Lo capturado que nadie deshizo: dónde se encontró (cantidad > 0) y quién lo contó.
      SELECT s.tenant_id, s.count_id, s.item_id,
             array_agg(DISTINCT s.applied_by) FILTER (WHERE s.applied_by IS NOT NULL) AS capturaron,
             array_agg(DISTINCT b.code::text ORDER BY b.code::text) FILTER (WHERE s.quantity > 0) AS counted_bins
        FROM commercial.inventory_count_scan_log s
        LEFT JOIN commercial.warehouse_bins b ON b.id = s.bin_id AND b.tenant_id = s.tenant_id
       WHERE s.capture_kind = 'add'
         AND NOT EXISTS (SELECT 1 FROM commercial.inventory_count_scan_log u
                          WHERE u.tenant_id = s.tenant_id AND u.count_id = s.count_id
                            AND u.capture_kind = 'undo' AND u.undoes_scan_uuid = s.scan_uuid)
       GROUP BY 1, 2, 3
    ), recontaron AS (
      SELECT t.tenant_id, t.count_id, t.item_id, array_agg(DISTINCT t.recounted_by) AS recontaron
        FROM commercial.inventory_count_recounts t
       WHERE t.status = 'hecha' AND t.recounted_by IS NOT NULL AND t.item_id IS NOT NULL
       GROUP BY 1, 2, 3
    ), mapa AS (
      SELECT l.tenant_id, l.warehouse_id, l.product_id,
             array_agg(DISTINCT l.bin_code::text ORDER BY l.bin_code::text) AS map_bins
        FROM commercial.v_product_bin_location l
       GROUP BY 1, 2, 3
    )
    SELECT v.tenant_id, v.count_id, v.warehouse_id, v.item_id, v.product_id, v.sku, v.product_name,
           v.close_class, v.follow_up_group,
           CASE
             WHEN v.follow_up_group = 'escrito_a_cero' AND a.abc_class = 'A'
                  AND (v.variance_value >= 500 OR v.variance_value IS NULL) THEN 'buscar'
             WHEN v.follow_up_group IN ('contado_una_vez', 'quedo_como_kepler') AND a.abc_class = 'A'
                  AND (v.variance_value >= 500 OR v.variance_value IS NULL) THEN 'recontar'
             WHEN v.follow_up_group IN ('escrito_a_cero', 'contado_una_vez') THEN 'merma'
             WHEN v.follow_up_group = 'quedo_como_kepler' THEN 'queda_kepler'
             ELSE 'sin_accion'
           END AS follow_up,
           a.abc_class,
           v.expected_qty, v.counted_qty, v.counted_source, v.variance_qty, v.unit_cost, v.variance_value,
           v.adjustment_qty, v.adjustment_action,
           (SELECT array_agg(DISTINCT x) FROM unnest(coalesce(cp.capturaron, '{}'::uuid[]) || coalesce(rc.recontaron, '{}'::uuid[])) x)
             AS counted_by,
           cp.counted_bins, m.map_bins,
           ul.unit_base, ul.u2_label AS unit_2_label, ul.f2 AS unit_2_factor, ul.u3_label AS unit_3_label, ul.f3 AS unit_3_factor
      FROM valor v
      LEFT JOIN analytics.v_abc_class a
        ON a.tenant_id = v.tenant_id AND a.warehouse_id = v.warehouse_id AND a.product_id = v.product_id
      LEFT JOIN capturas cp ON cp.tenant_id = v.tenant_id AND cp.count_id = v.count_id AND cp.item_id = v.item_id
      LEFT JOIN recontaron rc ON rc.tenant_id = v.tenant_id AND rc.count_id = v.count_id AND rc.item_id = v.item_id
      LEFT JOIN mapa m ON m.tenant_id = v.tenant_id AND m.warehouse_id = v.warehouse_id AND m.product_id = v.product_id
      LEFT JOIN analytics.v_product_unit_ladder ul ON ul.sku = v.sku
  `);

  await knex.raw(`COMMENT ON VIEW ${VISTA} IS
    'ICR.SEG.0.2 - Seguimiento despues del cierre del 13+13, derivado. follow_up: buscar / recontar (solo A y diferencia >= 500 sin IVA, o sin valor medible) / merma / queda_kepler / sin_accion. variance_value NULL = no se pudo medir (sin costo o unidad en duda), nunca cero. abc_class es la de hoy. counted_source dice de donde sale counted_qty.'`);

  // Los mismos dos roles que ya leen `v_abc_class` y `v_product_bin_location`, medido antes de escribir esto.
  await knex.raw(`GRANT SELECT ON ${VISTA} TO app_runtime`);
  await knex.raw(`GRANT SELECT ON ${VISTA} TO dev_ro`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`DROP VIEW IF EXISTS ${VISTA}`);
};
