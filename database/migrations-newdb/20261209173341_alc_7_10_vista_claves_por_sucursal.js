'use strict';
/**
 * `[ALC.7.10]` — **La identidad del cliente existe**: qué clave tiene cada ficha de la Suite en
 * CADA sucursal donde ese cliente vive. Es el C0 del concentrador (D17, Edgar 2026-12-09).
 *
 * Sin esto la Suite conoce al cliente **por una sola sucursal**, y no hay contra qué dictaminar
 * una divergencia ni a dónde escribir un cambio.
 *
 * ── Lo medido antes, en prod y sólo lectura (2026-12-09) ────────────────────────────────────
 *  · `commercial.customers`: 2,042 fichas vivas; **1,540** traen `erp_customer_code` y
 *    `erp_source_branch`, y **1,534 casan sucursal Y clave** contra `kepler_ods.kdud`.
 *  · La vista rinde **13,486 ligas** para **1,517 fichas** en **9 bases**, con **0 colisiones**.
 *  · Quedan fuera y se ven en `v_cliente_sin_clave_de_sucursal`: **502** fichas sin clave de ERP,
 *    **5** cuya clave no existe en el maestro y **18** (9 claves × 2 fichas) que dos fichas se
 *    disputan — ésas las dictamina una persona (D12), no una vista.
 *
 * ── ⛔ Por qué una VISTA y no poblar `commercial.customer_branch_keys` ──────────────────────
 * Esa tabla parece el lugar obvio y **no lo es**: es la liga que una persona hace a mano en
 * `[MCP.3.13]`, y su contenido **decide con qué clave se factura** un pedido de preventa
 * (`claveDelPedido()` la prefiere sobre la clave de origen, y el emisor de tickets de Kepler la
 * usa primero). Meterle 13,486 ligas derivadas le cambiaría el significado y la facturación de un
 * módulo vivo: eso necesita una firma aparte, no una migración. Acá se **deriva** —la regla
 * principal del proyecto— y no se materializa nada.
 *
 * Idempotente: `CREATE OR REPLACE VIEW`.
 *
 * @param { import("knex").Knex } knex
 */

/**
 * ⚠️ La clave se normaliza **sin ceros a la izquierda**, igual que `presale-control`
 * (`ltrim(..., '0')`): en el ERP la misma clave aparece como `10065` y como `010065`.
 */
const VISTA = `
  CREATE OR REPLACE VIEW commercial.v_cliente_claves_por_sucursal AS
  WITH ficha AS (
    SELECT id, tenant_id,
           btrim(erp_source_branch)                AS suc,
           ltrim(btrim(erp_customer_code), '0')    AS clave
      FROM commercial.customers
     WHERE deleted_at IS NULL
       AND btrim(coalesce(erp_customer_code, '')) <> ''
       AND btrim(coalesce(erp_source_branch, '')) <> ''),
  maestro AS (
    SELECT DISTINCT sucursal, ltrim(btrim(c2), '0') AS clave
      FROM kepler_ods.kdud WHERE btrim(c2) <> ''),
  disputada AS (
    SELECT clave FROM ficha GROUP BY clave HAVING count(DISTINCT id) > 1)
  SELECT f.id            AS customer_id,
         f.tenant_id     AS tenant_id,
         m.sucursal      AS branch,
         f.clave         AS erp_customer_code,
         (m.sucursal = f.suc) AS es_su_sucursal_de_origen
    FROM ficha f
    JOIN maestro m ON m.clave = f.clave
   WHERE f.clave NOT IN (SELECT clave FROM disputada)`;

/** ⭐ Lo que NO se puede derivar no desaparece: vive acá, con su motivo (regla 11). */
const SIN_CLAVE = `
  CREATE OR REPLACE VIEW commercial.v_cliente_sin_clave_de_sucursal AS
  WITH ficha AS (
    SELECT id, tenant_id, ltrim(btrim(erp_customer_code), '0') AS clave
      FROM commercial.customers
     WHERE deleted_at IS NULL
       AND btrim(coalesce(erp_customer_code, '')) <> ''
       AND btrim(coalesce(erp_source_branch, '')) <> ''),
  maestro AS (
    SELECT DISTINCT ltrim(btrim(c2), '0') AS clave FROM kepler_ods.kdud WHERE btrim(c2) <> ''),
  disputada AS (
    SELECT clave FROM ficha GROUP BY clave HAVING count(DISTINCT id) > 1)
  SELECT c.id AS customer_id, c.tenant_id, 'sin_clave_de_erp'::text AS motivo
    FROM commercial.customers c
   WHERE c.deleted_at IS NULL
     AND (btrim(coalesce(c.erp_customer_code, '')) = '' OR btrim(coalesce(c.erp_source_branch, '')) = '')
  UNION ALL
  SELECT f.id, f.tenant_id, 'clave_que_no_existe_en_el_maestro'
    FROM ficha f WHERE f.clave NOT IN (SELECT clave FROM maestro)
  UNION ALL
  SELECT f.id, f.tenant_id, 'clave_disputada_por_dos_fichas'
    FROM ficha f WHERE f.clave IN (SELECT clave FROM disputada)`;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(VISTA);
  await knex.raw(SIN_CLAVE);

  // Los GRANT no sobreviven a un DROP de vista: se reponen siempre.
  for (const v of ['v_cliente_claves_por_sucursal', 'v_cliente_sin_clave_de_sucursal']) {
    await knex.raw(`GRANT SELECT ON commercial.${v} TO app_runtime`).catch(() => {});
  }

  const a = await knex.raw(`SELECT count(*)::int AS ligas, count(DISTINCT customer_id)::int AS fichas,
                                   count(DISTINCT branch)::int AS bases
                              FROM commercial.v_cliente_claves_por_sucursal`);
  const b = await knex.raw(`SELECT motivo, count(*)::int AS n
                              FROM commercial.v_cliente_sin_clave_de_sucursal GROUP BY 1 ORDER BY 2 DESC`);
  const r = a.rows[0];
  console.log(`[ALC.7.10] ${r.ligas} ligas · ${r.fichas} fichas · ${r.bases} bases.`);
  for (const f of b.rows) console.log(`[ALC.7.10] SIN LIGAR: ${f.n} por ${f.motivo}.`);
  if (!r.ligas) console.log('[ALC.7.10] ⚠️ la vista salió VACÍA: revisar antes de darla por buena.');
};

/** Deshace EXACTAMENTE lo que hizo el `up`: las dos vistas, nada más. */
exports.down = async function down(knex) {
  await knex.raw(`DROP VIEW IF EXISTS commercial.v_cliente_claves_por_sucursal`);
  await knex.raw(`DROP VIEW IF EXISTS commercial.v_cliente_sin_clave_de_sucursal`);
};
