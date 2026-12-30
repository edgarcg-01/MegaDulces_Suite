import { Module } from '@nestjs/common';
import { AbilityModule } from '@megadulces/platform-core';
import { CommercialPushModule } from '../commercial-push/commercial-push.module';
import { PosADistanciaAvisos } from './pos-a-distancia-avisos';
import { PosADistanciaController, PosADistanciaService } from './pos-a-distancia.controller';
import { PosAutorizacionesController, PosAutorizacionesService } from './pos-autorizaciones.controller';
import { PosCajaController } from './pos-caja.controller';
import { PosCajaService } from './pos-caja.service';
import { PosClientesController, PosClientesService } from './pos-clientes.controller';
import { PosCortesController, PosCortesService } from './pos-cortes.controller';
import { PosExcepcionesController, PosExcepcionesService } from './pos-excepciones.controller';
import { PosFacturaPedidosController, PosFacturaPedidosService } from './pos-factura-pedidos.controller';
import { PosFacturaPublicaController, PosFacturaPublicaService } from './pos-factura-publica.controller';
import { PosLimitesController, PosLimitesService } from './pos-limites.controller';
import { PosPanelController, PosPanelService } from './pos-panel.controller';
import { PosRutaController, PosRutaService } from './pos-ruta.controller';

/**
 * `[PDV.R0b]` — Las cajas de mostrador de la Suite y su libro de eventos (ADR-135).
 *
 * `TenantKnexService`, `TenantContextService` y `ScopeService` son globales. `AbilityModule` también, pero `AppModule` lo
 * registra después de los módulos de negocio: `[PDV.QR]` lo importa para que `PermissionsCacheService` se resuelva siempre.
 * Se wirea en `AppModule` bajo el toggle `ENABLE_MULTITENANT`, como el resto de `libs/commercial`.
 */
@Module({
  imports: [AbilityModule, CommercialPushModule],
  controllers: [PosCajaController, PosClientesController, PosExcepcionesController, PosCortesController, PosLimitesController, PosFacturaPublicaController, PosFacturaPedidosController, PosAutorizacionesController, PosADistanciaController, PosPanelController, PosRutaController],
  providers: [PosCajaService, PosClientesService, PosExcepcionesService, PosCortesService, PosLimitesService, PosFacturaPublicaService, PosFacturaPedidosService, PosAutorizacionesService, PosADistanciaService, PosADistanciaAvisos, PosPanelService, PosRutaService],
})
export class CommercialPosModule {}
