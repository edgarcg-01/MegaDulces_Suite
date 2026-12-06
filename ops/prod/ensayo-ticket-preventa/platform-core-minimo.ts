/**
 * `[MCP.40.2.3]` Lo único de `@megadulces/platform-core` que usa el escritor del ticket de la preventa: la conexión por
 * servidor (con el contador de folios), la contabilidad de Kepler, el clon de filas y la factura no fiscal (plan, escritura y
 * revisión). No al barril: trae media API. ⛔ Si el escritor importa algo nuevo de platform-core y no se agrega aquí, el
 * paquete sale SIN esa función y sin una advertencia (esbuild no sabe si un import de TS es un tipo): `empaquetar.js` lo
 * comprueba contando las funciones que el escritor pide.
 */
export * from '../../../libs/platform-core/src/lib/kepler/kepler-servidor';
export * from '../../../libs/platform-core/src/lib/kepler/kepler-contable';
export * from '../../../libs/platform-core/src/lib/kepler/kepler-filas';
export * from '../../../libs/platform-core/src/lib/kepler/factura-no-fiscal.armador';
export * from '../../../libs/platform-core/src/lib/kepler/factura-no-fiscal.escritor';
export * from '../../../libs/platform-core/src/lib/kepler/factura-no-fiscal.revision';
