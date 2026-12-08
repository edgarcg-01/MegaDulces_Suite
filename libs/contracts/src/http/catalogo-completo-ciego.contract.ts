/**
 * ⭐⭐ `[ICR.13+13.E7]` **El catálogo COMPLETO de la empresa, ciego, para buscar sin red.**
 *
 * Edgar, 2026-12-08 (13+13 de La Piedad Abastos): *«toda la información de productos se debe almacenar porque
 * necesitamos que funcione 100 % offline»* y *«no limitemos el buscador a lo que encontró en los anaqueles: puede
 * que se haya movido producto y vamos a negar agregar lo real»*. El folio ya baja sus productos
 * (`GET counts/:id/catalog/telefono`); esto baja **los demás productos vivos** (`public.products` sin borrar, el
 * mismo universo que el servidor usa para completar la búsqueda con lo «fuera del folio»), para que el teléfono los
 * encuentre aunque no haya señal.
 *
 * ⛔⛔ **CIEGO.** Sólo identifica el producto: id, SKU, nombre, marca, códigos de barras y presentaciones. Nada de
 * existencia, teórico, conteos, precio ni costo. La forma la fija {@link CAMPOS_DEL_CATALOGO_CIEGO}; el servidor
 * copia sólo esos campos (lo prueba una negativa en `catalogo-completo-ciego.spec.ts`).
 */

/** La LISTA BLANCA de lo que viaja. Agregar un campo aquí es una decisión: el conteo es ciego. */
export const CAMPOS_DEL_CATALOGO_CIEGO = ['product_id', 'sku', 'product_name', 'brand_name', 'barcodes', 'presentaciones'] as const;

/** Una presentación: la unidad y cuántas de la nativa trae (`null` = no se sabe). Sólo para reconocerlo. */
export interface PresentacionDelCatalogoCiego {
  unidad: string;
  factor: number | null;
  es_nativa: boolean;
}

/** Un renglón de `GET commercial/inventory/counts/:id/catalogo-completo`. */
export interface FilaDelCatalogoCiego {
  product_id: string;
  sku: string | null;
  product_name: string | null;
  brand_name: string | null;
  /** Todos sus códigos de barras vivos (el del producto y los de `catalog.product_barcodes`), sin repetir. */
  barcodes: string[];
  /** La nativa primero. Vacío = no se sabe. */
  presentaciones: PresentacionDelCatalogoCiego[];
}
