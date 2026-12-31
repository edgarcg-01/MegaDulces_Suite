'use strict';
/**
 * `[EMB.MAS-AYUDANTES]` — Más de dos ayudantes por viaje.
 *
 * La guía guardaba a lo más dos ayudantes (`helper1_*`, `helper2_*`). Logística a veces manda más gente
 * en un viaje (David, 2026-12-30). Del ayudante 3 en adelante van, en el orden en que se capturaron, en
 * esta columna:
 *
 *   [{ "driver_id": "<id de logistics.drivers>", "commission": <tarifa de ayudante de la ruta> }]
 *
 * Cada uno cobra igual que Ayudante 1 y 2: la comisión de ayudante de la ruta, el viático por horario
 * (en `per_diem_breakdown`, con las llaves helper3…helper6) y su parte de la descarga. `commission`
 * vale 0 hasta que se cierra el viaje con su horario, igual que `helper1_commission`.
 *
 * Tope: 6 ayudantes por viaje = 2 en sus columnas + 4 aquí (el CHECK; David, 2026-12-30).
 *
 * Sólo agrega una columna con default constante (Postgres 11+ no reescribe la tabla) y un CHECK. Ningún
 * camino que inserta en `delivery_guides` cambia (regla 14): el default es la lista vacía. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const TABLA = 'delivery_guides';
const CHECK = 'ck_delivery_guides_extra_helpers';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const falta = !(await knex.schema.withSchema('logistics').hasColumn(TABLA, 'extra_helpers'));
  if (falta) {
    await knex.raw(`ALTER TABLE logistics.delivery_guides ADD COLUMN extra_helpers jsonb NOT NULL DEFAULT '[]'::jsonb`);
  }
  const existe = await knex.raw(
    `SELECT 1 FROM pg_constraint WHERE conname = ? AND conrelid = 'logistics.delivery_guides'::regclass`,
    [CHECK],
  );
  if (!existe.rows.length) {
    // CASE y no AND: Postgres no promete el orden de un AND, y jsonb_array_length truena con un escalar.
    await knex.raw(`ALTER TABLE logistics.delivery_guides ADD CONSTRAINT ${CHECK}
      CHECK (CASE WHEN jsonb_typeof(extra_helpers) = 'array' THEN jsonb_array_length(extra_helpers) <= 4 ELSE false END)`);
  }
  await knex.raw(`COMMENT ON COLUMN logistics.delivery_guides.extra_helpers IS
    '[EMB.MAS-AYUDANTES] Ayudantes del 3 en adelante, en orden: [{driver_id, commission}]. Cobran igual que helper1/helper2; su viático va en per_diem_breakdown (helper3..helper6). Máximo 4.'`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`ALTER TABLE logistics.delivery_guides DROP CONSTRAINT IF EXISTS ${CHECK}`);
  const hay = await knex.schema.withSchema('logistics').hasColumn(TABLA, 'extra_helpers');
  if (hay) {
    await knex.schema.withSchema('logistics').alterTable(TABLA, (t) => {
      t.dropColumn('extra_helpers');
    });
  }
};
