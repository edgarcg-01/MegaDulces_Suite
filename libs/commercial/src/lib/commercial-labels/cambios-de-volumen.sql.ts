/**
 * `[CPK.1.7.6]` (D21) Los precios por volumen que la Suite ya vio en Kepler, con la forma de un renglón de la bitácora.
 *
 * Kepler no deja bitácora de estos cambios (forma `pv_costos2`), así que la tienda no se enteraba. Salen del cambio
 * aprobado que el testigo cerró, y se suman a la consulta de donde salen el aviso, la lista y el envío a mano: sumarlos
 * al aviso ya escrito no sirve, porque la corrida siguiente reemplaza sus conteos.
 *
 *  · Cuenta lo que cambia el PAPEL: el primer nivel de la unidad (menor «desde» de 2 o más, con precio), que es el que
 *    imprime `analytics.v_label_prices`. Si sólo se mueve un nivel de más arriba, la etiqueta sigue bien y no se avisa.
 *  · «Después» es lo que se vio en Kepler, no lo que se aprobó: pueden diferir (`match = 'different'`).
 *  · El día es el del CIERRE. `captured_at` guarda desde cuándo se veía y puede caer en un día cuyo aviso ya salió.
 *
 *  · `[CPK.1.8.4]` De una ficha única cuentan también las unidades que Kepler movió de paso. Su casilla sólo trae el precio,
 *    y sólo de los niveles que cambian: la escala completa sale de lo que se leyó al proponer (`inputs.servers`), o un nivel
 *    de arriba pasaría por el primero. El precio normal no se toca aquí: ése ya lo trae la bitácora.
 *
 * Parámetros: plaza, plaza, día (`YYYY-MM-DD`).
 */
export const CAMBIOS_DE_VOLUMEN_SQL = `
  SELECT x.sku, x.nombre AS name, x.unidad, x.precio_anterior, x.precio_nuevo,
         round(x.precio_nuevo - x.precio_anterior, 2) AS delta, false AS es_baja, x.hora,
         jsonb_build_object('desde_anterior', x.desde_anterior, 'desde_nuevo', x.desde_nuevo) AS volumen
    FROM (
      SELECT c.product_code AS sku,
             (SELECT nullif(btrim(k.c2), '') FROM kepler_ods.kdii k WHERE k.sucursal = ? AND k.c1 = c.product_code LIMIT 1) AS nombre,
             n.unidad, to_char(c.cerrado, 'HH24:MI:SS') AS hora,
             (array_agg(round(n.precio_a, 2) ORDER BY n.desde_a, n.precio_a) FILTER (WHERE n.desde_a > 1 AND n.precio_a > 0))[1] AS precio_anterior,
             (array_agg(n.desde_a            ORDER BY n.desde_a, n.precio_a) FILTER (WHERE n.desde_a > 1 AND n.precio_a > 0))[1] AS desde_anterior,
             (array_agg(round(n.precio_d, 2) ORDER BY n.desde_d, n.precio_d) FILTER (WHERE n.desde_d > 1 AND n.precio_d > 0))[1] AS precio_nuevo,
             (array_agg(n.desde_d            ORDER BY n.desde_d, n.precio_d) FILTER (WHERE n.desde_d > 1 AND n.precio_d > 0))[1] AS desde_nuevo
        FROM (
          SELECT p.id, p.tenant_id, p.product_code, p.kind, p.inputs, ?::text AS plaza,
                 coalesce(st.changed_at, p.captured_at) AT TIME ZONE 'America/Mexico_City' AS cerrado
            FROM commercial.product_price_changes p
            LEFT JOIN LATERAL (
              SELECT max(s.changed_at) AS changed_at FROM analytics.state_transitions s
               WHERE s.tenant_id = p.tenant_id AND s.entity_id = p.id::text
                 AND s.entity_table = 'commercial.product_price_changes' AND s.to_status = 'captured'
            ) st ON true
           WHERE p.kind IN ('volume', 'price_sheet') AND p.status = 'captured'
        ) c
        JOIN LATERAL (
          WITH f AS (
            SELECT x.row_key, split_part(x.row_key, '|', 1) AS unidad, x.field, x.old_value, x.planned_value, x.observed_value
              FROM commercial.product_price_change_fields x
             WHERE x.tenant_id = c.tenant_id AND x.change_id = c.id AND x.server = c.plaza AND x.kepler_table = 'kdpv_prod_util'
          ), editadas AS (SELECT DISTINCT unidad FROM f WHERE field = 'c4')
          SELECT f.unidad, f.row_key,
                 floor(max(nullif(f.old_value, '')::numeric) FILTER (WHERE f.field = 'c4'))::int AS desde_a,
                 max(nullif(f.old_value, '')::numeric) FILTER (WHERE f.field = 'c7') AS precio_a,
                 floor(max(nullif(coalesce(f.observed_value, f.planned_value), '')::numeric) FILTER (WHERE f.field = 'c4'))::int AS desde_d,
                 max(nullif(coalesce(f.observed_value, f.planned_value), '')::numeric) FILTER (WHERE f.field = 'c7') AS precio_d
            FROM f JOIN editadas USING (unidad)
           GROUP BY f.unidad, f.row_key
          UNION ALL
          SELECT t->>'unidad', (t->>'unidad') || '|' || (t->>'nivel'),
                 floor((t->>'desde')::numeric)::int, (t->>'precio')::numeric, floor((t->>'desde')::numeric)::int,
                 coalesce(nullif(coalesce(f.observed_value, f.planned_value), '')::numeric, (t->>'precio')::numeric)
            FROM jsonb_array_elements(c.inputs->'servers') s
           CROSS JOIN LATERAL jsonb_array_elements(s->'tramos') t
            LEFT JOIN f ON f.row_key = (t->>'unidad') || '|' || (t->>'nivel') AND f.field = 'c7'
           WHERE c.kind = 'price_sheet' AND s->>'servidor' = c.plaza
             AND t->>'unidad' IN (SELECT unidad FROM f WHERE unidad NOT IN (SELECT unidad FROM editadas))
        ) n ON true
       WHERE c.cerrado::date = ?::date
       GROUP BY c.id, c.product_code, c.cerrado, n.unidad
    ) x
   WHERE (x.precio_anterior, x.desde_anterior) IS DISTINCT FROM (x.precio_nuevo, x.desde_nuevo)`;

/** Lo que vale una etiqueta nueva: más de un centavo o, en un precio por volumen, otra cantidad, uno que nace o uno que se quita. */
export const valeEtiquetaSql = (pisoDelta: number): string =>
  `(abs(delta) > ${pisoDelta} OR (volumen IS NOT NULL AND (delta IS NULL OR volumen->'desde_anterior' IS DISTINCT FROM volumen->'desde_nuevo')))`;
