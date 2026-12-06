/**
 * `[MCP.40.2]` Lo único de `@megadulces/platform-core` que el escritor de la solicitud de gasto usa: la conexión por
 * servidor (que trae el contador de folios) y el ayudante que clona filas de Kepler, que se mudó de finanzas a
 * platform-core el 2026-12-05. El alias apuntaba directo a `kepler-servidor.ts`; con la mudanza el paquete salía SIN el
 * ayudante y sin una sola advertencia (esbuild no sabe si un import de TS es un tipo). No al barril: trae media API.
 */
export * from '../../../libs/platform-core/src/lib/kepler/kepler-servidor';
export * from '../../../libs/platform-core/src/lib/kepler/kepler-filas';
