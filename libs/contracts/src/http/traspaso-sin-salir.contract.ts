/**
 * `[PQ.198]` **Por qué un traspaso aprobado no salió a Kepler, leído en un solo lugar.**
 *
 * El motor escribe el motivo en `kepler_error` (o, si lo cerró, en `rejection_reason`); Compras lo lee en
 * «Lo pedido» y en la ficha, y la sucursal en Autoabasto. Los inicios fijos viven aquí para que quien
 * escribe y quien lee no se separen: si el motor cambia una palabra, la pantalla deja de reconocerlo.
 */

/** Inicio del motivo del freno contra lo ya pedido (DT38). Con él, la ficha ofrece «Mandar de todos modos». */
export const MOTIVO_PEDIDO_REPETIDO = 'Ya se pidió en Kepler';

/** Inicio del motivo con que el sistema cierra un traspaso que no salió a tiempo (DT39). */
export const MOTIVO_TRASPASO_NO_EJECUTADO = 'No salió a Kepler';

/** Inicio del motivo del tope diario de escrituras por servidor. */
export const MOTIVO_TOPE_DIARIO = 'Tope diario del servidor';

/** Inicio del motivo cuando el envío falló al confirmar: puede o no estar en Kepler. */
export const MOTIVO_NO_SE_SABE = 'No se sabe si quedó en Kepler';

/**
 * Por qué no salió, en el orden en que se leen: primero lo que pide una decisión de Compras
 * (`repetido`, `error`), después lo que espera solo.
 */
export const CAUSAS_SIN_SALIR = ['repetido', 'error', 'por_confirmar', 'tope', 'sin_conexion', 'apagada', 'por_enviar'] as const;
export type CausaSinSalir = typeof CAUSAS_SIN_SALIR[number];

/** Las que se resuelven abriendo la ficha. Las demás salen o se cierran sin que nadie haga nada. */
export const CAUSAS_QUE_PIDEN_DECISION: ReadonlySet<CausaSinSalir> = new Set(['repetido', 'error']);

/**
 * La causa de un traspaso aprobado sin folio, por su `kepler_error`. Sin motivo = todavía no hay un
 * intento registrado (recién aprobado, o se cayó el proceso entre aprobar y mandar): se está mandando.
 */
export function causaSinSalir(keplerError: string | null | undefined): CausaSinSalir {
  const m = (keplerError ?? '').trim();
  if (!m) return 'por_enviar';
  if (m.startsWith(MOTIVO_PEDIDO_REPETIDO)) return 'repetido';
  if (m.startsWith(MOTIVO_NO_SE_SABE)) return 'por_confirmar';
  if (m.startsWith(MOTIVO_TOPE_DIARIO)) return 'tope';
  if (/no contestó|no tiene conexión con Kepler/.test(m)) return 'sin_conexion';
  if (/apagad|sin configurar/i.test(m)) return 'apagada';
  return 'error';
}

/**
 * ¿Lo cerró el sistema porque no salió (DT39)? Sin persona y con su motivo fijo. `rechazadaPor` ausente
 * (una lista que no lo trae) no se toma por persona: decide el motivo.
 */
export function cerradoPorNoSalir(r: { estado: string; rejection_reason?: string | null; rejected_by?: string | null }): boolean {
  return r.estado === 'cancelled' && !r.rejected_by && (r.rejection_reason ?? '').startsWith(MOTIVO_TRASPASO_NO_EJECUTADO);
}

const FECHA_MX = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' });
const DIA_ES = new Intl.DateTimeFormat('es-MX', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });

/**
 * El día en que vence (DT39): al terminar el día siguiente a la aprobación, en hora de México. «vie 18 de
 * dic». `null` sin fecha de aprobación legible. Es la misma cuenta que `plazoSql` del motor.
 */
export function diaDelCierre(aprobada: string | Date | null | undefined): string | null {
  if (!aprobada) return null;
  const d = new Date(aprobada);
  if (Number.isNaN(d.getTime())) return null;
  const [y, m, dd] = FECHA_MX.format(d).split('-').map(Number);
  return DIA_ES.format(new Date(Date.UTC(y, m - 1, dd + 1, 12)));
}
