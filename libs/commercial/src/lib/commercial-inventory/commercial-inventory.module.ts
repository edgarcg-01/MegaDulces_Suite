import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { requireJwtSecret, jwtVerifyOptions } from '@megadulces/platform-core';
import { CommercialInventoryService } from './commercial-inventory.service';
import { CommercialInventoryController } from './commercial-inventory.controller';
import { InventoryCountService } from './inventory-count.service';
import { InventoryCountController } from './inventory-count.controller';
import { ContarOAsignadoGuard } from './contar-o-asignado.guard';
import { NoContadorDelFolioGuard } from './no-contador-del-folio.guard';
import { InventoryAbcService } from './inventory-abc.service';
import { InventoryAbcController } from './inventory-abc.controller';
import { InventoryVarianceService } from './inventory-variance.service';
import { InventoryCountPlanService } from './inventory-count-plan.service';
import { InventoryVarianceController } from './inventory-variance.controller';
import { CycleCountSchedulerService } from './cycle-count-scheduler.service';
import { WarehouseAislesService } from './warehouse-aisles.service';
import { WarehouseAislesController } from './warehouse-aisles.controller';
import { InventoryTeamService } from './inventory-team.service';
import { InventoryTeamController } from './inventory-team.controller';
import { InventoryRackQueueService } from './inventory-rack-queue.service';
import { InventoryRackQueueController } from './inventory-rack-queue.controller';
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

@Module({
  imports: [
    // JwtModule embebido para decodificar el token del handshake WS (igual que
    // commercial-alerts). Default secret matched con auth-mt para evitar mismatch.
    JwtModule.register({
      secret: requireJwtSecret(),
      signOptions: { expiresIn: (process.env.JWT_EXPIRES_IN || '12h') as any, algorithm: 'HS256' },
      verifyOptions: jwtVerifyOptions,
    }),
  ],
  controllers: [CommercialInventoryController, InventoryCountController, InventoryAbcController, WarehouseAislesController, InventoryTeamController, InventoryRackQueueController, BinLocationController, InventoryInvestigationController, InventoryMonitoringController, InventoryRiskController, ExistenciaController, StockSnapshotController, ExistenciaHistoricoController, InventoryVarianceController],
  providers: [ContarOAsignadoGuard, NoContadorDelFolioGuard, CommercialInventoryService, InventoryCountService, InventoryAbcService, CycleCountSchedulerService, WarehouseAislesService, InventoryTeamService, InventoryRackQueueService, InventoryMonitorGateway, BinLocationService, InventoryInvestigationService, InventoryMonitoringService, InventoryRiskService, ExistenciaService, StockSnapshotService, ExistenciaHistoricoService, InventoryVarianceService, InventoryCountPlanService],
  exports: [CommercialInventoryService, InventoryCountService, InventoryAbcService, WarehouseAislesService, BinLocationService, InventoryInvestigationService, InventoryMonitoringService, InventoryRiskService, ExistenciaService, StockSnapshotService, InventoryVarianceService, InventoryCountPlanService],
})
export class CommercialInventoryModule {}
