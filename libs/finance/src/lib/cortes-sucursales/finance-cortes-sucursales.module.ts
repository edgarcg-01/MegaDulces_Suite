import { Module } from '@nestjs/common';
import { CortesSucursalesService } from './cortes-sucursales.service';
import { CortesSucursalesController } from './cortes-sucursales.controller';
import { CajaRealtimeModule } from '../caja/caja-realtime.module';
import { KeplerFacturaNoFiscalSinkAdapter } from './kepler-factura-no-fiscal-sink.adapter';
import { TicketsSinFacturaService } from './tickets-sin-factura.service';
import { TicketsSinFacturaController } from './tickets-sin-factura.controller';
import { TicketsSinFacturaAvisoService } from './tickets-sin-factura.aviso.service';

/**
 * `[CSU.1]` Cortes/Sucursales. Read-only sobre `kepler_ods.*` + `analytics.cash_cuts` /
 * `analytics.erp_collections` (derive-no-copy). TenantKnexService/TenantContextService vienen
 * del core global.
 *
 * `[CSU.41]` Anexo TF: los tickets sin factura y su conversión a `UD1201` (ADR-129). El escritor es de ESTE módulo
 * (nadie más lo usa: una sola instancia, un solo pozo de conexiones por servidor de Kepler), su servicio, su controlador y
 * el oyente del worker que escribe lo confirmado. ⛔ `CajaRealtimeModule` se IMPORTA por `PgListenService` (no se provee
 * acá: abriría una segunda conexión `LISTEN`; ver la nota de `finance-bank.module.ts`).
 */
@Module({
  imports: [CajaRealtimeModule],
  controllers: [CortesSucursalesController, TicketsSinFacturaController],
  providers: [CortesSucursalesService, KeplerFacturaNoFiscalSinkAdapter, TicketsSinFacturaService, TicketsSinFacturaAvisoService],
  exports: [CortesSucursalesService],
})
export class FinanceCortesSucursalesModule {}
