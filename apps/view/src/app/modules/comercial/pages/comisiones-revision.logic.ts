import type { RevisionDeCorridaRD, RevisionRD } from '../comercial.service';

/**
 * `[RD.C3.14]` La revisión de Prevención, vista desde la quincena. Pura, para probarla sin pantalla.
 *
 * ⛔ Esto sólo decide qué OFRECER. Quien manda es el disparador de la base: sin visto bueno de esta
 * corrida, aprobar falla con 409 y la pantalla muestra su texto.
 */

/**
 * - `sin_leer`: todavía no llega o no se pudo leer. No se ofrece aprobar ni revisar a ciegas.
 * - `sin_revisar`: nadie la ha revisado.
 * - `visto_bueno` / `devuelta`: la última revisión de ESTA corrida.
 */
export type EstadoRevision = 'sin_leer' | 'sin_revisar' | 'visto_bueno' | 'devuelta';

export function estadoRevision(rev: RevisionDeCorridaRD | null, runId: string): EstadoRevision {
  if (!rev || rev.run_id !== runId) return 'sin_leer';
  if (!rev.vigente) return 'sin_revisar';
  return rev.vigente.verdict;
}

/** La revisión vigente, sólo si es de esta corrida. */
export function revisionDe(rev: RevisionDeCorridaRD | null, runId: string): RevisionRD | null {
  return rev && rev.run_id === runId ? rev.vigente : null;
}

/** Revisiones de corridas anteriores de la misma catorcena: se volvió a calcular después de revisarla. */
export function revisionesAnteriores(rev: RevisionDeCorridaRD | null, runId: string): number {
  if (!rev || rev.run_id !== runId) return 0;
  return rev.historial.filter((h) => h.run_id !== runId).length;
}

/** ¿Esta persona dio el visto bueno vigente? Entonces no la aprueba (lo frena también la base). */
export function revisoYo(rev: RevisionDeCorridaRD | null, runId: string, yo: string | null): boolean {
  const v = revisionDe(rev, runId);
  return !!yo && !!v && v.verdict === 'visto_bueno' && v.created_by === yo;
}

/** Devolver exige decir qué revisar: lo mismo que pide el servidor (5 letras o más). */
export function motivoValido(nota: string): boolean {
  const n = nota.trim().length;
  return n >= 5 && n <= 1000;
}
