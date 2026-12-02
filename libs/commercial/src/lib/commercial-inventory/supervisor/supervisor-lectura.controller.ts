import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequirePermissions, RolesGuard, SinGodMode } from '@megadulces/platform-core';
import { NoContadorDelFolioGuard } from '../no-contador-del-folio.guard';
import { InventorySupervisorLecturaService } from './supervisor-lectura.service';
import type { CapturasEnVivo, DesgloseDelAnaquel, GenteDelFolio } from './supervisor-lectura';

/**
 * ⭐⭐ `[ICR.UI.S]` Las lecturas del panel del supervisor: el anaquel nivel por nivel, la gente y las
 * capturas en vivo. **Sólo GET.** `SUPERVISAR` + supervisor asignado o capitán (en el servicio).
 * El guard de la ceguera va en la clase y ninguna ruta lleva `@ContadorPuede()`: quien cuenta el
 * folio no ve el piso de los demás (y, al cerrarse un anaquel, sus cantidades).
 */
@SinGodMode()
@ApiTags('commercial-inventory-supervisor')
@ApiBearerAuth()
@UseGuards(RolesGuard, NoContadorDelFolioGuard)
@Controller('commercial/inventory/counts')
export class InventorySupervisorLecturaController {
  constructor(private readonly service: InventorySupervisorLecturaService) {}

  @Get(':id/supervisor/people')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({
    summary:
      'La gente del folio (de la zona de quien pide): anaquel y nivel actual, capturas por hora del día, minutos desde su última captura por la hora del TELÉFONO (o de llegada, y lo dice) y su recorrido. ?dia=YYYY-MM-DD (hoy por omisión). ICR.UI.S',
  })
  people(@Param('id') id: string, @Query('dia') dia?: string): Promise<GenteDelFolio> {
    return this.service.people(id, dia);
  }

  @Get(':id/supervisor/rack/:aisleId')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({
    summary:
      'Un anaquel nivel por nivel y por vuelta: contado / vacío y quién / lo cuenta otro / pendiente, lo capturado (nombre y unidad; cantidades SÓLO con ese conteo cerrado), lo del mapa sin capturar y quién ayuda en cada nivel. aisleId = sin-rack para el montón. ICR.UI.S',
  })
  rack(@Param('id') id: string, @Param('aisleId') aisleId: string): Promise<DesgloseDelAnaquel> {
    return this.service.rack(id, aisleId);
  }

  @Get(':id/supervisor/rack/:aisleId/live')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Las últimas N capturas de un anaquel (hora, persona, producto, nivel); sin cantidades mientras ese conteo esté abierto. ?limite=1..50 (20). ICR.UI.S' })
  live(@Param('id') id: string, @Param('aisleId') aisleId: string, @Query('limite') limite?: string): Promise<CapturasEnVivo> {
    return this.service.live(id, aisleId, limite ? Number(limite) : undefined);
  }
}
