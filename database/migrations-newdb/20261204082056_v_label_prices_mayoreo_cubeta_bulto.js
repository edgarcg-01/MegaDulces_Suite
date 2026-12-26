'use strict';
/**
 * `[VAC.CUB.1]` — El mayoreo de lo que Kepler vende por CUBETA o por BULTO.
 *
 * ── El defecto ──────────────────────────────────────────────────────────────────────────────
 * `analytics.v_label_prices` (`20260919140000`) resuelve la unidad base (`kdii.c11`) a una llave
 * con la que busca el escalón en `kdpv_prod_util.c2`: `KG`, un gramaje numérico, `PAQ`, `CJA`, y
 * TODO lo demás a `'PZA'`. Con base `CUB` o `BTO` buscaba el escalón de una pieza que esos
 * productos no tienen:
 *  · el escalón de la propia cubeta/bulto (el que Kepler cobra) no se encontraba nunca, y
 *  · donde Kepler conserva un escalón `PZA` de un producto sin pieza, se publicaba ése.
 *
 * Lo reportó la lista de Compras del 2026-11-26 (51008, 57009, 95216, 99191: «desde 3» con
 * descuento en Kepler y sin mayoreo en el verificador).
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-12-04) ────────────────────────────────────────
 *  · 12 SKUs con base `CUB`/`BTO`, 107 pares (sku, tienda). Fuera de esos 107 la vista no cambia:
 *    la llave nueva sólo existe para esas dos unidades (diff completo de la vista, ver el log).
 *  · ⭐ Árbitro con dinero (ADR-059; `kdm2` U-D, 120 días, tiendas 01–08), renglones de 3 o más:
 *    Kepler cobró el escalón de la PROPIA unidad **172** veces (57009: 91, 99040: 78, 99010: 3 de
 *    3) y uno de `PZA` o `KG` **0** veces. Es la regla 2 de `ERP_KEPLER.md` §2.7 `[E.24]`: el
 *    tramo de la propia unidad que contiene la cantidad; sin tramo, la lista.
 *  · Lo que deja de publicarse: escalones `PZA` de productos sin pieza, p. ej. el 99205 (bulto de
 *    $568.20) salía «desde 3 a $320.03», un 44 % abajo, que Kepler no cobra (regla 2: sin tramo
 *    `BTO`, la lista).
 *
 * `grouped` sigue siendo sólo PAQ/CJA: la cubeta y el bulto son la unidad que se vende suelta, así
 * que su escalón viaja en `wholesale_piece_*` («el mayoreo de la BASE», como lo leen el verificador
 * y el motor de cotizaciones). `wholesale_pack_*` queda NULL para ellos (antes traía un escalón
 * `PAQ` de productos sin paquete, p. ej. 99040).
 *
 * El cotizador ya cobraba bien: arma la escalera de `kdpv_prod_util` por la unidad propia y la vista
 * sólo es su respaldo sin escalera (57009 cotizado a $1,484.18; ninguno de los 9 usó el respaldo en
 * 180 días). Quien cambia de verdad es el verificador.
 *
 * ⚠️ El resto de las unidades del ELSE (`PZA`, vacía, `SER`, `IND`) NO se tocan: no se midieron ni
 *    se arbitraron, y `SER` son códigos de servicio, no productos.
 *
 * `CREATE OR REPLACE` conserva los permisos (no hay DROP). El SQL es el de `20260919140000` con
 * UN cambio, en `bp`; el `down` vuelve a correr aquella migración tal cual.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

// Idénticos a `20260919140000_v_label_prices.js` (ver allí por qué `{0,1}` y no `?`, y las clases POSIX).
const GRAMAJE = `regexp_match(btrim(k.c2::text),
  '([0-9]+([.,][0-9]+){0,1})[[:space:]]*(kilogramos{0,1}|kgs{0,1}|kilos{0,1}|gramos{0,1}|grs{0,1}|mililitros{0,1}|mls{0,1}|litros{0,1}|lts{0,1}|oz|kg|gr|ml|lt|k|g|l)([^a-z0-9]|$)', 'i')`;

const BC_RAW = `CASE WHEN btrim(k.c7::text) ~ '^([0-9]{13}|[0-9]{12}|[0-9]{8})$'
                     THEN btrim(k.c7::text) ELSE btrim(coalesce(k.c95::text,'')) END`;

const SELECT_VISTA = `
SELECT
  btrim(k.sucursal::text)                       AS sucursal,
  btrim(k.c1)                                   AS sku,
  btrim(k.c2::text)                             AS name,
  g.content,
  CASE WHEN b.fmt IS NULL THEN NULL ELSE b.raw END AS barcode,
  b.fmt                                         AS barcode_format,
  k.c90::numeric                                AS piece_price,
  -- El mayoreo se reparte segun la unidad BASE, igual que assembleLabel(): con base agrupada
  -- (PAQ/CJA) el peldano de la base va a las columnas de PAQUETE y las de PIEZA quedan NULL.
  CASE WHEN bp.grouped THEN NULL ELSE bt.min_qty END AS wholesale_piece_min_qty,
  CASE WHEN bp.grouped THEN NULL ELSE bt.price   END AS wholesale_piece_price,
  u.pack_size,
  u.pack_price,
  CASE WHEN bp.grouped THEN bt.price
       WHEN bp.key = 'PZA' THEN pt.price END     AS wholesale_pack_price,
  CASE WHEN bp.grouped THEN bt.min_qty
       WHEN bp.key = 'PZA' THEN pt.min_qty END   AS wholesale_pack_min_qty,
  u.box_size,
  u.box_price,
  nullif(upper(btrim(k.c11::text)), '')         AS unit_base,
  (bp.key = 'KG')                               AS sold_by_kg,
  now()                                         AS computed_at
FROM kepler_ods.kdii k
CROSS JOIN LATERAL (
  SELECT key, key IN ('PAQ','CJA') AS grouped FROM (
    SELECT CASE WHEN upper(btrim(k.c11::text)) = 'KG'  THEN 'KG'
                WHEN upper(btrim(k.c11::text)) ~ '^[0-9]+$' THEN upper(btrim(k.c11::text))
                WHEN upper(btrim(k.c11::text)) = 'PAQ' THEN 'PAQ'
                WHEN upper(btrim(k.c11::text)) = 'CJA' THEN 'CJA'
                -- [VAC.CUB.1] La cubeta y el bulto buscan SU escalon: Kepler cobra ese (172 a 0).
                WHEN upper(btrim(k.c11::text)) IN ('CUB','BTO') THEN upper(btrim(k.c11::text))
                ELSE 'PZA' END AS key) z
) bp
-- El PRIMER peldano alcanzable (menor umbral), desempatado por menor precio. NO el mas barato:
-- medido en prod, el mas barato es casi siempre el mas profundo y la etiqueta terminaba pidiendo
-- el triple de cantidad para ahorrar menos del 1%.
LEFT JOIN LATERAL (
  SELECT u2.c7::numeric AS price, floor(u2.c4::numeric)::int AS min_qty
    FROM kepler_ods.kdpv_prod_util u2
   WHERE u2.sucursal = btrim(k.sucursal::text) AND u2.c1 = btrim(k.c1)
     AND btrim(u2.c2::text) = bp.key
     AND u2.c7::numeric > 0 AND floor(u2.c4::numeric)::int > 1
   ORDER BY floor(u2.c4::numeric)::int ASC, u2.c7::numeric ASC
   LIMIT 1) bt ON true
LEFT JOIN LATERAL (
  SELECT u3.c7::numeric AS price, floor(u3.c4::numeric)::int AS min_qty
    FROM kepler_ods.kdpv_prod_util u3
   WHERE u3.sucursal = btrim(k.sucursal::text) AND u3.c1 = btrim(k.c1)
     AND btrim(u3.c2::text) = 'PAQ'
     AND u3.c7::numeric > 0 AND floor(u3.c4::numeric)::int > 1
   ORDER BY floor(u3.c4::numeric)::int ASC, u3.c7::numeric ASC
   LIMIT 1) pt ON true
-- resolveUnits(): las dos ranuras de kdii, y la SEGUNDA pisa a la primera si las dos son PAQ
-- (es el orden en que las recorre el importer). Solo cuenta con factor > 1.
CROSS JOIN LATERAL (
  SELECT
    CASE WHEN btrim(k.c83::text)='PAQ' AND floor(k.c84::numeric)::int > 1 THEN floor(k.c84::numeric)::int
         WHEN btrim(k.c80::text)='PAQ' AND floor(k.c81::numeric)::int > 1 THEN floor(k.c81::numeric)::int END AS pack_size,
    CASE WHEN btrim(k.c83::text)='PAQ' AND floor(k.c84::numeric)::int > 1 THEN k.c92::numeric
         WHEN btrim(k.c80::text)='PAQ' AND floor(k.c81::numeric)::int > 1 THEN k.c91::numeric END AS pack_price,
    CASE WHEN btrim(k.c83::text)='CJA' AND floor(k.c84::numeric)::int > 1 THEN floor(k.c84::numeric)::int
         WHEN btrim(k.c80::text)='CJA' AND floor(k.c81::numeric)::int > 1 THEN floor(k.c81::numeric)::int END AS box_size,
    CASE WHEN btrim(k.c83::text)='CJA' AND floor(k.c84::numeric)::int > 1 THEN k.c92::numeric
         WHEN btrim(k.c80::text)='CJA' AND floor(k.c81::numeric)::int > 1 THEN k.c91::numeric END AS box_price
) u
CROSS JOIN LATERAL (
  SELECT raw, CASE WHEN raw ~ '^[0-9]{13}$' THEN 'EAN13'
                   WHEN raw ~ '^[0-9]{12}$' THEN 'UPC'
                   WHEN raw ~ '^[0-9]{8}$'  THEN 'EAN8' END AS fmt
    FROM (SELECT ${BC_RAW} AS raw) y
) b
CROSS JOIN LATERAL (
  SELECT CASE WHEN m IS NULL THEN NULL ELSE
    replace(m[1], ',', '.') || ' ' ||
    CASE WHEN lower(m[3]) = 'oz'                 THEN 'oz'
         WHEN lower(m[3]) LIKE 'k%'              THEN 'kg'
         WHEN lower(m[3]) LIKE 'ml%'             THEN 'ml'
         WHEN lower(m[3]) LIKE 'mili%'           THEN 'ml'
         WHEN lower(m[3]) LIKE 'g%'              THEN 'g'
         ELSE 'l' END
  END AS content
  FROM (SELECT ${GRAMAJE} AS m) x
) g
WHERE btrim(coalesce(k.c1,'')) <> '' AND k.c90::numeric > 0.05`;

const COMENTARIO = `derive-no-copy sobre kepler_ods.kdii + kdpv_prod_util: la etiqueta de anaquel por (sucursal, sku), con la MISMA logica que services/feeds-ingest/label-compute.js. Existe para que la etiqueta tenga UNA sola fuente y UNA sola frescura (~1-2 min del carril del ODS) en vez de mezclar el precio base vivo con el mayoreo/caja de una tabla batch de hasta 32 min. Predicados CRUDOS sobre kdpv_prod_util a proposito: su PK es sobre columnas sin btrim (5 bloques contra 3,614). [VAC.CUB.1] Con base CUB/BTO el escalon es el de la propia cubeta/bulto (arbitrado con dinero: 172 a 0), no el de PZA.`;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`CREATE OR REPLACE VIEW analytics.v_label_prices AS ${SELECT_VISTA}`);
  await knex.raw(`COMMENT ON VIEW analytics.v_label_prices IS '${COMENTARIO}'`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`: la definición, el permiso y el comentario de `20260919140000`. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await require('./20260919140000_v_label_prices.js').up(knex);
};

// Para el instrumento de medición (antes/después) y las pruebas: la consulta EXACTA que publica la vista.
exports.SELECT_VISTA = SELECT_VISTA;
