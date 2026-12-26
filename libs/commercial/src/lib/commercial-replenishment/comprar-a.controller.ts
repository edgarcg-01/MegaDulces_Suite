import { Body, Controller, Get, HttpCode, Param, Post, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequirePermissions, RolesGuard } from '@megadulces/platform-core';
import type { BuyFromQueryDto, BuyFromResponse, OpenSupplierLinesResponse } from '@megadulces/contracts';
import { ComprarAService } from './comprar-a.service';

/** `[PQ.203]` A quién se le compra cuando la línea no es quien entrega (FASE_PQ §23). */
@ApiTags('commercial-replenishment')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('commercial/replenishment/buy-from')
export class ComprarAController {
  constructor(private readonly svc: ComprarAService) {}

  /** POST porque la lista de renglones no cabe en la URL. No escribe nada. */
  @Post('options')
  @HttpCode(200)
  @RequirePermissions(Permission.COMPRAS_PEDIDO_VER)
  @ApiOperation({ summary: '[PQ.203] Para cada producto y sucursal: a quién se propone comprarle, quiénes lo han entregado y su costo por caja sin impuestos. Sólo lee.' })
  options(@Body() dto: BuyFromQueryDto): Promise<BuyFromResponse> { return this.svc.options(dto); }

  @Get('lines')
  @RequirePermissions(Permission.COMPRAS_PEDIDO_VER)
  @ApiOperation({ summary: '[PQ.203] Las líneas en las que se elige proveedor, con quién las encendió y cuándo.' })
  lines(): Promise<OpenSupplierLinesResponse> { return this.svc.lines(); }

  /**
   * D60: la marca la pone el gerente de Compras. Se usa AUTORIZAR porque es la llave que ya se reparte por persona a
   * quien compromete el dinero de la compra, y cambiar a nombre de quién sale es esa misma decisión.
   */
  @Put('lines/:supplierId')
  @RequirePermissions(Permission.COMPRAS_REQUISICIONES_AUTORIZAR)
  @ApiOperation({ summary: '[PQ.203] Enciende o apaga la elección de proveedor de una línea. Body: { enabled }. Las requisiciones vivas conservan su proveedor.' })
  setLine(@Param('supplierId') supplierId: string, @Body() dto: { enabled?: boolean }): Promise<OpenSupplierLinesResponse> {
    return this.svc.setLine(supplierId, dto?.enabled);
  }
}
