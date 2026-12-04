/**
 * `[CB.62.35]` C1 — El día de comisiones que agota sus intentos se **declara**, con dueño.
 *
 * ⛔ **El defecto, medido en prod el 2026-12-04:** `finance.bank_commission_kepler_days` nació con
 * la columna `next_at` **y con su índice `(tenant_id, estado, next_at)`**, y ningún renglón de
 * código la escribía ni la leía. Los cuatro días detenidos tenían `next_at` NULL y entre 22 y 26
 * intentos, reclamados de nuevo cada 60 s para siempre. Dos de ellos no pueden cuadrar solos.
 *
 * Esta migración sólo **ensancha** el CHECK de `estado` para admitir `declarado`. Ensanchar es
 * compatible en las dos direcciones: la API que hoy corre no escribe `declarado` y todo lo que sí
 * escribe sigue siendo válido, así que puede aplicarse **antes** de desplegar el código nuevo —
 * que es el único orden seguro (una migración nunca exige lo que la API desplegada no manda).
 *
 * Idempotente: `DROP CONSTRAINT IF EXISTS` + `ADD CONSTRAINT`, el mismo patrón con el que se creó.
 */

const TABLA = 'finance.bank_commission_kepler_days';
const RESTRICCION = 'bank_commission_kepler_days_estado_ck';
const ESTADOS = ['pendiente', 'escribiendo', 'escrito', 'en_duda', 'rechazado', 'reintento', 'declarado'];

/** @param {import('knex').Knex} knex */
exports.up = async function up(knex) {
  const [{ existe }] = (await knex.raw(`SELECT to_regclass('${TABLA}') IS NOT NULL AS existe`)).rows;
  if (!existe) {
    console.log(`[CB.62.35] ${TABLA} no existe todavía: nada que ensanchar`);
    return;
  }

  const lista = ESTADOS.map((e) => `'${e}'`).join(',');
  await knex.raw(`ALTER TABLE ${TABLA} DROP CONSTRAINT IF EXISTS ${RESTRICCION}`);
  await knex.raw(`ALTER TABLE ${TABLA} ADD CONSTRAINT ${RESTRICCION} CHECK (estado IN (${lista}))`);

  // Lo que la migración movió, dicho: un OK mudo no deja ver si tocó lo que decía.
  const { rows } = await knex.raw(
    `SELECT estado, count(*)::int AS n, count(*) FILTER (WHERE next_at IS NULL)::int AS sin_cita,
            max(intentos)::int AS max_intentos
       FROM ${TABLA} GROUP BY estado ORDER BY n DESC`);
  console.log(`[CB.62.35] estados admitidos: ${ESTADOS.join(', ')}`);
  for (const r of rows) {
    console.log(`  ${String(r.estado).padEnd(12)} ${String(r.n).padStart(5)} filas · ${r.sin_cita} sin next_at · max intentos ${r.max_intentos}`);
  }
};

/** @param {import('knex').Knex} knex */
exports.down = async function down(knex) {
  const [{ existe }] = (await knex.raw(`SELECT to_regclass('${TABLA}') IS NOT NULL AS existe`)).rows;
  if (!existe) return;
  // Volver atrás exige que no quede ninguna fila `declarado`, o el CHECK viejo no se puede poner.
  await knex(TABLA).where({ estado: 'declarado' }).update({ estado: 'rechazado' });
  const viejos = ESTADOS.filter((e) => e !== 'declarado').map((e) => `'${e}'`).join(',');
  await knex.raw(`ALTER TABLE ${TABLA} DROP CONSTRAINT IF EXISTS ${RESTRICCION}`);
  await knex.raw(`ALTER TABLE ${TABLA} ADD CONSTRAINT ${RESTRICCION} CHECK (estado IN (${viejos}))`);
};
