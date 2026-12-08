import { parseLocationCode, type ProductLocationsList } from '@megadulces/contracts';

/**
 * `[UB.VN.7]` **Qué hay en ESTE nivel.** Tres pantallas hacen la misma pregunta —Contenido,
 * Asignación («Aquí») y el panel del Mapa— y las tres la hacían igual de mal: pedían los productos
 * del RACK entero cortados en 50 y recién después se quedaban con los del nivel abierto. Cortar
 * primero y filtrar después pierde justo lo que se busca.
 *
 * ⛔ Medido en prod el 2026-12-07: **22 de 115 racks (19 %) pasan de 50 productos** —el mayor, 97— y
 * detrás de ese corte cuelgan **121 niveles** que podían verse vacíos siendo falso. Peor: en
 * Contenido el número del renglón sale de `GET /warehouse/locations` (correcto) y la lista salía de
 * la consulta truncada, así que el encabezado decía 28 y la lista pintaba 4.
 *
 * Acá vive la lógica, una sola vez (ADR-056): qué se le pide al servidor, cómo se rotula el
 * universo del que se habla y cuándo hay que decir que se topó.
 */

/** Cuántos productos de un nivel se piden de una. El servidor topa en 100. */
export const TOPE_CONTENIDO = 50;

/** El código de nivel completo (`BA051`) en mayúsculas, o `null` si no es un código válido. */
export function codigoDeNivel(raw: string | null | undefined): string | null {
  const p = parseLocationCode(raw);
  return p.ok ? p.code : null;
}

/** Lo que se le pide al servidor para ver un nivel: filtra ÉL, por el nivel exacto, y devuelve `total`. */
export function pedidoDeNivel(code: string, limit: number = TOPE_CONTENIDO): { q: string; filtro: 'todos'; limit: number; offset: number; bin: string } {
  return { q: '', filtro: 'todos', limit, offset: 0, bin: code };
}

/**
 * El rótulo dice de qué universo habla. Antes decía «28 productos ya están aquí» y «aquí» es
 * ambiguo entre el nivel y el anaquel; ahora nombra el nivel.
 */
export function rotuloDeContenido(code: string, total: number): string {
  if (total <= 0) return `${code} no tiene productos`;
  if (total === 1) return `1 producto en ${code}`;
  return `Los ${total} de ${code}`;
}

/**
 * Si la lista se topó, se dice con palabras: toda cifra publicada se tiene que poder recorrer.
 * `null` cuando se muestra todo, que es el caso normal.
 */
export function avisoDeTope(mostradas: number, total: number): string | null {
  if (!Number.isFinite(mostradas) || !Number.isFinite(total)) return null;
  if (mostradas >= total || mostradas <= 0) return null;
  return `Se muestran ${mostradas} de ${total}`;
}

/** Lo que una pantalla necesita saber de la respuesta: cuántas trajo y de cuántas son. */
export interface ContenidoDeNivel<T> {
  code: string;
  filas: T[];
  total: number;
  rotulo: string;
  /** `null` = no se topó. */
  tope: string | null;
}

/**
 * Lee la respuesta del servidor para un nivel. ⛔ **No filtra en el cliente**: filtrar acá era el
 * defecto. Si `total` no viniera, se usa lo que llegó, que nunca inventa de más.
 */
export function leerContenidoDeNivel(code: string, l: Pick<ProductLocationsList, 'filas' | 'total'>): ContenidoDeNivel<ProductLocationsList['filas'][number]> {
  const filas = l.filas ?? [];
  const total = Number.isFinite(l.total) && l.total >= filas.length ? l.total : filas.length;
  return { code, filas, total, rotulo: rotuloDeContenido(code, total), tope: avisoDeTope(filas.length, total) };
}
