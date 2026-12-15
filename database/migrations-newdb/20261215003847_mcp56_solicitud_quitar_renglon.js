'use strict';
/**
 * `[MCP.56]` El vendedor PIDE quitar un producto de un pedido que ya se está surtiendo; la cajera lo aplica en
 * Revisión con «Quitar del pedido» (MCP.55). Antes de que empiece el surtido el vendedor sigue usando «Corregir».
 *
 * La petición vive en el renglón que ya existe (`commercial.order_lines`; ley 2: se extiende, no se copia): cuándo,
 * quién, el motivo (catálogo `MOTIVOS_CORREGIR`) y la nota. Retirarla deja las cuatro en NULL. Columnas nuevas y
 * nulas: ningún camino de inserción existente cambia.
 *
 * Idempotente. Compatible con la API desplegada (no conoce las columnas nuevas).
 *
 * @param { import("knex").Knex } knex
 */

const LINES = 'commercial.order_lines';
const CK = 'order_lines_removal_request_ck';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const cols = [
    ['removal_requested_at', 'timestamptz'],
    ['removal_requested_by', 'uuid'],
    ['removal_reason', 'varchar(40)'],
    ['removal_reason_note', 'text'],
  ];
  for (const [c, tipo] of cols) {
    if (!(await knex.schema.withSchema('commercial').hasColumn('order_lines', c))) {
      await knex.raw(`ALTER TABLE ${LINES} ADD COLUMN ${c} ${tipo}`);
    }
  }
  const ck = await knex.raw(`SELECT 1 FROM pg_constraint WHERE conrelid = ?::regclass AND conname = ?`, [LINES, CK]);
  if (!ck.rows.length) {
    // La petición va completa (cuándo, quién y motivo) o no hay petición.
    await knex.raw(`ALTER TABLE ${LINES} ADD CONSTRAINT ${CK} CHECK (
      (removal_requested_at IS NULL AND removal_requested_by IS NULL AND removal_reason IS NULL AND removal_reason_note IS NULL)
      OR (removal_requested_at IS NOT NULL AND removal_requested_by IS NOT NULL AND removal_reason IS NOT NULL))`);
  }
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`ALTER TABLE ${LINES} DROP CONSTRAINT IF EXISTS ${CK}`);
  for (const c of ['removal_reason_note', 'removal_reason', 'removal_requested_by', 'removal_requested_at']) {
    await knex.raw(`ALTER TABLE ${LINES} DROP COLUMN IF EXISTS ${c}`);
  }
};
