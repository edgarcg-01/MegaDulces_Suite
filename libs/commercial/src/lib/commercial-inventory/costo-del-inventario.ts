/**
 * ⭐⭐ `[ICR.Z0.5]` (integración) **El costo con que el inventario total VALÚA, una sola lectura.**
 *
 * La fuente es `analytics.v_inventory_unit_cost` (agente O, migración `20261202073239`): una fila por
 * almacén y producto con `costo_unitario` en la unidad base del conteo, SIN IVA, y su `veredicto`.
 * ⛔ Sólo vale lo `usable = true`. Lo demás —el costo de caja puesto a una pieza (el $949.25 de
 * Yurécuaro), el contradicho por lo pagado, el que no tiene ficha— se DECLARA «sin costo confiable»
 * con su motivo y NO se suma: nunca $0, nunca el costo incoherente.
 *
 * La usan el cierre del total (D, el costo que se congela), el ajuste a Kepler (E), el valor con que
 * la compuerta ordena (C) y los indicadores (G). Antes leían `analytics.v_erp_unit_cost` (kdik.c16
 * crudo: ~$2.87 M del libro sobre costos no usables).
 *
 * ⛔ Fail-closed: sin la vista (falta la migración) NO hay costo confiable — se declara, no se cae al
 * resolvedor viejo.
 */
import type { Knex } from 'knex';

export const VISTA_COSTO_DEL_INVENTARIO = 'analytics.v_inventory_unit_cost';
export const RESOLVEDOR_DEL_COSTO = 'analytics.v_inventory_unit_cost (sólo usable)';
export const SIN_COSTO_CONFIABLE = 'sin costo confiable';

/** El costo de un producto en un almacén, como lo puede usar el inventario. */
export type CostoDelInventario =
  | { usable: true; costo: number; veredicto: string; fuente: string | null }
  | { usable: false; costo: null; veredicto: string | null; motivo: string };

/** ¿Existe la vista? (`false` = falta la migración: nada tiene costo confiable). */
export async function vistaDeCostoLista(t: Knex | Knex.Transaction): Promise<boolean> {
  const { rows } = (await t.raw(`SELECT to_regclass(?) IS NOT NULL AS ok`, [VISTA_COSTO_DEL_INVENTARIO])) as { rows: { ok: boolean }[] };
  return rows[0]?.ok === true;
}

/**
 * El costo confiable de cada producto del almacén. Un producto sin fila en la vista también sale,
 * como no usable con su motivo (no se deja fuera en silencio).
 */
export async function costosDelInventario(
  t: Knex | Knex.Transaction,
  warehouseId: string,
  productIds: readonly string[],
): Promise<Map<string, CostoDelInventario>> {
  const m = new Map<string, CostoDelInventario>();
  const ids = [...new Set(productIds.filter((x) => !!x))];
  if (!ids.length) return m;
  if (!(await vistaDeCostoLista(t))) {
    for (const id of ids) m.set(id, { usable: false, costo: null, veredicto: null, motivo: 'Falta la migración 20261202073239: no hay costo confiable.' });
    return m;
  }
  const { rows } = (await t.raw(
    `SELECT product_id::text AS product_id, costo_unitario, usable, veredicto, motivo, fuente
       FROM ${VISTA_COSTO_DEL_INVENTARIO}
      WHERE warehouse_id = ?::uuid AND product_id = ANY(?::uuid[])`,
    [warehouseId, ids],
  )) as { rows: { product_id: string; costo_unitario: string | number | null; usable: boolean | null; veredicto: string | null; motivo: string | null; fuente: string | null }[] };
  for (const r of rows) {
    const c = r.costo_unitario == null ? null : Number(r.costo_unitario);
    if (r.usable === true && c != null && Number.isFinite(c) && c > 0)
      m.set(r.product_id, { usable: true, costo: c, veredicto: r.veredicto ?? 'usable', fuente: r.fuente });
    else m.set(r.product_id, { usable: false, costo: null, veredicto: r.veredicto, motivo: r.motivo ?? `${SIN_COSTO_CONFIABLE} (${r.veredicto ?? 'sin veredicto'})` });
  }
  for (const id of ids)
    if (!m.has(id)) m.set(id, { usable: false, costo: null, veredicto: null, motivo: 'El producto no está en la vista de costo del inventario (sin ficha o sin libro en ese almacén).' });
  return m;
}

/**
 * El JOIN para leer el costo confiable desde SQL (compuerta, indicadores): `alias.costo_unitario` es
 * NULL salvo que sea usable. `tenant` y `producto` son expresiones SQL de la consulta que lo usa.
 */
export function joinCostoConfiable(alias: string, tenant: string, producto: string): string {
  return `LEFT JOIN ${VISTA_COSTO_DEL_INVENTARIO} ${alias}
            ON ${alias}.tenant_id = ${tenant} AND ${alias}.product_id = ${producto} AND ${alias}.warehouse_id = ?::uuid AND ${alias}.usable`;
}
