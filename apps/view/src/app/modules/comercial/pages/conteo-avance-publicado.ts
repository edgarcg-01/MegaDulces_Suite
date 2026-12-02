/**
 * `[ICR.T0]` **Lo que la pantalla del contador publica de su avance.**
 *
 * ## El defecto
 *
 * `refreshProgress()` se suscribía sin manejar el error, y la plantilla pintaba
 * `progress()?.mine ?? 0`. Si la consulta fallaba —o mientras todavía no contestaba— la persona
 * leía «llevas **0** · el folio **0/0**»: un fallo de lectura dibujado como cero
 * (Estándar 1.3, regla 11 del repo). Cero contados y «no sé cuántos» son cosas distintas, y
 * la persona decide distinto con cada una.
 *
 * ## La regla
 *
 * - Sin lectura (todavía no llega, o falló): **«—»**, nunca 0.
 * - Si falló, se **dice** y se ofrece reintentar. Si había una lectura anterior se conserva,
 *   pero el aviso dice que no está al día.
 * - Un número que no es número (llega `null`, `NaN`, texto) también es «—».
 */

/** Lo que contesta `GET :id/count-progress` y la pantalla publica. */
export interface AvanceDelContador {
  mine: number | string | null | undefined;
  counted: number | string | null | undefined;
  total: number | string | null | undefined;
}

export interface AvancePublicado {
  llevas: string;
  contados: string;
  total: string;
  /** `true` = no hay lectura que mostrar (las tres cifras son «—»). */
  sinLeer: boolean;
  /** El aviso a pintar, o `null` si la última lectura salió bien. */
  aviso: string | null;
}

export const SIN_DATO = '—';

function cifra(v: unknown): string {
  if (v === null || v === undefined || v === '') return SIN_DATO;
  const n = Number(v);
  return Number.isFinite(n) ? String(n) : SIN_DATO;
}

export function avancePublicado(p: AvanceDelContador | null | undefined, fallo: boolean): AvancePublicado {
  if (!p) {
    return {
      llevas: SIN_DATO,
      contados: SIN_DATO,
      total: SIN_DATO,
      sinLeer: true,
      aviso: fallo ? 'No se pudo leer el avance del folio.' : null,
    };
  }
  return {
    llevas: cifra(p.mine),
    contados: cifra(p.counted),
    total: cifra(p.total),
    sinLeer: false,
    aviso: fallo ? 'No se pudo actualizar el avance: es el de la última lectura.' : null,
  };
}
