/**
 * ⭐ `[ICR.Z1.29]` **El capitán del folio se cambia desde la pantalla** (`POST :id/captain`).
 *
 * Inventario de Yurécuaro, 2-dic: Edgar pidió ser el líder (capitán) de INV-2026-00023 y no había por
 * dónde: se hizo con SQL directo en prod. El capitán ve todas las zonas, reparte zonas y firma el acta
 * (`exigirSupervisorDelFolio` en la compuerta). Aquí, la regla pura de quién puede serlo.
 */

/** Lo que el endpoint responde: el capitán que quedó. */
export interface CapitanDelFolio {
  captain_user_id: string | null;
  username: string | null;
  nombre: string | null;
}

export type MotivoSinCapitan = 'folio_cerrado' | 'persona_no_existe' | 'persona_inactiva';

/** Estados en los que el folio todavía se supervisa (y por eso su capitán todavía importa). */
export const ESTADOS_CON_CAPITAN: readonly string[] = ['counting', 'review'];

/** ¿Se puede poner a esta persona de capitán de este folio? Puro. */
export function motivoParaNoSerCapitan(
  folio: { status: string },
  persona: { activo: boolean | null } | null | undefined,
): MotivoSinCapitan | null {
  if (!ESTADOS_CON_CAPITAN.includes(folio.status)) return 'folio_cerrado';
  if (!persona) return 'persona_no_existe';
  if (persona.activo !== true) return 'persona_inactiva';
  return null;
}

/**
 * ⛔ `[ICR.8E.7]` **El capitán no cuenta su propio folio.** Quien cuenta queda ciego (`NoContadorDelFolioGuard`): pierde
 * el panel y no puede firmar. Pasó el 27-dic: al capitán lo agregaron como contador y el folio se quedó sin quien lo
 * cerrara hasta que otra cuenta lo quitó. Se avisa en los dos sentidos, antes de guardar.
 */
export const CAPITAN_NO_CUENTA = 'CAPITAN_NO_CUENTA';

/** El capitán entre los que ENTRAN a contar (quien ya estaba se puede quedar o quitar). Puro. */
export function capitanEntraAContar(capitanId: string | null | undefined, entran: readonly string[]): boolean {
  return !!capitanId && entran.includes(capitanId);
}

export const mensajeCapitanACuenta = (nombre: string): string =>
  `${nombre} es el capitán de este folio. Si cuenta, deja de ver el panel y no puede firmar el acta. Nombra primero a otro capitán, o quítalo de la lista.`;

export const mensajeContadorACapitan = (nombre: string): string =>
  `${nombre} está contando este folio, y quien cuenta no ve el panel ni firma el acta. Quítalo primero de los contadores, o elige a otra persona.`;

/** El mensaje para la persona, en palabras. */
export const MENSAJE_SIN_CAPITAN: Record<MotivoSinCapitan, string> = {
  folio_cerrado: 'El folio ya no se está contando ni revisando: su capitán ya no se cambia.',
  persona_no_existe: 'Esa persona no existe.',
  persona_inactiva: 'Esa persona no está activa: actívala primero en Personas.',
};
