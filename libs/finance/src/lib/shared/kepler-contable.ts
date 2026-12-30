/**
 * Puente: la contabilidad interna de Kepler se mudó a `@megadulces/platform-core` el 2026-12-05 (`[MCP.40.1.2]`, ADR-056) porque ahora lo usa
 * también la preventa de comercial, que no puede importar finanzas. Se queda para que sus importadores de finanzas
 * no cambien; lo nuevo importa de `@megadulces/platform-core`.
 */
export {
  tablaPolizaDelMes,
  movimientosDePoliza,
  columnasKdc126,
  columnaAbonoKdxg,
  columnaCargoKdxg,
  filasKdc126,
  movimientosKdc126,
  periodoKdcn26,
  padresDelDepartamento,
  movimientosKdcn26,
  tablaCuentasDe,
  tablaCentrosDe,
  periodoSinAbrir,
} from '@megadulces/platform-core';
export type {
  PolizaKepler,
  MovimientoCuenta,
  MovimientoCentroDeCosto,
} from '@megadulces/platform-core';
