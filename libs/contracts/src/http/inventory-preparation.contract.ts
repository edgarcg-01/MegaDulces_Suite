/**
 * `[ICR.8E.24]` `[ICR.8E.25]` **La revisión del día anterior**: qué le falta a una sucursal para poder contarse.
 *
 * Nace del inventario de 8 Esquinas (2026-12-27): anaqueles fuera del folio, una entrada sin aplicar en Kepler y el
 * inventario real apagado se descubrieron con la gente ya formada. Cada punto dice su estado, qué se midió y quién lo
 * resuelve. ⛔ Lo que no se pudo leer es `no_medido`: nunca se pinta como listo.
 */
export type EstadoDePreparacion = 'listo' | 'falta' | 'revisar' | 'no_medido';

export type ClaveDePreparacion = 'mapa' | 'entradas' | 'kepler' | 'folio' | 'real' | 'traspasos' | 'sin_lugar' | 'apagados' | 'bodega';

export interface PuntoDePreparacion {
  clave: ClaveDePreparacion;
  estado: EstadoDePreparacion;
  titulo: string;
  /** Lo que se midió, en palabras. */
  detalle: string;
  /** Qué hacer y a quién le toca. `null` = nada: está listo. */
  resuelve: string | null;
}

export interface PreparacionDeSucursal {
  warehouse_id: string;
  almacen: string;
  /** Cuándo se midió (ISO). */
  medido_en: string;
  /** Primero lo que falta, luego lo que conviene revisar, lo que no se midió y al final lo listo. */
  puntos: PuntoDePreparacion[];
}

/** Un producto con existencia en Kepler y sin lugar en el mapa. Primero los que más valor guardan (el valor no viaja). */
export interface ProductoSinLugar {
  product_id: string;
  sku: string | null;
  nombre: string;
  marca: string | null;
}
