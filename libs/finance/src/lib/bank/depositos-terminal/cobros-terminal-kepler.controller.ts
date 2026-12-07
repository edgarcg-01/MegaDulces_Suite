import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequirePermissions, RolesGuard, todayMx } from '@megadulces/platform-core';
import type { CobrosTerminalKeplerDto } from '@megadulces/contracts';

import { CobrosTerminalKeplerService } from './cobros-terminal-kepler.service';

const primeroDelMes = (hoy: string): string => `${hoy.slice(0, 7)}-01`;

/**
 * `[CB.103.1]` — **Los cobros de terminal que la Suite escribe en Kepler** (`finance/bank/cobros-terminal`). Sólo lee.
 * Controlador propio para no tocar la firma inyectada de los demás (#414). Ver = `FINANCE_BANK_VER`, como los traspasos.
 * ⛔ Sin botón de escribir: la escritura la hace la pasada del worker, bajo el interruptor de cada sucursal.
 */
@ApiTags('finance-bank')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('finance/bank/cobros-terminal')
export class CobrosTerminalKeplerController {
  constructor(private readonly svc: CobrosTerminalKeplerService) {}

  @Get()
  @RequirePermissions(Permission.FINANCE_BANK_VER)
  @ApiOperation({ summary: '[CB.103.1] Los depósitos de terminal del rango: cuáles tienen su día de venta probado, cuáles escribió la Suite en Kepler o cedió a la tienda, los días detenidos con su motivo y si la escritura de cada sucursal está encendida. Sólo lee.' })
  estado(@Query('date_from') desde?: string, @Query('date_to') hasta?: string): Promise<CobrosTerminalKeplerDto> {
    const hoy = todayMx();
    return this.svc.estado(desde || primeroDelMes(hoy), hasta || hoy);
  }
}
