import type { InventoryCatalogEntry } from '../../../core/services/offline-database.service';
import { esEtiquetaDelAnaquel } from './conteo-anaquel';

/**
 * ⭐ `[ICR.8E.16]` **«Aquí suele estar el chico.»** En 8 Esquinas hubo pares de productos casi iguales donde a uno le faltaba
 * casi lo que al otro le sobraba: se escaneó o se eligió el de al lado. Si el producto en pantalla no es de este anaquel y el
 * mapa pone aquí a uno que se le parece, se dice cuál, junto al producto.
 *
 * ⛔ Es aviso y no pregunta: medido contra dos inventarios reales sale en 3 de cada 100 capturas, y casi siempre lo contado
 * está bien. Detener la captura costaría más de lo que evita.
 * ⛔ Ciego: dice qué producto suele estar, nunca cuánto. Sin mapa en la sucursal no sale nada: no se sabe.
 */

/** Medidas y empaques: 190GR contra 90GR es justo la diferencia que confunde, así que no cuenta para el parecido. */
const MEDIDAS = new Set('GR GRS KG KGS ML LT LTS PZ PZA PZAS PZS CM MTS MT CC OZ PAQ CJA'.split(' '));

/** Las palabras del nombre, sin acentos, números ni medidas. */
export function palabrasDelNombre(nombre: string | null | undefined): string[] {
  const limpias = String(nombre ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().split(/[^A-Z0-9]+/);
  return [...new Set(limpias.filter((x) => x.length > 1 && !/\d/.test(x) && !MEDIDAS.has(x)))];
}

/** Cuántas palabras cambian entre dos nombres, o `null` si no se parecen (menos de dos en común, o más de una distinta). */
function distancia(a: readonly string[], b: readonly string[]): number | null {
  const comunes = a.filter((x) => b.includes(x)).length;
  const distintas = Math.max(a.length, b.length) - comunes;
  return comunes >= 2 && distintas <= 1 ? distintas : null;
}

type DelCatalogo = Pick<InventoryCatalogEntry, 'product_id' | 'product_name' | 'brand_name' | 'location'>;

const lugares = (location: string | null | undefined): string[] => (location ?? '').split(/\s*[·,;]\s*/).filter(Boolean);

/** Los productos (hasta dos, el más parecido primero) que el mapa pone en este anaquel y se confunden con el de pantalla. */
export function parecidosDeEsteAnaquel(p: DelCatalogo | null, catalogo: Iterable<DelCatalogo>, anaquel: string | null | undefined): string[] {
  if (!p?.product_id || !p.brand_name || !anaquel) return [];
  const esDeAqui = (x: DelCatalogo) => lugares(x.location).some((l) => esEtiquetaDelAnaquel(l, anaquel));
  if (esDeAqui(p)) return [];
  const suyas = palabrasDelNombre(p.product_name);
  const parecidos: { nombre: string; d: number }[] = [];
  for (const x of catalogo) {
    if (x.product_id === p.product_id || x.brand_name !== p.brand_name || !x.product_name || !esDeAqui(x)) continue;
    const d = distancia(suyas, palabrasDelNombre(x.product_name));
    if (d !== null) parecidos.push({ nombre: x.product_name, d });
  }
  return parecidos.sort((a, b) => a.d - b.d || a.nombre.localeCompare(b.nombre, 'es')).slice(0, 2).map((x) => x.nombre);
}
