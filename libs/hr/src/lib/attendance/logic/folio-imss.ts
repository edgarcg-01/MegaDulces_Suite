/**
 * `[NE.4.3]` R3 — **EL FOLIO DEL IMSS DE UNA INCAPACIDAD.** Puro.
 *
 * NomiPAQ cuelga cada día de incapacidad de una tarjeta con el folio del IMSS; sin él, la Suite no
 * puede mandarla. El folio llega cuando la persona trae el papel, a veces días después: se puede
 * capturar con la incidencia o completarlo después, y se exige antes de mandar a NomiPAQ.
 *
 * Liberal al recibir la FORMA (espacios, guiones, minúsculas: «ab-123 456» es `AB123456`), estricto
 * con el significado: lo que no queda en dos letras y seis dígitos se rechaza, no se adivina.
 * La misma forma la exige la base (`attendance_incidents_imss_ck`).
 */

/** Los tipos de la Suite que llevan tarjeta de incapacidad en NomiPAQ. */
export const TIPOS_CON_FOLIO_IMSS: ReadonlySet<string> = new Set(['incapacidad', 'maternidad', 'riesgo_trabajo']);

export type CasoImss = 'inicial' | 'subsecuente';
export const CASOS_IMSS: readonly CasoImss[] = ['inicial', 'subsecuente'];

const FORMA = /^[A-Z]{2}[0-9]{6}$/;

/** «ab-123 456» → «AB123456». No valida: sólo quita lo que no es letra ni dígito y sube a mayúsculas. */
export const normalizaFolio = (v: unknown): string => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

export type FolioImss =
  | { ok: true; folio: string | null; caso: CasoImss | null }
  | { ok: false; error: string };

/**
 * El folio y el caso de una incapacidad, listos para guardar. Los dos vacíos es válido (llega después);
 * con folio, el caso es obligatorio, y al revés. En un tipo que no es incapacidad, no se acepta.
 */
export function validarFolioImss(tipo: string, folio: unknown, caso: unknown): FolioImss {
  const f = normalizaFolio(folio);
  const c = String(caso ?? '').trim();
  if (!f && !c) return { ok: true, folio: null, caso: null };
  if (!TIPOS_CON_FOLIO_IMSS.has(tipo)) {
    return { ok: false, error: 'El folio del IMSS sólo va en incapacidad, maternidad o riesgo de trabajo.' };
  }
  if (!FORMA.test(f)) return { ok: false, error: 'El folio del IMSS son dos letras y seis números, como AB123456.' };
  if (!(CASOS_IMSS as readonly string[]).includes(c)) {
    return { ok: false, error: 'Indica si es la incapacidad inicial o una subsecuente.' };
  }
  return { ok: true, folio: f, caso: c as CasoImss };
}
