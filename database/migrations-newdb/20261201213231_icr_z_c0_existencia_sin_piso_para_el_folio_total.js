'use strict';
/**
 * `[ICR.Z0.1]` — **El libro contra el que se cuenta, con sus NEGATIVOS**:
 * `analytics.v_inventory_count_book` (`derive-no-copy` sobre `kepler_ods.kdil`, regla 1 / ADR-056).
 *
 * ── Por qué existe, y por qué APARTE de `analytics.v_erp_stock_on_hand` ─────────────────────
 * El inventario total con «cuadre a cero» (plan `FASE_ICR_PLAN_CUADRE_A_CERO.md`, etapa 3) congela
 * en el corte **todos** los productos con existencia distinta de cero, **negativos incluidos**: un
 * −5 que nadie encuentra en el anaquel pasa a 0 y ese ajuste es tan real como un faltante. Hoy la
 * siembra del folio (`inventory-count.service.ts`, `openCount`) lee `v_erp_stock_on_hand`, que
 * **aplasta los negativos a 0** con `GREATEST(sum(c4 + c8 - c9), 0)` (mig `20261201151248`, l. 76):
 * un negativo sin ubicación no entra al folio y uno con ubicación entra con teórico 0, falso.
 *
 * ⛔ **No se le quita el piso a la vista compartida** (principio 3 del §14.1 del plan): la leen
 * Existencia, el pedido, el BI de almacén, Thot, `v_abc_capital` y `v_erp_stock_truth`; quitarle el
 * `GREATEST` cambiaría números ajenos sin su antes/después (regla 15). Esta vista es la MISMA
 * fuente y la MISMA fórmula con dos diferencias, y sólo dos:
 *   1. **sin piso**: `sum(c4 + c8 - c9)` tal cual, con su signo;
 *   2. **sólo ≠ 0** (`HAVING`): el universo de la etapa 3. Lo que está en cero no es «libro».
 * Mismas columnas y mismos nombres que la hermana, para que la siembra cambie de vista y no de forma.
 *
 * ── Lo que deja FUERA, declarado (regla 11) ──────────────────────────────────────────────────
 *  · **La pierna de RUTAS** (`runner.existencias_ruta`, la foránea del consolidado) **no está**:
 *    (a) no es `kepler_ods` sino una tabla foránea con otra fuente; (b) `app_runtime` no tiene
 *    `USAGE` sobre el schema `runner` y la foránea sólo tiene user mapping para `postgres` (medido
 *    hoy): con `security_invoker` la vista entera fallaría al leerla; (c) el folio total es de una
 *    SUCURSAL (tienda + bodega); las camionetas las cuenta Ruta Directa con su propio proceso.
 *    Quien necesite la existencia de una camioneta la sigue leyendo en `v_erp_stock_on_hand`.
 *  · **El corte del CEDIS (`00`) se conserva idéntico** al de la hermana (EX.10): `kdil.c9` no
 *    cuenta los traspasos del CEDIS y sin el corte publica ~16x de más. ⚠️ La existencia del CEDIS
 *    sigue siendo una APROXIMACIÓN; un folio total del CEDIS no se siembra de aquí sin resolverlo.
 *  · Los pseudo-SKU `00001` / `00002` / `00022` (ventas al 0 %, etc.), igual que la hermana.
 *  · Los SKU de `kdil` que **no existen en `catalog.products`** (o están borrados): no tienen
 *    `product_id` y el folio no los puede sembrar. Se miden en el script de verificación.
 *  · Sólo el almacén PRINCIPAL de cada sucursal (`kdil.c1 = sucursal`), igual que la hermana.
 *
 * ── Lo medido antes (sólo lectura, pg-prod `system_identifier` 7688376744939610156, 2026-12-01) ──
 *  · `kdil` del almacén principal: 0 filas con existencia NULL y 0 con `0 < |c4+c8-c9| < 0.001`:
 *    el `HAVING <> 0` no mete ruido de flotante ni pierde filas por NULL.
 *  · `analytics.resolved_product_box_factor`: 11,418 filas = 11,418 llaves (tenant, producto): el
 *    LEFT JOIN no duplica renglones de `kdil` (si duplicara, la suma saldría multiplicada).
 *  · `catalog.products` y `commercial.warehouses` tienen RLS FORZADO (`tenant_id =
 *    current_tenant_id()`): la vista es `security_invoker`, como `v_product_bin_location`, y quien la
 *    lee ve lo suyo. `app_runtime` tiene SELECT sobre las cinco relaciones que lee.
 *  · Contra el testigo A2 de `analisis-cuadre-a-cero.js` (kdil crudo) y contra la hermana, con el
 *    SELECT de esta migración corrido como subconsulta (`database/scripts/icr/
 *    verifica-libro-y-documentos-del-corte.js`):
 *      suc   A2 pos/neg     vista pos/neg   diferencia = pseudo-SKU + SKU sin ficha (pos/neg)
 *      01    3394 / 794     3385 / 781      2 + 20 (12 negativos)
 *      02    2875 / 338     2872 / 335      2 +  4 ( 2)
 *      03    3099 / 498     3095 / 487      2 + 13 (10)
 *      04    2035 / 219     2029 / 217      2 +  6 ( 2)
 *      05    2309 / 191     2302 / 189      1 +  8 ( 2)
 *      06    3066 / 363     3061 / 353      1 + 14 ( 9)
 *      07    2701 / 268     2698 / 261      1 +  9 ( 6)
 *      08    3015 / 408     3009 / 403      1 + 10 ( 5)
 *      00    (A2 no mide el CEDIS)   354 / 53
 *    Puente A2 → vista, producto por producto: 0 faltan, 0 sobran, 0 cantidades distintas en las 8.
 *    Contra la hermana: 22,805 positivos idénticos; los 3,079 negativos están allá en 0 (aplastados).
 *    ⛔ Control negativo (regla 12): la hermana pasada por el mismo puente sale ROJO en las 8 (le
 *    faltan los 3,026 negativos de 01–08); y este `up` con el piso puesto a propósito FALLA (antes de
 *    agregar `negativos_perdidos` pasaba: el control no medía lo que tenía que medir).
 *    Siembra de un almacén (Yurécuaro): 2,246 renglones, 217 negativos, 31 ms.
 *
 * Sin tablas, sin filas, sin índices. Idempotente (`CREATE OR REPLACE VIEW`).
 *
 * @param { import("knex").Knex } knex
 */

const VISTA = 'analytics.v_inventory_count_book';

/** El corte del CEDIS, copiado TEXTUAL de `20261201151248` (EX.10). Si allá cambia, cambia aquí. */
const CORTE_CEDIS = `AND (w.kepler_code <> '00'::text
         OR GREATEST(k.c6, k.c7)::date >= (SELECT min(c.cutover_date)
                                             FROM analytics.v_branch_erp_cutover c
                                            WHERE c.kepler_code = '00'::text))`;

const SELECT_SQL = `
 SELECT w.tenant_id, w.id AS warehouse_id, w.code AS warehouse_code, pr.id AS product_id, pr.sku,
    sum(k.c4 + k.c8 - k.c9)::numeric AS qty_stock_units,
    GREATEST(COALESCE(max(bfx.box_factor), 1::numeric), 1::numeric) AS display_box_factor,
    'kepler'::text AS unit_source, 'kepler_ods'::text AS source
   FROM kepler_ods.kdil k
     JOIN commercial.warehouses w
       ON w.kepler_code = k.sucursal AND w.deleted_at IS NULL
     JOIN catalog.products pr
       ON pr.tenant_id = w.tenant_id AND pr.sku::text = btrim(k.c3) AND pr.deleted_at IS NULL
     LEFT JOIN analytics.resolved_product_box_factor bfx
       ON bfx.tenant_id = pr.tenant_id AND bfx.product_id = pr.id
  WHERE (k.sucursal = k.c1) IS TRUE
    AND (btrim(k.c3) <> ALL (ARRAY['00001'::text, '00002'::text, '00022'::text]))
    ${CORTE_CEDIS}
  GROUP BY w.tenant_id, w.id, w.code, pr.id, pr.sku
 HAVING sum(k.c4 + k.c8 - k.c9) <> 0::double precision`;

exports.VISTA = VISTA;
exports.SELECT_SQL = SELECT_SQL;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`SET LOCAL statement_timeout = '180s'`);

  // `kepler_ods.*` lo crea la ingesta, no una migración: sin moldes la vista no compila (base de
  // pruebas vacía). Se omite CON aviso, como `[IC.26]`; quien la lea con to_regclass lo DECLARA.
  const [{ ok }] = (
    await knex.raw(`SELECT (to_regclass('kepler_ods.kdil') IS NOT NULL
                        AND to_regclass('analytics.resolved_product_box_factor') IS NOT NULL
                        AND to_regclass('analytics.v_branch_erp_cutover') IS NOT NULL) AS ok`)
  ).rows;
  if (!ok) {
    // eslint-disable-next-line no-console
    console.log(`  ⚠ [ICR.Z0.1] falta kepler_ods.kdil o sus vecinas — ${VISTA} omitida`);
    return;
  }

  await knex.raw(`CREATE OR REPLACE VIEW ${VISTA} WITH (security_invoker = true) AS ${SELECT_SQL}`);
  await knex.raw(`COMMENT ON VIEW ${VISTA} IS
    '[ICR.Z0.1] Libro contra el que se cuenta un folio TOTAL: misma fuente y formula que analytics.v_erp_stock_on_hand (kdil c4+c8-c9, almacen principal, corte del CEDIS, sin pseudo-SKU) pero SIN piso en 0 y solo existencia <> 0: los NEGATIVOS entran (cuadre a cero, etapa 3). Aparte para no cambiar los numeros de quien lee la hermana. Sin la pierna de rutas (foranea runner, sin permiso para app_runtime). derive-no-copy.'`);
  await knex.raw(`GRANT SELECT ON ${VISTA} TO app_runtime`);
  await knex.raw(`DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dev_ro') THEN
    EXECUTE 'GRANT SELECT ON ${VISTA} TO dev_ro'; END IF; END $$`);

  // ⛔ ADR-057: security_invoker no sobrevive a un CREATE OR REPLACE hecho por otro; se verifica.
  const [{ opts }] = (
    await knex.raw(`SELECT array_to_string(reloptions, ',') AS opts FROM pg_class WHERE oid = '${VISTA}'::regclass`)
  ).rows;
  if (!opts || !opts.includes('security_invoker=true')) {
    throw new Error(`[ICR.Z0.1] ${VISTA} quedó sin security_invoker`);
  }

  // Control contra la hermana, en la misma transacción: todo lo POSITIVO de aquí tiene que ser
  // exactamente lo positivo de v_erp_stock_on_hand (pierna kepler), y todo lo negativo de aquí tiene
  // que estar en la hermana como 0. Y los NEGATIVOS tienen que ser los que `kdil` tiene (sin el CEDIS,
  // cuyo corte no se repite aquí): sin esa cuenta, una vista con el piso puesto pasaba el control
  // — se probó rompiéndola a propósito (regla 12). Si algo no cuadra, la migración FALLA.
  const [c] = (
    await knex.raw(`
      WITH libro AS (SELECT warehouse_id, warehouse_code, product_id, qty_stock_units AS q FROM ${VISTA}),
           hermana AS (SELECT warehouse_id, product_id, qty_stock_units AS q
                         FROM analytics.v_erp_stock_on_hand WHERE source = 'kepler_ods'),
           kdil_negativos AS (
             SELECT w.id AS warehouse_id, pr.id AS product_id
               FROM kepler_ods.kdil k
               JOIN commercial.warehouses w ON w.kepler_code = k.sucursal AND w.deleted_at IS NULL
               JOIN catalog.products pr
                 ON pr.tenant_id = w.tenant_id AND pr.sku::text = btrim(k.c3) AND pr.deleted_at IS NULL
              WHERE k.c1 = k.sucursal AND k.sucursal <> '00'
                AND btrim(k.c3) NOT IN ('00001', '00002', '00022')
              GROUP BY 1, 2 HAVING sum(k.c4 + k.c8 - k.c9) < 0)
      SELECT count(*) FILTER (WHERE l.q > 0)::int                                  AS positivos,
             count(*) FILTER (WHERE l.q < 0)::int                                  AS negativos,
             count(*) FILTER (WHERE l.q > 0 AND (h.q IS NULL OR h.q <> l.q))::int  AS positivos_distintos,
             count(*) FILTER (WHERE l.q < 0 AND (h.q IS NULL OR h.q <> 0))::int    AS negativos_no_aplastados,
             (SELECT count(*)::int FROM hermana h2 WHERE h2.q > 0
                 AND NOT EXISTS (SELECT 1 FROM libro l2 WHERE l2.warehouse_id = h2.warehouse_id
                                    AND l2.product_id = h2.product_id))            AS hermana_positivos_faltantes,
             (SELECT count(*)::int FROM kdil_negativos)                            AS negativos_en_kdil,
             (SELECT count(*)::int FROM kdil_negativos n WHERE NOT EXISTS
                (SELECT 1 FROM libro l3 WHERE l3.warehouse_id = n.warehouse_id
                    AND l3.product_id = n.product_id AND l3.q < 0))                AS negativos_perdidos,
             count(*) FILTER (WHERE l.q < 0 AND l.warehouse_code <> '00')::int     AS negativos_sin_cedis
        FROM libro l
        LEFT JOIN hermana h ON h.warehouse_id = l.warehouse_id AND h.product_id = l.product_id`)
  ).rows;
  if (c.positivos_distintos || c.negativos_no_aplastados || c.hermana_positivos_faltantes ||
      c.negativos_perdidos || c.negativos_sin_cedis !== c.negativos_en_kdil) {
    throw new Error(`[ICR.Z0.1] la vista no cuadra con v_erp_stock_on_hand o con los negativos de kdil: ${JSON.stringify(c)}`);
  }
  // eslint-disable-next-line no-console
  console.log(`  ✓ [ICR.Z0.1] ${VISTA} (security_invoker) · ${c.positivos} positivos · ${c.negativos} negativos · cuadra con la hermana`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`: la vista es nueva y nada dependía de ella antes. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`DROP VIEW IF EXISTS ${VISTA}`);
};
