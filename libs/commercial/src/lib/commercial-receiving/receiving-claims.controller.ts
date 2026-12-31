import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { RolesGuard, RequirePermissions, Permission } from '@megadulces/platform-core';
import type { CerrarReclamoRequest, DecidirReclamoRequest, EsperanAComprasResponse, ReclamoDeRecepcion, ReclamosSinDecidirResponse } from '@megadulces/contracts';
import { EsperanAComprasService } from './esperan-a-compras.service';
import { ReceivingClaimsService } from './receiving-claims.service';

/**
 * **WMS-REC.8 — bandeja de reclamos de recepción (ADR-053).**
 *
 * Se ve con `COMPRAS_HALLAZGOS_VER`, el permiso de la bandeja que ya existe. Decidir pide
 * `COMPRAS_COSTO_DECIDIR`, que sólo tiene Compras: medido en prod el 2026-12-29, el de
 * gestionar hallazgos también lo tienen tiendas, finanzas, marketing y tesorería, y quien
 * recibe podría cerrar su propia diferencia (`[PQ.112.19]`). El crosswalk de traspasos pide
 * `COMMERCIAL_WAREHOUSES_GESTIONAR`, igual que el mapa sucursal→almacén del vale: es
 * configuración de almacenes, no seguimiento de reclamos.
 */
@ApiTags('commercial-receiving')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('commercial/receiving/claims')
export class ReceivingClaimsController {
  constructor(private readonly service: ReceivingClaimsService, private readonly esperan: EsperanAComprasService) {}

  @Get()
  @RequirePermissions(Permission.COMPRAS_HALLAZGOS_VER)
  @ApiOperation({
    summary:
      'Bandeja de reclamos de recepción: estado, responsable (proveedor vs sucursal que embarcó), monto y antigüedad. ' +
      'Filtros: status (o `abiertos`/`cerrados`), responsible_kind, kind, supplier_id, warehouse_id, warehouse_code, date_from/date_to, search.',
  })
  list(
    @Query('status') status?: string,
    @Query('responsible_kind') responsibleKind?: string,
    @Query('kind') kind?: string,
    @Query('supplier_id') supplierId?: string,
    @Query('warehouse_id') warehouseId?: string,
    @Query('warehouse_code') warehouseCode?: string,
    @Query('date_from') dateFrom?: string,
    @Query('date_to') dateTo?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.service.list({
      status,
      responsible_kind: responsibleKind,
      kind,
      supplier_id: supplierId,
      warehouse_id: warehouseId,
      warehouse_code: warehouseCode,
      date_from: dateFrom,
      date_to: dateTo,
      search,
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
    });
  }

  @Get('by-supplier')
  @RequirePermissions(Permission.COMPRAS_PROVEEDORES_VER)
  @ApiOperation({ summary: 'Reclamos agregados por proveedor (alimenta el scorecard de /compras/proveedores).' })
  bySupplier(@Query('window_days') windowDays?: string) {
    return this.service.bySupplier({ window_days: windowDays ? Number(windowDays) : undefined });
  }

  @Get('transfer-origins')
  @RequirePermissions(Permission.COMPRAS_HALLAZGOS_VER)
  @ApiOperation({
    summary:
      'Crosswalk capturado a mano TI### → almacén que embarcó, + los códigos de traspaso que ya llegaron y siguen sin dueño.',
  })
  transferOrigins() {
    return this.service.listTransferOrigins();
  }

  @Post('transfer-origins')
  @RequirePermissions(Permission.COMMERCIAL_WAREHOUSES_GESTIONAR)
  @ApiOperation({
    summary:
      'Captura el almacén que embarcó un TI### (decisión humana: el ERP no permite deducirla). Asigna los reclamos de ese código que estaban sin dueño.',
  })
  setTransferOrigin(@Body() body: { code: string; warehouse_id: string; note?: string }) {
    return this.service.setTransferOrigin(body?.code, body?.warehouse_id, body?.note);
  }

  @Get('undecided')
  @RequirePermissions(Permission.COMPRAS_COSTO_DECIDIR)
  @ApiOperation({ summary: 'Cuántos reclamos esperan que Compras decida y cuántas órdenes o avisos la esperan (la campana).' })
  async undecided(): Promise<ReclamosSinDecidirResponse> {
    const [r, waiting] = await Promise.all([this.service.undecided(), this.esperan.cuantos()]);
    return { ...r, waiting };
  }

  @Get('waiting')
  @RequirePermissions(Permission.COMPRAS_COSTO_DECIDIR)
  @ApiOperation({ summary: '[PQ.112.23] Lo que la recepción le dejó a Compras además de los reclamos: órdenes que no avanzan, lo que no llegó sin vale, lo que llegó distinto y camiones sin orden.' })
  waiting(): Promise<EsperanAComprasResponse> {
    return this.esperan.casos();
  }

  @Post('waiting/:id/attended')
  @RequirePermissions(Permission.COMPRAS_COSTO_DECIDIR)
  @ApiOperation({ summary: '[PQ.112.23] Marca atendido un aviso de la recepción. Una orden detenida no se marca: sale cuando se resuelve.' })
  attended(@Param('id') id: string): Promise<{ ok: true }> {
    return this.esperan.atender(id);
  }

  @Get(':id')
  @RequirePermissions(Permission.COMPRAS_HALLAZGOS_VER)
  @ApiOperation({ summary: 'Detalle de un reclamo (renglón, vale, responsable, monto y seguimiento).' })
  detail(@Param('id') id: string) {
    return this.service.detail(id);
  }

  @Post(':id/decide')
  @RequirePermissions(Permission.COMPRAS_COSTO_DECIDIR)
  @ApiOperation({ summary: 'Compras decide qué se hace con lo que no cuadró: nota de crédito, devolución, llega después, el vale está mal o nos lo quedamos.' })
  decide(@Param('id') id: string, @Body() body: DecidirReclamoRequest): Promise<ReclamoDeRecepcion> {
    return this.service.decide(id, body);
  }

  @Post(':id/claim')
  @RequirePermissions(Permission.COMPRAS_COSTO_DECIDIR)
  @ApiOperation({ summary: 'Marca el reclamo como pasado al responsable (canal + nota).' })
  markClaimed(@Param('id') id: string, @Body() body: { channel?: string; note?: string }) {
    return this.service.markClaimed(id, body || {});
  }

  @Post(':id/qty')
  @RequirePermissions(Permission.COMPRAS_COSTO_DECIDIR)
  @ApiOperation({
    summary:
      'Captura la cantidad reclamada de un dañado / producto_incorrecto (el andén no la tiene y no se le suma un toque al camión). Recalcula el monto.',
  })
  setQty(@Param('id') id: string, @Body() body: { qty_claimed: number }) {
    return this.service.setQty(id, body?.qty_claimed);
  }

  @Post(':id/resolve')
  @RequirePermissions(Permission.COMPRAS_COSTO_DECIDIR)
  @ApiOperation({
    summary:
      'Cierra el reclamo: accepted (lo reconoció) · discarded (era error de conteo nuestro, exige motivo y NO penaliza el fill rate) · written_off (perdido).',
  })
  resolve(@Param('id') id: string, @Body() body: CerrarReclamoRequest): Promise<ReclamoDeRecepcion> {
    return this.service.resolve(id, body || {});
  }
}
