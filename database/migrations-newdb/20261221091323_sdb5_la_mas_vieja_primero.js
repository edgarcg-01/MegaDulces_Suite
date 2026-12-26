'use strict';
/**
 * `[SDB.5]` — **La más vieja primero** (fase SDB §3b; Edgar, 2026-12-21: «arranca con la siguiente rebanada de salidas por
 * caja»; D6 con su recomendación: se avisa y se deja seguir con un toque, y queda marcado).
 *
 * Cuando sale una caja habiendo en la misma bodega otra MÁS VIEJA del mismo producto, la pantalla avisa antes de
 * registrar. Si la persona la saca de todos modos, la salida guarda cuál caja más vieja dejó: así se ve después quién
 * no surtió por caducidad, y cuál caja quedó atrás.
 *
 *  · `bodega_exits.skipped_box_id` (nulo): la caja más vieja que quedó en bodega cuando salió ésta. Sólo en una salida
 *    por caja.
 *  · La app no puede cambiarla después: lo registrado queda como se registró (ley 3). La migración revisa sus propios
 *    privilegios y se detiene si no quedaron así.
 *
 * Aditiva: el código desplegado antes o después de aplicarla sigue funcionando. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  if (!(await knex.schema.withSchema('commercial').hasColumn('bodega_exits', 'skipped_box_id'))) {
    await knex.raw(`ALTER TABLE commercial.bodega_exits ADD COLUMN skipped_box_id uuid REFERENCES commercial.receiving_boxes(id)`);
  }
  await knex.raw(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bodega_exits_mas_vieja_es_de_caja'
                       AND conrelid = 'commercial.bodega_exits'::regclass) THEN
        ALTER TABLE commercial.bodega_exits
          ADD CONSTRAINT bodega_exits_mas_vieja_es_de_caja
          CHECK (skipped_box_id IS NULL OR (box_id IS NOT NULL AND skipped_box_id <> box_id));
      END IF;
    END $$`);

  await knex.raw(`
    DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
        IF has_column_privilege('app_runtime', 'commercial.bodega_exits', 'skipped_box_id', 'UPDATE')
           OR NOT has_table_privilege('app_runtime', 'commercial.bodega_exits', 'INSERT') THEN
          RAISE EXCEPTION '[SDB.5] los permisos de app_runtime sobre bodega_exits.skipped_box_id no quedaron como se pidieron';
        END IF;
      END IF;
    END $$`);

  await knex.raw(`COMMENT ON COLUMN commercial.bodega_exits.skipped_box_id IS
    '[SDB.5] La caja mas vieja del mismo producto que seguia en bodega cuando salio esta (se aviso y se saco de todos modos). Nula si no habia una mas vieja.'`);
  console.log('  ✓ [SDB.5] bodega_exits.skipped_box_id lista (la caja mas vieja que quedo, permisos verificados)');
};

/** Deshace EXACTAMENTE lo que hizo el `up`. Se niega si ya hay salidas marcadas: borrarlas perdería cuál caja quedó. */
exports.down = async function down(knex) {
  if (await knex.schema.withSchema('commercial').hasColumn('bodega_exits', 'skipped_box_id')) {
    const { rows } = await knex.raw(`SELECT count(*)::int AS n FROM commercial.bodega_exits WHERE skipped_box_id IS NOT NULL`);
    if (rows[0].n > 0) throw new Error(`[SDB.5] hay ${rows[0].n} salidas que dejaron una caja mas vieja: no se quita la columna`);
  }
  await knex.raw(`ALTER TABLE commercial.bodega_exits DROP CONSTRAINT IF EXISTS bodega_exits_mas_vieja_es_de_caja`);
  await knex.raw(`ALTER TABLE commercial.bodega_exits DROP COLUMN IF EXISTS skipped_box_id`);
};
