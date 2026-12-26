import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequirePermissions, RolesGuard } from '@megadulces/platform-core';
import type { DepositosRespuesta } from '@megadulces/contracts';
import { CreditoDepositosService } from './depositos.service';

/**
 * `[CAU.8.3]` R-D1 — Crédito › **Depósitos** (`finance/credit/deposits`): qué cobro de crédito todavía no está en el banco. Una
 * sola llave, sólo para ver (D23). ⛔ No escribe nada, ni en la Suite ni en Kepler.
 */
@ApiTags('finance-credito')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('finance/credit/deposits')
export class CreditoDepositosController {
  constructor(private readonly svc: CreditoDepositosService) {}

  @Get()
  @RequirePermissions(Permission.FINANCE_CREDITO_DEPOSITOS_VER)
  @ApiOperation({ summary: '[CAU.8.3] Los cobros de crédito (U-A-7) del rango y si ya están en el banco, según la conciliación de Bancos; arriba, lo de antes del rango que no está. Filtros: date_from y date_to (AAAA-MM-DD); sin ellos, los últimos 60 días.' })
  depositos(@Query('date_from') desde?: string, @Query('date_to') hasta?: string): Promise<DepositosRespuesta> {
    return this.svc.depositos({ desde, hasta });
  }
}
