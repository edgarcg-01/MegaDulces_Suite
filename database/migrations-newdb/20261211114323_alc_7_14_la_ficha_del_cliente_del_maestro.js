'use strict';
/**
 * `[ALC.7.14]` — **La ficha de cualquier cliente del maestro.**
 *
 * Hasta hoy no existe ninguna pantalla que deje llegar a una clave del maestro: la bandeja de
 * divergencia sólo tiene las 320 que difieren, la de duplicados sólo las que comparten RFC, y el
 * único consumidor del listado de clientes de la Suite es un autocompletado dentro de un envío de
 * logística. O sea que la **R** del ciclo sólo se alcanza por el problema, y la **D** —que ya tiene
 * libro, verbo y endpoints— **no tiene puerta**.
 *
 * Esta vista es esa puerta, y es la del maestro de verdad: una fila por clave de las **3,176** que
 * existen en `kepler_ods.kdud`, no las 1,542 que alcanza `commercial.customers` (el 48.6 %).
 *
 * ⛔ **Lo que NO hace, a propósito:**
 * - **No elige un nombre cuando las bases no coinciden.** Toma el de la sucursal más baja y publica
 *   `nombres_distintos`; si es mayor que 1, la pantalla lo dice y manda a la bandeja de divergencia,
 *   que ya muestra casilla por casilla. Elegir en silencio sería dibujar una verdad que no hay.
 * - **No copia nada** (ley 2): es una vista derivada del ODS, sin materializar.
 * - **No decide el estado.** El estado vigente lo trae `commercial.v_customer_status`, que lo deriva
 *   del libro de `[ALC.7.13]`; una clave sin evento sale en `NULL`, que la capa de dominio ya lee
 *   como «activo» (`customer-status.rules.ts`).
 *
 * Casillas, del mapa oficial `CASILLAS_KEPLER`: clave `c2`, nombre `c3`, RFC `c10`, Tel. 1 `c7`.
 * ⚠️ `btrim()` NO quita el retorno de carro que traen algunas fichas del ERP: por eso cada valor
 * pasa por `btrim(…, E' \t\r\n')`.
 */

const VISTA = 'commercial.v_cliente_maestro';

/** Limpia un valor de Kepler: espacios, tabulador Y retorno de carro (que `btrim()` solo no quita). */
const L = (col) => `btrim(k.${col}, E' \\t\\r\\n')`;

exports.up = async function up(knex) {
  await knex.raw(`
    CREATE OR REPLACE VIEW ${VISTA} WITH (security_invoker = true) AS
    WITH fichas AS (
      SELECT
        ${L('c2')}                                              AS clave,
        k.sucursal                                              AS sucursal,
        NULLIF(${L('c3')},  '')                                 AS nombre,
        NULLIF(upper(${L('c10')}), '')                          AS rfc,
        NULLIF(${L('c7')},  '')                                 AS telefono
      FROM kepler_ods.kdud k
      WHERE ${L('c2')} <> ''
    ), por_clave AS (
      SELECT
        f.clave,
        count(DISTINCT f.sucursal)::int                         AS bases,
        array_agg(DISTINCT f.sucursal ORDER BY f.sucursal)      AS sucursales,
        count(DISTINCT f.nombre)::int                           AS nombres_distintos,
        count(DISTINCT f.rfc)::int                              AS rfcs_distintos,
        (array_agg(f.nombre   ORDER BY f.sucursal))[1]          AS nombre,
        (array_agg(f.rfc      ORDER BY f.sucursal))[1]          AS rfc,
        (array_agg(f.telefono ORDER BY f.sucursal))[1]          AS telefono
      FROM fichas f
      GROUP BY f.clave
    )
    SELECT
      p.clave,
      p.nombre,
      p.rfc,
      p.telefono,
      p.bases,
      p.sucursales,
      p.nombres_distintos,
      p.rfcs_distintos,
      -- el estado vigente lo deriva el libro de [ALC.7.13]; sin evento, NULL = activo
      s.status            AS estado,
      s.last_reason       AS motivo,
      s.since             AS desde,
      s.by_user           AS por_usuario,
      s.kepler_status     AS kepler_estado,
      -- la liga con la Suite: NULL = la ficha vive sólo en Kepler
      c.id                AS customer_id,
      -- ⛔ Medido el 2026-12-11: **9 claves tienen DOS fichas vivas** en la Suite (18 en total, las
      -- 18 activas) y no hay indice unico que lo impida. Un LEFT JOIN directo duplicaba la clave
      -- -3,186 filas en vez de 3,177- asi que se toma UNA con LATERAL y se publica cuantas
      -- hay: esconder la segunda seria el defecto, no la cura.
      c.cuantas           AS fichas_en_la_suite
    FROM por_clave p
    LEFT JOIN commercial.v_customer_status s ON s.erp_customer_code = p.clave
    LEFT JOIN LATERAL (
      SELECT x.id,
             count(*) OVER ()::int AS cuantas
        FROM commercial.customers x
       WHERE x.erp_customer_code = p.clave AND x.deleted_at IS NULL
       ORDER BY x.created_at ASC, x.id ASC
       LIMIT 1
    ) c ON TRUE
  `);

  await knex.raw(`GRANT SELECT ON ${VISTA} TO app_runtime`);

  // ── La comprobación: una vista que no devuelve el maestro entero no sirve de puerta ──────────
  const [{ claves }] = (await knex.raw(`SELECT count(*)::int AS claves FROM ${VISTA}`)).rows;
  const [{ maestro }] = (await knex.raw(
    `SELECT count(DISTINCT btrim(c2, E' \\t\\r\\n'))::int AS maestro
       FROM kepler_ods.kdud WHERE btrim(c2, E' \\t\\r\\n') <> ''`
  )).rows;
  if (claves !== maestro) {
    throw new Error(
      `[ALC.7.14] la vista perdio claves: ${claves} contra ${maestro} del maestro. No se publica.`
    );
  }
  const [{ invoker }] = (await knex.raw(
    `SELECT 'security_invoker=true' = ANY(c.reloptions) AS invoker
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'commercial' AND c.relname = 'v_cliente_maestro'`
  )).rows;
  if (invoker !== true) {
    throw new Error('[ALC.7.14] la vista NO quedo con security_invoker: leeria con los permisos del dueno.');
  }

  const [{ dup }] = (await knex.raw(
    `SELECT count(*)::int AS dup FROM (SELECT clave FROM ${VISTA} GROUP BY clave HAVING count(*) > 1) q`
  )).rows;
  if (dup !== 0) {
    throw new Error(`[ALC.7.14] la vista duplica ${dup} clave(s): el join con la Suite multiplico filas.`);
  }

  const [{ con_dos_fichas }] = (await knex.raw(
    `SELECT count(*)::int AS con_dos_fichas FROM ${VISTA} WHERE fichas_en_la_suite > 1`
  )).rows;
  const [{ con_nombre_distinto }] = (await knex.raw(
    `SELECT count(*)::int AS con_nombre_distinto FROM ${VISTA} WHERE nombres_distintos > 1`
  )).rows;
  console.log(`[ALC.7.14] ${claves} claves del maestro, todas; security_invoker verificado.`);
  console.log(`[ALC.7.14] ${con_nombre_distinto} de ellas se llaman distinto segun la base: la ficha lo dice, no elige.`);
  console.log(`[ALC.7.14] ${con_dos_fichas} claves tienen MAS DE UNA ficha viva en la Suite: la vista toma una y publica cuantas.`);
  console.log('[ALC.7.14] la vista NO cambia el estado de nadie: solo deja encontrar y mirar.');
};

exports.down = async function down(knex) {
  await knex.raw(`DROP VIEW IF EXISTS ${VISTA}`);
};
