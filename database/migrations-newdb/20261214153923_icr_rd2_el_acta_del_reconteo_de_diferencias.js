'use strict';
/**
 * `[ICR.RD2]` — El acta del conteo y reconteo de diferencias entra a la base (Edgar, 2026-12-14, D30–D33).
 *
 * El acta del 13+13 de La Piedad tiene CINCO condiciones, y la base lo exige (`ck_inv_acts_13_13` y
 * `ck_inv_acts_cumple`, de `20261204163437`). La del flujo de diferencias (`[ICR.RD1]`, `modelo.ts` `actaDiferencias`)
 * tiene TRES: todo contado, el reconteo terminado o cortado, y la exactitud medida en la meta. Sin esta migración, su
 * firma revienta en la base (lo encontró la prueba contra Postgres de RD2, `diferencias-cierre.it.spec.ts`).
 *
 * La forma se ata a lo que el acta declara: cinco condiciones sin `gate.flujo_diferencias`, o tres con
 * `gate.flujo_diferencias` = 1 (lo escribe `firmarActa` cuando el folio es de la versión 3 del método). Las demás
 * exigencias no cambian: «cumple» sólo con todo medido y cumplido, y la exactitud en la meta. ⛔ La comparación es
 * `IS NOT DISTINCT FROM`: con `=` un `gate` sin la llave da NULL, y un CHECK que da NULL deja pasar la fila.
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-12-14) ───────────────────────────────────────
 *  · 4 actas en la tabla, 1 del 13+13 (con 5 condiciones y sin `flujo_diferencias` en `gate`): sigue entrando.
 *  · `conditions` y `gate` son `jsonb`.
 *
 * Compatible con el código desplegado: el código de hoy sólo firma actas de cinco condiciones sin esa llave, y ésas
 * siguen entrando. Idempotente. No borra nada.
 *
 * @param { import("knex").Knex } knex
 */

const ACTAS = 'commercial.inventory_count_coverage_acts';

const CINCO_ANTES = "(conditions IS NOT NULL AND CASE WHEN jsonb_typeof(conditions) = 'array' THEN jsonb_array_length(conditions) = 5 ELSE false END)";
const FORMA = `(conditions IS NOT NULL AND CASE WHEN jsonb_typeof(conditions) = 'array' THEN
     (jsonb_array_length(conditions) = 5 AND (gate -> 'flujo_diferencias') IS NULL)
  OR (jsonb_array_length(conditions) = 3 AND (gate ->> 'flujo_diferencias') IS NOT DISTINCT FROM '1')
  ELSE false END)`;

const trece = (forma) =>
  `method IS DISTINCT FROM 'trece_mas_trece' OR (cumple IS NOT NULL AND exactitud_medida IS NOT NULL AND exactitud_meta IS NOT NULL AND ${forma})`;
// `\\?`: knex toma un `?` suelto por parámetro.
const cumple = (forma) =>
  `cumple IS NOT TRUE OR (exactitud_medida IS TRUE AND exactitud_inferior IS NOT NULL AND exactitud_meta IS NOT NULL
     AND exactitud_inferior >= exactitud_meta AND ${forma}
     AND NOT jsonb_path_exists(conditions, '$[*] \\? (@.medida != true || @.cumple != true)'))`;

async function check(knex, nombre, expr) {
  await knex.raw(`ALTER TABLE ${ACTAS} DROP CONSTRAINT IF EXISTS ${nombre}`);
  await knex.raw(`ALTER TABLE ${ACTAS} ADD CONSTRAINT ${nombre} CHECK (${expr})`);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await check(knex, 'ck_inv_acts_13_13', trece(FORMA));
  await check(knex, 'ck_inv_acts_cumple', cumple(FORMA));
  const { rows } = await knex.raw(
    `SELECT count(*)::int AS n FROM pg_constraint
      WHERE conname IN ('ck_inv_acts_13_13', 'ck_inv_acts_cumple') AND pg_get_constraintdef(oid) LIKE '%flujo_diferencias%'`,
  );
  if (rows[0].n !== 2) throw new Error(`[ICR.RD2] quedó incompleta: ${rows[0].n} de 2 checks con el flujo de diferencias`);
  const { rows: actas } = await knex.raw(`SELECT count(*)::int AS n FROM ${ACTAS} WHERE method = 'trece_mas_trece'`);
  console.log(`[ICR.RD2] el acta acepta cinco condiciones (La Piedad) o tres (diferencias): 2 checks; ${actas[0].n} acta(s) 13+13 siguen válidas`);
};

/** Vuelve a exigir cinco condiciones. Falla si ya hay un acta del flujo de diferencias (no se borra). */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await check(knex, 'ck_inv_acts_13_13', trece(CINCO_ANTES));
  await check(knex, 'ck_inv_acts_cumple', cumple(CINCO_ANTES));
};
