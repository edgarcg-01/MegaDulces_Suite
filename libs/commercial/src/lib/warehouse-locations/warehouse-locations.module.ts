import { Module } from '@nestjs/common';
import { WarehouseLocationsController } from './warehouse-locations.controller';
import { WarehouseLocationsService } from './warehouse-locations.service';
import { WarehouseLocationsBulkService } from './warehouse-locations-bulk.service';
import { WarehouseLocationsAssignService } from './warehouse-locations-assign.service';
import { WarehouseCartsController } from './warehouse-carts.controller';
import { WarehouseCartsService } from './warehouse-carts.service';
import { WarehouseFixturesService } from './warehouse-fixtures.service';
// `[UB.VN.3]` Baja, bloqueo y alta de una ubicación: el ciclo completo, desde el sistema.
import { WarehouseLocationsEstadoService } from './warehouse-locations-estado.service';
// `[ICR.Z0.2]` La revisión del mapa contra el piso (cuenta física del capitán).
import { WarehouseMapReviewController } from './warehouse-map-review.controller';
import { WarehouseMapReviewService } from './warehouse-map-review.service';
import { WarehouseLabelPrintsController } from './warehouse-label-prints.controller';
import { WarehouseLabelPrintsService } from './warehouse-label-prints.service';

/**
 * `[UB.1]` Ubicaciones de mercancía (Fase UB, ADR-090).
 * `[GP.11.4]` + carretas y carritos: el mismo catálogo, familia `carreta` (FASE_UB D8).
 * `[ICR.Z.P2]` + etiquetas de nivel impresas (qué ya salió, para reimprimir sólo lo que falta).
 * TenantKnexService, TenantContextService y ScopeService son globales.
 */
@Module({
  controllers: [WarehouseLocationsController, WarehouseCartsController, WarehouseLabelPrintsController, WarehouseMapReviewController],
  providers: [WarehouseLocationsService, WarehouseLocationsBulkService, WarehouseLocationsAssignService, WarehouseCartsService, WarehouseFixturesService, WarehouseLabelPrintsService, WarehouseMapReviewService, WarehouseLocationsEstadoService],
  exports: [WarehouseLocationsService, WarehouseLocationsBulkService, WarehouseLocationsAssignService, WarehouseFixturesService, WarehouseLocationsEstadoService],
})
export class WarehouseLocationsModule {}
