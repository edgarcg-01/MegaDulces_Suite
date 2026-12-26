/**
 * ⛔ `[EA.1.5]` + `[ICR.SEG.8]` **A dónde entra quien tiene trabajo vivo del inventario**: contar, recontar, el panel
 * del supervisor o la lista del seguimiento que Prevención le designó. La auto-entrada de «Mi trabajo» lo usa en lugar
 * de la única puerta de la persona.
 *
 * Por qué existe el seguimiento aquí: medido el 2026-12-11 con el bundle de prod a 390 px, una persona de piso con una
 * sola puerta (sólo la llave de contar) y 68 productos por recontar entraba directo al conteo del inventario y nunca
 * veía su lista: la consulta del seguimiento no participaba en la decisión.
 *
 * El orden es el del evento: un conteo vivo primero, luego el recuento del folio, y al final el seguimiento, que dura
 * días.
 */
export interface InventarioVivo {
  /** `[ICR.FL.E1]` La puerta de la tarjeta del inventario (`tarjeta-del-inventario.ts`), o `null`: portada y auto-entrada dicen lo mismo. */
  tarjeta: string[] | null;
  /** ¿Tiene productos del seguimiento a su nombre? */
  seguimiento: boolean;
}

export function destinoDelInventario(v: InventarioVivo): string[] | null {
  return v.tarjeta ?? (v.seguimiento ? ['/almacen/inventory/seguimiento'] : null);
}
