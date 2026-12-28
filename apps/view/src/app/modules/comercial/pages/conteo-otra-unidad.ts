/**
 * ⭐⭐ `[ICR.R1.1]` **«Otra unidad» se ELIGE de la lista, no se teclea.**
 *
 * Medido en prod el 2026-12-10: 44 capturas de los folios 16, 23 y 27 entraron con un rótulo que Kepler no
 * usa —`CAJA`, `KGS`, `PAQUETE`, `BOLSA`…—, todos escritos en el campo libre de «Otra unidad», cuyo ejemplo
 * decía justamente «CAJA». Las 20 de `CAJA` quedaron sin equivalencia aunque la ficha sí conocía la caja.
 *
 * La lista sale del catálogo que el teléfono ya descargó: cada producto trae las unidades de su ficha de
 * Kepler en la sucursal del folio, así que juntarlas da las unidades de esa sucursal — sin red y sin otra
 * consulta. El servidor lleva lo que llega al rótulo de Kepler (`CAJA` → `CJA`) y no rechaza: la lista vive aquí.
 *
 * Las cinco preguntas (skill `diseno` §0b):
 *  1. **¿Qué ve?** Al tocar «Otra», un botón por unidad de la sucursal que el producto no trae, la más usada primero.
 *  2. **¿Qué NO ve?** El campo libre (salvo sin catálogo) ni los gramajes (`500`, `250`): no son una unidad que se elija.
 *  3. **¿Accesibilidad?** Botones de 44 px a 390 px; no abre el teclado.
 *  4. **¿Ligas?** El servidor convierte con la escalera; sin equivalencia, el supervisor la fija después.
 *  5. **¿Le toca?** Sí: es la captura del contador.
 */
import { esGramajeDeKepler, rotuloDeKepler, unidadDeMedida, UNIDADES_QUE_SE_OFRECEN } from '@megadulces/contracts';

/** Lo mínimo que se lee de una entrada del catálogo del teléfono. */
export interface EntradaConUnidades {
  product_id?: string | null;
  units_available?: readonly { unit: string }[] | null;
}

/**
 * Las unidades de la sucursal, en el rótulo de Kepler y sin gramajes, de la que más productos usan a la
 * que menos. Cada producto cuenta una vez aunque tenga varios códigos. Puro.
 */
export function unidadesDeLaSucursal(catalogo: Iterable<EntradaConUnidades>): string[] {
  const usos = new Map<string, number>();
  const vistos = new Set<string>();
  for (const e of catalogo) {
    const llave = e.product_id ?? null;
    if (llave) {
      if (vistos.has(llave)) continue;
      vistos.add(llave);
    }
    const delProducto = new Set<string>();
    for (const u of e.units_available ?? []) {
      const r = rotuloDeKepler(u?.unit);
      if (r && !esGramajeDeKepler(r)) delProducto.add(r);
    }
    for (const r of delProducto) usos.set(r, (usos.get(r) ?? 0) + 1);
  }
  return [...usos.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([u]) => u);
}

/**
 * ⭐ `[ICR.UM.2]` (Edgar, 2026-12-27: «todas las unidades deben de estar disponibles en conteo y re-conteo») Las de la sucursal,
 * la más usada primero, y después las de la tabla del contrato que ningún producto de ahí trae. Sin las que no se cuentan
 * (`SER`, un servicio). Sin catálogo quedan las de la tabla: nadie tiene que teclear el nombre de una unidad. Puro.
 */
export function todasLasUnidades(deLaSucursal: readonly string[]): string[] {
  const propias = deLaSucursal.filter((u) => unidadDeMedida(u)?.se_ofrece !== false);
  return [...propias, ...UNIDADES_QUE_SE_OFRECEN.filter((u) => !propias.includes(u))];
}

/** De las unidades de la sucursal, las que este producto NO trae (las suyas ya tienen su botón). Puro. */
export function otrasUnidades(deLaSucursal: readonly string[], delProducto: readonly (string | null | undefined)[]): string[] {
  const suyas = new Set(delProducto.map((u) => rotuloDeKepler(u)).filter((u): u is string => !!u));
  return deLaSucursal.filter((u) => !suyas.has(u));
}
