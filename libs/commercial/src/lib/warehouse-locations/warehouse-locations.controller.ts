import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequireAuthGuard, RolesGuard, RequirePermissions, RequireAnyPermission, Permission } from '@megadulces/platform-core';
import type {
  BulkAssignmentsBody,
  BulkAssignmentsPreview,
  BulkAssignmentsResult,
  ClaveDeKepler,
  CreateAssignmentBody,
  ProductAssignment,
  ProductLocationDetail,
  ProductLocationFilter,
  ProductLocationsList,
  UpdateAssignmentBody,
  BulkLocationsBody,
  BulkLocationsPreview,
  BulkLocationsResult,
  CreateWarehouseLocationBody,
  LocationCaptureBatch,
  UndoLocationBatchResult,
  WarehouseLocationRow,
  WarehouseLocationsResponse,
  WarehouseFixture,
  AcomodoCarasBody,
  AcomodoPlanoBody,
  PartirCaraBody,
  PlanoResponse,
  UnirCarasBody,
  CaraBody,
  PiezaBody,
  FixtureFace,
  ActividadResponse,
  CroquisResponse,
  CrearPiezaBody,
  MoverPiezaBody,
  RetirarPiezaResult,
  AltaDePiezaResult,
  SimularAltaResult,
  DerivarPiezasResult,
  SetInventoryClassBody,
  SetInventoryClassResult,
  SetLocationEstadoBody,
  SetLocationEstadoResult,
} from '@megadulces/contracts';
import { WarehouseLocationsService } from './warehouse-locations.service';
import { WarehouseLocationsBulkService } from './warehouse-locations-bulk.service';
import { WarehouseLocationsAssignService } from './warehouse-locations-assign.service';
import { WarehouseFixturesService } from './warehouse-fixtures.service';
import { WarehouseLocationsEstadoService } from './warehouse-locations-estado.service';

/**
 * `[UB.1]` Catálogo de ubicaciones (Fase UB, ADR-090) — pantalla `/almacen/ubicaciones`.
 *
 * Permisos PROPIOS (`ALMACEN_UBICACIONES_*`, repartidos por la migración 20261008011555), no los
 * de inventario: ver el comentario en `permissions.ts`. Los endpoints de WMS-REC
 * (`/commercial/inventory/bins`, put-away, move-lot) siguen con sus permisos de siempre para no
 * romperle el Andén a nadie; se migran cuando el acomodo pase a este módulo (`[UB.5]`).
 */
@ApiTags('warehouse-locations')
@ApiBearerAuth()
@UseGuards(RequireAuthGuard, RolesGuard)
@Controller('warehouse/locations')
export class WarehouseLocationsController {
  constructor(
    private readonly svc: WarehouseLocationsService,
    private readonly bulk: WarehouseLocationsBulkService,
    private readonly assign: WarehouseLocationsAssignService,
    // ⚠️ Un parámetro más en el constructor de un controlador de Nest: es exactamente lo que tiró la
    // API en prod con el CI en verde (#414). Lo cubre el job `boot-api`, que arranca la aplicación.
    private readonly fixtures: WarehouseFixturesService,
    private readonly estado: WarehouseLocationsEstadoService,
  ) {}

  // Leer el catálogo es parte de acomodar y de gestionar: quien tiene cualquiera de las tres lo lee.
  @Get()
  @RequireAnyPermission(Permission.ALMACEN_UBICACIONES_VER, Permission.ALMACEN_UBICACIONES_ACOMODAR, Permission.ALMACEN_UBICACIONES_GESTIONAR)
  @ApiOperation({ summary: 'Ubicaciones de un almacén (?warehouse_id=, default el primero visible) + resumen y alcance.' })
  list(@Query('warehouse_id') warehouseId?: string): Promise<WarehouseLocationsResponse> {
    return this.svc.list(warehouseId);
  }

  @Post()
  @RequirePermissions(Permission.ALMACEN_UBICACIONES_GESTIONAR)
  @ApiOperation({ summary: 'Dar de alta UNA ubicación con el código [T|B][pasillo][rack 01-99][nivel 1-9].' })
  create(@Body() body: CreateWarehouseLocationBody): Promise<WarehouseLocationRow> {
    return this.svc.create(body);
  }

  // ── `[ICR.Z0.2]`/`[ICR.Z1.7]` El tipo PARA EL INVENTARIO ────────────────────────────────────
  // Es catálogo (GESTIONAR, ya repartido: sin clave nueva). Un rack entero, niveles sueltos o muchos
  // racks a la vez; lo leen la cola, la compuerta, el cierre y el informe del conteo.
  @Patch('inventory-class')
  @RequirePermissions(Permission.ALMACEN_UBICACIONES_GESTIONAR)
  @ApiOperation({ summary: 'Cambia el tipo para el inventario (venta, bodega, andén, devoluciones, dañado, no vendible, ajeno, en tránsito) de racks enteros o niveles sueltos.' })
  setInventoryClass(@Body() body: SetInventoryClassBody): Promise<SetInventoryClassResult> {
    return this.svc.setInventoryClass(body);
  }

  // ── `[UB.VN.3]`/`[UB.VN.4]` El ciclo completo: baja, bloqueo y alta de nuevo ─────────────────
  // Mismo permiso que el tipo (GESTIONAR, ya repartido: sin clave nueva). Hasta hoy la baja sólo
  // existía dentro de una revisión de mapa, que en prod NUNCA se abrió: por eso cada baja y cada
  // alta de una ubicación se hacía por SQL contra la base.
  @Patch('estado')
  @RequirePermissions(Permission.ALMACEN_UBICACIONES_GESTIONAR)
  @ApiOperation({ summary: 'Da de baja, bloquea o vuelve a dar de alta racks enteros o niveles sueltos. La baja exige motivo, confirmación y que no haya existencia.' })
  setEstado(@Body() body: SetLocationEstadoBody): Promise<SetLocationEstadoResult> {
    return this.estado.setEstado(body);
  }

  // ── `[UB.2]` Captura masiva. Todo GESTIONAR: es catálogo, no piso. ──────────────────────────

  // Vista previa: no escribe nada, pero sólo la pide quien puede aplicar (no tiene sentido
  // revisar un rango que no vas a poder crear).
  @Post('bulk/preview')
  @RequirePermissions(Permission.ALMACEN_UBICACIONES_GESTIONAR)
  @ApiOperation({ summary: 'Vista previa de una captura masiva (rango o renglones de archivo): qué se crea, qué ya existe, qué trae error.' })
  bulkPreview(@Body() body: BulkLocationsBody): Promise<BulkLocationsPreview> {
    return this.bulk.preview(body);
  }

  @Post('bulk')
  @RequirePermissions(Permission.ALMACEN_UBICACIONES_GESTIONAR)
  @ApiOperation({ summary: 'Aplicar una captura masiva: crea las nuevas como UN lote que se puede deshacer.' })
  bulkApply(@Body() body: BulkLocationsBody): Promise<BulkLocationsResult> {
    return this.bulk.apply(body);
  }

  // ── `[UB.PL]` El croquis de la sucursal ────────────────────────────────────────────────────
  // Leerlo es parte de ver el catálogo; configurarlo es gestionar (D4 del anexo: no se inventa una
  // clave nueva, que sería un permiso más que repartir — regla 20).

  @Get('fixtures')
  @RequireAnyPermission(Permission.ALMACEN_UBICACIONES_VER, Permission.ALMACEN_UBICACIONES_ACOMODAR, Permission.ALMACEN_UBICACIONES_GESTIONAR)
  @ApiOperation({ summary: 'El croquis de un almacén y zona: sus piezas (?warehouse_id=&zona=T|B) y cuántas ubicaciones no cuelgan de ninguna.' })
  croquis(@Query('warehouse_id') warehouseId: string, @Query('zona') zona: string): Promise<CroquisResponse> {
    return this.fixtures.croquis(warehouseId, zona);
  }

  // `[UB.CR.4.2]` Va APARTE del croquis a propósito: el dibujo no espera a la venta. Misma llave:
  // ver cuánto se trabaja un mueble es parte de ver el catálogo, no un permiso más (regla 20).
  @Get('fixtures/actividad')
  @RequireAnyPermission(Permission.ALMACEN_UBICACIONES_VER, Permission.ALMACEN_UBICACIONES_ACOMODAR, Permission.ALMACEN_UBICACIONES_GESTIONAR)
  @ApiOperation({ summary: '[UB.CR.4] Cuánto se trabaja cada mueble de una zona en 90 días: VISITAS (veces que se vendió algo ubicado ahí), NO unidades — la venta mezcla piezas, paquetes y kilos.' })
  actividad(@Query('warehouse_id') warehouseId: string, @Query('zona') zona: string): Promise<ActividadResponse> {
    return this.fixtures.actividad(warehouseId, zona);
  }

  @Post('fixtures')
  @RequirePermissions(Permission.ALMACEN_UBICACIONES_GESTIONAR)
  @ApiOperation({ summary: '[UB.PL.20] Agrega un mueble (anaquel, cabecera, isla, caja o mostrador) y crea los códigos que le falten; los que ya existen sólo se cuelgan. Con la misma llave (id) dos veces, no duplica.' })
  crearPieza(@Body() body: CrearPiezaBody): Promise<AltaDePiezaResult> {
    return this.fixtures.crear(body);
  }

  // [UB.PL.20] Sólo lectura: lo que pasaría al agregar ese mueble. Va antes de cualquier ruta con :id.
  @Post('fixtures/simular')
  @RequirePermissions(Permission.ALMACEN_UBICACIONES_GESTIONAR)
  @ApiOperation({ summary: '[UB.PL.20] Cuántos códigos crearía un mueble nuevo y cuántos ya existen. NO escribe nada.' })
  simularPieza(@Body() body: CrearPiezaBody): Promise<SimularAltaResult> {
    return this.fixtures.simularAlta(body);
  }

  @Post('fixtures/derivar')
  @RequirePermissions(Permission.ALMACEN_UBICACIONES_GESTIONAR)
  @ApiOperation({ summary: '[UB.PL.2] Deriva las piezas del catálogo que YA existe y cuelga cada ubicación de la suya. No crea ni borra ubicaciones.' })
  derivarPiezas(@Body() body: { warehouse_id: string }): Promise<DerivarPiezasResult> {
    return this.fixtures.derivar(body?.warehouse_id);
  }

  // [UB.PL.11] Dibujar la planta es CONFIGURAR la sucursal, así que pide GESTIONAR (4 roles) y no
  // ACOMODAR (7): acomodar es poner mercancía en su lugar, no redibujar dónde están los muebles.
  // ⭐ Lo que se mueve es una CARA, no la pieza entera: así un anaquel ENTRE dos pasillos se puede
  // decir (sus dos caras son de letras distintas y comparten celda). Reemplaza al de [UB.PL.8].
  @Put('fixtures/acomodo')
  @RequirePermissions(Permission.ALMACEN_UBICACIONES_GESTIONAR)
  @ApiOperation({ summary: '[UB.PL.11] Suelta una CARA en una celda de la planta: un gesto, una petición. NO toca ninguna ubicación ni ningún código.' })
  acomodarCroquis(@Body() body: AcomodoCarasBody): Promise<{ movidas: number; caras: FixtureFace[] }> {
    return this.fixtures.acomodoDeCaras(body);
  }

  // [UB.PL.26] El plano libre en cuadros: mover a cualquier lugar, girar, partir y unir. Mismo
  // permiso que dibujar la planta (GESTIONAR, ya repartido): es la misma configuración, sin clave
  // nueva. Ninguno toca una ubicación ni un código.
  @Put('fixtures/plano/acomodo')
  @RequirePermissions(Permission.ALMACEN_UBICACIONES_GESTIONAR)
  @ApiOperation({ summary: '[UB.PL.26] Suelta una o varias caras en el plano en cuadros, todo o nada (mover o girar el mueble entero viaja aquí). NO toca ninguna ubicación.' })
  acomodarPlano(@Body() body: AcomodoPlanoBody): Promise<PlanoResponse> {
    return this.fixtures.acomodoEnElPlano(body);
  }

  @Post('fixtures/caras/unir')
  @RequirePermissions(Permission.ALMACEN_UBICACIONES_GESTIONAR)
  @ApiOperation({ summary: '[UB.PL.26] Une dos tramos del mismo mueble en una cara; la otra se retira. NO crea ni borra ubicaciones.' })
  unirCaras(@Body() body: UnirCarasBody): Promise<PlanoResponse> {
    return this.fixtures.unirCarasEnElPlano(body);
  }

  @Post('fixtures/caras/:id/partir')
  @RequirePermissions(Permission.ALMACEN_UBICACIONES_GESTIONAR)
  @ApiOperation({ summary: '[UB.PL.26] Parte una cara en un rack: de ahí en adelante es una cara nueva del mismo mueble. NO crea ni borra ubicaciones.' })
  partirCara(@Param('id') id: string, @Body() body: PartirCaraBody): Promise<PlanoResponse> {
    return this.fixtures.partirCaraEnElPlano(id, body);
  }

  // [UB.PL.12] Todo lo que antes decidía el código se contesta desde la pantalla: cuántas caras
  // tiene un mueble, qué racks lleva cada una, cómo se llama y qué es. Mismo permiso que el resto
  // de la configuración de ubicaciones (GESTIONAR, 4 roles ya repartidos): sin clave nueva.
  @Post('fixtures/caras')
  @RequirePermissions(Permission.ALMACEN_UBICACIONES_GESTIONAR)
  @ApiOperation({ summary: '[UB.PL.12] Agrega una cara a un mueble (hasta 4) diciendo qué racks lleva. NO crea ubicaciones.' })
  agregarCara(@Body() body: CaraBody): Promise<FixtureFace[]> {
    return this.fixtures.agregarCara(body);
  }

  @Patch('fixtures/caras/:id')
  @RequirePermissions(Permission.ALMACEN_UBICACIONES_GESTIONAR)
  @ApiOperation({ summary: '[UB.PL.12] Cambia qué racks lleva una cara (nones, pares, todos, un tramo, ninguno) o cómo se llama.' })
  cambiarCara(@Param('id') id: string, @Body() body: CaraBody): Promise<FixtureFace[]> {
    return this.fixtures.cambiarCara(id, body);
  }

  @Delete('fixtures/caras/:id')
  @RequirePermissions(Permission.ALMACEN_UBICACIONES_GESTIONAR)
  @ApiOperation({ summary: '[UB.PL.12] Quita una cara del mueble. Se retira, no se borra; el mueble conserva al menos una.' })
  quitarCara(@Param('id') id: string): Promise<FixtureFace[]> {
    return this.fixtures.quitarCara(id);
  }

  // [UB.PL.20] Retirar el mueble entero. Declarada DESPUÉS de `fixtures/caras/:id`, para que «caras» no
  // se lea como un id. Es la ruta que «Retirar del croquis» ([UB.CR.3.19]) ya llamaba sin que existiera.
  @Delete('fixtures/:id')
  @RequirePermissions(Permission.ALMACEN_UBICACIONES_GESTIONAR)
  @ApiOperation({ summary: '[UB.PL.20] Retira un mueble y sus caras (se retiran, no se borran). Se niega si alguna de sus ubicaciones tiene producto asignado o existencia. Sus códigos se quedan, sin mueble.' })
  retirarPieza(@Param('id') id: string): Promise<RetirarPiezaResult> {
    return this.fixtures.retirar(id);
  }

  @Put('fixtures/:id')
  @RequirePermissions(Permission.ALMACEN_UBICACIONES_GESTIONAR)
  @ApiOperation({ summary: '[UB.PL.12] Renombra un mueble o le cambia el tipo, los racks o los niveles. NO crea ni borra ubicaciones.' })
  editarPieza(@Param('id') id: string, @Body() body: PiezaBody): Promise<WarehouseFixture> {
    return this.fixtures.editarPieza(id, body);
  }

  @Patch('fixtures/:id')
  @RequirePermissions(Permission.ALMACEN_UBICACIONES_GESTIONAR)
  @ApiOperation({ summary: 'Mueve una pieza en el croquis o la renombra. NO toca ninguna ubicación ni ningún código.' })
  moverPieza(@Param('id') id: string, @Body() body: MoverPiezaBody): Promise<WarehouseFixture> {
    return this.fixtures.mover(id, body);
  }

  @Get('batches')
  @RequirePermissions(Permission.ALMACEN_UBICACIONES_GESTIONAR)
  @ApiOperation({ summary: 'Últimos 20 lotes de captura del almacén, con cuántas de sus ubicaciones ya se usan.' })
  batches(@Query('warehouse_id') warehouseId: string): Promise<LocationCaptureBatch[]> {
    return this.bulk.batches(warehouseId);
  }

  @Post('batches/:id/undo')
  @RequirePermissions(Permission.ALMACEN_UBICACIONES_GESTIONAR)
  @ApiOperation({ summary: 'Deshacer un lote: retira sus ubicaciones si ninguna tiene mercancía todavía.' })
  undo(@Param('id') id: string): Promise<UndoLocationBatchResult> {
    return this.bulk.undo(id);
  }

  // ── `[UB.3]` Asignación por producto y presentación ─────────────────────────────────────────
  // Leer: cualquiera de las tres (quien acomoda necesita saber dónde va cada cosa).
  // Asignar, cambiar y quitar: GESTIONAR (es catálogo, no piso).

  @Get('products')
  @RequireAnyPermission(Permission.ALMACEN_UBICACIONES_VER, Permission.ALMACEN_UBICACIONES_ACOMODAR, Permission.ALMACEN_UBICACIONES_GESTIONAR)
  @ApiOperation({ summary: 'Productos con ficha Kepler en el almacén, con sus lugares (?warehouse_id=&q=&filtro=todos|sin_ubicacion|con_ubicacion&orden=nombre|venta&limit=&offset=&rack=TA01).' })
  products(
    @Query('warehouse_id') warehouseId: string,
    @Query('q') q?: string,
    @Query('filtro') filtro?: ProductLocationFilter,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
    @Query('orden') orden?: string,
    // [UB.RF.15] Sólo lo que ya tiene un lugar vivo en ese rack (la captura por rack).
    @Query('rack') rack?: string,
  ): Promise<ProductLocationsList> {
    const f: ProductLocationFilter = filtro === 'sin_ubicacion' || filtro === 'con_ubicacion' ? filtro : 'todos';
    return this.assign.products(warehouseId, q, f, Number(limit), Number(offset), orden === 'venta' ? 'venta' : 'nombre', rack);
  }

  // [UB.RF.33] Va ANTES de 'products/:productId' para que Nest no lea «kepler» como un id de producto.
  @Get('products/kepler/:sku')
  @RequireAnyPermission(Permission.ALMACEN_UBICACIONES_VER, Permission.ALMACEN_UBICACIONES_ACOMODAR, Permission.ALMACEN_UBICACIONES_GESTIONAR)
  @ApiOperation({ summary: 'Si una clave no aparece en la lista: ¿Kepler la tiene en esta sucursal, y por qué no se puede ubicar? (?warehouse_id=).' })
  claveDeKepler(@Param('sku') sku: string, @Query('warehouse_id') warehouseId: string): Promise<ClaveDeKepler> {
    return this.assign.claveDeKepler(warehouseId, sku);
  }

  @Get('products/:productId')
  @RequireAnyPermission(Permission.ALMACEN_UBICACIONES_VER, Permission.ALMACEN_UBICACIONES_ACOMODAR, Permission.ALMACEN_UBICACIONES_GESTIONAR)
  @ApiOperation({ summary: 'Un producto en el almacén: sus presentaciones de Kepler (con factor y códigos) y sus asignaciones.' })
  productDetail(@Param('productId') productId: string, @Query('warehouse_id') warehouseId: string): Promise<ProductLocationDetail> {
    return this.assign.detail(warehouseId, productId);
  }

  // Va ANTES de 'assignments/:id' para que Nest no lea «bulk» como un id.
  @Post('assignments/bulk/preview')
  @RequirePermissions(Permission.ALMACEN_UBICACIONES_GESTIONAR)
  @ApiOperation({ summary: 'Vista previa de un Excel producto → presentación → ubicación → papel.' })
  assignmentsBulkPreview(@Body() body: BulkAssignmentsBody): Promise<BulkAssignmentsPreview> {
    return this.assign.bulkPreview(body);
  }

  @Post('assignments/bulk')
  @RequirePermissions(Permission.ALMACEN_UBICACIONES_GESTIONAR)
  @ApiOperation({ summary: 'Aplicar el Excel de asignaciones: crea las nuevas y mueve las que cambian.' })
  assignmentsBulkApply(@Body() body: BulkAssignmentsBody): Promise<BulkAssignmentsResult> {
    return this.assign.bulkApply(body);
  }

  @Post('assignments')
  @RequirePermissions(Permission.ALMACEN_UBICACIONES_GESTIONAR)
  @ApiOperation({ summary: 'Asignar una presentación de un producto a una ubicación con un papel y su mínimo/máximo.' })
  createAssignment(@Body() body: CreateAssignmentBody): Promise<ProductAssignment> {
    return this.assign.create(body);
  }

  @Patch('assignments/:id')
  @RequirePermissions(Permission.ALMACEN_UBICACIONES_GESTIONAR)
  @ApiOperation({ summary: 'Cambiar la ubicación o el mínimo/máximo de una asignación.' })
  updateAssignment(@Param('id') id: string, @Body() body: UpdateAssignmentBody): Promise<ProductAssignment> {
    return this.assign.update(id, body);
  }

  @Delete('assignments/:id')
  @RequirePermissions(Permission.ALMACEN_UBICACIONES_GESTIONAR)
  @ApiOperation({ summary: 'Quitar una asignación (no se borra: queda quién y cuándo).' })
  removeAssignment(@Param('id') id: string): Promise<{ id: string; quitada: true }> {
    return this.assign.remove(id);
  }
}
