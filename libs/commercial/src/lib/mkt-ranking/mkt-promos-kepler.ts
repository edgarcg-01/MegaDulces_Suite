import type { Knex } from 'knex';

/**
 * `[MKT.45]` Qué códigos son PROMOCIÓN, leído de Kepler (`kepler_ods.kdii`) y no del catálogo de la Suite.
 *
 * Por qué no el catálogo: Kepler REUTILIZA los códigos de promoción. Cuando un código cambia de
 * promoción, el renglón de `catalog.products` puede quedar borrado y con el nombre viejo, y la
 * sincronización sólo actualiza renglones vivos: nunca lo revive. Medido en prod (2026-11-25, sólo
 * lectura, 26-oct → 24-nov): 8 códigos que Kepler marca como promoción y que vendieron (744 tickets)
 * no estaban en el ranking por eso — el caso que reportó Mercadotecnia fue el `00917`.
 *
 * La regla (la misma que ya usaba `productosDePromos`, ERP_KEPLER §2.9):
 *  · es promoción el código SIMBÓLICO: su nombre dice «= GRATIS» en alguna sucursal o cuesta $0.01
 *    en todas;
 *  · o el catálogo lo marca como promoción Y Kepler le pone precio (> $0.05): los paquetes a precio
 *    especial («1 PRODUCTO + 1 PRODUCTO POR $X»), cuyo código es el producto mismo.
 * Queda fuera lo que el catálogo marcaba como promoción y Kepler vende a $0 sin decir «GRATIS»
 * (en prod: un producto «.», un globo y unas galletas a granel) y lo que Kepler ya no tiene.
 *
 * El nombre es el de Kepler HOY (sucursal 00 o, si no está ahí, el de otra), no el del catálogo.
 * `en_catalogo` = hay un renglón VIVO en `catalog.products` con ese código: la venta diaria
 * materializada (`mv_kepler_sales_daily`) sólo tiene esos; la historia de los demás sale de la línea.
 */
export interface PromoKepler {
  code: string;
  nombre: string;
  en_catalogo: boolean;
}

/** El marcador del comentario deja a las pruebas reconocer la consulta sin depender del SQL. */
export const SQL_PROMOS_KEPLER = `/* mkt:promos-kepler */
  WITH k AS (
    SELECT btrim(c1) code,
           COALESCE(max(btrim(c2)) FILTER (WHERE btrim(sucursal) = '00'), max(btrim(c2))) nombre,
           bool_or(c2 ~* '= *GRAT') OR bool_and(c90 = 0.01) simbolico,
           max(c90) precio
      FROM kepler_ods.kdii
     WHERE c1 IS NOT NULL AND btrim(c1) <> ''
     GROUP BY 1
  ),
  cat AS (
    SELECT btrim(sku) code, bool_or(is_promo) is_promo
      FROM catalog.products
     WHERE deleted_at IS NULL AND sku IS NOT NULL AND btrim(sku) <> ''
     GROUP BY 1
  )
  SELECT k.code, k.nombre, (cat.code IS NOT NULL) en_catalogo
    FROM k LEFT JOIN cat USING (code)
   WHERE k.simbolico OR (coalesce(cat.is_promo, false) AND k.precio > 0.05)`;

export async function leerPromosKepler(trx: Knex | Knex.Transaction): Promise<Map<string, PromoKepler>> {
  const r = await trx.raw(SQL_PROMOS_KEPLER);
  const out = new Map<string, PromoKepler>();
  for (const x of r.rows as Array<Record<string, unknown>>) {
    const code = String(x['code'] ?? '').trim();
    if (!code) continue;
    out.set(code, {
      code,
      nombre: String(x['nombre'] ?? '').trim() || code,
      // Si la consulta no trae la columna (pruebas viejas), se supone en catálogo: es el caso de siempre.
      en_catalogo: x['en_catalogo'] !== false,
    });
  }
  return out;
}
