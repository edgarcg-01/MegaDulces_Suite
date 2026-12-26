'use strict';
/**
 * `[PDV.SEG]` S16 — La factura por QR y la bandeja de la sucursal preguntan, por cada ticket, si la cajera lo devolvió
 * (`ticket_devuelto` con el mismo `ticket_id`, del mismo equipo de caja). Sin índice, esa pregunta recorre todos los actos
 * del equipo; con la caja real son miles por día. Este índice parcial sólo guarda las devoluciones.
 *
 * ── Lo medido antes (sólo lectura, prod, 2026-12-21) ─────────────────────────────────────────
 *  · `commercial.pos_events`: decenas de eventos, todos de práctica; cero `ticket_devuelto`. Crear el índice toma
 *    milisegundos, así que no hace falta `CONCURRENTLY`.
 *  · Índices que ya tenía: pkey (tenant_id, event_id), (tenant_id, device_id, seq), (tenant_id, warehouse_code, occurred_at)
 *    y el del código de factura. Ninguno sirve para buscar una devolución por ticket.
 *
 * El código viejo no pregunta por devoluciones: el índice no le cambia nada. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */
const TAG = '[pdv_seg_s16_indice_devoluciones_por_ticket]';
const IX = 'ix_pos_events_devuelto_por_ticket';

exports.up = async function up(knex) {
  await knex.raw(
    `CREATE INDEX IF NOT EXISTS ${IX} ON commercial.pos_events (tenant_id, device_id, (payload->>'ticket_id'))
      WHERE kind = 'ticket_devuelto'`,
  );
  const { rows } = await knex.raw(
    `SELECT pg_get_indexdef(i.indexrelid) AS d, i.indisvalid AS ok
       FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'commercial' AND c.relname = ?`, [IX]);
  if (!rows[0] || rows[0].ok !== true) throw new Error(`${TAG} el índice no quedó válido`);
  console.log(`${TAG} ${rows[0].d}`);
};

exports.down = async function down(knex) {
  await knex.raw(`DROP INDEX IF EXISTS commercial.${IX}`);
};
