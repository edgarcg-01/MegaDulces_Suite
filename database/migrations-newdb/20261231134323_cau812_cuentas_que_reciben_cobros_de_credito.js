'use strict';
/**
 * `[CAU.8.12]` — **Qué cuentas del banco reciben cobros de crédito (D-A4).**
 *
 * Plan: `docs/IMPLEMENTACION/FASES/FASE_CAU_COBRANZA_AUTOMATICA.md` §8.12. El grupo «Sin cliente» de Cobros de
 * clientes junta los depósitos sin clave ni RFC para que Crédito les asigne el cliente. Medido en diciembre (R1):
 * de las cuentas del banco, unas reciben casi sólo cobros de crédito, otras son mixtas y otras casi no reciben
 * cobros. Meterlas todas llenaría el grupo de ventas de contado que la conciliación todavía no liga.
 *
 * D-A4 (firmada por Edgar el 2026-12-31): la cuenta lleva una marca que **pone Crédito** desde la pantalla. Es un
 * dato con dueño y fecha (ley 5), no una lista escrita en el código.
 *
 * ⭐ Es una FECHA, igual que `comisiones_kepler_desde`: `credit_collections_since` dice **desde qué día** los
 * depósitos sin clave de esa cuenta entran al grupo. Un sí/no metería también el atraso de meses que Crédito ya
 * capturó a mano en Kepler. `NULL` = la cuenta no entra (el default: esta migración no marca ninguna).
 *
 * ⛔ No se siembran cuentas aquí: el repo es público y los alias de las cuentas no se escriben en él.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  if (!(await knex.schema.withSchema('finance').hasColumn('bank_accounts', 'credit_collections_since'))) {
    await knex.schema.withSchema('finance').alterTable('bank_accounts', (t) => {
      t.date('credit_collections_since');
      t.uuid('credit_collections_set_by');
      t.timestamp('credit_collections_set_at', { useTz: true });
    });
  }
  await knex.raw(`COMMENT ON COLUMN finance.bank_accounts.credit_collections_since IS
    '[CAU.8.12] D-A4: desde qué día los depósitos sin clave ni RFC de esta cuenta entran a «Sin cliente» en Cobros de clientes. NULL = la cuenta no recibe cobros de crédito. La pone Crédito.'`);
  await knex.raw(`COMMENT ON COLUMN finance.bank_accounts.credit_collections_set_by IS
    '[CAU.8.12] Quién puso o quitó la marca de cobros de crédito.'`);
  await knex.raw(`COMMENT ON COLUMN finance.bank_accounts.credit_collections_set_at IS
    '[CAU.8.12] Cuándo se puso o quitó la marca de cobros de crédito.'`);
};

exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (await knex.schema.withSchema('finance').hasColumn('bank_accounts', 'credit_collections_since')) {
    await knex.schema.withSchema('finance').alterTable('bank_accounts', (t) => {
      t.dropColumn('credit_collections_since');
      t.dropColumn('credit_collections_set_by');
      t.dropColumn('credit_collections_set_at');
    });
  }
};
