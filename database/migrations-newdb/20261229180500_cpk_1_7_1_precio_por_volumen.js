'use strict';
/**
 * `[CPK.1.7.1]` — **El cambio de precio por volumen entra como un tipo más de propuesta: `volume`.**
 * Plan: `docs/IMPLEMENTACION/FASES/FASE_CPK_COSTOS_Y_PRECIOS_EN_KEPLER.md` §4.17. Edgar validó D17–D21 el 2026-12-29 en
 * la tarjeta de decisiones; D17 lo adelanta a R1, **sin escribir en Kepler**: se captura a mano, como lo demás de R1.
 *
 * ── Qué cambia ───────────────────────────────────────────────────────────────────────────────
 *  1. `ppc_kind_ck` admite `volume`. Los cuatro tipos de `[CPK.1.1]` siguen igual.
 *  2. `ppcf_quita_ck`: `planned_value = ''` significa «esta casilla se quita» (ya cabía: la columna es NOT NULL, y ''
 *     no es NULL). Sólo un nivel de volumen se puede quitar: Kepler borra los niveles de la unidad y los escribe de
 *     nuevo. Un plan que vacíe el costo o el precio de la ficha es un error, y aquí se frena.
 *     Son las casillas del nivel: c4 desde · c5 hasta · c6 markup · c7 precio.
 *
 * ── Lo que NO hace falta ─────────────────────────────────────────────────────────────────────
 *  · La segunda firma (D19): `ppc_no_autoaprobacion_ck` ([CPK.1.3]) sólo exceptúa `supplier_cost`. Un `volume` con
 *    documento adjunto sigue pidiendo a otra persona. La prueba lo fija.
 *  · Llaves: propone y aprueba la misma gente (D4), con las dos llaves de [CPK.1.3].
 *  · Estados: la misma máquina, `product_price_change`.
 *
 * Idempotente. Liviana: dos CHECK sobre dos tablas de R1 (cero cambios guardados en prod al 2026-12-29). No toca
 * filas. Si ya hubiera una casilla vacía fuera de los niveles, falla a propósito y no deja nada a medias.
 *
 * @param { import("knex").Knex } knex
 */

const CAMBIO = 'commercial.product_price_changes';
const CASILLA = 'commercial.product_price_change_fields';
const TIPOS_R1 = ['supplier_cost', 'markup', 'price', 'branch_cost'];
const TIPOS = [...TIPOS_R1, 'volume'];
const CASILLAS_DEL_NIVEL = ['c4', 'c5', 'c6', 'c7'];

const lista = (xs) => xs.map((x) => `'${x}'`).join(', ');

async function check(knex, tabla, nombre, expr) {
  await knex.raw(`ALTER TABLE ${tabla} DROP CONSTRAINT IF EXISTS ${nombre}`);
  if (expr) await knex.raw(`ALTER TABLE ${tabla} ADD CONSTRAINT ${nombre} CHECK (${expr})`);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  for (const t of [CAMBIO, CASILLA]) {
    const { rows: [r] } = await knex.raw(`SELECT to_regclass(?) AS r`, [t]);
    if (!r.r) throw new Error(`[CPK.1.7.1] falta ${t}: se aplica primero 20261220214656_cpk_1_1_propuesta_de_costo_y_precio.js`);
  }

  await check(knex, CAMBIO, 'ppc_kind_ck', `kind IN (${lista(TIPOS)})`);
  await check(knex, CASILLA, 'ppcf_quita_ck',
    `planned_value <> '' OR (kepler_table = 'kdpv_prod_util' AND field IN (${lista(CASILLAS_DEL_NIVEL)}))`);
  await knex.raw(`COMMENT ON COLUMN ${CASILLA}.planned_value IS
    'El valor del plan, como texto. Vacío = la casilla se quita; sólo en un nivel de volumen (kdpv_prod_util, CPK.1.7.1).'`);

  // ── Lo que quedó, dicho en voz alta ──────────────────────────────────────────────────────────
  const { rows: [d4] } = await knex.raw(
    `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid = ?::regclass AND conname = 'ppc_no_autoaprobacion_ck'`, [CAMBIO]);
  if (!d4) throw new Error('[CPK.1.7.1] falta ppc_no_autoaprobacion_ck ([CPK.1.3]): sin él, quien propone podría aprobar');
  if (d4.def.includes('volume')) throw new Error('[CPK.1.7.1] ppc_no_autoaprobacion_ck exceptúa a volume: contradice D19');
  console.log(`  [CPK.1.7.1] ppc_kind_ck: ${TIPOS.join(', ')}`);
  console.log('  [CPK.1.7.1] ppcf_quita_ck: sólo un nivel de volumen se puede quitar');
  console.log('  [CPK.1.7.1] volume pide siempre segunda firma (D19). NO escribe en Kepler (D17)');
};

/**
 * Deshace EXACTAMENTE lo que hizo el `up`. ⛔ Si ya hay cambios `volume` guardados, volver a los cuatro tipos falla a
 * propósito: lo asentado no se borra (ley 3).
 */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await check(knex, CAMBIO, 'ppc_kind_ck', `kind IN (${lista(TIPOS_R1)})`);
  await check(knex, CASILLA, 'ppcf_quita_ck', null);
  await knex.raw(`COMMENT ON COLUMN ${CASILLA}.planned_value IS NULL`);
};
