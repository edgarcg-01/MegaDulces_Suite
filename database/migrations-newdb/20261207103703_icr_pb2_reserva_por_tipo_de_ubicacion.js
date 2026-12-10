'use strict';
/**
 * `[ICR.PB.2]` — **La bodega (o cualquier tipo de ubicación) reservada a personas con nombre.**
 * Anexo: `docs/IMPLEMENTACION/FASES/FASE_ICR_ANEXO_PRECONTEO_DE_BODEGA_2026-12-07.md` §3b, pieza A.
 *
 * Pedido de Edgar (2026-12-07): «designar gente más capacitada para contar» la bodega. Hoy la cola entrega
 * el siguiente anaquel libre a quien lo pida, así que la bodega le toca a cualquiera.
 *
 * ── Qué cambia ──────────────────────────────────────────────────────────────────────────────
 *  `inventory_count_assignments.reserved_classes text[]` (NULL = sin reserva): los tipos de ubicación para el
 *  inventario (`warehouse_bins.inventory_class`) que el capitán le reserva a ESA persona en ESE folio. La cola
 *  (`takeNext`) sólo entrega un anaquel con un nivel de un tipo reservado a quien lo tiene reservado.
 *
 *  ⭐ Se EXTIENDE la fila de la asignación (regla 2): una fila por persona y rol, como hoy, así que ninguno de los
 *  lectores de la tabla ve a alguien dos veces. ⛔ No se usa `aisle_id` de la misma tabla: apunta a los pasillos
 *  2D viejos (`warehouse_aisles`), no a los anaqueles del croquis (`warehouse_bins`) que reparte la cola.
 *
 *  El CHECK niega un tipo que no existe (los ocho de `INVENTORY_CLASSES`, contrato `warehouse-locations`) y un
 *  arreglo vacío (vacío = sin reserva = NULL: una sola forma de decirlo). Sólo un contador lleva reserva.
 *
 * ⚠️ Una columna NULL y un CHECK que toda fila de hoy cumple (todas quedan en NULL): compatible con la API
 *    desplegada, que no la nombra. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const T = 'commercial.inventory_count_assignments';
const TIPOS = ['venta', 'bodega', 'anden', 'devolucion', 'danado', 'no_vendible', 'ajeno', 'transito'];

exports.up = async function (knex) {
  if (!(await knex.schema.withSchema('commercial').hasColumn('inventory_count_assignments', 'reserved_classes'))) {
    await knex.raw(`ALTER TABLE ${T} ADD COLUMN reserved_classes text[]`);
  }
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ck_inv_assign_reserved_classes`);
  await knex.raw(
    `ALTER TABLE ${T} ADD CONSTRAINT ck_inv_assign_reserved_classes CHECK (
       reserved_classes IS NULL
       OR (assignment_role = 'counter'
           AND cardinality(reserved_classes) > 0
           AND reserved_classes <@ ARRAY[${TIPOS.map((t) => `'${t}'`).join(',')}]::text[]))`,
  );
  await knex.raw(
    `COMMENT ON COLUMN ${T}.reserved_classes IS '[ICR.PB.2] Tipos de ubicación (warehouse_bins.inventory_class) reservados a este contador en este folio: la cola sólo le entrega a él los anaqueles con un nivel de esos tipos. NULL = sin reserva.'`,
  );
};

exports.down = async function (knex) {
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ck_inv_assign_reserved_classes`);
  if (await knex.schema.withSchema('commercial').hasColumn('inventory_count_assignments', 'reserved_classes')) {
    await knex.raw(`ALTER TABLE ${T} DROP COLUMN reserved_classes`);
  }
};
