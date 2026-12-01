'use strict';
/**
 * `[EX.9]` — LA EXISTENCIA SALE SÓLO DE KEPLER: se retira la pierna de Wincaja y el corte de
 * octubre de CEDIS. Decisión de Edgar, 2026-12-01: «todo debe salir desde Kepler» · «wincaja ya
 * no existe».
 *
 * ── Lo medido antes, en prod y en sólo lectura (2026-12-01 13:13) ──────────────────────────
 *
 * 1) LA PIERNA DE WINCAJA YA NO APORTA NADA. `v_erp_stock_on_hand` la une con `UNION ALL`, pero
 *    su `JOIN` exige `w.kepler_code IS NULL` y su `WHERE` excluye `warehouse_code LIKE 'RUTA-%'`.
 *    Medido: de 22 almacenes vivos, los **7** sin clave de Kepler son **todos rutas**, así que las
 *    dos condiciones no se pueden cumpir a la vez. El resultado se ve en la propia vista:
 *
 *        SELECT source, count(*) FROM analytics.v_erp_stock_on_hand GROUP BY 1;
 *        → kepler_ods | 34,063        (y ni una sola fila `wincaja`)
 *
 *    `wincaja.v_stock` todavía tiene 322,057 filas de 21 sucursales: el dato está, pero no hay
 *    almacén que pueda leerlo. Quitar la pierna NO cambia un solo número hoy; quita la lectura de
 *    un sistema que ya no existe.
 *
 * 2) EL CORTE DE CEDIS ESCONDÍA EL 94 % DE SU EXISTENCIA. La condición
 *    `w.kepler_code <> '00' OR GREATEST(c6,c7)::date >= (corte del 00)` sólo dejaba pasar lo
 *    movido desde el 2026-09-30. Medido sobre `kdil` para la sucursal `00`:
 *
 *        filas de su propio almacén ........ 5,166
 *          de las que PASAN el corte ....... 1,742
 *          de las que quedaban FUERA ....... 3,424
 *        unidades totales .................. 6,911,875
 *          unidades visibles ............... 431,368   ← el 6.2 %
 *
 *    ⭐ Y lo escondido NO era residuo antiguo: de las 3,424 filas, **3,410 tienen su último
 *    movimiento en 2026** (6,473,189 unidades) y sólo 14 en 2025. Era mercancía del año en curso.
 *
 * ── ⚠️ LO QUE ESTE CAMBIO *NO* TOCA, Y POR QUÉ ────────────────────────────────────────────────
 * Iba a quitar también `(k.sucursal = k.c1) IS TRUE`, que parecía otro recorte arbitrario. **Se
 * queda**, porque lo medí y está haciendo trabajo real: `c1` NO es un sub-almacén, es otra clave
 * de SUCURSAL. Las filas de la 03 incluyen mercancía que pertenece a la 02:
 *
 *        sucursal 03 → almacén 03: 4,875 filas · 328,894 u   (suyas)
 *                    → almacén 02: 3,664 filas ·  95,133 u   (de la 02)
 *                    → almacén 01:     3 filas ·     390 u   (de la 01)
 *
 * Sin ese filtro, 95,523 unidades de otras sucursales se le sumarían a 8 Esquinas y quedarían
 * contadas dos veces. Es el único de los tres filtros que no sobra.
 *
 * ── 3) LAS RUTAS ENTRAN, Y NO POR UN IMPORTER ────────────────────────────────────────────────
 * Las 13 rutas no tenían existencia en la Suite: la vista no las alcanzaba (no tienen clave de
 * Kepler central), y los dos respaldos del módulo de conteo están muertos —`inventory.warehouse_stock`
 * lleva 169 días sin tocarse y `commercial.stock` 6—. Un conteo abierto en una ruta arrancaba con
 * TODO en cero, y un cero por falta de dato se lee igual que un cero por falta de mercancía.
 *
 * El proceso que las llenaba era `database/importers/kepler/import-route-stock.js`, y **corrió por
 * última vez el 2026-10-06**: `commercial.route_counts` tiene exactamente UNA fila, de ese día.
 *
 * ⭐ Pero el dato NUNCA faltó. `runner.existencias_ruta` es una tabla FORÁNEA a
 * `kepler_consolidado` y viene llena: medido hoy, el camión 502 empujó a las **12:32**, 44 minutos
 * antes. Lo que se rompió fue el puente, no la fuente. Por eso acá **no se levanta el importer**:
 * se lee la fuente, que es lo que pide la regla principal del proyecto (derivar, no copiar).
 *
 * Medido en seco antes de escribirlo — última foto de cada camión:
 *
 *      RUTA-21..28  foto del 11-30 · 289-376 productos · 2,666-4,016 u
 *      RUTA-501..504 foto del 12-01 · 226-386 productos · 2,017-3,203 u
 *
 * ⚠️ DOS COSAS QUE SE DECLARAN, NO SE TAPAN:
 *   · **3 de las 13 rutas no empujan**: `RUTA-321`, `RUTA-322` y `RUTA-505` no tienen un solo
 *     renglón en el consolidado. Van a seguir sin existencia, y eso es honesto: no hay dato.
 *     ⛔ No se las rellena con ceros — sería inventar que el camión está vacío.
 *   · **6 SKU de ~3,200 no empalman** con `catalog.products` y quedan fuera (2 en la 26, 1 en
 *     cada una de la 501-504). Es menos del 0.2 %, y se prefiere perderlos a inventar producto.
 *
 * ⚠️ RIESGO ACEPTADO, DICHO: esta pierna mete una tabla FORÁNEA en la vista que abre la pantalla
 * de existencia. Si el consolidado se cae, la pantalla lo siente. Se mitigó antes de escribirlo:
 * el servidor foráneo YA trae `connect_timeout=5`, apunta a `pgvector-md` —el MISMO clúster, no
 * sale a la red— y la consulta tarda **0.29-0.34 s** medida tres veces. Debajo del medio segundo
 * que el proyecto se puso como techo.
 *
 * ── ⛔ EL NÚMERO VA A SALTAR, Y ESO SE AVISA ANTES ────────────────────────────────────────────
 * No es un efecto colateral: es el objetivo. CEDIS pasa de ~1,740 filas y 425 mil unidades a
 * ~5,154 y ~6.0 millones. El total de la vista pasa de 3.19 a ~8.8 millones de unidades, más lo
 * que aporten las rutas. Quien compare contra el reporte de ayer va a ver el salto; la causa es
 * ésta y está escrita acá.
 *
 * ── Forma ────────────────────────────────────────────────────────────────────────────────────
 * `CREATE OR REPLACE VIEW` y NO `DROP` + `CREATE`: los nombres y tipos de las columnas no cambian
 * (salen del primer `SELECT`, que es el que se conserva), así que `REPLACE` es legal y **los
 * GRANT sobreviven**. Con `DROP` se perderían y habría que repartirlos de nuevo (ADR-057). La
 * migración lo verifica igual, porque una ACL que se cae en silencio deja la pantalla en blanco
 * para `app_runtime`.
 *
 * ⭐ De paso se CALIFICAN los esquemas: el `viewdef` original decía `warehouses` y `products` a
 * secas —resolvían por `search_path`— y eso es una bomba de tiempo: recrear la vista con otro
 * `search_path` las hace apuntar a otra tabla sin un solo error. Ahora dicen
 * `commercial.warehouses` y `catalog.products`.
 *
 * Idempotente: `CREATE OR REPLACE` se puede correr las veces que haga falta.
 *
 * @param { import("knex").Knex } knex
 */

const VISTA_NUEVA = `
CREATE OR REPLACE VIEW analytics.v_erp_stock_on_hand AS
 SELECT w.tenant_id,
    w.id AS warehouse_id,
    w.code AS warehouse_code,
    pr.id AS product_id,
    pr.sku,
    GREATEST(sum(k.c4 + k.c8 - k.c9), 0::double precision)::numeric AS qty_stock_units,
    GREATEST(COALESCE(max(bfx.box_factor), 1::numeric), 1::numeric) AS display_box_factor,
    'kepler'::text AS unit_source,
    'kepler_ods'::text AS source
   FROM kepler_ods.kdil k
     JOIN commercial.warehouses w
       ON w.kepler_code = k.sucursal AND w.deleted_at IS NULL
     JOIN catalog.products pr
       ON pr.tenant_id = w.tenant_id AND pr.sku::text = btrim(k.c3) AND pr.deleted_at IS NULL
     LEFT JOIN analytics.resolved_product_box_factor bfx
       ON bfx.tenant_id = pr.tenant_id AND bfx.product_id = pr.id
  WHERE (k.sucursal = k.c1) IS TRUE
    AND (btrim(k.c3) <> ALL (ARRAY['00001'::text, '00002'::text, '00022'::text]))
  GROUP BY w.tenant_id, w.id, w.code, pr.id, pr.sku
UNION ALL
 -- ── La existencia de los CAMIONES, del Kepler de cada camioneta ──────────────────────────
 -- Kepler CENTRAL no publica saldo de ruta y no hay documento de retorno; el que lo sabe es el
 -- camion. Su propio Kepler lo empuja al consolidado, y prod lo lee por la tabla foranea
 -- runner.existencias_ruta. O sea que si sale de Kepler: de otro Kepler.
 --
 -- SOLO LA ULTIMA FOTO DE CADA CAMION. La foranea guarda historia --medido: 47 y 48 fechas por
 --    camion, del 10-06 al 11-30--, asi que sumar sin acotar daria dos meses de existencia
 --    apilada. Una foto REEMPLAZA a la anterior, no se le suma.
 -- source = 'runner' a proposito, distinto de kepler_ods: esta pierna es una foto DIARIA,
 --    no el vivo de la sucursal. Quien la lea tiene que poder decir de cuando es.
 SELECT w.tenant_id,
    w.id AS warehouse_id,
    w.code AS warehouse_code,
    pr.id AS product_id,
    pr.sku,
    GREATEST(sum(r.existencia), 0::numeric)::numeric AS qty_stock_units,
    GREATEST(COALESCE(max(bfx.box_factor), 1::numeric), 1::numeric) AS display_box_factor,
    'runner'::text AS unit_source,
    'runner'::text AS source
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

/** La forma EXACTA que había antes del 2026-12-01, para poder volver. */
const VISTA_VIEJA = `
CREATE OR REPLACE VIEW analytics.v_erp_stock_on_hand AS
 SELECT w.tenant_id,
    w.id AS warehouse_id,
    w.code AS warehouse_code,
    pr.id AS product_id,
    pr.sku,
    GREATEST(sum(k.c4 + k.c8 - k.c9), 0::double precision)::numeric AS qty_stock_units,
    GREATEST(COALESCE(max(bfx.box_factor), 1::numeric), 1::numeric) AS display_box_factor,
    'kepler'::text AS unit_source,
    'kepler_ods'::text AS source
   FROM kepler_ods.kdil k
     JOIN commercial.warehouses w ON w.kepler_code = k.sucursal AND w.deleted_at IS NULL
     JOIN catalog.products pr ON pr.tenant_id = w.tenant_id AND pr.sku::text = btrim(k.c3) AND pr.deleted_at IS NULL
     LEFT JOIN analytics.resolved_product_box_factor bfx ON bfx.tenant_id = pr.tenant_id AND bfx.product_id = pr.id
  WHERE (k.sucursal = k.c1) IS TRUE
    AND (btrim(k.c3) <> ALL (ARRAY['00001'::text, '00002'::text, '00022'::text]))
    AND (w.kepler_code <> '00'::text
         OR GREATEST(k.c6, k.c7)::date >= (SELECT min(c.cutover_date)
                                             FROM analytics.v_branch_erp_cutover c
                                            WHERE c.kepler_code = '00'::text))
  GROUP BY w.tenant_id, w.id, w.code, pr.id, pr.sku
UNION ALL
 SELECT w.tenant_id,
    w.id AS warehouse_id,
    w.code AS warehouse_code,
    pr.id AS product_id,
    pr.sku,
    GREATEST(sum(v.existencia), 0::numeric) AS qty_stock_units,
    GREATEST(COALESCE(max(CASE WHEN a.factor_venta > 1::numeric THEN a.factor_venta ELSE NULL::numeric END),
                      max(bfx.box_factor), 1::numeric), 1::numeric) AS display_box_factor,
    CASE WHEN max(CASE WHEN a.factor_venta > 1::numeric THEN 1 ELSE 0 END) = 1
         THEN 'wincaja_multipack'::text ELSE 'wincaja'::text END AS unit_source,
    'wincaja'::text AS source
   FROM wincaja.v_stock v
     JOIN commercial.warehouses w ON w.tenant_id = v.tenant_id AND w.wincaja_source_branch = v.source_branch
      AND w.kepler_code IS NULL AND w.deleted_at IS NULL
     JOIN catalog.products pr ON pr.tenant_id = v.tenant_id AND pr.sku::text = v.sku AND pr.deleted_at IS NULL
     LEFT JOIN wincaja.articulos a ON a.tenant_id = v.tenant_id AND a.articulo = v.sku
      AND a.source_branch = v.source_branch AND a.source_dataset = 'actual'::text
     LEFT JOIN analytics.resolved_product_box_factor bfx ON bfx.tenant_id = pr.tenant_id AND bfx.product_id = pr.id
  WHERE v.existencia IS NOT NULL AND v.warehouse_code NOT LIKE 'RUTA-%'::text
  GROUP BY w.tenant_id, w.id, w.code, pr.id, pr.sku`;

/** Lo que la vista publica hoy, para poder decir el antes y el después con una cifra. */
async function medir(knex) {
  const r = await knex.raw(
    `SELECT count(*)::bigint AS filas,
            round(coalesce(sum(qty_stock_units), 0))::bigint AS unidades,
            count(*) FILTER (WHERE warehouse_code = '00')::bigint AS filas_cedis,
            round(coalesce(sum(qty_stock_units) FILTER (WHERE warehouse_code = '00'), 0))::bigint AS unidades_cedis,
            count(*) FILTER (WHERE warehouse_code LIKE 'RUTA-%')::bigint AS filas_rutas,
            count(DISTINCT warehouse_code) FILTER (WHERE warehouse_code LIKE 'RUTA-%')::bigint AS rutas_con_dato
       FROM analytics.v_erp_stock_on_hand`,
  );
  return r.rows[0];
}

async function acl(knex) {
  const r = await knex.raw(
    `SELECT coalesce(c.relacl::text, '(sin ACL)') AS acl
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'analytics' AND c.relname = 'v_erp_stock_on_hand'`,
  );
  return r.rows[0] ? r.rows[0].acl : '(la vista no existe)';
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  // Contar la vista entera recorre `kdil` (34 mil filas de salida). Con margen, pero acotado:
  // una migración que se cuelga midiendo es peor que una sin medición.
  await knex.raw(`SET LOCAL statement_timeout = '180s'`);

  const aclAntes = await acl(knex);
  const antes = await medir(knex);

  await knex.raw(VISTA_NUEVA);

  const despues = await medir(knex);
  const aclDespues = await acl(knex);

  console.log(
    `[EX.9] existencia, antes → después:\n` +
      `        total   ${antes.filas} filas · ${antes.unidades} u` +
      `   →   ${despues.filas} filas · ${despues.unidades} u\n` +
      `        CEDIS   ${antes.filas_cedis} filas · ${antes.unidades_cedis} u` +
      `   →   ${despues.filas_cedis} filas · ${despues.unidades_cedis} u\n` +
      `        rutas   ${antes.filas_rutas} filas en ${antes.rutas_con_dato} rutas` +
      `   →   ${despues.filas_rutas} filas en ${despues.rutas_con_dato} rutas` +
      `   (3 de 13 no empujan al consolidado: quedan sin dato A PROPÓSITO)`,
  );

  // ⛔ El control que importa: `CREATE OR REPLACE` debe conservar los GRANT. Si se perdieran, la
  //    API (`app_runtime`) dejaría de leer la vista y la pantalla saldría vacía SIN error visible.
  if (aclAntes !== aclDespues) {
    throw new Error(
      `[EX.9] la ACL de analytics.v_erp_stock_on_hand cambió con el REPLACE.\n` +
        `  antes:   ${aclAntes}\n  después: ${aclDespues}\n` +
        `  No se continúa: sin GRANT para app_runtime la pantalla de existencia queda en blanco.`,
    );
  }
  console.log(`[EX.9] ACL conservada: ${aclDespues}`);

  // Y los controles de que el cambio hizo lo que dice. Sin ellos esto es una intención:
  // un `CREATE OR REPLACE` que no reemplazó nada termina igual de verde.
  if (Number(despues.unidades_cedis) <= Number(antes.unidades_cedis)) {
    throw new Error(
      `[EX.9] CEDIS no creció (${antes.unidades_cedis} → ${despues.unidades_cedis}). ` +
        `El corte seguía aplicándose o la vista no se reemplazó: revisar antes de dar por buena la migración.`,
    );
  }
  if (Number(antes.filas_rutas) !== 0) {
    console.log(
      `[EX.9] aviso: las rutas YA traían ${antes.filas_rutas} filas antes de esta migración. ` +
        `No es un error, pero la premisa de este cambio era que venían en CERO: vale la pena mirarlo.`,
    );
  }
  if (Number(despues.filas_rutas) === 0) {
    throw new Error(
      `[EX.9] las rutas siguen en cero filas tras agregar su pierna. ` +
        `O el consolidado no respondió, o el mapeo camión→almacén ('RUTA-' || split_part(truck,'_',2)) ` +
        `dejó de casar. Medido el 2026-12-01: 10 camiones, 226-386 productos cada uno.`,
    );
  }
};

/** Deshace EXACTAMENTE lo que hizo el `up`: devuelve la vista a su forma del 2026-12-01. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(VISTA_VIEJA);
};
