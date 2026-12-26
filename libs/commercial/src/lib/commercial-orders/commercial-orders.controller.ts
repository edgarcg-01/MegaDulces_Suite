import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import {
  CommercialOrdersService,
  CreateDraftDto,
  AddLineDto,
  UpdateLineDto,
  ReplaceLinesDto,
  UpdateOrderDraftDto,
  OrderStatus,
  type PedidoEscrito,
} from './commercial-orders.service';
import { RolesGuard } from '@megadulces/platform-core';
import { RequirePermissions } from '@megadulces/platform-core';
import { Permission } from '@megadulces/platform-core';
import { MOTIVOS_CANCELAR, MOTIVOS_CORREGIR, MOTIVOS_PEDIR_QUITAR, MOTIVO_OBLIGATORIO_EN_SERVIDOR, type MotivoOpcion } from '@megadulces/contracts';
import type { OrderLineRemovalRequest, PasoAVenta, PasoAVentaBody } from '@megadulces/contracts';
import { MotivoInvalido, motivoDelCuerpo, motivoDePeticion } from './justificantes.engine';

/** `[MCP.18]` Cuerpo de «Corregir» y «Cancelar»: el motivo nuevo (clave + nota) o el texto de antes. */
type CuerpoConMotivo = { reason?: string; reason_code?: string; note?: string | null; check_only?: boolean; ticket_reviewed?: boolean };

/** `[MCP.18]` El motivo del cuerpo como texto para la historia; uno inválido es un 400 con su porqué. */
function motivoO400(body: CuerpoConMotivo | undefined, catalogo: readonly MotivoOpcion[], obligatorio: boolean): string | undefined {
  try {
    return motivoDelCuerpo(body, catalogo, obligatorio) ?? undefined;
  } catch (e) {
    if (e instanceof MotivoInvalido) throw new BadRequestException(e.message);
    throw e;
  }
}

@ApiTags('commercial-orders')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('commercial/orders')
export class CommercialOrdersController {
  constructor(private readonly service: CommercialOrdersService) {}

  @Post()
  @RequirePermissions(Permission.COMMERCIAL_ORDERS_CREAR)
  @ApiOperation({ summary: 'Crear pedido en estado draft' })
  createDraft(@Body() body: CreateDraftDto) {
    return this.service.createDraft(body);
  }

  @Get()
  @RequirePermissions(Permission.COMMERCIAL_ORDERS_VER)
  @ApiOperation({
    summary:
      'Listar pedidos (paginado + filtros). Si el rol es customer_b2b, el filtro customer_id se fuerza al customer del JWT — no puede listar pedidos ajenos.',
  })
  list(
    @Query('status') status?: OrderStatus,
    @Query('statuses') statuses?: string,
    @Query('customer_id') customerId?: string,
    @Query('user_id') userId?: string,
    @Query('mine') mine?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('group') group?: string,
    // [MCP.30] Buscar en todos los que cumplen los filtros (no sólo en la página).
    @Query('q') q?: string,
    // [MCP.40.4.4] «Por entregar» del vendedor: sin lo ya entregado en una guía, y con la guía de lo cargado.
    @Query('pending_delivery') pendingDelivery?: string,
  ) {
    return this.service.list({
      q,
      status,
      statuses,
      customer_id: customerId,
      user_id: userId,
      mine: mine === 'true',
      from,
      to,
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
      // [MCP.3.14] Un renglón por pedido agrupado (app del vendedor).
      group: group === 'true' || group === '1',
      pending_delivery: pendingDelivery === 'true',
    });
  }

  @Get('my')
  @RequirePermissions(Permission.COMMERCIAL_ORDERS_VER)
  @ApiOperation({
    summary: 'Pedidos del customer del JWT (Portal B2B — rol customer_b2b)',
  })
  myOrders(
    @Query('status') status?: OrderStatus,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.service.listMyOrders({
      status,
      from,
      to,
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
    });
  }

  @Get('counts')
  @RequirePermissions(Permission.COMMERCIAL_ORDERS_VER)
  @ApiOperation({
    summary:
      'Conteo de pedidos agrupado por status en 1 request (reemplaza el N+1 de los chips). Respeta filtros from/to/mine/customer_id.',
  })
  counts(
    @Query('customer_id') customerId?: string,
    @Query('user_id') userId?: string,
    @Query('mine') mine?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.service.countsByStatus({
      customer_id: customerId,
      user_id: userId,
      mine: mine === 'true',
      from,
      to,
    });
  }

  @Get('kpi-series')
  @RequirePermissions(Permission.COMMERCIAL_ORDERS_VER)
  @ApiOperation({
    summary:
      'J16: serie diaria de monto + conteo de pedidos (para el sparkline del KPI hero). Mismos filtros que /counts; default últimos 30 días.',
  })
  kpiSeries(
    @Query('customer_id') customerId?: string,
    @Query('user_id') userId?: string,
    @Query('mine') mine?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.service.dailySeries({
      customer_id: customerId,
      user_id: userId,
      mine: mine === 'true',
      from,
      to,
    });
  }

  @Get('frequent/:customer_id')
  @RequirePermissions(Permission.COMMERCIAL_ORDERS_VER)
  @ApiOperation({
    summary:
      'VQ: productos habituales del cliente (agregado de pedidos confirmed/fulfilled) con cantidad promedio. Alimenta el order pad del vendedor.',
  })
  frequent(
    @Param('customer_id') customerId: string,
    @Query('days') days?: string,
    @Query('limit') limit?: string,
  ) {
    return this.service.frequentProducts(customerId, {
      days: days ? Number(days) : undefined,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get('invoice-reconciliation')
  @RequirePermissions(Permission.FISCAL_FACTURAR_VER)
  @ApiOperation({
    summary:
      'FE.13: reporte de contingencia — pedidos entregados SIN CFDI. Separa el gap nominativa (con datos fiscales, revisar error) del mostrador pendiente de global (por día). Query days (default 30).',
  })
  invoiceReconciliation(@Query('days') days?: string) {
    return this.service.invoiceReconciliation({ days: days ? Number(days) : undefined });
  }

  @Get(':id')
  @RequirePermissions(Permission.COMMERCIAL_ORDERS_VER)
  @ApiOperation({
    summary:
      'Obtener pedido con líneas. customer_b2b solo puede leer SUS propios pedidos (ownership check en el service).',
  })
  findOne(@Param('id') id: string) {
    return this.service.findById(id);
  }

  @Get(':id/history')
  @RequirePermissions(Permission.COMMERCIAL_ORDERS_VER)
  @ApiOperation({ summary: 'Historial de cambios de status del pedido (audit trail)' })
  history(@Param('id') id: string) {
    return this.service.getHistory(id);
  }

  @Get(':id/shipments')
  @RequirePermissions(Permission.COMMERCIAL_ORDERS_VER)
  @ApiOperation({
    summary:
      'J.10: shipments asociados al pedido (tracking). customer_b2b solo puede ver shipments de SUS propios pedidos.',
  })
  shipments(@Param('id') id: string) {
    return this.service.getShipments(id);
  }

  @Patch(':id')
  @RequirePermissions(Permission.COMMERCIAL_ORDERS_CREAR)
  @ApiOperation({
    summary: 'J.6.6: actualiza notes / delivery_type del pedido (solo en draft)',
  })
  updateDraft(@Param('id') id: string, @Body() body: UpdateOrderDraftDto) {
    return this.service.updateDraft(id, body);
  }

  @Patch(':id/delivery-date')
  @RequirePermissions(Permission.COMMERCIAL_ORDERS_CONFIRMAR)
  @ApiOperation({
    summary:
      'Reagenda la fecha de entrega de un pedido confirmado / por aprobar (requested_delivery_date). [MCP.43] Exige motivo (reason_code de MOTIVOS_CORREGIR) y va por el mismo camino que /modify: grupo entero, regla del surtido empezado y fila en la historia.',
  })
  reschedule(@Param('id') id: string, @Body() body: CuerpoConMotivo & { requested_delivery_date?: unknown }): Promise<PedidoEscrito> {
    // [MCP.43] Hasta el 2026-12-09 este camino cambiaba la fecha sin motivo, sin historia, sin revisar si el
    // surtidor ya había empezado y sin mover las otras partes del pedido agrupado; «Modificar» ya lo hacía bien.
    const motivo = motivoO400(body, MOTIVOS_CORREGIR, true) as string;
    return this.service.modificarAgendado(id, motivo, [], false, body?.requested_delivery_date ?? null);
  }

  @Post(':id/lines')
  @RequirePermissions(Permission.COMMERCIAL_ORDERS_CREAR)
  @ApiOperation({ summary: 'Agregar línea (solo si draft)' })
  addLine(@Param('id') orderId: string, @Body() body: AddLineDto) {
    return this.service.addLine(orderId, body);
  }

  @Put(':id/lines')
  @RequirePermissions(Permission.COMMERCIAL_ORDERS_CREAR)
  @ApiOperation({
    summary:
      'VQ: reemplaza TODAS las líneas del draft con el set provisto en 1 transacción (order pad). Omite productos sin precio y los reporta.',
  })
  replaceLines(@Param('id') orderId: string, @Body() body: ReplaceLinesDto) {
    return this.service.replaceLines(orderId, body);
  }

  @Patch(':id/lines/:line_id')
  @RequirePermissions(Permission.COMMERCIAL_ORDERS_CREAR)
  @ApiOperation({ summary: 'Editar línea (solo si draft)' })
  updateLine(
    @Param('id') orderId: string,
    @Param('line_id') lineId: string,
    @Body() body: UpdateLineDto,
  ) {
    return this.service.updateLine(orderId, lineId, body);
  }

  @Delete(':id/lines/:line_id')
  @RequirePermissions(Permission.COMMERCIAL_ORDERS_CREAR)
  @ApiOperation({ summary: 'Eliminar línea (solo si draft)' })
  removeLine(@Param('id') orderId: string, @Param('line_id') lineId: string) {
    return this.service.removeLine(orderId, lineId);
  }

  @Post(':id/confirm')
  @RequirePermissions(Permission.COMMERCIAL_ORDERS_CREAR)
  @ApiOperation({
    summary:
      'Confirmar pedido por el CLIENTE (draft → pending_approval). Reserva stock; espera aprobación del vendedor.',
  })
  confirm(@Param('id') id: string) {
    return this.service.confirm(id);
  }

  @Post(':id/approve')
  @RequirePermissions(Permission.COMMERCIAL_ORDERS_CONFIRMAR)
  @ApiOperation({
    summary:
      'Aprobar pedido por el VENDEDOR (pending_approval → confirmed). Sin cambio de inventario.',
  })
  approve(@Param('id') id: string) {
    return this.service.approve(id);
  }

  @Post(':id/place')
  @RequirePermissions(Permission.COMMERCIAL_ORDERS_CONFIRMAR)
  @ApiOperation({
    summary:
      'Tomar pedido en campo (preventa): draft → confirmed en 1 transacción atómica e idempotente. Reemplaza updateDraft+confirm+approve del vendedor. Acepta fecha de entrega / notes / delivery_type en el body.',
  })
  place(@Param('id') id: string, @Body() body: UpdateOrderDraftDto) {
    return this.service.place(id, body);
  }

  /**
   * `[MCP.34]` **Pasar a venta**: la cotización del vendedor (app, `route_visit`) se vuelve un pedido de preventa
   * confirmado con el día elegido y precios de HOY; la cotización queda aceptada y ligada. Idempotente. `dry_run`
   * arma el pedido y lo deshace (para enseñar el total antes de confirmar). Sólo quien hizo la cotización.
   */
  @Post('from-quote/:quoteId')
  @RequirePermissions(Permission.COMMERCIAL_ORDERS_CONFIRMAR)
  @ApiOperation({ summary: '[MCP.34] Pasar a venta: cotización del vendedor → pedido de preventa confirmado (idempotente; dry_run = vista previa sin guardar).' })
  pasarCotizacionAVenta(@Param('quoteId') quoteId: string, @Body() body: PasoAVentaBody): Promise<PasoAVenta> {
    return this.service.pasarCotizacionAVenta(quoteId, body ?? {});
  }

  @Post(':id/reopen')
  @RequirePermissions(Permission.COMMERCIAL_ORDERS_CONFIRMAR)
  @ApiOperation({
    summary:
      'Reabrir para corregir (confirmed/pending_approval → draft). Conserva el folio, libera solo lo que ESE pedido apartó y deja el pedido editable con el flujo normal de borrador. Entregado y cancelado NO se reabren.',
  })
  reopen(@Param('id') id: string, @Body() body: CuerpoConMotivo = {}): Promise<PedidoEscrito> {
    // [MCP.18] `check_only`: sólo pregunta si se puede (D1: no con el surtido empezado), sin escribir.
    if (body?.check_only === true) return this.service.reopen(id, undefined, { soloRevisar: true });
    return this.service.reopen(id, motivoO400(body, MOTIVOS_CORREGIR, MOTIVO_OBLIGATORIO_EN_SERVIDOR));
  }

  @Post(':id/lines/:lineId/removal-request')
  @RequirePermissions(Permission.COMMERCIAL_ORDERS_CONFIRMAR)
  @ApiOperation({
    summary:
      '[MCP.56] El vendedor pide quitar un producto de un pedido que ya se está surtiendo, con su motivo. No cambia cantidades: la cajera lo aplica en Revisión. Antes del surtido se usa modify; después de la revisión, ya no.',
  })
  pedirQuitar(
    @Param('id') id: string,
    @Param('lineId') lineId: string,
    @Body() body: { reason_code?: unknown; note?: unknown } = {},
  ): Promise<{ line_id: string; removal_request: OrderLineRemovalRequest | null }> {
    let motivo: { reason: string; reason_note: string | null };
    try {
      motivo = motivoDePeticion(body, MOTIVOS_PEDIR_QUITAR);
    } catch (e) {
      if (e instanceof MotivoInvalido) throw new BadRequestException(e.message);
      throw e;
    }
    return this.service.pedirQuitarRenglon(id, lineId, motivo);
  }

  @Delete(':id/lines/:lineId/removal-request')
  @RequirePermissions(Permission.COMMERCIAL_ORDERS_CONFIRMAR)
  @ApiOperation({ summary: '[MCP.56] El vendedor retira su petición de quitar (el cliente sí lo quiere). Idempotente.' })
  retirarPeticionDeQuitar(
    @Param('id') id: string,
    @Param('lineId') lineId: string,
  ): Promise<{ line_id: string; removal_request: OrderLineRemovalRequest | null }> {
    return this.service.pedirQuitarRenglon(id, lineId, null);
  }

  @Post(':id/modify')
  @RequirePermissions(Permission.COMMERCIAL_ORDERS_CONFIRMAR)
  @ApiOperation({
    summary:
      '[MCP.21] Modificar un pedido agendado (cantidades y quitar), con su motivo, en UNA transacción: reabre, cambia y lo vuelve a agendar. keep_open deja el borrador para agregar productos en la captura. [MCP.29] requested_delivery_date mueve el día de entrega (sólo, sin reabrir; o junto con los productos), al grupo entero.',
  })
  modify(
    @Param('id') id: string,
    @Body() body: CuerpoConMotivo & { changes?: unknown; keep_open?: unknown; requested_delivery_date?: unknown },
  ): Promise<PedidoEscrito> {
    // El motivo es siempre obligatorio aquí (es una pantalla nueva: no hay apps viejas que no lo manden).
    const motivo = motivoO400(body, MOTIVOS_CORREGIR, true) as string;
    // [MCP.29] `requested_delivery_date` (YYYY-MM-DD, ≥ hoy): mueve el día de entrega, sólo o junto con los productos.
    return this.service.modificarAgendado(id, motivo, body?.changes, body?.keep_open === true, body?.requested_delivery_date);
  }

  @Post(':id/fulfill')
  @RequirePermissions(Permission.COMMERCIAL_ORDERS_FULFILL)
  @ApiOperation({ summary: 'Entregar pedido (confirmed → fulfilled). Consume stock.' })
  fulfill(@Param('id') id: string) {
    return this.service.fulfill(id);
  }

  @Post(':id/deliver-now')
  @RequirePermissions(Permission.COMMERCIAL_ORDERS_FULFILL)
  @ApiOperation({
    summary:
      'V.5 autoventa: entrega inmediata. Fast-forward (draft/pending_approval/confirmed) → fulfilled en un paso. Consume stock.',
  })
  deliverNow(@Param('id') id: string) {
    return this.service.deliverNow(id);
  }

  @Post(':id/facturar')
  @RequirePermissions(Permission.FISCAL_FACTURAR_GESTIONAR)
  @ApiOperation({
    summary:
      'FE.5: emite y timbra el CFDI (nominativa) de un pedido entregado. Requiere datos fiscales del cliente. Idempotente (409 si ya tiene CFDI).',
  })
  facturar(@Param('id') id: string) {
    return this.service.issueForOrder(id);
  }

  @Post(':id/self-invoice')
  @RequirePermissions(Permission.COMMERCIAL_ORDERS_VER)
  @ApiOperation({
    summary:
      'FE.7 (Portal B2B): el cliente factura SU propio pedido entregado. Ownership forzado + solo customer_b2b. Acepta datos fiscales para capturarlos antes de timbrar. Idempotente (409 si ya tiene CFDI).',
  })
  selfInvoice(
    @Param('id') id: string,
    @Body() body: { rfc?: string; legal_name?: string; regimen_fiscal?: string; uso_cfdi?: string; zip?: string },
  ) {
    return this.service.selfInvoiceOrder(id, body);
  }

  @Get(':id/cfdi-xml')
  @RequirePermissions(Permission.COMMERCIAL_ORDERS_VER)
  @Header('Content-Type', 'application/xml; charset=utf-8')
  @ApiOperation({ summary: 'FE.7: XML timbrado del CFDI del pedido (ownership: customer_b2b solo el suyo).' })
  cfdiXml(@Param('id') id: string) {
    return this.service.getCfdiXml(id);
  }

  @Get(':id/cfdi-pdf')
  @RequirePermissions(Permission.COMMERCIAL_ORDERS_VER)
  @ApiOperation({ summary: 'FE.7: PDF (base64) del CFDI del pedido. Devuelve { pdf_base64 }.' })
  cfdiPdf(@Param('id') id: string) {
    return this.service.getCfdiPdf(id);
  }

  @Post('global-invoice')
  @RequirePermissions(Permission.FISCAL_FACTURAR_GESTIONAR)
  @ApiOperation({
    summary:
      'FE.6: emite la factura global de mostrador de un día (body.date YYYY-MM-DD, default hoy). Agrega los pedidos entregados SIN datos fiscales del cliente en 1 CFDI global.',
  })
  globalInvoice(@Body() body: { date?: string }) {
    return this.service.issueDailyGlobal(body?.date);
  }

  @Post('retry-invoices')
  @RequirePermissions(Permission.FISCAL_FACTURAR_GESTIONAR)
  @ApiOperation({
    summary:
      'FE.13: reintenta la auto-factura de los pedidos entregados sin CFDI que tienen datos fiscales completos (cola de contingencia). Idempotente. Body opcional { days, limit }.',
  })
  retryInvoices(@Body() body: { days?: number; limit?: number }) {
    return this.service.retryPendingInvoices({ days: body?.days, limit: body?.limit });
  }

  @Post(':id/cancel')
  @RequirePermissions(Permission.COMMERCIAL_ORDERS_CANCELAR)
  @ApiOperation({ summary: 'Cancelar pedido. Libera reservas si estaba confirmed.' })
  cancel(@Param('id') id: string, @Body() body: CuerpoConMotivo): Promise<PedidoEscrito> {
    // [MCP.18] D4: el servicio lo exige sólo si el pedido estaba agendado y es de quien cancela
    // (Comercial cancelando el de otra persona no pide motivo).
    return this.service.cancel(id, motivoO400(body, MOTIVOS_CANCELAR, false), {
      motivoObligatorio: MOTIVO_OBLIGATORIO_EN_SERVIDOR,
      // [MCP.72.1] Quien cancela ya vio el ticket posible que le avisó el 409 y dice que no es de este pedido.
      ticketRevisado: body?.ticket_reviewed === true,
    });
  }
}
