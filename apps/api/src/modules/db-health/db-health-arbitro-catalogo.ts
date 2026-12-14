/**
 * `[CANON.6.11]` ÁRBITRO del catálogo mantenido por evento: tres sensores de `db-health` que dicen si el
 * hop-2 de la ingesta dejó algo sin tomar.
 *
 * Desde CANON.6.8–6.10 tres datos de `catalog.products` ya no los reescribe un nocturno: los mantiene el
 * hop-2 (`services/feeds-ingest`) AL LLEGAR el cambio de Kepler, y si un normalizador falla se reintenta
 * partiendo el lote. Lo que siga sin tomarse no lo vería nadie — por eso estos sensores: comparan lo
 * guardado contra lo que la regla dice HOY sobre `kepler_ods` y **deben dar 0**. Es el «reloj que sólo se
 * tolera como árbitro que alarma» del anexo CANON §8.0: el escáner de `db-health` ya corre cada 5 min y
 * abre la alerta (warn → bandeja; critical → además correo).
 *
 *   markup  — `markup_pct` vs promedio de `kdpv_prod_util.c6` en la '03'   (normalizeMarkup)
 *   promo   — `is_promo` vs la regla única de CANON.6.9                     (normalizePromo)
 *   nombres — `nombre` vs la identidad retail-primero de `kdii`, SIN contar los que frena la unique
 *             (marca, nombre): Kepler llama «INHABILITADO»/«* DESCONTINUADO» a varios de una misma
 *             marca y sólo uno puede llevar ese nombre                       (normalizeProductsFromOds)
 *
 * ⚠️ La regla está escrita DOS veces a propósito — aquí en SQL y en el normalizador en JS — y la prueba
 * `database/tests/test-newdb-arbitro-catalogo.js` las cruza: con el normalizador recién corrido el sensor
 * da 0, y con un valor alterado da exactamente uno. Si alguien cambia una sin la otra, esa prueba lo ve.
 * Lo que este árbitro NO puede ver: que la regla misma esté mal (para eso los dos lados dirían lo mismo).
 *
 * Veredicto, codificado como EDAD porque `classify()` sólo sabe leer edad (mismo recurso que
 * `cedis_kepler_saldo`), con `warnH 24 / critH 48`:
 *   0 difieren          → `now()`                    → ok
 *   1–50                → `now() - 30 h`             → warn  (un evento que no se tomó)
 *   más de 50           → `now() - 100 días`         → critical (el hop-2 de esa tabla no corre)
 *   0 productos a la vista → `now() - 100 días` + «NO MEDIDO» (sin tenant o sin permiso: nunca verde)
 * Un evento a medio camino (fila ya en el ODS, normalizador aún corriendo, ~1–2 s) puede dar un warn de
 * un ciclo: se resuelve solo en el siguiente escaneo.
 *
 * ⛔ FECHA DE RETIRO (Edgar, 2026-11-12: el reloj sólo como árbitro, y con fecha de retiro). Cada sensor
 * PIDE SU PROPIO RETIRO —se pone en warn con «CUMPLIÓ … retirar este sensor»— cuando su script nocturno
 * lleva 30 días sin correr (`analytics.cron_run_log`) y en esos 30 días no tuvo ni una alerta
 * (`analytics.db_health_alerts`). Con la ingesta desplegada esta semana, cae a mediados de diciembre. Si el
 * nocturno sigue corriendo, o hubo una alerta, NO se retira y la nota lo dice. Retirarlo = borrar su
 * entrada en `db-health.service.ts` y su SQL de aquí.
 *
 * La falla por EVENTO (la que el hop-2 escribe en `analytics.hop2_fallas` en el momento) tiene su propio
 * sensor, `hop2_fallas`: ése no compara nada, sólo lee lo que el hop-2 registró. Ése no se retira con
 * éstos: es la alarma del hop-2 mismo.
 *
 * Sin acentos graves en los SQL de abajo: viven en template literals. Costo medido en prod el 12-nov:
 * markup ~85 ms, promo ~150 ms, nombres ~300–380 ms; marcas ~200–450 ms y códigos ~400 ms (CANON.6.12/6.14); etiquetas
 * 580–730 ms (CANON.6.19).
 */

const T = `'00000000-0000-0000-0000-00000000d01c'`;
const TOPE_WARN = 50;

/**
 * Las dos columnas que espera `db-health`, a partir de un CTE `c(vistos, difieren)` que el sensor deja
 * abierto. Agrega `ret` (¿ya cumplió su condición de retiro?). `paso` = el script nocturno que este sensor
 * reemplaza; `llaves` = sus `cron_run_log.job_key` EXACTAS (con `LIKE '%…'` recorría las 2.18 M filas de la
 * bitácora: +500 ms por sensor; con la llave exacta va por `ix_crl_job`).
 */
function veredicto(clave: string, que: string, comoCerrar: string, paso: string, llaves: string[],
                   difiere = `con ${que} distinto al de Kepler`,
                   universo: { tabla: string; nombre: string } = { tabla: 'catalog.products', nombre: 'productos' }): string {
  const corridas = `analytics.cron_run_log WHERE tenant_id = ${T}
                       AND job_key = ANY(ARRAY[${llaves.map((k) => `'${k}'`).join(', ')}])`;
  return `,
  ret AS MATERIALIZED (
    SELECT NOT EXISTS (SELECT 1 FROM ${corridas} AND finished_at > now() - interval '30 days')
           AND NOT EXISTS (SELECT 1 FROM analytics.db_health_alerts
                            WHERE source_key = '${clave}' AND last_seen_at > now() - interval '30 days') AS retirable,
           (SELECT max(finished_at) FROM ${corridas}) AS ultimo_nocturno)
    SELECT CASE WHEN c.vistos = 0 THEN now() - interval '100 days'
                WHEN c.difieren = 0 AND ret.retirable THEN now() - interval '30 hours'
                WHEN c.difieren = 0 THEN now()
                WHEN c.difieren <= ${TOPE_WARN} THEN now() - interval '30 hours'
                ELSE now() - interval '100 days' END AS last_update,
           CASE WHEN c.vistos = 0 THEN 'NO MEDIDO: el sensor no ve ${universo.tabla} (sin tenant o sin permiso)'
                WHEN c.difieren = 0 AND ret.retirable
                  THEN 'CUMPLIÓ: 0 difieren, 30 días sin ${paso} y sin una alerta — retirar este sensor ([CANON.6.11])'
                WHEN c.difieren = 0
                  THEN '${que} al día con Kepler: 0 difieren de ' || c.vistos || ' ${universo.nombre} · se retira con 30 días sin ${paso}'
                       || coalesce(' (corrió por última vez el ' || to_char(ret.ultimo_nocturno AT TIME ZONE 'America/Mexico_City', 'DD/MM') || ')', '')
                       || ' y sin alertas'
                ELSE c.difieren || ' ${difiere}: el hop-2 no tomó su cambio' ||
                     CASE WHEN c.difieren > ${TOPE_WARN} THEN ' (son demasiados: ¿corre el hop-2 de esa tabla?)' ELSE '' END ||
                     '. ${comoCerrar}' END AS note_extra
      FROM c, ret`;
}

const VISTOS = `(SELECT count(*) FROM catalog.products WHERE tenant_id = ${T} AND deleted_at IS NULL)`;

/** Markup: misma regla que `normalizeMarkup` (sucursal de referencia '03' = MARGIN_BRANCH por defecto). */
export const ARBITRO_MARKUP_SQL = `
  WITH f AS (
    SELECT c1 AS sku, round(avg(c6::numeric), 4) AS markup
      FROM kepler_ods.kdpv_prod_util
     WHERE sucursal = '03' AND c6 IS NOT NULL AND btrim(coalesce(c1, '')) <> ''
     GROUP BY c1),
  c AS MATERIALIZED (
    SELECT ${VISTOS} AS vistos,
           count(*) FILTER (WHERE p.markup_pct IS DISTINCT FROM f.markup) AS difieren
      FROM f JOIN catalog.products p ON p.sku = f.sku AND p.tenant_id = ${T} AND p.deleted_at IS NULL)
  ${veredicto('catalogo_markup_evento', 'markup', 'Medir: node database/importers/kepler/import-margin.js; cerrar: --apply', 'import-margin.js',
    ['feed_nightly/import-margin.js'])}`;

/** Promo: misma regla que `normalizePromo` (todas las filas, borradas incluidas). */
export const ARBITRO_PROMO_SQL = `
  WITH k AS (
    SELECT btrim(c1) AS sku, max(c90::numeric) AS maxp
      FROM kepler_ods.kdii
     WHERE btrim(coalesce(c1, '')) <> '' AND btrim(sucursal) <> '00'
     GROUP BY btrim(c1)),
  r AS (
    SELECT p.is_promo AS antes,
           (CASE WHEN k.maxp IS NOT NULL THEN k.maxp <= 0.05 ELSE p.is_promo END)
           OR (p.deleted_at IS NULL AND (
                 coalesce(p.cost_base > 0 AND p.cost_base <= 0.05, false)
              OR (upper(p.nombre) LIKE '%= GRATIS%' AND (p.cost_base IS NULL OR p.cost_base <= 0.05)))) AS promo
      FROM catalog.products p LEFT JOIN k ON k.sku = p.sku
     WHERE p.tenant_id = ${T}),
  c AS MATERIALIZED (SELECT ${VISTOS} AS vistos, count(*) FILTER (WHERE promo IS DISTINCT FROM antes) AS difieren FROM r)
  ${veredicto('catalogo_promo_evento', 'la marca de promo', 'Medir: node database/importers/kepler/repoint-catalog-prices.js; cerrar: --apply', 'repoint-catalog-prices.js',
    ['feed_prices/repoint-catalog-prices.js --solo-promo', 'feed_nightly/repoint-catalog-prices.js --solo-promo',
     'feed_prices/repoint-catalog-prices.js --sync', 'feed_nightly/repoint-catalog-prices.js --gap-fill-only'])}`;

/** Nombres: identidad retail-primero de `kdii` (`identitySnapshotSql`), sin los que frena la unique. */
//  Atajo EXACTO, para no ordenar las ~76k filas de kdii en cada escaneo (eso costaba 0.6–5 s): un producto
//  cuyo nombre coincide con TODAS sus filas de kdii no puede diferir del ganador, así que la regla de
//  desempate (retail primero, precio más alto, sucursal menor) sólo se aplica a los que difieren de ALGUNA
//  fila — incluido el caso CEDIS contra tiendas (H12). Hoy son ~11.
export const ARBITRO_NOMBRES_SQL = `
  WITH cand AS MATERIALIZED (
    SELECT DISTINCT p.sku
      FROM kepler_ods.kdii k
      JOIN catalog.products p ON p.sku = btrim(k.c1) AND p.tenant_id = ${T} AND p.deleted_at IS NULL
     WHERE btrim(coalesce(k.c2, '')) <> '' AND p.nombre IS DISTINCT FROM btrim(k.c2)),
  una AS (
    SELECT DISTINCT ON (btrim(k.c1)) btrim(k.c1) AS sku, btrim(k.c2) AS nombre, btrim(k.c3::text) AS linea
      FROM kepler_ods.kdii k
     WHERE btrim(k.c1) IN (SELECT sku FROM cand) AND btrim(coalesce(k.c2, '')) <> ''
     ORDER BY btrim(k.c1), (btrim(k.sucursal) <> '00') DESC, k.c90::numeric DESC NULLS LAST, btrim(k.sucursal)),
  d AS (
    SELECT p.id, p.brand_id, u.nombre,
           CASE WHEN btrim(upper(p.nombre)) <> btrim(upper(u.nombre))
                THEN coalesce((SELECT b.id FROM catalog.brands b WHERE b.tenant_id = ${T} AND b.deleted_at IS NULL
                                 AND btrim(b.code) = u.linea LIMIT 1), p.brand_id)
                ELSE p.brand_id END AS marca
      FROM una u JOIN catalog.products p ON p.sku = u.sku AND p.tenant_id = ${T} AND p.deleted_at IS NULL
     WHERE p.nombre IS DISTINCT FROM u.nombre),
  c AS MATERIALIZED (
    SELECT ${VISTOS} AS vistos,
           (SELECT count(*) FROM d WHERE NOT EXISTS (
              SELECT 1 FROM catalog.products p2 WHERE p2.tenant_id = ${T} AND p2.id <> d.id
                 AND p2.brand_id = d.marca AND p2.nombre = d.nombre)) AS difieren)
  ${veredicto('catalogo_nombres_evento', 'nombre', 'Medir: node database/importers/kepler/repoint-catalog-names.js; cerrar: --apply', 'repoint-catalog-names.js',
    ['feed_nightly/repoint-catalog-names.js'])}`;

/**
 * `[CANON.6.12]` Marcas: misma regla que `normalizeBrandsFromKdig` (y `normalizeProductsFromOds` para SIN-LINEA).
 * Cuenta dos cosas que deben ser 0:
 *   · nombres de línea de `kdig` cuyo código no es de ninguna marca viva y que la regla daría de alta (el nombre
 *     no es de ninguna marca, viva o borrada) o adoptaría (es de UNA marca viva sin código). Los conflictos —el
 *     nombre ya es de otra marca con código— y los nombres borrados en la dedup NO cuentan: son decisión, no hueco;
 *   · productos vivos en SIN-LINEA cuya línea (identidad retail-primero de `kdii`) ya es una marca viva, sin
 *     contar los que frena la unique (marca, nombre).
 * Sólo mira los productos en SIN-LINEA (~250), no todo `kdii`: ~10 ms de catálogo + un recorrido de `kdii`.
 */
export const ARBITRO_MARCAS_SQL = `
  WITH k AS (
    SELECT DISTINCT ON (btrim(c1)) btrim(c1) AS code, upper(btrim(regexp_replace(c2, '\\s+', ' ', 'g'))) AS nombre
      FROM kepler_ods.kdig
     WHERE btrim(coalesce(c1, '')) <> '' AND btrim(coalesce(c2, '')) <> ''
     ORDER BY btrim(c1), btrim(sucursal)),
  alta AS (
    SELECT DISTINCT k.nombre FROM k
     WHERE NOT EXISTS (SELECT 1 FROM catalog.brands b WHERE b.tenant_id = ${T} AND b.deleted_at IS NULL AND btrim(b.code) = k.code)
       AND (NOT EXISTS (SELECT 1 FROM catalog.brands b WHERE b.tenant_id = ${T} AND btrim(upper(b.nombre)) = k.nombre)
            OR (SELECT count(*) FROM catalog.brands b WHERE b.tenant_id = ${T} AND b.deleted_at IS NULL
                   AND btrim(upper(b.nombre)) = k.nombre) = 1
               AND EXISTS (SELECT 1 FROM catalog.brands b WHERE b.tenant_id = ${T} AND b.deleted_at IS NULL
                              AND b.code IS NULL AND btrim(upper(b.nombre)) = k.nombre))),
  sl AS MATERIALIZED (
    SELECT p.id, p.sku, p.nombre
      FROM catalog.products p JOIN catalog.brands b ON b.id = p.brand_id AND b.code = 'SIN-LINEA'
     WHERE p.tenant_id = ${T} AND p.deleted_at IS NULL AND p.sku IS NOT NULL),
  una AS (
    SELECT DISTINCT ON (btrim(k.c1)) btrim(k.c1) AS sku, btrim(k.c3::text) AS linea
      FROM kepler_ods.kdii k
     WHERE btrim(k.c1) IN (SELECT sku FROM sl) AND btrim(coalesce(k.c2, '')) <> ''
     ORDER BY btrim(k.c1), (btrim(k.sucursal) <> '00') DESC, k.c90::numeric DESC NULLS LAST, btrim(k.sucursal)),
  mov AS (
    SELECT sl.id, sl.nombre, b.id AS marca
      FROM sl JOIN una u ON u.sku = sl.sku
      JOIN catalog.brands b ON b.tenant_id = ${T} AND b.deleted_at IS NULL AND btrim(b.code) = u.linea AND b.code <> 'SIN-LINEA'),
  c AS MATERIALIZED (
    SELECT ${VISTOS} AS vistos,
           (SELECT count(*) FROM alta)
           + (SELECT count(*) FROM mov WHERE NOT EXISTS (
                SELECT 1 FROM catalog.products p2 WHERE p2.tenant_id = ${T} AND p2.id <> mov.id
                   AND p2.brand_id = mov.marca AND p2.nombre = mov.nombre)) AS difieren)
  ${veredicto('catalogo_marcas_evento', 'marca', 'Medir: node database/importers/kepler/import-brands-lineas.js; cerrar: --apply', 'import-brands-lineas.js',
    ['feed_catalog/import-brands-lineas.js'],
    'sin tomar de Kepler (líneas sin marca, o productos en SIN-LINEA cuya línea ya es marca)')}`;

/**
 * `[CANON.6.14]` Códigos de barras: misma regla que `computeBarcodes` (`services/feeds-ingest/barcode-compute.js`)
 * — por plaza, slots BASE c7/c93/c102 (unidad c11, PZA si falta), U2 c82/c95/c96 (c80), U3 c85 (c83) (`[GP.4.1]`,
 * ERP_KEPLER §3.y.4: c102 y c96 desde el 2026-12-14); código real = 8–14
 * dígitos, no todo ceros, distinto del SKU; un (sku, código) en varios slots se queda con el de mayor precedencia.
 * Cuenta tres cosas que deben ser 0:
 *   · faltan  — Kepler trae el código, el producto vive, y no hay fila viva con ese (sku, código);
 *   · sobran  — fila viva `kepler_*` cuyo (sku, código) Kepler ya no trae (lo que se escapaba cuando Kepler BORRABA
 *               una fila de `kdii`, antes de `[CANON.6.14]`) — salvo que esa unidad siga en Kepler SIN ningún código
 *               real: ese código se conserva (decisión de Edgar, 2026-11-17; misma regla de `normalizeBarcodesFromOds`);
 *   · como Wincaja — fila viva `wincaja` de un (sku, código) que Kepler sí trae (el hop-2 la vuelve `kepler_*`).
 * NO compara unidad ni factor: el mismo código con unidades distintas entre plazas se desempata en el orden en que
 * llegan las filas, y eso no es determinista entre el sensor y el hop-2. Las filas `wincaja` cuyo código Kepler ya
 * retiró tampoco cuentan: son decisión aparte (102 el 12-nov), no hueco del hop-2.
 */
//  Para contar PRESENCIA no hace falta la precedencia entre unidades: basta el conjunto (sku, código). Un slot cuya
//  unidad no existe (c80 / c83 vacíos) no aporta código, como en `computeBarcodes`. Cada código viene repetido en
//  las 9 plazas: se deduplica ANTES de la regex (medido en prod: la regex sobre los ~430 mil valores crudos costaba
//  ~500 ms; el sensor entero pasó de ~1.1 s a ~400 ms en prod, con el mismo resultado). `slot` deduplica por
//  (sku, unidad, código) y de ahí salen `kep` (presencia) y `uni` (qué unidades existen y si traen código real).
export const ARBITRO_CODIGOS_SQL = `
  WITH slot AS MATERIALIZED (
    SELECT DISTINCT btrim(k.c1) AS sku, upper(v.u) AS unit, btrim(v.bc) AS bc
      FROM kepler_ods.kdii k
      CROSS JOIN LATERAL (VALUES (k.c7, coalesce(nullif(btrim(k.c11), ''), 'PZA')), (k.c93, coalesce(nullif(btrim(k.c11), ''), 'PZA')),
                                 (k.c102, coalesce(nullif(btrim(k.c11), ''), 'PZA')),
                                 (k.c82, nullif(btrim(k.c80), '')), (k.c95, nullif(btrim(k.c80), '')), (k.c96, nullif(btrim(k.c80), '')),
                                 (k.c85, nullif(btrim(k.c83), ''))) AS v(bc, u)
     WHERE btrim(coalesce(k.c1, '')) <> '' AND v.u IS NOT NULL),
  kep AS MATERIALIZED (
    SELECT DISTINCT sku, bc FROM slot
     WHERE length(bc) BETWEEN 8 AND 14 AND bc ~ '^[0-9]{8,14}$' AND bc !~ '^0+$' AND ltrim(bc, '0') <> ltrim(sku, '0')),
  uni AS MATERIALIZED (
    SELECT sku, unit, bool_or(coalesce(bc ~ '^[0-9]{8,14}$' AND bc !~ '^0+$' AND ltrim(bc, '0') <> ltrim(sku, '0'), false)) AS con_codigo
      FROM slot GROUP BY sku, unit),
  pb AS MATERIALIZED (
    SELECT btrim(sku) AS sku, barcode, source, upper(btrim(unit)) AS unit FROM catalog.product_barcodes
     WHERE tenant_id = ${T} AND deleted_at IS NULL),
  c AS MATERIALIZED (
    SELECT ${VISTOS} AS vistos,
           (SELECT count(*) FROM kep
             WHERE EXISTS (SELECT 1 FROM catalog.products p WHERE p.tenant_id = ${T} AND btrim(p.sku) = kep.sku AND p.deleted_at IS NULL)
               AND NOT EXISTS (SELECT 1 FROM pb WHERE pb.sku = kep.sku AND pb.barcode = kep.bc))
         + (SELECT count(*) FROM pb WHERE pb.source LIKE 'kepler\\_%'
               AND NOT EXISTS (SELECT 1 FROM kep WHERE kep.sku = pb.sku AND kep.bc = pb.barcode)
               -- [CANON.6.14] Una unidad que Kepler conserva SIN código real: su código Kepler se queda (decisión de
               -- Edgar, 2026-11-17; la misma regla de normalizeBarcodesFromOds).
               AND NOT EXISTS (SELECT 1 FROM uni WHERE uni.sku = pb.sku AND uni.unit = pb.unit AND NOT uni.con_codigo))
         + (SELECT count(*) FROM pb WHERE pb.source = 'wincaja'
               AND EXISTS (SELECT 1 FROM kep WHERE kep.sku = pb.sku AND kep.bc = pb.barcode)) AS difieren)
  ${veredicto('catalogo_codigos_evento', 'código de barras', 'Medir: node database/importers/kepler/import-product-barcodes.js; cerrar: --apply', 'import-product-barcodes.js',
    ['feed_prices/import-product-barcodes.js'],
    'códigos sin tomar de Kepler (faltan, sobran o siguen como Wincaja)')}`;

/**
 * `[CANON.6.17]` Costo: misma regla que `normalizeCost` (`costoNetoCte` + cuándo escribe, en
 * `services/feeds-ingest/ods-derived.js`): la mediana de `kdik.c16` retail anclada a `kdii.c90 / 1.2333` (si la mediana
 * cae fuera de [¼, 4]× el ancla, manda el ancla); cuenta los productos cuyo `cost_base` cambiaría — más que la
 * tolerancia (0.005) y DENTRO de la banda [⅓, 3]× (lo de fuera lo frena a propósito la regla anti-unidad-caja; no es
 * hueco). Medido en prod el 13-nov: 0, ~380 ms.
 */
export const ARBITRO_COSTO_SQL = `
  WITH kk AS (
    SELECT btrim(c2) AS sku, (percentile_cont(0.5) WITHIN GROUP (ORDER BY c16::numeric))::numeric AS med
      FROM kepler_ods.kdik
     WHERE c16::numeric > 0 AND btrim(sucursal) <> '00' AND btrim(coalesce(c2, '')) <> ''
     GROUP BY btrim(c2)),
  anchor AS (
    SELECT sku, (precio / 1.2333)::numeric AS net FROM (
      SELECT btrim(c1) AS sku, mode() WITHIN GROUP (ORDER BY c90::numeric DESC) AS precio
        FROM kepler_ods.kdii
       WHERE c90::numeric > 0.05 AND btrim(sucursal) <> '00' AND btrim(coalesce(c1, '')) <> ''
       GROUP BY btrim(c1)) r),
  net AS (
    SELECT COALESCE(kk.sku, a.sku) AS sku,
      CASE WHEN kk.med IS NOT NULL AND a.net IS NOT NULL
             THEN CASE WHEN kk.med BETWEEN a.net * 0.25 AND a.net * 4 THEN kk.med ELSE a.net END
           WHEN kk.med IS NOT NULL THEN kk.med ELSE a.net END AS net
      FROM kk FULL OUTER JOIN anchor a ON a.sku = kk.sku),
  c AS MATERIALIZED (
    SELECT ${VISTOS} AS vistos,
           (SELECT count(*) FROM net n JOIN catalog.products p ON p.tenant_id = ${T} AND p.deleted_at IS NULL AND p.sku = n.sku
             WHERE n.net > 0
               AND (p.cost_base IS NULL OR abs(p.cost_base::numeric - n.net) > 0.005)
               AND (p.cost_base IS NULL OR (n.net BETWEEN p.cost_base::numeric / 3 AND p.cost_base::numeric * 3))) AS difieren)
  ${veredicto('catalogo_costo_evento', 'costo', 'Medir: node database/importers/kepler/repoint-catalog-cost.js; cerrar: --apply', 'repoint-catalog-cost.js',
    ['feed_nightly/repoint-catalog-cost.js'])}`;

/**
 * `[CANON.6.18]` Logística: misma regla que `services/feeds-ingest/logistics-dims.js` (`normalizeVehiclesFromOds` /
 * `normalizeDriversFromOds` / `normalizeRoutesFromOds`). Cuenta lo que el hop-2 daría de alta o adoptaría HOY, y debe ser 0:
 *   · unidades de Kepler (por su resolvedor) sin fila viva con su clave que la regla adoptaría (una viva sin clave con la
 *     misma placa normalizada) o daría de alta (la placa no está en ninguna fila y su clave no se borró en la app);
 *   · choferes, igual (adopta por nombre; no hay placa que ocupe);
 *   · nombres de ruta de `kdm_rutas` sin ruta viva con ese nombre, salvo los borrados en la app.
 * Lo que la regla respeta (borrado en la app, placa ocupada por otra clave) NO cuenta: es decisión (D3), no hueco. Las
 * tablas son chicas (~300 / ~300 / ~760 filas en el ODS). Universo: las filas vivas de las tres tablas de logística.
 */
export const ARBITRO_LOGISTICA_SQL = `
  WITH veh AS (
    SELECT DISTINCT ON (clave_kepler) clave_kepler AS clave, placas AS valor
      FROM analytics.v_kepler_transporte WHERE placas IS NOT NULL ORDER BY clave_kepler, sucursal),
  chof AS (
    SELECT DISTINCT ON (clave_kepler) clave_kepler AS clave, nombre AS valor
      FROM analytics.v_kepler_chofer WHERE nombre IS NOT NULL ORDER BY clave_kepler, sucursal),
  rut AS (
    SELECT DISTINCT upper(btrim(c2)) AS valor FROM kepler_ods.kdm_rutas WHERE btrim(coalesce(c2, '')) <> ''),
  c AS MATERIALIZED (
    SELECT (SELECT count(*) FROM logistics.vehicles WHERE tenant_id = ${T} AND deleted_at IS NULL)
         + (SELECT count(*) FROM logistics.drivers WHERE tenant_id = ${T} AND deleted_at IS NULL)
         + (SELECT count(*) FROM logistics.routes WHERE tenant_id = ${T} AND deleted_at IS NULL) AS vistos,
           (SELECT count(*) FROM veh
             WHERE NOT EXISTS (SELECT 1 FROM logistics.vehicles v WHERE v.tenant_id = ${T} AND v.kepler_code = veh.clave AND v.deleted_at IS NULL)
               AND (EXISTS (SELECT 1 FROM logistics.vehicles v WHERE v.tenant_id = ${T} AND v.kepler_code IS NULL AND v.deleted_at IS NULL
                              AND regexp_replace(upper(btrim(v.plate)), '[^A-Z0-9]', '', 'g') = regexp_replace(upper(btrim(veh.valor)), '[^A-Z0-9]', '', 'g'))
                    OR NOT EXISTS (SELECT 1 FROM logistics.vehicles v WHERE v.tenant_id = ${T} AND (v.plate = veh.valor OR v.kepler_code = veh.clave))))
         + (SELECT count(*) FROM chof
             WHERE NOT EXISTS (SELECT 1 FROM logistics.drivers d WHERE d.tenant_id = ${T} AND d.kepler_code = chof.clave AND d.deleted_at IS NULL)
               AND (EXISTS (SELECT 1 FROM logistics.drivers d WHERE d.tenant_id = ${T} AND d.kepler_code IS NULL AND d.deleted_at IS NULL
                              AND upper(btrim(d.full_name)) = upper(btrim(chof.valor)))
                    OR NOT EXISTS (SELECT 1 FROM logistics.drivers d WHERE d.tenant_id = ${T} AND d.kepler_code = chof.clave)))
         + (SELECT count(*) FROM rut
             WHERE NOT EXISTS (SELECT 1 FROM logistics.routes r WHERE r.tenant_id = ${T} AND r.deleted_at IS NULL AND upper(btrim(r.name)) = rut.valor)
               AND NOT EXISTS (SELECT 1 FROM logistics.routes r WHERE r.tenant_id = ${T} AND r.deleted_at IS NOT NULL AND r.name = rut.valor)) AS difieren)
  ${veredicto('logistica_dims_evento', 'unidades, choferes y rutas', 'Medir: node database/importers/kepler/import-logistics-dims.js; cerrar: --apply', 'import-logistics-dims.js',
    ['feed_nightly/import-logistics-dims.js', 'feed_logistics/import-logistics-dims.js'],
    'sin tomar de Kepler (unidades o choferes sin su clave, o rutas sin dar de alta)',
    { tabla: 'logistics.vehicles / drivers / routes', nombre: 'filas de logística' })}`;

/**
 * `[CANON.6.19]` Etiquetas: misma regla que `normalizeLabelsFromOds` (`services/feeds-ingest/label-compute.js`) y el EAN de
 * `normalizeProductsFromOds` (`EAN_RE` en `apply-handlers.js`). Cuenta lo que el script `import-label-data` arreglaría HOY, y
 * debe ser 0:
 *   · pares (producto vivo, plaza) de `kdii` con precio (`c90 > 0.05`) sin su fila en `commercial.product_label_prices`, o con
 *     el precio de pieza o el código distinto (`c7` si es EAN, si no `c95`); las filas `manual` no cuentan: la regla no las pisa;
 *   · productos vivos cuyo código no es EAN y su SKU trae en Kepler un EAN que no tiene ningún otro producto.
 * ⚠️ NO compara el mayoreo, la caja ni el gramaje: hacerlo contra `analytics.v_label_prices` (la misma lógica en SQL) cuesta
 * ~9.5 s. Medido en prod el 14-nov: 0 de 79,042 pares difieren en las 14 columnas; esto cuesta 580–730 ms (el más caro de estos sensores). El universo es la tabla
 * de etiquetas (con RLS FORCE: si el sensor no la ve, NO MEDIDO).
 */
const EAN_RE = `'^([0-9]{8}|[0-9]{12}|[0-9]{13})$'`;
export const ARBITRO_ETIQUETAS_SQL = `
  WITH sin_ean AS MATERIALIZED (
    SELECT p.id, btrim(k.c7) AS c7, btrim(coalesce(k.c95, '')) AS c95
      FROM catalog.products p JOIN kepler_ods.kdii k ON btrim(k.c1) = btrim(p.sku)
     WHERE p.tenant_id = ${T} AND p.deleted_at IS NULL AND btrim(coalesce(p.barcode, '')) !~ ${EAN_RE} AND k.c90::numeric > 0.05),
  c AS MATERIALIZED (
    SELECT (SELECT count(*) FROM commercial.product_label_prices WHERE tenant_id = ${T}) AS vistos,
           (SELECT count(*) FROM kepler_ods.kdii k
              JOIN catalog.products p ON p.tenant_id = ${T} AND p.deleted_at IS NULL AND btrim(p.sku) = btrim(k.c1)
              LEFT JOIN commercial.product_label_prices t ON t.tenant_id = ${T} AND t.product_id = p.id AND t.sucursal = btrim(k.sucursal)
             WHERE btrim(coalesce(k.c1, '')) <> '' AND k.c90::numeric > 0.05
               AND (t.id IS NULL OR (t.source <> 'manual'
                    AND (t.piece_price IS DISTINCT FROM round(k.c90::numeric, 4)
                         OR t.barcode IS DISTINCT FROM (CASE WHEN btrim(k.c7) ~ ${EAN_RE} THEN btrim(k.c7)
                                                             WHEN btrim(coalesce(k.c95, '')) ~ ${EAN_RE} THEN btrim(k.c95) END)))))
         + (SELECT count(DISTINCT e.id) FROM (
              SELECT id, CASE WHEN c7 ~ ${EAN_RE} THEN c7 WHEN c95 ~ ${EAN_RE} THEN c95 END AS ean FROM sin_ean) e
             WHERE e.ean IS NOT NULL
               AND NOT EXISTS (SELECT 1 FROM catalog.products x WHERE x.tenant_id = ${T} AND x.id <> e.id
                                 AND btrim(coalesce(x.barcode, '')) = e.ean)) AS difieren)
  ${veredicto('etiquetas_evento', 'etiqueta', 'Medir: node database/importers/kepler/import-label-data.js; cerrar: --apply', 'import-label-data.js',
    ['feed_prices/import-label-data.js', 'feed_nightly/import-label-data.js'],
    'sin tomar de Kepler (etiqueta faltante, con otro precio de pieza u otro código, o producto sin su EAN)',
    { tabla: 'commercial.product_label_prices', nombre: 'etiquetas' })}`;

/**
 * `[CANON.6.20]` Precio de caja: misma regla que `normalizeBoxPrice` (`boxPriceSql` en `services/feeds-ingest/ods-derived.js`):
 * CJA de `kdpv_prod_util` (sin la 00) en el umbral menor, por MODA entre plazas (empate → el menor); si no hay CJA, PAQ ×
 * `factor_sale`. Cuenta, y debe ser 0: productos vivos sin su fila, con otro precio u otra fuente, y filas de productos vivos
 * que la regla ya no da. Las de productos BORRADOS no cuentan: son inertes (la venta se cruza por producto vivo) y ningún
 * evento las limpiaría — la herramienta manual con `--apply` sí. Columnas crudas: `kdpv_prod_util` no trae relleno (medido el
 * 14-nov). Costo medido en prod el 14-nov: ~700–800 ms.
 */
export const ARBITRO_CAJA_SQL = `
  WITH umbral AS (
    SELECT c1, c2, min(c4) AS c4 FROM kepler_ods.kdpv_prod_util
     WHERE c2 IN ('CJA','PAQ') AND c7 > 0 AND sucursal <> '00' GROUP BY c1, c2),
  votos AS (
    SELECT k.c1, k.c2, k.c7, count(*) AS n
      FROM kepler_ods.kdpv_prod_util k JOIN umbral u ON u.c1 = k.c1 AND u.c2 = k.c2 AND u.c4 = k.c4
     WHERE k.c2 IN ('CJA','PAQ') AND k.c7 > 0 AND k.sucursal <> '00'
     GROUP BY k.c1, k.c2, k.c7),
  pv AS (SELECT DISTINCT ON (c1, c2) c1 AS sku, c2 AS present, c7 AS price FROM votos ORDER BY c1, c2, n DESC, c7 ASC),
  agg AS (SELECT sku, max(price) FILTER (WHERE present = 'CJA') AS cja, max(price) FILTER (WHERE present = 'PAQ') AS paq FROM pv GROUP BY sku),
  r AS MATERIALIZED (
    SELECT p.id AS product_id,
           CASE WHEN a.cja > 0 THEN a.cja WHEN a.paq > 0 AND COALESCE(p.factor_sale, 1) > 1 THEN a.paq * p.factor_sale END AS cja_price,
           CASE WHEN a.cja > 0 THEN 'kepler_kdpv' ELSE 'derived_paq' END AS source
      FROM agg a JOIN catalog.products p ON p.tenant_id = ${T} AND p.sku = a.sku AND p.deleted_at IS NULL
     WHERE (a.cja > 0) OR (a.paq > 0 AND COALESCE(p.factor_sale, 1) > 1)),
  c AS MATERIALIZED (
    SELECT (SELECT count(*) FROM analytics.product_box_price WHERE tenant_id = ${T}) AS vistos,
           (SELECT count(*) FROM r LEFT JOIN analytics.product_box_price t ON t.tenant_id = ${T} AND t.product_id = r.product_id
             WHERE t.product_id IS NULL OR (t.cja_price, t.source) IS DISTINCT FROM (r.cja_price, r.source))
         + (SELECT count(*) FROM analytics.product_box_price t
              JOIN catalog.products p ON p.id = t.product_id AND p.deleted_at IS NULL
             WHERE t.tenant_id = ${T} AND NOT EXISTS (SELECT 1 FROM r WHERE r.product_id = t.product_id)) AS difieren)
  ${veredicto('caja_precio_evento', 'precio de caja', 'Medir: node database/importers/kepler/import-box-price.js; cerrar: --apply', 'import-box-price.js',
    ['feed_nightly/import-box-price.js'],
    'sin tomar de Kepler (precio de caja que falta, distinto o de más)',
    { tabla: 'analytics.product_box_price', nombre: 'precios de caja' })}`;

/**
 * `[CANON.6.11]` La alarma por EVENTO del hop-2: lo que el propio hop-2 escribió en `analytics.hop2_fallas`
 * cuando un normalizador siguió fallando después de reintentar por partes. No compara nada contra Kepler:
 * sólo lee el registro. Una falla en las últimas 24 h → warn (más de 50 → critical); se limpia sola a las
 * 24 h, y si el dato sigue mal lo dicen los tres árbitros de arriba. Sin productos a la vista → NO MEDIDO
 * (la misma RLS que cegaría el catálogo cegaría esta tabla: un 0 ciego sería un verde falso).
 */
export const HOP2_FALLAS_SQL = `
  WITH f AS (
    SELECT tabla, normalizador, llaves FROM analytics.hop2_fallas
     WHERE tenant_id = ${T} AND created_at > now() - interval '24 hours'),
  c AS MATERIALIZED (
    SELECT ${VISTOS} AS vistos, (SELECT count(*) FROM f) AS n,
           (SELECT string_agg(DISTINCT tabla || ':' || normalizador, ', ') FROM f) AS donde,
           (SELECT string_agg(l, ', ') FROM (SELECT DISTINCT unnest(llaves) AS l FROM f ORDER BY 1 LIMIT 8) x) AS llaves)
  SELECT CASE WHEN c.vistos = 0 THEN now() - interval '100 days'
              WHEN c.n = 0 THEN now()
              WHEN c.n <= ${TOPE_WARN} THEN now() - interval '30 hours'
              ELSE now() - interval '100 days' END AS last_update,
         CASE WHEN c.vistos = 0 THEN 'NO MEDIDO: el sensor no ve catalog.products (sin tenant o sin permiso)'
              WHEN c.n = 0 THEN 'sin fallas del hop-2 en las últimas 24 h'
              ELSE c.n || ' fallas del hop-2 en 24 h (' || c.donde || ') · llaves: ' || coalesce(c.llaves, '?') ||
                   ' — quedan como estaban hasta su próximo cambio; detalle en analytics.hop2_fallas' END AS note_extra
    FROM c`;
