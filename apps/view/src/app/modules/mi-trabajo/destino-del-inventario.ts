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
  /** Folio que la persona está contando, o `null`. */
  conteo: string | null;
  /** Folio 13+13 en que recuenta (o supervisa), o `null`. */
  recuento: { id: string; recuenta: boolean } | null;
  /** ¿Tiene productos del seguimiento a su nombre? */
  seguimiento: boolean;
}

export function destinoDelInventario(v: InventarioVivo): string[] | null {
  if (v.conteo) return ['/almacen/inventory/count'];
  if (v.recuento) return v.recuento.recuenta ? ['/almacen/inventory/recuento'] : ['/almacen/inventory/sessions', v.recuento.id, 'trece'];
  if (v.seguimiento) return ['/almacen/inventory/seguimiento'];
  return null;
}
