'use strict';
/**
 * `[PQ.197]` DT31 — **El renglón del traspaso guarda la unidad en que se levantó.**
 *
 * ── Qué estaba roto, medido en prod el 2026-12-16 (sólo lectura) ────────────────────────────
 *
 * Una sucursal pide «40 cajas» y en Kepler sale «40 × piezas por caja» en la unidad suelta, porque el
 * renglón de la requisición sólo guarda CAJAS (`final_qty`) y no dice en qué se pidió. El surtidor lee
 * paquetes donde se pidieron cajas.
 *
 * | | |
 * |---|---:|
 * | renglones escritos por la Suite que son cajas completas | **393** en 46 pedidos |
 * | de ésos, escritos en la unidad suelta | **389** (los otros 4 los pasó a caja una persona en Kepler) |
 * | con la caja rotulada en la ficha de la sucursal que surte | **225 de 225** medibles |
 *
 * Decisión (Francisco, 2026-12-16; firmada por Edgar): **se escribe en la unidad en que se levantó**,
 * aunque 24 paquetes completen una caja. Para eso hay que guardarla: hoy no se puede deducir.
 *
 * ── Qué agrega ──────────────────────────────────────────────────────────────────────────────
 *
 * Tres columnas que viajan juntas: `order_qty` (cuánto se tecleó), `order_uom` (en qué, con el rótulo
 * de Kepler: CJA, PAQ, KG) y `order_uom_factor` (cuántas unidades base trae una). El CHECK exige las
 * tres o ninguna: una cantidad sin su unidad es justo el defecto que esto quita (ley 2).
 *
 * ⛔ El CHECK va con `IS NOT NULL` escrito: `NULL > 0` da NULL y un CHECK deja pasar el NULL.
 *
 * ── Qué NO hace, y se declara ───────────────────────────────────────────────────────────────
 *
 * ⚠️ `final_qty` sigue en CAJAS y sigue mandando para el costo, el importe y el motor: no cambia.
 * ⚠️ Nace NULLABLE y sin backfill. De un renglón viejo no se sabe en qué se pidió, e inferirlo sería
 *    inventarlo. NULL = anterior a esta migración; ese renglón sale a Kepler como antes (unidad base).
 * ⚠️ La compra a proveedor la deja en NULL: su forma en Kepler no cambia (`[PQ.112.7]`).
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const COLUMNAS = ['order_qty', 'order_uom', 'order_uom_factor'];

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  const tiene = {};
  for (const c of COLUMNAS) {
    tiene[c] = await knex.schema.withSchema('commercial').hasColumn('purchase_requisition_lines', c);
  }
  if (COLUMNAS.some((c) => !tiene[c])) {
    await knex.schema.withSchema('commercial').alterTable('purchase_requisition_lines', (t) => {
      if (!tiene.order_qty) t.decimal('order_qty', 14, 3);
      if (!tiene.order_uom) t.string('order_uom', 12);
      if (!tiene.order_uom_factor) t.decimal('order_uom_factor', 14, 4);
    });
  }

  await knex.raw(`ALTER TABLE commercial.purchase_requisition_lines
                    DROP CONSTRAINT IF EXISTS chk_purch_req_lines_order_uom`);
  await knex.raw(`
    ALTER TABLE commercial.purchase_requisition_lines
      ADD CONSTRAINT chk_purch_req_lines_order_uom CHECK (
        (order_qty IS NULL AND order_uom IS NULL AND order_uom_factor IS NULL)
        OR (order_qty IS NOT NULL AND order_uom IS NOT NULL AND order_uom_factor IS NOT NULL
            AND order_qty > 0 AND btrim(order_uom) <> '' AND order_uom_factor > 0))`);

  await knex.raw(`
    COMMENT ON COLUMN commercial.purchase_requisition_lines.order_qty IS
      'PQ.197 - cuanto tecleo la persona, en order_uom. NO es final_qty, que va en cajas y sigue '
      'mandando para costo e importe. NULL = renglon anterior a 2026-12-17 o compra a proveedor.'`);
  await knex.raw(`
    COMMENT ON COLUMN commercial.purchase_requisition_lines.order_uom IS
      'PQ.197 - la unidad en que se levanto el renglon, con el rotulo de Kepler (CJA, PAQ, KG). Es la '
      'que se escribe en el pedido de traspaso (U-D-40, kdm2.c55).'`);
  await knex.raw(`
    COMMENT ON COLUMN commercial.purchase_requisition_lines.order_uom_factor IS
      'PQ.197 - cuantas unidades base trae una order_uom. order_qty x order_uom_factor es la cantidad '
      'en unidad base (kdm2.c9).'`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`ALTER TABLE commercial.purchase_requisition_lines
                    DROP CONSTRAINT IF EXISTS chk_purch_req_lines_order_uom`);
  for (const c of COLUMNAS) {
    const tiene = await knex.schema.withSchema('commercial').hasColumn('purchase_requisition_lines', c);
    if (tiene) {
      await knex.schema.withSchema('commercial').alterTable('purchase_requisition_lines', (t) => t.dropColumn(c));
    }
  }
};
