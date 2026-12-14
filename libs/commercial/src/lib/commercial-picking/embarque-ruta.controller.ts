import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Permission, RequireAuthGuard, RequirePermissions, RolesGuard } from '@megadulces/platform-core';
import type { PlanCargaResponse } from '@megadulces/contracts';
import { EmbarqueRutaService } from './embarque-ruta.service';

/**
 * `[GP.ST.12]` El plan de carga de una unidad (`FASE_GP_ANEXO_SURTIDO_TLMK_2026-12-09.md` §9).
 * Sólo lectura. Con `ALMACEN_CHECADO_GESTIONAR`, la clave que ya tiene el piso del checado y del
 * embarque: el permiso propio de embarque (`ALMACEN_EMBARQUE_GESTIONAR`) lo crea la carga por
 * escaneo (GP.15), no este controlador.
 */
@ApiTags('reparto-embarque-ruta')
@ApiBearerAuth()
@UseGuards(RequireAuthGuard, RolesGuard)
@Controller('reparto/embarque-ruta')
export class EmbarqueRutaController {
  constructor(private readonly service: EmbarqueRutaService) {}

  @Get('plan-de-carga')
  @RequirePermissions(Permission.ALMACEN_CHECADO_GESTIONAR)
  @ApiOperation({ summary: 'Pedidos surtidos de una unidad en el orden de carga: la última parada primero (al fondo), la primera junto a la puerta.' })
  @ApiQuery({ name: 'warehouse_id', required: true })
  @ApiQuery({ name: 'unidad', required: true, description: 'Clave de la unidad tal como la escribe Kepler (kdm1.c83).' })
  @ApiQuery({ name: 'dias', required: false, description: 'Días hacia atrás de fecha de pedido (1–30, 7 por omisión).' })
  planDeCarga(
    @Query('warehouse_id') warehouseId: string,
    @Query('unidad') unidad: string,
    @Query('dias') dias?: string,
  ): Promise<PlanCargaResponse> {
    return this.service.planDeCarga(warehouseId, unidad, dias);
  }
}
