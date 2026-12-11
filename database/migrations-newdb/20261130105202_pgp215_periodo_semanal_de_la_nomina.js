'use strict';
/**
 * `[PGP.215]` C1 — **El periodo de un cargo de contrato también puede ser una SEMANA** (anexo CR §3.5, DCR3/DCR7/DCR12):
 * la provisión de nómina es el cargo de cada viernes de un contrato semanal, y su periodo es la semana ISO en que cae
 * ese viernes (`2026-W49`), la misma que escribe el gasto de Kepler («NOM SEM: 49 (2026)»).
 *
 * `[PGP.211]` dejó el CHECK `financial_commitments_contract_ck` sólo para meses (`YYYY-MM`). Esta migración lo AMPLÍA: un
 * cargo de contrato lleva un mes (`YYYY-MM`) o una semana ISO (`YYYY-Www`, de la 01 a la 53). Lo demás del CHECK
 * (renglón, base del importe, o nada de eso si no viene de un contrato) queda igual.
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-11-30) ──────────────────────────────────────────
 *  · Las 9 semanas de octubre y noviembre tienen su gasto de nómina en Kepler, de las 9 sucursales, y el 93 % del
 *    importe dice su semana en el texto (C0 de `[PGP.215]`, anexo CR §3.5).
 *  · `finance.financial_commitments`: los cargos de contrato que haya son mensuales; ninguno semanal (nadie podía).
 *
 * ── Por qué no rompe nada (regla 14) ──────────────────────────────────────────────────────────
 *  · Sólo AMPLÍA lo que el CHECK acepta: toda fila que hoy entra sigue entrando. Ninguna columna ni camino de inserción
 *    cambia; el único que escribe periodos semanales es `provision-de-nomina.sql.ts`.
 *
 * ⚠️ Crea un objeto de esquema (el CHECK), pero aplícala ANTES de soltar: sin ella, la pasada de los cargos del banco no
 *    puede programar la provisión (el CHECK viejo la rechaza y la pasada lo dice en `fallas`).
 *
 * Idempotente. Va DESPUÉS de `[PGP.211]` (20261126011012).
 *
 * @param { import("knex").Knex } knex
 */
const T = 'finance.financial_commitments';
const CK = 'financial_commitments_contract_ck';
const BASES = ['fijo', 'tabla', 'estimado'];
const lista = (xs) => xs.map((x) => `'${x}'`).join(', ');
const MES = `'^[0-9]{4}-(0[1-9]|1[0-2])$'`;
const SEMANA = `'^[0-9]{4}-W(0[1-9]|[1-4][0-9]|5[0-3])$'`;

/** El CHECK de `[PGP.211]` con el periodo que se le pase. */
const contrato = (periodo) => `
     (contract_id IS NULL AND contract_line_id IS NULL AND period IS NULL AND amount_basis IS NULL)
  OR (contract_id IS NOT NULL AND contract_line_id IS NOT NULL
      AND (${periodo}) AND amount_basis IN (${lista(BASES)}))`;

exports.PERIODO_MES = MES;
exports.PERIODO_SEMANA = SEMANA;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('finance').hasColumn('financial_commitments', 'contract_line_id'))) {
    throw new Error('[PGP.215] falta la columna contract_line_id: aplica antes la migración de PGP.211 (20261126011012).');
  }
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ${CK}`);
  await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT ${CK} CHECK (${contrato(`period ~ ${MES} OR period ~ ${SEMANA}`)})`);
  await knex.raw(`COMMENT ON COLUMN ${T}.period IS
    $$[PGP.211/PGP.215] El periodo del cargo de contrato: el mes (YYYY-MM) o, si el contrato es semanal (la provision de nomina), la semana ISO de su viernes (YYYY-Www).$$`);
};

/**
 * Vuelve al CHECK de sólo meses, sin borrar nada (regla 5): si ya hay alguna provisión semanal, se conserva todo y se dice.
 */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('finance').hasColumn('financial_commitments', 'contract_line_id'))) return;
  await knex.raw(`SET LOCAL row_security = off`);
  const [{ n }] = (await knex.raw(`SELECT count(*)::int AS n FROM ${T} WHERE period ~ ${SEMANA}`)).rows;
  if (n > 0) {
    console.log(`[PGP.215] ${T} tiene ${n} provisión(es) semanal(es): el CHECK se queda como está (regla 5).`);
    return;
  }
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ${CK}`);
  await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT ${CK} CHECK (${contrato(`period ~ ${MES}`)})`);
};
