/**
 * Puente: el ayudante que clona filas de Kepler se mudó a `@megadulces/platform-core` el 2026-12-05 (`[MCP.40.2]`,
 * ADR-056) porque ahora lo usa también la preventa de comercial, que no puede importar finanzas. Se queda para que sus
 * importadores de finanzas no cambien; lo nuevo importa de `@megadulces/platform-core`.
 */
export { setDe, clonarFila, insertarFila, vacioDeTipo, insertarCompleta, sumarAcumuladoAcreedor } from '@megadulces/platform-core';
export type { AcumuladoAcreedor } from '@megadulces/platform-core';
