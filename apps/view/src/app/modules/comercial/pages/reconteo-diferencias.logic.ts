import type { Diferencias13, MotivoPrevencion13 } from '../components/trece-mas-trece.api';

/**
 * ⭐ `[ICR.RD3c]` Lo que la pantalla del supervisor del 13+13 dice del conteo y reconteo de diferencias (D30–D34').
 *
 * ⛔ Vocabulario: en esta app «hora de corte» es el momento en que se toma lo que dice Kepler (al abrir, o al cortar el
 * preconteo). El cierre del reconteo de diferencias (D33) es otro acto: en pantalla se dice «cerrar el recuento», nunca
 * «hora de corte» (regla 17 de la hoja: una palabra por concepto).
 */

/** Los motivos en el orden en que se leen: primero lo que el reconteo probó, al final lo que no alcanzó a recontarse. */
export const MOTIVOS_DE_PREVENCION: readonly { motivo: MotivoPrevencion13; texto: string }[] = [
  { motivo: 'reconteo_no_cuadra', texto: 'El recuento tampoco cuadró' },
  { motivo: 'no_se_encontro', texto: 'Kepler lo tiene y nadie lo encontró' },
  { motivo: 'sobrante', texto: 'Sobrante: Kepler no lo tenía' },
  { motivo: 'sin_equivalencia', texto: 'Se recontó en una unidad sin equivalencia' },
  { motivo: 'corte', texto: 'No se recontó antes de cerrar el recuento' },
];

/** Los renglones de «Pasa a Prevención»: sólo los motivos con productos. Suman `prevencion.total`. */
export function renglonesDePrevencion(d: Diferencias13 | null | undefined): { motivo: MotivoPrevencion13; texto: string; productos: number }[] {
  if (!d) return [];
  return MOTIVOS_DE_PREVENCION.map((m) => ({ ...m, productos: d.prevencion.por_motivo[m.motivo] ?? 0 })).filter((r) => r.productos > 0);
}

/**
 * (D32) La calidad del conteo de una persona, en palabras: «Recuento: coincidió en 3 de 4 ubicaciones». `null` si no le
 * recontaron ninguna (no se afirma calidad sin reconteo: ni «0 de 0» ni 100 %).
 */
export function textoDeCalidad(d: Diferencias13 | null | undefined, userId: string): string | null {
  const q = d?.calidad.find((c) => c.user_id === userId);
  if (!q || q.revisados <= 0) return null;
  return `Recuento: coincidió en ${q.aciertos} de ${q.revisados} ${q.revisados === 1 ? 'ubicación' : 'ubicaciones'}`;
}

/**
 * Se ofrece «Cerrar recuento» cuando el servidor dice que quien mira puede y el acta todavía no cumple. Con el acta que
 * cumple ya no hay reconteo vivo: no hay nada que mandar a Prevención por falta de tiempo, y lo siguiente es firmar.
 * Depende del estado del acta, no de si quien mira firma.
 */
export function seOfreceCerrarReconteo(d: Diferencias13 | null | undefined, actaCumple: boolean, firmada: boolean): boolean {
  return !!d && d.puede_cortar && !d.corte && !actaCumple && !firmada;
}
