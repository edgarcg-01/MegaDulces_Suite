/**
 * `[ICR.8E.36]` «1 captura», «3 capturas»: la cuenta con su palabra, sin «captura(s)». Una sola pieza para las pantallas
 * del inventario.
 */
export const cuantos = (n: number, uno: string, varios: string): string => `${n.toLocaleString('es-MX')} ${n === 1 ? uno : varios}`;
