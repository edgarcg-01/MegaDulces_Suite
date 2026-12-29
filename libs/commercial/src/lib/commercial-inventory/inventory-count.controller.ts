import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseGuards, UseInterceptors } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { InventoryCountService } from './inventory-count.service';
import type { PasilloDelFolio } from './equipos-por-pasillo';
// `[ICR.Z1.17]` El código desconocido se anota para el supervisor (no cambia la respuesta).
import { InventorySinNombreService } from './sin-nombre/sin-nombre.service';
import { RechazosDeCapturaInterceptor } from './rechazos/rechazos-de-captura.interceptor';
// `[ICR.M49]` El contrato de la identificacion (ADR-052: el borde se tipa, no se infiere).
import type { ProductoIdentificado, CorteDelPreconteo, SelloRevisado } from './inventory-count.service';
import type { CapitanDelFolio } from './capitan-del-folio';
import type { ResultadoDelBuscador } from './buscador-del-folio';
import type {
  OpenCountDto,
  OpenCycleCountDto,
  SubmitCountDto,
  ResolveItemDto,
  AprobacionDelAjuste,
  ContraajusteDto,
  ContraajustePropuesto,
  ContraajusteAprobado,
  SugerenciasDeCausa,
} from './inventory-count.service';
import {
  RolesGuard,
  RequirePermissions,
  RequireAnyPermission,
  Permission,
  isPlatformAdminRole,
  SinGodMode,
} from '@megadulces/platform-core';
import { ContarOAsignadoGuard, EntregaLoContado, PapelesDelFolio } from './contar-o-asignado.guard';
import { ContadorPuede, NoContadorDelFolioGuard, SupervisorDelFolioPuede } from './no-contador-del-folio.guard';
import type { InventoryCountItemRow } from './inventory-count.service';
import type { AnaquelParaPrueba } from './inventory-count.service';
import type { EstadoDeLaSucursal } from './inventario-real';

/**
 * Inventario físico (Fase I). Endpoints gateados por la jerarquía:
 *   CONTAR      → enviar conteos (ciego).
 *   SUPERVISAR  → abrir folio, ver avance/items, calcular discrepancias, resolver.
 *   RECONCILIAR → autorizar el ajuste de saldo y cerrar.
 *
 * `[IC.27]` Las rutas del CONTADOR ya no piden la clave con `@RequirePermissions`: llevan
 * `@UseGuards(ContarOAsignadoGuard)`, que deja pasar a quien trae `CONTAR` **o a quien está
 * asignado como contador en ese folio**. El equipo de un inventario se arma con gente de otras
 * sucursales y de oficinas (promotoras incluidas) que no tiene la clave — y la asignación se
 * apaga sola al cerrarse el folio. El teórico (`:id/items`) NO se movió: sigue en `SUPERVISAR`.
 */
/** `[ICR.R4a]` El identificador de una captura: lo crea el teléfono al anotarla. */
const UUID_CAPTURA = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@SinGodMode()
@ApiTags('commercial-inventory-counts')
@ApiBearerAuth()
/*
  ⛔⛔ `[ICR.M52]` **El guard de la ceguera va en la CLASE; las rutas del contador se marcan.**

  Antes estaba ruta por ruta: medido el 2026-12-01, de 29 rutas **11 lo tenían y 18 no** — el
  equipo del folio, las sesiones, las interrupciones, el estado de la exportación y las cinco
  rutas de la cola de anaqueles quedaban abiertas para alguien que estaba contando ese folio.
  Una lista de prohibiciones escrita a mano **envejece sola**: la ruta de mañana nace abierta
  y nadie se entera hasta que alguien ve lo que no debía.

  ⭐ Ahora niega por omisión y `@ContadorPuede()` abre lo que de verdad es trabajo de contar
  (y que no revela teórico ni varianza). Una ruta nueva nace **ciega**: para abrirla hay que
  decirlo, que es justo cuando se sabe qué devuelve.
*/
@UseGuards(RolesGuard, NoContadorDelFolioGuard)
@Controller('commercial/inventory/counts')
export class InventoryCountController {
  constructor(
    private readonly service: InventoryCountService,
    @Inject(InventorySinNombreService) private readonly sinNombre: InventorySinNombreService,
  ) {}

  /*
    ⭐ `[ICR.M57]` La LISTA de folios la puede ver quien cuenta, y esto se midio, no se supuso.

    `[ICR.M52]` dejo esta ruta sin marcar y en prod aparecio el bloqueo: "david_cisneros pidio
    GET /commercial/inventory/counts". Revisado lo que devuelve `listCounts`: folio, almacen,
    tipo, estado, vuelta, fechas y los CONTEOS AGREGADOS (cuantos renglones, cuantos con primera
    y segunda vuelta). Ni teorico, ni varianza, ni valor, ni una sola cantidad ajena -- o sea
    que no hay nada aqui que un conteo ciego deba esconder.

    ⛔ Negar por omision es lo correcto; equivocarse del lado de negar y corregir con la
    medicion en la mano tambien. Lo que NO vale es abrirla "por si acaso": se abre porque se
    reviso que devuelve. Medido en los logs de prod: era la UNICA ruta sobre-bloqueada (4
    intentos); todo el resto del flujo del contador pasaba limpio.
  */
  @ContadorPuede()
  @Get()
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_VER)
  @ApiOperation({ summary: 'Listar folios de inventario' })
  list(@Query('warehouse_id') warehouseId?: string) {
    return this.service.listCounts(warehouseId);
  }

  @ContadorPuede()
  @Get('mine')
  @UseGuards(ContarOAsignadoGuard)
  @ApiOperation({ summary: 'Folios que el contador puede contar (asignado, o folios sin contadores asignados)' })
  myFolios() {
    return this.service.myCountingFolios();
  }

  @Throttle({ short: { ttl: 1000, limit: 40 }, medium: { ttl: 10_000, limit: 300 }, long: { ttl: 60_000, limit: 1500 } })
  @ContadorPuede()
  @Get('resolve')
  @UseGuards(ContarOAsignadoGuard)
  @ApiOperation({ summary: 'Resolver código de barras/SKU → identificación del producto (ciego, sin existencia)' })
  resolveProduct(
    @Query('barcode') barcode?: string,
    @Query('product_id') productId?: string,
    // `[ICR.M49]` El folio: sin él la identificación no puede buscar por nombre (el nivel
    // por descripción sólo mira los productos del folio, que es lo que lo vuelve seguro).
    @Query('count_id') countId?: string,
  ): Promise<ProductoIdentificado> {
    return this.service.resolveProduct(barcode, productId, countId);
  }

  /** `[ICR.Z1.29]` El capitán del folio (ve todas las zonas, reparte zonas y firma el acta). */
  @Get(':id/captain')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_ASIGNAR)
  @SupervisorDelFolioPuede() // [ICR.8E.37] Sólo dice quién es. Sin la marca, «Quién cuenta» decía «Sin capitán» al capitán que supervisa.
  @ApiOperation({ summary: 'Capitán del folio — ICR.Z1.29' })
  captain(@Param('id') id: string): Promise<CapitanDelFolio> {
    return this.service.getCaptain(id);
  }

  /** `[ICR.Z1.29]` Cambiar el capitán del folio ({user_id}); sólo en conteo o revisión. */
  @Post(':id/captain')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_ASIGNAR)
  @SupervisorDelFolioPuede() // [ICR.8E.37] Sólo dice quién es. Sin la marca, «Quién cuenta» decía «Sin capitán» al capitán que supervisa.
  @ApiOperation({ summary: 'Cambiar el capitán del folio (body: {user_id}) — ICR.Z1.29' })
  setCaptain(@Param('id') id: string, @Body() body: { user_id: string }): Promise<CapitanDelFolio> {
    return this.service.setCaptain(id, body?.user_id);
  }

  @Get('assignable-users')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_ASIGNAR)
  @ApiOperation({ summary: 'Usuarios asignables como contador o supervisor (?role=counter|supervisor)' })
  assignableUsers(@Query('role') role?: string) {
    return this.service.assignableUsers(role === 'supervisor' ? 'supervisor' : 'counter');
  }

  @Get('variance-reasons')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Catálogo de motivos de varianza (para clasificar al resolver discrepancias)' })
  varianceReasons() {
    return this.service.varianceReasons();
  }

  @Get('ira')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'KPI de exactitud de inventario (IRA) + shrinkage por causa (folios reconciliados)' })
  ira(
    @Query('warehouse_id') warehouseId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('tolerance_pct') tolerancePct?: string,
  ) {
    return this.service.iraMetrics({
      warehouse_id: warehouseId,
      from,
      to,
      tolerance_pct: tolerancePct != null ? Number(tolerancePct) : undefined,
    });
  }

  /** `[ICR.Z.PRUEBA]` Los anaqueles del mapa para elegir en un folio de prueba (mismo permiso que abrir). */
  @Get('test-aisles')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Anaqueles del mapa (racks activos) con sus niveles y productos asignados, para el folio de prueba (?warehouse_id=) — ICR.Z.PRUEBA' })
  testAisles(@Query('warehouse_id') warehouseId: string): Promise<AnaquelParaPrueba[]> {
    return this.service.anaquelesParaPrueba(warehouseId);
  }

  /** ⭐ `[ICR.R6c]` (D43) Si el inventario real está encendido en la sucursal de este almacén (mismo permiso que abrir). */
  @Get('real/:warehouseId')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Si el inventario real (un total que no es de prueba) se puede abrir en la sucursal de este almacén, con quién lo movió y por qué — ICR.R6c' })
  inventarioReal(@Param('warehouseId') warehouseId: string): Promise<EstadoDeLaSucursal> {
    return this.service.inventarioReal(warehouseId);
  }

  /** ⭐ `[ICR.R6c]` (D43) Encender o apagar el inventario real de una sucursal: se enciende con su simulacro aprobado. */
  @Put('real/:warehouseId')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_HABILITAR_REAL)
  @ApiOperation({ summary: 'Enciende o apaga el inventario real de la sucursal de este almacén. Body: { encendida, nota } (la nota es obligatoria al encender) — ICR.R6c' })
  cambiarInventarioReal(@Param('warehouseId') warehouseId: string, @Body() body: { encendida?: boolean; nota?: string }): Promise<EstadoDeLaSucursal> {
    return this.service.cambiarInventarioReal(warehouseId, body ?? {});
  }

  @Post('open')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Abrir folio + snapshot del teórico (por almacén)' })
  open(@Body() body: OpenCountDto) {
    return this.service.openCount(body);
  }

  /** `[ICR.PB.4]` El corte de un folio que viene del preconteo: la foto del libro, la hora y el congelamiento. */
  @SupervisorDelFolioPuede()
  @Post(':id/cut')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Cortar un folio en preconteo: foto del libro + hora de corte + congelar — ICR.PB.4' })
  cut(@Param('id') id: string, @Body() body: { freeze_movements?: boolean }): Promise<CorteDelPreconteo> {
    return this.service.cortarPreconteo(id, body ?? {});
  }

  /**
   * `[ICR.PB.4]` Revisar el sello de un anaquel preconteado: `intacto` (vale lo preconteado) o `roto` (se deshace y
   * vuelve a la cola). Cualquiera del folio menos quien lo contó; no devuelve cantidades.
   */
  @ContadorPuede()
  @Post(':id/seal')
  @UseGuards(ContarOAsignadoGuard)
  @ApiOperation({ summary: 'Revisar el sello de un anaquel preconteado (intacto · roto) — ICR.PB.4' })
  seal(@Param('id') id: string, @Body() body: { aisle_id?: string; sello?: string }): Promise<SelloRevisado> {
    return this.service.revisarSello(id, body ?? {});
  }

  @Post('open-cycle')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({
    summary:
      'Abrir folio CÍCLICO acotado por clase ABC o lista de productos (no congela el almacén) — ABC.2',
  })
  openCycle(@Body() body: OpenCycleCountDto) {
    return this.service.openCycleCount(body);
  }

  /*
    ⭐⭐ `[ICR.M30]` **El límite de peticiones estaba pensado para alguien navegando, no para
    alguien escaneando.** Medido hoy contra prod ejerciendo el carril de conteo: el servidor
    empezó a contestar **429 «Too Many Requests»** a mitad de la prueba.

    Los límites generales son por **IP**: 10/seg, 60/10seg y **200/min** — y en una sucursal
    TODOS los que cuentan salen por la misma IP. Mañana son 2,143 productos × 2 vueltas =
    4,286 capturas; con varias personas con pistola, 200/min se agota.

    ⚠️ No se pierde nada —un 429 cae en el reintento de la cola local, verificado— pero la cola
    se atora y la persona deja de saber si su trabajo subió, que es justo lo que hace que la
    gente cuente dos veces «por las dudas».

    Se sube sólo acá, no en toda la API, y no se quita: estas rutas ya exigen sesión y
    asignación al folio, así que el techo nuevo acota igual un abuso pero no estorba a nadie
    contando.
  */
  @Throttle({ short: { ttl: 1000, limit: 40 }, medium: { ttl: 10_000, limit: 300 }, long: { ttl: 60_000, limit: 1500 } })
  @ContadorPuede()
  @Post(':id/count')
  @UseGuards(ContarOAsignadoGuard)
  @UseInterceptors(RechazosDeCapturaInterceptor)
  @EntregaLoContado()
  @ApiOperation({ summary: 'Registrar conteo CIEGO (barcode o product_id)' })
  submit(@Param('id') id: string, @Body() body: SubmitCountDto, @Req() req?: { solo_entrega?: boolean }): Promise<unknown> {
    // ⛔ `[ICR.R4a]` (ley 6) Toda captura que llega por la red trae su identificador: es lo que hace que reenviarla no la
    // duplique. Sin él, el servicio inventaba uno al azar y un reintento contaba dos veces. El teléfono siempre lo manda
    // (la cola sin red lo crea al anotar); el único camino que no lo mandaba era un método de la pantalla sin llamador,
    // que se quitó. Los caminos internos (el «sin nombre» que nombra el supervisor) llaman al servicio, no a esta ruta.
    if (!body?.scan_uuid || !UUID_CAPTURA.test(String(body.scan_uuid)))
      throw new BadRequestException({
        statusCode: 400, error: 'Bad Request', code: 'CAPTURA_SIN_IDENTIFICADOR',
        message: 'Esta captura llegó sin su identificador y no se guardó: actualiza la app y vuelve a anotarla.',
      });
    // ⭐ `[ICR.8E.2]` El teléfono sólo pregunta qué pasó con una captura suya: no se vuelve a procesar.
    if (body.solo_consulta) return this.sinNombre.consultar(id, body.scan_uuid);
    // ⭐ `[ICR.8E.1]` Ya no es contador de este folio, pero contó en él: se recibe lo que traía y lo resuelve el supervisor.
    if (req?.solo_entrega) return this.sinNombre.recibirDeQuienYaNoEsta(id, body);
    // ⭐ `[ICR.Z1.17]` Un 404 `CODIGO_DESCONOCIDO` se guarda como «sin nombre» y se relanza igual.
    return this.service.submitCount(id, body).catch((e: unknown) => this.sinNombre.anotarSiDesconocido(id, body, e));
  }

  @ContadorPuede()
  @Get(':id/count-progress')
  @UseGuards(ContarOAsignadoGuard)
  @ApiOperation({ summary: 'Avance CIEGO para el contador (sin teórico ni varianza)' })
  countProgress(@Param('id') id: string) {
    return this.service.counterProgress(id);
  }

  @ContadorPuede()
  @Get(':id/catalog')
  @UseGuards(ContarOAsignadoGuard)
  @ApiOperation({ summary: 'Catálogo blind-safe del folio (sku/barcode/nombre/ubic., SIN existencia) para pre-cache offline' })
  catalog(@Param('id') id: string) {
    return this.service.counterCatalog(id);
  }

  // `[ICR.Z1.18]` La hoja «Buscar producto»: se teclea en vivo, así que lleva el mismo margen que `resolve`.
  @Throttle({ short: { ttl: 1000, limit: 40 }, medium: { ttl: 10_000, limit: 300 }, long: { ttl: 60_000, limit: 1500 } })
  @ContadorPuede()
  @Get(':id/products/search')
  @UseGuards(ContarOAsignadoGuard)
  // ⭐ `[ICR.13+13.O6.C3]` El barrido del 13+13 anota lo que ve buscándolo aquí: lo usan también el recontador de
  // fuera y el supervisor del folio. Es ciega (sin existencia), así que abrirla no le enseña nada a nadie.
  @PapelesDelFolio('counter', 'recounter', 'supervisor')
  @ApiOperation({ summary: 'Buscar productos DEL FOLIO por nombre, SKU o código; con aisle_id, los del anaquel primero (ciego, sin existencia)' })
  buscarProductos(
    @Param('id') id: string,
    @Query('q') q?: string,
    @Query('aisle_id') aisleId?: string,
    @Query('limit') limit?: string,
  ): Promise<ResultadoDelBuscador> {
    return this.service.buscarProductosDelFolio(id, q ?? null, aisleId ?? null, limit ? Number(limit) : null);
  }

  @ContadorPuede()
  @Post(':id/session/start')
  @UseGuards(ContarOAsignadoGuard)
  @ApiOperation({ summary: 'El contador abre su jornada de conteo (modo foco)' })
  startSession(@Param('id') id: string) {
    return this.service.startSession(id);
  }

  @ContadorPuede()
  @Post(':id/session/finish')
  @UseGuards(ContarOAsignadoGuard)
  @ApiOperation({ summary: 'El contador termina su jornada de conteo' })
  finishSession(@Param('id') id: string) {
    return this.service.finishSession(id);
  }

  @Get(':id/sessions')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Jornadas del personal + productividad + interrupciones (control del supervisor)' })
  sessions(@Param('id') id: string) {
    return this.service.listSessions(id);
  }

  @Post(':id/advance-pass')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({
    summary:
      'Avanzar de fase (1→2) o cerrar a revisión. Si faltan productos devuelve 409 con la LISTA; ' +
      'con {forzar:true, motivo} avanza igual, los deja declarados como no contados y escribe el ' +
      'motivo en el folio; forzar sin motivo (≥10 caracteres) es 400 — ICR.M38 / ICR.T0',
  })
  advancePass(
    @Param('id') id: string,
    @Body() body?: { forzar?: boolean; motivo?: string; desde_fase?: number },
  ): Promise<{ current_pass: number; status: string; next: string }> {
    return this.service.advancePass(id, {
      forzar: body?.forzar === true,
      motivo: body?.motivo,
      desde_fase: body?.desde_fase,
    });
  }

  @ContadorPuede()
  @Post(':id/interruption')
  @UseGuards(ContarOAsignadoGuard)
  @ApiOperation({ summary: 'Registrar que el contador salió de la app (background/lock) durante el folio' })
  interruption(
    @Param('id') id: string,
    @Body() body: { left_at: string; returned_at?: string; duration_seconds?: number; source?: string },
  ) {
    return this.service.recordInterruption(id, body);
  }

  @Get(':id/interruptions')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Timeline de interrupciones del folio + resumen por contador' })
  interruptions(@Param('id') id: string) {
    return this.service.listInterruptions(id);
  }

  /**
   * `[IC.23]` **Quien ASIGNA tiene que poder LEER a quién asignó.** Hasta acá `ASIGNAR` podía
   * escribir la lista (`POST`, abajo) y no leerla — un gate mal partido, el mismo que
   * `WMS-REC.9` corrigió en el Andén. Estaba latente porque **hoy nadie tiene `ASIGNAR` sin
   * `SUPERVISAR`** (medido en prod: compras, gerente_compras, marketing, supervisor y
   * superadmin tienen las dos). Se rompe en el momento en que `encargado_tienda` recibe
   * `ASIGNAR` — que es exactamente lo que hace la migración de esta fase.
   */
  // ⭐ `[ICR.13+13.O6.C3]` El equipo no lleva cantidades: quien arma el equipo de un 13+13 puede ser su supervisor.
  @SupervisorDelFolioPuede()
  @Get(':id/assignments')
  @RequireAnyPermission(
    Permission.COMMERCIAL_INVENTORY_SUPERVISAR,
    Permission.COMMERCIAL_INVENTORY_ASIGNAR,
  )
  @ApiOperation({ summary: 'Contadores y supervisores asignados al folio' })
  assignments(@Param('id') id: string) {
    return this.service.listAssignments(id);
  }

  @SupervisorDelFolioPuede()
  @Post(':id/assignments')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_ASIGNAR)
  @ApiOperation({ summary: 'Reemplazar la lista de asignados de un rol (body: {role, user_ids})' })
  setAssignments(
    @Param('id') id: string,
    // `[ICR.13+13.O6.C3]` `recounter` = recontador de fuera, sólo en un 13+13.
    @Body() body: { role: 'counter' | 'supervisor' | 'recounter'; user_ids: string[] },
  ) {
    return this.service.setAssignments(id, body?.role, body?.user_ids || []);
  }

  /** `[ICR.PB.2]` Reservar tipos de ubicación (bodega, andén…) a un contador del folio. `classes: []` la quita. */
  @SupervisorDelFolioPuede()
  @Post(':id/assignments/reservation')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_ASIGNAR)
  @ApiOperation({ summary: 'Reservar tipos de ubicación a un contador (body: {user_id, classes})' })
  setReservation(
    @Param('id') id: string,
    @Body() body: { user_id: string; classes: string[] },
  ): Promise<{ ok: true; user_id: string; reserved_classes: string[] | null }> {
    return this.service.setReservation(id, body?.user_id, body?.classes || []);
  }

  /** `[ICR.PB.8]` Los pasillos que reparte el folio, con sus anaqueles. */
  @SupervisorDelFolioPuede()
  @Get(':id/aisles')
  @RequireAnyPermission(
    Permission.COMMERCIAL_INVENTORY_SUPERVISAR,
    Permission.COMMERCIAL_INVENTORY_ASIGNAR,
  )
  @ApiOperation({ summary: 'Pasillos del folio, para armar equipos' })
  aisles(@Param('id') id: string): Promise<{ measured: boolean; aisles: PasilloDelFolio[] }> {
    return this.service.listAisles(id);
  }

  /** `[ICR.PB.8]` Equipos por pasillo: la lista completa; quien no viene queda sin pasillo. */
  @SupervisorDelFolioPuede()
  @Post(':id/assignments/aisles')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_ASIGNAR)
  @ApiOperation({ summary: 'Equipos por pasillo (body: {teams: [{user_id, aisles}]})' })
  setCounterAisles(
    @Param('id') id: string,
    @Body() body: { teams: { user_id: string; aisles: string[] }[] },
  ): Promise<{ ok: true; teams: number }> {
    return this.service.setCounterAisles(id, body?.teams);
  }

  /**
   * `[IC.23]` Abierto también a `ASIGNAR`: quien arma el equipo necesita ver **cómo va**, o
   * asigna a ciegas y no se entera de que nadie contó.
   *
   * ⚠️ Se verificó que NO filtra el teórico antes de abrirlo: `getProgress` devuelve
   * **sólo agregados** (total / contados / discrepancias / `value_at_variance` sumado /
   * productividad por contador / bloqueos con su conteo). El teórico por SKU vive en
   * `:id/items`, que **sigue exigiendo `SUPERVISAR` a secas** — ver el bloque de ahí abajo.
   */
  @Get(':id/progress')
  @RequireAnyPermission(
    Permission.COMMERCIAL_INVENTORY_SUPERVISAR,
    Permission.COMMERCIAL_INVENTORY_ASIGNAR,
  )
  @ApiOperation({ summary: 'Tablero del supervisor: avance, discrepancias, valor en riesgo' })
  progress(@Param('id') id: string) {
    return this.service.getProgress(id);
  }

  @Get(':id/aisle-progress')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Avance del conteo POR PASILLO (cobertura/discrepancias) + bucket sin pasillo — PA.4' })
  aisleProgress(@Param('id') id: string) {
    return this.service.aisleProgress(id);
  }

  /**
   * ⛔ `[IC.23]` **ESTA NO SE ABRE, y es la razón por la que las otras sí se pudieron abrir.**
   * Devuelve `expected_qty` — el teórico — fila por fila. Es la puerta que `[IC.2]` le quitó al
   * `almacenista` para no romper el conteo ciego, y la que separa «armo el equipo y miro el
   * avance» (`ASIGNAR`) de «veo contra qué se está contando» (`SUPERVISAR`). Si algún día se
   * abre a `ASIGNAR`, el encargado de sucursal pasa a saber el número antes que quien cuenta.
   */
  @Get(':id/items')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Items del folio con teórico + varianza (no para contadores)' })
  items(
    @Param('id') id: string,
    @Query('status') status?: string,
    // `[IC.F5]` La salida al tope de 2,000: buscar llega a cualquier artículo del folio.
    @Query('search') search?: string,
  ): Promise<InventoryCountItemRow[]> {
    return this.service.listItems(id, status, search);
  }

  @Post(':id/compute')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Calcular discrepancias y pasar a review' })
  compute(@Param('id') id: string) {
    return this.service.computeDiscrepancies(id);
  }

  @Post(':id/items/:itemId/resolve')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Resolver manualmente el valor final de un item' })
  resolve(
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @Body() body: ResolveItemDto,
  ) {
    return this.service.resolveItem(id, itemId, body);
  }

  @Get(':id/kepler-export')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECONCILIAR)
  @ApiOperation({ summary: 'Exportar el ajuste del folio reconciliado al formato Kepler (InvIn/InvOut/PhysInv). No escribe en el ERP.' })
  keplerExport(@Param('id') id: string) {
    return this.service.keplerAdjustmentExport(id);
  }

  // ── [IC.7] El acuse: sin esto el ciclo no cierra ─────────────────────────────────────
  @Post(':id/kepler-export/ack')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECONCILIAR)
  @ApiOperation({
    summary: 'Confirmar que el archivo YA se capturó en Kepler, con quién y cuándo. '
      + 'Mientras no se capture, el ERP sigue con su saldo viejo y el conteo siguiente '
      + 'vuelve a encontrar la misma diferencia.',
  })
  keplerExportAck(
    @Param('id') id: string,
    @Body() body: { kepler_folio?: string; notas?: string },
  ) {
    return this.service.keplerExportAck(id, body ?? {});
  }

  @Get(':id/kepler-export/status')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Estado del archivo: exportado / capturado / sin emitir' })
  keplerExportStatus(@Param('id') id: string) {
    return this.service.keplerExportStatus(id);
  }

  @Post(':id/reconcile')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECONCILIAR)
  @ApiOperation({ summary: 'Reconciliar: ajustar stock al físico + cerrar folio' })
  reconcile(@Param('id') id: string) {
    return this.service.reconcile(id);
  }

  /**
   * `[ICR.Z1.10]` La segunda firma del ajuste de un inventario total (por monto). La misma llave
   * que reconciliar, pero OTRA persona: `reconcile` rechaza si quien aprobó es quien cierra.
   * Ciega para el contador (no lleva `@ContadorPuede`): devuelve valores del ajuste.
   */
  @Post(':id/approve-adjustment')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECONCILIAR)
  @ApiOperation({ summary: 'Inventario total: segunda firma del ajuste (por monto)' })
  approveAdjustment(@Param('id') id: string, @Body() body: { notes?: string }): Promise<AprobacionDelAjuste> {
    return this.service.approveAdjustment(id, body ?? {});
  }

  /** `[ICR.Z1.10]` Contraajuste de un inventario total reconciliado (no se edita: se corrige). */
  @Post(':id/items/:itemId/counter-adjust')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECONCILIAR)
  @ApiOperation({ summary: 'Inventario total: proponer un contraajuste ligado al renglón' })
  counterAdjust(
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @Body() body: ContraajusteDto,
  ): Promise<ContraajustePropuesto> {
    return this.service.counterAdjust(id, itemId, body);
  }

  /** `[ICR.Z1.10]` Aprueba un contraajuste: ni quien lo propuso ni quien contó o resolvió. */
  @Post(':id/counter-adjustments/:caId/approve')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECONCILIAR)
  @ApiOperation({ summary: 'Inventario total: aprobar un contraajuste (otra persona)' })
  approveCounterAdjustment(@Param('id') id: string, @Param('caId') caId: string): Promise<ContraajusteAprobado> {
    return this.service.approveCounterAdjustment(id, caId);
  }

  /** `[ICR.Z1.8]` Sospechas sugeridas por renglón con diferencia (sólo lectura; revela el teórico). */
  @Get(':id/cause-suggestions')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Sospechas de causa por diferencia (sin venta desde el último inventario; familia NO MEDIDA)' })
  causeSuggestions(@Param('id') id: string): Promise<SugerenciasDeCausa> {
    return this.service.causeSuggestions(id);
  }

  /**
   * **Cancelar = ABANDONAR el folio. No toca stock** — eso es `reconcile`.
   *
   * Acepta CUALQUIERA de las dos llaves a propósito (WMS-REC.16). Hasta acá sólo
   * `RECONCILIAR` abría esta puerta, y como esa misma llave también aplica el ajuste,
   * la acción segura quedaba encerrada detrás de la peligrosa. Medido en producción
   * el 2026-09-28: `INV-2026-00009` llevaba 100 días congelando Padre Hidalgo, y de las
   * 5 personas que entran al Andén sólo 1 podía destrabarlo.
   *
   * ⚠️ `reconcile` (el de arriba) NO se abre: sigue pidiendo `RECONCILIAR` a secas. Ese
   * folio tiene 8 escaneos sobre 2,094 artículos — aplicarlo pondría el inventario de la
   * sucursal casi en cero. Separar las dos llaves es justamente para que abandonar no
   * exija el poder de vaciar un almacén.
   */
  @Post(':id/cancel')
  @RequireAnyPermission(
    Permission.COMMERCIAL_INVENTORY_RECONCILIAR,
    Permission.COMMERCIAL_INVENTORY_CANCELAR_CONTEO,
  )
  @ApiOperation({
    summary: 'Cancelar folio (abandona el conteo; no ajusta stock). `reason` obligatorio (≥4 caracteres) — ICR.T0',
  })
  cancel(
    @Param('id') id: string,
    @Body() body: { reason?: string },
    @Req() req?: { user?: { permissions?: Record<string, boolean>; role_name?: string } },
  ): Promise<{ status: string; folio: string }> {
    // `req.user.permissions` lo escribe RolesGuard con el mapa FRESCO de la DB (no el del
    // token), asi que un permiso recien repartido se honra sin re-loguear del lado del server.
    const puedeReconciliar =
      req?.user?.permissions?.[Permission.COMMERCIAL_INVENTORY_RECONCILIAR] === true ||
      isPlatformAdminRole(req?.user?.role_name);
    return this.service.cancel(id, body?.reason, { soloSiEstaAbandonado: !puedeReconciliar });
  }
}
