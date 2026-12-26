import type { Knex } from 'knex';
import { PATRON_DESCONTINUADO_PG, type PresaleReviewActiveVersion } from '@megadulces/contracts';

import { GEMELO_JOIN_SQL } from '../commercial-inventory/stock-state';

/**
 * `[MCP.78]` La VERSIÓN ACTIVA de un producto duplicado, para que la caja cambie el renglón por ella.
 *
 * Un «fantasma» es un producto del catálogo SIN clave de Kepler (`sku IS NULL`, alta manual de antes) cuyo artículo
 * (`articulo`) es la clave de otro producto vivo: su gemelo (`GEMELO_JOIN_SQL`, la misma regla de VEX.3 con la que el
 * motor del pedido ya le puso el precio de Kepler). Con un fantasma el ticket no se puede escribir en Kepler.
 *
 * La versión activa es ese gemelo, SÓLO si está vigente: no desactivado (`activo = false`) ni marcado
 * «* DESCONTINUADO» (`PATRON_DESCONTINUADO_PG`). Si el gemelo no está vigente no hay versión activa y la caja sigue
 * con lo de antes (quitarlo o cobrar a mano). ⛔ No se adivina por nombre: un desactivado con clave propia NO tiene
 * versión activa aquí (la clave es única entre los vivos, `products_tenant_sku_unique`).
 *
 * Los productos no se borran (David / Edgar, 2026-12-21): sólo el renglón del pedido cambia de producto.
 */
export async function versionesActivas(trx: Knex | Knex.Transaction, productIds: string[]): Promise<Map<string, PresaleReviewActiveVersion>> {
  const out = new Map<string, PresaleReviewActiveVersion>();
  const ids = [...new Set(productIds.filter(Boolean))];
  if (!ids.length) return out;
  const { rows } = (await trx.raw(
    `SELECT p.id::text AS id, tw.id::text AS tw_id, btrim(tw.sku) AS tw_sku, tw.nombre AS tw_nombre
       FROM catalog.products p
       ${GEMELO_JOIN_SQL}
      WHERE p.id = ANY(?::uuid[])
        AND tw.id IS NOT NULL
        AND tw.activo IS DISTINCT FROM false
        AND COALESCE(tw.nombre, '') !~* ?`,
    [ids, PATRON_DESCONTINUADO_PG],
  )) as { rows: Array<{ id: string; tw_id: string; tw_sku: string | null; tw_nombre: string | null }> };
  for (const r of rows) {
    if (!r.tw_sku) continue;
    out.set(r.id, { product_id: r.tw_id, sku: r.tw_sku, product_name: r.tw_nombre ?? r.tw_sku });
  }
  return out;
}

export class CambioInvalido extends Error {}

/** Lo mínimo del renglón de la revisión que la regla necesita. */
export interface RenglonParaCambiar {
  key: string;
  line_id: string | null;
  product_id: string | null;
  product_name: string;
}

export interface CambioAVersionActiva {
  key: string;
  line_id: string;
  from_product_id: string;
  from_product_name: string;
  to: PresaleReviewActiveVersion;
}

/**
 * `[MCP.78]` Valida lo que manda la pantalla en `swaps` contra la versión activa que calcula el servidor. Todo o nada:
 * un cambio inválido rechaza la revisión entera, antes de escribir. Repetir el mismo cambio no duplica (se cuenta una vez).
 */
export function validarCambios(
  entrada: unknown,
  renglones: RenglonParaCambiar[],
  versiones: Map<string, PresaleReviewActiveVersion>,
): CambioAVersionActiva[] {
  if (entrada == null) return [];
  if (!Array.isArray(entrada)) throw new CambioInvalido('Los cambios por versión activa no tienen la forma esperada.');
  const out = new Map<string, CambioAVersionActiva>();
  for (const x of entrada as Array<Record<string, unknown>>) {
    const key = String(x?.['key'] ?? '').trim();
    const productId = String(x?.['product_id'] ?? '').trim();
    const r = renglones.find((y) => y.key === key);
    if (!r) throw new CambioInvalido('Un producto que se quiere cambiar por su versión activa ya no está en el pedido. Recarga la revisión.');
    if (!r.line_id || !r.product_id) throw new CambioInvalido(`«${r.product_name}» ya no está en el pedido: no hay qué cambiar.`);
    const v = versiones.get(r.product_id);
    if (!v) throw new CambioInvalido(`«${r.product_name}» no tiene una versión activa a la cual cambiarlo.`);
    if (v.product_id !== productId) {
      throw new CambioInvalido(`La versión activa de «${r.product_name}» es «${v.product_name}», no otro producto. Recarga la revisión.`);
    }
    if (out.has(key)) continue;
    out.set(key, { key, line_id: r.line_id, from_product_id: r.product_id, from_product_name: r.product_name, to: v });
  }
  return [...out.values()];
}
