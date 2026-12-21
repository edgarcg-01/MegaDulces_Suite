import { Module } from '@nestjs/common';
import { CreditoDepositosController } from './depositos.controller';
import { CreditoDepositosService } from './depositos.service';

/**
 * `[CAU.8.3]` Crédito › Depósitos. Sólo pide los dos globales de platform-core (`TenantKnexService`, `TenantContextService`); la
 * consulta de la llegada al banco es una constante de Cortes (`SQL_LLEGADA`), no un servicio, así que no importa su módulo.
 */
@Module({
  controllers: [CreditoDepositosController],
  providers: [CreditoDepositosService],
})
export class FinanceCreditoDepositosModule {}
