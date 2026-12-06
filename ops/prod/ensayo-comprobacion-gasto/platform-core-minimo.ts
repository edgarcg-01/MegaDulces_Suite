/**
 * `[PGP.123]` G.10 Lo único de `@megadulces/platform-core` que el escritor del gasto usa: la conexión por servidor y
 * el contador de folios. El ensayo empaquetado apunta el alias aquí y no al barril, que trae media API.
 */
export * from '../../../libs/platform-core/src/lib/kepler/kepler-servidor';
export * from '../../../libs/platform-core/src/lib/kepler/kepler-folio';
// [MCP.40.1.2] La contabilidad de Kepler (póliza, kdc126, kdxg, kdcn26) se mudó de finanzas a platform-core. Sin esta
// línea el paquete salía SIN esas funciones y sin una sola advertencia (esbuild no sabe si un import de TS es un tipo).
export * from '../../../libs/platform-core/src/lib/kepler/kepler-contable';
// [MCP.40.2] El ayudante que clona filas de Kepler se mudó de finanzas a platform-core: sin esta línea el paquete sale
// SIN esas funciones y sin una advertencia.
export * from '../../../libs/platform-core/src/lib/kepler/kepler-filas';
