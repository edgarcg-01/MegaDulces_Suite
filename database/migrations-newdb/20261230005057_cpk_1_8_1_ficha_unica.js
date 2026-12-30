'use strict';
/**
 * `[CPK.1.8.1]` — **La ficha única (markup, precio y volumen en una propuesta) y la regla que redondea los precios.**
 * Plan: `docs/IMPLEMENTACION/FASES/FASE_CPK_COSTOS_Y_PRECIOS_EN_KEPLER.md` §4.18. Edgar validó D22–D27 el 2026-12-30 en
 * la tarjeta de decisiones. **No escribe en Kepler**: se captura a mano, como lo demás de R1.
 *
 * ── Qué cambia ───────────────────────────────────────────────────────────────────────────────
 *  1. `ppc_kind_ck` admite `price_sheet`. Los cinco tipos de antes siguen: lo guardado se lee y se cierra igual; quien
 *     deja de aceptar propuestas nuevas de `markup`, `price` y `volume` es la API ([CPK.1.8.3]), no la base.
 *  2. `commercial.pricing_settings` admite el modo `50_arriba`: sube al siguiente .00 o .50, nunca baja. El `50` que ya
 *     existe va al MÁS CERCANO y puede bajar el precio: no se toca, lo usa la prueba comparativa.
 *  3. `redondeo_tope_pct`: si redondear sube el precio más de este porcentaje, se deja el precio exacto (D24). El modo
 *     que sube no se puede guardar sin su tope.
 *  4. El tope entra al historial de `pricing_settings` (`trg_master_data_history`), junto al modo: los dos mueven dinero.
 *  5. `id` en `pricing_settings`, siempre igual a `tenant_id`. ⚠️ Arregla un defecto de origen: el historial guarda la llave
 *     `id` de la fila y no la admite vacía; esta tabla, cuya llave es el tenant, no la tenía, así que CUALQUIER cambio de
 *     una de sus reglas tronaba (23502). No se había notado porque ninguna pantalla las cambia. Se arregla aquí y no en
 *     `analytics.log_master_data_change()`, que comparten Caja y el libro contable.
 *
 * ── Nace apagada ─────────────────────────────────────────────────────────────────────────────
 * Aquí NO se enciende la regla: `redondeo_modo` se queda como está (vacío). Sin modo, la Suite calcula los niveles y no
 * redondea. El valor que validó Edgar (`50_arriba`, 2 %) se pone como dato, con su nombre, cuando la pantalla esté lista.
 *
 * La segunda firma (D4, D19) no necesita nada: `ppc_no_autoaprobacion_ck` sólo exceptúa `supplier_cost`.
 *
 * Idempotente. Liviana: tres CHECK, dos columnas y un disparador; `id` reescribe la tabla, que tiene una fila por tenant.
 *
 * @param { import("knex").Knex } knex
 */

const CAMBIO = 'commercial.product_price_changes';
const AJUSTES = 'commercial.pricing_settings';
const TIPOS_ANTES = ['supplier_cost', 'markup', 'price', 'branch_cost', 'volume'];
const TIPOS = [...TIPOS_ANTES, 'price_sheet'];
const MODOS_ANTES = ['00', '50', '90', '99'];
const MODO = '50_arriba';
/** Las de `[PR.E0b]` (20260929170000), en su orden. El disparador se vuelve a crear con ellas más el tope. */
const VIGILADAS_ANTES = ['cola_max_dia', 'escalon_minimo_pct', 'tope_cambio_pct', 'frecuencia_max_anual', 'redondeo_modo', 'manual_lock'];

const lista = (xs) => xs.map((x) => `'${x}'`).join(', ');

async function check(knex, tabla, nombre, expr) {
  await knex.raw(`ALTER TABLE ${tabla} DROP CONSTRAINT IF EXISTS ${nombre}`);
  if (expr) await knex.raw(`ALTER TABLE ${tabla} ADD CONSTRAINT ${nombre} CHECK (${expr})`);
}

async function vigilar(knex, columnas) {
  const { rows: [f] } = await knex.raw(`SELECT to_regprocedure('analytics.log_master_data_change()') AS r`);
  if (!f.r) throw new Error('[CPK.1.8.1] falta analytics.log_master_data_change (20260907130000): la regla cambiaría sin dejar rastro');
  await knex.raw(`DROP TRIGGER IF EXISTS trg_master_data_history ON ${AJUSTES}`);
  await knex.raw(`CREATE TRIGGER trg_master_data_history
                    AFTER UPDATE OR DELETE ON ${AJUSTES}
                    FOR EACH ROW EXECUTE FUNCTION analytics.log_master_data_change(${lista(columnas)})`);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  for (const [t, m] of [[CAMBIO, '20261220214656_cpk_1_1_propuesta_de_costo_y_precio.js'], [AJUSTES, '20260929170000_commercial_margin_targets.js']]) {
    const { rows: [r] } = await knex.raw(`SELECT to_regclass(?) AS r`, [t]);
    if (!r.r) throw new Error(`[CPK.1.8.1] falta ${t}: se aplica primero ${m}`);
  }

  // ── 1 · El tipo ──────────────────────────────────────────────────────────────────────────────
  await check(knex, CAMBIO, 'ppc_kind_ck', `kind IN (${lista(TIPOS)})`);
  const { rows: [d4] } = await knex.raw(
    `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid = ?::regclass AND conname = 'ppc_no_autoaprobacion_ck'`, [CAMBIO]);
  if (!d4) throw new Error('[CPK.1.8.1] falta ppc_no_autoaprobacion_ck ([CPK.1.3]): sin él, quien propone podría aprobar');
  if (d4.def.includes('price_sheet')) throw new Error('[CPK.1.8.1] ppc_no_autoaprobacion_ck exceptúa a price_sheet: contradice D4 y D19');

  // ── 2 · La regla de redondeo ─────────────────────────────────────────────────────────────────
  await knex.raw(`ALTER TABLE ${AJUSTES} ADD COLUMN IF NOT EXISTS redondeo_tope_pct numeric(6,3)`);
  await check(knex, AJUSTES, 'pricing_settings_redondeo_valido',
    `redondeo_modo IS NULL OR redondeo_modo IN (${lista([...MODOS_ANTES, MODO])})`);
  await check(knex, AJUSTES, 'pricing_settings_redondeo_tope_ck',
    `(redondeo_tope_pct IS NULL OR (redondeo_tope_pct > 0 AND redondeo_tope_pct <= 100))
     AND (redondeo_modo IS DISTINCT FROM '${MODO}' OR redondeo_tope_pct IS NOT NULL)`);
  await knex.raw(`COMMENT ON COLUMN ${AJUSTES}.redondeo_modo IS
    'Cómo se redondea un precio sugerido, con impuestos. Vacío = no se redondea. 50_arriba (CPK.1.8.1) sube al siguiente .00 o .50 y nunca baja; pide redondeo_tope_pct. 00, 50, 90 y 99 son los de fn_precio_aterriza: 50 va al más cercano y puede bajar.'`);
  await knex.raw(`COMMENT ON COLUMN ${AJUSTES}.redondeo_tope_pct IS
    'Porcentaje, no fracción (2.000 = 2 %). Si redondear sube el precio exacto más que esto, se deja el exacto (CPK.1.8.1, D24).'`);
  await knex.raw(`ALTER TABLE ${AJUSTES} ADD COLUMN IF NOT EXISTS id uuid GENERATED ALWAYS AS (tenant_id) STORED`);
  await knex.raw(`COMMENT ON COLUMN ${AJUSTES}.id IS
    'Siempre igual a tenant_id. Existe para analytics.master_data_history, que guarda la llave id de la fila (CPK.1.8.1).'`);
  await vigilar(knex, [...VIGILADAS_ANTES, 'redondeo_tope_pct']);

  // ── Lo que quedó, dicho en voz alta ──────────────────────────────────────────────────────────
  const { rows: [n] } = await knex.raw(
    `SELECT count(*)::int AS filas, count(redondeo_modo)::int AS con_modo FROM ${AJUSTES}`);
  console.log(`  [CPK.1.8.1] ppc_kind_ck: ${TIPOS.join(', ')}`);
  console.log(`  [CPK.1.8.1] redondeo: existe ${MODO}, que pide tope. Filas: ${n.filas}; con modo puesto: ${n.con_modo} (esperado 0: nace apagada)`);
  console.log('  [CPK.1.8.1] price_sheet pide siempre segunda firma. NO escribe en Kepler');
};

/**
 * Deshace EXACTAMENTE lo que hizo el `up`. ⛔ Con una ficha única guardada, o con la regla encendida, falla a propósito
 * y no deja nada a medias: lo asentado no se borra (ley 3) y una regla vigente no se quita en silencio.
 */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await check(knex, CAMBIO, 'ppc_kind_ck', `kind IN (${lista(TIPOS_ANTES)})`);
  await check(knex, AJUSTES, 'pricing_settings_redondeo_valido',
    `redondeo_modo IS NULL OR redondeo_modo IN (${lista(MODOS_ANTES)})`);
  await check(knex, AJUSTES, 'pricing_settings_redondeo_tope_ck', null);
  await vigilar(knex, VIGILADAS_ANTES);
  await knex.raw(`ALTER TABLE ${AJUSTES} DROP COLUMN IF EXISTS redondeo_tope_pct, DROP COLUMN IF EXISTS id`);
  await knex.raw(`COMMENT ON COLUMN ${AJUSTES}.redondeo_modo IS NULL`);
};
