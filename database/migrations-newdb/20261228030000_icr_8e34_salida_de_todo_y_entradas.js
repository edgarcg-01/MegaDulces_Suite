'use strict';
/**
 * `[ICR.8E.34]` — **El ajuste de un 13+13 sale completo y entra con lo contado** (C0).
 *
 * Edgar, 2026-12-28: «se hace un ajuste de salida de todo el inventario, luego lo parcial se agrega como entrada y lo de
 * Prevención de igual forma se da como entrada; y con eso se cierra el inventario».
 *
 *  1. `inventory_counts.adjustment_form` dice con qué forma cerró el folio. `NULL` = como siempre (sólo la diferencia):
 *     un folio ya cerrado no cambia de forma, sus documentos ya salieron.
 *  2. El lote admite la sección `prevencion`, y el renglón sus tres casos y la cantidad que viene del cierre.
 *
 * Los CHECK se AMPLÍAN sobre lo que ya admiten hoy, sin copiar la lista: si otra migración agregó un valor, se queda.
 * Compatible con la API desplegada (no manda nada de esto). Idempotente. No toca renglones.
 *
 * @param { import("knex").Knex } knex
 */
const FOLIO = 'commercial.inventory_counts';
const LOTE = 'commercial.inventory_adjustment_batches';
const RENGLON = 'commercial.inventory_adjustment_batch_lines';
const FORMAS = ['diferencia', 'salida_y_entrada'];
const AMPLIAR = [
  [LOTE, 'ck_iab_seccion', 'seccion', ['prevencion']],
  [RENGLON, 'ck_iabl_caso', 'caso', ['salida_total', 'entrada_del_cierre', 'entrada_de_prevencion']],
  [RENGLON, 'ck_iabl_fuente', 'fuente_cantidad', ['cierre']],
];
const lista = (xs) => xs.map((x) => `'${x}'::text`).join(', ');

/** Los valores que el CHECK admite hoy. Truena si no es la lista simple que esperamos: no se adivina. */
async function valoresDe(knex, tabla, nombre) {
  const { rows } = await knex.raw(`SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conrelid = ?::regclass AND conname = ?`, [tabla, nombre]);
  const m = /^CHECK \(\((\w+) = ANY \(ARRAY\[(.+)\]\)\)\)$/.exec(rows[0]?.d ?? '');
  if (!m) throw new Error(`[ICR.8E.34] no reconozco ${nombre} de ${tabla}: ${rows[0]?.d ?? 'no existe'}. No se tocó.`);
  return m[2].split(',').map((x) => x.trim().replace(/^'(.*)'::text$/, '$1'));
}
async function escribir(knex, tabla, nombre, columna, valores) {
  await knex.raw(`ALTER TABLE ${tabla} DROP CONSTRAINT ${nombre}`);
  await knex.raw(`ALTER TABLE ${tabla} ADD CONSTRAINT ${nombre} CHECK (${columna} = ANY (ARRAY[${lista(valores)}]))`);
}
const hayForma = async (knex) =>
  (await knex.raw(`SELECT 1 FROM information_schema.columns WHERE table_schema = 'commercial' AND table_name = 'inventory_counts' AND column_name = 'adjustment_form'`)).rows.length > 0;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await hayForma(knex))) {
    await knex.raw(`ALTER TABLE ${FOLIO} ADD COLUMN adjustment_form text CONSTRAINT ck_inventory_counts_adjustment_form CHECK (adjustment_form IS NULL OR adjustment_form = ANY (ARRAY[${lista(FORMAS)}]))`);
    await knex.raw(`COMMENT ON COLUMN ${FOLIO}.adjustment_form IS 'ICR.8E.34 - Forma del ajuste a Kepler con que cerro el folio: salida_y_entrada (sale todo, entra lo contado) o diferencia. NULL = diferencia, folios anteriores.'`);
  }
  for (const [tabla, nombre, columna, nuevos] of AMPLIAR) {
    const hoy = await valoresDe(knex, tabla, nombre);
    const faltan = nuevos.filter((x) => !hoy.includes(x));
    if (faltan.length) await escribir(knex, tabla, nombre, columna, [...hoy, ...faltan]);
  }
};

/** Deshace lo propio. ⛔ Con un folio ya cerrado así, NO baja: sus documentos quedarían sin su forma (ley 3). */
exports.down = async function down(knex) {
  if (!(await hayForma(knex))) return;
  const { rows } = await knex.raw(`SELECT count(*)::int AS n FROM ${FOLIO} WHERE adjustment_form = 'salida_y_entrada'`);
  if (rows[0].n > 0) throw new Error(`[ICR.8E.34] hay ${rows[0].n} folio(s) cerrados con salida y entrada: no se deshace.`);
  for (const [tabla, nombre, columna, nuevos] of AMPLIAR)
    await escribir(knex, tabla, nombre, columna, (await valoresDe(knex, tabla, nombre)).filter((x) => !nuevos.includes(x)));
  await knex.raw(`ALTER TABLE ${FOLIO} DROP COLUMN adjustment_form`);
};
