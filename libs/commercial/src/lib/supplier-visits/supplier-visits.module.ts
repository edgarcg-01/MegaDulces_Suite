import { Module } from '@nestjs/common';
import { SupplierMeetingsModule } from '../supplier-meetings/supplier-meetings.module';
import { SupplierVisitsController } from './supplier-visits.controller';
import { SupplierVisitsService } from './supplier-visits.service';

// `[PQ.3.13]` Compras › Proveedores › Citas › Visitas por WhatsApp (anexo C §10.25). TenantKnexService y
// TenantContextService vienen del módulo global de plataforma, como en SupplierMeetingsModule.
// `[PQ.3.12.1]` La invitación por correo de la visita elegida es la de Citas (una sola instancia): la exporta su módulo.
@Module({
  imports: [SupplierMeetingsModule],
  controllers: [SupplierVisitsController],
  providers: [SupplierVisitsService],
})
export class SupplierVisitsModule {}
