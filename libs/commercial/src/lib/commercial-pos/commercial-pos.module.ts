import { Module } from '@nestjs/common';
import { PosCajaController } from './pos-caja.controller';
import { PosCajaService } from './pos-caja.service';
import { PosClientesController, PosClientesService } from './pos-clientes.controller';
import { PosExcepcionesController, PosExcepcionesService } from './pos-excepciones.controller';

/**
 * `[PDV.R0b]` — Las cajas de mostrador de la Suite y su libro de eventos (ADR-135).
 *
 * Sin `imports`: `TenantKnexService`, `TenantContextService` y `ScopeService` son globales. Se wirea en `AppModule` bajo
 * el toggle `ENABLE_MULTITENANT`, como el resto de `libs/commercial`.
 */
@Module({
  controllers: [PosCajaController, PosClientesController, PosExcepcionesController],
  providers: [PosCajaService, PosClientesService, PosExcepcionesService],
})
export class CommercialPosModule {}
