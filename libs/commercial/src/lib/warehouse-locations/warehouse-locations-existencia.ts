import type { Knex } from 'knex';

/**
 * `[UB.VN.3]` La existencia de unos productos en un almacén, de la vista derivada del ODS.
 *
 * Vive aparte porque **dos actos la necesitan** y la ley 9 pide una sola pieza por acto: la
 * revisión del mapa (`WarehouseMapReviewService`) y el cambio de estado de una ubicación
 * (`WarehouseLocationsEstadoService`). Antes era un método privado de la primera, y el segundo
 * la habría copiado.
 *
 * ⛔ **Lanza si no se puede leer; quien llama NO lo trata como cero** (ADR-056). Un timeout de la
 * vista del ERP significa «no sé», no «está vacío», y la diferencia es si se borra un lugar que
 * tiene mercancía.
 */
export async function existenciaDeProductos(
  trx: Knex,
  warehouseId: string,
  productIds: string[],
): Promise<Map<string, number>> {
  if (!productIds.length) return new Map();
  const rows = await trx.transaction(async (sp) => {
    await sp.raw(`SET LOCAL statement_timeout = '10s'`);
    return (
      await sp.raw(
        `SELECT product_id, sum(qty_stock_units)::float8 AS q
           FROM analytics.v_erp_stock_on_hand
          WHERE warehouse_id = ? AND product_id = ANY(?::uuid[])
          GROUP BY product_id`,
        [warehouseId, productIds],
      )
    ).rows as Array<{ product_id: string; q: number }>;
  });
  return new Map(rows.map((r) => [r.product_id, Number(r.q) || 0]));
}
