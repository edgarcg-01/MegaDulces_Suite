'use strict';
/**
 * `[CAU.8.3]` — Índice de la conciliación por documento (folio). La llegada al banco (`SQL_LLEGADA`, la comparten Cortes y
 * Depósitos) busca los renglones de la conciliación por la lista de folios de Kepler; sin índice por folio, recorre todos
 * los renglones del tenant y filtra.
 *
 * ── Lo medido antes (sólo lectura, prod, 2026-12-21, como app_runtime y sin JIT) ─────────────
 *  · `finance.bank_recon_matches`: ~60 mil renglones. Índices: pkey, (tenant_id, bank_movement_id) y el único
 *    (tenant_id, bank_movement_id, kepler_doc_tipo, kepler_doc_folio, kepler_sucursal). Ninguno empieza por el documento.
 *  · En la llegada de 1,919 cobros, ese paso («rk») leyó 18,122 bloques del índice único en 113 ms de 350: un recorrido
 *    entero del tenant con el folio como filtro.
 *
 * Crearlo sobre 60 mil renglones toma una fracción de segundo; no hace falta `CONCURRENTLY`. El código viejo no cambia:
 * sólo gana un camino más corto. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */
const TAG = '[cau83_indice_conciliacion_por_folio]';
const IX = 'ix_fin_match_doc_folio';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(
    `CREATE INDEX IF NOT EXISTS ${IX} ON finance.bank_recon_matches (tenant_id, kepler_doc_folio, kepler_doc_tipo, kepler_sucursal)`,
  );
  const { rows } = await knex.raw(
    `SELECT pg_get_indexdef(i.indexrelid) AS d, i.indisvalid AS ok
       FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'finance' AND c.relname = ?`, [IX]);
  if (!rows[0] || rows[0].ok !== true) throw new Error(`${TAG} el índice no quedó válido`);
  console.log(`${TAG} ${rows[0].d}`);
};

exports.down = async function down(knex) {
  await knex.raw(`DROP INDEX IF EXISTS finance.${IX}`);
};
