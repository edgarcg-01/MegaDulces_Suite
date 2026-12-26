/**
 * `[MCP.77]` D3 (Edgar, 2026-12-21): cómo se cobró el ticket de preventa que escribió la Suite en Kepler.
 *
 * Hasta hoy el medio de pago (MCP.74) sólo llegaba a Kepler (`kdm1`) y al registro del servidor: el Monitoreo vecinal
 * no lo podía mostrar. Se guarda en la liga que ya existe (`commercial.order_kepler_documents`, una por pedido), sin
 * copiar nada de Kepler (ley 1): es el dato que la Suite misma mandó al cobrar.
 *
 * Nullable a propósito: las ligas anteriores, las de la mesa y las del celular no lo saben y se declaran «sin dato»
 * (no se rellena: Edgar, D3, «sólo de aquí en adelante»). Ningún camino que inserta en la tabla se rompe.
 * Idempotente: `hasColumn` y `IF NOT EXISTS` / `DROP … IF EXISTS`.
 */

/** @param {import('knex').Knex} knex */
exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '3s'`);
  const hay = await knex.schema.withSchema('commercial').hasColumn('order_kepler_documents', 'payment_method');
  if (!hay) {
    await knex.schema.withSchema('commercial').alterTable('order_kepler_documents', (t) => {
      t.string('payment_method', 16).nullable();
    });
  }
  await knex.raw(`ALTER TABLE commercial.order_kepler_documents DROP CONSTRAINT IF EXISTS order_kepler_documents_payment_ck`);
  await knex.raw(`
    ALTER TABLE commercial.order_kepler_documents
      ADD CONSTRAINT order_kepler_documents_payment_ck
      CHECK (payment_method IS NULL OR payment_method IN ('cash', 'credit_card', 'debit_card', 'transfer'))`);
  await knex.raw(`COMMENT ON COLUMN commercial.order_kepler_documents.payment_method IS
    '[MCP.77] Medio con que la Suite cobró el ticket en Kepler. NULL = sin dato (liga anterior, de la mesa o del celular).'`);
};

/** @param {import('knex').Knex} knex */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '3s'`);
  await knex.raw(`ALTER TABLE commercial.order_kepler_documents DROP CONSTRAINT IF EXISTS order_kepler_documents_payment_ck`);
  const hay = await knex.schema.withSchema('commercial').hasColumn('order_kepler_documents', 'payment_method');
  if (hay) {
    await knex.schema.withSchema('commercial').alterTable('order_kepler_documents', (t) => {
      t.dropColumn('payment_method');
    });
  }
};
