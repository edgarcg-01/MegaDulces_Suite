import type { Knex } from 'knex';

/**
 * `[ICR.Z.PRUEBA]` Las lecturas del MAPA FÍSICO que necesita el folio de prueba por anaqueles: qué
 * anaqueles existen, cuáles eligió la persona y qué productos les asigna el mapa.
 *
 * Viven aquí, y no en `inventory-count.service.ts`, por la misma razón que la cola
 * (`inventory-rack-queue.service.ts`): identificar un ANAQUEL físico (zona + pasillo + rack) va contra
 * `commercial.warehouse_bins`, porque la vista `v_warehouse_racks` calcula la tabla entera antes de
 * filtrar la sucursal. La UBICACIÓN de un producto sigue saliendo de `commercial.v_product_bin_location`,
 * la vista de UB (`[IC.UB1]`); el servicio de conteo no une las tablas a mano.
 *
 * ⚠️ El rótulo `code` y el `DISTINCT ON … ORDER BY` son los de `v_warehouse_racks`: si se toca la
 * vista, se toca esto.
 */

/** Rótulo del rack físico, la MISMA expresión que `v_warehouse_racks`. */
export const ROTULO_DEL_RACK = `(COALESCE(b.zona, '') || COALESCE(b.pasillo, '') || lpad(COALESCE(b.rack::int, 0)::text, 2, '0'))`;

/** Los anaqueles elegidos que sí son racks activos de este almacén, con su rótulo. */
export async function leerRacksElegidos(
  trx: Knex.Transaction,
  warehouseId: string,
  aisleIds: string[],
): Promise<{ id: string; code: string }[]> {
  const { rows } = (await trx.raw(
    `SELECT b.id::text AS id, ${ROTULO_DEL_RACK} AS code
       FROM commercial.warehouse_bins b
      WHERE b.id = ANY(?::uuid[]) AND b.warehouse_id = ? AND b.active = true AND b.rack IS NOT NULL
      ORDER BY b.code`,
    [aisleIds, warehouseId],
  )) as { rows: { id: string; code: string }[] };
  return rows;
}

/** Los productos que el mapa (`v_product_bin_location`) asigna a cualquier nivel de esos racks. */
export async function leerProductosDeLosRacks(trx: Knex.Transaction, aisleIds: string[]): Promise<string[]> {
  const { rows } = (await trx.raw(
    `SELECT DISTINCT v.product_id::text AS product_id
       FROM commercial.warehouse_bins r
       JOIN commercial.v_product_bin_location v
         ON v.warehouse_id = r.warehouse_id
        AND v.zona    IS NOT DISTINCT FROM r.zona
        AND v.pasillo IS NOT DISTINCT FROM r.pasillo
        AND v.rack    IS NOT DISTINCT FROM r.rack
      WHERE r.id = ANY(?::uuid[]) AND v.product_id IS NOT NULL`,
    [aisleIds],
  )) as { rows: { product_id: string }[] };
  return rows.map((r) => r.product_id);
}

/** Un anaquel del mapa que se puede elegir para un folio de prueba. */
export interface FilaAnaquelParaPrueba {
  id: string;
  code: string;
  name: string;
  zona: string | null;
  walk_sequence: number | null;
  niveles: number | string;
  productos: number | string;
  /** `[ICR.FL.M5]` Todos sus niveles activos son de bodega: lo único que se cuenta antes del corte. */
  bodega: boolean;
}

/** Los racks activos del almacén, con sus niveles y cuántos productos les asigna el mapa, en orden de recorrido. */
export async function leerAnaquelesParaPrueba(trx: Knex.Transaction, warehouseId: string): Promise<FilaAnaquelParaPrueba[]> {
  const { rows } = (await trx.raw(
    `WITH bins AS (
       SELECT b.id, b.warehouse_id, b.zona, b.pasillo, b.rack, b.nivel, b.code, b.pick_sequence, b.inventory_class
         FROM commercial.warehouse_bins b
        WHERE b.warehouse_id = ? AND b.active = true AND b.rack IS NOT NULL
     ),
     racks AS (
       SELECT DISTINCT ON (b.warehouse_id, b.zona, b.pasillo, b.rack) b.id, b.zona, b.pasillo, b.rack,
              ${ROTULO_DEL_RACK} AS code,
              ((CASE b.zona WHEN 'T' THEN 'Tienda' WHEN 'B' THEN 'Bodega' ELSE COALESCE(b.zona, 'Sin zona') END) || ' - Pasillo ' || COALESCE(b.pasillo, '') || ' - Rack ' || COALESCE(b.rack::text, '')) AS name
         FROM bins b
        ORDER BY b.warehouse_id, b.zona, b.pasillo, b.rack, b.nivel NULLS LAST, b.code
     )
     SELECT r.id::text AS id, r.code, r.name, r.zona,
            (SELECT min(x.pick_sequence) FROM bins x
              WHERE x.zona IS NOT DISTINCT FROM r.zona AND x.pasillo IS NOT DISTINCT FROM r.pasillo
                AND x.rack IS NOT DISTINCT FROM r.rack)::int AS walk_sequence,
            (SELECT count(*) FROM bins x
              WHERE x.zona IS NOT DISTINCT FROM r.zona AND x.pasillo IS NOT DISTINCT FROM r.pasillo
                AND x.rack IS NOT DISTINCT FROM r.rack)::int AS niveles,
            (SELECT bool_and(x.inventory_class IS NOT DISTINCT FROM 'bodega') FROM bins x
              WHERE x.zona IS NOT DISTINCT FROM r.zona AND x.pasillo IS NOT DISTINCT FROM r.pasillo
                AND x.rack IS NOT DISTINCT FROM r.rack) AS bodega,
            (SELECT count(DISTINCT v.product_id) FROM commercial.v_product_bin_location v
              WHERE v.warehouse_id = ? AND v.zona IS NOT DISTINCT FROM r.zona
                AND v.pasillo IS NOT DISTINCT FROM r.pasillo AND v.rack IS NOT DISTINCT FROM r.rack)::int AS productos
       FROM racks r
      ORDER BY walk_sequence NULLS LAST, r.code`,
    [warehouseId, warehouseId],
  )) as { rows: FilaAnaquelParaPrueba[] };
  return rows;
}

/**
 * ⭐⭐ `[ICR.Z1.24]` **En cuadre a cero, la vuelta termina cuando se cierran los ANAQUELES, no cuando
 * cada producto tiene número.** Edgar, prueba de campo 2-dic: *«no deja pasar al paso 2 … no podemos
 * pedir que falta contar producto porque nuestro inventario se supone es a cuadre a cero»*. Lo que
 * nadie encontró pasa a cero (con su recuento en la compuerta), así que «faltan N productos por
 * contar» es un bloqueo falso; el universo es el mapa (las filas de la cola, sin el montón).
 *
 * Devuelve cuántos anaqueles tiene el folio y cuáles NO están cerrados (`done`) en `pass`.
 */
export async function anaquelesSinCerrar(
  trx: Knex.Transaction,
  countId: string,
  pass: number,
): Promise<{ total: number; abiertos: string[] }> {
  const { rows } = (await trx.raw(
    `WITH u AS (SELECT DISTINCT aisle_id FROM commercial.inventory_count_rack_state
                 WHERE count_id = ? AND aisle_id IS NOT NULL)
     SELECT u.aisle_id, ${ROTULO_DEL_RACK} AS codigo,
            (s.status IS NOT DISTINCT FROM 'done') AS cerrado
       FROM u
       LEFT JOIN commercial.inventory_count_rack_state s
              ON s.count_id = ? AND s.aisle_id = u.aisle_id AND s.pass = ?
       LEFT JOIN commercial.warehouse_bins b ON b.id = u.aisle_id
      ORDER BY 2`,
    [countId, countId, pass],
  )) as { rows: { aisle_id: string; codigo: string | null; cerrado: boolean }[] };
  return {
    total: rows.length,
    abiertos: rows.filter((r) => !r.cerrado).map((r) => r.codigo || 'anaquel sin rótulo'),
  };
}
