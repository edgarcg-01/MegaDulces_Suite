'use strict';
/**
 * `[ICR.8E.1]` — **Nada se queda en el teléfono** (Edgar, 2026-12-27).
 *
 * En 8 Esquinas 69 capturas fueron rechazadas y el servidor sólo guardó el motivo: ni el producto, ni la cantidad, ni el
 * nivel. `inventory_count_unidentified_scans` ya guarda completo el escaneo con un código desconocido y el supervisor lo
 * resuelve; se extiende para cualquier captura rechazada. No se crea otra tabla.
 *
 *  · `barcode` deja de ser obligatorio: una captura elegida de la lista trae producto y no código.
 *  · `product_id`: el producto, cuando la persona ya lo había elegido.
 *  · `reason_code` / `reason`: por qué no entró. NULL = código desconocido (lo de siempre).
 *  · `partes` / `none_found`: la captura mixta y el «No hay», para que entre igual a como se anotó.
 *  · `discarded_*`: el supervisor la descartó, con motivo. Una descartada ya no entra aunque el teléfono la reenvíe.
 *
 * Aditiva: columnas NULL sin default (no reescribe la tabla). La API desplegada sigue funcionando. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */
const T = 'commercial.inventory_count_unidentified_scans';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`ALTER TABLE ${T} ALTER COLUMN barcode DROP NOT NULL`);
  await knex.raw(`ALTER TABLE ${T}
    ADD COLUMN IF NOT EXISTS product_id uuid NULL,
    ADD COLUMN IF NOT EXISTS reason_code varchar(64) NULL,
    ADD COLUMN IF NOT EXISTS reason varchar(300) NULL,
    ADD COLUMN IF NOT EXISTS partes jsonb NULL,
    ADD COLUMN IF NOT EXISTS none_found boolean NULL,
    ADD COLUMN IF NOT EXISTS discarded_at timestamptz NULL,
    ADD COLUMN IF NOT EXISTS discarded_by uuid NULL,
    ADD COLUMN IF NOT EXISTS discard_reason varchar(300) NULL`);
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ck_inv_unidentified_que`);
  await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT ck_inv_unidentified_que CHECK (barcode IS NOT NULL OR product_id IS NOT NULL)`);
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ck_inv_unidentified_descarte`);
  await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT ck_inv_unidentified_descarte
    CHECK (discarded_at IS NULL OR (discarded_by IS NOT NULL AND length(btrim(discard_reason)) > 0))`);
  await knex.raw(`COMMENT ON COLUMN ${T}.reason_code IS 'ICR.8E.1 Por que el servidor no aplico la captura. NULL = codigo desconocido.'`);
  await knex.raw(`COMMENT ON COLUMN ${T}.discarded_at IS 'ICR.8E.1 El supervisor la descarto con motivo: ya no entra aunque el telefono la reenvie.'`);
};

/** Falla (sin borrar nada) si ya hay capturas guardadas sin código: ese dato no existe en otro lado. */
exports.down = async function down(knex) {
  const { rows } = await knex.raw(`SELECT count(*)::int AS n FROM ${T} WHERE barcode IS NULL OR reason_code IS NOT NULL OR discarded_at IS NOT NULL`);
  if (rows[0].n > 0) throw new Error(`[ICR.8E.1] hay ${rows[0].n} captura(s) guardadas con este esquema: no se deshace.`);
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ck_inv_unidentified_que, DROP CONSTRAINT IF EXISTS ck_inv_unidentified_descarte`);
  await knex.raw(`ALTER TABLE ${T}
    DROP COLUMN IF EXISTS product_id, DROP COLUMN IF EXISTS reason_code, DROP COLUMN IF EXISTS reason,
    DROP COLUMN IF EXISTS partes, DROP COLUMN IF EXISTS none_found, DROP COLUMN IF EXISTS discarded_at,
    DROP COLUMN IF EXISTS discarded_by, DROP COLUMN IF EXISTS discard_reason`);
  await knex.raw(`ALTER TABLE ${T} ALTER COLUMN barcode SET NOT NULL`);
};
