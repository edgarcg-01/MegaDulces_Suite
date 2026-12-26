import type { Knex } from 'knex';

/**
 * `[PQ.87]` Unidades base por caja, por ALMACÉN (`mv_warehouse_box_factor`): el mismo factor que usan la mesa y el
 * envío a Kepler. La llave del mapa es `almacén|producto`. Salió de `commercial-replenishment.service.ts` para que
 * `[PQ.203]` no lo repitiera.
 */
export async function factoresDeCaja(
  trx: Knex | Knex.Transaction, tenantId: string, pares: ReadonlyArray<{ warehouse_id: string; product_id: string }>,
): Promise<Map<string, number>> {
  if (!pares.length) return new Map();
  const src = (await trx.raw("SELECT to_regclass('analytics.mv_warehouse_box_factor') AS a")).rows?.[0]?.a
    ? 'analytics.mv_warehouse_box_factor' : 'analytics.v_warehouse_box_factor';
  const filas = await trx(src).where({ tenant_id: tenantId })
    .whereIn('product_id', [...new Set(pares.map((x) => x.product_id))])
    .whereIn('warehouse_id', [...new Set(pares.map((x) => x.warehouse_id))])
    .select('warehouse_id', 'product_id', 'box_factor') as Array<{ warehouse_id: string; product_id: string; box_factor: string | number | null }>;
  return new Map(filas.map((f) => [`${f.warehouse_id}|${f.product_id}`, Number(f.box_factor) || 0]));
}
