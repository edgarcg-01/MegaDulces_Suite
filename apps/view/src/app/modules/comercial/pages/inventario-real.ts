/**
 * ⭐ `[ICR.R6c]` (D43, Edgar 2026-12-16) El inventario real por sucursal, del lado de la pantalla «Abrir folio».
 *
 * Un total que no es de prueba se abre sólo donde el inventario real está encendido; se enciende cuando el simulacro
 * de esa sucursal está aprobado. El servidor lo niega igual (409 `INVENTARIO_REAL_APAGADO`): acá se dice ANTES de
 * que la persona llene el diálogo, y quien tiene la llave lo enciende ahí mismo.
 */

/** Lo que contesta `GET commercial/inventory/counts/real/:warehouseId`. */
export type EstadoDelInventarioReal = 'encendido' | 'apagado' | 'no_aplica' | 'sin_tabla';

export interface EstadoDeLaSucursal {
  warehouse_id: string;
  sucursal: string | null;
  estado: EstadoDelInventarioReal;
  nota: string | null;
  updated_at: string | null;
  updated_by: string | null;
}

/** ¿Este folio choca con el interruptor? Sólo un total que no es de prueba, y sólo si se SABE que está apagado. */
export function realApagadoParaEsteFolio(f: { tipo: string; prueba: boolean; estado: EstadoDelInventarioReal | null | undefined }): boolean {
  if (f.tipo !== 'full' || f.prueba) return false;
  return f.estado === 'apagado' || f.estado === 'sin_tabla';
}

export const MOTIVO_REAL_APAGADO = 'El inventario real está apagado aquí: marca «Folio de prueba» o pide que lo enciendan.';
