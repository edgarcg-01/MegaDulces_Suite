/**
 * Puente: la revisión de la factura no fiscal (`[CSU.39]`) se mudó a `@megadulces/platform-core` el 2026-12-05
 * (`[MCP.40.2.3]`, ADR-056) junto con el escritor que revisa, porque ahora la usa también el ensayo de la preventa de
 * comercial, que no puede importar finanzas. Se queda para que el ensayo de CSU no cambie; lo nuevo importa de
 * `@megadulces/platform-core`.
 */
export { revisarEscrituraFacturaNoFiscal } from '@megadulces/platform-core';
