import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CANONICAL_PARAM, Permission, RequirePermissions, RolesGuard, ScopeService, todayMx } from '@megadulces/platform-core';
import type { EfectivoTiendaDto, ReferenciasDeDepositoDto } from '@megadulces/contracts';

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
  constructor(
    private readonly svc: EfectivoTiendaService,
    private readonly scope: ScopeService,
  ) {}

  /**
   * `[CB.132.3]` La pantalla de la tienda (`/tienda/deposito`). Llave propia, NO `FINANCE_BANK_VER`: quien deposita
   * no tiene ninguna clave de Bancos (medido en prod el 2026-12-26: `cajero` y `encargado_tienda`, cero). El recorte
   * por sucursal lo hace `ScopeService`, no el query param: sin él, una tienda vería el efectivo de las otras ocho.
   */
  @Get('referencias')
  @RequirePermissions(Permission.STORE_DEPOSITO_REFERENCIA_VER)
  @ApiQuery({ name: CANONICAL_PARAM.warehouse, required: false, description: 'Sucursal o CSV de sucursales. Se recorta a lo que tu alcance permite.' })
  @ApiOperation({ summary: '[CB.132.3] Con qué número (`SSMMDDV`) deposita la tienda el efectivo de cada día de venta de la ventana, y cuánto cuenta el arqueo de ese día. Sólo lee.' })
  async referencias(@Query() query: Record<string, unknown>): Promise<ReferenciasDeDepositoDto> {
    return this.svc.referencias(await this.scope.readParam(query, 'warehouse', 'finance/bank/efectivo-tienda/referencias'), todayMx());
  }

  @Get()
  @RequirePermissions(Permission.FINANCE_BANK_VER)
  @ApiOperation({ summary: '[CB.132.1] Los depósitos en efectivo del rango (fecha del banco): su llave de tienda y día de venta, el cobro de la tienda que los prueba y lo depositado contra el efectivo del arqueo de cada día. Sólo lee.' })
  estado(@Query('date_from') desde?: string, @Query('date_to') hasta?: string): Promise<EfectivoTiendaDto> {
    const hoy = todayMx();
    return this.svc.estado(desde || primeroDelMes(hoy), hasta || hoy);
  }
}
