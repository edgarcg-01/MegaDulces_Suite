/**
 * `[ICR.13+13.O6.C3]` La pausa del alto temprano (D-F10) en el teléfono del contador.
 *
 * Cuando 4 de los primeros 5 contadores salen escalados, el motor detiene el reparto de anaqueles unos minutos y la
 * cola contesta `estado: 'pausado'` con `pausa.hasta`. La pantalla mostraba el motivo y ahí se quedaba: «Pidiendo tu
 * siguiente anaquel» sólo ocurre al iniciar la jornada, y el botón «Reintentar» sólo sale si falló la red. Terminada
 * la pausa, la persona no tenía cómo pedir su anaquel sin salir y volver a entrar.
 *
 * Aquí viven las dos decisiones, sin DOM, para poder probarlas: cuándo volver a pedir solo y qué hora decir.
 */

/** Nunca se vuelve a pedir antes de esto: un reloj adelantado en el teléfono pediría en ráfaga. */
export const ESPERA_MINIMA_MS = 20_000;
/**
 * Ni más tarde que esto: un reloj atrasado dejaría a la persona esperando de más, y el motor puede levantar la pausa
 * antes. Tres o cuatro preguntas en una pausa no le pesan a nadie.
 */
export const ESPERA_MAXIMA_MS = 5 * 60_000;
/** Un respiro después de la hora: pedir en el segundo exacto encontraría la pausa todavía puesta. */
export const MARGEN_MS = 2_000;
/** Si la hora de la pausa no se puede leer, se pregunta otra vez en un minuto. */
export const ESPERA_SIN_HORA_MS = 60_000;

/**
 * En cuántos milisegundos el teléfono vuelve a pedir anaquel por su cuenta. `null` = no hay pausa: no se arma nada.
 * El reloj que manda es el del servidor (cada respuesta trae la pausa vigente); el del teléfono sólo decide cuándo
 * volver a preguntar, y por eso va acotado por los dos lados.
 */
export function esperaDeLaPausa(pausa: { hasta: string } | null | undefined, ahora: number): number | null {
  if (!pausa) return null;
  const hasta = Date.parse(pausa.hasta);
  if (!Number.isFinite(hasta)) return ESPERA_SIN_HORA_MS;
  return Math.min(ESPERA_MAXIMA_MS, Math.max(ESPERA_MINIMA_MS, hasta - ahora + MARGEN_MS));
}

/** La hora en que se reanuda el reparto, en hora de México («10:35»). `null` si no se puede leer: no se inventa. */
export function horaDeLaPausa(pausa: { hasta: string } | null | undefined): string | null {
  if (!pausa) return null;
  const hasta = Date.parse(pausa.hasta);
  if (!Number.isFinite(hasta)) return null;
  return new Intl.DateTimeFormat('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Mexico_City' }).format(new Date(hasta));
}

/**
 * `[ICR.PB.4]` Quien pide anaquel en un folio en preconteo sin tener la bodega reservada espera el corte. El teléfono
 * vuelve a pedir solo cada minuto, y ofrece «Pedir anaquel»: antes se quedaba con el aviso del preconteo después del
 * corte, sin botón y sin volver a pedir. `null` = no espera nada.
 */
export const ESPERA_DEL_CORTE_MS = 60_000;
export function esperaDelCorte(estado: string | null | undefined): number | null {
  return estado === 'preconteo' ? ESPERA_DEL_CORTE_MS : null;
}
