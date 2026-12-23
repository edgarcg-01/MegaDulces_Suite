'use strict';
/**
 * `[CML.5]` Liberar de la bandeja un viaje que no cuadró, con motivo.
 *
 * Se paga sólo lo que regresó Y cuadró (`retencionDelViaje`, decisión del jefe de Logística del
 * 2026-11-27): un traspaso con faltante o sobrante, o sin entrada en destino después de 9 días,
 * retiene el viaje. Quien captura lo revisa y, si se aclaró, lo LIBERA: aquí queda quién, cuándo y
 * POR QUÉ, y el reporte lo paga.
 *
 * ── Lo medido antes (base local, catorcena 24-sep → 7-oct) ───────────────────────────────────
 *  · `analytics.erp_shipment_stop_closure`: 126 traspasos «cerrada», 48 «pendiente», 1 «faltante».
 *  · Hoy no hay forma de retener ni de liberar un viaje: todo lo cerrado se pide.
 *
 * Guarda la ÚLTIMA liberación (columna + quién/cuándo, como la reapertura de `[CML.K]`). Sólo
 * columnas nulas: ningún camino que inserta guías cambia (regla 14). Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const TABLA = 'delivery_guides';
const COLUMNAS = {
  released_at: (t) => t.timestamp('released_at', { useTz: true }).nullable(),
  released_by: (t) => t.uuid('released_by').nullable(),
  release_reason: (t) => t.text('release_reason').nullable(),
};

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const faltan = [];
  for (const c of Object.keys(COLUMNAS)) {
    if (!(await knex.schema.withSchema('logistics').hasColumn(TABLA, c))) faltan.push(c);
  }
  if (faltan.length) {
    await knex.schema.withSchema('logistics').alterTable(TABLA, (t) => { for (const c of faltan) COLUMNAS[c](t); });
  }
  await knex.raw(`COMMENT ON COLUMN logistics.delivery_guides.release_reason IS
    '[CML.5] Por qué se liberó de la bandeja un viaje que no cuadró (la última vez). Con esto el reporte lo paga.'`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  const hay = [];
  for (const c of Object.keys(COLUMNAS)) {
    if (await knex.schema.withSchema('logistics').hasColumn(TABLA, c)) hay.push(c);
  }
  if (hay.length) await knex.schema.withSchema('logistics').alterTable(TABLA, (t) => { for (const c of hay) t.dropColumn(c); });
};
