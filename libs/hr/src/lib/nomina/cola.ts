/**
 * `[NE.4.1]` — Qué de la cola del puente sigue esperando a alguien.
 *
 * El puente recalcula el empate por nombre en cada lectura y **no guarda los rechazos**
 * (`[NE.2.3]` regla 3). Un código que RH ligó a mano sigue sin empatar por nombre, así que el
 * puente lo vuelve a rechazar. Sin esta separación, la cola mostraría para siempre lo que ya se
 * resolvió, y quien la atiende no podría distinguir lo hecho de lo pendiente.
 *
 * Regla: un rechazo cuyo código tiene un alias **vigente** ya no espera a nadie, sale de la cola y
 * va a «resueltos». Un alias desactivado (corregido) no cuenta: el caso vuelve a esperar.
 */

/** Un alias vigente de un código, tal como lo leyó el servicio. */
export interface AliasVigente {
  readonly codigo: string;
  readonly userId: string;
}

export interface ColaSeparada<T> {
  readonly pendientes: T[];
  readonly resueltos: Array<{ caso: T; alias: AliasVigente }>;
}

/**
 * Parte los rechazos del puente en los que esperan y los que ya tienen alias vigente.
 * Conserva el orden de entrada en las dos listas. Si llega más de un alias para un código (no
 * debería: el índice único es parcial sobre los vigentes), manda el primero.
 */
export function separaCola<T extends { readonly codigo: string }>(
  rechazos: readonly T[],
  vigentes: readonly AliasVigente[],
): ColaSeparada<T> {
  const porCodigo = new Map<string, AliasVigente>();
  for (const a of vigentes) if (!porCodigo.has(a.codigo)) porCodigo.set(a.codigo, a);
  const pendientes: T[] = [];
  const resueltos: Array<{ caso: T; alias: AliasVigente }> = [];
  for (const r of rechazos) {
    const alias = porCodigo.get(r.codigo);
    if (alias) resueltos.push({ caso: r, alias });
    else pendientes.push(r);
  }
  return { pendientes, resueltos };
}
