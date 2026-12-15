import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RolesGuard, RequirePermissions, Permission } from '@megadulces/platform-core';
import type { ReparticionCompraDto } from '@megadulces/contracts';

import { ReparticionCompraService } from './reparticion-compra.service';

/**
 * `[PQ.196]` La repartición de una compra por sucursal, sin precios (plan §22, R1). Controlador aparte, con el
 * mismo prefijo que `CommercialReplenishmentController`, para no tocar la firma del controlador grande: una
 * firma rota tumba el arranque de la API (#414). Sólo lee.
 *
 * Permisos (plan §22.3): los que Compras ya usa para ver la requisición y la orden. No se crea llave nueva en
 * R1; la del CEDIS es D55 y llega con R2.
 */
@ApiTags('commercial-replenishment')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('commercial/replenishment')
export class ReparticionCompraController {
  constructor(private readonly svc: ReparticionCompraService) {}

  @Get('requisitions/:id/allocation')
  @RequirePermissions(Permission.COMPRAS_REQUISICIONES_VER)
  @ApiOperation({ summary: 'PQ.196 — La repartición de una requisición por sucursal (cajas por producto y sucursal), sin precios, y si la orden de Kepler suma lo mismo. Sólo lee.' })
  porRequisicion(@Param('id') id: string): Promise<ReparticionCompraDto> {
    return this.svc.porRequisicion(id);
  }

  @Get('open-purchase-orders/:sucursal/:folio/allocation')
  @RequirePermissions(Permission.COMPRAS_PEDIDO_VER)
  @ApiOperation({ summary: 'PQ.196 — La repartición de la compra de una orden de Kepler, desde la requisición de la Suite que la originó. Sin requisición: lo dice. Respeta el alcance por sucursal. Sólo lee.' })
  porOrden(@Param('sucursal') sucursal: string, @Param('folio') folio: string): Promise<ReparticionCompraDto> {
    return this.svc.porOrden(sucursal, folio);
  }
}
