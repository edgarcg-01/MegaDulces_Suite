import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { RolesGuard, RequirePermissions, Permission } from '@megadulces/platform-core';
import type { ErpPendingMenu, ErpOrderMatch, AndenValeEnCurso, AndenPaqueteOffline, AndenLlegadas } from '@megadulces/contracts';
import {
  ReceivingSessionService,
  OpenSessionDto,
  ScanDto,
  DiscrepancyKind,
} from './receiving-session.service';

/**
 * Fase WMS-REC (Pieza 1 — Modo recepción por escaneo / Vale vivo, ADR-044).
 * Todo el flujo de recepción por escaneo bajo `COMMERCIAL_INVENTORY_RECIBIR`.
 */
@ApiTags('commercial-receiving')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('commercial/receiving/sessions')
export class ReceivingSessionController {
  constructor(private readonly service: ReceivingSessionService) {}

  @Post()
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({
    summary:
      'Abrir un Vale de entrada (sesión de recepción): manual, desde orden de entrada del ERP o desde un embarque de traspaso (erp_transfer).',
  })
  open(@Body() body: OpenSessionDto) {
    return this.service.open(body);
  }

  @Get()
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({ summary: 'Listar sesiones de recepción (filtros: status/warehouse_id/limit)' })
  list(
    @Query('status') status?: string,
    @Query('warehouse_id') warehouseId?: string,
    @Query('limit') limit?: string,
  ) {
    return this.service.list({ status, warehouse_id: warehouseId, limit: limit ? Number(limit) : undefined });
  }

  @Get('pending-expiry')
  @RequirePermissions(Permission.COMMERCIAL_EXPIRY_CAPTURAR)
  @ApiOperation({
    summary:
      'Bandeja de Caducidades: mercancía ya aprobada en recepción (vale cerrado) a la que le falta declarar lote/caducidad. Ordenada por días esperando.',
  })
  pendingExpiry(@Query('warehouse_id') warehouseId?: string, @Query('limit') limit?: string) {
    return this.service.pendingExpiry({
      warehouse_id: warehouseId,
      limit: limit ? Number(limit) : undefined,
    });
  }

  /**
   * El MENU del Anden: a que sucursal entra la mercancia y cuanto falta por
   * recibir en cada una. Acotado al alcance de almacen del usuario.
   */
  @Get('erp-pending-branches')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({
    summary:
      'Menu del Anden: sucursales con vales de entrada de HOY (fecha de Mexico) que nadie abrio. Acotado al alcance de almacen del usuario; marca las que no tienen mapa sucursal->almacen.',
  })
  erpPendingBranches(): Promise<ErpPendingMenu> {
    return this.service.pendingErpBranches();
  }

  /**
   * `[WMS-REC.17]` Los vales abiertos y sin cerrar, para cambiar de camion a media captura.
   * Va ANTES de `@Get(':id')`: si no, Nest lo toma como un id y responde 400.
   */
  @Get('en-curso')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({
    summary:
      'Vales del Anden abiertos y sin cerrar (en captura), acotados al alcance de almacen: para volver a uno despues de atender otro camion.',
  })
  enCurso(@Query('limit') limit?: string): Promise<AndenValeEnCurso[]> {
    return this.service.inProgress(limit ? Number(limit) : undefined);
  }

  @Get('erp-pending')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({
    summary:
      'Vales de UNA sucursal sin abrir, listos para el Anden: ordenes de entrada de HOY y embarques de traspaso que vienen a su almacen.',
  })
  erpPending(@Query('sucursal') sucursal: string, @Query('limit') limit?: string): Promise<ErpOrderMatch[]> {
    return this.service.pendingErpOrders(sucursal, limit ? Number(limit) : undefined);
  }

  /**
   * `[WMS-REC.20]` Lo que el equipo baja para seguir sin red: los vales pendientes de UNA sucursal
   * con lo que espera cada uno. Va ANTES de `@Get(':id')`, igual que `en-curso`.
   */
  @Get('offline-pack')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({
    summary:
      'Paquete sin red del Anden: los vales pendientes de una sucursal (los mismos del menu, con su alcance) con los renglones que espera cada uno, armados igual que al abrir el vale.',
  })
  offlinePack(@Query('sucursal') sucursal: string): Promise<AndenPaqueteOffline> {
    return this.service.offlinePack(sucursal);
  }

  /**
   * `[WMS-REC.22]` Llegadas al andén: qué camiones llegaron, qué traían y si se les capturó la
   * caducidad. Permiso propio sin repartir (hoy sólo lo pasa el modo god). Va ANTES de
   * `@Get(':id')`, igual que `en-curso`.
   */
  @Get('arrivals')
  @RequirePermissions(Permission.ALMACEN_LLEGADAS_VER)
  @ApiOperation({
    summary:
      'Llegadas al anden: ordenes de entrada y traspasos de la ventana del Anden (hoy y 7 dias atras), cada uno con su vale, sus renglones y sus lotes. Marca los que Kepler ya recibio y nadie abrio en el Anden.',
  })
  arrivals(): Promise<AndenLlegadas> {
    return this.service.arrivals();
  }

  @Get('erp-search')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({
    summary:
      'Busca órdenes de entrada del ERP SOLO por folio, en todas las sucursales (el mismo folio existe en varias). Devuelve las coincidencias con proveedor, almacén, monto y nº de renglones para que el operador elija.',
  })
  erpSearch(@Query('folio') folio: string, @Query('limit') limit?: string) {
    return this.service.searchErpOrders(folio, limit ? Number(limit) : undefined);
  }

  @Get('erp-order')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({ summary: 'Buscar una orden de entrada del ERP por sucursal + últimos dígitos del folio (autollena proveedor + almacén)' })
  erpOrder(@Query('sucursal') sucursal: string, @Query('folio') folio: string) {
    return this.service.lookupErpOrder(sucursal, folio);
  }

  @Get('sucursal-map')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({ summary: 'Mapa configurado sucursal ERP → almacén destino' })
  sucursalMap() {
    return this.service.getSucursalMap();
  }

  @Post('sucursal-map')
  @RequirePermissions(Permission.COMMERCIAL_WAREHOUSES_GESTIONAR)
  @ApiOperation({ summary: 'Configurar el almacén destino de una sucursal ERP' })
  setSucursalMap(@Body() body: { sucursal: string; warehouse_id: string }) {
    return this.service.setSucursalMap(body?.sucursal, body?.warehouse_id);
  }

  @Get(':id')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({ summary: 'Detalle de una sesión + líneas + progreso (qué falta validar)' })
  detail(@Param('id') id: string) {
    return this.service.detail(id);
  }

  @Post(':id/scan')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({ summary: 'Escanear código de barras/SKU → suma a su línea (o crea sobrante)' })
  scan(@Param('id') id: string, @Body() body: ScanDto) {
    return this.service.scan(id, body);
  }

  @Post(':id/scans/:scanId/undo')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({ summary: '[PQ.193] Deshacer una lectura del vale de traspaso: queda marcada con quién y cuándo, no se borra' })
  undoScan(@Param('id') id: string, @Param('scanId') scanId: string): Promise<Record<string, unknown>> {
    return this.service.undoScan(id, scanId);
  }

  @Post(':id/lines/:lineId')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({ summary: 'Ajuste manual de una línea (cantidad recibida, discrepancia tipificada, notas)' })
  setLine(
    @Param('id') id: string,
    @Param('lineId') lineId: string,
    @Body() body: { received_qty?: number; discrepancy_kind?: DiscrepancyKind; notes?: string },
  ) {
    return this.service.setLine(id, lineId, body);
  }

  @Post(':id/add-line')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({ summary: 'Agregar una línea esperada manualmente' })
  addLine(@Param('id') id: string, @Body() body: { product_id?: string; barcode?: string; expected_qty?: number }) {
    return this.service.addLine(id, body);
  }

  @Post(':id/close')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({ summary: 'Cerrar la sesión (finaliza discrepancias: pending+esperado → faltante)' })
  close(@Param('id') id: string) {
    return this.service.close(id);
  }

  @Post(':id/close-with-pending-expiry')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({
    summary:
      '[CE.2.1] Cerrar un vale con renglones sin caducidad: sólo un supervisor, con motivo escrito. Lo no fechado sigue en «Por fechar».',
  })
  closeWithPendingExpiry(@Param('id') id: string, @Body() body: { reason?: string }): Promise<Record<string, unknown>> {
    return this.service.close(id, { reason: String(body?.reason ?? '') });
  }

  @Post(':id/cancel')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({ summary: 'Cancelar la sesión' })
  cancel(@Param('id') id: string) {
    return this.service.cancel(id);
  }
}
