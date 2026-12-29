import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { CacheModule } from '@nestjs/cache-manager';
import { createKeyv } from '@keyv/redis';
import Keyv from 'keyv';
import { TenantCacheModule, LIMITADORES, LimitadorDePeticionesGuard } from '@megadulces/platform-core';
import { ThrottlerModule } from '@nestjs/throttler';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
// ServeStaticModule + join removidos — nginx sirve el SPA, NestJS solo /api/*.
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { SchedulerOwnershipService } from './scheduler-ownership.service';
import { AuthModule } from './modules/auth/auth.module';
import { DatabaseModule } from '@megadulces/platform-core';
import { VectorDatabaseModule } from '@megadulces/platform-core';
import { Neo4jModule } from '@megadulces/platform-core';
import { AbilityModule } from '@megadulces/platform-core';
import { ScopeModule } from '@megadulces/platform-core';
import { UsersModule } from '@megadulces/trade';
import { DailyCapturesModule } from '@megadulces/trade';
import { PlanogramsModule } from '@megadulces/trade';
import { CatalogsModule } from '@megadulces/trade';
// Fase K — AI product match en captures wizard paso 5.
import { AiProductMatcherModule, BusinessDefinitionsModule, BuzonesAdminModule, ChecklistsModule, WorkOrdersModule } from '@megadulces/platform-core';
// Fase V — OCR del ticket del vendedor (Claude Haiku vision + matcher).
import { TicketExtractorModule, CommercialCustomersModule, CommercialWarehousesModule, CommercialPricingModule, CommercialProfitabilityModule, CommercialStandardCostModule, CommercialCommissionsModule, CommercialRouteProfitModule, CommercialInventoryModule, CommercialReceivingModule, CommercialBodegaExitsModule, CommercialExpiryReviewsModule, CommercialStockoutsModule, CommercialPosVoidsModule, CommercialPosModule, CommercialPromoAgreementsModule, CommercialSupplierPlansModule, CommercialPromoSelloutModule, MktRankingModule, CommercialReplenishmentModule, CommercialMovementsModule, CommercialLabelsModule, CommercialSalesDocumentsModule, CommercialBiAlmacenModule, CommercialTicketsModule, EntityRefModule, CommercialOrdersModule, CommercialPaymentsModule, CommercialHomeDeliveryModule, CommercialRiderLiquidationModule, CommercialPickingModule, WarehouseOrdersModule, WarehouseLocationsModule, PresaleControlModule, PresalePickingModule, NewCustomersKeplerModule, CustomerOnboardingModule, ProductSheetsModule, TemporadasModule, PurchaseCalendarModule, SupplierMeetingsModule, SupplierAgreementsModule, SupplierReviewsModule, SupplierVisitsModule, SupplierContactsModule, ApplicationCostModule, SupplierDeliveryNoticeModule, CommercialCargaModule, CommercialAnalyticsModule, CommercialAlertsModule, CommercialRecommendationsModule, CommercialIntelligenceModule, CommercialPromotionsModule, CommercialProductsModule, ProductPriceChangesModule, PortalAiOrderModule, CommercialCatalogSearchModule, CommercialTeleventaModule, CommercialQuotesModule, CommercialStockReservationModule, CommercialTrustModule, CommercialRouteControlModule, CommercialVendorSalesModule, CommercialVendorRoutesModule, CommercialTrackingModule, CommercialTelemetryModule, CommercialPushModule, CommercialSupplierPaymentObligationsModule } from '@megadulces/commercial';
import { ScoringModule } from '@megadulces/trade';
import { ScoringV2Module } from '@megadulces/trade';
import { ReportsModule } from '@megadulces/trade';
import { CommercialMapModule } from '@megadulces/trade';
import { SupervisorAiModule } from '@megadulces/trade';
import { StoresModule } from '@megadulces/trade';
import { VisitsModule } from '@megadulces/trade';
import { DailyAssignmentsModule } from '@megadulces/trade';
import { CronModule } from './modules/cron/cron.module';
import { DataModule } from '@megadulces/trade';
import { ScheduleModule } from '@nestjs/schedule';
import { LoggerModule } from 'nestjs-pino';
import { WebSocketModule } from '@megadulces/trade';
// Multi-tenant modules (nueva DB) — registrados condicionalmente via ENABLE_MULTITENANT
import { NewDatabaseModule } from '@megadulces/platform-core';
import { QueueModule } from '@megadulces/platform-core';
import { TenantModule } from '@megadulces/platform-core';
import {
  TenantContextInterceptor, UsageMetricsInterceptor, USAGE_METRICS_DB, KNEX_NEW_DB,
} from '@megadulces/platform-core';
import { JwtAuthGuard } from '@megadulces/platform-core';
import { RolesGuard } from '@megadulces/platform-core';
import { AuthMtModule } from './modules/auth-mt/auth-mt.module';
import { TenantsAdminModule } from './modules/tenants-admin/tenants-admin.module';
import { DbHealthModule } from './modules/db-health/db-health.module';
import { AgenteModule } from './modules/agente/agente.module';
// Fase B — Core comercial (corre dentro del toggle multi-tenant)
// [CE.2] Costo estandar de Kepler por producto. Recableado: el modulo y su export ya vienen
// en ESTE commit, que es la condicion que dejo escrita el descableado de las 11:25.
// [RD.57] Rentabilidad de Ruta Directa: utilidad bruta + km del GPS + gasto del dpto.
// [FLT] Lista de faltantes — el piso reporta la venta que NO ocurrió (ningún feed puede verla).
// [BP] Bitácora de retiros en caja — Kepler autentica el retiro con supervisor y no lo guarda.
// [MKT.1] Acuerdos con proveedor (formato MKTN001) + expediente de evidencia por plaza.
// [MKT.6] La otra mitad: el expediente prueba que se EJECUTÓ, esto mide si SIRVIÓ (venta del
// ERP contra una línea base del mismo largo). Sólo lectura y sin permisos nuevos.
// [MKT.10] Ranking de promociones e incentivos de Marketing (reemplaza el Excel semanal).
// Resolvedor universal de refs — "todo es clickeable" (/compras/entradas, /compras/compras-360)
// Fase LM.1 — cobros sobre pedidos (multi-método)
// Fase LM.2 — intake de pedidos a domicilio
// Fase LM.5 — corte de caja del repartidor (arqueo)
// [NP.7] Catálogo digital: levantamiento de fichas desde el celular.
// [PQ.94] Compras › Temporadas.
// [PQ.3.4] Compras › Calendario de compras.
// Fase M — Motor de Inteligencia: Customer 360 (feature store) + NBA (motor de decisión)
// Fase E — Remote Manager / Televenta
// Cierre de ruta — tickets venta/carga/combustible del vendedor (port Automation_RD)
// Captura del vendedor — líneas de venta (OCR ticket) ancladas a la tienda
// Observabilidad del Portal B2B (Web Vitals, errores, funnel)
// Web Push del Portal B2B (notificaciones de pedido / promos)
// Fase TP (ADR-064) — Obligaciones a proveedor de mercancía (Compras), alimenta Calendario de Pagos
// Fase TP.7 (ADR-064) — Catálogo de cuentas de pago a proveedor + workflow de aprobación
// Fase J — Logística
import { LogisticsFleetModule } from '@megadulces/logistics';
import { LogisticsConfigModule } from '@megadulces/logistics';
import { LogisticsShipmentsModule } from '@megadulces/logistics';
import { LogisticsErpShipmentsModule } from '@megadulces/logistics';
import { LogisticsGuidesModule } from '@megadulces/logistics';
import { LogisticsTripClosureModule } from '@megadulces/logistics';
import { LogisticsFleetCostModule } from '@megadulces/logistics';
import { LogisticsExpensesModule } from '@megadulces/logistics';
import { LogisticsPayrollModule } from '@megadulces/logistics';
// RD.4 — gasto de flota de Ruta Directa
import { LogisticsRouteExpensesModule } from '@megadulces/logistics';
import { LogisticsAnalyticsModule } from '@megadulces/logistics';
// Fase J.8 — Migración desde repo origen: checklists, photos (Cloudinary), reports (jspdf)
import { LogisticsChecklistsModule } from '@megadulces/logistics';
import { LogisticsPhotosModule } from '@megadulces/logistics';
import { LogisticsReportsModule } from '@megadulces/logistics';
// Fase J12.0 — Carta Porte 3.1 (CFDI Traslado vía PAC)
import { LogisticsCartaporteModule } from '@megadulces/logistics';
// Fase J12.3 — Optimización de ruta (solver heurístico)
import { LogisticsRoutingModule } from '@megadulces/logistics';
// Fase LT — Rastreo de flota GPS (MagniTracking / GPS-Server.net)
import { LogisticsTrackingModule } from '@megadulces/logistics';
// MAAT (ADR-028) — AI de Finanzas: base de conocimiento (+ motor/chat en sprints siguientes)
import { FinanceSupplierPaymentAccountsModule, FinanceMaatModule, FinanceExpenseProofsModule, FinanceExpenseComprobacionesModule, FinanceExpedienteGastoModule, FinanceExpenseAreasModule, FinanceBankModule, FinancePolizasModule, FinancePurchaseBookModule, FinanceCollectionDepositsModule, FinanceCustomerLedgerModule, FinanceSupplierPaymentProofsModule, FinanceGoodsReceiptProofsModule, FinancePaymentProgramModule, FinanceCajaGeneralModule, FinanceCancelledDocsModule, FinanceCortesSucursalesModule, FinanceCreditoDepositosModule, FinanceFacturaGlobalModule, FinanceFacturaGlobalPedidosModule, FinanceGlobalDeMasModule, FinanceCreditorStatementsModule, FinanceTripPayModule, FinanceFeedNotifyModule, FinancePaymentCalendarModule, FinanceBudgetModule, FinanceCaosModule, FinanceContpaqiModule } from '@megadulces/finance';
import { FiscalListasModule } from '@megadulces/fiscal';
import { FiscalVaultModule } from '@megadulces/fiscal';
import { FiscalJobsModule } from '@megadulces/fiscal';
import { FiscalDescargaModule } from '@megadulces/fiscal';
import { FiscalCfdiModule } from '@megadulces/fiscal';
import { FiscalConciliacionModule } from '@megadulces/fiscal';
import { FiscalDiotModule } from '@megadulces/fiscal';
import { FiscalEstatusModule } from '@megadulces/fiscal';
import { FiscalContabilidadModule } from '@megadulces/fiscal';
import { FiscalMaterialidadModule } from '@megadulces/fiscal';
import { FiscalImpuestosModule } from '@megadulces/fiscal';
import { FiscalEmisionModule } from '@megadulces/fiscal';
import { ReconciliationModule } from '@megadulces/reconciliation';
import { ServiceDeskModule } from '@megadulces/service-desk';
import { HrModule } from '@megadulces/hr';
// Fase F (ADR-006/007/034) — Comercio conversacional por WhatsApp (canal + cola + estado).
import { WhatsAppModule } from '@megadulces/whatsapp';
// F.2 — binding del Port conversacional → catálogo commercial (DI inversion).
import { CommerceConversationBindingModule } from './composition/commerce-conversation.binding.module';
import { BankCaptureBindingModule } from './composition/bank-capture.binding.module';
import { RecruitmentBotBindingModule } from './composition/recruitment-bot.binding.module';
import { RecruitmentOutboundBindingModule } from './composition/recruitment-outbound.binding.module';
// MAAT.9 (3.0 P2) — binding del Port de notificación de Maat → canal de alertas commercial.
import { FinanceNotifierBindingModule } from './composition/finance-notifier.binding.module';
import { MailerBindingModule } from './composition/mailer.binding.module';
import { ServiceDeskChannelsBindingModule } from './composition/service-desk-channels.binding.module';
import { HealthNotifierBindingModule } from './composition/health-notifier.binding.module';
import { ReconNotifierBindingModule } from './composition/recon-notifier.binding.module';
// FISCAL.1.1 — binding del Port de consolidación de hallazgos → Maat (finance.findings).
import { FinanceFindingsSinkBindingModule } from './composition/finance-findings-sink.binding.module';
// [RD.C2.8] Comisiones pide y firma sus solicitudes de gasto por la puerta de Finanzas.
import { CommissionExpenseRequestBindingModule } from './composition/commission-expense-request.binding.module';
import { CfdiEstatusBindingModule } from './composition/cfdi-estatus.binding.module';
// [PQ.3.9] La ficha de Revisión (commercial) pregunta el saldo del proveedor a Finanzas (ECA) sin cruzar la frontera.
import { SupplierBalanceBindingModule } from './composition/supplier-balance.binding.module';
import { InvoiceIssuerBindingModule } from './composition/invoice-issuer.binding.module';
// Composition root: liga ORDER_FULFILLMENT_PORT (contracts) ← CommercialOrdersService.
// Permite que logística dispare el fulfill sin importar commercial (DI inversion).
import { OrderFulfillmentBindingModule } from './composition/order-fulfillment.binding.module';
import { CustomerProvisioningBindingModule } from './composition/customer-provisioning.binding.module';
import { KeplerConsolidadoModule } from './modules/kepler-consolidado/kepler-consolidado.module';
// `[CAH.1.2]` Caja de ahorro: vive en la app porque necesita `hr` y `finance`, que los límites de Nx
// no dejan verse entre sí.
import { CajaDeAhorroModule } from './modules/caja-de-ahorro/caja-de-ahorro.module';
import { StoreModule } from './modules/store/store.module';
import { KpModule } from './modules/kp/kp.module';
import { CatalogoInternoModule } from './modules/catalogo-interno/catalogo-interno.module';
import { DevProjectsModule } from './modules/dev-projects/dev-projects.module';

// Toggle para incluir los módulos multi-tenant sin romper la app legacy.
// Setear ENABLE_MULTITENANT=true en .env para activarlos.
const multitenantModules = process.env.ENABLE_MULTITENANT === 'true'
  ? [
      NewDatabaseModule,
      TenantModule,
      // [ID.2] Alcance de datos (ADR-050). Va ACA, dentro del toggle y DESPUES de
      // TenantModule: `ScopeService` inyecta `TenantContextService`, que es global
      // pero SOLO existe si TenantModule se registro antes. Declarado arriba (junto
      // a AbilityModule) Nest lo inicializaba primero y la app no arrancaba:
      // `UnknownDependenciesException: ScopeService (KNEX_CONNECTION, ?)`.
      // Es la misma trampa de orden de carga que ya documenta CLAUDE.md para el
      // JWT: con @Global() el orden de registro sigue mandando.
      ScopeModule,
      AuthMtModule,
      TenantsAdminModule,
      DbHealthModule,
      // `[PAS.2.1]` Pregúntale a la Suite: proxy al pod `agente` (ADR-137).
      AgenteModule,
      CommercialCustomersModule,
      CommercialWarehousesModule,
      CommercialPricingModule,
      CommercialProfitabilityModule,
      // [CE.2] Costo estandar de Kepler por producto (solo lectura sobre analytics).
      CommercialStandardCostModule,
      CommercialCommissionsModule,
      CommercialRouteProfitModule,
      CommercialInventoryModule,
      CommercialReceivingModule,
      // [SDB.1] Salidas de bodega: el almacenista registra lo que sale de la bodega (submódulo de Almacén).
      CommercialBodegaExitsModule,
      CommercialExpiryReviewsModule,
      CommercialStockoutsModule,
      // [DEV] Desarrolladores › Proyectos (bitácora del equipo, tablas devtools.* con RLS).
      DevProjectsModule,
      CommercialPosVoidsModule,
      // `[PDV.R0b]` Las cajas de mostrador de la Suite y su libro de eventos (ADR-135).
      CommercialPosModule,
      CommercialPromoAgreementsModule,
      CommercialSupplierPlansModule, // [PAM.1.7] R1.3 el plan del proveedor
      CommercialPromoSelloutModule,
      MktRankingModule,
      CommercialOrdersModule,
      CommercialPaymentsModule,
      CommercialHomeDeliveryModule,
      CommercialRiderLiquidationModule,
      CommercialPickingModule,
      ProductSheetsModule,
      TemporadasModule,
      PurchaseCalendarModule,
      // [PQ.3.8] Proveedores › Citas: la agenda de reuniones con el proveedor.
      SupplierMeetingsModule,
      // [PQ.3.10] Proveedores › Acuerdos: lo que se decide en una reunión, con dueño y fecha.
      SupplierAgreementsModule,
      // [PQ.3.9] Proveedores › Revisión: a quién le debemos la revisión de negocio y su ficha.
      SupplierReviewsModule,
      // [PQ.3.13] Proveedores > Citas > Visitas por WhatsApp: horario de visitas, ofrecer horarios y pedir visita.
      SupplierVisitsModule,
      // [PQ.3.32] Proveedores > la ficha: los contactos del proveedor por papel (ejecutivo, cobranza, MKT, gerente).
      SupplierContactsModule,
      // [PQ.157] Validar el costo al aplicar: la decisión de Compras por renglón.
      ApplicationCostModule,
      // [PQ.149] El aviso de entrega: proponer, confirmar, ver y cancelar.
      SupplierDeliveryNoticeModule,
      WarehouseOrdersModule,
      // [UB.1] Ubicaciones de mercancía (Fase UB, ADR-090).
      WarehouseLocationsModule,
      // [MCP.1] Mesa de Control de Preventa.
      PresaleControlModule,
      PresalePickingModule,
      // [MCP.3.8] Cliente nuevo: bandeja para ligarlo con su clave de Kepler.
      NewCustomersKeplerModule,
      // [ALC] Alta de clientes desde la constancia del SAT (o a mano) → crédito → liga con Kepler.
      CustomerOnboardingModule,
      CommercialCargaModule,
      CommercialAnalyticsModule,
      CommercialReplenishmentModule,
      EntityRefModule,
      CommercialMovementsModule,
      CommercialBiAlmacenModule,
      CommercialSalesDocumentsModule,
      CommercialTicketsModule,
      CommercialLabelsModule,
      CommercialAlertsModule,
      CommercialRecommendationsModule,
      CommercialIntelligenceModule,
      CommercialPromotionsModule,
      CommercialProductsModule,
      // [CPK.1.3] Cambios de costo y precio: Compras propone, uno de los cuatro aprueba (D4). En R1 no escribe en Kepler.
      ProductPriceChangesModule,
      PortalAiOrderModule,
      CommercialCatalogSearchModule,
      CommercialTeleventaModule,
      // [E.12] Cotizaciones de mayoreo — submódulo de Telemarketing.
      CommercialQuotesModule,
      CommercialStockReservationModule,
      CommercialTrustModule,
      CommercialRouteControlModule,
      CommercialVendorSalesModule,
      CommercialVendorRoutesModule,
      CommercialTrackingModule,
      CommercialTelemetryModule,
      CommercialPushModule,
      CommercialSupplierPaymentObligationsModule,
      FinanceSupplierPaymentAccountsModule,
      // Binding del Port ANTES de logística (provee el token global que inyecta).
      OrderFulfillmentBindingModule,
      // Binding del Port de provisioning de clientes (StoresService lo inyecta @Optional).
      CustomerProvisioningBindingModule,
      LogisticsFleetModule,
      LogisticsConfigModule,
      LogisticsShipmentsModule,
      LogisticsErpShipmentsModule,
      LogisticsGuidesModule,
      LogisticsTripClosureModule,
      LogisticsFleetCostModule,
      LogisticsExpensesModule,
      LogisticsPayrollModule,
      LogisticsRouteExpensesModule,
      LogisticsAnalyticsModule,
      LogisticsChecklistsModule,
      LogisticsPhotosModule,
      LogisticsReportsModule,
      LogisticsCartaporteModule,
      LogisticsRoutingModule,
      LogisticsTrackingModule,
      FinanceNotifierBindingModule,
      ReconNotifierBindingModule,
      // DBH.3 — correo saliente. @Global(): va ANTES de quien lo inyecta (db-health), igual que el
      // resto de los bindings. Sin SMTP_* configurado queda apagado y no rompe el arranque.
      MailerBindingModule,
      // [MS.2.6] Canales de la Mesa de Servicio (campana en vivo). @Global(): va ANTES de ServiceDeskModule.
      ServiceDeskChannelsBindingModule,
      // OBS.5.2 — el mismo aviso por un canal que VIBRA. El correo se lee cuando se abre el correo;
      // el incidente del 27-ago tardó 6 días en descubrirse y la meta de la fase es < 15 min.
      // Sin DB_HEALTH_ALERT_PHONES/DB_HEALTH_WA_TEMPLATE queda apagado, igual que el correo.
      HealthNotifierBindingModule,
      FinanceMaatModule,
      // ⛔ `[CP.8.31]` — El puente ContPAQi. Su cuadre tiene `@Cron` y umbral en `CRON_JOBS`
      // desde `[CP.8.10]`, y el módulo **no estaba registrado en ninguna app**: el latido existía
      // y nunca latía. ⚠️ Un umbral sin proceso detrás se lee igual que un proceso sano que no
      // tiene nada que hacer — por eso nadie lo notó en el tablero.
      // El `@Cron` del cuadre se auto-limita a `WORKER === 'true'`; ver la nota ahí.
      FinanceContpaqiModule,
      FinanceExpenseProofsModule,
      FinanceExpenseComprobacionesModule,
      FinanceExpedienteGastoModule,
      FinanceExpenseAreasModule,
      FinanceBankModule,
      FinancePolizasModule,
      FinancePurchaseBookModule,
      FinanceCollectionDepositsModule,
      FinanceCustomerLedgerModule,
      FinanceSupplierPaymentProofsModule,
      FinanceGoodsReceiptProofsModule,
      FinancePaymentProgramModule,
      FinancePaymentCalendarModule,
      FinanceBudgetModule,
      FinanceCajaGeneralModule,
      FinanceCaosModule,
      FinanceCancelledDocsModule,
      FinanceCortesSucursalesModule,
      // [CAU.8.3] Crédito › Depósitos (sólo lectura).
      FinanceCreditoDepositosModule,
      FinanceFacturaGlobalModule, // [CSU.GL.1] la factura global de contado, en sólo lectura
      FinanceFacturaGlobalPedidosModule, // [CSU.GL.3.2] sus pedidos a Kepler: apagados por sucursal
      FinanceGlobalDeMasModule, // [NCC.R1] lo que la global facturó de más por piezas devueltas, en sólo lectura
      FinanceCreditorStatementsModule,
      FinanceTripPayModule,
      FinanceFeedNotifyModule,
      FinanceFindingsSinkBindingModule,
      CommissionExpenseRequestBindingModule,
      InvoiceIssuerBindingModule,
      FiscalListasModule,
      FiscalVaultModule,
      FiscalJobsModule,
      FiscalCfdiModule,
      FiscalConciliacionModule,
      FiscalDiotModule,
      FiscalEstatusModule,
      CfdiEstatusBindingModule,
      SupplierBalanceBindingModule,
      FiscalContabilidadModule,
      FiscalMaterialidadModule,
      FiscalImpuestosModule,
      FiscalDescargaModule,
      FiscalEmisionModule,
      ReconciliationModule,
      // [MS.2] Mesa de Servicio (ADR-081): tickets para toda la suite.
      ServiceDeskModule,
      // [RH.1.2] Recursos Humanos (ADR-084): por ahora, la entrada de checadas de los relojes.
      HrModule,
      // Binding del Port ANTES de WhatsApp (provee el token @Global que inyecta).
      CommerceConversationBindingModule,
      // CBW (ADR-042): binding de captura bancaria por WhatsApp (BANK_CAPTURE_PORT).
      BankCaptureBindingModule,
      // [RH.3.1] binding del bot de reclutamiento (RECRUITMENT_BOT_PORT): el número de RH va a libs/hr.
      RecruitmentBotBindingModule,
      // [RH.3.3.4b] la salida inversa (RECRUITMENT_OUTBOUND_PORT): RH le escribe primero a un candidato.
      RecruitmentOutboundBindingModule,
      WhatsAppModule,
    ]
  : [];

@Module({
  imports: [
    // Sentry removido (INFRA.2): su SentryGlobalFilter interceptaba las
    // excepciones y se tragaba el log de error → los 500 no aparecían en los
    // logs. Ahora AllExceptionsFilter (main.ts) loguea el stacktrace a error.
    // INFRA.2 (ADR-043): logs JSON estructurados (feed a Loki) — opt-in por
    // LOG_JSON=true. Default OFF = logger clásico de Nest, sin cambio de conducta.
    // El mixin inyecta trace_id/span_id del span OTel activo → Grafana enlaza
    // log↔trace (ver derivedFields en ops/observability/grafana-datasources.yml).
    ...(process.env.LOG_JSON === 'true'
      ? [
          LoggerModule.forRoot({
            pinoHttp: {
              level:
                process.env.LOG_LEVEL === 'debug' ? 'debug' : 'info',
              autoLogging: true,
              redact: [
                'req.headers.authorization',
                'req.headers.cookie',
                'req.headers["x-store-ingest-key"]',
              ],
              mixin() {
                try {
                  // @opentelemetry/api llega transitivo con el SDK; si no está
                  // o no hay span activo, no agregamos nada.
                  // eslint-disable-next-line @typescript-eslint/no-var-requires
                  const { trace } = require('@opentelemetry/api');
                  const ctx = trace.getActiveSpan()?.spanContext();
                  return ctx
                    ? { trace_id: ctx.traceId, span_id: ctx.spanId }
                    : {};
                } catch {
                  return {};
                }
              },
              // dev → pino-pretty legible. prod + OTEL → DOBLE salida: stdout (para
              // que Railway siga mostrando los logs en su visor) + OTLP al collector
              // (Loki/Grafana). prod sin OTEL → JSON crudo a stdout. Antes solo iba a
              // OTLP → Railway quedaba mudo; el target pino/file dest=1 lo arregla.
              transport:
                process.env.NODE_ENV !== 'production'
                  ? { target: 'pino-pretty', options: { singleLine: true } }
                  : process.env.OTEL_EXPORTER_OTLP_ENDPOINT
                    ? {
                        targets: [
                          { target: 'pino/file', options: { destination: 1 } },
                          {
                            target: 'pino-opentelemetry-transport',
                            options: {
                              logRecordProcessorOptions: {
                                exporterOptions: { protocol: 'http/protobuf' },
                              },
                            },
                          },
                        ],
                      }
                    : undefined,
            },
          }),
        ]
      : []),
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    // Cache distribuido (Redis vía Keyv) si REDIS_URL está seteado; si no,
    // in-memory. Global → CACHE_MANAGER disponible en toda la app. El acceso
    // tenant-aware va por TenantCacheService (NO usar CacheInterceptor por URL:
    // fuga cross-tenant). TTL en ms.
    CacheModule.registerAsync({
      isGlobal: true,
      useFactory: () => {
        const url = process.env.REDIS_URL;
        // Con REDIS_URL → Keyv sobre Redis (cross-instance). Sin él → Keyv
        // in-memory (single instance, dev). Siempre devolvemos `stores` para
        // que el tipo sea consistente.
        const store = url ? createKeyv(url) : new Keyv();
        return { stores: [store], ttl: 60_000 };
      },
    }),
    TenantCacheModule,
    // Rate limiting global: 3 tiers (short/medium/long) por IP.
    // Defaults pensados para mobile + web admin. Endpoints sensibles
    // (login, upload) pueden tener @Throttle más estricto por método.
    ThrottlerModule.forRoot({
      // Los nombres viven en `LIMITADORES` (platform-core) para que `SIN_LIMITE_DE_PETICIONES` los cubra a todos:
      // `@SkipThrottle()` sin argumentos sólo exenta a `default`, que aquí no existe (429 al lector de relojes, 11-nov).
      throttlers: LIMITADORES.map((l) => ({ ...l })),
      // Bypass para regression suite. Setear THROTTLE_DISABLED=true en el
      // entorno del API antes de correr database/run-all-tests.js. NUNCA
      // dejarlo activo en prod.
      skipIf: () => process.env.THROTTLE_DISABLED === 'true',
    }),
    // ServeStaticModule REMOVIDO 2026-06-01: el SPA lo sirve nginx directo
    // desde /usr/share/nginx/html en el puerto $PORT. NestJS solo recibe
    // requests proxied por nginx con prefix /api/* o /reports/socket.io/*.
    // Mantener ServeStaticModule causaba un bug grave: el `exclude` con
    // patrón `/api/{*path}` no matcheaba bien en Express 5 + path-to-regexp
    // v8 → CUALQUIER request a NestJS que no resolvía a un controller caía
    // al fallback static y tiraba "ENOENT: stat dist/apps/view/index.html"
    // con 404 en JSON. Sin el módulo, Nest devuelve su 404 estándar para
    // rutas inexistentes, que es lo correcto.
    DatabaseModule,
    VectorDatabaseModule,
    // ⛔ RETIRADO 2026-09-28 [VSO.12]: `KeplerDatabaseModule` (token `KNEX_KEPLER_RO`)
    // era código muerto que gritaba en CADA arranque de prod
    // «DATABASE_URL_KEPLER_CONSOLIDADO no configurada — reportes Sell-Out sin fuente
    // (degradan a vacío)». Medido antes de borrarlo: NADIE inyectaba el token (nació
    // en `e2e08b41` para la primera UI de Sell-Out, que después pasó a leer
    // `analytics.v_sellout_daily` y se llevó al consumidor sin llevarse el módulo), y
    // la consolidación está SANA — la refresca el carril `refresh-consolidado` de
    // `ops/vl/crontab.feeds` cada 2 min (latido `consolidado_refresh`, verde).
    // O sea: la alarma era falsa en las dos direcciones y nombraba justo la pantalla
    // que esta fase acababa de certificar. Misma lección que los sensores retirados en
    // `db-health` (EXT_SOURCES): una alarma que no se puede apagar enseña a ignorar el
    // tablero. ⚠️ Que `DATABASE_URL_KEPLER_CONSOLIDADO` NO esté en prod es DELIBERADO
    // ([NORM.3], `kepler-consolidado.service.ts`): setearla haría que dos agendas
    // llamen `refresh_si_cambio` sobre la misma base sin saber una de la otra.
    Neo4jModule,
    AbilityModule,
    AuthModule,
    UsersModule,
    DailyCapturesModule,
    PlanogramsModule,
    AiProductMatcherModule,
    // [DP.2.1] Definiciones de negocio (Fase DP): /definitions.
    BusinessDefinitionsModule,
    // [OBS.0.5] De que buzon sale el correo de cada quien, y la pantalla para decirlo (/admin/buzones).
    BuzonesAdminModule,
    // [MDT.2] Tareas por puesto (Fase MDT): /checklists — el manual de cada puesto, con evidencia.
    ChecklistsModule,
    // [MDT.2.3] Vale de servicio (Fase MDT): /work-orders — la constancia firmada de un servicio.
    WorkOrdersModule,
    TicketExtractorModule,
    CatalogsModule,
    ScoringModule,
    ScoringV2Module,
    ReportsModule,
    CommercialMapModule,
    SupervisorAiModule,
    StoresModule,
    VisitsModule,
    DailyAssignmentsModule,
    CronModule,
    DataModule,
    WebSocketModule,
    // `[REP.0.3]` — el interruptor general de los cron.
    //
    // Sin `ScheduleModule` registrado, el `SchedulerOrchestrator` de
    // @nestjs/schedule no engancha NINGÚN `@Cron`: los 51 decoradores repartidos
    // en 46 archivos quedan inertes de una. Es una línea porque el registro es
    // uno solo; el equivalente cableando servicio por servicio serían 46 diffs.
    //
    // Por qué hacía falta: `shouldRunInProcessCron()` existe desde INFRA.3 y
    // parece el interruptor, pero **sólo 1 de los 51 lo llama**
    // (`embedding-sync.service.ts`). Todos los demás corren incondicionalmente
    // en cualquier proceso de API. Dos APIs contra la misma base = todo
    // duplicado, y cada cron tiene su `isRunning` en memoria, que no sirve
    // entre procesos: no hay leader election en ningún lado.
    //
    // Lo que esto apaga cuando un dev levanta la API contra un espejo (o, peor,
    // contra prod sin querer): el borrado de fotos en Cloudinary
    // (`tasks.service.ts` → `uploader.destroy` + DELETE, irreversible contra la
    // cuenta REAL), el runner de la cola fiscal cada 30 s (llamadas de verdad al
    // SAT y al PAC), la liberación de reservas de stock y de leads, y
    // `REFRESH MATERIALIZED VIEW` × 8 contra un pool admin de 2 conexiones.
    //
    // Se apaga sólo con el valor exacto `'true'`: una variable mal escrita deja
    // los cron PRENDIDOS, que es el lado seguro para prod.
    ...(process.env.DISABLE_CRONS === 'true' ? [] : [ScheduleModule.forRoot()]),
    // INFRA.3 (ADR-043): cola de jobs pg-boss (worker-tier). Inerte sin
    // ENABLE_WORKER_QUEUE=true → app corre legacy (crons in-process).
    QueueModule,
    // Consolidación de ventas Kepler (polling inteligente sobre kepler_consolidado).
    // Null-safe: inerte si DATABASE_URL_KEPLER_CONSOLIDADO no está seteado.
    KeplerConsolidadoModule,
    CajaDeAhorroModule,
    // Proyecto Tienda (TDA) — monitor de tickets de venta en vivo (WS /store).
    StoreModule,
    // Verificador de precios de mostrador (KP) — rutas públicas read-only sobre
    // kepler_ods. Absorbido del app standalone apps/catalogo-kp (que se eliminó).
    KpModule,
    // Catálogo interno (costo/margen), absorbido del repo standalone
    // 0SistemasMD/catalogo-kp. Gateado por CATALOGO_INTERNO_VER/_COSTOS_VER —
    // ver módulo para lo que queda fuera de este PR (Wix, errores, dashboard).
    CatalogoInternoModule,
    // NO hay bus de eventos in-process (se retiró EventEmitterModule: 0 emisores /
    // 0 @OnEvent en ~2 años). La comunicación cross-dominio va por PUERTOS tipados
    // (libs/contracts/src/ports/*: FinanceNotifierPort, ReconNotifierPort…) —
    // refactor-safe y sin strings mágicos. Ver ADR-045.
    ...multitenantModules,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    // INFRA.3.5 (ADR-043): gate central del worker-tier. Detiene los crons en el
    // API cuando ENABLE_WORKER_QUEUE=true y este proceso no es el worker.
    // Sin ScheduleModule no existe SchedulerRegistry: con DISABLE_CRONS=true este
    // provider tumbaba el arranque (el interruptor documentado para dev no booteaba).
    ...(process.env.DISABLE_CRONS === 'true' ? [] : [SchedulerOwnershipService]),
    // El limitador como APP_GUARD global aplica los límites a todos los endpoints. Endpoints específicos pueden usar
    // @Throttle o @SkipThrottle. ⛔ Va el de platform-core y NO el ThrottlerGuard crudo: su propio README prohíbe
    // ponerlo en APP_GUARD, porque también corre en los @SubscribeMessage de los gateways y ahí no hay respuesta que
    // encabezar — mataba el handler antes de atender el mensaje (medido en prod el 2026-12-29).
    { provide: APP_GUARD, useClass: LimitadorDePeticionesGuard },
    // Interceptor global: extrae tenant_id del Bearer JWT y abre scope CLS.
    // Endpoints públicos (sin Bearer) pasan sin scope. Solo activo cuando
    // ENABLE_MULTITENANT=true (TenantContextInterceptor vive en TenantModule
    // que se carga condicionalmente). Cuando el toggle está off, el provider
    // factory devuelve un no-op interceptor.
    ...(process.env.ENABLE_MULTITENANT === 'true'
      ? [
          // JwtAuthGuard global: rechaza 401 si no hay Bearer válido.
          // Endpoints marcados con @Public() (login, health) lo evitan.
          // Antes de este guard, sin auth los endpoints retornaban 500
          // confuso porque current_tenant_id() no estaba seteado y RLS
          // bloqueaba la query downstream.
          { provide: APP_GUARD, useClass: JwtAuthGuard },
          // RolesGuard global (corre DESPUÉS de JwtAuthGuard): así ningún
          // controller queda sin autorización por olvidar @UseGuards(RolesGuard).
          // Es no-op en rutas sin @RequirePermissions (devuelve true sin tocar
          // user), por lo que @Public y rutas solo-auth pasan igual. Los
          // @UseGuards(RolesGuard) por-controller que ya existen son redundantes
          // pero inocuos (el chequeo es idempotente).
          { provide: APP_GUARD, useClass: RolesGuard },
          { provide: APP_INTERCEPTOR, useClass: TenantContextInterceptor },
          // [UX.0] La telemetría de uso. Va DESPUÉS del de tenant para que `req.user` ya esté
          // resuelto cuando anota el rol. Acumula en memoria y descarga cada 60 s: el costo por
          // request es sumar en un Map, no un INSERT.
          // ⛔ Existe porque al 2026-09-30 la Suite tenía 285 pantallas desplegadas y CERO forma
          // de saber cuáles se abren — ni Caddy loguea accesos ni el API loguea rutas. Sin esto,
          // priorizar una auditoría de 285 pantallas es opinión (el precedente es la Fase IC: el
          // módulo completo, en prod, con 6 folios y todos cancelados).
          { provide: USAGE_METRICS_DB, useExisting: KNEX_NEW_DB },
          { provide: APP_INTERCEPTOR, useClass: UsageMetricsInterceptor },
        ]
      : []),
  ],
})
export class AppModule {}
