'use strict';
/**
 * `[EX.10]` — SE REPONE EL CORTE DE CEDIS. Mi cambio de hace dos horas estuvo MAL y lo arbitro
 * contra el propio Kepler.
 *
 * ── El arbitro: el "Balance de inventario" de Kepler, 2026-12-01 14:59 ───────────────────────
 * Filtros: Sucursal=CEDIS · Almacen=ALMACEN Cedis · Reporte por UNIDADES. Total Final:
 *
 *      Inicial 1,219,155.98 + Entradas 81,058.00 - Salidas 35,917.00 = FINAL 1,264,296.98
 *
 * De esas 1,264,296.98 unidades, **899,219.17 son el pseudo-producto 00001 "VENTAS AL 0 %"**
 * (que esta vista ya excluia, con razon). Mercancia de verdad: ~359 mil unidades.
 *
 * ⛔ Con el corte quitado la vista publicaba **6,004,252**. Dieciseis veces de mas.
 *
 * ── Por que, medido SKU por SKU ──────────────────────────────────────────────────────────────
 * La formula c4+c8-c9 NO es el problema: de cinco SKU tomados del reporte, cuatro cuadran al
 * digito (08057=11,648 · 59038=64,512 · 63018=11,544 · 70070=12,540). El problema es que para
 * OTROS SKU la misma formula da un numero enorme donde Kepler dice cero:
 *
 *      SKU     kdil c8(entradas)  kdil c9(salidas)  c4+c8-c9    el reporte dice
 *      42029        192,376            2,740         189,636         0.00
 *      65012         90,600            1,212          89,388         0.00
 *      02202         82,080            5,040          77,040         0.00
 *      42055         66,980              612          66,368         0.00
 *
 * ⭐⭐ **`c9` no cuenta TODAS las salidas.** CEDIS es un centro de distribucion: casi todo lo que
 * entra sale como TRASPASO a una sucursal, y ese movimiento no esta en la columna que leemos.
 * Por eso CEDIS se ve acumulando para siempre: 5.58 millones de unidades fantasma que su propio
 * ERP no reconoce. (`kdil` tiene UNA fila por SKU -- medido: 5,166 filas, 5,166 SKU-- asi que
 * no es doble conteo de periodos; es una salida que falta.)
 *
 * ⚠️ El corte del 30-sep NO era el arreglo correcto: tapaba el fantasma mostrando solo lo movido
 * hace poco. Pero daba 425,207 unidades contra las ~359 mil del ERP -- el orden correcto-- y lo
 * que publico sin el son 6 millones. **Entre una aproximacion y un numero 16x mal, se repone la
 * aproximacion** mientras se busca la columna de traspasos (probablemente en `kdik`, que
 * `ERP_KEPLER.md` describe como la tabla de valuacion por almacen, con 109 columnas).
 *
 * ── Lo que esta migracion SI conserva de la anterior ─────────────────────────────────────────
 * · La pierna de RUTAS (10 camiones, ~30 mil unidades, leida en vivo del consolidado). Esa se
 *   verifico contra la fuente y es correcta.
 * · El retiro de la pierna de WINCAJA, que devolvia cero filas.
 * Solo vuelve el corte de CEDIS.
 *
 * @param { import("knex").Knex } knex
 */

const CORTE = `AND (w.kepler_code <> '00'::text
         OR GREATEST(k.c6, k.c7)::date >= (SELECT min(c.cutover_date)
                                             FROM analytics.v_branch_erp_cutover c
                                            WHERE c.kepler_code = '00'::text))`;

const PIERNA_RUTAS = `
UNION ALL
 -- Las rutas se conservan: el Kepler de cada camioneta, leido en vivo por la tabla foranea.
 -- SOLO la ultima foto de cada camion (la foranea guarda 47 fechas de historia).
 SELECT w.tenant_id, w.id AS warehouse_id, w.code AS warehouse_code, pr.id AS product_id, pr.sku,
    GREATEST(sum(r.existencia), 0::numeric)::numeric AS qty_stock_units,
    GREATEST(COALESCE(max(bfx.box_factor), 1::numeric), 1::numeric) AS display_box_factor,
    'runner'::text AS unit_source, 'runner'::text AS source
   FROM runner.existencias_ruta r
     JOIN (SELECT truck, max(fecha) AS fecha FROM runner.existencias_ruta GROUP BY 1) u
       ON u.truck = r.truck AND u.fecha = r.fecha
     JOIN commercial.warehouses w
       ON w.code = 'RUTA-' || split_part(r.truck, '_', 2) AND w.deleted_at IS NULL
     JOIN catalog.products pr
       ON pr.tenant_id = w.tenant_id AND pr.sku::text = btrim(r.sku) AND pr.deleted_at IS NULL
     LEFT JOIN analytics.resolved_product_box_factor bfx
       ON bfx.tenant_id = pr.tenant_id AND bfx.product_id = pr.id
  GROUP BY w.tenant_id, w.id, w.code, pr.id, pr.sku`;

function vista(conCorte) {
  return `
CREATE OR REPLACE VIEW analytics.v_erp_stock_on_hand AS
 SELECT w.tenant_id, w.id AS warehouse_id, w.code AS warehouse_code, pr.id AS product_id, pr.sku,
    GREATEST(sum(k.c4 + k.c8 - k.c9), 0::double precision)::numeric AS qty_stock_units,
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
    ${conCorte ? CORTE : ''}
  GROUP BY w.tenant_id, w.id, w.code, pr.id, pr.sku${PIERNA_RUTAS}`;
}

async function medir(knex) {
  const r = await knex.raw(
    `SELECT round(coalesce(sum(qty_stock_units) FILTER (WHERE warehouse_code='00'),0))::bigint AS cedis,
            round(coalesce(sum(qty_stock_units),0))::bigint AS total,
            count(*) FILTER (WHERE warehouse_code LIKE 'RUTA-%')::bigint AS filas_rutas
       FROM analytics.v_erp_stock_on_hand`,
  );
  return r.rows[0];
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`SET LOCAL statement_timeout = '180s'`);

  const antes = await medir(knex);
  await knex.raw(vista(true));
  const despues = await medir(knex);

  console.log(
    `[EX.10] se repone el corte de CEDIS:\n` +
      `        CEDIS   ${antes.cedis} u   →   ${despues.cedis} u   (Kepler dice 1,264,296.98, de las cuales 899,219.17 son el pseudo-SKU 00001)\n` +
      `        total   ${antes.total} u   →   ${despues.total} u\n` +
      `        rutas   ${antes.filas_rutas} filas →   ${despues.filas_rutas} filas  (se conservan)`,
  );

  // Controles: CEDIS tiene que BAJAR, y las rutas NO pueden perderse en el camino.
  if (Number(despues.cedis) >= Number(antes.cedis)) {
    throw new Error(
      `[EX.10] CEDIS no bajo (${antes.cedis} → ${despues.cedis}). El corte no se aplico: revisar antes de dar por buena la migracion.`,
    );
  }
  if (Number(despues.filas_rutas) === 0) {
    throw new Error(
      `[EX.10] se perdieron las rutas al reponer el corte. La pierna del consolidado tiene que sobrevivir a este cambio.`,
    );
  }
};

/** Deshacer esto vuelve a publicar 6 millones en CEDIS. No se hace sin leer la cabecera. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(vista(false));
};
