/**
 * Vocabulario del buscador de artículos (COT.16): sinónimos del catálogo y palabras de relleno.
 *
 * ⭐ `[ICR.13+13.E7]` La lista vive en `@megadulces/contracts` (`busqueda/vocabulario-del-catalogo.ts`) para que el
 * buscador del teléfono (sin red) use EXACTAMENTE la misma que el servidor. Aquí sólo se reexporta, para no tocar a
 * quienes ya la importaban (cotizador, catálogo, buscador del folio). El porqué de cada abreviatura, allá.
 */
export { SINONIMOS_CATALOGO, PALABRAS_RELLENO } from '@megadulces/contracts';
