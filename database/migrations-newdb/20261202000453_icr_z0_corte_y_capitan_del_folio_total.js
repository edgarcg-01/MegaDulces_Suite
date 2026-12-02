'use strict';
/**
 * `[ICR.Z0.4]` — **La hora de corte y el capitán del folio TOTAL** (etapas 1 y 3 del plan
 * `FASE_ICR_PLAN_CUADRE_A_CERO.md`).
 *
 * Dos columnas en `commercial.inventory_counts`, las dos **NULLables** (la API desplegada no las
 * manda y no se le exige nada: regla «una migración nunca exige lo que la API desplegada no manda»):
 *
 *  · `cut_at` (timestamptz): **la hora de corte**, el instante en que se congeló la foto del teórico
 *    (`expected_qty`). La escribe `openCount` en la MISMA transacción que siembra los renglones
 *    (`now()` = inicio de la transacción), así que foto y hora son el mismo momento por
 *    construcción. Sólo los folios `full`: un cíclico no tiene acta de corte (principio 4 del §14.1).
 *    De ella sale el acta de corte (`GET counts/:id/cut-act`): último documento antes / primero
 *    después por tipo y caja, tránsito y documentos con fecha anterior capturados después.
 *  · `captain_user_id` (uuid → `identity.users`): **el capitán del evento** (etapa 1, «un
 *    responsable único»), opcional al abrir. Firma el acta. `ON DELETE SET NULL`: borrar a una
 *    persona no puede tumbar la historia de un inventario.
 *
 * ── Lo medido antes (sólo lectura) ──────────────────────────────────────────────────────────
 *  · Hoy el folio sólo tiene `started_at`/`created_at`: no existe hora de corte ni capitán
 *    (anexo `FASE_ICR_ANEXO_BRECHA_BACKEND_2026-12-01.md`, etapa 3: «FALTA»).
 *  · `commercial.inventory_counts` ya tiene `tenant_id` NOT NULL, audit fields y RLS FORZADO
 *    (medido en la base local: `relrowsecurity` y `relforcerowsecurity` = true); dos columnas nuevas
 *    heredan la política de la tabla, no hace falta otra.
 *  · Los folios existentes quedan con `cut_at` NULL: NO se rellena con `started_at` (dibujar una
 *    hora de corte que nadie fijó es inventar historia). El acta de un folio viejo la toma de
 *    `started_at` y lo DECLARA (`corte_origen: 'apertura'`).
 *
 * Idempotente (`hasColumn`).
 *
 * @param { import("knex").Knex } knex
 */

const T = 'inventory_counts';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  // Un SchemaBuilder NUEVO por llamada: reusar uno acumula sus sentencias y la segunda llamada
  // vuelve a correr el ALTER de la primera (medido al escribir esto: «column cut_at already exists»).
  const s = () => knex.schema.withSchema('commercial');

  if (!(await s().hasColumn(T, 'cut_at'))) {
    await s().alterTable(T, (t) => {
      t.timestamp('cut_at', { useTz: true }).nullable();
    });
    await knex.raw(`COMMENT ON COLUMN commercial.inventory_counts.cut_at IS
      '[ICR.Z0.4] Hora de corte del folio TOTAL: el instante en que openCount congelo la foto del teorico (expected_qty), en la misma transaccion. NULL en ciclicos y en folios anteriores a 2026-12-02 (no se inventa).'`);
  }

  if (!(await s().hasColumn(T, 'captain_user_id'))) {
    await s().alterTable(T, (t) => {
      t.uuid('captain_user_id').nullable().references('id').inTable('identity.users').onDelete('SET NULL');
    });
    await knex.raw(`COMMENT ON COLUMN commercial.inventory_counts.captain_user_id IS
      '[ICR.Z0.4] Capitan del evento (etapa 1): responsable unico del inventario total; firma el acta de corte. Opcional.'`);
  }
};

/** Deshace EXACTAMENTE lo que hizo el `up`: las dos columnas son nuevas. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  // Un SchemaBuilder NUEVO por llamada: reusar uno acumula sus sentencias y la segunda llamada
  // vuelve a correr el ALTER de la primera (medido al escribir esto: «column cut_at already exists»).
  const s = () => knex.schema.withSchema('commercial');
  if (await s().hasColumn(T, 'captain_user_id')) await s().alterTable(T, (t) => t.dropColumn('captain_user_id'));
  if (await s().hasColumn(T, 'cut_at')) await s().alterTable(T, (t) => t.dropColumn('cut_at'));
};
