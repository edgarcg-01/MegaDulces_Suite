'use strict';
/**
 * `[ALC.7.10]` — la vista de claves por sucursal entrega la clave **tal como está en la ficha**,
 * no la forma normalizada que usa para casar con el maestro.
 *
 * ── Por qué, medido (2026-12-09, prod, sólo lectura) ───────────────────────────────────────
 * La primera versión devolvía `ltrim(erp_customer_code, '0')`. Casar así es correcto —en el ERP la
 * misma clave aparece como `10065` y como `010065`— pero **devolverlo así cambia el texto**: quien
 * consuma esta vista para emitir un documento escribiría `10065` donde la ficha dice `010065`.
 *
 * Medido sobre los 3,268 pedidos de preventa: **1** pedido saldría con un texto de clave distinto
 * por esta causa. Uno es poco y es **exactamente el tipo de diferencia que nadie revisa**, así que
 * se quita de raíz en vez de declararse: casar normalizando, devolver el original.
 *
 * Con esto, la respuesta a **D22** deja de tener riesgo: **ningún** pedido cambiaría de una clave a
 * otra, y los 19 que hoy no tienen ninguna ganarían la suya.
 *
 * Idempotente: `CREATE OR REPLACE VIEW` (mismos nombres y tipos de columna).
 *
 * @param { import("knex").Knex } knex
 */

const VISTA = (expr) => `
  CREATE OR REPLACE VIEW commercial.v_cliente_claves_por_sucursal AS
  WITH ficha AS (
    SELECT id, tenant_id,
           btrim(erp_source_branch)             AS suc,
           btrim(erp_customer_code)             AS clave_texto,
           ltrim(btrim(erp_customer_code), '0') AS clave
      FROM commercial.customers
     WHERE deleted_at IS NULL
       AND btrim(coalesce(erp_customer_code, '')) <> ''
       AND btrim(coalesce(erp_source_branch, '')) <> ''),
  maestro AS (
    SELECT DISTINCT sucursal, ltrim(btrim(c2), '0') AS clave
      FROM kepler_ods.kdud WHERE btrim(c2) <> ''),
  disputada AS (
    SELECT clave FROM ficha GROUP BY clave HAVING count(DISTINCT id) > 1)
  SELECT f.id        AS customer_id,
         f.tenant_id AS tenant_id,
         m.sucursal  AS branch,
         ${expr}     AS erp_customer_code,
         (m.sucursal = f.suc) AS es_su_sucursal_de_origen
    FROM ficha f
    JOIN maestro m ON m.clave = f.clave
   WHERE f.clave NOT IN (SELECT clave FROM disputada)`;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(VISTA('f.clave_texto'));
  await knex.raw(`GRANT SELECT ON commercial.v_cliente_claves_por_sucursal TO app_runtime`).catch(() => {});

  const r = await knex.raw(`
    SELECT count(*)::int AS ligas,
           count(*) FILTER (WHERE erp_customer_code ~ '^0')::int AS con_ceros_conservados
      FROM commercial.v_cliente_claves_por_sucursal`);
  console.log(`[ALC.7.10] ${r.rows[0].ligas} ligas · ${r.rows[0].con_ceros_conservados} conservan sus ceros a la izquierda.`);

  // CONTROL: ninguna liga puede diferir de la clave de su propia ficha.
  const d = await knex.raw(`
    SELECT count(*)::int AS n FROM commercial.v_cliente_claves_por_sucursal k
      JOIN commercial.customers c ON c.id = k.customer_id AND c.tenant_id = k.tenant_id
     WHERE btrim(c.erp_customer_code) <> k.erp_customer_code`);
  if (d.rows[0].n) throw new Error(`[ALC.7.10] ${d.rows[0].n} ligas no coinciden con la clave de su ficha`);
  console.log('[ALC.7.10] control: 0 ligas distintas de la clave de su ficha.');
};

/** Vuelve a la forma anterior: la clave normalizada sin ceros. */
exports.down = async function down(knex) {
  await knex.raw(VISTA(`f.clave`));
};
