'use strict';
/**
 * `[ICR.Z.PRUEBA]` — **El folio de prueba por anaqueles** (inventario TOTAL acotado a 1–3 anaqueles).
 *
 * Para ensayar el proceso completo (corte, conteo, segunda vuelta, compuerta, acta, cierre y
 * documentos de ajuste) en una sucursal sin contar toda la tienda. Dos columnas en
 * `commercial.inventory_counts`:
 *
 *  · `es_prueba` boolean **NOT NULL DEFAULT false**. La marca: un folio de prueba NO se exporta a
 *    Kepler (409 FOLIO_DE_PRUEBA) y sus lotes y su informe salen rotulados «PRUEBA». Con
 *    `DEFAULT false`, los caminos que ya insertan en la tabla (regla 14: `openCount` y los
 *    arneses de prueba; `openCycleCount` pasa por `openCount`) no mandan la columna y no se
 *    rompen: los folios existentes y los que se abran sin ella son folios reales.
 *  · `test_aisle_ids` uuid[] NULL: los anaqueles elegidos (ids de `commercial.v_warehouse_racks`,
 *    o sea la ubicación de menor nivel de cada rack). De aquí salen el universo de productos, la
 *    cola y la condición 1 de la compuerta. NULL en todo folio que no es de prueba.
 *
 * Un CHECK amarra las dos: un folio con anaqueles es de prueba y uno de prueba trae anaqueles.
 *
 * Idempotente (`hasColumn` / `pg_constraint`). Hereda RLS de la tabla (ya FORZADO).
 *
 * @param { import("knex").Knex } knex
 */

const T = 'inventory_counts';
const CK = 'inventory_counts_prueba_con_anaqueles';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  // Un SchemaBuilder NUEVO por llamada (reusar uno acumula sus sentencias).
  const s = () => knex.schema.withSchema('commercial');

  if (!(await s().hasColumn(T, 'es_prueba'))) {
    await s().alterTable(T, (t) => {
      t.boolean('es_prueba').notNullable().defaultTo(false);
    });
    await knex.raw(`COMMENT ON COLUMN commercial.inventory_counts.es_prueba IS
      '[ICR.Z.PRUEBA] Folio de prueba por anaqueles: inventario total acotado a 1-3 anaqueles para ensayar el proceso. Sus lotes N-A-30/N-D-30 NO se exportan a Kepler.'`);
  }

  if (!(await s().hasColumn(T, 'test_aisle_ids'))) {
    await s().alterTable(T, (t) => {
      t.specificType('test_aisle_ids', 'uuid[]').nullable();
    });
    await knex.raw(`COMMENT ON COLUMN commercial.inventory_counts.test_aisle_ids IS
      '[ICR.Z.PRUEBA] Anaqueles del folio de prueba (ids de v_warehouse_racks). NULL en un folio real.'`);
  }

  const { rows } = await knex.raw(
    `SELECT 1 FROM pg_constraint WHERE conname = ? AND conrelid = 'commercial.inventory_counts'::regclass`,
    [CK],
  );
  if (!rows.length) {
    await knex.raw(`ALTER TABLE commercial.inventory_counts ADD CONSTRAINT ${CK}
      CHECK ((es_prueba AND test_aisle_ids IS NOT NULL AND cardinality(test_aisle_ids) BETWEEN 1 AND 3)
          OR (NOT es_prueba AND test_aisle_ids IS NULL))`);
  }
};

/** Deshace EXACTAMENTE lo que hizo el `up`: el CHECK y las dos columnas son nuevos. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const s = () => knex.schema.withSchema('commercial');
  await knex.raw(`ALTER TABLE commercial.inventory_counts DROP CONSTRAINT IF EXISTS ${CK}`);
  if (await s().hasColumn(T, 'test_aisle_ids')) await s().alterTable(T, (t) => t.dropColumn('test_aisle_ids'));
  if (await s().hasColumn(T, 'es_prueba')) await s().alterTable(T, (t) => t.dropColumn('es_prueba'));
};
