/**
 * `[PQ.112.13]` El alcance de «Recibir camión» es el del área almacén (Edgar, 2026-12-16: «sólo debe salir la sucursal
 * correspondiente según su usuario»). Sin área, el servicio de alcance usa la regla general de cada puesto, y la de
 * Compras abre las nueve sucursales: quien compra para todas y recibe en una sola tiene su regla de almacén aparte.
 */
export const AREA_RECEPCION = 'almacen';

/** Con qué alcance lee una orden quien pregunta: quien recibe, su sucursal de almacén; Compras, todas las que compra. */
export const areaDe = (pide?: { decide?: boolean }): string | undefined => (pide?.decide ? undefined : AREA_RECEPCION);
