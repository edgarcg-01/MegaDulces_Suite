import { Module } from '@nestjs/common';
import { SupplierContactsController } from './supplier-contacts.controller';
import { SupplierContactsService } from './supplier-contacts.service';

// `[PQ.3.32]` Compras › Proveedores › los contactos del proveedor en su ficha (anexo C §10.27). TenantKnexService y
// TenantContextService vienen del módulo global de plataforma, como en SupplierMeetingsModule. Visitas y Citas usan el
// repositorio (funciones dentro de su misma transacción), no este servicio: no hay inyección opcional que pueda faltar.
@Module({
  controllers: [SupplierContactsController],
  providers: [SupplierContactsService],
})
export class SupplierContactsModule {}
