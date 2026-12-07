/**
 * `[ICR.13+13.Q3]` Intervalo de Wilson para una proporción (aciertos de n revisados).
 *
 * ⭐ Vive en `libs/` y no dentro del inventario (regla 16, ADR-056): cualquier fase que mida una
 * proporción por muestra lo necesita, y el plan del inventario lo encontró sin casa (hallazgo H10).
 *
 * ⛔ Con n = 0 NO hay intervalo: devuelve `{ medido: false }`. Una muestra vacía no es «100 %» ni «0 %»;
 * es no medido (regla 11). Quien lo pinte como cumple está afirmando lo que no midió.
 *
 * Valor de control, del plan (anexo de fiabilidad, §«Con la suma de las muestras»): 95 de 100 → 88.8 %–97.8 %.
 */
export type IntervaloWilson =
  | { medido: true; aciertos: number; revisados: number; proporcion: number; inferior: number; superior: number; confianza: number }
  | { medido: false; motivo: string };

/** z para las confianzas que se usan; otra confianza se pasa como z explícito. */
const Z_POR_CONFIANZA: Record<number, number> = { 0.9: 1.6448536269514722, 0.95: 1.959963984540054, 0.99: 2.5758293035489004 };

export function intervaloWilson(aciertos: number, revisados: number, confianza = 0.95): IntervaloWilson {
  if (!Number.isInteger(aciertos) || !Number.isInteger(revisados) || aciertos < 0 || revisados < 0 || aciertos > revisados) {
    return { medido: false, motivo: `aciertos/revisados inválidos (${aciertos}/${revisados})` };
  }
  if (revisados === 0) return { medido: false, motivo: 'sin renglones revisados: la muestra está vacía' };
  const z = Z_POR_CONFIANZA[confianza];
  if (z === undefined) return { medido: false, motivo: `confianza no soportada: ${confianza}` };
  const n = revisados;
  const p = aciertos / n;
  const z2 = z * z;
  const denominador = 1 + z2 / n;
  const centro = (p + z2 / (2 * n)) / denominador;
  const medio = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denominador;
  return {
    medido: true,
    aciertos,
    revisados: n,
    proporcion: p,
    inferior: Math.max(0, centro - medio),
    superior: Math.min(1, centro + medio),
    confianza,
  };
}
