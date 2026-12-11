'use strict';
/**
 * `[ICR.SEG.3]` — **Lo que Kepler tenía cuando la sucursal recontó** (C2 del seguimiento).
 *
 * Prevención rectifica con «recuento menos Kepler al recontar» (regla confirmada por Edgar el 2026-12-09), no contra el
 * corte: entre el corte y el recuento Kepler ya movió lo vendido. Ese número sólo existe en el momento de la captura,
 * así que se congela en la tarea del recuento:
 *  · `book_qty`: la existencia de Kepler del producto en el almacén del folio, en la unidad base de Kepler (la misma
 *    del teórico y de `quantity`), leída de `analytics.v_inventory_count_book` al capturar. NULL = no se pudo leer:
 *    la rectificación no se calcula y se dice, nunca se toma como cero.
 *  · `book_read_at`: cuándo se leyó.
 *
 * Sólo las listas del seguimiento lo llenan. La unidad y el factor de la captura viven en las columnas de `[ICR.R1b]`
 * (`qty_unit`, `qty_factor`, `qty_factor_source`): una sola pieza para la cantidad con su unidad (ley 9). Las crea
 * `20261210125216_icr_r1_1b_la_unidad_del_recuento.js`; esta también, con los mismos tipos y nullables, para no depender
 * del orden en que se empujen (acordado con esa sesión el 2026-12-10): la que corra segunda no hace nada. Por eso el
 * `down` no las quita: son de R1b.
 *
 * Aditiva y NULLABLE: ningún camino que inserta hoy en la tabla cambia. Idempotente (`hasColumn`).
 *
 * @param { import("knex").Knex } knex
 */
const T = { schema: 'commercial', table: 'inventory_count_recounts' };

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  // ⛔ Un constructor de esquema nuevo por pregunta: reusado, acumula las consultas y la segunda contesta la primera.
  const falta = async (c) => !(await knex.schema.withSchema(T.schema).hasColumn(T.table, c));
  if (await falta('book_qty')) await knex.raw(`ALTER TABLE ${T.schema}.${T.table} ADD COLUMN book_qty numeric`);
  if (await falta('book_read_at')) await knex.raw(`ALTER TABLE ${T.schema}.${T.table} ADD COLUMN book_read_at timestamptz`);
  // Las de [ICR.R1b], mismos tipos que 20261210125216 (text, numeric, text; nullables, sin default ni CHECK).
  if (await falta('qty_unit')) await knex.raw(`ALTER TABLE ${T.schema}.${T.table} ADD COLUMN qty_unit text`);
  if (await falta('qty_factor')) await knex.raw(`ALTER TABLE ${T.schema}.${T.table} ADD COLUMN qty_factor numeric`);
  if (await falta('qty_factor_source')) await knex.raw(`ALTER TABLE ${T.schema}.${T.table} ADD COLUMN qty_factor_source text`);
  await knex.raw(`COMMENT ON COLUMN ${T.schema}.${T.table}.book_qty IS
    'ICR.SEG.3 - Existencia de Kepler del producto en el almacen del folio al capturar el recuento del seguimiento, en la unidad base de Kepler (analytics.v_inventory_count_book). NULL = no se pudo leer; nunca cero por omision.'`);
  await knex.raw(`COMMENT ON COLUMN ${T.schema}.${T.table}.book_read_at IS 'ICR.SEG.3 - Cuando se leyo book_qty.'`);
};

/** Deshace lo propio del `up`: las columnas de R1b se quedan (son de esa migración). */
exports.down = async function down(knex) {
  await knex.raw(`ALTER TABLE ${T.schema}.${T.table} DROP COLUMN IF EXISTS book_read_at`);
  await knex.raw(`ALTER TABLE ${T.schema}.${T.table} DROP COLUMN IF EXISTS book_qty`);
};
