'use strict';
/**
 * `[ICR.Z.PROMOS]` — Inventario total de Yurécuaro (INV-2026-00023, 2-dic): las PROMOCIONES con existencia
 * en Kepler entran al folio. Edgar, en piso: «las promociones no están pasando con sku 00224 / 00198».
 *
 * La siembra de un folio total aparta la línea 341 «PROMOCIONES MKT» (decisión del PM 2-dic: códigos
 * virtuales que el cuadre a cero mandaría a cero). Medido en prod (sólo lectura): de 260 promociones de la
 * sucursal 04, **30 tienen existencia en el libro** (358 piezas, todas positivas) y la mayoría tienen
 * ubicación en el mapa (TB13/TB14 nivel 6): son paquetes armados que SÍ están en el anaquel. Sin renglón en
 * el folio el teléfono no las reconoce y el conteo no las puede anotar.
 *
 * Se insertan como la siembra (`openCount`): teórico = el libro (`analytics.v_inventory_count_book`, sin piso),
 * factor y fuente de unidad del libro, `pending`. Sólo para ESTE folio y sólo lo que falta (idempotente).
 * ⚠️ Sólo datos: se aplica con `aplicar-migracion.sh`. El `down` borra sólo los renglones que puso y que
 * todavía NADIE contó (los contados se quedan: borrarlos perdería capturas).
 *
 * @param { import("knex").Knex } knex
 */
const TAG = '[icr_promociones_con_existencia_al_folio_yurecuaro]';
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const FOLIO = '424fa6f2-8b9f-427c-9dac-72b11037439d';
const ALMACEN = 'f2fe6a0b-cec3-42bb-8535-443516470fea';
const MARCA = 'Promoción con existencia agregada al folio (migración 20261202174523)';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  const f = (await knex.raw(`SELECT folio, status FROM commercial.inventory_counts WHERE id = ?`, [FOLIO])).rows?.[0];
  if (!f || !['counting', 'review'].includes(f.status)) {
    console.log(`  ${TAG} folio ${f ? `${f.folio} en ${f.status}` : 'no encontrado'}: no se toca.`);
    return;
  }
  const r = await knex.raw(
    `INSERT INTO commercial.inventory_count_items
       (tenant_id, count_id, product_id, aisle_id, location, expected_qty, status, unit_label, unit_factor, unit_source, notes)
     SELECT ?::uuid, ?::uuid, p.id, NULL::uuid, NULL::text, b.qty_stock_units, 'pending', NULL,
            NULLIF(b.display_box_factor, 0), b.unit_source, ?
       FROM kepler_ods.kdii k
       JOIN public.products p ON p.sku = btrim(k.c1)
       JOIN analytics.v_inventory_count_book b ON b.product_id = p.id AND b.warehouse_id = ?::uuid
      WHERE btrim(k.sucursal) = '04' AND btrim(k.c3) = '341' AND b.qty_stock_units <> 0
        AND NOT EXISTS (SELECT 1 FROM commercial.inventory_count_items i WHERE i.count_id = ?::uuid AND i.product_id = p.id)
     RETURNING product_id`,
    [TENANT, FOLIO, MARCA, ALMACEN, FOLIO],
  );
  console.log(`  ${TAG} ${f.folio}: ${r.rows?.length ?? 0} promoción(es) con existencia agregadas al folio.`);
};

/** Deshace lo que puso el `up` y que nadie ha contado. */
exports.down = async function down(knex) {
  const r = await knex.raw(
    `DELETE FROM commercial.inventory_count_items
      WHERE count_id = ? AND notes = ? AND count_1 IS NULL AND count_2 IS NULL AND count_3 IS NULL`,
    [FOLIO, MARCA],
  );
  console.log(`  ${TAG} down: ${r.rowCount ?? 0} renglón(es) borrados.`);
};
