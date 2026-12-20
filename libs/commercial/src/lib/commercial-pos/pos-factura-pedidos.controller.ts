import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, Post,
  Query, UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { UUID_CFDI, type CfdiDelPedidoBody, type PedidoFacturaSucursal, type PedidosFacturaRespuesta } from '@megadulces/contracts/pos/protocolo-caja';
import {
  CANONICAL_PARAM, composeFreshness, evalInput, Permission, RequirePermissions, RolesGuard, ScopeService, TenantContextService,
  TenantKnexService,
} from '@megadulces/platform-core';
import { darFolioFiscal, pedidosDeLaSucursal, sucursalDelPedido } from './pos-factura-pedidos';

const UUID_PEDIDO = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** El folio fiscal como lo pegan (con espacios, en minúsculas o con «UUID:» delante) a su forma del SAT; `null` si no es uno. */
export function folioFiscal(t: unknown): string | null {
  const u = String(t ?? '').replace(/^\s*(uuid|folio fiscal)\s*:?\s*/i, '').replace(/\s+/g, '').toUpperCase();
  return UUID_CFDI.test(u) ? u : null;
}

@Injectable()
export class PosFacturaPedidosService {
  constructor(private readonly tk: TenantKnexService, private readonly ctx: TenantContextService, private readonly scope: ScopeService) {}

  private quien(): string {
    const u = this.ctx.get()?.username?.trim();
    if (!u) throw new ForbiddenException('La sesión no dice quién eres: vuelve a entrar.');
    return u;
  }

  async listar(warehouse_codes: string[] | null): Promise<PedidosFacturaRespuesta> {
    const tenantId = this.ctx.requireTenantId();
    const { pedidos, ultimo_cfdi } = await this.tk.run(tenantId, (trx) => pedidosDeLaSucursal(trx, tenantId, warehouse_codes));
    return {
      pedidos,
      generated_at: new Date().toISOString(),
      // «Por confirmar» depende de que el CFDI ya haya llegado: la edad del testigo va con la bandeja.
      freshness: composeFreshness([evalInput('fiscal.cfdis', 'Facturas emitidas (SAT)', ultimo_cfdi, 12)]),
    };
  }

  /** Asienta el folio fiscal y devuelve el pedido como queda (su estado lo dice el testigo). */
  async darFolio(pedidoId: string, body: CfdiDelPedidoBody): Promise<PedidoFacturaSucursal> {
    if (!UUID_PEDIDO.test(String(pedidoId ?? ''))) throw new NotFoundException('No encontramos ese pedido.');
    const uuid = folioFiscal(body?.uuid);
    if (!uuid) throw new BadRequestException('Pega el folio fiscal del CFDI: 32 letras y números en 5 grupos con guiones.');
    const tenantId = this.ctx.requireTenantId();
    const suc = await this.tk.run(tenantId, (trx) => sucursalDelPedido(trx, tenantId, pedidoId));
    if (!suc) throw new NotFoundException('No encontramos ese pedido.');
    await this.scope.assertCanRead('warehouse', suc);
    const usuario = this.quien();
    const r = await this.tk.run(tenantId, (trx) => darFolioFiscal(trx, tenantId, pedidoId, uuid, usuario, [suc]));
    if (r === 'sin_pedido') throw new NotFoundException('No encontramos ese pedido.');
    if (r === 'de_otro_pedido') throw new ConflictException('Ese folio fiscal ya es de otro pedido: revisa que sea la factura de este ticket.');
    const { pedidos } = await this.tk.run(tenantId, (trx) => pedidosDeLaSucursal(trx, tenantId, [suc]));
    const p = pedidos.find((x) => x.id === pedidoId);
    if (!p) throw new NotFoundException('No encontramos ese pedido.');
    return p;
  }
}

/**
 * `[PDV.VAL]` R2 de la factura por QR — la bandeja de la sucursal (D2 a): los pedidos de factura del QR, con sus datos para
 * facturar en Kepler, y el folio fiscal del CFDI. Una llave por acto (ley 8): `STORE_POS_FACTURA_ATENDER`, recortada al
 * alcance de sucursales.
 */
@ApiTags('commercial-pos')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('commercial/pos/invoice-requests')
export class PosFacturaPedidosController {
  constructor(private readonly service: PosFacturaPedidosService, private readonly scope: ScopeService) {}

  @Get()
  @RequirePermissions(Permission.STORE_POS_FACTURA_ATENDER)
  @ApiQuery({ name: CANONICAL_PARAM.warehouse, required: false, description: 'Sucursal o CSV. Se recorta a tu alcance.' })
  @ApiOperation({ summary: 'Los pedidos de factura del QR de las sucursales de tu alcance: lo pendiente y lo resuelto de los últimos días.' })
  async listar(@Query() query: Record<string, unknown>): Promise<PedidosFacturaRespuesta> {
    const warehouse_codes = await this.scope.readParam(query, 'warehouse', 'commercial/pos/invoice-requests');
    return this.service.listar(warehouse_codes);
  }

  @Post(':id/cfdi')
  @RequirePermissions(Permission.STORE_POS_FACTURA_ATENDER)
  @ApiOperation({ summary: 'Da el folio fiscal del CFDI con que se facturó el pedido; la Suite lo confirma contra el SAT. No escribe en Kepler.' })
  darFolio(@Param('id') id: string, @Body() body: CfdiDelPedidoBody): Promise<PedidoFacturaSucursal> {
    return this.service.darFolio(id, body);
  }
}
