import type { Knex } from 'knex';
import { PATRON_DESCONTINUADO_PG } from '@megadulces/contracts';

import { GEMELO_CONDICION_SQL } from '../commercial-inventory/stock-state';

/**
 * `[MCP.75.2]` Lo que el vendedor puede ofrecer (Edgar, 2026-12-18), sobre la consulta del catálogo (`p` = `catalog.products`):
 *  - D5: fuera lo desactivado;
 *  - D8: fuera lo que Kepler marcó «* DESCONTINUADO» (la misma regla que el buscador, `PATRON_DESCONTINUADO_PG`);
 *  - D11: fuera el fantasma —legado sin sku— cuyo gemelo YA tiene precio en esta lista. Era el mismo artículo dos veces, y el
 *    renglón del fantasma frenaba el cobro del pedido entero (PD-2026-04341). El gemelo es la regla de VEX.3
 *    (`GEMELO_CONDICION_SQL`), no otra. El fantasma cuyo gemelo NO está en la lista se queda: se vende con la escalera de su
 *    gemelo y se cobra con su sku (`[MCP.75.1]`).
 * Va en la consulta base para que el total y la página cuenten lo mismo. Sólo lo pide la app del vendedor (`kepler_price`).
 */
export function soloLoQueElVendedorOfrece<Q extends Knex.QueryBuilder>(q: Q, priceListId: string): Q {
  q.whereRaw('p.activo IS DISTINCT FROM false')
    .whereRaw(`coalesce(p.nombre, '') !~* ?`, [PATRON_DESCONTINUADO_PG])
    .whereRaw(
      `NOT EXISTS (SELECT 1 FROM catalog.products tw
          JOIN commercial.product_prices twp ON twp.product_id = tw.id AND twp.tenant_id = tw.tenant_id
           AND twp.price_list_id = ? AND twp.deleted_at IS NULL
         WHERE ${GEMELO_CONDICION_SQL})`,
      [priceListId],
    );
  return q;
}
