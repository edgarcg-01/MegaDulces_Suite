'use strict';
/**
 * `[PGP.122.19]` — Los impuestos y el SUA desde «Mis gastos» (anexo S §22): el vale guarda el documento de la autoridad
 * y la referencia con que se paga.
 *
 *  · `document_type` acepta `formato_pago`: el formato SIPARE, el acuse del SAT, la línea de captura estatal o la ficha
 *    del INFONAVIT. Con él, `c25` lleva «PERIODO: MM-AAAA · folio» en lugar del AMPARA (DS63). El CHECK se rehace con
 *    los cuatro valores (los tres de antes siguen igual).
 *  · `payee_reference` (texto, nulo, ≤ 80): la línea de captura o la referencia del pago referenciado, lo que el banco
 *    necesita y el programa de pagos muestra. La del SUA llega a ~55 caracteres; la de Guanajuato es de 27. Sólo se
 *    llena en un impuesto: ningún camino de inserción existente la toca (regla 14: nula).
 *
 * Idempotente (`hasColumn`, el CHECK se quita antes de ponerse). `down` deja el CHECK como estaba y quita la columna.
 *
 * @param { import("knex").Knex } knex
 */

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('finance').hasColumn('expense_proofs', 'payee_reference'))) {
    await knex.schema.withSchema('finance').alterTable('expense_proofs', (t) => { t.text('payee_reference'); });
  }
  await knex.raw(`ALTER TABLE finance.expense_proofs DROP CONSTRAINT IF EXISTS expense_proofs_payee_reference_ck`);
  await knex.raw(`ALTER TABLE finance.expense_proofs ADD CONSTRAINT expense_proofs_payee_reference_ck
    CHECK (payee_reference IS NULL OR char_length(payee_reference) BETWEEN 1 AND 80)`);
  await knex.raw(`ALTER TABLE finance.expense_proofs DROP CONSTRAINT IF EXISTS expense_proofs_document_type_ck`);
  await knex.raw(`ALTER TABLE finance.expense_proofs ADD CONSTRAINT expense_proofs_document_type_ck
    CHECK (document_type IS NULL OR document_type IN ('cfdi','ticket','cotizacion','formato_pago'))`);
};

exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`ALTER TABLE finance.expense_proofs DROP CONSTRAINT IF EXISTS expense_proofs_document_type_ck`);
  await knex.raw(`ALTER TABLE finance.expense_proofs ADD CONSTRAINT expense_proofs_document_type_ck
    CHECK (document_type IS NULL OR document_type IN ('cfdi','ticket','cotizacion'))`);
  await knex.raw(`ALTER TABLE finance.expense_proofs DROP CONSTRAINT IF EXISTS expense_proofs_payee_reference_ck`);
  if (await knex.schema.withSchema('finance').hasColumn('expense_proofs', 'payee_reference')) {
    await knex.schema.withSchema('finance').alterTable('expense_proofs', (t) => { t.dropColumn('payee_reference'); });
  }
};
