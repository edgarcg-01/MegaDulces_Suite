import { Module } from '@nestjs/common';
import { ObjectStorageService } from '@megadulces/platform-core';
import { ProductPriceChangesController } from './product-price-changes.controller';
import { ProductPriceChangesService } from './product-price-changes.service';

/**
 * `[CPK.1.3]` — Cambios de costo y precio de un producto (fase CPK, R1 C2): proponer, ver el plan y decidir.
 *
 * Sin `imports`: `TenantKnexService` y `TenantContextService` son globales. Se wirea en `AppModule` como el resto
 * de `libs/commercial`. ⛔ En R1 no escribe en Kepler.
 */
@Module({
  controllers: [ProductPriceChangesController],
  // `[CPK.1.4]` El almacenamiento privado de la evidencia, como en los acuerdos de MKT.
  providers: [ProductPriceChangesService, ObjectStorageService],
  exports: [ProductPriceChangesService],
})
export class ProductPriceChangesModule {}
