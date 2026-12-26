/**
 * [PDV.SEG] S19 — Un retiro no saca más efectivo del que el libro dice que hay en la gaveta.
 *
 * Reportado el 2026-12-21: la caja aceptaba cualquier retiro, aunque fuera mayor que el fondo más lo cobrado en
 * efectivo menos lo ya retirado. Ese retiro deja lo esperado del corte en negativo y esconde un faltante: el dinero
 * «retirado» de más nunca estuvo en la gaveta. El retiro sigue siendo a ciegas: la caja lo rechaza sin decir cuánto hay.
 */
export function retiroCabe(monto: number, esperado: number): boolean {
  // En centavos enteros: 0.1 + 0.2 no es 0.3 en coma flotante, y un retiro de todo lo que hay debe caber.
  return Math.round(monto * 100) <= Math.round(esperado * 100);
}
