import { Module } from '@nestjs/common';
import { PgListenService } from '@megadulces/platform-core';
import { CustomerLedgerService } from './customer-ledger.service';
import { CarteraPorEventoService } from './cartera-por-evento.service';
import { FinanceCollectionDepositsModule } from '../collection-deposits/finance-collection-deposits.module';
import { CustomerLedgerController } from './customer-ledger.controller';
import { CustomerReceivablesScannerService } from './customer-receivables-scanner.service';
import { EstadoCuentaClienteDocument } from './estado-cuenta-cliente.document';
import { EstadoCuentaPublicoController } from './estado-cuenta-publico.controller';
import { CarteraTelefonosController } from './cartera-telefonos.controller';
import { CarteraTelefonosService } from './cartera-telefonos.service';
import { KeplerTelefonoClienteAdapter } from './kepler-telefono-cliente.adapter';
import { AutorizacionPedidosService } from './autorizacion-pedidos.service';
import { AutorizacionDecisionService } from './autorizacion-decision.service';
import { AutorizacionPedidosController } from './autorizacion-pedidos.controller';
import { KeplerAutorizacionPedidoAdapter } from './kepler-autorizacion-pedido.adapter';
import { AjusteAbonoService } from './ajuste-abono.service';
import { AjusteAbonoController } from './ajuste-abono.controller';
import { KeplerAjusteAbonoSinkAdapter } from './kepler-ajuste-abono-sink.adapter';
import { AutorizacionPorEventoService } from './autorizacion-por-evento.service';
import { AvisoAutorizacionAutomaticaService } from './aviso-autorizacion-automatica.service';
import { LimitesSinCapturarService } from './limites-sin-capturar.service';
import { RecordatorioPorAtrasoService } from './recordatorio-por-atraso.service';

/**
 * Fase CXC (ADR-048) — Cartera de clientes / Partidas vivas (CxC). Lee el espejo
 * read-only `analytics.customer_receivables` (derivado de `md.kdue`). El scanner
 * (CXC.7) empuja riesgo a la bandeja de Maat vía FINANCE_FINDINGS_SINK_PORT (inyección
 * @Optional; el binding vive en el composition root). No escribe a Kepler.
 *
 * `[CXC.21]` `CarteraPorEventoService` escucha `cartera_sucia`: `PgListenService` NO es global, cada dominio que
 * escucha lo provee (como CommercialAnalyticsModule con la existencia). La conexión LISTEN sólo se abre si alguien
 * escucha, y el que drena sólo escucha en el worker.
 */
@Module({
  // [CC.20] El estado de cuenta imprime el QR del enlace de depósito del cliente (CustomerDepositsService).
  imports: [FinanceCollectionDepositsModule],
  // [CC.20.2] El cliente descarga su estado de cuenta desde su enlace personal (pública, autorizada por el token).
  // [CXC.48] Los teléfonos de la cartera: el del cliente se escribe en Kepler, el del vendedor en la Suite.
  // [GP.A.2] La decisión sobre un pedido TELEMARK (escribe kdm1.c11 en Kepler con la escritura encendida).
  // [GP.R.3] Cerrar los restos de centavos de un cliente con el Ajuste Abono U-A-30 (apagado al nacer).
  controllers: [CustomerLedgerController, EstadoCuentaPublicoController, CarteraTelefonosController, AutorizacionPedidosController,
    AjusteAbonoController],
  providers: [CustomerLedgerService, CustomerReceivablesScannerService, EstadoCuentaClienteDocument,
    PgListenService, CarteraPorEventoService, CarteraTelefonosService, KeplerTelefonoClienteAdapter,
    // [GP.A.4] La bandeja «Por autorizar» de Crédito y cobranza (sólo lectura).
    AutorizacionPedidosService,
    // [GP.A.2] Registrar la decisión y escribirla en Kepler (el adaptador nace apagado: KEPLER_AUTORIZACION_PEDIDOS).
    AutorizacionDecisionService, KeplerAutorizacionPedidoAdapter,
    // [GP.R.3] El resto de centavos: el interruptor y el registro aquí, la escritura en el adaptador.
    // El adaptador nace apagado (KEPLER_AJUSTE_ABONO_ESCRITURA) y no emite CFDI: declara el insoluto del SAT.
    AjusteAbonoService, KeplerAjusteAbonoSinkAdapter,
    // [GP.A.3.a] El carril por evento: decide al llegar el pedido o al cambiar la cartera. Nace APAGADO
    // (AUTORIZACION_POR_EVENTO=encendida) y sólo se engancha en el worker.
    AutorizacionPorEventoService,
    // [GP.A.3.c] El aviso a Credito y cobranza de lo que paso solo, y su acuse. El canal principal es
    //   la PANTALLA: medido el 2026-12-03, 12 de 14 personas con el permiso no tienen correo capturado.
    AvisoAutorizacionAutomaticaService,
    // [GP.A.3.e] Los clientes de credito sin limite en Kepler: la razon #1 por la que el motor dice que no.
    //   Senala, no captura: la Suite NO escribe kdud (D1-b).
    LimitesSinCapturarService,
    // [CAU.5] El recordatorio por atraso: el estado de cuenta por correo al cliente vencido. Escucha cartera_sucia en el
    //   worker; nace apagado (sin la política CAU_RECORDATORIO_* en el secreto no sale nada).
    RecordatorioPorAtrasoService],
  exports: [CustomerLedgerService, CustomerReceivablesScannerService],
})
export class FinanceCustomerLedgerModule {}
