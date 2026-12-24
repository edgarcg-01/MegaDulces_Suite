'use strict';
/**
 * `[ICR.PB.8]` — **Equipos por pasillo** en el inventario físico.
 * Anexo: `docs/IMPLEMENTACION/FASES/FASE_ICR_ANEXO_PRECONTEO_DE_BODEGA_2026-12-07.md` §11, M3.
 *
 * Pedido de Edgar (2026-12-18): «equipos por pasillo para que no se vayan todos a un solo pasillo».
 *
 *  `inventory_count_assignments.assigned_aisles text[]` (NULL = sin equipo): los pasillos (zona + pasillo, «TA») que el
 *  capitán le da a ESE contador en ESE folio. La cola (`takeNext`) se los entrega primero; no le niega los demás.
 *
 *  Se EXTIENDE la fila de la asignación, igual que `reserved_classes` (`20261207103703`). El CHECK niega un arreglo
 *  vacío (vacío = NULL: una sola forma de decirlo) y un equipo en quien no es contador.
 *
 * ⚠️ Columna NULL y un CHECK que toda fila de hoy cumple: compatible con la API desplegada, que no la nombra. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const T = 'commercial.inventory_count_assignments';

exports.up = async function (knex) {
  if (!(await knex.schema.withSchema('commercial').hasColumn('inventory_count_assignments', 'assigned_aisles'))) {
    await knex.raw(`ALTER TABLE ${T} ADD COLUMN assigned_aisles text[]`);
  }
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ck_inv_assign_assigned_aisles`);
  await knex.raw(
    `ALTER TABLE ${T} ADD CONSTRAINT ck_inv_assign_assigned_aisles CHECK (
       assigned_aisles IS NULL OR (assignment_role = 'counter' AND cardinality(assigned_aisles) > 0))`,
  );
  await knex.raw(
    `COMMENT ON COLUMN ${T}.assigned_aisles IS '[ICR.PB.8] Pasillos (zona + pasillo) que este contador recibe primero en este folio. NULL = sin equipo. Es orden de la cola, no candado.'`,
  );
};

exports.down = async function (knex) {
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ck_inv_assign_assigned_aisles`);
  if (await knex.schema.withSchema('commercial').hasColumn('inventory_count_assignments', 'assigned_aisles')) {
    await knex.raw(`ALTER TABLE ${T} DROP COLUMN assigned_aisles`);
  }
};
