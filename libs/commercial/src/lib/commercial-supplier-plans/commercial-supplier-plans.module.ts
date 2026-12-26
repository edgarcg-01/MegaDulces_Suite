import { Module } from '@nestjs/common';
import { ObjectStorageService } from '@megadulces/platform-core';
import { SupplierPlansService } from './supplier-plans.service';
import { SupplierPlansController } from './supplier-plans.controller';

/**
 * `[PAM.1.7]` R1.3 — El plan anual que cada proveedor compromete con Mercadotecnia, de febrero a enero.
 *
 * Sin `imports`: `TenantKnexService` y `TenantContextService` son globales. El almacén de archivos se declara aquí,
 * como en Acuerdos. Se wirea en `AppModule` junto a `CommercialPromoAgreementsModule`.
 */
@Module({
  controllers: [SupplierPlansController],
  providers: [SupplierPlansService, ObjectStorageService],
  exports: [SupplierPlansService],
})
export class CommercialSupplierPlansModule {}
