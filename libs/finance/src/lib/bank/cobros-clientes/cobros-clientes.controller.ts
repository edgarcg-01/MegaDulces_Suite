import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequirePermissions, RolesGuard, todayMx } from '@megadulces/platform-core';
import type { CobrosClientesDto } from '@megadulces/contracts';

import { CobrosClientesService } from './cobros-clientes.service';

const haceUnaSemana = (hoy: string): string => {
  const x = new Date(`${hoy}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() - 7);
  return x.toISOString().slice(0, 10);
};

/**
 * `[CAU.1.4]` — **Los cobros de clientes que el banco prueba** (`finance/bank/cobros-clientes`). Sólo lee: es la semana
 * en sombra (CAU.1.5). Ver = `FINANCE_BANK_VER`, como los demás de Bancos. ⛔ Sin botón de escribir: el alta en Kepler
 * llega con CAU.1.3, con su interruptor por sucursal y su permiso propio.
 */
@ApiTags('finance-bank')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('finance/bank/cobros-clientes')
export class CobrosClientesController {
  constructor(private readonly svc: CobrosClientesService) {}

  @Get()
  @RequirePermissions(Permission.FINANCE_BANK_VER)
  @ApiOperation({ summary: '[CAU.1.4] Los depósitos del rango con su propuesta de cobro (cliente, factura exacta, forma de pago) o por qué van a mano, y lo que la persona ya tecleó en Kepler. Sólo lee.' })
  bandeja(@Query('date_from') desde?: string, @Query('date_to') hasta?: string): Promise<CobrosClientesDto> {
    const hoy = todayMx();
    return this.svc.bandeja(desde || haceUnaSemana(hoy), hasta || hoy);
  }
}
