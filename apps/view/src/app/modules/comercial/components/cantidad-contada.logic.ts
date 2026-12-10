import { botonesDeUnidad, cantidadConUnidad, type BotonDeUnidad } from '../pages/conteo-niveles';

/**
 * ⭐ `[ICR.R2a]` Las reglas de la pieza «cantidad contada», aparte del componente para probarlas sin DOM.
 *
 * Una cantidad contada es un número en una unidad, y su equivalente en la unidad del producto. La pieza la usan
 * Recontar (R2a), Contar (R2b) y la bandeja de unidades (R2c): una sola regla para ofrecer unidades y decir el
 * equivalente (ley 9). El factor que se muestra es el que el servidor va a aplicar (R1d): si no hay factor, la unidad
 * no se ofrece en vez de inventar uno.
 */

/** Una unidad en que se puede contar, con cuántas de la nativa trae (la nativa vale 1). */
export interface UnidadContable {
  unidad: string;
  factor: number;
}

/** Los botones de unidad, con el mismo rótulo que Contar («Pza», «Cja de 24 pza»). La primera es la nativa. Puro. */
export function botonesDeLaPieza(unidades: readonly UnidadContable[]): BotonDeUnidad[] {
  if (unidades.length < 2) return [];
  const nativa = unidades[0].unidad;
  return botonesDeUnidad(unidades.map((u) => ({ unit: u.unidad, factor: u.factor, es_nativa: u.unidad === nativa }))).botones;
}

/**
 * «= 48 pza»: lo tecleado en la unidad elegida, llevado a la nativa. `null` si no hay nada que decir: sin número, en la
 * nativa, o con una unidad que la lista no trae (nunca un equivalente inventado). Puro.
 */
export function equivalencia(cantidad: number | null, elegida: string | null, unidades: readonly UnidadContable[]): string | null {
  if (cantidad === null || !elegida || unidades.length < 2) return null;
  const nativa = unidades[0];
  if (elegida === nativa.unidad) return null;
  const u = unidades.find((x) => x.unidad === elegida);
  if (!u || !(u.factor > 0)) return null;
  return `= ${cantidadConUnidad(miles(+(cantidad * u.factor).toFixed(3)), nativa.unidad)}`;
}

/**
 * «1 cja = 24 pza»: lo que trae la unidad elegida, antes de teclear. Con tres botones el rótulo se acorta a «Cja» y el
 * factor quedaría sólo en el `aria-label` (auditoría de R2a): esta línea lo dice a la vista. `null` en la nativa. Puro.
 */
export function presentacionDeLaUnidad(elegida: string | null, unidades: readonly UnidadContable[]): string | null {
  if (!elegida || unidades.length < 2 || elegida === unidades[0].unidad) return null;
  const u = unidades.find((x) => x.unidad === elegida);
  return u && u.factor > 0 ? `${cantidadConUnidad(1, u.unidad)} = ${cantidadConUnidad(miles(u.factor), unidades[0].unidad)}` : null;
}

const miles = (n: number): string => n.toLocaleString('es-MX', { maximumFractionDigits: 3 });

/** La unidad que viaja al servidor: sólo si NO es la nativa (sin ella, el servidor cuenta en la nativa). Puro. */
export function unidadParaEnviar(elegida: string | null, unidades: readonly UnidadContable[]): string | undefined {
  if (!elegida || !unidades.length || elegida === unidades[0].unidad) return undefined;
  return unidades.some((u) => u.unidad === elegida) ? elegida : undefined;
}
