'use strict';
/**
 * `[UB.CR.4.1]` — **Cuánto se trabaja cada mueble**, derivado, para que el croquis pueda pintar el
 * piso en vez de dibujar cajas iguales. Una vista, grano (tenant, almacén, zona, pasillo, rack):
 * el mismo grano que el código de ubicación ya tiene, así que **sirve para cualquier sucursal el
 * día que capture la primera ubicación**, sin tocar nada más.
 *
 * ── Lo medido antes (sólo lectura contra pg-prod, 2026-12-08) ───────────────────────────────
 *  · La cifra que la maqueta pintaba —«unidades vendidas»— **no se puede sumar**: en 90 días la
 *    venta trae PZA (3.4 M), PAQ (2.8 M), KG (457 mil), CJA, CUB y 11,226 renglones con la unidad
 *    sucia («250», «400», «500»). Sumarlas mezcla piezas con kilos. Por eso esta vista **no
 *    publica unidades**: publica **visitas**, que es cuántas veces se vendió algo que vive ahí.
 *    El árbitro de unidades es `VERDAD_ABSOLUTA.md` §31: son TRES unidades, no una.
 *  · **441 de 2,160 productos de La Piedad Abastos viven en más de un mueble** (405 en dos, 31 en
 *    tres, 5 en cuatro). La venta de esos no es de un solo mueble, así que la vista **declara**
 *    `productos_compartidos` por mueble en vez de repartir a ojo (ADR-056).
 *  · Costo medido con `EXPLAIN (ANALYZE)` sobre el almacén 02, con la base descargada:
 *    **99 ms** la consulta entera (7 ms el lado de ubicaciones, 94 ms el de ventas, índice
 *    `ix_sales_daily_wh_date`). ⚠️ Las primeras corridas dieron 43–385 s: eran **el entorno**
 *    —un `REFRESH MATERIALIZED VIEW CONCURRENTLY` ajeno y tres consultas mías colgadas—, no el SQL.
 *
 * ⭐ Vista, no tabla (regla principal: derivar, no copiar). No hay nada que mantener ni que
 *    refrescar: la alimentan `commercial.v_product_bin_location` y `analytics.sales_daily`, que ya
 *    existen y ya se mantienen solas.
 *
 * ⛔ La ventana es **fija, 90 días corridos hasta hoy**, y el nombre de cada columna lo dice. Si
 *    alguna pantalla necesita otra ventana, eso es un parámetro de una consulta, no de una vista.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const VISTA = 'commercial.v_warehouse_fixture_activity';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  await knex.raw(`
    CREATE OR REPLACE VIEW ${VISTA}
    WITH (security_invoker = true) AS
    WITH ubicado AS (
      -- Un renglón por (mueble, producto). El mueble es (zona, pasillo, rack): el nivel no entra,
      -- porque el entrepaño no es un mueble distinto -- es una repisa del mismo.
      SELECT l.tenant_id, l.warehouse_id, l.zona, l.pasillo, l.rack, l.product_id
        FROM commercial.v_product_bin_location l
       WHERE l.zona IS NOT NULL AND l.pasillo IS NOT NULL AND l.rack IS NOT NULL
       GROUP BY 1, 2, 3, 4, 5, 6
    ), cuantos_muebles AS (
      -- En cuántos muebles de SU almacén vive cada producto. 1 = la cifra del mueble es suya sola.
      SELECT tenant_id, warehouse_id, product_id, count(*) AS muebles
        FROM ubicado GROUP BY 1, 2, 3
    ), venta AS (
      SELECT s.tenant_id, s.warehouse_id, s.product_id,
             sum(s.tickets)::bigint         AS visitas,
             count(DISTINCT s.sale_date)    AS dias_con_venta,
             max(s.sale_date)               AS ultima_venta
        FROM analytics.sales_daily s
       WHERE s.sale_date >= current_date - 90
       GROUP BY 1, 2, 3
    )
    SELECT u.tenant_id,
           u.warehouse_id,
           u.zona,
           u.pasillo,
           u.rack,
           -- El código del mueble, con el mismo formato que la etiqueta pegada en el piso.
           (u.zona || u.pasillo || lpad(u.rack::text, 2, '0'))::text          AS mueble,
           count(*)::int                                                      AS productos,
           count(*) FILTER (WHERE m.muebles > 1)::int                         AS productos_compartidos,
           count(*) FILTER (WHERE v.visitas IS NULL)::int                     AS productos_sin_venta_90d,
           coalesce(sum(v.visitas), 0)::bigint                                AS visitas_90d,
           coalesce(max(v.dias_con_venta), 0)::int                            AS dias_con_venta_90d,
           max(v.ultima_venta)                                                AS ultima_venta
      FROM ubicado u
      JOIN cuantos_muebles m
        ON m.tenant_id = u.tenant_id AND m.warehouse_id = u.warehouse_id AND m.product_id = u.product_id
      LEFT JOIN venta v
        -- ⛔ El tenant va en el JOIN, no sólo en el WHERE de quien consulte: \`sales_daily\` no tiene
        -- RLS (medido: relrowsecurity = false), así que la frontera la pone esta liga.
        ON v.tenant_id = u.tenant_id AND v.warehouse_id = u.warehouse_id AND v.product_id = u.product_id
     GROUP BY 1, 2, 3, 4, 5
  `);

  await knex.raw(`COMMENT ON VIEW ${VISTA} IS
    'UB.CR.4.1 - Trabajo de cada mueble en 90 dias, derivado. visitas_90d = veces que se vendio algo ubicado ahi (NO unidades: la unidad no es una sola, VERDAD_ABSOLUTA 31). productos_compartidos declara cuantos de sus productos viven tambien en otro mueble.'`);

  // Los mismos dos roles que ya leen `v_product_bin_location`, medido antes de escribir esto.
  await knex.raw(`GRANT SELECT ON ${VISTA} TO app_runtime`);
  await knex.raw(`GRANT SELECT ON ${VISTA} TO dev_ro`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`DROP VIEW IF EXISTS ${VISTA}`);
};
