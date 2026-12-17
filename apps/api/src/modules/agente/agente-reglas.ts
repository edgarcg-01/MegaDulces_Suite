/**
 * `[PAS.2.1]` Reglas puras del proxy al agente (ADR-137). Viven aparte del controlador para
 * probarlas sin levantar Nest.
 */

/** El mismo tope que aplica el pod (`ops/agente/reglas.mjs`); aquí se frena antes de cruzar la red. */
export const MAX_CARACTERES_PREGUNTA = 4_000;

/** El Service `agente` del namespace `prod` (`ops/k3s/45-agente.deployment.yaml`). */
export const AGENTE_URL_POR_OMISION = 'http://agente:8080';

/**
 * Quién pregunta, para la bitácora del pod. Sale del JWT, nunca del cuerpo: el navegador no
 * decide a nombre de quién queda la pregunta.
 */
export function quienPregunta(user?: { username?: string; full_name?: string } | null): string {
  const nombre = (user?.username || user?.full_name || '').trim();
  return (nombre || 'desconocido').slice(0, 80);
}
