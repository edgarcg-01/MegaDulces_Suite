'use strict';
/**
 * `[CPK.1.9.1]` — **Cuánto más barato debe salir comprar por la unidad mayor: la regla, como dato.**
 * Plan: `docs/IMPLEMENTACION/FASES/FASE_CPK_COSTOS_Y_PRECIOS_EN_KEPLER.md` §4.19. Edgar validó D37–D40 el 2026-12-31 en la
 * tarjeta de decisiones. **No escribe en Kepler ni mueve un precio.**
 *
 * ── Qué cambia ───────────────────────────────────────────────────────────────────────────────
 *  1. `commercial.pricing_settings.min_unit_gap_pct`: el mejor precio de la unidad menor debe quedar al menos este
 *     porcentaje arriba del precio normal de la mayor, llevado a la menor (D38).
 *  2. Mayor que 0 y hasta 100. ⛔ El cero no cabe: «apagada» se dice con vacío, para que nadie lea un 0 como «sin medir».
 *  3. Entra al historial de la tabla (`trg_master_data_history`), junto al redondeo y su tope: los tres mueven dinero.
 *
 * ── Nace apagada ─────────────────────────────────────────────────────────────────────────────
 * Vacía, la ficha sigue avisando sin frenar, como hoy (D20). El 0.5 % se pone como dato, con su nombre, después del ensayo.
 *
 * Idempotente. Liviana: una columna que admite vacío, un CHECK y un disparador, sobre una tabla de una fila por tenant.
 *
 * @param { import("knex").Knex } knex
 */

const AJUSTES = 'commercial.pricing_settings';
const COLUMNA = 'min_unit_gap_pct';
const CK = 'pricing_settings_min_unit_gap_ck';
/** Las que dejó `[CPK.1.8.1]` (20261230005057), en su orden. El disparador se vuelve a crear con ellas más la nueva. */
const VIGILADAS_ANTES = ['cola_max_dia', 'escalon_minimo_pct', 'tope_cambio_pct', 'frecuencia_max_anual', 'redondeo_modo', 'manual_lock', 'redondeo_tope_pct'];

async function columnas(knex) {
  const { rows } = await knex.raw(
    `SELECT attname FROM pg_attribute WHERE attrelid = to_regclass(?) AND attnum > 0 AND NOT attisdropped`, [AJUSTES]);
  return new Set(rows.map((r) => r.attname));
}

async function vigilar(knex, lista) {
  await knex.raw(`DROP TRIGGER IF EXISTS trg_master_data_history ON ${AJUSTES}`);
  await knex.raw(`CREATE TRIGGER trg_master_data_history
                    AFTER UPDATE OR DELETE ON ${AJUSTES}
                    FOR EACH ROW EXECUTE FUNCTION analytics.log_master_data_change(${lista.map((c) => `'${c}'`).join(', ')})`);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const hay = await columnas(knex);
  // Sin `id` el historial rechaza cualquier cambio de la tabla; sin el tope, el disparador vigilaría una columna que no existe.
  for (const c of ['id', 'redondeo_tope_pct'])
    if (!hay.has(c)) throw new Error(`[CPK.1.9.1] falta ${AJUSTES}.${c}: se aplica primero 20261230005057_cpk_1_8_1_ficha_unica.js`);

  await knex.raw(`ALTER TABLE ${AJUSTES} ADD COLUMN IF NOT EXISTS ${COLUMNA} numeric(6,3)`);
  await knex.raw(`ALTER TABLE ${AJUSTES} DROP CONSTRAINT IF EXISTS ${CK}`);
  await knex.raw(`ALTER TABLE ${AJUSTES} ADD CONSTRAINT ${CK} CHECK (${COLUMNA} IS NULL OR (${COLUMNA} > 0 AND ${COLUMNA} <= 100))`);
  await knex.raw(`COMMENT ON COLUMN ${AJUSTES}.${COLUMNA} IS
    'Porcentaje, no fracción (0.500 = 0.5 %). El mejor precio de la unidad menor (normal o por volumen, con impuestos) debe quedar al menos esto arriba del precio normal de la unidad mayor llevado a la menor. Vacío = apagado: la ficha avisa y no frena (CPK.1.9.1, D37 y D38).'`);
  await vigilar(knex, [...VIGILADAS_ANTES, COLUMNA]);

  // ── Lo que quedó, dicho en voz alta ──────────────────────────────────────────────────────────
  const { rows: [n] } = await knex.raw(`SELECT count(*)::int AS filas, count(${COLUMNA})::int AS encendidas FROM ${AJUSTES}`);
  console.log(`  [CPK.1.9.1] ${COLUMNA}: filas ${n.filas}; encendidas ${n.encendidas} (esperado 0 la primera vez: nace apagada)`);
  console.log('  [CPK.1.9.1] NO mueve precios ni escribe en Kepler');
};

/** ⛔ Con la regla encendida se niega: una regla vigente no se quita en silencio (ley 5). Se apaga primero. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if ((await columnas(knex)).has(COLUMNA)) {
    const { rows: [n] } = await knex.raw(`SELECT count(${COLUMNA})::int AS encendidas FROM ${AJUSTES}`);
    if (n.encendidas) throw new Error(`[CPK.1.9.1] ${COLUMNA} está encendida en ${n.encendidas} tenant(s): se apaga antes de bajar`);
  }
  await vigilar(knex, VIGILADAS_ANTES);
  await knex.raw(`ALTER TABLE ${AJUSTES} DROP COLUMN IF EXISTS ${COLUMNA}`);
};
