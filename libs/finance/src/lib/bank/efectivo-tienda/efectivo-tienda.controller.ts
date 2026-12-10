import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequirePermissions, RolesGuard, todayMx } from '@megadulces/platform-core';
import type { EfectivoTiendaDto } from '@megadulces/contracts';

import { EfectivoTiendaService } from './efectivo-tienda.service';

const primeroDelMes = (hoy: string): string => `${hoy.slice(0, 7)}-01`;

/**
 * `[CB.132.1]` — **El efectivo de las tiendas, leído por su llave** (`finance/bank/efectivo-tienda`). Sólo lee: no hay
 * nada que escribir en Kepler todavía (C2 va detrás de su interruptor). Ver = `FINANCE_BANK_VER`, como «Cobros de tarjeta».
 */
@ApiTags('finance-bank')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('finance/bank/efectivo-tienda')
export class EfectivoTiendaController {
  constructor(private readonly svc: EfectivoTiendaService) {}

  @Get()
  @RequirePermissions(Permission.FINANCE_BANK_VER)
  @ApiOperation({ summary: '[CB.132.1] Los depósitos en efectivo del rango (fecha del banco): su llave de tienda y día de venta, el cobro de la tienda que los prueba y lo depositado contra el efectivo del arqueo de cada día. Sólo lee.' })
  estado(@Query('date_from') desde?: string, @Query('date_to') hasta?: string): Promise<EfectivoTiendaDto> {
    const hoy = todayMx();
    return this.svc.estado(desde || primeroDelMes(hoy), hasta || hoy);
  }
}
