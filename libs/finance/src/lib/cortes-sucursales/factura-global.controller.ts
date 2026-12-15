import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequirePermissions, RolesGuard } from '@megadulces/platform-core';
import type { DiaFacturaGlobalDetalleDto, FacturaGlobalDto } from '@megadulces/contracts';

import { FacturaGlobalService } from './factura-global.service';

/** `[CSU.GL.1]` — **La factura global de contado** (anexo TF §8i): por sucursal y día, qué debe entrar y qué tomó Kepler. Sólo lee. */
@ApiTags('finance-cortes-sucursales')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('finance/cortes-sucursales/factura-global')
export class FacturaGlobalController {
  constructor(private readonly svc: FacturaGlobalService) {}

  @Get()
  @RequirePermissions(Permission.FINANCE_CORTES_VER)
  @ApiOperation({ summary: '[CSU.GL.1] Por sucursal y día de venta: los tickets de contado que deben entrar en la factura global, los que tomó Kepler y lo que sobra o falta. Sólo lee. Filtros: from y to (AAAA-MM-DD, 31 días o menos; sin ellos, los 7 días que terminan ayer).' })
  lista(@Query('from') from?: string, @Query('to') to?: string): Promise<FacturaGlobalDto> {
    return this.svc.lista({ from, to });
  }

  @Get('dia')
  @RequirePermissions(Permission.FINANCE_CORTES_VER)
  @ApiOperation({ summary: '[CSU.GL.1] Un día de una sucursal, ticket por ticket: cuál debe entrar, cuál queda fuera y por qué, qué global lo tomó, y las cajas con su corte. Sólo lee.' })
  dia(@Query('sucursal') sucursal?: string, @Query('fecha') fecha?: string): Promise<DiaFacturaGlobalDetalleDto> {
    return this.svc.dia({ sucursal, fecha });
  }
}
