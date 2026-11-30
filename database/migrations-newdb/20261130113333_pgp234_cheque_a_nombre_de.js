'use strict';
/**
 * `[PGP.234]` C1 — **A nombre de quién va un cheque** (anexo VT §10; DVT2, DVT3, Francisco 2026-11-30: «de una nómina se paga
 * vía transferencia y cheques; en preparación podemos cargar el cheque y la transferencia»).
 *
 * `finance.payment_allocations.payee_name_text`: el nombre que se escribe en «Preparar» para un pago con cheque. Lo leen el
 * cheque impreso, su póliza y las observaciones del `X-D-25` en Kepler. Sin él, todo toma el nombre del acreedor de la
 * factura, y en la nómina eso es «NOMINA», que no es una persona.
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-11-30) ──────────────────────────────────────────
 *  · De 225 gastos de nómina de octubre y noviembre, 36 se pagaron con transferencia y cheques y 25 sólo con cheques; cada
 *    cheque de nómina es su propio `X-D-25` con el nombre de quien lo cobra en `c24` (el más largo, 59 letras).
 *  · En el Calendario hay 17 pagos de nómina pendientes y sin método desde el 13-nov.
 *
 * ── Por qué no rompe nada (regla 14) ──────────────────────────────────────────────────────────
 *  · Columna NULLABLE sin default: los caminos que insertan hoy no la mandan y quedan en NULL.
 *  · El CHECK exige que, SI trae nombre, el pago sea con cheque y el nombre tenga de 2 a 60 letras. Los caminos que cambian
 *    `payment_method` (recorridos el 2026-11-30): `prepareEn` lo limpia si no es cheque; los demás sólo llenan un método
 *    vacío (`coalesce`); reprogramar lo copia con el método.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */
const T = 'finance.payment_allocations';
const CK = 'payment_allocations_payee_name_ck';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('finance').hasColumn('payment_allocations', 'payee_name_text'))) {
    await knex.raw(`ALTER TABLE ${T} ADD COLUMN payee_name_text text`);
  }
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ${CK}`);
  await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT ${CK} CHECK (
    payee_name_text IS NULL OR (payment_method = 'cheque' AND length(btrim(payee_name_text)) BETWEEN 2 AND 60))`);
  await knex.raw(`COMMENT ON COLUMN ${T}.payee_name_text IS
    $$[PGP.234] A nombre de quien va el cheque (la persona que cobra un cheque de nomina). Lo leen el cheque impreso, su poliza y el X-D-25 (c24). NULL = el nombre del acreedor de la factura.$$`);
};

/** Quita la columna sólo si ningún pago la usa (regla 5): con nombres escritos, se conserva y se dice. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('finance').hasColumn('payment_allocations', 'payee_name_text'))) return;
  await knex.raw(`SET LOCAL row_security = off`);
  const [{ n }] = (await knex.raw(`SELECT count(*)::int AS n FROM ${T} WHERE payee_name_text IS NOT NULL`)).rows;
  if (n > 0) {
    console.log(`[PGP.234] ${T} tiene ${n} pago(s) con nombre del cheque: se conserva la columna (regla 5).`);
    return;
  }
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ${CK}`);
  await knex.raw(`ALTER TABLE ${T} DROP COLUMN IF EXISTS payee_name_text`);
};
