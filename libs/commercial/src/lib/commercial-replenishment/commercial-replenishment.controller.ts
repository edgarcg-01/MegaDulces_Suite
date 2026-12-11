import { Body, Controller, Get, Param, Post, Put, Query, Req, Res, UseGuards } from '@nestjs/common';
import { Response } from 'express';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RolesGuard, RequirePermissions, RequireAnyPermission, Permission } from '@megadulces/platform-core';
import { MonthlySalesResponse, OcDetalleDto, OcSeguimientoGuardadoDto, OcSeguimientoInputDto, RequisicionLigadaOcDto, RequisicionLigarOcInputDto } from '@megadulces/contracts';
import { CommercialReplenishmentService, CreateRequisitionDto, LoteRequisicionesCreado, parseSoloQuedado, ReceiveRequisitionDto, RequisicionEstadoCambiado, RequisicionesLoteResultado, WorklistProveedoresResponse } from './commercial-replenishment.service';
import { ReplenishmentExportService, PedidoExport } from './replenishment-export.service';

const REQ_ESTADO_LABEL: Record<string, string> = {
  draft: 'Borrador', pending_approval: 'Pendiente', approved: 'Aprobada',
  ordered: 'Ordenada', received: 'Recibida', cancelled: 'Cancelada',
};

/** Envía un buffer XLSX como descarga (nombre con fallback ASCII + UTF-8). */
function sendXlsx(res: Response, buf: Buffer, filename: string): void {
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${filename.replace(/[^ -~]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
  );
  res.setHeader('Content-Length', String(buf.length));
  res.end(buf);
}

/**
 * RA.4/RA.7 — Proyecto Compras (ADR-030). Existencia crítica + sugerido + requisiciones.
 * VER = lectura del reporte y requisiciones · GESTIONAR = crear/aprobar/rechazar requisición.
 */
@ApiTags('commercial-replenishment')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('commercial/replenishment')
export class CommercialReplenishmentController {
  constructor(
    private readonly svc: CommercialReplenishmentService,
    private readonly exporter: ReplenishmentExportService,
  ) {}

  @Get('critical-stock')
  @RequirePermissions(Permission.COMPRAS_PEDIDO_VER)
  @ApiOperation({ summary: 'Existencia crítica: existencia vs mín/reorden/máx + sugerido. Filtros: warehouse_id, warehouse_ids(CSV), supplier_id, abc, bucket, source, search, target_basis(min|reorder|max), scope(all).' })
  criticalStock(
    @Query('warehouse_id') warehouse_id?: string,
    @Query('warehouse_ids') warehouse_ids?: string,
    @Query('supplier_id') supplier_id?: string,
    @Query('category_id') category_id?: string,
    @Query('abc') abc?: string,
    @Query('xyz') xyz?: string,
    @Query('bucket') bucket?: string,
    @Query('source') source?: string,
    @Query('search') search?: string,
    @Query('target_basis') target_basis?: string,
    @Query('scope') scope?: string,
    @Query('sort_by') sort_by?: string,
    @Query('sort_dir') sort_dir?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.svc.criticalStock({ warehouse_id, warehouse_ids, supplier_id, category_id, abc, xyz, bucket, source, search, target_basis, scope, sort_by, sort_dir, page: page ? Number(page) : undefined, pageSize: pageSize ? Number(pageSize) : undefined });
  }

  @Get('purchase-suggestion')
  @RequirePermissions(Permission.COMPRAS_PEDIDO_VER)
  @ApiOperation({ summary: 'RA-PRO.17 — Compra sugerida anclada en el ritmo de compra REAL (entrada X-A-40). sugerido = max(0, ritmo_diario × cobertura − existencia/uxc − en_tránsito), valuado al costo real. Solo almacenes que compran directo. Filtros: warehouse_id(s), supplier_id, category_id, search, coverage_days(=30).' })
  purchaseSuggestion(
    @Query('warehouse_id') warehouse_id?: string,
    @Query('warehouse_ids') warehouse_ids?: string,
    @Query('supplier_id') supplier_id?: string,
    @Query('brand_id') brand_id?: string,
    @Query('category_id') category_id?: string,
    @Query('search') search?: string,
    @Query('coverage_days') coverage_days?: string,
    @Query('bucket') bucket?: string,
    @Query('scope') scope?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('product_ids') product_ids?: string,
  ) {
    return this.svc.purchaseSuggestion({ warehouse_id, warehouse_ids, supplier_id, brand_id, category_id, search, coverage_days: coverage_days ? Number(coverage_days) : undefined, bucket, scope, page: page ? Number(page) : undefined, pageSize: pageSize ? Number(pageSize) : undefined, product_ids });
  }

  @Get('transfer-suggestion')
  @RequirePermissions(Permission.COMPRAS_PEDIDO_VER)
  @ApiOperation({ summary: 'RA-PRO.20 — traspaso preciso (topología): déficit de sucursal ← stock del CEDIS que la surte. transfer = déficit × min(1, stock_cedis/Σdéficit), en cajas al costo real. Filtros: warehouse_id(destino), warehouse_ids(CSV: la que recibe O la que manda), supplier_id, category_id, search, coverage_days(=30).' })
  transferSuggestion(
    @Query('warehouse_id') warehouse_id?: string,
    @Query('supplier_id') supplier_id?: string,
    @Query('brand_id') brand_id?: string,
    @Query('category_id') category_id?: string,
    @Query('search') search?: string,
    @Query('coverage_days') coverage_days?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('product_ids') product_ids?: string,
    // [PQ.171] La selección de sucursales del Pedido: el traspaso entra si la que recibe o la que manda está en ella.
    @Query('warehouse_ids') warehouse_ids?: string,
  ) {
    return this.svc.transferPlan({ warehouse_id, warehouse_ids, supplier_id, brand_id, category_id, search, coverage_days: coverage_days ? Number(coverage_days) : undefined, page: page ? Number(page) : undefined, pageSize: pageSize ? Number(pageSize) : undefined, product_ids });
  }

  @Get('overstock')
  @RequirePermissions(Permission.COMPRAS_PEDIDO_VER)
  @ApiOperation({ summary: 'RA-PRO.19 — sobrestock (capital inmovilizado) por almacén, topología-aware (CEDIS vs demanda de red). excedente = max(0, stock − demanda_efectiva × over_days), valuado en cajas al costo real. Filtros: warehouse_id, warehouse_ids (CSV, la selección del Pedido), supplier_id, category_id, search, over_days(=90).' })
  overstock(
    @Query('warehouse_id') warehouse_id?: string,
    @Query('supplier_id') supplier_id?: string,
    @Query('brand_id') brand_id?: string,
    @Query('category_id') category_id?: string,
    @Query('search') search?: string,
    @Query('over_days') over_days?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('product_ids') product_ids?: string,
    @Query('warehouse_ids') warehouse_ids?: string,
  ) {
    return this.svc.overstockList({ warehouse_id, warehouse_ids, supplier_id, brand_id, category_id, search, over_days: over_days ? Number(over_days) : undefined, page: page ? Number(page) : undefined, pageSize: pageSize ? Number(pageSize) : undefined, product_ids });
  }

  @Get('workbook')
  @RequirePermissions(Permission.COMPRAS_PEDIDO_VER)
  @ApiOperation({ summary: 'RA-PRO.32 — Réplica del workbook del comprador: una fila por SKU con UXC, costo/caja y, por cada COLUMNA (sucursal o una sola General de red), su venta 30d/existencia/pedido en cajas + $Pedido/Valor Venta/Valor Existencia. Columnas dinámicas por almacén (sin hardcode). Filtros: supplier_id, category_id, search, coverage_days(=30), scope(needed), warehouse_ids(CSV, una/varias), group(general=agregado de red).' })
  workbook(
    @Query('supplier_id') supplier_id?: string,
    @Query('brand_id') brand_id?: string,
    @Query('category_id') category_id?: string,
    @Query('search') search?: string,
    @Query('coverage_days') coverage_days?: string,
    @Query('scope') scope?: string,
    @Query('warehouse_ids') warehouse_ids?: string,
    @Query('group') group?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('iad') iad?: string,
    @Query('only_overstock') only_overstock?: string,
    @Query('agotados') agotados?: string,
    @Query('coverage_mode') coverage_mode?: string,
    // [PQ.95] «Con freno»: fin de pico en alguna sucursal o temporada confirmada.
    @Query('freno') freno?: string,
  ) {
    return this.svc.workbook({ supplier_id, brand_id, category_id, search, coverage_days: coverage_days ? Number(coverage_days) : undefined, coverage_mode, scope, warehouse_ids, group, page: page ? Number(page) : undefined, pageSize: pageSize ? Number(pageSize) : undefined, iad, only_overstock: only_overstock === 'true' || only_overstock === '1', agotados: agotados === 'true' || agotados === '1', freno: freno === 'true' || freno === '1' });
  }

  @Get('workbook.xlsx')
  @RequirePermissions(Permission.COMPRAS_PEDIDO_VER)
  @ApiOperation({ summary: 'RA-PRO.32.5 — Workbook del comprador a Excel: hoja "Todos" + UNA HOJA por proveedor (columnas por punto de compra) + hoja "Traspasos" (CEDIS→sucursal). Mismos filtros que /workbook; exporta TODO sin paginar.' })
  async workbookXlsx(
    @Res() res: Response,
    @Query('supplier_id') supplier_id?: string,
    @Query('brand_id') brand_id?: string,
    @Query('category_id') category_id?: string,
    @Query('search') search?: string,
    @Query('coverage_days') coverage_days?: string,
    @Query('scope') scope?: string,
    @Query('warehouse_ids') warehouse_ids?: string,
    @Query('group') group?: string,
    @Query('iad') iad?: string,
    @Query('only_overstock') only_overstock?: string,
    @Query('flat') flat?: string,
    @Query('coverage_mode') coverage_mode?: string,
    // [PQ.95] El mismo «Con freno» de la pantalla: el Excel refleja exacto lo que se ve.
    @Query('freno') freno?: string,
  ) {
    // Mismos filtros que la tabla en pantalla (incluye group=desglosar/englobar + iad + sobrestock)
    // → el Excel refleja EXACTO lo que ve el comprador, sin paginar.
    const data = await this.svc.workbook({
      supplier_id, brand_id, category_id, search, coverage_days: coverage_days ? Number(coverage_days) : undefined, coverage_mode,
      scope, warehouse_ids, group,
      iad: iad === 'accel' || iad === 'decel' ? iad : undefined,
      only_overstock: only_overstock === 'true' || only_overstock === '1',
      freno: freno === 'true' || freno === '1',
      export: true,
    });
    // Hoja "Traspasos" — mismos filtros estructurales (proveedor/categoría/búsqueda/cobertura).
    // No se acotan por iad/scope/sobrestock (refinamientos del pedido de compra).
    // [PQ.171] Sí por la selección de sucursales, igual que la pantalla: entra el traspaso que recibe
    // O manda una sucursal elegida. Antes era la red entera y no cuadraba con lo que se veía.
    const transfers = await this.svc.transferPlan({
      warehouse_ids, supplier_id, brand_id, category_id, search,
      coverage_days: coverage_days ? Number(coverage_days) : undefined,
      export: true,
    });
    // [PQ.44] D25: las hojas de pedido dicen con qué cobertura salieron; la de traspasos, la suya.
    const dias = [...new Set(Object.values(data.cobertura_columnas ?? {}))].sort((a, b) => a - b).join(' o ');
    const payload = { coverage_days: transfers.coverage_days, coverage_label: data.coverage_mode === 'sucursal' ? `la de cada sucursal (${dias} días)` : data.coverage_days + ' días', territories: data.territories, rows: data.rows, transfers: transfers.rows };
    // Export unificado (canónico): hoja "Todos" (plano) + una hoja por proveedor + hoja "Traspasos".
    // `flat=true` conserva la variante de solo-plano (compat); default = unificado.
    const buf = (flat === 'true' || flat === '1')
      ? await this.exporter.buildWorkbookFlat(payload)
      : await this.exporter.buildWorkbookUnified(payload);
    sendXlsx(res, buf, this.exporter.fileNameWorkbook(data.coverage_days));
  }

  @Get('in-transit/:productId')
  @RequirePermissions(Permission.COMPRAS_PEDIDO_VER)
  @ApiOperation({ summary: 'RA-PRO.44 — Qué viene en camino de un SKU: OCs abiertas (X-A-35 sin X-A-40) con folio, fecha, llegada estimada y cantidad.' })
  inTransitDetail(@Param('productId') productId: string) {
    return this.svc.inTransitDetail(productId);
  }

  @Get('open-purchase-orders')
  @RequirePermissions(Permission.COMPRAS_PEDIDO_VER)
  @ApiOperation({ summary: 'RA-PRO.45 — OCs de Kepler abiertas (X-A-35 sin X-A-40), por antigüedad, con la probabilidad de que lleguen. La vista inversa de "En camino": lo que compras tiene que cerrar o cancelar.' })
  openPurchaseOrders(@Query('sucursal') sucursal?: string, @Query('min_days') min_days?: string) {
    return this.svc.openPurchaseOrders({ sucursal, min_days: min_days ? Number(min_days) : undefined });
  }

  @Get('open-purchase-orders/:sucursal/:folio')
  @RequirePermissions(Permission.COMPRAS_PEDIDO_VER)
  @ApiOperation({ summary: 'RA-PRO.61 — Una OC de Kepler completa (encabezado, todos los renglones, recepciones, % surtido en dinero y seguimiento con historia) para su PDF de consulta. Respeta el alcance por sucursal.' })
  openPurchaseOrderDetail(@Param('sucursal') sucursal: string, @Param('folio') folio: string): Promise<OcDetalleDto> {
    return this.svc.openPurchaseOrderDetail(sucursal, folio);
  }

  @Put('open-purchase-orders/:sucursal/:folio/seguimiento')
  @RequirePermissions(Permission.COMPRAS_PEDIDO_GESTIONAR)
  @ApiOperation({ summary: 'RA-PRO.62 — Estatus de seguimiento de una OC de Kepler (vigente / detenida por pago / detenida por logística / backorder / no surtida-cancelada). Registro de Compras: NO toca Kepler. Nota obligatoria salvo vigente.' })
  setPurchaseOrderFollowup(
    @Param('sucursal') sucursal: string,
    @Param('folio') folio: string,
    // Tipado con el contrato; igual se valida adentro (validarSeguimiento), porque el cuerpo llega sin garantías.
    @Body() body: Partial<OcSeguimientoInputDto>,
  ): Promise<OcSeguimientoGuardadoDto> {
    return this.svc.setPurchaseOrderFollowup(sucursal, folio, body);
  }

  @Get('workbook/:productId/monthly')
  @RequirePermissions(Permission.COMPRAS_PEDIDO_VER)
  @ApiOperation({ summary: 'RA-PRO.65 — Venta por mes de un SKU (24 meses, en dinero y en cajas donde el peldaño está medido), de una sucursal (code) o de la red. Las rutas cuentan en su sucursal madre. Incluye el prorrateo 60/40 del sistema anterior como referencia.' })
  monthlySales(@Param('productId') productId: string, @Query('code') code?: string): Promise<MonthlySalesResponse> {
    return this.svc.monthlySales(productId, code);
  }

  @Get('workbook/:productId')
  @RequirePermissions(Permission.COMPRAS_PEDIDO_VER)
  @ApiOperation({ summary: 'RA-PRO.32 — Detalle drill-down de un SKU: economía + desglose por almacén de los 4 puntos de compra. coverage_days(=30).' })
  workbookDetail(
    @Param('productId') productId: string,
    @Query('coverage_days') coverage_days?: string,
  ) {
    return this.svc.workbookDetail(productId, coverage_days ? Number(coverage_days) : undefined);
  }

  @Get('critical-stock.xlsx')
  @RequirePermissions(Permission.COMPRAS_PEDIDO_VER)
  @ApiOperation({ summary: 'Existencia crítica → Excel con diseño (mismos filtros que /critical-stock; exporta TODAS las filas del filtro, sin paginar).' })
  async criticalStockXlsx(
    @Res() res: Response,
    @Query('warehouse_id') warehouse_id?: string,
    @Query('warehouse_ids') warehouse_ids?: string,
    @Query('supplier_id') supplier_id?: string,
    @Query('category_id') category_id?: string,
    @Query('abc') abc?: string,
    @Query('xyz') xyz?: string,
    @Query('bucket') bucket?: string,
    @Query('source') source?: string,
    @Query('search') search?: string,
    @Query('target_basis') target_basis?: string,
    @Query('scope') scope?: string,
    @Query('sort_by') sort_by?: string,
    @Query('sort_dir') sort_dir?: string,
  ) {
    const report = await this.svc.criticalStock({
      warehouse_id, warehouse_ids, supplier_id, category_id, abc, xyz, bucket, source, search, target_basis, scope, sort_by, sort_dir,
      export: true,
    });
    const buf = await this.exporter.build(report);
    const filename = this.exporter.fileName(report);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${filename.replace(/[^ -~]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    );
    res.setHeader('Content-Length', String(buf.length));
    res.end(buf);
  }

  @Post('pedido.xlsx')
  @RequirePermissions(Permission.COMPRAS_PEDIDO_VER)
  @ApiOperation({ summary: 'Exporta un PEDIDO armado (cockpit/consolidado) a Excel con diseño. body = { title, supplier_name, warehouse_label, via, basis, source_warehouse_code, multi_warehouse, lines[] }.' })
  async pedidoXlsx(@Res() res: Response, @Body() body: PedidoExport) {
    const order: PedidoExport = { ...body, lines: Array.isArray(body?.lines) ? body.lines : [] };
    const buf = order.by_supplier
      ? await this.exporter.buildPedidoBySupplier(order)
      : await this.exporter.buildPedido(order);
    const name = order.by_supplier ? this.exporter.fileNameWorkbook(0) : this.exporter.fileNamePedido(order);
    sendXlsx(res, buf, name);
  }

  @Get('requisitions/:id/export.xlsx')
  @RequirePermissions(Permission.COMPRAS_REQUISICIONES_VER)
  @ApiOperation({ summary: 'Exporta una requisición (header + líneas) a Excel con diseño.' })
  async requisitionXlsx(@Res() res: Response, @Param('id') id: string) {
    const r: any = await this.svc.getRequisition(id);
    const isTransfer = (r.lines || []).some((l: any) => l.source_type === 'branch');
    const order: PedidoExport = {
      title: `REQUISICIÓN ${r.folio}`,
      supplier_name: r.supplier_name,
      warehouse_label: [r.warehouse_code, r.warehouse_name].filter(Boolean).join(' · '),
      via: isTransfer ? 'transfer' : 'purchase',
      basis: r.target_basis,
      folio: r.folio,
      estado: REQ_ESTADO_LABEL[r.estado] ?? r.estado,
      lines: (r.lines || []).map((l: any) => ({
        sku: l.sku, nombre: l.nombre,
        on_hand: l.on_hand, in_transit: l.in_transit,
        reorder_point: l.reorder_point, max_stock: l.max_stock,
        // `[PQ.166]` `final_qty` va en CAJAS (line_cost = final_qty × costo de caja): antes salía rotulado
        // «Piezas» y el Excel no tenía columna ni total de cajas. Las piezas se derivan con el factor del plan;
        // sin factor, se dice (`piezas: null`), no se inventa.
        suggested_qty: l.suggested_qty, cajas: l.final_qty, uxc: l.uxc ?? null,
        piezas: l.uxc ? Number(l.final_qty) * Number(l.uxc) : null,
        received_qty: l.received_qty,
        unit_cost: l.unit_cost, line_cost: l.line_cost,
      })),
    };
    const buf = await this.exporter.buildPedido(order);
    sendXlsx(res, buf, `Requisicion_${(r.folio || id).replace(/[^A-Za-z0-9]+/g, '_')}.xlsx`);
  }

  @Get('critical-stock/summary')
  @RequirePermissions(Permission.COMPRAS_PEDIDO_VER)
  @ApiOperation({ summary: 'KPIs por bucket + costo sugerido + VALOR del punto de abasto (mín/reorden/máx) del filtro.' })
  summary(
    @Query('warehouse_id') warehouse_id?: string,
    @Query('warehouse_ids') warehouse_ids?: string,
    @Query('supplier_id') supplier_id?: string,
    @Query('search') search?: string,
    @Query('category_id') category_id?: string,
    @Query('target_basis') target_basis?: string,
  ) {
    return this.svc.summary({ warehouse_id, warehouse_ids, supplier_id, search, category_id, target_basis });
  }

  @Get('dead-stock')
  @RequirePermissions(Permission.COMPRAS_PEDIDO_VER)
  @ApiOperation({ summary: 'Stock muerto: existencia SIN política de reorden (no rota → capital inmovilizado). Filtros: warehouse_id, warehouse_ids(CSV), supplier_id, search.' })
  deadStock(
    @Query('warehouse_id') warehouse_id?: string,
    @Query('warehouse_ids') warehouse_ids?: string,
    @Query('supplier_id') supplier_id?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.svc.deadStock({ warehouse_id, warehouse_ids, supplier_id, search, page: page ? Number(page) : undefined, pageSize: pageSize ? Number(pageSize) : undefined });
  }

  /**
   * `[RA.SOB]` Sobrante: dónde está parado el inventario (por tramo de cobertura) y qué de eso lo
   * compramos y nunca salió.
   *
   * Mismo permiso que el Pedido (`COMPRAS_PEDIDO_VER`) y no uno nuevo: es la otra cara de la misma
   * decisión —qué comprar se decide mirando qué sobra— y quien no puede ver el pedido tampoco
   * tiene nada que hacer acá. Un permiso nuevo habría que repartirlo a los mismos 9 roles.
   */
  @Get('sobrante')
  @RequirePermissions(Permission.COMPRAS_PEDIDO_VER)
  @ApiOperation({ summary: 'Inventario por tramo de cobertura + lo comprado que nunca salió. Filtros: warehouse_ids(CSV), supplier_id, search, tramo, solo_quedado, ventana_dias.' })
  sobrante(
    @Query('warehouse_id') warehouse_id?: string,
    @Query('warehouse_ids') warehouse_ids?: string,
    @Query('supplier_id') supplier_id?: string,
    @Query('search') search?: string,
    @Query('tramo') tramo?: string,
    @Query('solo_quedado') solo_quedado?: string,
    @Query('ventana_dias') ventana_dias?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.svc.sobrante({
      warehouse_id, warehouse_ids, supplier_id, search, tramo,
      // ⚠️ `Boolean('false')` da true. La lectura vive en `parseSoloQuedado`, probada aparte.
      solo_quedado: parseSoloQuedado(solo_quedado),
      ventana_dias: ventana_dias ? Number(ventana_dias) : undefined,
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
    });
  }

  /**
   * `[RA.PM]` La autopsia de la compra: qué pedimos que no volvió a salir.
   *
   * ⛔ **Depende de `analytics.mv_purchase_postmortem`** (migración `20261009133029`), que es
   * ADITIVA y que el código LEE: va a prod **ANTES** que este deploy. Si el deploy llegara primero,
   * el endpoint tira 42P01 y la pestaña queda rota — no vacía, rota.
   */
  @Get('postmortem')
  @RequirePermissions(Permission.COMPRAS_PEDIDO_VER)
  @ApiOperation({ summary: 'Autopsia de la compra: comprado vs lo que volvió a salir, por (almacén, producto). Filtros: warehouse_ids(CSV), supplier_id, search, veredicto, solo_venden.' })
  postmortem(
    @Query('warehouse_id') warehouse_id?: string,
    @Query('warehouse_ids') warehouse_ids?: string,
    @Query('supplier_id') supplier_id?: string,
    @Query('search') search?: string,
    @Query('veredicto') veredicto?: string,
    @Query('solo_venden') solo_venden?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.svc.postmortem({
      warehouse_id, warehouse_ids, supplier_id, search, veredicto,
      // Misma lectura que `solo_quedado`: `Boolean('false')` es true.
      solo_venden: parseSoloQuedado(solo_venden),
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
    });
  }

  @Get('filters')
  // Lookup compartido (almacenes/proveedores/categorías) para los selects de VARIOS
  // submódulos → basta con poder VER cualquiera de ellos (vista autosuficiente).
  @RequireAnyPermission(
    Permission.COMPRAS_PEDIDO_VER, Permission.COMPRAS_REQUISICIONES_VER, Permission.COMPRAS_ORDENES_VER,
    Permission.COMPRAS_HALLAZGOS_VER, Permission.COMPRAS_PROVEEDORES_VER, Permission.COMPRAS_CATEGORIAS_VER,
    Permission.COMPRAS_RED_VER, Permission.COMPRAS_DESCUENTOS_VER,
  )
  @ApiOperation({ summary: 'Almacenes + proveedores + categorías de compra con política (para los selects del frontend).' })
  filters() { return this.svc.filters(); }

  @Get('categories')
  @RequirePermissions(Permission.COMPRAS_CATEGORIAS_VER)
  @ApiOperation({ summary: 'RA-PRO.12 — categorías de compra con # productos / # proveedores + flag de duplicado (normalización).' })
  listCategories(@Query('search') search?: string) { return this.svc.listCategories({ search }); }

  @Post('categories/merge')
  @RequirePermissions(Permission.COMPRAS_CATEGORIAS_GESTIONAR)
  @ApiOperation({ summary: 'RA-PRO.12 — fusiona categorías: repunta productos de from_ids[] → into_id y soft-borra las fusionadas.' })
  mergeCategories(@Body() body: { into_id: string; from_ids: string[] }) { return this.svc.mergeCategories(body?.into_id, body?.from_ids || []); }

  @Post('categories/auto-dedup')
  @RequirePermissions(Permission.COMPRAS_CATEGORIAS_GESTIONAR)
  @ApiOperation({ summary: 'RA-PRO.12 — auto-fusiona categorías de NOMBRE IDÉNTICO (canónica = la de más productos).' })
  autoDedupCategories() { return this.svc.autoDedupCategories(); }

  @Post('categories/:id/rename')
  @RequirePermissions(Permission.COMPRAS_CATEGORIAS_GESTIONAR)
  @ApiOperation({ summary: 'RA-PRO.12 — renombra una categoría.' })
  renameCategory(@Param('id') id: string, @Body() body: { name: string }) { return this.svc.renameCategory(id, body?.name); }

  @Get('worklist')
  @RequirePermissions(Permission.COMPRAS_PEDIDO_VER)
  @ApiOperation({ summary: 'RA-PRO.8 — "Qué toca": ciclos de reabasto por almacén×proveedor (canal compra/traspaso + cadencia + próximo pedido + sugerido por horizonte). Filtros: warehouse_id(s), via(purchase|transfer), status(due), search.' })
  worklist(
    @Query('warehouse_id') warehouse_id?: string,
    @Query('warehouse_ids') warehouse_ids?: string,
    @Query('via') via?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('target_basis') target_basis?: string,
    @Query('category_id') category_id?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.svc.worklist({ warehouse_id, warehouse_ids, via, status, search, target_basis, category_id, page: page ? Number(page) : undefined, pageSize: pageSize ? Number(pageSize) : undefined });
  }

  @Get('worklist/proveedores')
  @RequirePermissions(Permission.COMPRAS_PEDIDO_VER)
  @ApiOperation({ summary: '[PQ.4] La agenda: una fila por PROVEEDOR (cuándo toca, en qué sucursales, sugerido sumado). Mismos filtros y misma álgebra que worklist.' })
  worklistProveedores(
    @Query('warehouse_id') warehouse_id?: string,
    @Query('warehouse_ids') warehouse_ids?: string,
    @Query('via') via?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('target_basis') target_basis?: string,
    @Query('category_id') category_id?: string,
  ): Promise<WorklistProveedoresResponse> {
    return this.svc.worklistProveedores({ warehouse_id, warehouse_ids, via, status, search, target_basis, category_id });
  }

  // ⚠️ `requisitions/batches` va ANTES que `requisitions/:id`: con el orden al revés, Nest casa
  // 'batches' como un id y devuelve 400. Es el mismo error que la Fase LC pagó con `no-asociados`.
  @Get('requisitions/batches')
  @RequirePermissions(Permission.COMPRAS_REQUISICIONES_VER)
  @ApiOperation({ summary: '[RQ.8] La bandeja POR LOTE: una fila por «Armar» (documentos, compras, traspasos, almacenes, proveedores, monto, antigüedad y estado — `mixto` cuando no todos coinciden). Pagina por LOTE, no por documento. `disponible:false` cuando falta la migración 20261006190000.' })
  listRequisitionBatches(
    @Query('estado') estado?: string,
    @Query('source_type') source_type?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.svc.listRequisitionBatches({ estado, source_type, page: page ? Number(page) : undefined, pageSize: pageSize ? Number(pageSize) : undefined });
  }

  // `[PQ.35]` El aviso de quien autoriza. Antes de `requisitions/:id` para que «por-aprobar» no se
  // lea como un id. Pide AUTORIZAR: es el trabajo de esa persona, no información general.
  @Get('requisitions/por-aprobar')
  @RequirePermissions(Permission.COMPRAS_REQUISICIONES_AUTORIZAR)
  @ApiOperation({ summary: '[PQ.35] Requisiciones que esperan aprobación: cuántas, cuánto, y las 10 más nuevas (folio, sucursal, qué, quién la pidió). Fuente del aviso de la campana.' })
  porAprobar(): ReturnType<CommercialReplenishmentService['porAprobarResumen']> { return this.svc.porAprobarResumen(); }

  @Get('requisitions')
  @RequirePermissions(Permission.COMPRAS_REQUISICIONES_VER)
  @ApiOperation({ summary: '[RQ.9] Lista de requisiciones. Filtros: estado, warehouse_id, source_type, batch_id (los documentos de un lote), search (folio, proveedor o folio de lote), kepler=sin_documento ([PQ.1] aprobadas sin documento en el ERP) y de_sucursal=1 ([AB.32] las que pidió una sucursal desde Autoabasto).' })
  listRequisitions(
    @Query('estado') estado?: string,
    @Query('warehouse_id') warehouse_id?: string,
    @Query('source_type') source_type?: string,
    @Query('batch_id') batch_id?: string,
    @Query('search') search?: string,
    @Query('kepler') kepler?: string,
    @Query('de_sucursal') de_sucursal?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.svc.listRequisitions({ estado, warehouse_id, source_type, batch_id, search, kepler, de_sucursal, page: page ? Number(page) : undefined, pageSize: pageSize ? Number(pageSize) : undefined });
  }

  @Get('requisitions/:id')
  @RequirePermissions(Permission.COMPRAS_REQUISICIONES_VER)
  @ApiOperation({ summary: 'Detalle de una requisición (header + líneas).' })
  getRequisition(@Param('id') id: string) { return this.svc.getRequisition(id); }

  @Post('requisitions')
  @RequirePermissions(Permission.COMPRAS_REQUISICIONES_GESTIONAR)
  @ApiOperation({ summary: 'Crea una requisición desde el sugerido (estado pending_approval).' })
  createRequisition(@Body() dto: CreateRequisitionDto) { return this.svc.createRequisition(dto); }

  @Post('requisitions/batch')
  @RequirePermissions(Permission.COMPRAS_REQUISICIONES_GESTIONAR)
  @ApiOperation({ summary: '[RQ.8] Crea TODAS las requisiciones de un «Armar» en UNA transacción, bajo un folio de lote RQ-LOTE-AAAA-NNNNN, y ata cada bajada a la compra que la originó (`link_to` = índice dentro del arreglo). O entran todas o no entra ninguna. Máx. 300.' })
  // `[RA-UX.1b]` 409 `LOTE_REPETIDO` si repite renglones de compra que la misma persona generó en
  // la última hora; `allow_duplicate: true` lo confirma a sabiendas.
  // `[PQ.27]` D1: con AUTORIZAR (mapa fresco que deja RolesGuard en `req.user.permissions`), el lote
  // se aprueba al generarse. Por clave exacta, como el guard: el god-mode no aprueba solo.
  createRequisitionBatch(
    @Body() dto: { requisitions?: CreateRequisitionDto[]; allow_duplicate?: boolean },
    @Req() req: { user?: { permissions?: Record<string, boolean> } },
  ): Promise<LoteRequisicionesCreado> {
    const autoAprobar = req?.user?.permissions?.[Permission.COMPRAS_REQUISICIONES_AUTORIZAR] === true;
    return this.svc.createRequisitionBatch(dto, { autoAprobar });
  }

  // `[RQ.12]` AUTORIZAR, no gestionar. Los tres endpoints que DECIDEN (aprobar, rechazar y el lote
  // que hace las dos) exigen `COMPRAS_REQUISICIONES_AUTORIZAR`, que no vive en ningún rol y se
  // reparte por persona. Los otros cinco —crear, armar en lote, recalcular, ordenar y recibir—
  // siguen en `GESTIONAR` a propósito: ahí está la OPERACIÓN, y recortarla habría frenado a las
  // 28 personas que arman pedidos. Ver el porqué medido en el enum.
  @Post('requisitions/:id/approve')
  @RequirePermissions(Permission.COMPRAS_REQUISICIONES_AUTORIZAR)
  @ApiOperation({ summary: '[RQ.3] Aprueba una requisición (pending_approval → approved). FRENA si algún renglón ya no tiene el costo de hoy — la salida es POST /requisitions/:id/recalculate. No frena lo que no se pudo medir.' })
  approve(@Param('id') id: string) { return this.svc.approve(id); }

  @Post('requisitions/:id/recalculate')
  @RequirePermissions(Permission.COMPRAS_REQUISICIONES_GESTIONAR)
  @ApiOperation({ summary: '[RQ.1] Refresca los costos de los renglones contra analytics.replenishment_plan (sólo el costo, nunca la cantidad) y recalcula los totales. Deja constancia en recalculated_at/_by. Aplica a pending_approval y approved.' })
  recalculate(@Param('id') id: string) { return this.svc.recalcularCostos(id); }

  @Post('requisitions/bulk')
  @RequirePermissions(Permission.COMPRAS_REQUISICIONES_AUTORIZAR)
  @ApiOperation({ summary: '[RQ.4] Aprueba o rechaza varias requisiciones de una (máx. 200). Cada una va en su propia transacción: lo que no pasa se informa con su motivo, sin tirar abajo el resto.' })
  bulk(@Body() dto: { ids?: string[]; accion?: 'approve' | 'reject'; motivo?: string | null }): Promise<RequisicionesLoteResultado> {
    // `[AB.32]` El motivo (opcional) aplica a todas las rechazadas; una de sucursal sin motivo falla sola.
    return this.svc.bulkEstado(dto?.ids || [], dto?.accion === 'reject' ? 'reject' : 'approve', dto?.motivo ?? null);
  }

  // Rechazar es la OTRA CARA de la misma decisión: si alguien más pudiera rechazar, podría matar
  // lo que ella tenía que autorizar. Va con `approve`, no con la operación.
  @Post('requisitions/:id/reject')
  @RequirePermissions(Permission.COMPRAS_REQUISICIONES_AUTORIZAR)
  @ApiOperation({ summary: 'Rechaza una requisición (pending_approval → cancelled). Body { motivo }: OBLIGATORIO si la pidió una sucursal [AB.32]; se guarda con quién y cuándo.' })
  reject(@Param('id') id: string, @Body() body?: { motivo?: string | null }): Promise<RequisicionEstadoCambiado> { return this.svc.reject(id, body?.motivo ?? null); }

  /**
   * `[RQ.15]` ⚠️ **Cambio de contrato:** el cuerpo con la OC de Kepler ahora es OBLIGATORIO.
   * Antes esta ruta no recibía nada y la requisición quedaba ordenada sin decir contra qué — por
   * eso las 53 `ordered` por $11,586,824 que ya existen no se pueden seguir hasta la entrada.
   * Un cliente viejo recibe 400 con el motivo, que es mejor que seguir guardando el hueco.
   */
  @Post('requisitions/:id/order')
  @RequirePermissions(Permission.COMPRAS_REQUISICIONES_GESTIONAR)
  @ApiOperation({ summary: 'RA.14/RQ.15 — marca la requisición como ordenada (approved → ordered). Body OBLIGATORIO: { oc_sucursal, oc_folio } de la orden de compra de Kepler.' })
  markOrdered(@Param('id') id: string, @Body() dto?: { oc_sucursal?: string; oc_folio?: string }) {
    return this.svc.markOrdered(id, { sucursal: dto?.oc_sucursal, folio: dto?.oc_folio });
  }

  /**
   * `[PQ.174]` La salida del freno contra el duplicado: «es la misma compra». A diferencia de `order`,
   * que acepta cualquier folio tecleado, ésta sólo liga a una OC que el freno encontró en Kepler (mismo
   * proveedor, misma sucursal, con productos de la requisición) y que nadie más tiene ligada. Misma
   * facultad que `order` y `push-kepler`: actuar sobre una requisición ya autorizada.
   */
  @Post('requisitions/:id/ligar-oc-kepler')
  @RequirePermissions(Permission.COMPRAS_REQUISICIONES_GESTIONAR)
  @ApiOperation({ summary: '[PQ.174] Liga una requisición aprobada a la OC de Kepler que la frena (approved → ordered) y borra el aviso. Body { oc_sucursal, oc_folio }. 400 si la OC no es una de las que la frenan; 409 si ya es de otra requisición.' })
  ligarOcDeKepler(@Param('id') id: string, @Body() dto?: Partial<RequisicionLigarOcInputDto>): Promise<RequisicionLigadaOcDto> {
    return this.svc.ligarOcDeKepler(id, { sucursal: dto?.oc_sucursal, folio: dto?.oc_folio });
  }

  /**
   * `[KR.4]` Primera escritura de la plataforma al ERP (excepción autorizada a ADR-016).
   *
   * Es el **reintento manual**: el camino normal es que salga sola al aprobar (`[KR.5]`). Existe
   * porque ese empuje es best-effort y puede rebotar —ERP caído, un SKU sin unidad de
   * referencia— y entonces hace falta un botón que lo vuelva a intentar sin re-aprobar.
   *
   * Idempotente: si la requisición ya salió, devuelve el folio existente **sin tocar Kepler**.
   *
   * Pide `GESTIONAR` y no un permiso nuevo: es la misma facultad que marcar la requisición como
   * ordenada — actuar sobre una requisición ya autorizada, no autorizarla.
   */
  @Post('requisitions/:id/push-kepler')
  @RequirePermissions(Permission.COMPRAS_REQUISICIONES_GESTIONAR)
  @ApiOperation({ summary: 'KR.4 — escribe la requisición en Kepler como documento X-A-30. Idempotente por kepler_folio. Body opcional: { consolidar } (default true: suma los renglones del mismo SKU, porque la línea no guarda su almacén destino).' })
  pushToKepler(
    @Param('id') id: string,
    @Body() dto?: { consolidar?: boolean },
  ): ReturnType<CommercialReplenishmentService['pushToKepler']> {
    return this.svc.pushToKepler(id, { consolidar: dto?.consolidar });
  }

  /**
   * `[PQ.186]` **«Mandar de todos modos»: la salida del freno cuando no hay OC que ligar.**
   *
   * Endpoint aparte y llave aparte a propósito. `push-kepler` es «volvé a intentar lo que no salió»
   * y lo puede quien gestiona; esto es «ya vi que Kepler tiene parte de esta compra y aun así la
   * mando», que puede comprar dos veces y por eso pide la llave de la escritura al ERP
   * (`COMPRAS_KEPLER_ESCRITURA`). El servicio deja constancia en `notes` antes de escribir.
   */
  @Post('requisitions/:id/push-kepler-forzado')
  @RequirePermissions(Permission.COMPRAS_KEPLER_ESCRITURA)
  @ApiOperation({ summary: 'PQ.186 — manda la requisición a Kepler aunque el freno del duplicado la detenga, dejando constancia en notes de qué documentos se ignoraron. 400 si no está frenada. Body opcional: { consolidar }.' })
  pushToKeplerForzado(
    @Param('id') id: string,
    @Body() dto?: { consolidar?: boolean },
  ): ReturnType<CommercialReplenishmentService['pushToKepler']> {
    return this.svc.pushToKeplerForzado(id, { consolidar: dto?.consolidar });
  }

  /** `[PQ.20]` El interruptor de la escritura a Kepler: leerlo lo puede quien ve requisiciones. */
  @Get('kepler-escritura')
  @RequirePermissions(Permission.COMPRAS_REQUISICIONES_VER)
  @ApiOperation({ summary: 'PQ.20 — estado de la escritura a Kepler por sucursal × tipo (encendida, tope, si el secreto tiene conexión y plantilla).' })
  listKeplerSwitch(): Promise<{ migrada: boolean; rows: Array<Record<string, unknown>> }> { return this.svc.listKeplerSwitch(); }

  /** `[PQ.20]` Encender/apagar y tope. Vale en el siguiente envío, sin desplegar. */
  @Put('kepler-escritura/:sucursal/:tipo')
  @RequirePermissions(Permission.COMPRAS_KEPLER_ESCRITURA)
  @ApiOperation({ summary: 'PQ.20 — enciende o apaga la escritura a Kepler de una sucursal y tipo. Body: { encendida, tope_dia (null = sin tope), nota, genera_orden (PQ.22, sólo compra) }.' })
  setKeplerSwitch(
    @Param('sucursal') sucursal: string,
    @Param('tipo') tipo: string,
    @Body() dto: { encendida?: boolean; tope_dia?: number | null; nota?: string | null; genera_orden?: boolean },
  ): Promise<{ migrada: boolean; rows: Array<Record<string, unknown>> }> { return this.svc.setKeplerSwitch(sucursal, tipo, dto); }

  @Post('requisitions/:id/receive')
  @RequirePermissions(Permission.COMPRAS_REQUISICIONES_GESTIONAR)
  @ApiOperation({ summary: 'RA.14 — marca recibida (ordered → received) + captura cantidades recibidas por línea (fill rate).' })
  markReceived(@Param('id') id: string, @Body() dto?: ReceiveRequisitionDto) { return this.svc.markReceived(id, dto); }

  @Get('findings')
  @RequirePermissions(Permission.COMPRAS_HALLAZGOS_VER)
  @ApiOperation({ summary: 'RA.8 — bandeja de hallazgos de reabastecimiento. Filtros: status(open|resolved), kind(agotado_abc|bajo_reorden), warehouse_id.' })
  listFindings(
    @Query('status') status?: string,
    @Query('kind') kind?: string,
    @Query('warehouse_id') warehouse_id?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.svc.listFindings({ status, kind, warehouse_id, page: page ? Number(page) : undefined, pageSize: pageSize ? Number(pageSize) : undefined });
  }

  @Post('scan-now')
  @RequirePermissions(Permission.COMPRAS_HALLAZGOS_GESTIONAR)
  @ApiOperation({ summary: 'RA.8 — corre el scanner de reabastecimiento para el tenant actual (el cron lo corre nocturno).' })
  scanNow() { return this.svc.scanNow(); }

  @Post('suppliers/:id/min-boxes')
  @RequirePermissions(Permission.COMPRAS_PROVEEDORES_GESTIONAR)
  @ApiOperation({ summary: 'RA.13a — pedido mínimo del proveedor EN CAJAS (captura manual; body { boxes }).' })
  setSupplierMinBoxes(@Param('id') id: string, @Body() body: { boxes: number | null }) {
    return this.svc.setSupplierMinBoxes(id, body?.boxes ?? null);
  }

  @Get('suppliers')
  @RequirePermissions(Permission.COMPRAS_PROVEEDORES_VER)
  @ApiOperation({ summary: 'RA-PRO.3 — proveedores con parámetros de compra (lead time + mínimo en cajas + # productos).' })
  listSuppliers(@Query('search') search?: string) { return this.svc.listSuppliers({ search }); }

  @Post('suppliers/:id/lead-time')
  @RequirePermissions(Permission.COMPRAS_PROVEEDORES_GESTIONAR)
  @ApiOperation({ summary: 'RA-PRO.3 — lead time del proveedor en DÍAS (captura manual; Kepler no lo trae; body { days }).' })
  setSupplierLeadTime(@Param('id') id: string, @Body() body: { days: number | null }) {
    return this.svc.setSupplierLeadTime(id, body?.days ?? null);
  }

  @Post('suppliers/:id/order-params')
  @RequirePermissions(Permission.COMPRAS_PROVEEDORES_GESTIONAR)
  @ApiOperation({ summary: 'RA-PRO.10/27 — parámetros de pedido por proveedor: cadencia/colchón (días), mínimo en $/cajas, y personalización RA-PRO.27: fill_rate_override (0..1 o %), safety_pct (0..100), coverage_days_override.' })
  setSupplierOrderParams(@Param('id') id: string, @Body() body: { cadence_days_override?: number | null; colchon_days?: number | null; min_order_amount?: number | null; min_order_boxes?: number | null; fill_rate_override?: number | null; safety_pct?: number | null; coverage_days_override?: number | null }) {
    return this.svc.setSupplierOrderParams(id, body ?? {});
  }

  // ── RA-PRO.27 — parámetros globales del pedido (fill rate + cobertura) ──
  @Get('settings')
  @RequirePermissions(Permission.COMPRAS_PEDIDO_VER)
  @ApiOperation({ summary: 'RA-PRO.27 — parámetros globales del pedido sugerido (ventana/mínimo/tope del fill rate + cobertura default).' })
  getSettings() { return this.svc.getReplenishmentSettings(); }

  @Post('settings')
  @RequirePermissions(Permission.COMPRAS_PEDIDO_GESTIONAR)
  @ApiOperation({ summary: 'RA-PRO.27 — edita los parámetros globales. body { fill_window_days, fill_min_lines, fill_max_inflate, default_coverage_days }.' })
  updateSettings(@Body() body: { fill_window_days?: number; fill_min_lines?: number; fill_max_inflate?: number; default_coverage_days?: number }) {
    return this.svc.updateReplenishmentSettings(body ?? {});
  }

  @Post('products/:id/unit-override')
  @RequirePermissions(Permission.COMPRAS_PEDIDO_GESTIONAR)
  @ApiOperation({ summary: 'RA-PRO.28 — override manual de unidad de venta. body { pieces_per_unit, box_factor, sold_as, note }. Ambos null = borra (vuelve a auto).' })
  setProductUnitOverride(@Param('id') id: string, @Body() body: { pieces_per_unit?: number | null; box_factor?: number | null; sold_as?: string | null; note?: string | null }) {
    return this.svc.setProductUnitOverride(id, body ?? {});
  }

  @Get('suppliers/:id/order')
  @RequirePermissions(Permission.COMPRAS_PEDIDO_VER)
  @ApiOperation({ summary: 'RA-PRO.10 — pedido consolidado al proveedor (todos sus almacenes de compra), horizonte cadencia+colchón, subido al mínimo (por proveedor total) repartiendo en los que más rotan.' })
  supplierOrder(@Param('id') id: string) { return this.svc.supplierOrder(id); }

  @Get('suppliers/:id/order-history')
  @RequirePermissions(Permission.COMPRAS_PEDIDO_VER)
  @ApiOperation({ summary: 'RA-PRO — histórico de compras al proveedor (X-A-40 / Wincaja) por día de entrega → tamaño típico de orden. Opcional warehouse_id (el de compra; para traspasos pásale el hub origen).' })
  supplierOrderHistory(@Param('id') id: string, @Query('warehouse_id') warehouse_id?: string) {
    return this.svc.supplierOrderHistory(id, warehouse_id);
  }

  @Get('network')
  @RequirePermissions(Permission.COMPRAS_RED_VER)
  @ApiOperation({ summary: 'RA-PRO.6 — topología de red de abasto (almacenes + su CEDIS origen; DRP).' })
  networkTopology() { return this.svc.networkTopology(); }

  @Post('warehouses/:id/source')
  @RequirePermissions(Permission.COMPRAS_RED_GESTIONAR)
  @ApiOperation({ summary: 'RA-PRO.6 — fija el CEDIS que surte a una sucursal (body { source_warehouse_id } | null = es CEDIS).' })
  setWarehouseSource(@Param('id') id: string, @Body() body: { source_warehouse_id: string | null }) {
    return this.svc.setWarehouseSource(id, body?.source_warehouse_id ?? null);
  }
}
