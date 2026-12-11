/**
 * Puente: el plan de la factura no fiscal (`[CSU.38]`) se mudó a `@megadulces/platform-core` el 2026-12-05 (`[MCP.40.1.2]`, ADR-056) porque ahora lo usa
 * también la preventa de comercial, que no puede importar finanzas. Se queda para que sus importadores de finanzas
 * no cambien; lo nuevo importa de `@megadulces/platform-core`.
 */
export {
  CATALOGO_UD12_MEDIDO,
  columnasCabecera,
  columnasRenglon,
  polizaDeLaFactura,
  motivoParaNoConvertir,
  planFacturaNoFiscal,
} from '@megadulces/platform-core';
export type {
  CatalogoUD12,
  RenglonParaConvertir,
  TicketParaConvertir,
  DireccionCliente,
  MaestroDelCliente,
  CapturaFactura,
  CierreTicket,
  PlanFacturaNoFiscal,
  ResultadoPlan,
  OpcionesFactura,
} from '@megadulces/platform-core';
