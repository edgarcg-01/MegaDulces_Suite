import { Body, Controller, Get, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequireAnyPermission, RequireAuthGuard, RequirePermissions, RolesGuard } from '@megadulces/platform-core';
import type {
  MapReviewDeactivateResult,
  MapReviewFinishBody,
  MapReviewRack,
  MapReviewResponse,
  MapReviewVerdictBody,
} from '@megadulces/contracts';
import { WarehouseMapReviewService } from './warehouse-map-review.service';

/**
 * `[ICR.Z0.2]` La revisión del mapa contra el piso (`/almacen/ubicaciones?vista=revision`).
 *
 * Revisar lo hace quien gestiona ubicaciones o quien supervisa el inventario (el capitán): claves
 * ya repartidas, sin clave nueva (regla 20). **Dar de baja** un anaquel es cambiar el catálogo: sólo
 * GESTIONAR. El alcance por almacén lo pone el servicio (escritura en Almacén).
 */
@ApiTags('warehouse-locations')
@ApiBearerAuth()
@UseGuards(RequireAuthGuard, RolesGuard)
@Controller('warehouse/locations/map-review')
export class WarehouseMapReviewController {
  constructor(private readonly svc: WarehouseMapReviewService) {}

  @Get()
  @RequireAnyPermission(Permission.ALMACEN_UBICACIONES_VER, Permission.ALMACEN_UBICACIONES_GESTIONAR, Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'La revisión abierta (o la última terminada) y los anaqueles del mapa con su veredicto (?warehouse_id=).' })
  get(@Query('warehouse_id') warehouseId: string): Promise<MapReviewResponse> {
    return this.svc.get(warehouseId);
  }

  @Post()
  @RequireAnyPermission(Permission.ALMACEN_UBICACIONES_GESTIONAR, Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Empieza la revisión del mapa del almacén (o devuelve la que ya está abierta).' })
  start(@Body() body: { warehouse_id: string }): Promise<MapReviewResponse> {
    return this.svc.start(body?.warehouse_id);
  }

  @Put(':id/racks/:rack')
  @RequireAnyPermission(Permission.ALMACEN_UBICACIONES_GESTIONAR, Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Lo que el capitán vio de un anaquel: existe con todas sus etiquetas, faltan etiquetas (cuáles) o no existe.' })
  setVerdict(@Param('id') id: string, @Param('rack') rack: string, @Body() body: MapReviewVerdictBody): Promise<MapReviewRack> {
    return this.svc.setVerdict(id, rack, body);
  }

  @Post(':id/racks/:rack/deactivate')
  @RequirePermissions(Permission.ALMACEN_UBICACIONES_GESTIONAR)
  @ApiOperation({ summary: 'Da de baja un anaquel marcado «No existe». Con confirmación, y nunca si un producto asignado ahí tiene existencia.' })
  deactivate(@Param('id') id: string, @Param('rack') rack: string, @Body() body: { confirmo?: boolean }): Promise<MapReviewDeactivateResult> {
    return this.svc.deactivate(id, rack, body);
  }

  @Post(':id/finish')
  @RequireAnyPermission(Permission.ALMACEN_UBICACIONES_GESTIONAR, Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Termina la revisión: todos los anaqueles con veredicto, y cuántos hay en el piso fuera del mapa.' })
  finish(@Param('id') id: string, @Body() body: MapReviewFinishBody): Promise<MapReviewResponse> {
    return this.svc.finish(id, body);
  }
}
