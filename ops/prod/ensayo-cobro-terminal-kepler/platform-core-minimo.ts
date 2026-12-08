/**
 * `[CB.103]` Lo único de `@megadulces/platform-core` que el escritor del cobro usa (copia del ensayo del traspaso): la conexión por servidor y
 * la contabilidad de Kepler (póliza, kdc126), que se mudó de finanzas a platform-core el 2026-12-05. El alias apuntaba
 * directo a `kepler-servidor.ts`; con la mudanza el paquete salía SIN las funciones contables y sin una sola
 * advertencia (esbuild no sabe si un import de TS es un tipo). No al barril: trae media API.
 */
export * from '../../../libs/platform-core/src/lib/kepler/kepler-servidor';
export * from '../../../libs/platform-core/src/lib/kepler/kepler-contable';
// [MCP.40.2] El ayudante que clona filas de Kepler se mudó de finanzas a platform-core: sin esta línea el paquete sale
// SIN esas funciones y sin una advertencia.
export * from '../../../libs/platform-core/src/lib/kepler/kepler-filas';
