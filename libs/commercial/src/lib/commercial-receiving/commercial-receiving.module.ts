import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { CloudinaryModule, AiProductMatcherModule, PgListenService, requireJwtSecret, jwtVerifyOptions } from '@megadulces/platform-core';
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
import { RecepcionPorOcControlService } from './recepcion-por-oc.control.service';
import { RecepcionPorOcService } from './recepcion-por-oc.service';
import { RecepcionPorOcController } from './recepcion-por-oc.controller';
import { KeplerOrdenEntradaAdapter } from './orden-entrada-kepler.adapter';
import { OrdenEntradaKeplerService } from './orden-entrada-kepler.service';
import { AvisoAComprasService } from './aviso-a-compras.service';
import { EsperanAComprasService } from './esperan-a-compras.service';
import { OrdenDetenidaService } from './orden-detenida.service';
import { OrdenEntradaKeplerAvisoService } from './orden-entrada-kepler.aviso.service';
import { RecepcionEtiquetasGateway } from './recepcion-etiquetas.gateway';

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
  imports: [
    CloudinaryModule, AiProductMatcherModule, CommercialInventoryModule,
    // [PQ.112.13] E2b: decodificar el JWT del handshake del canal /recepcion (igual que commercial-inventory).
    JwtModule.register({
      secret: requireJwtSecret(),
      signOptions: { expiresIn: (process.env.JWT_EXPIRES_IN || '12h') as any, algorithm: 'HS256' },
      verifyOptions: jwtVerifyOptions,
    }),
  ],
  controllers: [ReceivingAuditorController, ReceivingSessionController, ReceivingClaimsController, BoxLabelsController, ReceivingBoxesController, RecepcionPorOcController, ReceivingLoadController],
  providers: [ReceivingAuditorService, ReceivingSessionService, ReceivingClaimsService, BoxLabelsService, ReceivingBoxesService, RecepcionPorOcService, RecepcionPorOcControlService, RecepcionPorOcCierreService, ReceivingLoadService,
    // [PQ.112.6] E4d: la orden de entrada a Kepler. PgListenService no es global: cada dominio que escucha lo provee.
    KeplerOrdenEntradaAdapter, OrdenEntradaKeplerService, PgListenService, OrdenEntradaKeplerAvisoService,
    // [PQ.112.19] Lo que no cuadró con el vale: la campana de Compras.
    AvisoAComprasService,
    // [PQ.112.23] Lo que no avanza: su detalle, quién lo contesta y lo que espera a Compras.
    EsperanAComprasService, OrdenDetenidaService,
    // [PQ.112.13] E2b: el teléfono escanea y la PC del andén imprime.
    RecepcionEtiquetasGateway],
  // [SDB.1] Salidas de bodega busca el producto con la misma pieza que la recepción (ley 9).
  exports: [ReceivingAuditorService, ReceivingSessionService, ReceivingClaimsService, ReceivingBoxesService],
})
export class CommercialReceivingModule {}
