'use strict';
/**
 * `[PGP.265]` D8 — **El vale guarda cuánto sumó su gasto `X-A-10` a los «cargos sin IVA del mes» del acreedor en Kepler**
 * (`kdxg` `c11`–`c22`). Decisión validada por Edgar el 2026-12-23 (anexo de cancelación de gasto §4, D8):
 * `docs/IMPLEMENTACION/FASES/FASE_PGP_ANEXO_CANCELACION_DE_GASTO.md`.
 *
 * ── Lo medido antes (sólo lectura, ODS, 2026-12-23; anexo §3 punto 10, `AUD-DAT.48`) ──────────────────────────────
 *  · Kepler suma esa columna cuando una persona captura el gasto (281 de 283 pares acreedor-mes) y la resta al cancelarlo.
 *  · El escritor de la Suite nunca la sumó: 901 gastos vivos. Cancelar uno de ésos la deja en negativo (7 de 7).
 *
 * Desde D8 el escritor la suma. Para cancelar hay que restar **sólo lo que ese gasto sumó**, y eso no se puede deducir de
 * Kepler: un gasto de antes y uno de después se ven iguales. Por eso se guarda aquí, en el vale.
 *
 * `kepler_expense_net_amount`: pesos (MXN), **sin impuestos** (`kdxe.c11 − c13`). `NULL` = el gasto no la sumó, o el vale
 * no tiene un gasto escrito por la Suite. ⛔ No se rellenan los 901 de antes: no la sumaron (D8b los deja como están).
 *
 * Una columna nueva sin valor por omisión: no reescribe la tabla. La compuerta del despliegue la mide (`ADD COLUMN`), así
 * que el código que la usa no llega antes que ella.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const TAG = '[pgp265_d8_cargo_sin_iva_del_gasto]';
const COLUMNA = 'kepler_expense_net_amount';
const hay = (knex) => knex.schema.withSchema('finance').hasColumn('expense_proofs', COLUMNA);

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await hay(knex))) {
    await knex.raw(`ALTER TABLE finance.expense_proofs ADD COLUMN IF NOT EXISTS ${COLUMNA} numeric(14,2)`);
  }
  await knex.raw(`COMMENT ON COLUMN finance.expense_proofs.${COLUMNA} IS
    'PGP.265 D8: MXN sin impuestos que el gasto X-A-10 de este vale sumó a kdxg c11-c22 en Kepler. NULL = no lo sumó. Cancelar el gasto resta exactamente esto.'`);
  console.log(`  ${TAG} finance.expense_proofs.${COLUMNA} lista; los gastos ya escritos se quedan en NULL (no la sumaron)`);
};

/** Quita la columna sólo si nadie la usó: con un dato adentro es lo único que dice cuánto restar al cancelar. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await hay(knex))) return;
  const { rows: [r] } = await knex.raw(`SELECT count(*)::int n FROM finance.expense_proofs WHERE ${COLUMNA} IS NOT NULL`);
  if (r.n > 0) {
    console.log(`  ${TAG} ${r.n} vale(s) ya guardan lo que sumó su gasto: la columna se conserva`);
    return;
  }
  await knex.raw(`ALTER TABLE finance.expense_proofs DROP COLUMN ${COLUMNA}`);
};
