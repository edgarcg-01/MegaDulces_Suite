import { Module } from '@nestjs/common';
import { SupplierReviewsController } from './supplier-reviews.controller';
import { SupplierReviewsService } from './supplier-reviews.service';

// `[PQ.3.9]` Compras › Proveedores › Revisión: a quién le debemos la revisión de negocio y su ficha (anexo C §10.21).
// TenantKnexService y TenantContextService vienen del módulo global de plataforma; SUPPLIER_BALANCE_PORT, del binding
// global de apps/api (opcional: sin él, la cartera se declara no medida).
@Module({
  controllers: [SupplierReviewsController],
  providers: [SupplierReviewsService],
})
export class SupplierReviewsModule {}
