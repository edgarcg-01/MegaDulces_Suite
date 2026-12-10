'use strict';
/**
 * `[ICR.SEG.0.1]` — **La clase con la que el cierre del 13+13 decidió cada producto, en su propia columna**, y lo
 * contado según el modelo. Es la base del seguimiento después del inventario (anexo de Prevención): la lista que la
 * sucursal busca o recuenta sale de la clase, y hoy la clase sólo vive dentro del texto de `notes`.
 *
 * ── Lo medido antes (sólo lectura contra pg-prod, 2026-12-09) ───────────────────────────────
 *  · El único folio cerrado con el cierre del 13+13 (INV-2026-00027) tiene 3,198 renglones con la marca
 *    `[13+13 · <clase>]` en `notes` y 89 sin marca (E0 y X: el cierre no les escribe nota). Ningún renglón trae dos
 *    marcas, así que la clase se recupera sin ambigüedad.
 *  · Lo contado según el modelo (`LecturaDelModelo.contado`) NO se guarda en ningún lado para lo que no se ajustó: el
 *    renglón sólo conserva `count_1`, que es la casilla de la captura. Por eso `close_counted_qty` nace vacía para el
 *    folio que ya cerró (no se rellena con una aproximación) y la llena el cierre desde hoy; la vista del seguimiento
 *    dice de dónde sale cada número (`counted_source`).
 *  · `commercial.inventory_count_items` tiene RLS forzado y ningún disparador: el relleno corre como dueño de la
 *    tabla y se imprime cuántos renglones tocó, para que un cero no pase por «hecho».
 *
 * ⛔ Nullables, a propósito: la API desplegada no las manda, y una migración empujada se aplica antes de que llegue
 *    el código nuevo.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const TABLA = 'commercial.inventory_count_items';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  const [esquema, tabla] = TABLA.split('.');
  if (!(await knex.schema.withSchema(esquema).hasColumn(tabla, 'close_class'))) {
    await knex.raw(`ALTER TABLE ${TABLA} ADD COLUMN close_class varchar(4)`);
  }
  if (!(await knex.schema.withSchema(esquema).hasColumn(tabla, 'close_counted_qty'))) {
    await knex.raw(`ALTER TABLE ${TABLA} ADD COLUMN close_counted_qty numeric(14,3)`);
  }
  await knex.raw(`COMMENT ON COLUMN ${TABLA}.close_class IS
    'ICR.SEG.0.1 - Clase con la que el cierre del 13+13 decidio el producto (A1, B, A2, U, C0, C1, C2, CX, D, DV, E1, E0, N, X, K; ver cierre-con-ajuste.ts). NULL = el folio no se cerro con ese cierre.'`);
  await knex.raw(`COMMENT ON COLUMN ${TABLA}.close_counted_qty IS
    'ICR.SEG.0.1 - Lo contado segun el modelo del 13+13 al cierre, en la unidad base. NULL en los folios cerrados antes de esta columna: no se reconstruye.'`);

  // El relleno: sólo la clase, que está escrita en la nota por el propio cierre.
  const r = await knex.raw(`
    UPDATE ${TABLA}
       SET close_class = substring(notes FROM '\\[13\\+13 · ([A-Z0-9]+)\\]')
     WHERE close_class IS NULL
       AND notes ~ '\\[13\\+13 · [A-Z0-9]+\\]'`);
  console.log(`[ICR.SEG.0.1] close_class rellenada desde la nota en ${r.rowCount} renglones.`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`ALTER TABLE ${TABLA} DROP COLUMN IF EXISTS close_counted_qty`);
  await knex.raw(`ALTER TABLE ${TABLA} DROP COLUMN IF EXISTS close_class`);
};
