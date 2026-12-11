'use strict';
/**
 * `[ICR.R1.1b]` — **Un recuento dice en qué unidad se contó**: `qty_unit`, `qty_factor` y `qty_factor_source` en
 * `commercial.inventory_count_recounts`, las mismas tres columnas del contrato `QuantityUnitStamp`
 * (`libs/contracts/src/http/quantity-unit.contract.ts`, `QTY_UNIT_COLUMNS`).
 *
 * ── Lo medido antes (sólo lectura contra pg-prod, 2026-12-10) ───────────────────────────────
 *  · 649 recuentos hechos traen `quantity` (dirigido 245, muestra 189, barrido_hallazgo 102, tercer_conteo 37,
 *    búsqueda 29, recuento_completo 18) y NINGUNO dice su unidad: la tabla no tenía dónde.
 *  · El dueño de la tabla es `postgres`; la tabla no tiene disparadores.
 *
 * ⛔ Las tres admiten NULL y NO llevan default: una fila vieja se queda sin unidad («no se registró»), nunca
 * «pieza» (el contrato lo prohíbe: «pieza» no es sinónimo de «no sé»). Tampoco llevan un CHECK por lista: la
 * captura del seguimiento (`[ICR.SEG]`, sesión 74) va a reusar estas mismas columnas.
 *
 * Aditiva: la API desplegada no las escribe ni las lee, así que no rompe nada antes del código que las usa.
 * Idempotente: `hasColumn` antes de cada `ADD COLUMN`.
 *
 * @param { import("knex").Knex } knex
 */

const TABLA = 'inventory_count_recounts';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  // Un builder NUEVO por consulta: reusar el mismo acumula sentencias y el segundo hasColumn contesta mal.
  const tiene = (c) => knex.schema.withSchema('commercial').hasColumn(TABLA, c);
  const agregadas = [];
  if (!(await tiene('qty_unit'))) {
    await knex.raw(`ALTER TABLE commercial.${TABLA} ADD COLUMN qty_unit text`);
    agregadas.push('qty_unit');
  }
  if (!(await tiene('qty_factor'))) {
    await knex.raw(`ALTER TABLE commercial.${TABLA} ADD COLUMN qty_factor numeric`);
    agregadas.push('qty_factor');
  }
  if (!(await tiene('qty_factor_source'))) {
    await knex.raw(`ALTER TABLE commercial.${TABLA} ADD COLUMN qty_factor_source text`);
    agregadas.push('qty_factor_source');
  }
  await knex.raw(`
    COMMENT ON COLUMN commercial.${TABLA}.qty_unit IS
      '[ICR.R1.1b] En qué unidad se contó el recuento, en el rótulo de Kepler. NULL = no se declaró (histórico).';
    COMMENT ON COLUMN commercial.${TABLA}.qty_factor IS
      '[ICR.R1.1b] Factor aplicado: quantity = lo tecleado × qty_factor. NULL = no hubo conversión declarada.';
    COMMENT ON COLUMN commercial.${TABLA}.qty_factor_source IS
      '[ICR.R1.1b] De dónde salió el factor (el origen de resolverFactorVerificado). NULL = no se registró.';`);
  console.log(`[ICR.R1.1b] commercial.${TABLA}: ${agregadas.length ? `agregadas ${agregadas.join(', ')}` : 'ya tenía las tres columnas'}.`);
};

/**
 * Quita las tres columnas. Sólo para deshacer en una base de prueba: en prod, una vez que el código las escribe,
 * bajarlas borra la unidad de los recuentos hechos.
 *
 * @param { import("knex").Knex } knex
 */
exports.down = async function down(knex) {
  await knex.raw(`ALTER TABLE commercial.${TABLA} DROP COLUMN IF EXISTS qty_factor_source, DROP COLUMN IF EXISTS qty_factor, DROP COLUMN IF EXISTS qty_unit`);
};
