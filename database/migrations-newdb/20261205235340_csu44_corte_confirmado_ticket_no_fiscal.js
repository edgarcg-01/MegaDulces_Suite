'use strict';

// [CSU.44] Conserva qué corte autorizó la persona. La cola anterior no tenía esa evidencia.
const tabla = 'ticket_invoice_kepler_writes';
const columna = 'cut_key';

exports.up = async function up(knex) {
  await knex.raw("SET LOCAL lock_timeout = '5s'");
  if (!(await knex.schema.withSchema('finance').hasColumn(tabla, columna))) {
    await knex.schema.withSchema('finance').alterTable(tabla, (t) => t.text(columna).nullable());
  }
};

exports.down = async function down(knex) {
  await knex.raw("SET LOCAL lock_timeout = '5s'");
  if (await knex.schema.withSchema('finance').hasColumn(tabla, columna)) {
    await knex.schema.withSchema('finance').alterTable(tabla, (t) => t.dropColumn(columna));
  }
};
