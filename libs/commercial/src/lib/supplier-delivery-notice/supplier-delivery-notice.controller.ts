import { Body, Controller, Get, Param, Post, Query, Req, Res, StreamableFile } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import type {
  AvisoEntrega, BandejaValeEntrada, CancelarAvisoEntregaDto, ConfirmarAvisoEntregaDto, EvaluacionAvisoEntrega, FacturasDelProveedor, PropuestaAvisoEntrega,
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
 * en Kepler. `propuesta`, `bandeja` y `facturas` se declaran ANTES de `:id` para que Nest no las tome por un id.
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

  @Get('bandeja')
  @RequirePermissions(Permission.COMPRAS_AVISO_ENTREGA)
  @ApiOperation({ summary: 'PQ.112.5: el apartado «Vale de entrada» — de las sucursales que ves, las facturas recibidas (15 días) que esperan su vale con cada sucursal donde su proveedor tiene OC abiertas, y los avisos confirmados (30 días). No arma la propuesta. No escribe' })
  bandeja(): Promise<BandejaValeEntrada> {
    return this.service.bandeja();
  }

  @Get('facturas')
  @RequirePermissions(Permission.COMPRAS_AVISO_ENTREGA)
  @ApiOperation({ summary: 'PQ.151: las facturas recibidas del proveedor de una OC (15 días por fecha de emisión), la más nueva primero, con su aviso vivo y si Kepler ya la aplicó. No escribe' })
  facturas(@Query('sucursal') sucursal: string, @Query('proveedor') proveedor: string): Promise<FacturasDelProveedor> {
    return this.service.facturas(sucursal, proveedor);
  }

  @Get('facturas/:uuid/xml')
  @RequirePermissions(Permission.COMPRAS_AVISO_ENTREGA)
  @ApiOperation({ summary: 'PQ.151: el XML de una factura recibida DEL PROVEEDOR con que se empareja (la Suite no guarda su PDF)' })
  async xml(@Param('uuid') uuid: string, @Query('sucursal') sucursal: string, @Query('proveedor') proveedor: string,
    @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    const { nombre, xml } = await this.service.xml(uuid, sucursal, proveedor);
    res.set('Content-Type', 'application/xml; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="${nombre}"`);
    return new StreamableFile(Buffer.from(xml, 'utf8'));
  }

  @Post('evaluar')
  @RequirePermissions(Permission.COMPRAS_AVISO_ENTREGA)
  @ApiOperation({ summary: 'PQ.151: lo que daría confirmar con estas decisiones (mismo cuerpo), sin guardar: cada concepto con su cantidad y precio contra la OC, y por qué no los demás' })
  evaluar(@Body() dto: ConfirmarAvisoEntregaDto): Promise<EvaluacionAvisoEntrega> {
    return this.service.evaluar(dto);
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
