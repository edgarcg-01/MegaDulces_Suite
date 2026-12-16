import { Module } from '@nestjs/common';
import { FinanceCortesSucursalesModule } from './finance-cortes-sucursales.module';
import { FacturaGlobalController } from './factura-global.controller';
import { FacturaGlobalService } from './factura-global.service';

/** `[CSU.GL.1]` La factura global de contado, en sólo lectura. De Cortes toma lo que publica: el alcance por sucursal. */
@Module({
  imports: [FinanceCortesSucursalesModule],
  controllers: [FacturaGlobalController],
  providers: [FacturaGlobalService],
  exports: [FacturaGlobalService],
})
export class FinanceFacturaGlobalModule {}
