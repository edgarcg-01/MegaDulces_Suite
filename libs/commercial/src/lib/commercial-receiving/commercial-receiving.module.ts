import { Module } from '@nestjs/common';
import { CloudinaryModule, AiProductMatcherModule, PgListenService } from '@megadulces/platform-core';
import { CommercialInventoryModule } from '../commercial-inventory/commercial-inventory.module';
import { ReceivingAuditorService } from './receiving-auditor.service';
import { ReceivingAuditorController } from './receiving-auditor.controller';
import { ReceivingSessionService } from './receiving-session.service';
import { ReceivingSessionController } from './receiving-session.controller';
import { ReceivingClaimsService } from './receiving-claims.service';
import { ReceivingClaimsController } from './receiving-claims.controller';
import { BoxLabelsService } from './box-labels.service';
import { BoxLabelsController } from './box-labels.controller';
import { ReceivingBoxesService } from './receiving-boxes.service';
import { ReceivingBoxesController } from './receiving-boxes.controller';
import { ReceivingLoadService } from './receiving-load.service';
import { ReceivingLoadController } from './receiving-load.controller';
import { RecepcionPorOcCierreService } from './recepcion-por-oc.cierre.service';
import { RecepcionPorOcService } from './recepcion-por-oc.service';
import { RecepcionPorOcController } from './recepcion-por-oc.controller';
import { KeplerOrdenEntradaAdapter } from './orden-entrada-kepler.adapter';
import { OrdenEntradaKeplerService } from './orden-entrada-kepler.service';
import { OrdenEntradaKeplerAvisoService } from './orden-entrada-kepler.aviso.service';

/**
 * Fase WMS-REC (Pieza 2 — Auditor de recepción por caducidad, ADR-044).
 *
 * Reusa `CloudinaryModule` (ObjectStorageService para la foto de evidencia),
 * `AiProductMatcherModule` (LlmExtractorService para el OCR de lote/caducidad) y
 * `CommercialInventoryModule` (CommercialInventoryService para escribir el 'in'
 * de stock que alimenta stock_lots/FEFO al aceptar la recepción).
 *
 * WMS-REC.8 suma `ReceivingClaimsService` (ADR-053): el reclamo del faltante, que el
 * cierre del vale levanta en su misma transacción.
 */
@Module({
  imports: [CloudinaryModule, AiProductMatcherModule, CommercialInventoryModule],
  controllers: [ReceivingAuditorController, ReceivingSessionController, ReceivingClaimsController, BoxLabelsController, ReceivingBoxesController, RecepcionPorOcController, ReceivingLoadController],
  providers: [ReceivingAuditorService, ReceivingSessionService, ReceivingClaimsService, BoxLabelsService, ReceivingBoxesService, RecepcionPorOcService, RecepcionPorOcCierreService, ReceivingLoadService,
    // [PQ.112.6] E4d: la orden de entrada a Kepler. PgListenService no es global: cada dominio que escucha lo provee.
    KeplerOrdenEntradaAdapter, OrdenEntradaKeplerService, PgListenService, OrdenEntradaKeplerAvisoService],
  exports: [ReceivingAuditorService, ReceivingSessionService, ReceivingClaimsService],
})
export class CommercialReceivingModule {}
