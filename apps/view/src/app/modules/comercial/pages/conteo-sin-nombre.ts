/**
 * ⛔ `[EA.1.5]` Lo anotado «sin nombre» (el código no casó con ningún producto) ya lo guardó el servidor y lo nombra el
 * supervisor. No es un pendiente del contador: antes contaba en «Falta que hagas algo», en «NO suben solas» y en «así
 * como están, no entran al folio», tres afirmaciones falsas para quien acababa de leer «el supervisor se lo pone».
 *
 * La misma regla que `esSinNombre` de `inventory-offline.service.ts`, sobre las filas que ya trae la bandeja de
 * ambiguos (todas `estado: 'ambiguo'` y sin subir): primero el dato del servidor, luego la deducción (sin candidatos).
 */
export function esAmbiguoSinNombre(a: { guardada_sin_nombre?: boolean | null; candidatos?: readonly unknown[] | null }): boolean {
  return a.guardada_sin_nombre === true || !(a.candidatos?.length);
}

/** La línea neutra: cuántas se anotaron sin nombre y quién les pone nombre. Sin rojo, sin pedirle nada al contador. */
export function textoDeSinNombre(n: number): string {
  if (n <= 0) return '';
  return n === 1
    ? '1 producto anotado sin nombre: el supervisor le pone nombre.'
    : `${n} productos anotados sin nombre: el supervisor les pone nombre.`;
}
