'use strict';
/**
 * `[SDB.4]` — **Salida por caja** (fase SDB §3b; «sí» de Edgar del 2026-12-20: «arranca con la salida por caja»).
 *
 * Una salida de bodega puede nombrar la caja que salió: la que trae el número de su etiqueta (`commercial.receiving_boxes`,
 * [PQ.112.12]). Así se sabe CUÁL caja fue —con su caducidad, la que se le puso al recibirla— y cuáles siguen en bodega.
 *
 *  · `bodega_exits.box_id` (nulo): la caja. Vacía en todo lo que sale por producto (la rebanada 1 sigue igual).
 *  · Una caja sale una sola vez mientras su salida esté viva: índice único parcial. Cancelar la salida la libera.
 *  · Una salida por caja es de UNA caja (`cantidad = 1`).
 *  · La app no puede cambiar a qué caja apunta una salida: lo registrado queda como se registró (ley 3). La migración
 *    revisa sus propios privilegios y se detiene si no quedaron así.
 *
 * Aditiva: la tabla se puede tocar con el código desplegado antes o después de aplicarla. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  if (!(await knex.schema.withSchema('commercial').hasColumn('bodega_exits', 'box_id'))) {
    await knex.raw(`ALTER TABLE commercial.bodega_exits ADD COLUMN box_id uuid REFERENCES commercial.receiving_boxes(id)`);
  }
  await knex.raw(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bodega_exits_caja_es_una'
                       AND conrelid = 'commercial.bodega_exits'::regclass) THEN
        ALTER TABLE commercial.bodega_exits
          ADD CONSTRAINT bodega_exits_caja_es_una CHECK (box_id IS NULL OR cantidad = 1);
      END IF;
    END $$`);
  await knex.raw(`
    CREATE UNIQUE INDEX IF NOT EXISTS ux_bodega_exits_caja_viva
      ON commercial.bodega_exits (tenant_id, box_id) WHERE box_id IS NOT NULL AND estado = 'registrada'`);

  await knex.raw(`
    DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
        IF has_column_privilege('app_runtime', 'commercial.bodega_exits', 'box_id', 'UPDATE')
           OR NOT has_table_privilege('app_runtime', 'commercial.bodega_exits', 'INSERT') THEN
          RAISE EXCEPTION '[SDB.4] los permisos de app_runtime sobre bodega_exits.box_id no quedaron como se pidieron';
        END IF;
      END IF;
    END $$`);

  await knex.raw(`COMMENT ON COLUMN commercial.bodega_exits.box_id IS
    '[SDB.4] La caja que salio, por el numero de su etiqueta (receiving_boxes). Nula en lo que sale por producto. Una caja tiene a lo mas una salida viva.'`);
  console.log('  ✓ [SDB.4] bodega_exits.box_id lista (una salida viva por caja, permisos verificados)');
};

/** Deshace EXACTAMENTE lo que hizo el `up`. Se niega si ya hay salidas por caja: borrarlas perdería cuál caja salió. */
exports.down = async function down(knex) {
  if (await knex.schema.withSchema('commercial').hasColumn('bodega_exits', 'box_id')) {
    const { rows } = await knex.raw(`SELECT count(*)::int AS n FROM commercial.bodega_exits WHERE box_id IS NOT NULL`);
    if (rows[0].n > 0) throw new Error(`[SDB.4] hay ${rows[0].n} salidas por caja: no se quita la columna`);
  }
  await knex.raw(`DROP INDEX IF EXISTS commercial.ux_bodega_exits_caja_viva`);
  await knex.raw(`ALTER TABLE commercial.bodega_exits DROP CONSTRAINT IF EXISTS bodega_exits_caja_es_una`);
  await knex.raw(`ALTER TABLE commercial.bodega_exits DROP COLUMN IF EXISTS box_id`);
};
