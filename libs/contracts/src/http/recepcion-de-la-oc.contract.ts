/**
 * `[PQ.112.4]` V0 (anexo R, ficha de R3) — **Cuánto de la OC llegó, renglón por renglón, según Kepler.**
 *
 * La requisición pasa a «recibida» en cuanto su OC tiene una orden de entrada viva (`[PQ.112.10]`), llegue lo que
 * llegue. Medido el 2026-12-17: de 70 requisiciones de OC de la Suite posteriores al 4-dic, 39 tenían renglones sin
 * llegar, y una decía «recibida» con 1 de 41 renglones. Esto no es un estado nuevo: un estado guardado «parcial» se
 * quedaría sin salida, porque Kepler no tiene cómo cerrar una OC parcial (D44). Se calcula al leer, de la réplica.
 *
 * La fuente es el pendiente de cada renglón de la OC (`kdm2.c24`, anexo R §3g). Un pendiente negativo es lo que dejó
 * la OC vieja en cajas (`[PQ.112.16]`) o una entrega de más: cuenta como llegado, no como faltante.
 *
 * Tres casos que no son el mismo (ley 12): sin objeto (`null`: un traspaso, o una requisición sin OC) · medido
 * (`renglones > 0`) · **no se pudo leer** (`sin_dato: true`: la réplica falló o la OC no está en ella). El tercero
 * nunca se pinta como «llegó todo».
 */
export interface RecepcionDeLaOc {
  /** Renglones de la OC en Kepler. */
  renglones: number;
  /** Renglones con pendiente mayor que cero: lo que todavía no llega. */
  sin_llegar: number;
  /** El folio de la OC, para nombrarla junto al faltante. */
  oc?: string | null;
  /** La requisición tiene OC, pero no se pudo leer cuánto llegó. */
  sin_dato?: boolean;
}

/** `completa`: llegó todo · `parcial`: falta algo · `sin_dato`: tiene OC y no se pudo leer · `no_aplica`: sin OC. */
export type EstadoRecepcionOc = 'completa' | 'parcial' | 'sin_dato' | 'no_aplica';

export function estadoDeRecepcion(r: RecepcionDeLaOc | null | undefined): EstadoRecepcionOc {
  if (!r) return 'no_aplica';
  if (r.sin_dato || !(r.renglones > 0)) return 'sin_dato';
  return r.sin_llegar > 0 ? 'parcial' : 'completa';
}

/**
 * Lo que dice la pantalla debajo del estado: «Faltan 40 de 41 renglones de la OC 0007572 por llegar», o «Sin dato
 * de lo que llegó de la OC» si no se pudo leer. `null` si llegó todo o si no hay OC.
 */
export function textoDeRecepcion(r: RecepcionDeLaOc | null | undefined): string | null {
  const e = estadoDeRecepcion(r);
  const deLaOc = r?.oc ? `de la OC ${r.oc}` : 'de la OC';
  if (e === 'sin_dato') return `Sin dato de lo que llegó ${deLaOc}`;
  if (e !== 'parcial') return null;
  const { renglones, sin_llegar } = r as RecepcionDeLaOc;
  // Visto en prod el 2026-12-17: una OC de un renglón decía «Falta 1 de 1 renglones».
  if (renglones === 1) return `Falta el único renglón ${deLaOc} por llegar`;
  return sin_llegar === 1
    ? `Falta 1 de ${renglones} renglones ${deLaOc} por llegar`
    : `Faltan ${sin_llegar} de ${renglones} renglones ${deLaOc} por llegar`;
}

/**
 * El rótulo del estado de una requisición recibida. «Recibida» sola quiere decir que llegó todo; cuando no se pudo
 * leer, el rótulo sigue siendo «Recibida» (la orden de entrada sí existe) y `textoDeRecepcion` lo dice debajo.
 */
export function rotuloRecibida(r: RecepcionDeLaOc | null | undefined): 'Recibida' | 'Recibida parcial' {
  return estadoDeRecepcion(r) === 'parcial' ? 'Recibida parcial' : 'Recibida';
}
