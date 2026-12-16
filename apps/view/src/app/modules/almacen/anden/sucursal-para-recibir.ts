import type { SucursalParaRecibir } from '@megadulces/contracts';

/**
 * `[PQ.112.13]` A qué sucursal entra «Recibir camión», sin preguntar lo que el sistema ya sabe (ley 13).
 *
 * Sólo cuentan las sucursales que el servidor dice que esta persona puede recibir (su alcance del área almacén):
 *  · la que escogió en la pantalla, si está entre ellas;
 *  · si no, la suya (`warehouse_code`), si está entre ellas;
 *  · si no, la única que tiene;
 *  · si no, ninguna: la pantalla le pide escoger entre las suyas, o le dice que no tiene.
 *
 * Mientras no llega la lista (`null`), ninguna: no se abre una sucursal que quizá no le toca.
 */
export function sucursalDeEntrada(
  permitidas: readonly SucursalParaRecibir[] | null,
  propia: string | null | undefined,
  elegida: string | null | undefined,
): string | null {
  if (!permitidas) return null;
  const esta = (c: string | null | undefined): c is string => !!c && permitidas.some((s) => s.codigo === c.trim());
  if (esta(elegida)) return elegida.trim();
  if (esta(propia)) return propia.trim();
  return permitidas.length === 1 ? permitidas[0].codigo : null;
}

/**
 * La etiqueta de la caja sale en el equipo que guarda, y sólo si es una PC (tiene mouse): la TSC del andén está
 * conectada a la PC. En el teléfono no se imprime (el navegador abriría un PDF sin impresora).
 */
export function imprimeEnEsteEquipo(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(any-pointer: fine)').matches;
}
