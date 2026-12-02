'use strict';
/**
 * `[ICR.Z0.6]` — **Familias de productos parecidos**: `analytics.v_product_family`
 * (`derive-no-copy` sobre `kepler_ods.kdii` vía `analytics.v_erp_product_lines`, regla 1 / ADR-056).
 *
 * ── Para qué ────────────────────────────────────────────────────────────────────────────────
 * La conciliación del inventario total propone la causa «par en la familia» (plan, etapa 6):
 * faltante de un producto y sobrante de otro **parecido** = una reclasificación, no dos ajustes.
 * Y el informe analiza la merma por familia. Hace falta decir, por producto, con quién se confunde.
 *
 * ── Lo que Kepler YA tiene, medido (pg-prod, sólo lectura, 2026-12-02) ──────────────────────
 * `analytics.v_erp_product_lines` (PQ.144) ya publica la jerarquía de la ficha y aquí se REUSA:
 *   `kdii.c3 → kdig` «línea» (en la práctica el fabricante/marca: FERRERO, LA ROSA, CCP…),
 *   `kdii.c4 → kdie` «tipo» = departamento (11: DULCES, BOTANAS, DESECHABLES…),
 *   `kdii.c5 → kdif` «grupo» = categoría (231: CHOCOLATE PASTELITO, MAZAPAN CACAHUATE…).
 * Llenado en los 2,252 productos con existencia ≠ 0 de Yurécuaro (código `00001` «NO APLICA»
 * cuenta como VACÍO): línea 2,197 (97.6 %) · departamento 1,727 (76.7 %) · categoría 1,495
 * (66.4 %). En el catálogo entero (9,634 fichas por sucursal) la categoría cae a 40.6 %.
 * ⛔ Ninguna de las tres es «el mismo producto en otro sabor o presentación»: la línea mete en una
 * bolsa los 51 productos de LA ROSA y la categoría junta marcas distintas. Por eso, una regla
 * derivada del NOMBRE dentro de la línea, con dos llaves:
 *
 *  · `familia_id` = línea + el nombre SIN números (sin gramaje, piezas, «/6», «#9», «08X12»):
 *    **el mismo producto en otra presentación** («LA ROSA MAZAPAN /30» ↔ «LA ROSA MAZAPAN 12»,
 *    «TANG FRESA (11G) /8» ↔ «(13GR) / 8», «ALTOS BAJA CORT 08X12» ↔ «10X15»).
 *    Revisado a mano: 40 de 40 pares al azar (un compañero al azar por producto) son eso.
 *    `confianza_familia = 'alta'`.
 *  · `variante_id` = línea + raíz del nombre (primera palabra, o dos si es «LA», «EL»… o de ≤2
 *    letras) + la FIRMA de presentación (gramaje, piezas, «/N», «#N», «NxM») + categoría:
 *    **la misma presentación en otro sabor o color** («VUALA VAINILLA (60GR)/6» ↔ «VUALA CHOCOLATE
 *    (60GR)/6», «TANG FRESA (13GR)/8» ↔ «TANG JAMAICA (13GR)/8»). Revisado a mano: 34 de 40 con
 *    categoría y 27 de 30 sin ella (los errores: dos productos distintos de la misma marca y el
 *    mismo empaque, «BORRACHO PISTILLOS» ↔ «TEPOROCHOS»). `confianza_variante = 'media'`.
 *  Dos productos son «par en la familia» si comparten `familia_id` (alta) o `variante_id` (media).
 *  Cobertura en Yurécuaro: 1,140 de 2,242 productos con existencia y ficha (51 %) tienen al menos
 *  un pariente; 335 por familia y 993 por variante.
 *
 * ── Lo que NO hace, declarado ───────────────────────────────────────────────────────────────
 *  · Sin línea (o línea `00001`) no hay llave: `familia_id`/`variante_id` NULL con su motivo
 *    (2.4 % de lo que tiene existencia en Yurécuaro).
 *  · Sin firma de presentación no hay `variante_id` (los sabores sin gramaje ni piezas en el nombre
 *    sólo se emparejan si el nombre sin números coincide).
 *  · La RECALL (pares reales que la regla no ve, p. ej. dos líneas para el mismo fabricante) NO
 *    está medida.
 *  · Departamento y categoría se publican como Kepler los tiene (sin inventar el que falta).
 *
 * Sin tablas, sin filas, sin índices. Idempotente (`CREATE OR REPLACE VIEW`).
 *
 * @param { import("knex").Knex } knex
 */

const VISTA = 'analytics.v_product_family';

/**
 * Del nombre a sus llaves, sobre un renglón `pl` con (linea_code, nombre, grupo_code). Se exporta
 * para que la prueba lo ejerza con nombres de respuesta conocida — la MISMA consulta que la vista.
 * ⚠️ `COLLATE "C"` en el orden de la firma: sin él la llave dependería de la intercalación de la base.
 */
const NOMBRE_SQL = `
  CROSS JOIN LATERAL (SELECT btrim(regexp_replace(translate(upper(coalesce(pl.nombre, '')), 'ÁÉÍÓÚÜÑÈ', 'AEIOUUNE'),
                                                  '[^A-Z0-9/.#]+', ' ', 'g')) AS norm,
                             CASE WHEN pl.linea_code IS NOT NULL AND pl.linea_code <> '00001' THEN pl.linea_code END AS lin,
                             CASE WHEN pl.grupo_code IS NOT NULL AND pl.grupo_code <> '00001' THEN pl.grupo_code END AS cat) nn
  CROSS JOIN LATERAL (SELECT
      (SELECT string_agg(DISTINCT q.t, ' ' ORDER BY q.t)
         FROM (SELECT regexp_replace(regexp_replace(m[1], ' ', '', 'g'), '(GRS|GR)$', 'G') COLLATE "C" AS t
                 FROM regexp_matches(nn.norm,
                   '([0-9]+(\\.[0-9]+){0,1} {0,1}(KG|GRS|GR|G|ML|LTS|LT|L|OZ)\\M|/ {0,1}[0-9]+|[0-9]+ {0,1}PZS{0,1}\\M|[0-9]+ {0,1}P\\M|# {0,1}[0-9]+|[0-9]+X[0-9]+)',
                   'g') AS m) q) AS firma,
      btrim(regexp_replace(regexp_replace(regexp_replace(nn.norm, '[/.#]', ' ', 'g'), '\\S*[0-9]\\S*', ' ', 'g'), '\\s+', ' ', 'g')) AS sin_numeros
      OFFSET 0) nf  -- OFFSET 0: barrera para que la firma se calcule UNA vez y no en cada columna que la usa (medido: 6 veces)
  CROSS JOIN LATERAL (SELECT regexp_split_to_array(nf.sin_numeros, ' ') AS tk) nt
  CROSS JOIN LATERAL (SELECT
      CASE WHEN nf.sin_numeros = '' THEN NULL
           WHEN nt.tk[1] IN ('LA', 'EL', 'LOS', 'LAS', 'DE', 'DON', 'MI', 'SAN', 'THE', 'MR', 'DR') OR length(nt.tk[1]) <= 2
             THEN btrim(nt.tk[1] || ' ' || coalesce(nt.tk[2], ''))
           ELSE nt.tk[1] END AS raiz) nr
  CROSS JOIN LATERAL (SELECT
      CASE WHEN nn.lin IS NOT NULL AND nf.sin_numeros <> '' THEN nn.lin || '|' || nf.sin_numeros END AS familia_id,
      CASE WHEN nn.lin IS NOT NULL AND nr.raiz IS NOT NULL AND nf.firma IS NOT NULL
           THEN nn.lin || '|' || nr.raiz || '|' || nf.firma || '|' || coalesce(nn.cat, '-') END AS variante_id) nk`;

const SELECT_SQL = `
 SELECT pl.tenant_id, w.id AS warehouse_id, pl.suc_code AS kepler_code, p.id AS product_id, pl.sku, pl.nombre,
        nn.lin AS linea_code, CASE WHEN nn.lin IS NOT NULL THEN pl.linea END AS linea,
        CASE WHEN pl.tipo_code <> '00001' THEN pl.tipo_code END AS departamento_code,
        CASE WHEN pl.tipo_code <> '00001' THEN pl.tipo END AS departamento,
        nn.cat AS categoria_code, CASE WHEN nn.cat IS NOT NULL THEN pl.grupo END AS categoria,
        nk.familia_id, CASE WHEN nk.familia_id IS NOT NULL THEN 'alta' END AS confianza_familia,
        nk.variante_id, CASE WHEN nk.variante_id IS NOT NULL THEN 'media' END AS confianza_variante,
        nr.raiz, nf.firma AS presentacion, nf.sin_numeros AS nombre_sin_numeros,
        CASE WHEN nn.lin IS NULL THEN 'sin_linea'
             WHEN nf.sin_numeros = '' THEN 'nombre_sin_texto'
             WHEN nf.firma IS NULL THEN 'sin_presentacion_en_el_nombre' END AS motivo_sin_llave
   FROM analytics.v_erp_product_lines pl
   JOIN commercial.warehouses w
     ON w.tenant_id = pl.tenant_id AND btrim(w.kepler_code) = pl.suc_code AND w.deleted_at IS NULL
   LEFT JOIN catalog.products p
     ON p.tenant_id = pl.tenant_id AND p.sku::text = pl.sku AND p.deleted_at IS NULL
  ${NOMBRE_SQL}`;

exports.VISTA = VISTA;
exports.SELECT_SQL = SELECT_SQL;
exports.NOMBRE_SQL = NOMBRE_SQL;

/**
 * Nombres de respuesta CONOCIDA (línea, nombre, categoría → familia_id, variante_id). Pares que
 * DEBEN coincidir y pares que NO deben (prueba negativa): si la regla se rompe, el `up` FALLA.
 */
const CASOS = [
  ['vuala_vainilla', '1000', 'VUALA VAINILLA (60GR) / 6', '061', '1000|VUALA VAINILLA', '1000|VUALA|/6 60G|061'],
  ['vuala_chocolate', '1000', 'VUALA CHOCOLATE (60GR) / 6', '061', '1000|VUALA CHOCOLATE', '1000|VUALA|/6 60G|061'],
  ['vuala_swich', '1000', 'VUALA SWICH  (512GR) /16', '061', '1000|VUALA SWICH', '1000|VUALA|/16 512G|061'],
  ['rosa_mazapan_30', '285', 'LA ROSA MAZAPAN /30', '132', '285|LA ROSA MAZAPAN', '285|LA ROSA|/30|132'],
  ['rosa_mazapan_12', '285', 'LA ROSA MAZAPAN  12', '132', '285|LA ROSA MAZAPAN', null],
  ['tang_fresa_11', '550', 'TANG FRESA (11G) /8', null, '550|TANG FRESA', '550|TANG|/8 11G|-'],
  ['tang_fresa_13', '550', 'TANG FRESA (13GR) / 8', null, '550|TANG FRESA', '550|TANG|/8 13G|-'],
  ['tang_limon_13', '550', 'TANG LIMÓN (13GR) / 8', null, '550|TANG LIMON', '550|TANG|/8 13G|-'],
  ['altos_baja', '283', 'ALTOS BAJA CORT 08X12 1KG', null, '283|ALTOS BAJA CORT', '283|ALTOS|08X12 1KG|-'],
  ['altos_rollo', '283', 'ALTOS ROLLO VERDE 20X30 1KG', null, '283|ALTOS ROLLO VERDE', '283|ALTOS|1KG 20X30|-'],
  ['sin_linea', null, 'KINDER HUEVO JOYA 8', null, null, null],
  ['linea_no_aplica', '00001', 'KINDER HUEVO JOYA 8', null, null, null],
];
exports.CASOS = CASOS;

const s = (x) => (x == null ? 'NULL::text' : `'${x.replace(/'/g, "''")}'`);
exports.SQL_CASOS = `
  SELECT pl.caso, nk.familia_id, nk.variante_id
    FROM (VALUES ${CASOS.map((c) => `(${s(c[0])}, ${s(c[1])}, ${s(c[2])}, ${s(c[3])})`).join(',\n')})
         AS pl(caso, linea_code, nombre, grupo_code)
  ${NOMBRE_SQL}`;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`SET LOCAL statement_timeout = '180s'`);

  const [{ ok }] = (await knex.raw(`SELECT to_regclass('analytics.v_erp_product_lines') IS NOT NULL AS ok`)).rows;
  if (!ok) {
    // eslint-disable-next-line no-console
    console.log(`  ⚠ [ICR.Z0.6] falta analytics.v_erp_product_lines — ${VISTA} omitida`);
    return;
  }

  // ⛔ Regla 12: la regla del nombre se ejerce con respuestas conocidas ANTES de crear la vista.
  const { rows } = await knex.raw(exports.SQL_CASOS);
  const mal = CASOS.filter((c) => {
    const r = rows.find((x) => x.caso === c[0]);
    return !r || r.familia_id !== c[4] || r.variante_id !== c[5];
  });
  if (mal.length) {
    throw new Error(`[ICR.Z0.6] la regla del nombre no da lo esperado en: ${mal.map((c) => c[0]).join(', ')}`);
  }

  await knex.raw(`CREATE OR REPLACE VIEW ${VISTA} WITH (security_invoker = true) AS ${SELECT_SQL}`);
  await knex.raw(`COMMENT ON VIEW ${VISTA} IS
    '[ICR.Z0.6] Familias de productos parecidos por producto y sucursal: familia_id = linea (kdii.c3) + nombre sin numeros (mismo producto, otra presentacion; confianza alta, 40/40 revisados a mano) y variante_id = linea + raiz del nombre + firma de presentacion + categoria (misma presentacion, otro sabor; confianza media, 34/40 y 27/30). Par en la familia = comparten familia_id o variante_id. Departamento y categoria de Kepler via v_erp_product_lines (NO APLICA = NULL). Filtrar por warehouse_id o kepler_code. derive-no-copy.'`);
  await knex.raw(`GRANT SELECT ON ${VISTA} TO app_runtime`);
  await knex.raw(`DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dev_ro') THEN
    EXECUTE 'GRANT SELECT ON ${VISTA} TO dev_ro'; END IF; END $$`);

  // ⛔ ADR-057: security_invoker no sobrevive a un CREATE OR REPLACE hecho por otro; se verifica.
  const [{ opts }] = (
    await knex.raw(`SELECT array_to_string(reloptions, ',') AS opts FROM pg_class WHERE oid = '${VISTA}'::regclass`)
  ).rows;
  if (!opts || !opts.includes('security_invoker=true')) {
    throw new Error(`[ICR.Z0.6] ${VISTA} quedó sin security_invoker`);
  }
  // eslint-disable-next-line no-console
  console.log(`  ✓ [ICR.Z0.6] ${VISTA} (security_invoker) · ${CASOS.length} nombres de respuesta conocida en verde`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`: la vista es nueva y nada dependía de ella antes. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`DROP VIEW IF EXISTS ${VISTA}`);
};
