'use strict';
/**
 * `[ICR.R2d]` — **«No hay» se dice con un botón, y queda dicho.** (D16, firmada por Edgar)
 *
 * Hasta hoy, «no hay ninguno» se tecleaba como 0 (Recontar lo pedía: «0 si no hay ninguna»), y un 0
 * tecleado no se distingue de un dedo que se resbaló ni de un campo que se quedó en 0. Desde R2d la
 * pantalla ofrece «No hay» y deja de aceptar el 0 tecleado; el servidor guarda la captura como un 0
 * MARCADO. El 0 sin marca de un teléfono con la versión vieja se sigue aceptando un inventario más
 * (D16) y se distingue solo: es el 0 sin `none_found`.
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-12-11) ───────────────────────────────────────
 *  · `inventory_count_scan_log`: 9,014 capturas; 93 con cantidad 0 (57 `add`, 34 NULL, 2 `replace`).
 *  · `inventory_count_recounts`: 3,311 tareas; 14 con cantidad 0.
 *  · Ceros tecleados como conteo: Yurécuaro 28 · La Piedad 6 (ficha de R2).
 *
 * ── Por qué una marca y no un `capture_kind` nuevo ─────────────────────────────────────────
 * «No hay» es una captura que SUMA 0 (`capture_kind = 'add'`): así la leen igual que hoy el pliegue
 * del renglón, la compuerta, la bitácora del 13+13 y la vista del seguimiento (que filtran `add`).
 * Un tipo nuevo los habría dejado ciegos a esta captura. En el recuento, `result` (`encontrado` /
 * `no_esta`) es de las listas viejas: el informe lo cuenta sobre todas, y escribirlo en las nuevas
 * mezclaría universos. Por eso las dos tablas llevan la misma columna.
 *
 * ── Seguridad ───────────────────────────────────────────────────────────────────────────────
 * `boolean NOT NULL DEFAULT false`: Postgres 11+ la agrega sin reescribir la tabla, y todo camino
 * que inserta sin mandarla (la API desplegada, la cola sin red, sin-nombre, la siembra) queda en
 * `false`, que es lo que fue. Una migración nunca exige lo que el código desplegado no manda.
 * El CHECK de la bitácora sólo ata lo marcado: un `none_found` sin cantidad 0 no se puede guardar. ⛔ El recuento
 * NO lleva ese CHECK: en los folios «tercero sólo tienda» la cantidad guardada es la tienda (0) MÁS la bodega
 * precapturada, así que «no hay» en la tienda puede quedar con cantidad > 0. La marca dice lo que la persona vio.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const ESQUEMA = 'commercial';
const BITACORA = 'inventory_count_scan_log';
const RECUENTOS = 'inventory_count_recounts';

async function tieneCheck(knex, nombre, tabla) {
  const { rows } = await knex.raw(`SELECT 1 FROM pg_constraint WHERE conname = ? AND conrelid = ?::regclass`, [nombre, `${ESQUEMA}.${tabla}`]);
  return rows.length > 0;
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  if (!(await knex.schema.withSchema(ESQUEMA).hasColumn(BITACORA, 'none_found'))) {
    await knex.raw(`ALTER TABLE ${ESQUEMA}.${BITACORA} ADD COLUMN none_found boolean NOT NULL DEFAULT false`);
    // ⛔ `COMMENT ON` pide un LITERAL sin comillas simples adentro (así falló ICR.M44 en prod).
    await knex.raw(`COMMENT ON COLUMN ${ESQUEMA}.${BITACORA}.none_found IS 'ICR.R2d El contador dijo No hay con el boton: una captura add de 0 marcada. Un 0 sin esta marca es tecleado (version vieja del telefono, D16).'`);
  }
  if (!(await tieneCheck(knex, 'ck_inv_scanlog_none_found', BITACORA))) {
    await knex.raw(
      `ALTER TABLE ${ESQUEMA}.${BITACORA} ADD CONSTRAINT ck_inv_scanlog_none_found CHECK (
         NOT none_found OR (capture_kind = 'add' AND quantity_native = 0 AND quantity = 0))`,
    );
  }

  if (!(await knex.schema.withSchema(ESQUEMA).hasColumn(RECUENTOS, 'none_found'))) {
    await knex.raw(`ALTER TABLE ${ESQUEMA}.${RECUENTOS} ADD COLUMN none_found boolean NOT NULL DEFAULT false`);
    await knex.raw(`COMMENT ON COLUMN ${ESQUEMA}.${RECUENTOS}.none_found IS 'ICR.R2d Quien recuenta dijo No hay con el boton: cantidad 0 marcada. Un 0 sin esta marca es tecleado (version vieja del telefono, D16).'`);
  }

  const [{ b, r }] = (await knex.raw(
    `SELECT (SELECT count(*) FROM ${ESQUEMA}.${BITACORA})::int AS b, (SELECT count(*) FROM ${ESQUEMA}.${RECUENTOS})::int AS r`,
  )).rows;
  console.log(`[ICR.R2d] none_found en la bitacora (${b} capturas) y en los recuentos (${r} tareas): todas quedan en false, como fueron capturadas.`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`ALTER TABLE ${ESQUEMA}.${RECUENTOS} DROP COLUMN IF EXISTS none_found`);
  await knex.raw(`ALTER TABLE ${ESQUEMA}.${BITACORA} DROP CONSTRAINT IF EXISTS ck_inv_scanlog_none_found`);
  await knex.raw(`ALTER TABLE ${ESQUEMA}.${BITACORA} DROP COLUMN IF EXISTS none_found`);
};
