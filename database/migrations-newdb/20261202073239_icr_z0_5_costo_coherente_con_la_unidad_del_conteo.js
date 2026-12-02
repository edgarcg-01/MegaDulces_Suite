'use strict';
/**
 * `[ICR.Z0.5]` — **El costo con que se valúa una diferencia, en la MISMA unidad que la cantidad**:
 * `analytics.v_inventory_unit_cost` (`derive-no-copy` sobre `kepler_ods`, regla 1 / ADR-056).
 *
 * ── Por qué existe ──────────────────────────────────────────────────────────────────────────
 * [A1b] del anexo de línea base: el sobrante más caro de Yurécuaro del 15-jun-2026 se valuó a
 * **$949.25 la PIEZA** de «VUALA VAINILLA (60GR) / 6» (SKU 20607), que cuesta $12.49: Kepler le puso
 * el costo de una caja (×76) a una cantidad en piezas. El valor de las diferencias del inventario
 * total (informe, segunda firma, ajuste) se calcula con `cantidad × costo`; si el costo viene en
 * otra unidad, el dinero es falso aunque la cantidad sea exacta. Esta vista dice, por producto y
 * almacén, **qué costo es coherente con la unidad base del conteo** (la de `kdil`, que es la
 * `kdii.c11` de la ficha) y **si pasó el contraste** (`usable`). Lo que no lo pasa sale con
 * `usable = false`, `costo_unitario = NULL` y su motivo: **nunca $0 ni el costo incoherente**.
 *
 * ── Los tres testigos, y por qué no son espejo ──────────────────────────────────────────────
 *  1. `kdik.c16` — el costo promedio NETO (sin IVA) que Kepler guarda por almacén
 *     (`analytics.v_kepler_item_cost`, el mismo que lee `v_erp_unit_cost` y el ajuste de E).
 *     Es el que Kepler usaría para valuar.
 *  2. `kdii.c77/c81/c84` — la ficha: costo base NETO y la escalera (factor dos y tres),
 *     vía `analytics.v_kepler_unit_ladder` (el mismo parseo que `v_kepler_standard_cost`).
 *  3. **Lo PAGADO**: el precio unitario (`c13 / c11`) de las últimas 5 entradas de compra
 *     `X-A-40` del kardex (`kdij`) en 365 días, **mediana** (un renglón mal capturado no la mueve:
 *     el 20607 tiene 5 compras a $13.49, $918.07, $12.85, $38.56 y $12.85 → mediana $13.49).
 *     Es un hecho de transacción, no de captura de catálogo: es el testigo independiente (R5).
 *     Si la sucursal no compró en 365 días (las tiendas que se surten por traspaso), se usa lo
 *     pagado por OFICINAS (`00`, que centraliza la compra) y `compra_de` lo dice. Medido: de 3,038
 *     productos del libro de 04 y 07 que sólo tenían la ficha como contraste, 2,761 (91 %) tienen
 *     compra en `00`; en Yurécuaro el contraste «sólo ficha» bajó de 508 renglones a 75.
 *  Cada costo (Kepler y compra) se ubica en un peldaño de la ficha con la MISMA regla de
 *  `v_kepler_standard_cost.peldano_reposicion` (copiada textual abajo y CRUZADA contra ella en el
 *  script de verificación: 0 diferencias), y se lleva a la unidad base dividiendo entre el factor.
 *
 * ── El veredicto (una sola pregunta: «¿este costo por unidad base es confiable?») ───────────
 *   usable = true
 *    · `confirmado_por_compra`        Kepler (en base) casa con lo pagado ±25 %.
 *    · `convertido_de_caja`           Kepler guarda el costo de la caja; ÷ factor casa con lo pagado.
 *    · `confirmado_por_ficha`         sin compras en 365 d; Kepler casa con la ficha ±25 % (contraste
 *                                     DÉBIL: la ficha es otra captura, no un pago; `contraste='ficha'`).
 *    · `ficha_confirmada_por_compra`  Kepler sin costo; la ficha casa con lo pagado.
 *   usable = false (costo_unitario NULL)
 *    · `sin_costo` · `sin_ficha` · `sin_costo_kepler` · `kepler_incoherente` (no cae en ningún
 *      peldaño: el caso de $949.25) · `contradicho_por_compra` · `compra_en_otra_unidad` ·
 *      `difiere_de_la_ficha` · `caja_sin_compra`.
 *  La tolerancia ±25 % es la de la regla de peldaños, y la midió la distribución: en Yurécuaro,
 *  de 1,582 productos con existencia, costo y compra, 1,551 (98 %) caen dentro de ±25 %; un error de
 *  unidad es ×2 o más (el factor más chico de una escalera), así que la banda no los confunde.
 *
 * ── Lo que NO hace, declarado ───────────────────────────────────────────────────────────────
 *  · Si la ficha, Kepler y la compra están los TRES en la unidad equivocada (todo por caja y la
 *    base dice pieza), los tres casan y el veredicto sale confirmado: ningún costo lo delata. El
 *    testigo que lo vería es el precio de VENTA por unidad base: NO MEDIDO aquí.
 *  · Sólo compras `X-A-40` del almacén principal (`kdij.c1 = sucursal`, o `00` si la sucursal no
 *    compró); otros documentos de entrada no cuentan como «pagado». El costo de la sucursal y lo
 *    pagado por oficinas pueden diferir de verdad (flete, precio por plaza): la banda de ±25 % lo
 *    absorbe, y lo que no, sale `contradicho_por_compra` (no usable), nunca confirmado.
 *  · La ventana (365 días, `now()`) se mueve con el reloj: quien congela el costo en un folio
 *    (el cierre de D) guarda el de ese momento.
 *  · Almacenes sin ficha en el ODS (las rutas `01-00N`) salen todo `sin_ficha`.
 *
 * Sin tablas, sin filas, sin índices. Idempotente (`CREATE OR REPLACE VIEW`).
 *
 * @param { import("knex").Knex } knex
 */

const VISTA = 'analytics.v_inventory_unit_cost';
const TOLERANCIA = 0.25;

/** Regla de peldaños de `v_kepler_standard_cost.peldano_reposicion`, TEXTUAL (mig 20260929190000+). */
const peldano = (c) => `CASE WHEN ${c} IS NULL OR b.costo_ficha IS NULL OR ${c} <= 0 OR b.costo_ficha <= 0 THEN NULL::text
           WHEN ${c} / b.costo_ficha < 0.5 THEN 'testigo_inverosimil'
           WHEN b.factor_dos > 1 AND abs(${c} / b.costo_ficha / b.factor_dos - 1) <= 0.25 THEN 'unidad_dos'
           WHEN b.factor_tres > 1 AND abs(${c} / b.costo_ficha / b.factor_tres - 1) <= 0.25 THEN 'unidad_tres'
           WHEN ${c} / b.costo_ficha < 2 THEN 'base'
           ELSE 'no_resuelto' END`;

const aBase = (pel, c) =>
  `CASE ${pel} WHEN 'base' THEN ${c} WHEN 'unidad_dos' THEN ${c} / b.factor_dos WHEN 'unidad_tres' THEN ${c} / b.factor_tres END`;

const USABLES = `'confirmado_por_compra','convertido_de_caja','confirmado_por_ficha','ficha_confirmada_por_compra'`;

/**
 * El veredicto, sobre un renglón `b` con (costo_kepler, costo_ficha, factor_dos, factor_tres,
 * compra_mediana). Se exporta para que la prueba lo ejerza con renglones de respuesta conocida
 * (`FROM (VALUES …) b(…)`) — la MISMA consulta que la vista, no una copia.
 */
const VEREDICTO_SQL = `
  CROSS JOIN LATERAL (SELECT ${peldano('b.costo_kepler')} AS peldano_kepler,
                             ${peldano('b.compra_mediana')} AS peldano_compra) pz
  CROSS JOIN LATERAL (SELECT ${aBase('pz.peldano_kepler', 'b.costo_kepler')} AS kb,
                             ${aBase('pz.peldano_compra', 'b.compra_mediana')} AS cb) nb
  CROSS JOIN LATERAL (SELECT CASE
      WHEN b.costo_kepler IS NULL AND b.costo_ficha IS NULL THEN 'sin_costo'
      WHEN b.costo_ficha IS NULL THEN 'sin_ficha'
      WHEN b.costo_kepler IS NULL THEN
        CASE WHEN nb.cb IS NOT NULL AND abs(b.costo_ficha / nb.cb - 1) <= ${TOLERANCIA}
             THEN 'ficha_confirmada_por_compra' ELSE 'sin_costo_kepler' END
      WHEN pz.peldano_kepler IN ('testigo_inverosimil', 'no_resuelto') THEN 'kepler_incoherente'
      WHEN nb.cb IS NOT NULL AND abs(nb.kb / nb.cb - 1) <= ${TOLERANCIA} THEN
        CASE pz.peldano_kepler WHEN 'base' THEN 'confirmado_por_compra' ELSE 'convertido_de_caja' END
      WHEN nb.cb IS NOT NULL THEN 'contradicho_por_compra'
      WHEN b.compra_mediana IS NOT NULL THEN 'compra_en_otra_unidad'
      WHEN pz.peldano_kepler = 'base' AND abs(b.costo_kepler / b.costo_ficha - 1) <= ${TOLERANCIA} THEN 'confirmado_por_ficha'
      WHEN pz.peldano_kepler = 'base' THEN 'difiere_de_la_ficha'
      ELSE 'caja_sin_compra' END AS veredicto) vd
  CROSS JOIN LATERAL (SELECT
      vd.veredicto IN (${USABLES}) AS usable,
      round(CASE WHEN vd.veredicto IN ('confirmado_por_compra', 'convertido_de_caja', 'confirmado_por_ficha') THEN nb.kb
                 WHEN vd.veredicto = 'ficha_confirmada_por_compra' THEN b.costo_ficha END, 6) AS costo_unitario,
      CASE WHEN vd.veredicto IN ('confirmado_por_compra', 'confirmado_por_ficha') THEN 'kdik.c16'
           WHEN vd.veredicto = 'convertido_de_caja' THEN 'kdik.c16 / factor de la ficha'
           WHEN vd.veredicto = 'ficha_confirmada_por_compra' THEN 'kdii.c77' END AS fuente,
      CASE WHEN vd.veredicto IN ('confirmado_por_compra', 'convertido_de_caja', 'ficha_confirmada_por_compra') THEN 'compra'
           WHEN vd.veredicto = 'confirmado_por_ficha' THEN 'ficha' END AS contraste,
      CASE vd.veredicto
        WHEN 'confirmado_por_compra' THEN 'El costo de Kepler casa con lo pagado en las últimas compras (±25 %).'
        WHEN 'convertido_de_caja' THEN 'Kepler guarda el costo de la caja: dividido entre el factor de la ficha casa con lo pagado.'
        WHEN 'confirmado_por_ficha' THEN 'Sin compras en 365 días: el costo de Kepler casa con la ficha (±25 %), no con un pago.'
        WHEN 'ficha_confirmada_por_compra' THEN 'Kepler no tiene costo: el de la ficha casa con lo pagado.'
        WHEN 'sin_costo' THEN 'Ni Kepler ni la ficha tienen costo.'
        WHEN 'sin_ficha' THEN 'Sin ficha (o sin costo en la ficha) en esta sucursal: no se puede juzgar la unidad.'
        WHEN 'sin_costo_kepler' THEN 'Kepler no tiene costo y la ficha no se pudo contrastar con una compra.'
        WHEN 'kepler_incoherente' THEN 'El costo de Kepler no cae en ningún peldaño de la ficha (ni pieza, ni paquete, ni caja).'
        WHEN 'contradicho_por_compra' THEN 'El costo de Kepler difiere más de 25 % de lo pagado en las últimas compras.'
        WHEN 'compra_en_otra_unidad' THEN 'Las compras están en una unidad que no está en la escalera de la ficha.'
        WHEN 'difiere_de_la_ficha' THEN 'Sin compras en 365 días y el costo de Kepler difiere más de 25 % de la ficha.'
        WHEN 'caja_sin_compra' THEN 'Kepler guarda un costo de caja y ninguna compra confirma la conversión.'
      END AS motivo,
      round(nb.kb / NULLIF(nb.cb, 0), 4) AS razon_contra_compra,
      round(b.costo_kepler / NULLIF(b.costo_ficha, 0), 4) AS razon_contra_ficha) v`;

const SELECT_SQL = `
 SELECT b.tenant_id, b.warehouse_id, b.warehouse_code, b.kepler_code, b.product_id, b.sku,
        b.unidad_base, b.unidad_dos, b.factor_dos, b.unidad_tres, b.factor_tres,
        v.costo_unitario, v.usable, vd.veredicto, v.motivo, v.fuente, v.contraste,
        'sin IVA'::text AS impuesto,
        b.costo_kepler, pz.peldano_kepler, b.costo_ficha,
        b.compra_mediana, b.compra_de, pz.peldano_compra, b.compras_usadas, b.ultima_compra_al, b.unidades_de_compra,
        v.razon_contra_compra, v.razon_contra_ficha
   FROM (
     SELECT w.tenant_id, w.id AS warehouse_id, w.code AS warehouse_code, w.kepler_code,
            p.id AS product_id, p.sku::text AS sku,
            f.u1_label AS unidad_base, f.u2_label AS unidad_dos, f.f2_cap AS factor_dos,
            f.u3_label AS unidad_tres, f.f3_cap AS factor_tres,
            NULLIF(f.costo1, 0::numeric) AS costo_ficha,
            k.costo_kepler,
            COALESCE(cp.compra_mediana, co.compra_mediana) AS compra_mediana,
            CASE WHEN cp.compra_mediana IS NOT NULL THEN 'sucursal'
                 WHEN co.compra_mediana IS NOT NULL THEN 'oficinas 00' END AS compra_de,
            CASE WHEN cp.compra_mediana IS NOT NULL THEN cp.compras_usadas
                 ELSE COALESCE(co.compras_usadas, 0) END AS compras_usadas,
            COALESCE(cp.ultima_compra_al, co.ultima_compra_al) AS ultima_compra_al,
            COALESCE(cp.unidades_de_compra, co.unidades_de_compra) AS unidades_de_compra
       FROM commercial.warehouses w
       JOIN catalog.products p
         ON p.tenant_id = w.tenant_id AND p.deleted_at IS NULL AND p.sku IS NOT NULL
       -- LATERAL + LIMIT 1: obliga a buscar la ficha por el índice (btrim(sucursal), btrim(c1)) de
       -- kdii en vez de recorrer las 86 mil fichas (medido: 490 ms → índice). LIMIT 1 también
       -- impide que una ficha repetida duplique el renglón.
       LEFT JOIN LATERAL (
         SELECT l.u1_label, l.u2_label, l.u3_label, l.f2_cap, l.f3_cap, l.costo1
           FROM analytics.v_kepler_unit_ladder l
          WHERE l.sucursal = w.kepler_code AND l.sku = p.sku::text
          LIMIT 1) f ON true
       LEFT JOIN LATERAL (
         SELECT CASE WHEN max(ic.costo_unitario) > 0 THEN max(ic.costo_unitario) END AS costo_kepler
           FROM analytics.v_kepler_item_cost ic
          WHERE ic.kepler_code = w.kepler_code AND ic.sku = p.sku::text) k ON true
       LEFT JOIN LATERAL (
         SELECT (percentile_cont(0.5) WITHIN GROUP (ORDER BY x.precio))::numeric AS compra_mediana,
                count(*)::int AS compras_usadas, max(x.fecha)::date AS ultima_compra_al,
                string_agg(DISTINCT x.unidad, ',') AS unidades_de_compra
           FROM (SELECT j.c13 / j.c11::numeric AS precio, j.c10 AS fecha, btrim(j.c12) AS unidad
                   FROM kepler_ods.kdij j
                  WHERE j.sucursal = w.kepler_code AND j.c1 = w.kepler_code AND j.c3 = p.sku::text
                    AND j.c4 = 'X' AND j.c5 = 'A' AND j.c6 = 40
                    AND j.c11 > 0 AND j.c13 > 0 AND j.c10 >= now() - interval '365 days'
                  ORDER BY j.c10 DESC
                  LIMIT 5) x) cp ON true
       -- Sin compras propias en 365 días (las tiendas que se surten por traspaso), lo pagado por
       -- OFICINAS (00), que centraliza la compra. Sólo se lee si la sucursal no tiene (filtro de una
       -- vez: no hay recorrido de kdij cuando la propia alcanza).
       LEFT JOIN LATERAL (
         SELECT (percentile_cont(0.5) WITHIN GROUP (ORDER BY x.precio))::numeric AS compra_mediana,
                count(*)::int AS compras_usadas, max(x.fecha)::date AS ultima_compra_al,
                string_agg(DISTINCT x.unidad, ',') AS unidades_de_compra
           FROM (SELECT j.c13 / j.c11::numeric AS precio, j.c10 AS fecha, btrim(j.c12) AS unidad
                   FROM kepler_ods.kdij j
                  WHERE cp.compra_mediana IS NULL AND w.kepler_code <> '00'
                    AND j.sucursal = '00' AND j.c1 = '00' AND j.c3 = p.sku::text
                    AND j.c4 = 'X' AND j.c5 = 'A' AND j.c6 = 40
                    AND j.c11 > 0 AND j.c13 > 0 AND j.c10 >= now() - interval '365 days'
                  ORDER BY j.c10 DESC
                  LIMIT 5) x) co ON true
      WHERE w.deleted_at IS NULL AND w.kepler_code IS NOT NULL) b
  ${VEREDICTO_SQL}`;

exports.VISTA = VISTA;
exports.SELECT_SQL = SELECT_SQL;
exports.VEREDICTO_SQL = VEREDICTO_SQL;
exports.TOLERANCIA = TOLERANCIA;

/**
 * Renglones de respuesta CONOCIDA para el veredicto (costo_kepler, costo_ficha, factor_dos,
 * factor_tres, compra_mediana → veredicto esperado, usable esperado, costo esperado). El primero es
 * el caso real de [A1b]. Los usa el `up` (la migración FALLA si alguno no da lo esperado) y el script
 * de verificación.
 */
const CASOS = [
  // [A1b] 20607 Yurécuaro: $949.25 la pieza con ficha $12.49 (PAQ×6, CJA×60) y compras a $13.49
  ['a1b_949_con_compra', 949.25, 12.49, 6, 60, 13.49, 'kepler_incoherente', false, null],
  ['a1b_949_sin_compra', 949.25, 12.49, 6, 60, null, 'kepler_incoherente', false, null],
  ['20607_hoy', 12.49, 12.49, 6, 60, 13.49, 'confirmado_por_compra', true, 12.49],
  ['costo_de_caja_con_compra', 60, 10, 6, 60, 61, 'convertido_de_caja', true, 10],
  ['costo_de_caja_sin_compra', 60, 10, 6, 60, null, 'caja_sin_compra', false, null],
  ['contradicho_por_compra', 10, 10, 6, 60, 15, 'contradicho_por_compra', false, null],
  ['compra_fuera_de_escalera', 10, 10, 6, 60, 110, 'compra_en_otra_unidad', false, null],
  ['confirmado_por_ficha', 10.2, 10, 6, 60, null, 'confirmado_por_ficha', true, 10.2],
  ['difiere_de_la_ficha', 14, 10, 6, 60, null, 'difiere_de_la_ficha', false, null],
  ['inverosimil', 3, 10, 6, 60, 10, 'kepler_incoherente', false, null],
  ['sin_costo', null, null, null, null, null, 'sin_costo', false, null],
  ['sin_ficha', 10, null, null, null, 10, 'sin_ficha', false, null],
  ['sin_costo_kepler_con_compra', null, 10, 6, 60, 10.5, 'ficha_confirmada_por_compra', true, 10],
  ['sin_costo_kepler_sin_compra', null, 10, 6, 60, null, 'sin_costo_kepler', false, null],
];
exports.CASOS = CASOS;

/** La consulta que ejerce el veredicto con los CASOS: misma `VEREDICTO_SQL` que la vista. */
const n = (x) => (x == null ? 'NULL::numeric' : `${x}::numeric`);
exports.SQL_CASOS = `
  SELECT b.caso, vd.veredicto, v.usable, v.costo_unitario
    FROM (VALUES ${CASOS.map((c) => `('${c[0]}', ${n(c[1])}, ${n(c[2])}, ${n(c[3])}, ${n(c[4])}, ${n(c[5])})`).join(',\n')})
         AS b(caso, costo_kepler, costo_ficha, factor_dos, factor_tres, compra_mediana)
  ${VEREDICTO_SQL}`;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`SET LOCAL statement_timeout = '180s'`);

  // `kepler_ods.*` lo crea la ingesta, no una migración: sin moldes la vista no compila (base de
  // pruebas vacía). Se omite CON aviso; quien la lea con to_regclass lo DECLARA.
  const [{ ok }] = (
    await knex.raw(`SELECT (to_regclass('kepler_ods.kdij') IS NOT NULL
                        AND to_regclass('analytics.v_kepler_unit_ladder') IS NOT NULL
                        AND to_regclass('analytics.v_kepler_item_cost') IS NOT NULL) AS ok`)
  ).rows;
  if (!ok) {
    // eslint-disable-next-line no-console
    console.log(`  ⚠ [ICR.Z0.5] falta kepler_ods.kdij o sus vecinas — ${VISTA} omitida`);
    return;
  }

  // ⛔ Regla 12: el veredicto se ejerce con respuestas conocidas ANTES de crear la vista. Si uno de
  // los CASOS no da lo esperado (en particular, si el $949.25 saliera usable), la migración FALLA.
  const { rows } = await knex.raw(exports.SQL_CASOS);
  const mal = CASOS.filter((c) => {
    const r = rows.find((x) => x.caso === c[0]);
    const costo = r && r.costo_unitario == null ? null : Number(r && r.costo_unitario);
    return !r || r.veredicto !== c[6] || r.usable !== c[7] || costo !== c[8];
  });
  if (mal.length) throw new Error(`[ICR.Z0.5] el veredicto no da lo esperado en: ${mal.map((c) => c[0]).join(', ')}`);

  await knex.raw(`CREATE OR REPLACE VIEW ${VISTA} WITH (security_invoker = true) AS ${SELECT_SQL}`);
  await knex.raw(`COMMENT ON VIEW ${VISTA} IS
    '[ICR.Z0.5] Costo por producto y almacen en la UNIDAD BASE del conteo (kdil = kdii.c11), sin IVA, con su veredicto: kdik.c16 ubicado en la escalera de la ficha (misma regla que v_kepler_standard_cost) y contrastado contra lo PAGADO (mediana de las ultimas 5 compras X-A-40 en 365 dias, kdij; si la sucursal no compro, las de oficinas 00, columna compra_de). usable=true solo si paso el contraste (compra, o ficha sin compras: contraste=ficha); lo demas sale con costo_unitario NULL y motivo, nunca 0. Filtrar por warehouse_id (y product_id). derive-no-copy.'`);
  await knex.raw(`GRANT SELECT ON ${VISTA} TO app_runtime`);
  await knex.raw(`DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dev_ro') THEN
    EXECUTE 'GRANT SELECT ON ${VISTA} TO dev_ro'; END IF; END $$`);

  // ⛔ ADR-057: security_invoker no sobrevive a un CREATE OR REPLACE hecho por otro; se verifica.
  const [{ opts }] = (
    await knex.raw(`SELECT array_to_string(reloptions, ',') AS opts FROM pg_class WHERE oid = '${VISTA}'::regclass`)
  ).rows;
  if (!opts || !opts.includes('security_invoker=true')) {
    throw new Error(`[ICR.Z0.5] ${VISTA} quedó sin security_invoker`);
  }
  // eslint-disable-next-line no-console
  console.log(`  ✓ [ICR.Z0.5] ${VISTA} (security_invoker) · ${CASOS.length} casos de respuesta conocida en verde`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`: la vista es nueva y nada dependía de ella antes. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`DROP VIEW IF EXISTS ${VISTA}`);
};
