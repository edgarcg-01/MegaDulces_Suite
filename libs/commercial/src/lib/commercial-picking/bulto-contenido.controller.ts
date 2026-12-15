import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequireAnyPermission, RequireAuthGuard, RolesGuard } from '@megadulces/platform-core';
import type { BultoContenidoResponse } from '@megadulces/contracts';
import { BultoContenidoService } from './bulto-contenido.service';

/**
 * `[GP.ST.11]` Qué lleva un bulto, escaneando su etiqueta. Lo abre quien checa o quien carga (D-T13: almacén y
 * embarques); sólo lee.
 */
@ApiTags('almacen-embarque')
@ApiBearerAuth()
@UseGuards(RequireAuthGuard, RolesGuard)
@Controller('almacen/bulto')
export class BultoContenidoController {
  constructor(private readonly service: BultoContenidoService) {}

  @Get('contenido')
  @RequireAnyPermission(Permission.ALMACEN_EMBARQUE_GESTIONAR, Permission.ALMACEN_CHECADO_GESTIONAR)
  @ApiOperation({ summary: '[GP.ST.11] Pedido, etiqueta, dónde está y qué lleva el bulto de esa etiqueta.' })
  contenido(@Query('warehouse_id') warehouseId: string, @Query('codigo') codigo: string): Promise<BultoContenidoResponse> {
    return this.service.contenido(warehouseId, codigo);
  }
}
