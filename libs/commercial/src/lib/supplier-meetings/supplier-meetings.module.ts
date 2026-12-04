import { Module } from '@nestjs/common';
import { SupplierMeetingsController } from './supplier-meetings.controller';
import { SupplierMeetingsService } from './supplier-meetings.service';
import { SupplierMeetingInvitationsService } from './supplier-meetings.invitacion.service';

// `[PQ.3.8]` Compras › Proveedores › Citas: la agenda de reuniones con el proveedor (anexo C §9.1).
// TenantKnexService y TenantContextService vienen del módulo global de plataforma, como en PurchaseCalendarModule.
@Module({
  controllers: [SupplierMeetingsController],
  // [PQ.3.12] La invitación por correo: MAILER_PORT viene del módulo global de correo (apagado sin credenciales).
  providers: [SupplierMeetingsService, SupplierMeetingInvitationsService],
  // [PQ.3.12.1] Visitas por WhatsApp la usa al agendar la visita elegida.
  exports: [SupplierMeetingInvitationsService],
})
export class SupplierMeetingsModule {}
