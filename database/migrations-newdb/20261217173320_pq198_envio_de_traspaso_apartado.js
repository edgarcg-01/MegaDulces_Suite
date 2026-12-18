'use strict';
/**
 * `[PQ.198]` R1 — **El envío a Kepler se aparta antes de escribir, y cuenta sus intentos.**
 *
 * ── Lo medido antes (2026-12-17 15:38, `pg-prod`, sólo lectura) ─────────────────────────────
 *  · Del 14 al 17-dic salió a Kepler el 34 % de los traspasos aprobados; 148 de los 159 detenidos, por el
 *    tope del día. Nadie los reintenta y a los 7 días se cierran solos (D29).
 *  · `pushToKepler` lee la requisición, suelta la transacción y habla con Kepler. Si en ese rato corre el
 *    cierre, queda un pedido vivo en Kepler y la requisición cancelada (crítica del plan, comprobada en el
 *    código). Y los intentos sólo se cuentan en la memoria de cada réplica de la API.
 *
 * Decisiones DT38 y DT39 (Francisco y Edgar, 2026-12-17): se reintenta hasta el final del día siguiente y
 * se cierra al terminar ese día, preguntándole antes a Kepler.
 *
 * ── Qué agrega ──────────────────────────────────────────────────────────────────────────────
 *
 * Tres columnas NULLABLE en `commercial.purchase_requisitions`, sin backfill:
 *   · `kepler_push_status`: `sending` mientras un envío habla con Kepler (nadie más la escribe, la cierra
 *     ni la captura a mano); `unconfirmed` cuando no se sabe si quedó allá (Kepler no contestó, o falló al
 *     confirmar), y entonces se pregunta por su folio antes de reintentar o cerrar. NULL = nada en curso.
 *   · `kepler_push_attempts`: cuántas veces se intentó desde esta migración. NULL = ninguna.
 *   · `kepler_push_attempt_at`: cuándo empezó el último intento. Un `sending` viejo es un proceso que se
 *     cayó a la mitad: se retoma, y el escritor busca el folio antes de escribir.
 *
 * Es la forma que ya usan la solicitud de gasto (`[PGP.122.6]`) y la orden de entrada (`[PQ.112.6]`).
 *
 * ⛔ Los CHECK van con la forma `IS NULL OR …`: un CHECK deja pasar el NULL, y aquí el NULL es válido.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const T = 'commercial.purchase_requisitions';
const COLUMNAS = ['kepler_push_status', 'kepler_push_attempts', 'kepler_push_attempt_at'];

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  const tiene = {};
  for (const c of COLUMNAS) tiene[c] = await knex.schema.withSchema('commercial').hasColumn('purchase_requisitions', c);
  if (COLUMNAS.some((c) => !tiene[c])) {
    await knex.schema.withSchema('commercial').alterTable('purchase_requisitions', (t) => {
      if (!tiene.kepler_push_status) t.string('kepler_push_status', 16);
      if (!tiene.kepler_push_attempts) t.integer('kepler_push_attempts');
      if (!tiene.kepler_push_attempt_at) t.timestamp('kepler_push_attempt_at', { useTz: true });
    });
  }

  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS chk_purch_req_kepler_push_status`);
  await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT chk_purch_req_kepler_push_status CHECK (
    (kepler_push_status IS NULL OR kepler_push_status IN ('sending', 'unconfirmed'))
    AND (kepler_push_attempts IS NULL OR kepler_push_attempts >= 0)
    AND (kepler_push_status IS DISTINCT FROM 'sending' OR kepler_push_attempt_at IS NOT NULL))`);

  await knex.raw(`COMMENT ON COLUMN ${T}.kepler_push_status IS
    'PQ.198 - sending: un envio habla con Kepler (no se escribe otra vez, no se cierra ni se captura a mano). '
    'unconfirmed: no se sabe si quedo en Kepler; se pregunta por su folio antes de reintentar o cerrar. NULL: nada en curso.'`);
  await knex.raw(`COMMENT ON COLUMN ${T}.kepler_push_attempts IS
    'PQ.198 - intentos de envio a Kepler desde 2026-12-17. NULL = ninguno.'`);
  await knex.raw(`COMMENT ON COLUMN ${T}.kepler_push_attempt_at IS
    'PQ.198 - cuando empezo el ultimo intento. Un sending viejo es un proceso que se cayo a la mitad.'`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS chk_purch_req_kepler_push_status`);
  for (const c of COLUMNAS) {
    const tiene = await knex.schema.withSchema('commercial').hasColumn('purchase_requisitions', c);
    if (tiene) await knex.schema.withSchema('commercial').alterTable('purchase_requisitions', (t) => t.dropColumn(c));
  }
};
