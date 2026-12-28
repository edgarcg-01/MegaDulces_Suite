import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { requireJwtSecret, jwtVerifyOptions } from '@megadulces/platform-core';
import { CommercialInventoryService } from './commercial-inventory.service';
import { CommercialInventoryController } from './commercial-inventory.controller';
import { InventoryCountService } from './inventory-count.service';
import { InventoryCountController } from './inventory-count.controller';
import { ContarOAsignadoGuard } from './contar-o-asignado.guard';
import { SupervisorOAsignadoGuard } from './supervisor-o-asignado.guard';
import { NoContadorDelFolioGuard } from './no-contador-del-folio.guard';
import { InventoryAbcService } from './inventory-abc.service';
import { InventoryAbcController } from './inventory-abc.controller';
import { InventoryVarianceService } from './inventory-variance.service';
import { InventoryCountPlanService } from './inventory-count-plan.service';
import { InventoryVarianceController } from './inventory-variance.controller';
import { CycleCountSchedulerService } from './cycle-count-scheduler.service';
import { InventoryTeamService } from './inventory-team.service';
import { InventoryTeamController } from './inventory-team.controller';
import { InventoryRackQueueService } from './inventory-rack-queue.service';
import { InventoryRackQueueController } from './inventory-rack-queue.controller';
import { Recuento13Service } from './trece-mas-trece/recuento13.service';
import { Recuento13Controller } from './trece-mas-trece/recuento13.controller';
import { SeguimientoService } from './seguimiento/seguimiento.service';
import { FollowUpTasksController, SeguimientoController } from './seguimiento/seguimiento.controller';
import { InventoryMonitorGateway } from './inventory-monitor.gateway';
import { BinLocationService } from './bin-location.service';
import { BinLocationController } from './bin-location.controller';
import { InventoryInvestigationService } from './inventory-investigation.service';
import { InventoryInvestigationController } from './inventory-investigation.controller';
import { InventoryMonitoringService } from './inventory-monitoring.service';
import { InventoryMonitoringController } from './inventory-monitoring.controller';
import { InventoryRiskService } from './inventory-risk.service';
import { InventoryRiskController } from './inventory-risk.controller';
import { ExistenciaService } from './existencia.service';
import { ExistenciaController } from './existencia.controller';
import { StockSnapshotService } from './stock-snapshot.service';
import { StockSnapshotController } from './stock-snapshot.controller';
import { ExistenciaHistoricoService } from './existencia-historico.service';
import { ExistenciaHistoricoController } from './existencia-historico.controller';
import { InventoryAjusteKeplerModule } from './ajuste-kepler/ajuste-kepler.module';
// [ICR.Z0.4] El acta de corte del folio total (controlador aparte, mismo prefijo).
import { InventoryCutActService } from './inventory-cut-act.service';
import { InventoryCutActController } from './inventory-cut-act.controller';
// `[ICR.Z1.6]` La compuerta del cuadre a cero y el acta de cobertura.
import { InventoryGateService } from './compuerta/compuerta.service';
import { InventoryGateController } from './compuerta/compuerta.controller';
// `[ICR.Z.A3]` Los indicadores y el reporte final del inventario (etapa 8).
import { InventoryIndicatorsController } from './indicadores/inventory-indicators.controller';
// `[ICR.Z1.7]` El tipo de ubicación (venta, bodega, merma conocida, ajeno, tránsito) leído por el conteo.
import { InventoryLocationClassController, InventoryLocationClassService } from './inventory-location-class.controller';
import { InventoryPreparationController, InventoryPreparationService } from './preparacion/preparacion.controller';
// `[ICR.Z.K]` El informe final del inventario total (secciones 0-9, hallazgos, versión y firmas).
import { InventoryInformeController } from './informe/inventory-informe.controller';
import { InventoryInformeService } from './informe/informe.service';
// [ICR.UI.S] Lecturas del panel del supervisor: anaquel nivel por nivel, la gente y capturas en vivo.
import { InventorySupervisorLecturaController } from './supervisor/supervisor-lectura.controller';
import { InventorySupervisorLecturaService } from './supervisor/supervisor-lectura.service';
import { InventorySinNombreController } from './sin-nombre/sin-nombre.controller';
import { InventorySinNombreService } from './sin-nombre/sin-nombre.service';
import { RechazosDeCapturaInterceptor } from './rechazos/rechazos-de-captura.interceptor';

@Module({
  imports: [
    // JwtModule embebido para decodificar el token del handshake WS (igual que
    // commercial-alerts). Default secret matched con auth-mt para evitar mismatch.
    JwtModule.register({
      secret: requireJwtSecret(),
      signOptions: { expiresIn: (process.env.JWT_EXPIRES_IN || '12h') as any, algorithm: 'HS256' },
      verifyOptions: jwtVerifyOptions,
    }),
    // `[ICR.Z7]` Ajuste y exportación del inventario total (con el escritor a Kepler registrado y APAGADO).
    InventoryAjusteKeplerModule,
  ],
  controllers: [CommercialInventoryController, InventoryCountController, InventoryAbcController, InventoryTeamController, InventoryRackQueueController, Recuento13Controller, SeguimientoController, FollowUpTasksController, BinLocationController, InventoryInvestigationController, InventoryMonitoringController, InventoryRiskController, ExistenciaController, StockSnapshotController, ExistenciaHistoricoController, InventoryVarianceController, InventoryCutActController, InventoryGateController, InventoryIndicatorsController, InventoryInformeController, InventoryLocationClassController, InventorySupervisorLecturaController, InventorySinNombreController, InventoryPreparationController],
  providers: [ContarOAsignadoGuard, SupervisorOAsignadoGuard, NoContadorDelFolioGuard, CommercialInventoryService, InventoryCountService, InventoryAbcService, CycleCountSchedulerService, InventoryTeamService, InventoryRackQueueService, Recuento13Service, SeguimientoService, InventoryMonitorGateway, BinLocationService, InventoryInvestigationService, InventoryMonitoringService, InventoryRiskService, ExistenciaService, StockSnapshotService, ExistenciaHistoricoService, InventoryVarianceService, InventoryCountPlanService, InventoryCutActService, InventoryGateService, InventoryInformeService, InventoryLocationClassService, InventorySupervisorLecturaService, InventorySinNombreService, InventoryPreparationService, RechazosDeCapturaInterceptor],
  exports: [CommercialInventoryService, InventoryCountService, InventoryAbcService, BinLocationService, InventoryInvestigationService, InventoryMonitoringService, InventoryRiskService, ExistenciaService, StockSnapshotService, InventoryVarianceService, InventoryCountPlanService],
})
export class CommercialInventoryModule {}
