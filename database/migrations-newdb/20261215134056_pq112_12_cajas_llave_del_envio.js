'use strict';
/**
 * `[PQ.112.12]` — **Repetir un envío no crea cajas de más** (ley 6).
 *
 * `commercial.receiving_boxes` (migración `20261215123608`) da un número a cada caja. Si la pantalla manda el mismo
 * pedido dos veces —doble toque, o la red del andén se cae y el teléfono reintenta— sin una llave, se crearían otras
 * N cajas con otros números y saldrían N etiquetas de más, pegadas en cajas que ya tenían la suya.
 *
 * La llave la genera la pantalla una vez por envío (`request_key`). El índice único `(tenant_id, request_key,
 * consecutivo)` hace que la segunda vez no entre ninguna fila, y el servicio devuelve las de la primera.
 *
 * Columna nueva y nula: las filas que ya existan (ninguna en prod al escribirse) quedan sin llave, y el índice es
 * parcial. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */
exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('commercial').hasColumn('receiving_boxes', 'request_key'))) {
    await knex.raw(`ALTER TABLE commercial.receiving_boxes ADD COLUMN request_key text
                      CHECK (request_key IS NULL OR length(btrim(request_key)) BETWEEN 1 AND 80)`);
  }
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_receiving_boxes_envio
                    ON commercial.receiving_boxes (tenant_id, request_key, consecutivo) WHERE request_key IS NOT NULL`);
  // La app la escribe al insertar (ya tiene INSERT en la tabla) y nunca la cambia: no se agrega al UPDATE por columna.
  await knex.raw(`
    DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime')
         AND has_column_privilege('app_runtime', 'commercial.receiving_boxes', 'request_key', 'UPDATE') THEN
        RAISE EXCEPTION '[PQ.112.12] app_runtime no debe poder cambiar la llave del envío';
      END IF;
    END $$`);
  await knex.raw(`COMMENT ON COLUMN commercial.receiving_boxes.request_key IS
    '[PQ.112.12] Llave del envio que genero la pantalla: repetir el mismo envio devuelve las mismas cajas (ley 6).'`);
  console.log('  ✓ [PQ.112.12] receiving_boxes.request_key con su índice único por envío y caja');
};

/** Deshace EXACTAMENTE lo que hizo el `up`. */
exports.down = async function down(knex) {
  await knex.raw(`DROP INDEX IF EXISTS commercial.ux_receiving_boxes_envio`);
  await knex.raw(`ALTER TABLE commercial.receiving_boxes DROP COLUMN IF EXISTS request_key`);
};
