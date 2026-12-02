import { Module } from '@nestjs/common';
import { SupplierVisitsController } from './supplier-visits.controller';
import { SupplierVisitsService } from './supplier-visits.service';

// `[PQ.3.13]` Compras › Proveedores › Citas › Visitas por WhatsApp (anexo C §10.25). TenantKnexService y
// TenantContextService vienen del módulo global de plataforma, como en SupplierMeetingsModule.
@Module({
  controllers: [SupplierVisitsController],
  providers: [SupplierVisitsService],
})
export class SupplierVisitsModule {}
