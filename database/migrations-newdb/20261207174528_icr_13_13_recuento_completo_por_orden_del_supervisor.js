'use strict';
/**
 * `[ICR.13+13.RC]` — **El recuento completo de quien contó poco lo ordena el supervisor.** Especificación del
 * 13+13, anexo de fiabilidad paso 4.5.
 *
 * Pedido de Edgar (2026-12-07): «consideremos opcional que si contó menos de tantos renglones se recuente todo; es
 * decisión del supervisor», persona por persona. Hasta hoy, quien contaba 26 renglones o menos se recontaba
 * completo sin que nadie lo decidiera. Desde los folios abiertos con `method_params.version` 2, esa persona lleva
 * su muestra normal y el supervisor del folio puede ordenar «Recontar todo lo suyo» desde el panel.
 *
 * ── Qué cambia ──────────────────────────────────────────────────────────────────────────────
 *  `inventory_count_assignments`, la fila de ESA persona en ESE folio (regla 2: se extiende, no se copia):
 *   · `full_recount_ordered_by uuid`        — el supervisor que lo ordenó.
 *   · `full_recount_ordered_at timestamptz` — cuándo. El motor la repite en ese orden de tiempo.
 *  Una orden por persona y folio: la segunda la rechaza el modelo (YA_SE_RECUENTA_TODO) antes de escribir.
 *
 * ⚠️ Dos columnas NULL y un CHECK que toda fila de hoy cumple: compatible con la API desplegada, que no las nombra.
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const T = 'commercial.inventory_count_assignments';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const tiene = (c) => knex.schema.withSchema('commercial').hasColumn('inventory_count_assignments', c);
  if (!(await tiene('full_recount_ordered_by'))) await knex.raw(`ALTER TABLE ${T} ADD COLUMN full_recount_ordered_by uuid`);
  if (!(await tiene('full_recount_ordered_at'))) await knex.raw(`ALTER TABLE ${T} ADD COLUMN full_recount_ordered_at timestamptz`);
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ck_inv_assign_full_recount`);
  await knex.raw(
    `ALTER TABLE ${T} ADD CONSTRAINT ck_inv_assign_full_recount CHECK (
       (full_recount_ordered_by IS NULL AND full_recount_ordered_at IS NULL)
       OR (full_recount_ordered_by IS NOT NULL AND full_recount_ordered_at IS NOT NULL AND assignment_role = 'counter'))`,
  );
  await knex.raw(
    `COMMENT ON COLUMN ${T}.full_recount_ordered_at IS '[ICR.13+13.RC] Cuándo el supervisor ordenó recontar todo lo de este contador (contó 26 renglones o menos). NULL = no se ordenó: lleva su muestra normal.'`,
  );
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ck_inv_assign_full_recount`);
  for (const c of ['full_recount_ordered_at', 'full_recount_ordered_by']) {
    if (await knex.schema.withSchema('commercial').hasColumn('inventory_count_assignments', c)) await knex.raw(`ALTER TABLE ${T} DROP COLUMN ${c}`);
  }
};
