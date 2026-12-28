'use strict';
/**
 * `[ICR.8E.23]` — **Apartar un producto que se sabe dudoso antes de preparar su ajuste** (anexo de 8 Esquinas).
 *
 * Un producto de los anaqueles repetidos quedó «confirmado»: el recuento también lo contó dos veces. No había forma de
 * decirlo; al cerrar, su número equivocado entraba al ajuste. Con esto el supervisor lo aparta con motivo: el cierre no
 * lo ajusta y pasa a la lista de Prevención.
 *
 * Aditiva: tres columnas NULL sin default (no reescribe la tabla). La API desplegada las ignora. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */
const T = 'commercial.inventory_count_items';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`ALTER TABLE ${T}
    ADD COLUMN IF NOT EXISTS set_aside_at timestamptz NULL,
    ADD COLUMN IF NOT EXISTS set_aside_by uuid NULL,
    ADD COLUMN IF NOT EXISTS set_aside_reason varchar(300) NULL`);
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ck_inv_count_items_apartado`);
  // NOT VALID: las filas de hoy tienen NULL y lo cumplen; así no se recorre la tabla con el candado puesto.
  await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT ck_inv_count_items_apartado
    CHECK (set_aside_at IS NULL OR (set_aside_by IS NOT NULL AND length(btrim(set_aside_reason)) > 0)) NOT VALID`);
  await knex.raw(`COMMENT ON COLUMN ${T}.set_aside_at IS 'ICR.8E.23 El supervisor lo aparto por dudoso: el cierre no lo ajusta y pasa a Prevencion.'`);
};

/** Falla (sin borrar nada) si ya hay productos apartados: ese dato no existe en otro lado. */
exports.down = async function down(knex) {
  const { rows } = await knex.raw(`SELECT count(*)::int AS n FROM ${T} WHERE set_aside_at IS NOT NULL`);
  if (rows[0].n > 0) throw new Error(`[ICR.8E.23] hay ${rows[0].n} producto(s) apartados: no se deshace.`);
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ck_inv_count_items_apartado`);
  await knex.raw(`ALTER TABLE ${T} DROP COLUMN IF EXISTS set_aside_at, DROP COLUMN IF EXISTS set_aside_by, DROP COLUMN IF EXISTS set_aside_reason`);
};
