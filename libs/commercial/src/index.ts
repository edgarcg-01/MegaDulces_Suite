// @megadulces/commercial — barrel público.
// Dominio Comercial: clientes, almacenes, pricing, inventario, órdenes
// (state machine + reserva/consumo atómico), analytics, alerts, recomendaciones,
// promociones, productos, catalog-search, televenta, portal AI order,
// ticket OCR. Depende solo de platform-core
// + contracts. NO importa trade ni logistics.

export * from './lib/commercial-customers/commercial-customers.module';
export * from './lib/commercial-warehouses/commercial-warehouses.module';
export * from './lib/commercial-pricing/commercial-pricing.module';
export * from './lib/commercial-profitability/commercial-profitability.module';
export * from './lib/commercial-profitability/commercial-profitability.service';
export * from './lib/commercial-commissions/commercial-commissions.module';
export * from './lib/commercial-commissions/commercial-commissions.service';
export * from './lib/commercial-route-profit/commercial-route-profit.module';
export * from './lib/commercial-route-profit/route-profit.service';
export * from './lib/commercial-inventory/commercial-inventory.module';
// `[VAC.D4]` La frescura por sucursal del carril `ods_live_hot` (lo que el verificador declara como
// «datos al»). Se exporta el lector que ya usan existencia y precios, en vez de escribir otra copia.
// Dos líneas y no `export { a, type B }`: `check-commit-wiring` no reconoce el `type` en línea.
export { lecturaDeSucursales } from './lib/commercial-inventory/stock-state';
export type { SucursalStock, LecturaSucursal } from './lib/commercial-inventory/stock-state';
// [CANON.7.2] La existencia del ODS con la forma de la copia: la usan también las composiciones de apps/api.
export { EXISTENCIA_ODS_SQL, existenciaOds } from './lib/commercial-inventory/stock-state';
export * from './lib/commercial-receiving/commercial-receiving.module';
// [SDB.1] Salidas de bodega, submódulo de Almacén.
export * from './lib/commercial-bodega-exits/commercial-bodega-exits.module';
export * from './lib/commercial-expiry-reviews/commercial-expiry-reviews.module';
// [FLT] Lista de faltantes: la venta que NO ocurrió, reportada desde el piso.
export * from './lib/commercial-stockouts/commercial-stockouts.module';
export * from './lib/commercial-stockouts/floor-stockouts.service';
// [BP] Bitácora de retiros en caja: Kepler exige contraseña de supervisor y no guarda el hecho.
export * from './lib/commercial-pos-voids/commercial-pos-voids.module';
// `[PDV.R0b]` Las cajas de mostrador de la Suite y su libro de eventos.
export * from './lib/commercial-pos/commercial-pos.module';
export * from './lib/commercial-pos-voids/pos-line-voids.service';
export * from './lib/commercial-standard-cost/commercial-standard-cost.module';
export * from './lib/commercial-standard-cost/standard-cost.service';
// [MKT.1] Acuerdos con proveedor (formato MKTN001) y su expediente por plaza.
// NO confundir con commercial-promotions, que es el motor de PRECIO de los pedidos.
export * from './lib/commercial-promo-agreements/commercial-promo-agreements.module';
export * from './lib/commercial-promo-agreements/promo-agreements.service';
// [PAM.1.7] R1.3 El plan anual del proveedor con Mercadotecnia.
export * from './lib/commercial-supplier-plans/commercial-supplier-plans.module';
export * from './lib/commercial-supplier-plans/supplier-plans.service';
export * from './lib/commercial-orders/commercial-orders.module';
export * from './lib/commercial-payments/commercial-payments.module';
export * from './lib/commercial-home-delivery/commercial-home-delivery.module';
export * from './lib/commercial-home-delivery/commercial-home-delivery.service';
export * from './lib/commercial-rider-liquidation/commercial-rider-liquidation.module';
// Fase SU.2 — pool de pedidos por surtir + olas de surtido (ADR-067)
export * from './lib/commercial-picking/commercial-picking.module';
// [NP.7] Catálogo digital: levantamiento de fichas de producto desde el celular.
export * from './lib/product-sheets/product-sheets.module';
// [PQ.94] Compras › Temporadas: calendario de temporadas y productos de cada una.
export * from './lib/temporadas/temporadas.module';
// [PQ.3.4] Compras › Calendario de compras: reglas de revisión por alcance y la marca del día.
export * from './lib/purchase-calendar/purchase-calendar.module';
// [PQ.3.8] Compras › Proveedores › Citas: la agenda de reuniones con el proveedor.
export * from './lib/supplier-meetings/supplier-meetings.module';
// [PQ.157] Compras › validar el costo al aplicar: cada renglón contra su OC y la decisión de Compras.
export * from './lib/application-cost/application-cost.module';
// [PQ.149] Compras › el aviso de entrega: la factura del proveedor emparejada con sus OC antes del camión.
export * from './lib/supplier-delivery-notice/supplier-delivery-notice.module';
// [PQ.3.10] Compras › Proveedores › Acuerdos: lo que se decide en una reunión, con dueño y fecha.
export * from './lib/supplier-agreements/supplier-agreements.module';
// `[PQ.3.9]` Compras › Proveedores › Revisión.
export * from './lib/supplier-reviews/supplier-reviews.module';
// `[PQ.3.13]` Compras › Proveedores › Citas › Visitas por WhatsApp.
export * from './lib/supplier-visits/supplier-visits.module';
// `[PQ.3.32]` Compras › Proveedores › los contactos del proveedor en su ficha, por papel.
export * from './lib/supplier-contacts/supplier-contacts.module';
export * from './lib/commercial-picking/picking.service';
export * from './lib/warehouse-orders/warehouse-orders.module';
export * from './lib/warehouse-locations/warehouse-locations.module';
// [MCP.1] Mesa de Control de Preventa (pedido PD- + documento de Kepler).
export * from './lib/presale-control/presale-control.module';
// [MCP.3] + [MCP.8] Surtido de preventa por pedido y avance para la vendedora.
export * from './lib/presale-picking/presale-picking.module';
// [MCP.3.8] Cliente nuevo: alta en la Suite y liga con su clave de Kepler.
export * from './lib/new-customers-kepler/new-customers-kepler.module';
// `[ALC]` Alta de clientes: constancia del SAT → solicitud → crédito → liga con Kepler.
export * from './lib/customer-onboarding/customer-onboarding.module';
export * from './lib/commercial-carga/commercial-carga.module';
export * from './lib/commercial-analytics/commercial-analytics.module';
export * from './lib/commercial-replenishment/commercial-replenishment.module';
export * from './lib/commercial-movements/commercial-movements.module';
export * from './lib/commercial-bi-almacen/commercial-bi-almacen.module';
export * from './lib/commercial-sales-documents/commercial-sales-documents.module';
export * from './lib/commercial-sales-documents/commercial-sales-documents.service';
export * from './lib/commercial-tickets/commercial-tickets.module';
export * from './lib/commercial-tickets/commercial-tickets.service';
export * from './lib/commercial-tickets/customer-report.service';
export * from './lib/commercial-labels/commercial-labels.module';
export * from './lib/commercial-alerts/commercial-alerts.module';
export * from './lib/commercial-recommendations/commercial-recommendations.module';
export * from './lib/commercial-intelligence/commercial-intelligence.module';
export * from './lib/commercial-promotions/commercial-promotions.module';
export * from './lib/commercial-products/commercial-products.module';
// [CPK.1.3] Cambios de costo y precio de un producto: proponer, ver el plan y decidir (en R1 no escribe en Kepler).
export * from './lib/product-price-changes/product-price-changes.module';
export * from './lib/commercial-catalog-search/commercial-catalog-search.module';
export * from './lib/commercial-catalog-search/commercial-catalog-search.service';
export * from './lib/commercial-televenta/commercial-televenta.module';
export * from './lib/commercial-quotes/commercial-quotes.module';
export * from './lib/commercial-quotes/commercial-quotes.service';
export * from './lib/commercial-quotes/quote-pricing.service';
export * from './lib/commercial-stock-reservation/commercial-stock-reservation.module';
export * from './lib/commercial-stock-reservation/stock-reservation.service';
export * from './lib/commercial-trust/commercial-trust.module';
export * from './lib/commercial-trust/contact-trust-engine.service';
export * from './lib/commercial-route-control/commercial-route-control.module';
export * from './lib/commercial-vendor-sales/commercial-vendor-sales.module';
export * from './lib/commercial-vendor-routes/commercial-vendor-routes.module';
export * from './lib/commercial-tracking/commercial-tracking.module';
export * from './lib/portal-ai-order/portal-ai-order.module';
export * from './lib/ticket-extractor/ticket-extractor.module';
export * from './lib/commercial-telemetry/commercial-telemetry.module';
export * from './lib/commercial-push/commercial-push.module';
export * from './lib/commercial-push/commercial-push.service';
export * from './lib/supplier-payment-obligations/commercial-supplier-payment-obligations.module';
export * from './lib/supplier-payment-obligations/supplier-payment-obligations.service';

// Servicios expuestos para el composition root (binding modules de los Ports).
export * from './lib/commercial-orders/commercial-orders.service';
export * from './lib/commercial-customers/commercial-customers.service';
export * from './lib/commercial-alerts/alerts.service';
export * from './lib/entity-ref/entity-ref.module';
export * from './lib/entity-ref/entity-ref.types';

// [MKT.6] La otra mitad de la pregunta que abre [MKT.1]: el expediente prueba que la promoción
// se EJECUTÓ; esto mide si SIRVIÓ, leyendo la venta del ERP contra una línea base.
export * from './lib/commercial-promo-sellout/commercial-promo-sellout.module';
export * from './lib/commercial-promo-sellout/promo-sellout.service';
export * from './lib/mkt-ranking/mkt-ranking.module';
export * from './lib/mkt-ranking/mkt-ranking.service';
export * from './lib/mkt-ranking/mkt-ranking.logic';
