import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  RequireAuthGuard,
  RolesGuard,
  RequireAnyPermission,
  RequirePermissions,
  Permission,
} from '@megadulces/platform-core';
import type {
  CapturaKeplerResponse,
  ConsolaSurtidoAlmacen,
  KeplerPickPoolResponse,
  KeplerWavesAutoResponse,
  PickerTakeNextResponse,
  PickerWave,
  SurtidorListaResponse,
  TomarPedidoDto,
} from '@megadulces/contracts';
import { CreateWaveDto, PickingService } from './picking.service';
import { PickingConsolaService } from './picking-consola.service';
import { PickingCapturaService } from './picking-captura.service';

/**
 * SU.2 — Pool de pedidos por surtir y olas de surtido (Fase SU, ADR-067).
 *
 * Vive bajo `reparto/` y no bajo `commercial/` a propósito: el pool y la ola son trabajo de piso
 * —preparar lo que sale a repartir—, no de venta. El pedido (su estado comercial, su precio, su
 * cliente) sigue siendo de `commercial/orders`.
 */
@ApiTags('reparto-surtido')
@ApiBearerAuth()
@UseGuards(RequireAuthGuard, RolesGuard)
@Controller('reparto/surtido')
export class PickingController {
  constructor(
    private readonly service: PickingService,
    private readonly consola: PickingConsolaService,
    private readonly captura: PickingCapturaService,
  ) {}

  /**
   * `[GP.3d]` La entrega del surtido a Facturación: qué corregir en Kepler y cuáles ya se
   * capturaron (lo detecta solo leyendo Kepler). Sólo lectura, así que va con la clave del Tablero
   * de pedidos, que Facturación ya tiene: no hace falta repartir un permiso nuevo.
   */
  @Get('por-capturar')
  // [GP.12.3] También quien reintenta: es la misma pantalla, y sin la lista le saldría en error.
  @RequireAnyPermission(Permission.ALMACEN_PEDIDOS_VER, Permission.ALMACEN_KEPLER_REINTENTAR)
  @ApiOperation({ summary: 'Pedidos surtidos en la Suite: qué corregir en Kepler y si Kepler ya los pasó a SURTIDO.' })
  porCapturar(): Promise<CapturaKeplerResponse> {
    return this.captura.porCapturar();
  }

  /**
   * `[GP.3]` Los almacenes donde puede surtir quien consulta (los de su alcance).
   *
   * La pantalla del surtidor leía `/commercial/warehouses`, que pide `COMMERCIAL_WAREHOUSES_VER`:
   * medido en prod (2026-10-08), `almacenista` es el ÚNICO perfil que surte y NO tiene esa clave,
   * así que a todo surtidor real le salía "No se pudo leer la lista de almacenes". Se sirve aquí con
   * el permiso de surtir.
   */
  @Get('almacenes')
  @RequirePermissions(Permission.COMMERCIAL_PICKING_GESTIONAR)
  @ApiOperation({ summary: 'Sucursales (código de 2 dígitos) donde puede surtir quien consulta, según su alcance.' })
  almacenes(): Promise<ConsolaSurtidoAlmacen[]> {
    return this.consola.almacenes();
  }

  @Get('pool')
  @RequirePermissions(Permission.COMMERCIAL_PICKING_VER)
  @ApiOperation({
    summary:
      'Pedidos confirmados que todavía no están en ninguna ola. Declara que lo capturado sin señal aún no llegó.',
  })
  pool(
    @Query('warehouse_id') warehouseId?: string,
    @Query('delivery_date') deliveryDate?: string,
    @Query('limit') limit?: string,
    // [VEC.3] `?route_kind=vecinal` o `?route_kind=vecinal,camion`. Ausente = todos, que es
    // como se comportaba el pool antes de esto.
    @Query('route_kind') routeKind?: string,
    // [VEC.8] UNA ruta concreta. Siempre junto a warehouse_id: la misma ruta vive en dos
    // sucursales, y sola juntaria mercancia de dos bodegas.
    @Query('sales_route') salesRoute?: string,
  ) {
    return this.service.pool({
      warehouse_id: warehouseId,
      delivery_date: deliveryDate,
      limit: limit ? Number(limit) : undefined,
      route_kind: routeKind
        ? routeKind.split(',').map((k) => k.trim()).filter(Boolean)
        : undefined,
      sales_route: salesRoute || undefined,
    });
  }

  /**
   * `[GP.2]` Pedidos de Kepler (`U-D-40`) en `AUTORIZADO` de la sucursal del almacén, fuera de
   * cualquier ola. `?origen=TELEMARK|SUCURSAL`, `?days=7` (ventana hacia atrás, 0–60). Los más
   * viejos que la ventana se cuentan en `atorados`, no se esconden.
   */
  @Get('pool-kepler')
  @RequirePermissions(Permission.COMMERCIAL_PICKING_VER)
  @ApiOperation({
    summary:
      'Pedidos de Kepler autorizados y fuera de ola, con su tamaño (tanda ≤5 renglones / individual). Lectura del ODS.',
  })
  poolKepler(
    @Query('warehouse_id') warehouseId: string,
    @Query('origen') origen?: string,
    @Query('days') days?: string,
  ): Promise<KeplerPickPoolResponse> {
    return this.service.poolKepler({
      warehouse_id: warehouseId,
      origen: origen || undefined,
      days: days == null || days === '' ? undefined : Number(days),
    });
  }

  /**
   * `[VEC.10]` Lo que no se va a poder surtir y de qué sucursal traerlo, ordenado por
   * distancia desde la sucursal que surte el pedido. Mismos filtros que el pool.
   */
  @Get('faltantes')
  @RequirePermissions(Permission.COMMERCIAL_PICKING_VER)
  @ApiOperation({
    summary:
      'Renglones sin existencia suficiente, con la sucursal más cercana que sí los tiene. Separa "traerlo" de "comprarlo".',
  })
  faltantes(
    @Query('warehouse_id') warehouseId?: string,
    @Query('delivery_date') deliveryDate?: string,
    @Query('route_kind') routeKind?: string,
    @Query('sales_route') salesRoute?: string,
  ) {
    return this.service.faltantes({
      warehouse_id: warehouseId,
      delivery_date: deliveryDate,
      route_kind: routeKind
        ? routeKind.split(',').map((k) => k.trim()).filter(Boolean)
        : undefined,
      sales_route: salesRoute || undefined,
    });
  }

  /**
   * `[VEC.4]` La bandeja de avisos de la sucursal. `?pendientes=1` = sólo lo no acusado.
   *
   * Recibe `@Query()` entero porque `ScopeService.warehouseIds()` lee de ahí el parámetro
   * canónico de sucursal — es el contrato del primitivo, no un atajo.
   */
  @Get('avisos')
  @RequirePermissions(Permission.COMMERCIAL_PICKING_VER)
  @ApiOperation({
    summary:
      'Pedidos de los que se avisó a esta sucursal para que los arme, con su acuse. Sobrevive a que nadie estuviera mirando.',
  })
  avisos(@Query() query: Record<string, unknown>, @Query('pendientes') pendientes?: string) {
    return this.service.avisos(query, pendientes === '1' || pendientes === 'true');
  }

  /**
   * `[VEC.4]` Acuse de un aviso. Idempotente: re-marcar algo ya visto devuelve lo que ya
   * estaba y NO pisa quién lo vio primero.
   *
   * Exige `GESTIONAR` y no `VER` a propósito: acusar es afirmar "yo me hago cargo". Quien
   * sólo mira (dirección, prevención) ve la bandeja pero no puede apagarle el aviso a otro.
   */
  @Post('avisos/:id/visto')
  @RequirePermissions(Permission.COMMERCIAL_PICKING_GESTIONAR)
  @ApiOperation({ summary: 'Marca un aviso como visto por quien lo acusa.' })
  marcarVisto(@Param('id') id: string) {
    return this.service.marcarVisto(id);
  }

  @Get('waves')
  @RequirePermissions(Permission.COMMERCIAL_PICKING_VER)
  @ApiOperation({ summary: 'Lista de olas (bandeja del jefe de almacén).' })
  list(@Query('status') status?: string) {
    return this.service.list(status);
  }

  /**
   * `[GP.3]` Las olas que trae quien consulta. ⚠️ Va ANTES de `waves/:id`: Nest resuelve en
   * orden de declaración y `mine` se leería como un id.
   */
  @Get('waves/mine')
  @RequirePermissions(Permission.COMMERCIAL_PICKING_VER)
  @ApiOperation({ summary: 'Las olas abiertas o en surtido asignadas a quien consulta, con sus renglones.' })
  misOlas(): Promise<PickerWave[]> {
    return this.service.misOlas();
  }

  /**
   * `[GP.3]` "Tomar el siguiente": devuelve la ola que el surtidor ya traía o le asigna la libre
   * más vieja del almacén (armándolas desde Kepler si no hay), y la arranca.
   * `{ warehouse_id, origen? }`. Exige GESTIONAR: arranca el surtido.
   */
  @Post('waves/next')
  @RequirePermissions(Permission.COMMERCIAL_PICKING_GESTIONAR)
  @ApiOperation({
    summary:
      'Tomar el siguiente: la ola que ya traes, o la libre más vieja del almacén (sin que dos tomen la misma). La arranca.',
  })
  tomarSiguiente(@Body() body: { warehouse_id: string; origen?: string }): Promise<PickerTakeNextResponse> {
    return this.service.tomarSiguiente(body);
  }

  /**
   * `[GP.ST.1]` La lista del surtidor: los pedidos de Kepler autorizados del almacén con su estado
   * (libre, en tanda, tuyo, de otra persona) para escoger cuál surtir. `?origen=TELEMARK`, `?days=7`.
   */
  @Get('lista')
  @RequirePermissions(Permission.COMMERCIAL_PICKING_VER)
  @ApiOperation({ summary: 'Pedidos de Kepler autorizados del almacén con quién los surte, para escoger uno. Lectura.' })
  lista(
    @Query('warehouse_id') warehouseId: string,
    @Query('origen') origen?: string,
    @Query('days') days?: string,
  ): Promise<SurtidorListaResponse> {
    return this.service.listaSurtidor({
      warehouse_id: warehouseId,
      origen: origen || undefined,
      days: days == null || days === '' ? undefined : Number(days),
    });
  }

  /**
   * `[GP.ST.1]` Tomar UN pedido de la lista: se lo asigna al surtidor (o le da la ola sin dueño en la
   * que ya va) y lo arranca. 409 si lo trae otra persona o si el surtidor ya trae otro.
   */
  @Post('tomar')
  @RequirePermissions(Permission.COMMERCIAL_PICKING_GESTIONAR)
  @ApiOperation({ summary: 'Tomar un pedido escogido de la lista (sin que dos tomen el mismo). Lo arranca.' })
  tomarPedido(@Body() body: TomarPedidoDto): Promise<PickerTakeNextResponse> {
    return this.service.tomarPedido(body);
  }

  @Get('waves/:id')
  @RequirePermissions(Permission.COMMERCIAL_PICKING_VER)
  @ApiOperation({
    summary:
      'Detalle de la ola: pedidos + consolidado por SKU con su unidad y el desglose por pedido.',
  })
  byId(@Param('id') id: string) {
    return this.service.byId(id);
  }

  @Post('waves')
  @RequirePermissions(Permission.COMMERCIAL_PICKING_GESTIONAR)
  @ApiOperation({
    summary:
      'Arma una ola con los pedidos dados (folio W-YYYY-NNNNN): order_ids de la Suite y/o kepler_orders [{ sucursal, serie, folio }].',
  })
  create(@Body() dto: CreateWaveDto) {
    return this.service.createWave(dto);
  }

  /**
   * `[GP.2]` Arma las olas de los pedidos de Kepler pendientes: los de 1–5 renglones en UNA
   * tanda y una ola por cada pedido más grande (`FASE_GP` §5.1). `{ warehouse_id, origen?, days? }`.
   * No crea olas vacías ni toca olas existentes; lo que no pudo armar lo devuelve con su motivo.
   */
  @Post('waves/auto-kepler')
  @RequirePermissions(Permission.COMMERCIAL_PICKING_GESTIONAR)
  @ApiOperation({
    summary:
      'Arma las olas de los pedidos de Kepler autorizados: tanda para los de 1–5 renglones, una ola por cada pedido mayor.',
  })
  crearOlasKepler(
    @Body() body: { warehouse_id: string; origen?: string; days?: number },
  ): Promise<KeplerWavesAutoResponse> {
    return this.service.crearOlasKepler(body);
  }

  /**
   * `[VEC.5]` El "pedido global" en un clic: arma una ola con todo lo que falta surtir de un
   * tipo de ruta. `{ warehouse_id, delivery_date?, route_kind?: ['vecinal'], assigned_to? }`.
   *
   * Idempotente en la práctica: repetirlo no duplica nada porque el pool ya excluye lo que
   * está en una ola viva — la segunda vez responde `creada: false`.
   */
  @Post('waves/auto')
  @RequirePermissions(Permission.COMMERCIAL_PICKING_GESTIONAR)
  @ApiOperation({
    summary:
      'Arma una ola con los pedidos pendientes de un tipo de ruta (el pedido global). No crea olas vacías.',
  })
  crearOlaAuto(
    @Body()
    body: {
      warehouse_id: string;
      delivery_date?: string;
      route_kind?: string[];
      /** `[VEC.8]` Armar la ola de UNA ruta: una ola = una ruta, mercancía ya separada. */
      sales_route?: string;
      assigned_to?: string;
    },
  ) {
    return this.service.crearOlaAuto(body);
  }

  @Post('waves/:id/assign')
  @RequirePermissions(Permission.COMMERCIAL_PICKING_GESTIONAR)
  @ApiOperation({ summary: 'Asigna o reasigna la ola a un surtidor.' })
  assign(@Param('id') id: string, @Body() body: { assigned_to: string }) {
    return this.service.assign(id, body?.assigned_to);
  }

  @Post('waves/:id/cancel')
  @RequirePermissions(Permission.COMMERCIAL_PICKING_GESTIONAR)
  @ApiOperation({ summary: 'Cancela la ola; sus pedidos vuelven solos al pool. Sólo en una sucursal de tu alcance ([GP.3c.4]).' })
  cancel(@Param('id') id: string, @Body() body: { reason?: string }) {
    return this.service.cancelWaveEnAlcance(id, body?.reason);
  }

  // ─── Surtido (SU.4). Misma persona, misma pantalla: no hay permiso aparte de "surtidor" ───

  @Post('waves/:id/start')
  @RequirePermissions(Permission.COMMERCIAL_PICKING_GESTIONAR)
  @ApiOperation({
    summary: 'Arranca el surtido: congela el consolidado en renglones y pone la ola en_surtido.',
  })
  start(@Param('id') id: string) {
    return this.service.startPicking(id);
  }

  @Get('waves/:id/lines')
  @RequirePermissions(Permission.COMMERCIAL_PICKING_VER)
  @ApiOperation({ summary: 'Renglones de la ola con su avance (lo pendiente primero).' })
  lines(@Param('id') id: string) {
    return this.service.lines(id);
  }

  @Post('waves/:id/lines/:lineId/pick')
  @RequirePermissions(Permission.COMMERCIAL_PICKING_GESTIONAR)
  @ApiOperation({
    summary:
      'Marca cuánto se levantó de un renglón (y por qué, si no fue todo). No detiene el surtido.',
  })
  pick(
    @Param('id') id: string,
    @Param('lineId') lineId: string,
    @Body() body: { qty_picked: number; status?: string; note?: string; bin_code?: string; reason_code?: string },
  ) {
    return this.service.pickLine(id, lineId, body);
  }

  @Get('waves/:id/allocations')
  @RequirePermissions(Permission.COMMERCIAL_PICKING_VER)
  @ApiOperation({
    summary:
      'SU.6 — a qué pedido le toca cada cosa (la hoja con la que se separa), agrupado por cliente.',
  })
  allocations(@Param('id') id: string) {
    return this.service.allocations(id);
  }

  @Post('waves/:id/orders/:orderId/verify')
  @RequirePermissions(Permission.COMMERCIAL_PICKING_GESTIONAR)
  @ApiOperation({
    summary:
      'SU.7 — re-verifica UN pedido ya separado y lo deja listo para embarque. Registra quién lo verificó.',
  })
  verify(@Param('id') id: string, @Param('orderId') orderId: string) {
    return this.service.verifyOrder(id, orderId);
  }

  @Post('waves/:id/finish')
  @RequirePermissions(Permission.COMMERCIAL_PICKING_GESTIONAR)
  @ApiOperation({ summary: 'Cierra el surtido. Exige que ningún renglón quede sin tocar.' })
  finish(@Param('id') id: string) {
    return this.service.finishPicking(id);
  }
}
