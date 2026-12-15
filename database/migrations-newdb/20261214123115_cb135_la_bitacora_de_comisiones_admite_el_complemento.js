'use strict';
/**
 * `[CB.135]` — La bitácora de comisiones (`finance.bank_commission_kepler_days`) admite el origen `complemento`.
 *
 * Un día que la Suite ya escribió completo puede recibir después más cargos (se ubican cuando la tienda captura su
 * depósito). Esos cargos van en su propio grupo, `complemento`, con su propia llave de cinco columnas
 * (`tenant_id, sucursal, dia_venta, acreedor, origen`). El CHECK de `origen` sólo admitía `deposito` y `terminal`.
 *
 * ── Lo medido antes (sólo lectura, 2026-12-14) ──────────────────────────────────────────────
 *  · 5 días desde el 23-nov (la 06 y la 07) quedaron «la Suite ya escribió N de M comisiones»: frenados para siempre.
 *
 * Compatible con la API desplegada: el código viejo nunca escribe `complemento`, y el nuevo sólo lo escribe con
 * `KEPLER_COMISIONES_COMPLEMENTO=encendida` (nace apagado; `apagado` no escribe la bitácora).
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const CHK = 'bank_commission_kepler_days_origen_chk';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const hay = await knex.schema.withSchema('finance').hasTable('bank_commission_kepler_days');
  if (!hay) { console.log('[CB.135] finance.bank_commission_kepler_days no existe: nada que hacer'); return; }
  await knex.raw(`ALTER TABLE finance.bank_commission_kepler_days DROP CONSTRAINT IF EXISTS ${CHK}`);
  await knex.raw(`ALTER TABLE finance.bank_commission_kepler_days
    ADD CONSTRAINT ${CHK} CHECK (origen IN ('deposito', 'terminal', 'complemento'))`);
  const { rows } = await knex.raw(`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = ?`, [CHK]);
  console.log(`[CB.135] ${CHK}: ${rows[0]?.def ?? '(no quedó)'}`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. ⛔ Si ya hay renglones `complemento`, no se borran: falla. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const hay = await knex.schema.withSchema('finance').hasTable('bank_commission_kepler_days');
  if (!hay) return;
  await knex.raw(`ALTER TABLE finance.bank_commission_kepler_days DROP CONSTRAINT IF EXISTS ${CHK}`);
  await knex.raw(`ALTER TABLE finance.bank_commission_kepler_days
    ADD CONSTRAINT ${CHK} CHECK (origen IN ('deposito', 'terminal'))`);
};
