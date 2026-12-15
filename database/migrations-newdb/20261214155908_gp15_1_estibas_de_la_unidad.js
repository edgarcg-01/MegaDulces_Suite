'use strict';
/**
 * `[GP.15.1]` — Cuántas estibas le caben a cada unidad (FASE_GP paso 7, D18, D24).
 *
 * Se EXTIENDE `logistics.vehicles` con una columna (regla 2: no otro catálogo de unidades; GP.15.0 midió 57
 * unidades activas, 28 ligadas a Kepler, ninguna con estibas). La estiba del bulto se elige en pantalla sobre el
 * esquema de ESA unidad: del 1 al número que diga aquí.
 *
 *  · `estibas` smallint, **nullable**: NULL = no se ha dicho (la pantalla de carga lo declara y lo pide; nunca
 *    se pinta como 0). CHECK 1–60.
 *
 * Quién lee `logistics.vehicles` (recorrido el 2026-12-14): flotilla, rastreo, costos por unidad, carta porte,
 * embarques de Kepler, reparto a domicilio, rentabilidad de ruta y el árbitro de catálogos de db-health. Una
 * columna nueva y nullable no cambia ningún INSERT (ninguno la exige) ni ningún SELECT por nombre de columna.
 * Compatible con la API desplegada. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('logistics').hasColumn('vehicles', 'estibas'))) {
    await knex.schema.withSchema('logistics').alterTable('vehicles', (t) => t.smallint('estibas'));
  }
  const ck = await knex.raw(
    `SELECT 1 FROM pg_constraint WHERE conrelid = 'logistics.vehicles'::regclass AND conname = 'ck_logistics_vehicles_estibas'`,
  );
  if (!ck.rows.length) {
    await knex.raw(`ALTER TABLE logistics.vehicles ADD CONSTRAINT ck_logistics_vehicles_estibas
      CHECK (estibas IS NULL OR estibas BETWEEN 1 AND 60)`);
  }
  await knex.raw(`COMMENT ON COLUMN logistics.vehicles.estibas IS
    '[GP.15.1] Cuántas estibas (posiciones de carga) tiene la unidad: al cargar, cada bulto se pone en una del 1 a este número (D18, D24). NULL = no se ha dicho.'`);
};

exports.down = async function down(knex) {
  await knex.raw(`ALTER TABLE logistics.vehicles DROP CONSTRAINT IF EXISTS ck_logistics_vehicles_estibas`);
  if (await knex.schema.withSchema('logistics').hasColumn('vehicles', 'estibas')) {
    await knex.schema.withSchema('logistics').alterTable('vehicles', (t) => t.dropColumn('estibas'));
  }
};
