import { fechaHoraMx } from '../../../core/utils/mx-date';

/**
 * ⭐ `[ICR.R3d]` **Lo que le pasó al folio**, en palabras (ley 3). Lo pinta el detalle del folio; lo arma el
 * servidor con el rastro que escribe la base en cada cambio de estado (`getProgress().historial`). Puro.
 */

/** Un cambio de estado tal como lo manda el servidor. */
export interface CambioDelFolio {
  en: string;
  /** `null` = el folio nació. */
  de: string | null;
  a: string;
  /** El nombre de la persona; `null` = nadie lo declaró o ya no se encuentra. */
  quien: string | null;
  motivo: string | null;
}

/** El estado del folio en palabras: el mismo nombre en el encabezado y en el historial (regla 17). */
export const NOMBRE_DEL_ESTADO: Record<string, string> = {
  open: 'Abierto',
  counting: 'Contando',
  review: 'Revisión',
  ready_to_reconcile: 'Por reconciliar',
  reconciled: 'Reconciliado',
  cancelled: 'Cancelado',
};
export const nombreDelEstado = (s?: string | null): string => NOMBRE_DEL_ESTADO[s ?? ''] ?? s ?? '';

/** `dd/MM HH:mm`, hora de México. Vacío si no se puede leer. */
export function cuandoCorto(en: string | null | undefined): string {
  return fechaHoraMx(en).replace(/^(\d{2}\/\d{2})\/\d{4} /, '$1 ');
}

export interface RenglonDelHistorial {
  cuando: string;
  /** «Se abrió · Contando» o «Contando → Cancelado». */
  que: string;
  quien: string;
  motivo: string | null;
}

export function renglonesDelHistorial(h: readonly CambioDelFolio[] | null | undefined): RenglonDelHistorial[] {
  return (h ?? []).map((c) => ({
    cuando: cuandoCorto(c.en),
    que: c.de == null ? `Se abrió · ${nombreDelEstado(c.a)}` : `${nombreDelEstado(c.de)} → ${nombreDelEstado(c.a)}`,
    quien: c.quien?.trim() || 'Sin nombre',
    motivo: c.motivo?.trim() || null,
  }));
}

/** Quién canceló, cuándo y por qué, del último cambio a «Cancelado». `null` si el historial no lo tiene. */
export function cancelacionDelHistorial(
  h: readonly CambioDelFolio[] | null | undefined,
): { quien: string | null; cuando: string; motivo: string | null } | null {
  const c = [...(h ?? [])].reverse().find((x) => x.a === 'cancelled');
  if (!c) return null;
  return { quien: c.quien?.trim() || null, cuando: cuandoCorto(c.en), motivo: c.motivo?.trim() || null };
}
