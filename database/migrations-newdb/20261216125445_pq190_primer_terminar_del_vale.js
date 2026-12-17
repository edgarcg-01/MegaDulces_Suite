'use strict';
/**
 * `[PQ.190]` R3 — **Cuándo se destapó lo embarcado de un vale de traspaso, y quién lo hizo.**
 *
 * Anexo T §10.9 (`docs/IMPLEMENTACION/FASES/FASE_PQ_ANEXO_TRASPASOS.md`). El traspaso se cuenta a ciegas (DT11, firmada por
 * Edgar) y «Terminé de contar» enseña las diferencias. R1 dejó abierto que eso se podía pedir con una caja leída, sin que
 * quedara escrito. Aquí queda: la primera vez, y sólo en los vales que llegaron. Contar después sigue permitido (DT25); con
 * la fecha de cada lectura se sabe qué se contó ya sabiendo cuánto venía.
 *
 *  · `receiving_sessions.expected_revealed_at` y `expected_revealed_by`, las dos vacías en todo lo que ya existe.
 *
 * Sin valor por omisión: agregarlas no reescribe la tabla. Va ANTES que el código, que las lee en cada llamada de la carga.
 * El código que hoy está en producción no las conoce y no le estorban. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const TABLA = 'commercial.receiving_sessions';
const COLUMNAS = { expected_revealed_at: 'timestamptz', expected_revealed_by: 'uuid' };

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  for (const [columna, tipo] of Object.entries(COLUMNAS))
    if (!(await knex.schema.withSchema('commercial').hasColumn('receiving_sessions', columna)))
      await knex.raw(`ALTER TABLE ${TABLA} ADD COLUMN ${columna} ${tipo}`);
  await knex.raw(`COMMENT ON COLUMN ${TABLA}.expected_revealed_at IS
    '[PQ.190] Primera vez que se enseñó lo embarcado de este vale de traspaso («Terminé de contar»). NULL: nunca. No cambia al repetir.'`);
  await knex.raw(`COMMENT ON COLUMN ${TABLA}.expected_revealed_by IS '[PQ.190] Quién terminó de contar esa primera vez.'`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`. Con algo ya destapado se perdería quién y cuándo: se dice y no se hace. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('commercial').hasColumn('receiving_sessions', 'expected_revealed_at'))) return;
  const { rows } = await knex.raw(`SELECT count(*)::int AS n FROM ${TABLA} WHERE expected_revealed_at IS NOT NULL`);
  if (rows[0].n > 0) throw new Error(`[PQ.190] hay ${rows[0].n} vale(s) con lo embarcado ya destapado: quitar la columna borra quién y cuándo`);
  for (const columna of Object.keys(COLUMNAS)) await knex.raw(`ALTER TABLE ${TABLA} DROP COLUMN IF EXISTS ${columna}`);
};
