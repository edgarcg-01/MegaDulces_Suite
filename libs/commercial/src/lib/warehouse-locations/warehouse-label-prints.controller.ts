import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequireAuthGuard, RolesGuard, RequireAnyPermission, Permission } from '@megadulces/platform-core';
import type { LabelPrintsResponse, RegisterLabelPrintsBody, RegisterLabelPrintsResult } from '@megadulces/contracts';
import { WarehouseLabelPrintsService } from './warehouse-label-prints.service';

/**
 * `[ICR.Z.P2]` Etiquetas de nivel impresas (`/almacen/ubicaciones` › Imprimir etiquetas). Imprimir lo hace
 * quien lee el catálogo de ubicaciones: los mismos tres permisos que leerlo.
 */
@ApiTags('warehouse-label-prints')
@ApiBearerAuth()
@UseGuards(RequireAuthGuard, RolesGuard)
@Controller('warehouse/label-prints')
export class WarehouseLabelPrintsController {
  constructor(private readonly svc: WarehouseLabelPrintsService) {}

  @Get()
  @RequireAnyPermission(Permission.ALMACEN_UBICACIONES_VER, Permission.ALMACEN_UBICACIONES_ACOMODAR, Permission.ALMACEN_UBICACIONES_GESTIONAR)
  @ApiOperation({ summary: 'Qué niveles del almacén ya salieron impresos (la última vez y quién)' })
  list(@Query('warehouse_id') warehouseId: string): Promise<LabelPrintsResponse> {
    return this.svc.list(warehouseId);
  }

  @Post()
  @RequireAnyPermission(Permission.ALMACEN_UBICACIONES_VER, Permission.ALMACEN_UBICACIONES_ACOMODAR, Permission.ALMACEN_UBICACIONES_GESTIONAR)
  @ApiOperation({ summary: 'Anotar los niveles que se acaban de mandar a imprimir' })
  register(@Body() body: RegisterLabelPrintsBody): Promise<RegisterLabelPrintsResult> {
    return this.svc.register(body);
  }
}
