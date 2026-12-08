import type { Knex } from 'knex';
import {
  CAMPOS_DEL_CATALOGO_CIEGO,
  type FilaDelCatalogoCiego,
  type PresentacionDelCatalogoCiego,
} from '@megadulces/contracts';

/**
 * ⭐⭐ `[ICR.13+13.E7]` **El catálogo COMPLETO, ciego, para que el contador busque sin red** (`GET :id/catalogo-completo`).
 *
 * Edgar, 2026-12-08 (13+13 de La Piedad Abastos): *«no limitemos el buscador a lo que encontró en los anaqueles:
 * puede que se haya movido producto»* y *«toda la información de productos se debe almacenar porque necesitamos que
 * funcione 100 % offline»*. El servidor ya completa su búsqueda con el catálogo vivo (`enElCatalogo` en
 * `buscador-del-folio.ts`, `[ICR.13+13.BUSCA]`); esto le da al teléfono ese MISMO universo —`public.products` sin
 * borrar— para que lo «movido» se encuentre también sin señal.
 *
 * Medido en prod (sólo lectura, 2026-12-08): 11,430 productos vivos, 9,084 códigos de `catalog.product_barcodes`;
 * el JSON de esta forma pesa ~3.3 MB sin comprimir (≈ 290 bytes por producto). Se baja una vez y se refresca a
 * las 6 h (`InventoryOfflineService.asegurarCatalogoCompleto`).
 *
 * ⛔⛔ **CIEGO**: la consulta no lee existencia, teórico, conteos, precio ni costo, y {@link filaCiega} copia sólo
 * los campos de `CAMPOS_DEL_CATALOGO_CIEGO` (lo prueba una negativa).
 *
 * Dos lecturas por llamada (productos con su marca, y códigos con su unidad), sin una por producto.
 */

/** Tope de seguridad: si el catálogo pasara de esto, algo raro pasó (11,430 vivos al 2026-12-08). */
export const TOPE_DEL_CATALOGO_CIEGO = 60_000;

/** Copia SÓLO los campos de la lista blanca, y deja los códigos sin repetir ni vacíos. Puro. */
export function filaCiega(f: FilaDelCatalogoCiego & Record<string, unknown>): FilaDelCatalogoCiego {
  const out: FilaDelCatalogoCiego = {
    product_id: String(f.product_id),
    sku: f.sku ?? null,
    product_name: f.product_name ?? null,
    brand_name: f.brand_name ?? null,
    barcodes: [...new Set((f.barcodes ?? []).map((b) => String(b ?? '').trim()).filter(Boolean))],
    presentaciones: (f.presentaciones ?? []).map((p) => ({ unidad: p.unidad, factor: p.factor ?? null, es_nativa: p.es_nativa === true })),
  };
  // La forma es la lista blanca, ni un campo más (si alguien agrega uno aquí, la prueba lo atrapa).
  return Object.fromEntries(CAMPOS_DEL_CATALOGO_CIEGO.map((k) => [k, out[k]])) as unknown as FilaDelCatalogoCiego;
}

/**
 * Las presentaciones de un producto con la MISMA regla que `completar` del buscador del servidor: una por unidad,
 * la primaria es la nativa, y la nativa va primero. ⚠️ No completa el factor desde el ERP (`[ICR.M56]`): para
 * reconocer el producto basta; la unidad de la captura la sigue resolviendo el servidor. Puro.
 */
export function presentacionesDeLosCodigos(
  codigos: readonly { unit: string | null; factor: number | string | null; is_primary: boolean | null }[],
): PresentacionDelCatalogoCiego[] {
  // El orden de `DISTINCT ON (product_id, unit) … ORDER BY is_primary DESC, factor ASC` (nulos al final): el
  // primero de cada unidad gana.
  const num = (x: number | string | null) => (x == null || !Number.isFinite(Number(x)) ? null : Number(x));
  const ordenados = [...codigos].sort(
    (a, b) => Number(b.is_primary === true) - Number(a.is_primary === true) || (num(a.factor) ?? 1e15) - (num(b.factor) ?? 1e15),
  );
  const porUnidad = new Map<string, PresentacionDelCatalogoCiego>();
  for (const c of ordenados) {
    const unidad = String(c.unit ?? '').trim();
    if (unidad && !porUnidad.has(unidad)) porUnidad.set(unidad, { unidad, factor: num(c.factor), es_nativa: c.is_primary === true });
  }
  return [...porUnidad.values()].sort((a, b) => Number(b.es_nativa) - Number(a.es_nativa) || (a.factor ?? 1e9) - (b.factor ?? 1e9));
}

/** El catálogo completo, ciego (sólo lectura, dentro de la transacción —con su tenant— de quien llama). */
export async function catalogoCompletoCiego(trx: Knex | Knex.Transaction): Promise<FilaDelCatalogoCiego[]> {
  const { rows: productos } = (await trx.raw(
    `SELECT p.id::text AS product_id, p.sku, p.nombre AS product_name, b.nombre AS brand_name, p.barcode
       FROM public.products p
       LEFT JOIN public.brands b ON b.id = p.brand_id
      WHERE p.deleted_at IS NULL
      ORDER BY p.nombre
      LIMIT ${TOPE_DEL_CATALOGO_CIEGO}`,
  )) as { rows: { product_id: string; sku: string | null; product_name: string | null; brand_name: string | null; barcode: string | null }[] };
  if (!productos.length) return [];
  const { rows: codigos } = (await trx.raw(
    `SELECT bc.product_id::text AS product_id, bc.barcode, bc.unit, bc.factor::float8 AS factor, bc.is_primary
       FROM catalog.product_barcodes bc
       JOIN public.products p ON p.id = bc.product_id AND p.deleted_at IS NULL
      WHERE bc.deleted_at IS NULL`,
  )) as { rows: { product_id: string; barcode: string | null; unit: string | null; factor: number | null; is_primary: boolean | null }[] };
  const codigosDe = new Map<string, typeof codigos>();
  for (const c of codigos) codigosDe.set(c.product_id, [...(codigosDe.get(c.product_id) ?? []), c]);
  return productos.map((p) => {
    const cs = codigosDe.get(p.product_id) ?? [];
    return filaCiega({
      product_id: p.product_id,
      sku: p.sku,
      product_name: p.product_name,
      brand_name: p.brand_name,
      barcodes: [p.barcode ?? '', ...cs.map((c) => c.barcode ?? '')],
      presentaciones: presentacionesDeLosCodigos(cs),
    });
  });
}
