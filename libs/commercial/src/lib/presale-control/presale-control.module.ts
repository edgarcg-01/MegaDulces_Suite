import { Module } from '@nestjs/common';
import { CommercialSalesDocumentsModule } from '../commercial-sales-documents/commercial-sales-documents.module';
import { CajaRutaService } from './caja-ruta/caja-ruta.service';
import { PresaleRegisterController } from './caja-ruta/caja-ruta.controller';
import { KeplerAperturaCajaSinkAdapter } from './caja-ruta/kepler-apertura-caja-sink.adapter';
import { PresaleReturnsController } from './devoluciones/devoluciones.controller';
import { DevolucionesKepler } from './devoluciones/devoluciones.kepler';
import { DevolucionesService } from './devoluciones/devoluciones.service';
import { PresaleControlController } from './presale-control.controller';
import { PresaleControlService } from './presale-control.service';
import { CloudinaryModule } from '@megadulces/platform-core';
import { LoadGuideExpensesService } from './load-guide-expenses.service';
import { LoadGuideService } from './load-guide.service';
import { PresaleFieldController, PresaleGuidesController } from './load-guide.controller';
import { KeplerTicketPreventaSinkAdapter } from './ticket-kepler/kepler-ticket-preventa-sink.adapter';
import { PresaleKeplerTicketController } from './ticket-kepler/ticket-kepler.controller';
import { TicketKeplerService } from './ticket-kepler/ticket-kepler.service';

/**
 * `[MCP.1]` Mesa de Control de Preventa (Fase MCP, ADR-089) + `[MCP.5]` guías de carga.
 * TenantKnexService, TenantContextService y ScopeService son globales.
 *
 * Importa `CommercialSalesDocumentsModule` por `AnexoVentaService.renderPdf`: el Chromium
 * COMPARTIDO con su timer de inactividad (lanzar otro duplicaría ~150 MB), igual que la Guía de
 * Cobranza y el ticket carta.
 */
@Module({
  imports: [CommercialSalesDocumentsModule, CloudinaryModule],
  controllers: [PresaleControlController, PresaleFieldController, PresaleGuidesController, PresaleKeplerTicketController, PresaleRegisterController, PresaleReturnsController],
  providers: [PresaleControlService, LoadGuideService, LoadGuideExpensesService, KeplerTicketPreventaSinkAdapter, TicketKeplerService, KeplerAperturaCajaSinkAdapter, CajaRutaService, DevolucionesKepler, DevolucionesService],
  exports: [PresaleControlService, LoadGuideService],
})
export class PresaleControlModule {}
