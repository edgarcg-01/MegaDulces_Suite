import { Module } from '@nestjs/common';
import { CommercialReceivingModule } from '../commercial-receiving/commercial-receiving.module';
import { SalidasDeBodegaService } from './salidas-de-bodega.service';
import { SalidasDeBodegaController } from './salidas-de-bodega.controller';

/**
 * `[SDB.1]` **Salidas de bodega**, submódulo de Almacén ([fase SDB](../../../../../docs/IMPLEMENTACION/FASES/FASE_SDB_SALIDAS_DE_BODEGA.md)).
 *
 * El almacenista registra todo lo que sale de la bodega, todo el año, con su caducidad; el gerente lo consulta por
 * día. Es un registro propio: no depende del inventario ni lo mueve. El inventario y las caducidades lo LEEN después
 * (bodega al corte = precaptura − salidas; qué caducidad pasó al piso), por lo que este módulo publica su servicio.
 *
 * De la recepción toma sólo `ReceivingBoxesService` (buscar el producto por código, SKU o nombre, y su ficha de
 * unidades), que ese módulo publica: una sola pieza por acto (ley 9). `TenantKnexService`, `TenantContextService` y
 * `ScopeService` son globales.
 */
@Module({
  imports: [CommercialReceivingModule],
  controllers: [SalidasDeBodegaController],
  providers: [SalidasDeBodegaService],
  exports: [SalidasDeBodegaService],
})
export class CommercialBodegaExitsModule {}
