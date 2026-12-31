import { idsDeAyudantesExtra, MAX_AYUDANTES_EXTRA } from '@megadulces/contracts';

/**
 * `[EMB.MAS-AYUDANTES]` Las reglas de la pieza «Más ayudantes» (del ayudante 3 al 6), sin Angular, para
 * probarlas solas. Un lugar vacío (`null`) es un renglón que se abrió y todavía no tiene persona: no se manda.
 * La API vuelve a validar todo (`erroresDeTripulacion`): esto sólo evita que la pantalla deje cometer el error.
 */
export type LugarDeAyudante = string | null;

/** Una persona que se puede elegir, en la forma que usa `p-select`. */
export interface OpcionDeAyudante {
  value: string;
  label: string;
}

/**
 * Cómo se nombra a quien ya ocupa un lugar sin estar entre las opciones de ese lugar (otro papel, el chofer, dado
 * de baja): con su nombre y esta marca; si la pantalla no conoce su nombre, con `PERSONA_FUERA_DEL_PADRON`.
 */
export const MARCA_FUERA_DE_LA_LISTA = '(fuera de la lista)';
export const PERSONA_FUERA_DEL_PADRON = 'Persona fuera del padrón activo';

/** Cuántas personas hay en los lugares: un lugar abierto sin persona no cuenta (tampoco se manda). */
export function personasEnLugares(lugares: readonly LugarDeAyudante[]): number {
  return idsDeAyudantesExtra(lugares).length;
}

/**
 * ¿Se puede abrir otro lugar? Con los ayudantes 1 y 2 capturados, con menos de 4 extras y sin un lugar vacío: el
 * vacío se llena antes de abrir otro, para que el rótulo de cada lugar sea el que se guarda y el que dice la guía.
 */
export function puedeAgregarAyudante(lugares: readonly LugarDeAyudante[], conAyudantes1y2: boolean): boolean {
  return conAyudantes1y2 && lugares.length < MAX_AYUDANTES_EXTRA && personasEnLugares(lugares) === lugares.length;
}

/** Abre un lugar vacío al final, si cabe. */
export function conLugarNuevo(lugares: readonly LugarDeAyudante[]): LugarDeAyudante[] {
  return lugares.length < MAX_AYUDANTES_EXTRA ? [...lugares, null] : [...lugares];
}

/** Pone a una persona en el lugar `i`; `null` lo vacía sin quitar el renglón. */
export function conAyudanteEn(lugares: readonly LugarDeAyudante[], i: number, id: string | null | undefined): LugarDeAyudante[] {
  if (i < 0 || i >= lugares.length) return [...lugares];
  const r = [...lugares];
  r[i] = id || null;
  return r;
}

/** Quita el renglón `i`: los de abajo suben un lugar (el ayudante 5 pasa a ser el 4). */
export function sinLugar(lugares: readonly LugarDeAyudante[], i: number): LugarDeAyudante[] {
  return lugares.filter((_, j) => j !== i);
}

/**
 * La alta rápida: la persona nueva llena el primer lugar vacío o abre uno al final. Si ya está en la lista o ya
 * no cabe, la lista no cambia (quien llama decide qué avisar).
 */
export function conAyudanteNuevo(lugares: readonly LugarDeAyudante[], id: string | null | undefined): LugarDeAyudante[] {
  if (!id || lugares.includes(id)) return [...lugares];
  const vacio = lugares.indexOf(null);
  if (vacio >= 0) return conAyudanteEn(lugares, vacio, id);
  return lugares.length < MAX_AYUDANTES_EXTRA ? [...lugares, id] : [...lugares];
}

/**
 * Quien ya ocupa un lugar sale SIEMPRE entre las opciones de ese lugar, aunque la lista que ofrece la pantalla no
 * lo traiga (otro papel, el chofer, dado de baja). Si no, la lista lo pinta vacío y quien captura lo quita o lo
 * cambia creyendo que no hay nadie, y esa persona se queda sin cobrar. Va primero, con su nombre del `padron` y la
 * marca; si la pantalla no lo conoce, como «Persona fuera del padrón activo». Sirve para cualquier lugar de la
 * tripulación (los ayudantes 1 y 2 también), para que la regla viva en un solo lugar.
 */
export function conQuienOcupa(
  opciones: readonly OpcionDeAyudante[],
  ocupante: string | null | undefined,
  padron: readonly OpcionDeAyudante[] = [],
): OpcionDeAyudante[] {
  if (!ocupante || opciones.some((o) => o.value === ocupante)) return [...opciones];
  const nombre = padron.find((p) => p.value === ocupante)?.label;
  return [{ value: ocupante, label: nombre ? `${nombre} ${MARCA_FUERA_DE_LA_LISTA}` : PERSONA_FUERA_DEL_PADRON }, ...opciones];
}

/**
 * Las opciones de un lugar: el padrón menos los que ya van en el viaje (chofer, ayudantes 1 y 2 y los otros
 * extras), para que no se pueda elegir dos veces a la misma persona. La persona de ese lugar se conserva, y sale
 * aunque las opciones no la traigan (`conQuienOcupa`).
 */
export function opcionesDelLugar(
  opciones: readonly OpcionDeAyudante[],
  lugares: readonly LugarDeAyudante[],
  i: number,
  ocupados: readonly (string | null | undefined)[],
  padron: readonly OpcionDeAyudante[] = [],
): OpcionDeAyudante[] {
  const propio = lugares[i] ?? null;
  const fuera = new Set<string>();
  for (const x of [...ocupados, ...lugares.filter((_, j) => j !== i)]) if (x) fuera.add(x);
  if (propio) fuera.delete(propio);
  return conQuienOcupa(opciones.filter((o) => !fuera.has(o.value)), propio, padron);
}

/** Lo que se manda en `extra_helper_ids`: en orden y sin lugares vacíos. */
export function idsParaEnviar(lugares: readonly LugarDeAyudante[]): string[] {
  return idsDeAyudantesExtra(lugares);
}
