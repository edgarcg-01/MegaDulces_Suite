import { Module } from '@nestjs/common';
import { ScopeModule } from '@megadulces/platform-core';
import { EmbarqueRutaController } from './embarque-ruta.controller';
import { EmbarqueRutaService } from './embarque-ruta.service';

/**
 * `[GP.ST.10]` / `[GP.ST.12]` Parada del pedido y plan de carga. Módulo propio para tocar una sola
 * línea del módulo compartido de surtido; EXPORTA el servicio para que la carga por escaneo
 * (`embarque-carga`, GP.15) pida `paradasDePedidos` sin otro camino a la misma vista.
 */
@Module({
  imports: [ScopeModule],
  controllers: [EmbarqueRutaController],
  providers: [EmbarqueRutaService],
  exports: [EmbarqueRutaService],
})
export class EmbarqueRutaModule {}
