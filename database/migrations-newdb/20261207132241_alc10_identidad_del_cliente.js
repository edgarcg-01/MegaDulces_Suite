'use strict';
/**
 * `[ALC.10.1]` — **La identidad del cliente: una fila por cliente, con todas sus claves y lo que
 * no cuadra** (Francisco, 2026-12-07: «me preocupa lo disperso que está nuestro catálogo de
 * clientes… antes de hacer lo siguiente, ¿cómo ordenamos este relajo?» → «sí, avanza»).
 * Anexo: `docs/IMPLEMENTACION/FASES/FASE_ALC_ANEXO_IDENTIDAD_2026-12-07.md`.
 *
 * ⛔ **Vista derivada, sin tabla nueva y sin `cron`** (regla 1 y regla 2). Kepler sigue siendo
 * donde la ficha vive (anexo concentrador §5.0); esto sólo JUNTA, por clave, lo que hoy está
 * repartido en cinco lugares y DICE qué no cuadra. Nada se unifica ni se fusiona aquí (D12).
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-12-07) ────────────────────────────────────────
 *  · Cinco puertas de alta: Kepler, Alta de clientes (81 ligadas desde el 21-nov), la app del
 *    vendedor (150 `V-…` en 90 días, sin clave de Kepler), Wincaja (27,774 claves de 21 orígenes)
 *    y los prospectos (CRM de Kepler 18, DENUE 2,808).
 *  · 13 vistas leen `kepler_ods.kdud` y 17 archivos de código lo leen directo.
 *  · 2,151 de 3,133 claves (69 %) tienen RFC genérico o vacío: el RFC NO sirve de identidad.
 *  · 317 claves dicen algo distinto según la base (854 casillas, `v_cliente_divergencia_kepler`).
 *
 * ── Qué es una fila ─────────────────────────────────────────────────────────────────────────
 * Una **clave de Kepler** (decisión (a) del anexo: la clave es la identidad; el RFC es evidencia),
 * más una fila por cada cliente de la Suite que **no** tiene clave de Kepler (`V-…` de la app del
 * vendedor, `K##-…` cuya clave ya no existe, `P-…`). `identity_key` es única: `K:<clave>` o
 * `S:<código de la Suite>`.
 *
 * ── Lo que NO se calla (ADR-056) ────────────────────────────────────────────────────────────
 *  · La vista es `security_invoker` (ADR-057): `commercial.customers` y `wincaja.clientes` tienen
 *    RLS FORZADA. Quien la lee SIN tenant ve cero clientes de la Suite, y eso se vería idéntico a
 *    «este cliente no está en la Suite». Por eso, si la Suite no es visible para quien pregunta,
 *    `suite_codes` y `suite_has_location` salen **NULL (no medido)**, nunca `{}` ni `false`.
 *    Igual con Wincaja: `wincaja_as_of` dice de cuándo es la copia, y si no se ve sale NULL.
 *    Sin tenant tampoco salen las filas sólo-Suite (`S:…`): la señal es `suite_codes` NULL en TODAS.
 *    Candado: `database/tests/test-newdb-alc10-identidad-cliente.js` (con su prueba negativa).
 *  · ⚠️ `wincaja.clientes` es una COPIA que no se carga desde el 2026-09-22 (medido). Se publica su
 *    fecha en cada fila para que nadie la lea como vigente.
 *
 * ⚠️ Deuda con nombre `[ALC.10.2]`: el RFC se lee de `kepler_ods.kdud` porque
 * `analytics.v_customer_master` todavía no lo trae. El paso 2 del anexo («una sola lectura») lo
 * agrega allá y esta vista deja de tocar `kdud`.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const VISTA = 'analytics.v_customer_identity';

/** RFC normalizado: sin retornos de carro ni signos (ALC.6.1: `btrim` NO quita el `\r`). */
const RFC_NORM = (col) => `upper(regexp_replace(coalesce(${col}, ''), '[^A-Za-z0-9&Ññ]', '', 'g'))`;
/**
 * El tipo de un RFC ya normalizado. Genérico = `XAXX…`/`XEXX…` y también mal escrito: medido el
 * 2026-12-07, `XAX010101000` (una X de menos) vive en 35 fichas de 4 claves y pasaba por propio.
 */
const RFC_KIND = (n) => `CASE WHEN ${n} = '' THEN 'empty'
              WHEN ${n} ~ '^X[AE]X' THEN 'generic'
              WHEN ${n} ~ '^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$' THEN 'own'
              ELSE 'invalid' END`;

const SQL = `
WITH ficha AS (
  SELECT m.fuente_sucursal AS branch,
         m.cliente_code    AS kepler_code,
         m.nombre          AS name,
         upper(btrim(regexp_replace(coalesce(m.nombre, ''), '[[:cntrl:]]', '', 'g'))) AS name_norm,
         m.es_interno,
         ${RFC_NORM('d.c10')} AS rfc_norm
    FROM analytics.v_customer_master m
    JOIN kepler_ods.kdud d ON d.sucursal = m.fuente_sucursal AND btrim(d.c2) = m.cliente_code
),
clasif AS (
  SELECT f.*, ${RFC_KIND('f.rfc_norm')} AS rfc_kind FROM ficha f
),
total AS (SELECT count(DISTINCT branch)::int AS n FROM clasif),
por_clave AS (
  SELECT kepler_code,
         array_agg(DISTINCT branch ORDER BY branch)                              AS branches,
         count(DISTINCT branch)::int                                             AS branch_count,
         count(DISTINCT name_norm) FILTER (WHERE name_norm <> '')::int           AS name_variants,
         count(DISTINCT rfc_norm) FILTER (WHERE rfc_kind = 'own')::int           AS own_rfc_count,
         CASE WHEN bool_or(rfc_kind = 'own')     THEN 'own'
              WHEN bool_or(rfc_kind = 'invalid') THEN 'invalid'
              WHEN bool_or(rfc_kind = 'generic') THEN 'generic'
              ELSE 'empty' END                                                   AS rfc_kind,
         coalesce(bool_or(es_interno), false)                                    AS is_internal
    FROM clasif
   GROUP BY kepler_code
),
-- El nombre y el RFC «de la clave» son los que más bases repiten; el empate se rompe por orden
-- alfabético para que la vista sea determinista (la cartera ya cayó en un DISTINCT ON sin orden).
nombre AS (
  SELECT DISTINCT ON (kepler_code) kepler_code, name
    FROM (SELECT kepler_code, name, count(*) AS n FROM clasif WHERE name IS NOT NULL GROUP BY 1, 2) x
   ORDER BY kepler_code, n DESC, name
),
rfc AS (
  SELECT DISTINCT ON (kepler_code) kepler_code, rfc_norm AS rfc
    FROM (SELECT kepler_code, rfc_norm, count(*) AS n FROM clasif WHERE rfc_kind = 'own' GROUP BY 1, 2) x
   ORDER BY kepler_code, n DESC, rfc_norm
),
rfc_claves AS (SELECT rfc, count(*)::int AS codes FROM rfc GROUP BY rfc),
divergencia AS (
  SELECT clave AS kepler_code, count(*)::int AS fields, string_agg(rotulo, ', ' ORDER BY casilla) AS labels
    FROM commercial.v_cliente_divergencia_kepler
   GROUP BY clave
),
entrega AS (
  SELECT btrim(c1) AS kepler_code, count(DISTINCT nullif(btrim(c2), ''))::int AS addresses
    FROM kepler_ods.kdudent
   GROUP BY 1
),
suite AS (
  SELECT substring(code FROM 5) AS kepler_code,
         array_agg(code::text ORDER BY code) AS codes,
         bool_or(latitude IS NOT NULL AND longitude IS NOT NULL) AS has_location
    FROM commercial.customers
   WHERE deleted_at IS NULL AND code ~ '^K[0-9]{2}-'
   GROUP BY 1
),
wincaja AS (
  SELECT ${RFC_NORM('rfc')} AS rfc, count(*)::int AS records
    FROM wincaja.clientes
   GROUP BY 1
),
-- Lo que ve QUIEN PREGUNTA. Sin esto, «no lo veo» se publicaría como «no existe».
vis AS (
  SELECT EXISTS (SELECT 1 FROM commercial.customers) AS suite_visible,
         (SELECT max(imported_at) FROM wincaja.clientes) AS wincaja_as_of
),
kepler AS (
  SELECT 'K:' || p.kepler_code                                          AS identity_key,
         'kepler'::text                                                 AS origin,
         p.kepler_code,
         p.branches,
         p.branch_count,
         p.branch_count = t.n                                           AS in_all_branches,
         nm.name,
         p.name_variants,
         r.rfc,
         p.rfc_kind,
         p.own_rfc_count,
         CASE WHEN r.rfc IS NULL THEN 0 ELSE rc.codes - 1 END           AS rfc_shared_codes,
         coalesce(dv.fields, 0)                                         AS divergent_fields,
         dv.labels                                                      AS divergent_labels,
         coalesce(e.addresses, 0)                                       AS delivery_addresses,
         CASE WHEN v.suite_visible THEN coalesce(s.codes, '{}'::text[]) END   AS suite_codes,
         CASE WHEN v.suite_visible THEN coalesce(s.has_location, false) END  AS suite_has_location,
         CASE WHEN v.wincaja_as_of IS NOT NULL AND r.rfc IS NOT NULL
              THEN coalesce(w.records, 0) END                           AS wincaja_rfc_matches,
         v.wincaja_as_of,
         p.is_internal
    FROM por_clave p
   CROSS JOIN total t
   CROSS JOIN vis v
    LEFT JOIN nombre nm      ON nm.kepler_code = p.kepler_code
    LEFT JOIN rfc r          ON r.kepler_code = p.kepler_code
    LEFT JOIN rfc_claves rc  ON rc.rfc = r.rfc
    LEFT JOIN divergencia dv ON dv.kepler_code = p.kepler_code
    LEFT JOIN entrega e      ON e.kepler_code = p.kepler_code
    LEFT JOIN suite s        ON s.kepler_code = p.kepler_code
    LEFT JOIN wincaja w      ON w.rfc = r.rfc
),
solo_suite AS (
  SELECT 'S:' || c.code                                                 AS identity_key,
         CASE WHEN c.code ~ '^V-'         THEN 'suite_vendor_app'
              WHEN c.code ~ '^K[0-9]{2}-' THEN 'suite_kepler_code_missing'
              ELSE 'suite_other' END                                    AS origin,
         NULL::text                                                     AS kepler_code,
         NULL::text[]                                                   AS branches,
         0                                                              AS branch_count,
         false                                                          AS in_all_branches,
         c.name::text                                                   AS name,
         1                                                              AS name_variants,
         CASE WHEN k.kind = 'own' THEN k.rfc END                        AS rfc,
         k.kind                                                         AS rfc_kind,
         CASE WHEN k.kind = 'own' THEN 1 ELSE 0 END                     AS own_rfc_count,
         0                                                              AS rfc_shared_codes,
         0                                                              AS divergent_fields,
         NULL::text                                                     AS divergent_labels,
         0                                                              AS delivery_addresses,
         ARRAY[c.code::text]                                            AS suite_codes,
         (c.latitude IS NOT NULL AND c.longitude IS NOT NULL)           AS suite_has_location,
         CASE WHEN v.wincaja_as_of IS NOT NULL AND k.kind = 'own'
              THEN coalesce(w.records, 0) END                           AS wincaja_rfc_matches,
         v.wincaja_as_of,
         false                                                          AS is_internal
    FROM commercial.customers c
   CROSS JOIN vis v
   CROSS JOIN LATERAL (SELECT ${RFC_NORM('c.rfc')} AS rfc) n
   CROSS JOIN LATERAL (SELECT n.rfc, ${RFC_KIND('n.rfc')} AS kind) k
    LEFT JOIN wincaja w ON w.rfc = k.rfc AND k.kind = 'own'
   WHERE c.deleted_at IS NULL
     AND NOT (c.code ~ '^K[0-9]{2}-' AND EXISTS (
           SELECT 1 FROM por_clave p WHERE p.kepler_code = substring(c.code FROM 5)))
)
SELECT u.*,
       CASE WHEN u.origin <> 'kepler'      THEN 'no_kepler_code'
            WHEN u.is_internal             THEN 'internal'
            WHEN u.own_rfc_count > 1       THEN 'disputed_key'
            WHEN u.rfc_shared_codes > 0    THEN 'shared_rfc'
            WHEN u.divergent_fields > 0    THEN 'divergent'
            ELSE 'clean' END               AS identity_status
  FROM (SELECT * FROM kepler UNION ALL SELECT * FROM solo_suite) u`;

const COMENTARIO = '[ALC.10.1] Identidad del cliente: una fila por clave de Kepler (y una por cliente de la '
  + 'Suite sin clave), con sus bases, sus claves de la Suite, su RFC y lo que no cuadra. Derivada '
  + '(sin copia, sin cron). identity_status por prioridad: no_kepler_code > internal > disputed_key '
  + '> shared_rfc > divergent > clean. Si quien pregunta no ve la Suite o Wincaja (RLS sin tenant), '
  + 'esas columnas salen NULL = no medido, nunca vacio. wincaja.clientes es una copia: ver wincaja_as_of.';

/** Lo que la vista necesita. En una base sin la ingesta de Kepler no se crea, y se DICE. */
const DEPENDE_DE = [
  'analytics.v_customer_master', 'kepler_ods.kdud', 'kepler_ods.kdudent',
  'commercial.v_cliente_divergencia_kepler', 'commercial.customers', 'wincaja.clientes',
];

exports.SQL = SQL;
exports.VISTA = VISTA;
exports.DEPENDE_DE = DEPENDE_DE;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const faltan = [];
  for (const rel of DEPENDE_DE) {
    const { rows: [r] } = await knex.raw('SELECT to_regclass(?) AS t', [rel]);
    if (!r.t) faltan.push(rel);
  }
  if (faltan.length) {
    console.log(`  [ALC.10.1] ${VISTA} NO se crea: faltan ${faltan.join(', ')}`);
    return;
  }
  await knex.raw(`CREATE OR REPLACE VIEW ${VISTA} WITH (security_invoker = true) AS ${SQL}`);
  await knex.raw(`COMMENT ON VIEW ${VISTA} IS '${COMENTARIO.replace(/'/g, "''")}'`);
  await knex.raw(`DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN EXECUTE 'GRANT SELECT ON ${VISTA} TO app_runtime'; END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dev_ro')      THEN EXECUTE 'GRANT SELECT ON ${VISTA} TO dev_ro'; END IF;
  END $$`);
  // Lo que la vista encontró al aplicarse: se DICE, no se adivina después.
  const { rows } = await knex.raw(`SELECT identity_status, count(*)::int AS n FROM ${VISTA} GROUP BY 1 ORDER BY 2 DESC`);
  console.log(`  [ALC.10.1] ${VISTA}: ${rows.map((r) => `${r.identity_status} ${r.n}`).join(' · ') || 'vacía'}`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`DROP VIEW IF EXISTS ${VISTA}`);
};
