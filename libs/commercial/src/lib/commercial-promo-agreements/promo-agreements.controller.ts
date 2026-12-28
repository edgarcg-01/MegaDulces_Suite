import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags, ApiBearerAuth, ApiOperation, ApiConsumes } from '@nestjs/swagger';
import { RolesGuard, RequirePermissions, RequireAnyPermission, Permission, SkipTenantTx } from '@megadulces/platform-core';
import { MAX_ARCHIVO_MKT_BYTES } from './promo-agreements.archivo';
import { PromoAgreementsService } from './promo-agreements.service';
// Sólo tipos: con emitDecoratorMetadata + isolatedModules un tipo en una firma decorada va como `import type` (TS1272).
import type {
  CrearAcuerdoDto,
  CanalDto,
  AgreementStatus,
  FileKind,
  AgregarCodigoDto,
  CierreConMotivoDto,
  ArchivoSubidoMkt,
  ClasificarDto,
  LigarAlPlanDto,
  CorregirLigaDto,
} from './promo-agreements.service';

/**
 * `[MKT.6]` La forma del request autenticado.
 *
 * NO es un tipo nuevo: es **exactamente** la que `verDinero()` ya declaraba inline unas
 * lineas mas abajo. Se le pone nombre para que los `@Req()` dejen de ser `any` -- un `any`
 * aca es el agujero por donde `req.user.permissions` se lee mal sin que nada se queje, y
 * de ese booleano depende que el MONTO negociado viaje o no en el JSON.
 */
interface AuthedRequest {
  user?: {
    permissions?: Record<string, boolean> | string[];
    // `crear`, `autorizar` y `subirEvidencia` firman con QUIEN lo hizo: el `any` tapaba
    // que estos dos campos se leen, y un typo en cualquiera de ellos habria guardado el
    // acuerdo a nombre de `undefined` sin que nada fallara.
    // `[MKT.59]` Y pasó: el id viaja en `sub` (JwtPayloadSesion, login-core.ts), `id` nunca viene en el
    // token, y TODO acuerdo hecho desde la pantalla quedaba con `created_by` vacío. `id` queda por compatibilidad.
    sub?: string;
    id?: string;
    username?: string;
  };
}

/**
 * `[MKT.1]` — Acuerdos con proveedor (formato MKTN001). **Dos módulos, un expediente.**
 *
 * ── Quién puede qué ──────────────────────────────────────────────────────────────────────────
 *  · **Mercadotecnia** — `MKT_AGREEMENTS_GESTIONAR` levanta, edita, autoriza y cierra. Es la
 *    única clave que ve el **dinero** de la negociación.
 *  · **Consulta** — `MKT_AGREEMENTS_VER` abre el tablero. El alcance decide qué plazas.
 *  · **Plaza** — `MKT_AGREEMENT_EVIDENCE_SUBIR` sube la foto de SU sucursal. No crea, no autoriza
 *    y no ve el monto.
 *
 * ── `verDinero` se decide acá, no en la pantalla ─────────────────────────────────────────────
 * El servicio recibe un booleano explícito y **omite las claves de dinero** cuando es `false`.
 * Filtrarlo con un `*ngIf` dejaría `monto` viajando en el JSON, y ese JSON se abre con F12. Por
 * eso el controller lee `req.user.permissions` y lo pasa: es el único lugar que conoce al usuario.
 *
 * ── El alcance NO se resuelve acá ────────────────────────────────────────────────────────────
 * Vive en el servicio (`ScopeService`, ADR-050) porque es una decisión sobre FILAS, no sobre
 * rutas. Un guard sólo sabe si la puerta se abre; no sabe qué hay del otro lado.
 */
/** Quién firma la acción. Un typo aquí guardaría a nombre de `undefined` sin avisar. */
function quien(req: AuthedRequest): { id?: string; username?: string } {
  return { id: req?.user?.sub ?? req?.user?.id, username: req?.user?.username };
}

@ApiTags('commercial-promo-agreements')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('commercial/promo-agreements')
export class PromoAgreementsController {
  constructor(private readonly service: PromoAgreementsService) {}

  /** ¿Este usuario puede ver el dinero negociado? Sólo quien gestiona los acuerdos. */
  private verDinero(req: { user?: { permissions?: Record<string, boolean> | string[] } }): boolean {
    const p = req?.user?.permissions;
    if (!p) return false;
    // El mapa viaja como objeto (`{CLAVE: true}`) en el JWT; se acepta también la forma de lista
    // por si algún emisor viejo la manda, en vez de asumir una sola y fallar abierto.
    if (Array.isArray(p)) return p.includes(Permission.MKT_AGREEMENTS_GESTIONAR);
    return p[Permission.MKT_AGREEMENTS_GESTIONAR] === true;
  }

  // ── TABLERO (Mercadotecnia) ───────────────────────────────────────────────────────────────

  @Get()
  // `anyOf`: el encargado de plaza entra con la clave de evidencia. Si el gate fuera sólo VER,
  // vería el menú apagado y no podría trabajar su propio expediente.
  @RequireAnyPermission(Permission.MKT_AGREEMENTS_VER, Permission.MKT_AGREEMENT_EVIDENCE_SUBIR)
  @ApiOperation({
    summary: 'Acuerdos con proveedor, con la cobertura del expediente',
    description:
      'El alcance recorta las filas: Mercadotecnia ve las once plazas, la plaza ve sólo los ' +
      'acuerdos donde participa. El monto negociado sólo viaja con MKT_AGREEMENTS_GESTIONAR.',
  })
  listar(@Req() req: AuthedRequest, @Query('status') status?: AgreementStatus): ReturnType<PromoAgreementsService['listar']> {
    return this.service.listar({ status, verDinero: this.verDinero(req) });
  }

  @Get('resumen')
  @RequireAnyPermission(Permission.MKT_AGREEMENTS_VER, Permission.MKT_AGREEMENT_EVIDENCE_SUBIR)
  @ApiOperation({ summary: 'KPIs del tablero (cobertura de expedientes; el monto sólo si se puede ver)' })
  resumen(@Req() req: AuthedRequest): ReturnType<PromoAgreementsService['resumen']> {
    return this.service.resumen(this.verDinero(req));
  }

  // ── PLAZA ─────────────────────────────────────────────────────────────────────────────────

  @Get('sucursal/:code')
  @RequireAnyPermission(Permission.MKT_AGREEMENT_EVIDENCE_SUBIR, Permission.MKT_AGREEMENTS_VER)
  @ApiOperation({
    summary: 'Lo que corre en una plaza, con su expediente',
    description: 'La sucursal viaja explícita y se valida contra el alcance: pedir otra da 403.',
  })
  porSucursal(@Param('code') code: string): ReturnType<PromoAgreementsService['listarPorSucursal']> {
    return this.service.listarPorSucursal(code);
  }

  @Post('canales/:channelId/evidencia')
  @RequirePermissions(Permission.MKT_AGREEMENT_EVIDENCE_SUBIR)
  @ApiOperation({ summary: 'Subir evidencia de ejecución al expediente de esa plaza' })
  subirEvidencia(
    @Req() req: AuthedRequest,
    @Param('channelId') channelId: string,
    @Body() dto: { file_name: string; file_url: string; mime_type?: string; size_bytes?: number; nota?: string; kind?: FileKind },
  ): ReturnType<PromoAgreementsService['subirEvidencia']> {
    return this.service.subirEvidencia(channelId, dto, quien(req));
  }

  @Delete('evidencia/:fileId')
  @RequirePermissions(Permission.MKT_AGREEMENT_EVIDENCE_SUBIR)
  @ApiOperation({ summary: 'Quitar una pieza de evidencia (baja lógica; recalcula la cobertura)' })
  quitarEvidencia(@Param('fileId') fileId: string): ReturnType<PromoAgreementsService['quitarEvidencia']> {
    return this.service.quitarEvidencia(fileId);
  }

  // ── [MKT.41] LOOKUP DE LA ALTA ──────────────────────────────────────────────────────────────
  // Va ANTES de `@Get(':id')`: Nest registra en orden y `proveedores` se leería como un id.

  @Get('codigo-kepler/:code')
  @RequirePermissions(Permission.MKT_AGREEMENTS_GESTIONAR)
  @ApiOperation({ summary: '[MKT.55] Qué es un código en Kepler hoy, con qué nombres se ha vendido y su última venta (sólo avisa)' })
  consultarCodigoKepler(@Param('code') code: string): ReturnType<PromoAgreementsService['consultarCodigoKepler']> {
    return this.service.consultarCodigoKepler(code);
  }

  @Get('proveedores')
  @RequirePermissions(Permission.MKT_AGREEMENTS_GESTIONAR)
  @ApiOperation({ summary: 'Buscar proveedores del catálogo para la alta (máx. 20; vacío con menos de 2 letras)' })
  buscarProveedores(@Query('search') search?: string): ReturnType<PromoAgreementsService['buscarProveedores']> {
    return this.service.buscarProveedores(search);
  }

  // [PAM.1.1] También antes de `@Get(':id')`: `catalogos` se leería como un id.
  @Get('catalogos')
  @RequireAnyPermission(Permission.MKT_AGREEMENTS_VER, Permission.MKT_AGREEMENTS_GESTIONAR)
  @ApiOperation({
    summary: '[PAM.1.1] Las listas del alta: activaciones con su «mueve», medios, motivos de oportunidad y las campañas de Presupuesto',
    description: 'Sólo las activas. Las campañas salen de la vista que publica Presupuesto, sin el presupuesto.',
  })
  catalogos(): ReturnType<PromoAgreementsService['catalogos']> {
    return this.service.catalogos();
  }

  // ── EXPEDIENTE ────────────────────────────────────────────────────────────────────────────

  @Get(':id')
  @RequireAnyPermission(Permission.MKT_AGREEMENTS_VER, Permission.MKT_AGREEMENT_EVIDENCE_SUBIR)
  @ApiOperation({
    summary: 'Expediente completo: carátula, códigos, canales y archivos',
    description: 'La plaza recibe sólo su canal; si el acuerdo no toca ninguna de sus plazas, 404.',
  })
  obtener(@Req() req: AuthedRequest, @Param('id') id: string): ReturnType<PromoAgreementsService['obtener']> {
    return this.service.obtener(id, this.verDinero(req));
  }

  // ── ALTA Y CICLO DE VIDA (Mercadotecnia) ──────────────────────────────────────────────────

  @Post()
  @RequirePermissions(Permission.MKT_AGREEMENTS_GESTIONAR)
  @ApiOperation({ summary: 'Levantar el formato MKTN001 (nace en borrador, sin folio)' })
  crear(@Req() req: AuthedRequest, @Body() dto: CrearAcuerdoDto): ReturnType<PromoAgreementsService['crear']> {
    return this.service.crear(dto, quien(req));
  }

  @Patch(':id/canales')
  @RequirePermissions(Permission.MKT_AGREEMENTS_GESTIONAR)
  @ApiOperation({
    summary: 'Fijar los canales participantes (abre un expediente por cada uno)',
    description: 'Sólo en borrador, y nunca sobre un canal que ya subió evidencia.',
  })
  fijarCanales(@Param('id') id: string, @Body() dto: { canales: CanalDto[] }): ReturnType<PromoAgreementsService['fijarCanales']> {
    return this.service.fijarCanales(id, dto?.canales ?? []);
  }

  @Post(':id/autorizar')
  @RequirePermissions(Permission.MKT_AGREEMENTS_GESTIONAR)
  @ApiOperation({
    summary: 'Autorizar: asigna folio y lo vuelve un compromiso',
    description: 'Exige al menos un canal participante. El folio se genera SÓLO acá (patrón TP.8).',
  })
  autorizar(@Req() req: AuthedRequest, @Param('id') id: string): ReturnType<PromoAgreementsService['autorizar']> {
    return this.service.autorizar(id, quien(req));
  }

  @Patch(':id/estado')
  @RequirePermissions(Permission.MKT_AGREEMENTS_GESTIONAR)
  @ApiOperation({
    summary: '[MKT.1] Mover el estado (se conserva por la pantalla actual)',
    description: '[MKT.37] Ya no salta la regla: «cerrado» exige la prueba de cumplimiento (409); lo demás tiene su acción.',
  })
  cambiarEstado(@Req() req: AuthedRequest, @Param('id') id: string, @Body() dto: { status: AgreementStatus }): ReturnType<PromoAgreementsService['cambiarEstado']> {
    return this.service.cambiarEstado(id, dto?.status, quien(req));
  }

  // ── [MKT.37] EL CICLO ─────────────────────────────────────────────────────────────────────

  @Patch(':id')
  @RequirePermissions(Permission.MKT_AGREEMENTS_GESTIONAR)
  @ApiOperation({ summary: 'Corregir la carátula de un borrador (409 si ya se autorizó)' })
  editarBorrador(
    @Req() req: AuthedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CrearAcuerdoDto,
  ): ReturnType<PromoAgreementsService['editarBorrador']> {
    // [PAM.1.1] Con el usuario: si cambia la clasificación, queda quién la cambió.
    return this.service.editarBorrador(id, dto, quien(req));
  }

  @Post(':id/clasificar')
  @RequirePermissions(Permission.MKT_AGREEMENTS_GESTIONAR)
  @ApiOperation({
    summary: '[PAM.1.1] Clasificar un acuerdo capturado antes de R1.2 (de dónde nace, activación, mueve y medios)',
    description: 'Una sola vez (409 si ya está clasificado), en autorizado, vigente, cerrado o no cumplió; nunca cancelado.',
  })
  clasificar(
    @Req() req: AuthedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ClasificarDto,
  ): ReturnType<PromoAgreementsService['clasificar']> {
    return this.service.clasificar(id, dto ?? {}, quien(req));
  }

  // ── [PAM.1.7] LA LIGA AL PLAN DEL PROVEEDOR ───────────────────────────────────────────────

  @Post(':id/plan-line')
  @RequirePermissions(Permission.MKT_AGREEMENTS_GESTIONAR)
  @ApiOperation({
    summary: '[PAM.1.7] Ligar al plan: un acuerdo del plan que quedó sin renglón va a un renglón de su plan comprometido',
    description: 'Cualquier estado menos cancelado. Repetir la misma liga no escribe; cambiar una que ya existe es «corregir la liga» (409).',
  })
  ligarAlPlan(
    @Req() req: AuthedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: LigarAlPlanDto,
  ): ReturnType<PromoAgreementsService['ligarAlPlan']> {
    return this.service.ligarAlPlan(id, dto ?? {}, quien(req));
  }

  @Post(':id/plan-line/correct')
  @RequirePermissions(Permission.MKT_SUPPLIER_PLANS_AUTORIZAR)
  @ApiOperation({
    summary: '[PAM.1.7] Corregir la liga (jefatura): cambia el renglón de un acuerdo que ya iba a otro, con motivo',
    description: 'Quién, cuándo y por qué quedan en el historial de la liga. Repetirla con el mismo renglón no escribe.',
  })
  corregirLiga(
    @Req() req: AuthedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CorregirLigaDto,
  ): ReturnType<PromoAgreementsService['corregirLiga']> {
    return this.service.corregirLiga(id, dto ?? {}, quien(req));
  }

  @Delete(':id')
  @RequirePermissions(Permission.MKT_AGREEMENTS_GESTIONAR)
  @ApiOperation({ summary: 'Descartar un borrador (baja lógica; 409 si ya se autorizó)' })
  descartarBorrador(@Param('id', ParseUUIDPipe) id: string): ReturnType<PromoAgreementsService['descartarBorrador']> {
    return this.service.descartarBorrador(id);
  }

  @Post(':id/cerrar')
  @RequirePermissions(Permission.MKT_AGREEMENTS_GESTIONAR)
  @ApiOperation({ summary: 'Cerrar: el proveedor cumplió (409 sin archivo de cumplimiento)' })
  cerrar(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string): ReturnType<PromoAgreementsService['cerrar']> {
    return this.service.cerrar(id, quien(req));
  }

  @Post(':id/no-cumplio')
  @RequirePermissions(Permission.MKT_AGREEMENTS_GESTIONAR)
  @ApiOperation({ summary: 'Cerrar como «no cumplió» (D13, sólo en local): ya empezó, motivo obligatorio' })
  noCumplio(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CierreConMotivoDto): ReturnType<PromoAgreementsService['noCumplio']> {
    return this.service.noCumplio(id, dto, quien(req));
  }

  @Post(':id/cancelar')
  @RequirePermissions(Permission.MKT_AGREEMENTS_GESTIONAR)
  @ApiOperation({ summary: 'Cancelar: todavía no empieza, motivo obligatorio' })
  cancelar(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CierreConMotivoDto): ReturnType<PromoAgreementsService['cancelar']> {
    return this.service.cancelar(id, dto, quien(req));
  }

  @Post(':id/codigos')
  @RequirePermissions(Permission.MKT_AGREEMENTS_GESTIONAR)
  @ApiOperation({
    summary: 'Anotar un código de Kepler con su vigencia',
    description: '409 con los cruces si el mismo código está en otra promoción en fechas que se pisan; se reenvía con aceptar_cruce=true.',
  })
  agregarCodigo(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AgregarCodigoDto): ReturnType<PromoAgreementsService['agregarCodigo']> {
    return this.service.agregarCodigo(id, dto);
  }

  // ── [MKT.38] ARCHIVOS DEL ACUERDO ─────────────────────────────────────────────────────────

  @Post(':id/archivos')
  @RequirePermissions(Permission.MKT_AGREEMENTS_GESTIONAR)
  // La subida al almacén puede tardar: sin la transacción automática, la conexión no queda
  // ociosa mientras sube (patrón de levantamiento). El servicio abre transacciones cortas.
  @SkipTenantTx()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_ARCHIVO_MKT_BYTES, files: 1 } }))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Subir UN archivo al acuerdo (file + kind: negociacion · cumplimiento · formato_pdf · nota_credito)' })
  subirArchivo(
    @Req() req: AuthedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: ArchivoSubidoMkt | undefined,
    @Body() body: { kind?: string; nota?: string },
  ): ReturnType<PromoAgreementsService['subirArchivo']> {
    return this.service.subirArchivo(id, file, body ?? {}, quien(req));
  }

  @Get('archivos/:fileId/url')
  @RequireAnyPermission(Permission.MKT_AGREEMENTS_VER, Permission.MKT_AGREEMENT_EVIDENCE_SUBIR)
  @ApiOperation({ summary: 'URL firmada (10 min) para abrir un archivo del expediente; la plaza sólo los suyos' })
  urlArchivo(@Param('fileId', ParseUUIDPipe) fileId: string): ReturnType<PromoAgreementsService['urlArchivo']> {
    return this.service.urlArchivo(fileId);
  }
}
