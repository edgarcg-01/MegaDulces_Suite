import { Module } from '@nestjs/common';
import { FinanceCortesSucursalesModule } from './finance-cortes-sucursales.module';
import { FinanceFacturaGlobalModule } from './factura-global.module';
import { GlobalDeMasController } from './global-de-mas.controller';
import { GlobalDeMasService } from './global-de-mas.service';

/**
 * `[NCC.R1]` Lo que la factura global facturó de más por piezas devueltas, en sólo lectura. De Cortes toma el alcance por
 * sucursal y de la factura global, las sucursales que quien pregunta puede ver: lo que publican, nada más.
 */
@Module({
  imports: [FinanceCortesSucursalesModule, FinanceFacturaGlobalModule],
  controllers: [GlobalDeMasController],
  providers: [GlobalDeMasService],
})
export class FinanceGlobalDeMasModule {}
