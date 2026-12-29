/**
 * El candado con el que el libro de la caja escribe de uno en uno. Lo usan la caja de tienda (`LibroCajaService`) y la de
 * ruta (`VentaRutaService`).
 */

/**
 * Exclusión mutua entre pestañas. Web Locks sólo existe en un contexto seguro: en `http://` (el nodo de la LAN) cae a
 * un candado de esta pestaña, y la otra capa —el almacén rechaza un consecutivo repetido— frena el doble entre dos.
 */
export function candadoDelNavegador(locks: LockManager | undefined = globalThis.navigator?.locks) {
  let cola: Promise<unknown> = Promise.resolve();
  return <T>(nombre: string, fn: () => Promise<T>): Promise<T> => {
    if (locks?.request) return locks.request(nombre, { mode: 'exclusive' }, fn) as Promise<T>;
    const corre = cola.then(fn, fn);
    cola = corre.catch(() => undefined);
    return corre;
  };
}

/** ¿Falló porque otra pestaña ya escribió ese consecutivo? Entonces se vuelve a armar con el último nuevo. */
export function esConsecutivoTomado(e: unknown): boolean {
  const n = (e as { name?: string; inner?: { name?: string } })?.name;
  return n === 'ConstraintError' || (e as { inner?: { name?: string } })?.inner?.name === 'ConstraintError';
}
