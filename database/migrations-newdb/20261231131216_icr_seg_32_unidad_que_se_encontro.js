'use strict';
/**
 * `[ICR.SEG.32]` — **Lo contado se guarda en la unidad que la persona encontró, aunque Kepler no sepa cuánto trae** (Edgar,
 * 2026-12-31, tercera vez: «siempre debemos agregar que seleccionen las unidades de medida que encuentren»; DS27, anexo §S.8).
 *
 *  1. `qty_parts` en la tabla de recuentos: lo tecleado, parte por parte (`[{unit, quantity, factor, holds}]`), sólo cuando alguna unidad
 *     no está en la ficha de Kepler. `holds` = lo que dijo la persona («el paquete trae 12»); `factor` = nulo hasta que Prevención confirma,
 *     y entonces lleva quién y cuándo.
 *  2. Una parada (`seguimiento_parada`) admite `quantity` nula SÓLO con `qty_factor_source = 'sin_equivalencia'` y sus partes. Es el mismo
 *     criterio que ya usa el recuento del 13+13 (`[ICR.RD13]`): lo que no se sabe convertir queda vacío, nunca en cero ni con un número inventado.
 *  3. El conteo sustituido (`seguimiento_sustituida`, «Volver a contar») admite lo mismo: si no, un conteo con la unidad equivocada no tendría salida.
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-12-31) ───────────────────────────────────────
 *  · De 181 productos por contar en dos sucursales, 106 van por paquete y la ficha no ofrece la pieza; 7 tienen una sola unidad.
 *  · Ninguna parada tiene `quantity` nula, así que los dos candados nuevos aceptan todo lo que hay.
 *
 * Compatible con el código desplegado: agrega una columna vacía (sin reescribir la tabla) y afloja dos CHECK; el código de hoy nunca
 * guarda `sin_equivalencia` en el seguimiento. La tabla es chica: revisar los CHECK toma milisegundos.
 *
 * Idempotente. No borra nada.
 *
 * @param { import("knex").Knex } knex
 */

const RECUENTOS = 'commercial.inventory_count_recounts';
const TAL_CUAL = `(qty_factor_source IS NOT NULL AND qty_factor_source = 'sin_equivalencia')`;

async function check(knex, nombre, expr) {
  await knex.raw(`ALTER TABLE ${RECUENTOS} DROP CONSTRAINT IF EXISTS ${nombre}`);
  await knex.raw(`ALTER TABLE ${RECUENTOS} ADD CONSTRAINT ${nombre} CHECK (${expr})`);
}

const parada = (cantidad) => `list <> 'seguimiento_parada' OR (parent_id IS NOT NULL AND item_id IS NULL AND status = 'hecha'
       AND ${cantidad} AND qty_unit IS NOT NULL AND recounted_by IS NOT NULL AND recounted_at IS NOT NULL)`;
const sustituida = (cantidad) => `list <> 'seguimiento_sustituida' OR (status IS NOT DISTINCT FROM 'cancelada' AND item_id IS NOT NULL
       AND ${cantidad} AND recounted_by IS NOT NULL AND recounted_at IS NOT NULL AND rectified_at IS NULL)`;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('commercial').hasColumn('inventory_count_recounts', 'qty_parts')))
    await knex.raw(`ALTER TABLE ${RECUENTOS} ADD COLUMN qty_parts jsonb`);
  await knex.raw(
    `COMMENT ON COLUMN ${RECUENTOS}.qty_parts IS '[ICR.SEG.32] Lo tecleado, parte por parte, cuando una unidad no esta en la ficha de Kepler: [{unit, quantity, factor, holds, confirmed_by, confirmed_at}]. factor nulo = falta que Prevencion confirme la equivalencia.'`,
  );
  await check(knex, 'ck_inv_recounts_seg_parada', parada(`(quantity IS NOT NULL OR (${TAL_CUAL} AND qty_parts IS NOT NULL AND jsonb_typeof(qty_parts) = 'array'))`));
  await check(knex, 'ck_inv_recounts_seg_sustituida', sustituida(`(quantity IS NOT NULL OR ${TAL_CUAL})`));

  const { rows } = await knex.raw(
    `SELECT count(*)::int AS n FROM pg_constraint WHERE conrelid = ?::regclass
        AND conname IN ('ck_inv_recounts_seg_parada', 'ck_inv_recounts_seg_sustituida') AND pg_get_constraintdef(oid) LIKE '%sin_equivalencia%'`,
    [RECUENTOS],
  );
  if (rows[0].n !== 2) throw new Error('[ICR.SEG.32] los CHECK de la unidad que se encontró no quedaron');
  console.log('[ICR.SEG.32] el seguimiento guarda lo contado en la unidad que se encontró (qty_parts)');
};

/** Deshace los dos candados y la columna. Falla, a propósito, si ya hay un conteo esperando su equivalencia: se perdería. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await check(knex, 'ck_inv_recounts_seg_parada', parada('quantity IS NOT NULL'));
  await check(knex, 'ck_inv_recounts_seg_sustituida', sustituida('quantity IS NOT NULL'));
  await knex.raw(`ALTER TABLE ${RECUENTOS} DROP COLUMN IF EXISTS qty_parts`);
};
