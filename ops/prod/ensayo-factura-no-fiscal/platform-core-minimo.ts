/**
 * `[CSU.40]` Lo único de `@megadulces/platform-core` que el escritor de la factura no fiscal usa: la conexión por
 * servidor, la contabilidad de Kepler y el plan de la factura (que se mudó de finanzas a platform-core el 2026-12-05,
 * `[MCP.40.1.2]`). ⛔ Con el mínimo del traspaso el paquete salía SIN `planFacturaNoFiscal` y sin una sola advertencia
 * (esbuild no sabe si un import de TS es un tipo): el ensayo llegó hasta el plan en el Kepler vivo y ahí dijo
 * «planFacturaNoFiscal2 is not defined». `empaquetar.js` ahora lo comprueba antes de entregar el archivo.
 */
export * from '../../../libs/platform-core/src/lib/kepler/kepler-servidor';
export * from '../../../libs/platform-core/src/lib/kepler/kepler-contable';
export * from '../../../libs/platform-core/src/lib/kepler/factura-no-fiscal.armador';
// [MCP.40.2] (#720) El escritor parte la conversión en preparar y escribir, y viven en platform-core.
export * from '../../../libs/platform-core/src/lib/kepler/factura-no-fiscal.escritor';
export * from '../../../libs/platform-core/src/lib/kepler/kepler-folio';
export * from '../../../libs/platform-core/src/lib/kepler/factura-no-fiscal.revision';
