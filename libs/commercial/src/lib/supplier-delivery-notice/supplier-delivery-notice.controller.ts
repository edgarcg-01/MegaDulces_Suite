import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type {
  AvisoEntrega, CancelarAvisoEntregaDto, ConfirmarAvisoEntregaDto, PropuestaAvisoEntrega,
} from '@megadulces/contracts/http/supplier-delivery-notice';
import { Permission, RequirePermissions } from '@megadulces/platform-core';
import { SupplierDeliveryNoticeService } from './supplier-delivery-notice.service';

interface Sesion {
  user?: { sub?: string; username?: string };
}

const quien = (req: Sesion) => ({ userId: String(req?.user?.sub ?? ''), username: req?.user?.username ?? null });

/**
 * `[PQ.149]` Compras › el aviso de entrega (anexo P §4): la factura del proveedor emparejada con sus OC antes del
 * camión. Todo pide `COMPRAS_AVISO_ENTREGA` (nueva, sin repartir: a qué puestos va lo decide Edgar, DP1). No escribe
 * en Kepler. `propuesta` se declara ANTES de `:id` para que Nest no la tome por un id.
 */
@ApiTags('compras-avisos-entrega')
@Controller('compras/avisos-entrega')
export class SupplierDeliveryNoticeController {
  constructor(private readonly service: SupplierDeliveryNoticeService) {}

  @Get('propuesta')
  @RequirePermissions(Permission.COMPRAS_AVISO_ENTREGA)
  @ApiOperation({ summary: 'PQ.149: lo que la Suite propone para una factura recibida: el proveedor de Kepler, sus renglones de OC abiertos con lo pendiente en su unidad, y cada concepto llevado a su renglón (o por qué no). No escribe' })
  propuesta(@Query('uuid') uuid: string, @Query('sucursal') sucursal: string, @Query('proveedor') proveedor?: string): Promise<PropuestaAvisoEntrega> {
    return this.service.propuesta(uuid, sucursal, proveedor);
  }

  @Post()
  @RequirePermissions(Permission.COMPRAS_AVISO_ENTREGA)
  @ApiOperation({ summary: 'PQ.149: confirmar el aviso de una factura — cada concepto con su renglón de OC (o ninguno) y, si lo liga la persona sin historia, su factor. El servidor vuelve a evaluar todo; compromete lo pendiente en la Suite' })
  confirmar(@Body() dto: ConfirmarAvisoEntregaDto, @Req() req: Sesion): Promise<AvisoEntrega> {
    return this.service.confirmar(quien(req), dto);
  }

  @Get(':id')
  @RequirePermissions(Permission.COMPRAS_AVISO_ENTREGA)
  @ApiOperation({ summary: 'PQ.149: un aviso con su factura y cada concepto (del XML) con lo que se confirmó' })
  ver(@Param('id') id: string): Promise<AvisoEntrega> {
    return this.service.ver(id);
  }

  @Post(':id/cancelar')
  @RequirePermissions(Permission.COMPRAS_AVISO_ENTREGA)
  @ApiOperation({ summary: 'PQ.149: cancelar un aviso con motivo. No borra; deja de estar en camino y libera la factura' })
  cancelar(@Param('id') id: string, @Body() dto: CancelarAvisoEntregaDto, @Req() req: Sesion): Promise<AvisoEntrega> {
    return this.service.cancelar(quien(req), id, dto);
  }
}
