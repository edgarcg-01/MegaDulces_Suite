'use strict';
/**
 * `[ICR.RD3a]` — **Lo que pasó a Prevención entra a la bandeja del seguimiento** (Edgar, 2026-12-14, D31, D34 y D34').
 *
 * El cierre del conteo y reconteo de diferencias (`[ICR.RD2]`) deja la clase `P` en lo que pasó a Prevención: el
 * reconteo no cuadró, nadie lo encontró, sobrante, o la hora de corte. La vista del seguimiento (`[ICR.SEG.2.2]`) no la
 * conocía y la ponía en `sin_diferencia`, o sea que la bandeja de Prevención no la vería y su rótulo mentiría.
 *
 * Cambia sólo eso, sobre la vista de `20261210092547` (la que sirve prod, medida el 2026-12-14):
 *  · `follow_up_group` = `prevencion` para la clase `P`.
 *  · `follow_up`: `sin_sembrar` mientras el folio no tiene lista; `queda_kepler` si la tiene y el producto no entró.
 * Las mismas columnas, en el mismo orden: `CREATE OR REPLACE` y los permisos se quedan.
 *
 * Compatible con el código desplegado: hoy ningún folio cierra con la clase `P` (ninguno abre el flujo de
 * diferencias), así que ninguna fila cambia de grupo. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const VISTA = 'commercial.v_inventory_count_followup';
const LISTAS_SEG = `'seguimiento_buscar', 'seguimiento_recontar'`;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const { rows: [abc] } = await knex.raw(`SELECT to_regclass('analytics.v_abc_class') AS r`);
  if (!abc.r) {
    console.log('[ICR.RD3a] sin analytics.v_abc_class en esta base: la vista del seguimiento no se toca');
    return;
  }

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
               WHEN r.close_class = 'P' THEN 'prevencion'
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
         AND t.list NOT IN (${LISTAS_SEG})
       GROUP BY 1, 2, 3
    ), siembra AS (
      SELECT t.tenant_id, t.count_id, t.item_id, t.id AS task_id, t.list, t.status, t.taken_by
        FROM commercial.inventory_count_recounts t
       WHERE t.list IN (${LISTAS_SEG})
    ), mapa AS (
      SELECT l.tenant_id, l.warehouse_id, l.product_id,
             array_agg(DISTINCT l.bin_code::text ORDER BY l.bin_code::text) AS map_bins
        FROM commercial.v_product_bin_location l
       GROUP BY 1, 2, 3
    )
    SELECT v.tenant_id, v.count_id, v.warehouse_id, v.item_id, v.product_id, v.sku, v.product_name,
           v.close_class, v.follow_up_group,
           CASE
             WHEN sm.list = 'seguimiento_buscar' THEN 'buscar'
             WHEN sm.list = 'seguimiento_recontar' THEN 'recontar'
             WHEN h.id IS NULL AND v.follow_up_group IN ('escrito_a_cero', 'contado_una_vez', 'quedo_como_kepler', 'prevencion')
               THEN 'sin_sembrar'
             WHEN v.follow_up_group IN ('escrito_a_cero', 'contado_una_vez') THEN 'merma'
             WHEN v.follow_up_group IN ('quedo_como_kepler', 'prevencion') THEN 'queda_kepler'
             ELSE 'sin_accion'
           END AS follow_up,
           a.abc_class,
           v.expected_qty, v.counted_qty, v.counted_source, v.variance_qty, v.unit_cost, v.variance_value,
           v.adjustment_qty, v.adjustment_action,
           (SELECT array_agg(DISTINCT x) FROM unnest(coalesce(cp.capturaron, '{}'::uuid[]) || coalesce(rc.recontaron, '{}'::uuid[])) x)
             AS counted_by,
           cp.counted_bins, m.map_bins,
           ul.unit_base, ul.u2_label AS unit_2_label, ul.f2 AS unit_2_factor, ul.u3_label AS unit_3_label, ul.f3 AS unit_3_factor,
           h.id AS followup_id, sm.task_id AS followup_task_id, sm.status AS followup_task_status, sm.taken_by AS followup_owner
      FROM valor v
      LEFT JOIN analytics.v_abc_class a
        ON a.tenant_id = v.tenant_id AND a.warehouse_id = v.warehouse_id AND a.product_id = v.product_id
      LEFT JOIN capturas cp ON cp.tenant_id = v.tenant_id AND cp.count_id = v.count_id AND cp.item_id = v.item_id
      LEFT JOIN recontaron rc ON rc.tenant_id = v.tenant_id AND rc.count_id = v.count_id AND rc.item_id = v.item_id
      LEFT JOIN mapa m ON m.tenant_id = v.tenant_id AND m.warehouse_id = v.warehouse_id AND m.product_id = v.product_id
      LEFT JOIN analytics.v_product_unit_ladder ul ON ul.sku = v.sku
      LEFT JOIN siembra sm ON sm.tenant_id = v.tenant_id AND sm.count_id = v.count_id AND sm.item_id = v.item_id
      LEFT JOIN commercial.inventory_count_followups h ON h.tenant_id = v.tenant_id AND h.count_id = v.count_id
  `);

  await knex.raw(`COMMENT ON VIEW ${VISTA} IS
    'ICR.RD3a - Seguimiento despues del cierre del 13+13, derivado. follow_up_group prevencion = clase P (paso a Prevencion en el reconteo de diferencias). follow_up: buscar / recontar (lo que la siembra puso en la lista, con las reglas de platform.business_definitions congeladas en commercial.inventory_count_followups) / sin_sembrar (el folio no tiene lista todavia) / merma / queda_kepler / sin_accion. variance_value NULL = no se pudo medir (sin costo o unidad en duda), nunca cero. abc_class es la de hoy. counted_by = quien conto en el inventario (sin las tareas del seguimiento). counted_source dice de donde sale counted_qty.'`);
  await knex.raw(`GRANT SELECT ON ${VISTA} TO app_runtime`);
  await knex.raw(`GRANT SELECT ON ${VISTA} TO dev_ro`);
  const { rows } = await knex.raw(`SELECT pg_get_viewdef(?::regclass) LIKE '%prevencion%' AS ok`, [VISTA]);
  if (!rows[0].ok) throw new Error('[ICR.RD3a] la vista no quedó con el grupo prevencion');
  console.log('[ICR.RD3a] la vista del seguimiento conoce la clase P (grupo prevencion)');
};

/** Deshace EXACTAMENTE lo que hizo el `up`: vuelve a la vista de `[ICR.SEG.2.2]` (mismas columnas). */
exports.down = async function down(knex) {
  await require('./20261210092547_icr_seg_2_2_la_vista_lee_la_siembra.js').up(knex);
};
