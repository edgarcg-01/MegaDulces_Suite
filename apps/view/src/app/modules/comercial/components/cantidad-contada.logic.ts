import { botonesDeUnidad, palabraDeUnidad, cantidadConUnidad, preguntaDelFactor, type BotonDeUnidad } from '../pages/conteo-niveles';
import { cuentaDeConversion } from '../pages/conteo-cuenta-de-conversion';

/**
 * ⭐ `[ICR.R2a]`/`[ICR.R2b]` Las reglas de la pieza «cantidad contada», aparte del componente para probarlas sin DOM.
 *
 * Una cantidad contada es un número en una unidad, y su cuenta en la unidad del producto. La pieza la usan
 * Recontar (R2a), Contar (R2b) y la bandeja de unidades (R2c): una sola regla para ofrecer unidades, leer el número y
 * escribir la cuenta (ley 9). La cuenta es la de Contar (`cuentaDeConversion`): el mismo factor, los mismos cinco
 * casos sin cuenta, y la forma del contrato de pantalla («3 cajas × 24 = 72 piezas», D22).
 */

/**
 * Una unidad en que se puede contar, con cuántas de la nativa trae. `factor: null` = no se sabe (Contar la ofrece:
 * se cuenta y la equivalencia la fija el supervisor; nunca se dibuja una cuenta con ella).
 * `nativa`: la marca quien sabe cuál es (Contar). Sin ninguna marca, la nativa es la primera (Recontar).
 */
export interface UnidadContable {
  unidad: string;
  factor: number | null;
  nativa?: boolean;
}

/** La nativa de la lista: la marcada; sin marcas, la primera; con marcas y ninguna nativa, ninguna (no se inventa). Puro. */
export function nativaDe(unidades: readonly UnidadContable[]): UnidadContable | null {
  const marcada = unidades.find((u) => u.nativa);
  if (marcada) return marcada;
  return unidades.some((u) => u.nativa === false) ? null : (unidades[0] ?? null);
}

const paraContar = (unidades: readonly UnidadContable[]) => {
  const nativa = nativaDe(unidades);
  return unidades.map((u) => ({ unit: u.unidad, factor: u.factor, es_nativa: u === nativa }));
};

/**
 * Los botones de unidad, con el rótulo de Contar («Pieza», «Caja de 24 piezas»), las más usadas primero y tres como máximo.
 * Con una sola unidad no hay botones, salvo que la pantalla ofrezca «Otra» al lado (`aunqueSeaUna`). Puro.
 */
export function botonesDeLaPieza(unidades: readonly UnidadContable[], usadas: readonly string[] = [], aunqueSeaUna = false, maximo = 3): BotonDeUnidad[] {
  if (!unidades.length || (unidades.length < 2 && !aunqueSeaUna)) return [];
  return botonesDeUnidad(paraContar(unidades), usadas, maximo).botones;
}

/**
 * Lo tecleado, como número, o `null` si no se puede guardar. Liberal con la forma (espacios, coma de miles: «1,250»),
 * estricto con el significado: entero, o hasta tres decimales si la unidad los admite (el servidor guarda tres).
 * «3.» cuenta como 3 mientras se escribe «3.5». Nunca un negativo. Con decimales, la coma no vale (no se adivina si es
 * de miles o decimal: `avisoDeLaCantidad` lo dice). Puro.
 */
export function numeroDeLaCantidad(texto: string | null | undefined, admiteDecimales: boolean): number | null {
  const crudo = String(texto ?? '').trim().replace(/\s+/g, '');
  // ⛔ (auditoría R2b) En kilos una coma no se adivina: «2,500» puede ser dos kilos y medio o dos mil quinientos.
  if (admiteDecimales && crudo.includes(',')) return null;
  const t = crudo.replace(/,(?=\d{3}(\D|$))/g, '');
  if (!t) return null;
  const valido = admiteDecimales ? /^\d+(\.\d{0,3})?$/ : /^\d+$/;
  return valido.test(t) ? Number(t) : null;
}

/**
 * Lo que se le dice a la persona si lo tecleado no se puede guardar (`null` si se puede o no hay nada): qué hacer, no la
 * regla. Puro.
 */
export function avisoDeLaCantidad(texto: string | null | undefined, admiteDecimales: boolean): string | null {
  const t = String(texto ?? '').trim();
  if (!t || numeroDeLaCantidad(t, admiteDecimales) !== null) return null;
  if (admiteDecimales && t.includes(',')) return 'Usa punto para los decimales.';
  return admiteDecimales ? 'Teclea un número con hasta tres decimales.' : 'Teclea un número entero.';
}

/**
 * ⭐ `[ICR.R2d]` (D16) **«No hay» se dice con el botón, no con un cero.** Lo que dice la pieza cuando se teclea un 0.
 * Medido en prod el 2026-12-11: 93 capturas y 14 recuentos en 0, ninguno distinguible de un dedo que se resbaló.
 */
export const SI_NO_HAY = 'Si no hay, toca «No hay».';

/** `true` si lo tecleado es un cero que se podría guardar (`0`, `00`, `0.0` en kilos). Puro. */
export function esCeroTecleado(texto: string | null | undefined, admiteDecimales: boolean): boolean {
  return numeroDeLaCantidad(texto, admiteDecimales) === 0;
}

/** La cuenta escrita, para cotejarla con la caja en la mano. */
export interface CuentaEscrita {
  /** «3 cajas × 24 =» */
  operacion: string;
  /** «72 piezas»: lo que queda en el folio. */
  total: string;
  /** «¿La caja trae 24? Si no, toca otra unidad.» */
  pregunta: string;
}

/**
 * «3 cajas × 24 = 72 piezas»: la de Contar, sobre la misma `cuentaDeConversion`. `null` sin número, en la nativa, con
 * factor 1 o desconocido, o sin nativa conocida: nunca una cuenta sobre un factor inventado. Puro.
 */
export function cuentaDeLaPieza(cantidad: number | null, elegida: string | null, unidades: readonly UnidadContable[]): CuentaEscrita | null {
  const c = cuentaDeConversion(cantidad, elegida, paraContar(unidades));
  if (!c) return null;
  return {
    operacion: `${miles(c.cantidad)} ${palabraDeUnidad(c.unidad, c.cantidad)} × ${miles(c.factor)} =`,
    total: `${miles(+c.total.toFixed(3))} ${palabraDeUnidad(c.nativa, c.total)}`,
    pregunta: preguntaDelFactor(c.unidad, c.factor),
  };
}

/**
 * «1 caja = 24 piezas»: lo que trae la unidad elegida, antes de teclear. Con tres botones el rótulo se acorta a «Caja» y el
 * factor quedaría sólo en el `aria-label` (auditoría de R2a): esta línea lo dice a la vista. `null` en la nativa o con
 * factor desconocido. Puro.
 */
export function presentacionDeLaUnidad(elegida: string | null, unidades: readonly UnidadContable[]): string | null {
  const nativa = nativaDe(unidades);
  if (!elegida || !nativa || unidades.length < 2 || elegida === nativa.unidad) return null;
  const u = unidades.find((x) => x.unidad === elegida);
  return u && u.factor != null && u.factor > 0 && u.factor !== 1 ? `${cantidadConUnidad(1, u.unidad)} = ${cantidadConUnidad(miles(u.factor), nativa.unidad)}` : null;
}

const miles = (n: number): string => n.toLocaleString('es-MX', { maximumFractionDigits: 3 });

/** La unidad que viaja al servidor: sólo si NO es la nativa (sin ella, el servidor cuenta en la nativa). Puro. */
export function unidadParaEnviar(elegida: string | null, unidades: readonly UnidadContable[]): string | undefined {
  const nativa = nativaDe(unidades);
  if (!elegida || !unidades.length || elegida === nativa?.unidad) return undefined;
  return unidades.some((u) => u.unidad === elegida) ? elegida : undefined;
}
