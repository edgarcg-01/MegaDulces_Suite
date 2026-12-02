import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequirePermissions, RolesGuard } from '@megadulces/platform-core';
import type { ActaDeCorteDelFolio } from '@megadulces/contracts';
import { InventoryCutActService } from './inventory-cut-act.service';
import { NoContadorDelFolioGuard } from './no-contador-del-folio.guard';

/**
 * `[ICR.Z0.4]` — **La puerta del acta de corte.** Controlador aparte (mismo prefijo que el del
 * conteo) para que el acta no comparta archivo con las rutas que otros frentes editan.
 *
 * Permiso: `SUPERVISAR`, como el teórico. El acta no trae cantidades, pero sí el corte y los
 * documentos de la tienda: es trabajo del capitán y la mesa, no del contador. Y queda NEGADA por
 * omisión a quien cuenta ese folio (`NoContadorDelFolioGuard`, `[ICR.M52]`): no lleva
 * `@ContadorPuede()`.
 */
@ApiTags('commercial-inventory-counts')
@ApiBearerAuth()
@UseGuards(RolesGuard, NoContadorDelFolioGuard)
@Controller('commercial/inventory/counts')
export class InventoryCutActController {
  constructor(private readonly service: InventoryCutActService) {}

  @Get(':id/cut-act')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({
    summary:
      'Acta de corte del folio TOTAL: último documento antes y primero después por tipo y caja, tránsito y capturados tarde — ICR.Z0.4',
  })
  cutAct(@Param('id') id: string): Promise<ActaDeCorteDelFolio> {
    return this.service.getCutAct(id);
  }
}
