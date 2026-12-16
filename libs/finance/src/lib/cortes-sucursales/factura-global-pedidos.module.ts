import { Module } from '@nestjs/common';
import { CajaRealtimeModule } from '../caja/caja-realtime.module';
import { FacturaGlobalPedidosController } from './factura-global-pedidos.controller';
import { FacturaGlobalAvisoService } from './factura-global.aviso.service';
import { FacturaGlobalKeplerAdapter } from './factura-global.kepler';
import { FinanceFacturaGlobalModule } from './factura-global.module';
import { FacturaGlobalPedidosService } from './factura-global.pedidos.service';

/**
 * `[CSU.GL.3.2]` Los pedidos de la factura global a Kepler, aparte del módulo que sólo la lee, y sus rutas (`[CSU.GL.4]`). El
 * oyente sólo corre en el worker. ⛔ `CajaRealtimeModule` se IMPORTA por `PgListenService`: proveerlo aquí
 * abriría otra conexión `LISTEN`.
 */
@Module({
  imports: [FinanceFacturaGlobalModule, CajaRealtimeModule],
  controllers: [FacturaGlobalPedidosController],
  providers: [FacturaGlobalKeplerAdapter, FacturaGlobalPedidosService, FacturaGlobalAvisoService],
})
export class FinanceFacturaGlobalPedidosModule {}
