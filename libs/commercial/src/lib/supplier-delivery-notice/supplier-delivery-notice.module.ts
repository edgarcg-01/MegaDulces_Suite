import { Module } from '@nestjs/common';
import { SupplierDeliveryNoticeController } from './supplier-delivery-notice.controller';
import { SupplierDeliveryNoticeService } from './supplier-delivery-notice.service';

// `[PQ.149]` Compras › el aviso de entrega: proponer, confirmar, ver y cancelar.
// TenantKnexService, TenantContextService y ScopeService vienen del módulo global de plataforma, como en ApplicationCostModule.
@Module({
  controllers: [SupplierDeliveryNoticeController],
  providers: [SupplierDeliveryNoticeService],
})
export class SupplierDeliveryNoticeModule {}
