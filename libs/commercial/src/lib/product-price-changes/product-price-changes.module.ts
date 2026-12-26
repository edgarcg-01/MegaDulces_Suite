import { Module } from '@nestjs/common';
import { ObjectStorageService } from '@megadulces/platform-core';
import { ProductPriceChangesController } from './product-price-changes.controller';
import { ProductPriceChangesService } from './product-price-changes.service';
import { TestigoDeKeplerService } from './testigo-de-kepler.service';

/**
 * `[CPK.1.3]` — Cambios de costo y precio de un producto (fase CPK, R1 C2): proponer, ver el plan y decidir.
 *
 * Sin `imports`: `TenantKnexService` y `TenantContextService` son globales. Se wirea en `AppModule` como el resto
 * de `libs/commercial`. ⛔ En R1 no escribe en Kepler: lo lee para el testigo (`[CPK.1.6]`).
 */
@Module({
  controllers: [ProductPriceChangesController],
  // `[CPK.1.4]` El almacenamiento privado de la evidencia, como en los acuerdos de MKT.
  // `[CPK.1.6]` El testigo: cada 10 minutos reconoce en Kepler lo aprobado y lo libera (su `@Cron` lo descubre Nest aquí).
  providers: [ProductPriceChangesService, ObjectStorageService, TestigoDeKeplerService],
  exports: [ProductPriceChangesService],
})
export class ProductPriceChangesModule {}
