// `[PDV.MOS]` El turno de una caja SIN registrar. Con la caja registrada, el turno vive en su libro y vuelve solo al
// recargar; sin registrar vivía sólo en la pantalla: recargar, reiniciar o entrar a otro módulo pedía contar el fondo otra
// vez, y el ticket guardado quedaba detrás de ese conteo (pruebas en sucursal del 2026-12-22). Se guarda en el equipo, por
// sucursal, y se deja de usar en cuanto la caja se registra: entonces manda el libro.

/** `sucursal` = la que se eligió en este equipo, para no pedirla en cada recarga (sólo si la persona no trae la suya). */
export const CLAVE_SUCURSAL_DE_LA_CAJA = 'md.caja.sucursal';
export const claveTurnoDePractica = (sucursal: string): string => 'md.caja.turno-de-practica.' + sucursal;

export interface TurnoDePractica<T> {
  v: 1;
  sucursal: string;
  /** Cuándo se abrió (ISO): la pantalla dice la hora, y el día si no es de hoy. */
  abierto_at: string;
  turno: T;
  efectivo_vendido: number;
  /** El número del ticket en curso: al volver, el folio sigue y no regresa a P-000001. */
  numero: number;
}

/** Lo guardado, sólo si está entero y es de esta sucursal; cualquier otra cosa es `null`, nunca un turno a medias. */
export function leerTurnoDePractica<T extends { cajera: string; fondo: number; retiros: unknown[] }>(raw: string | null, sucursal: string): TurnoDePractica<T> | null {
  if (!raw) return null;
  try {
    const x = JSON.parse(raw) as TurnoDePractica<T>;
    const ok = x?.v === 1 && x.sucursal === sucursal && Number.isFinite(Date.parse(x.abierto_at))
      && typeof x.turno?.cajera === 'string' && Number.isFinite(x.turno.fondo) && x.turno.fondo > 0 && Array.isArray(x.turno.retiros)
      && Number.isFinite(x.efectivo_vendido) && Number.isInteger(x.numero) && x.numero >= 1;
    return ok ? x : null;
  } catch {
    return null;
  }
}
