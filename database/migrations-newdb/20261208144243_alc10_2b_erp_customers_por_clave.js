'use strict';
/**
 * `[ALC.10.2b]` — `analytics.erp_customers` se llavea por la clave de Kepler TAL CUAL, no por la
 * clave «rellenada a 5 dígitos». El relleno juntaba clientes distintos en una sola fila y dejaba a
 * otros sin nombre en el estado de cuenta, la cartera y los depósitos.
 *
 * ── Lo medido antes (2026-12-08, `pg-prod` en sólo lectura, `system_identifier` verificado) ──────
 *  · La vista vieja hacía `lpad(c2, 5, '0')` a toda clave numérica (heredado del importer KV.3).
 *    `lpad` también RECORTA: `000012` → `00001`. Y rellenar junta `01` con `00001`.
 *  · 3,138 claves distintas en `kdud` (sin «NO USAR») → la vista vieja daba 3,025 llaves, y
 *    **93 de ellas juntaban 2 o más clientes distintos** (todos con nombre distinto).
 *  · Quien la cruza con la clave tal cual (estado de cuenta ×4, escáner de cartera, depósitos ×2,
 *    promos de ruta): **351 claves sin nombre** (17 con venta en 90 días) y **60 con el nombre de
 *    OTRO cliente** (15 con venta en 90 días).
 *  · Rellenar sin recortar tampoco sirve: 3,046 llaves, 92 juntan clientes (las claves de 2 y 3
 *    dígitos chocan con las de 5). La única llave sin choques es la clave tal cual: 3,138 y 0.
 *
 * ── Qué cambia ─────────────────────────────────────────────────────────────────────────────────
 *  · `erp_code` = `btrim(c2)`, sin relleno. Una fila por clave. Las 6 columnas, su orden y su tipo
 *    NO cambian (`CREATE OR REPLACE` conserva dueño y permisos).
 *  · La regla del nombre era «la fila con RFC primero, luego la sucursal menor» y la primera mitad no
 *    se cumplía: miraba `c10 IS NOT NULL` y Kepler nunca deja el RFC nulo, lo deja vacío (703 de
 *    24,647 fichas). Ahora vacío no es RFC: 49 claves ganan el suyo.
 *  · Columna NUEVA al final, `sales_code`: el puente a `analytics.customer_product_sales`, que la
 *    llena un importer que SÍ rellena (y recorta) la clave. Se llena sólo cuando esa cubeta
 *    rellenada es de UNA sola clave de `kdud`; si la comparten dos o más, va en NULL, porque la
 *    venta de esa cubeta es de varios clientes sumados y no se puede repartir.
 *    Medido: 206 claves caen en cubeta compartida (52 con venta en 180 días).
 *  · Columna NUEVA al final, `one_customer`: si la clave es UN solo cliente en todas sus sucursales (el
 *    mismo nombre, sin contar acentos ni signos, y a lo más un RFC propio). La misma clave puede ser
 *    dos personas según la base (`[TDA.A4.1]`: 141 de 1,574), y la venta del importer no dice sucursal:
 *    quien se la cuelga a una ficha con sucursal (Cliente 360) tiene que mirar esto. ⚠️ Es a propósito
 *    estricta: un nombre escrito de dos formas cuenta como dos, y se queda sin venta en vez de con la ajena.
 *  · ⚠️ NO MEDIDO: si una clave que NO es de `kdud` (p. ej. un cliente de Wincaja `123`) cae en la
 *    cubeta de una que sí lo es (`00123`), el importer las suma y esta vista no lo puede ver.
 *    El arreglo de raíz es derivar esa venta del ODS por clave (deuda `[ALC.10.2c]`).
 *  · ⚠️ `city` trae `c6`, que en Kepler es el ESTADO, no la ciudad. Se conserva por contrato; se
 *    corrige en el repunte a `v_customer_master` (`[ALC.10.2d]`).
 *
 * Candado: `database/tests/test-newdb-alc10-2b-erp-customers-por-clave.js` (con prueba negativa).
 * Idempotente (`CREATE OR REPLACE`). Ninguna vista depende de ésta (medido en `pg_depend`).
 *
 * @param { import("knex").Knex } knex
 */

const M = '00000000-0000-0000-0000-00000000d01c';

/** La clave como la guarda el importer de venta por cliente (`import-customer-sales.js`). */
const CUBETA = (col) => `CASE WHEN ${col} ~ '^[0-9]+$' THEN lpad(${col}, 5, '0') ELSE ${col} END`;

/** RFC sin signos ni retornos de carro; propio = con forma de RFC y no genérico (la regla de `[ALC.10.1]`). */
const RFC_PROPIO = (col) => {
  const n = `upper(regexp_replace(coalesce(${col}::text, ''), '[^A-Za-z0-9&Ññ]', '', 'g'))`;
  return `CASE WHEN ${n} ~ '^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$' AND ${n} !~ '^X[AE]X' THEN ${n} END`;
};
/** El nombre para comparar: sin acentos, espacios ni signos. Vacío no es un nombre. */
const NOMBRE_CMP = (col) =>
  `NULLIF(regexp_replace(upper(translate(${col}::text, 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[^A-Z0-9]', '', 'g'), '')`;

// NOT MATERIALIZED: k se usa dos veces y Postgres la calcularía entera; así, buscar UNA clave la filtra primero
// (con 25 mil fichas sintéticas: 24.7 → 1.6 ms).
const SQL = `
  WITH k AS NOT MATERIALIZED (
    SELECT sucursal, btrim(c2::text) AS clave, c3, c10, c6
      FROM kepler_ods.kdud
     WHERE btrim(coalesce(c2::text, '')) <> '' AND c3 IS NOT NULL
       AND c3 NOT ILIKE 'NO USAR%' AND c3 NOT ILIKE 'NO USUAR%'
  ),
  cubeta AS (
    -- Todas las claves de kdud, «NO USAR» incluidas: el importer no las filtra, así que también
    -- suman en su cubeta.
    SELECT ${CUBETA('t.clave')} AS cub, count(*) AS claves
      FROM (SELECT DISTINCT btrim(c2::text) AS clave FROM kepler_ods.kdud
             WHERE btrim(coalesce(c2::text, '')) <> '') t
     GROUP BY 1
  ),
  identidad AS (
    SELECT clave,
           count(DISTINCT ${NOMBRE_CMP('c3')}) <= 1 AND count(DISTINCT ${RFC_PROPIO('c10')}) <= 1 AS uno
      FROM k
     GROUP BY clave
  )
  SELECT DISTINCT ON (k.clave)
    '${M}'::uuid                         AS tenant_id,
    k.clave                              AS erp_code,
    btrim(k.c3::text)                    AS name,
    NULLIF(btrim(k.c10::text), '')       AS rfc,
    NULLIF(btrim(k.c6::text), '')        AS city,
    now()                                AS computed_at,
    CASE WHEN cb.claves = 1 THEN cb.cub END AS sales_code,
    i.uno                                AS one_customer
  FROM k
  LEFT JOIN cubeta cb ON cb.cub = ${CUBETA('k.clave')}
  LEFT JOIN identidad i ON i.clave = k.clave
  ORDER BY k.clave, (NULLIF(btrim(k.c10::text), '') IS NOT NULL) DESC, k.sucursal
`;

/** La definición de `20260820150000_erp_customers_live_view.js`, para el `down`. */
const SQL_ANTERIOR = `
  SELECT DISTINCT ON (k.norm_code)
    '${M}'::uuid                        AS tenant_id,
    k.norm_code                         AS erp_code,
    btrim(k.c3::text)                   AS name,
    NULLIF(btrim(k.c10::text),'')       AS rfc,
    NULLIF(btrim(k.c6::text),'')        AS city,
    now()                               AS computed_at
  FROM (
    SELECT sucursal,
           CASE WHEN btrim(c2::text) ~ '^[0-9]+$' THEN lpad(btrim(c2::text),5,'0') ELSE btrim(c2::text) END AS norm_code,
           c3, c10, c6
      FROM kepler_ods.kdud
     WHERE btrim(coalesce(c2::text,'')) <> '' AND c3 IS NOT NULL
       AND c3 NOT ILIKE 'NO USAR%' AND c3 NOT ILIKE 'NO USUAR%'
  ) k
  ORDER BY k.norm_code, (k.c10 IS NOT NULL) DESC, k.sucursal
`;

const COMENTARIO = `Clientes de Kepler EN VIVO desde kepler_ods.kdud, una fila por clave TAL CUAL (sin relleno a 5 dígitos: juntaba clientes distintos). name/rfc de la fila con RFC, luego la sucursal menor; city = c6 (el estado). sales_code = la clave con la que la guarda analytics.customer_product_sales, NULL si esa cubeta la comparten 2+ claves. one_customer = la clave es un solo cliente en todas sus sucursales (mismo nombre y a lo más un RFC propio). [ALC.10.2b]`;

async function permisos(knex) {
  // CREATE OR REPLACE conserva los permisos; DROP + CREATE (el down) no.
  for (const rol of ['app_runtime', 'dev_ro']) {
    const r = await knex.raw(`SELECT 1 FROM pg_roles WHERE rolname = ?`, [rol]);
    if (r.rows.length) await knex.raw(`GRANT SELECT ON analytics.erp_customers TO ${rol}`);
  }
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`CREATE OR REPLACE VIEW analytics.erp_customers AS ${SQL}`);
  await permisos(knex);
  await knex.raw(`COMMENT ON VIEW analytics.erp_customers IS '${COMENTARIO}'`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  // Una columna agregada no se puede quitar con CREATE OR REPLACE: se rehace la vista vieja.
  await knex.raw(`DROP VIEW IF EXISTS analytics.erp_customers`);
  await knex.raw(`CREATE VIEW analytics.erp_customers AS ${SQL_ANTERIOR}`);
  await permisos(knex);
  await knex.raw(`COMMENT ON VIEW analytics.erp_customers IS
    'Vista derive-no-copy: dim de clientes EN VIVO desde kepler_ods.kdud (c2=code norm lpad5, c3=name, c10=rfc, c6=city; excluye NO USAR; dedup DISTINCT ON code). Reemplaza la copia nightly (import-erp-customers.js retirado). Backup: erp_customers_snapshot_bak.'`);
};

exports.SQL = SQL;
exports.NOMBRE_CMP = NOMBRE_CMP;
exports.RFC_PROPIO = RFC_PROPIO;
exports.SQL_ANTERIOR = SQL_ANTERIOR;
