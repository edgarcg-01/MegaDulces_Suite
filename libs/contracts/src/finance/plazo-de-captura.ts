/**
 * `[CSU.49]` **El plazo para capturar en Kepler, en un solo lugar.** Lo leen Bancos (`motor-de-categoria`), el motor de
 * Cortes / Sucursales y sus dos pantallas (Cortes y Facturas de contado).
 *
 * Antes eran dos reglas para lo mismo: Bancos esperaba 5 días hábiles y Cortes 3 corridos. Medido en prod el 2026-12-15
 * (venta de octubre y noviembre): el dinero llega al banco en 2 días corridos de mediana y se captura en
 * Kepler en 5, así que con 3 corridos se marcaban 84 cortes al día y el 76 % de ese dinero ya estaba en el banco. Con 5
 * hábiles se marcan 34. Firmado por Edgar (D5, anexo FB §16).
 */

/** Días hábiles que puede tardar la captura en Kepler: dentro, «en plazo»; después, se marca. */
export const PLAZO_DE_CAPTURA = 5;

/**
 * Días hábiles (lunes a viernes) entre dos fechas `AAAA-MM-DD`, sin contar la primera. Un corte del viernes lleva 1 el
 * lunes. ⛔ Los festivos cuentan como hábiles: en la semana de un festivo el aviso se adelanta un día.
 */
export function diasHabiles(desde: string, hasta: string): number {
  const a = Date.parse(`${desde}T12:00:00Z`), b = Date.parse(`${hasta}T12:00:00Z`);
  if (!(b > a)) return 0;
  let n = 0;
  for (let t = a + 86400000; t <= b; t += 86400000) { const d = new Date(t).getUTCDay(); if (d !== 0 && d !== 6) n++; }
  return n;
}

/** ¿Pasó el plazo de captura? La MISMA pregunta en la lista, los filtros, la frase y la tira de cifras. */
export function pasoElPlazoDeCaptura(fecha: string, hoy: string, plazo: number = PLAZO_DE_CAPTURA): boolean {
  return diasHabiles(fecha, hoy) > plazo;
}
