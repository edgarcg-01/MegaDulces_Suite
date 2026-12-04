import { BadRequestException, Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { RolesGuard, RequirePermissions, RequireAnyPermission, Permission } from '@megadulces/platform-core';
import { MktRankingService, esIdPromo, SIN_PROVEEDOR } from './mkt-ranking.service';
import type { PromoDto, ObjetivoDto, IncentivoDto, Quien } from './mkt-ranking.service';
import { esCanal, type Canal } from './mkt-ranking.logic';

/** `[MKT.59]` El id de la sesión viaja en `sub` (JwtPayloadSesion, login-core.ts); `id` no viene en el token. */
interface AuthedRequest { user?: { sub?: string; id?: string; username?: string } }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const quien = (req: AuthedRequest): Quien => ({ id: req?.user?.sub ?? req?.user?.id, username: req?.user?.username });
/** `[MKT.22]` El id de una promo: UUID de su renglón o `k-<código>` (promo de Kepler sin renglón todavía). */
const idPromo = (id: string | undefined): string => {
  const v = String(id ?? '').trim();
  if (!esIdPromo(v)) throw new BadRequestException('La promoción no es válida');
  return v;
};

/**
 * `[MKT.10]` — Ranking de promociones de Marketing (reemplaza el Excel «RANKING SEMANA NN»).
 *
 * ── Sin claves nuevas, a propósito ────────────────────────────────────────────────────────────
 * Las dos que usa ya están repartidas en prod (medido 2026-11-11): `marketing` (3 personas) y
 * `jefe_marketing` (1) tienen VER y GESTIONAR; `direccion`, `telemarketing` y
 * `credito_cobranza` tienen VER. Una clave nueva sin repartir dejaría el módulo invisible
 * (lección de `[LC.6.2]`).
 *   · `MKT_AGREEMENTS_VER` — ve el ranking y los incentivos.
 *   · `MKT_AGREEMENTS_GESTIONAR` — da de alta promociones, captura objetivos e incentivos.
 */
@ApiTags('mkt-ranking')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('commercial/mkt-ranking')
export class MktRankingController {
  constructor(private readonly service: MktRankingService) {}

  // ─────────── ranking ───────────

  @Get()
  @RequirePermissions(Permission.MKT_AGREEMENTS_VER)
  @ApiOperation({ summary: 'Ranking de la semana por canal (mostrador · preventa · ruta · mayoreo), en vivo desde Kepler' })
  ranking(
    @Query('semana') semana?: string, @Query('canal') canal?: string, @Query('promo') promo?: string,
    @Query('sucursales') sucursales?: string, @Query('proveedor') proveedor?: string,
  ): ReturnType<MktRankingService['ranking']> {
    // Un id que no es de promo no filtra nada: se rechaza en vez de devolver un ranking vacío que parezca real.
    if (promo) idPromo(promo);
    // `[MKT.24]` Lo mismo con el proveedor: un UUID o «sin» (las que nadie ha asignado).
    if (proveedor && proveedor !== SIN_PROVEEDOR && !UUID.test(proveedor)) throw new BadRequestException('El proveedor no es válido');
    const whs = String(sucursales ?? '').split(',').map((x) => x.trim()).filter((x) => /^\d{2}$/.test(x));
    return this.service.ranking(semana, canal, promo || undefined, whs.length ? whs : undefined, proveedor || undefined);
  }

  // ─────────── los dos rankings: promociones y vendedores (`[MKT.30]`/`[MKT.31]`) ───────────

  @Get('venta')
  @RequirePermissions(Permission.MKT_AGREEMENTS_VER)
  @ApiOperation({ summary: 'Ranking de promociones (toda la venta, los 4 canales) y de vendedores (lo cargado a cada uno), con dinero' })
  venta(
    @Query('semana') semana?: string, @Query('canal') canal?: string, @Query('sucursal') sucursal?: string, @Query('zona') zona?: string,
    @Query('desde') desde?: string, @Query('hasta') hasta?: string,
  ): ReturnType<MktRankingService['venta']> {
    const q = this.filtroVenta(canal, sucursal, zona, desde, hasta);
    return this.service.venta(semana, q.filtro, q.rango);
  }

  /** `[MKT.58]` Lo que la pantalla pide aparte (cuesta más): las promociones no activas y la actividad de TODOS los vendedores. */
  @Get('venta/complemento')
  @RequirePermissions(Permission.MKT_AGREEMENTS_VER)
  @ApiOperation({ summary: 'Promociones de Kepler sin venta en el periodo ni en sus 4 semanas previas, y los tickets de cada vendedor (todo producto)' })
  complemento(
    @Query('semana') semana?: string, @Query('canal') canal?: string, @Query('sucursal') sucursal?: string, @Query('zona') zona?: string,
    @Query('desde') desde?: string, @Query('hasta') hasta?: string,
  ): ReturnType<MktRankingService['complemento']> {
    const q = this.filtroVenta(canal, sucursal, zona, desde, hasta);
    return this.service.complemento(semana, q.filtro, q.rango);
  }

  /** La FORMA de los filtros de `venta` y `complemento` (el significado lo revisa el servicio). Un filtro inválido es 400: un ranking vacío que parezca real es peor. */
  private filtroVenta(canal?: string, sucursal?: string, zona?: string, desde?: string, hasta?: string):
    { filtro: { canal: Canal | null; sucursal: string | null; zona: string | null }; rango?: { desde: string; hasta: string } } {
    if (canal && !esCanal(canal)) throw new BadRequestException('El canal no es válido');
    if (sucursal && !/^\d{2}$/.test(sucursal)) throw new BadRequestException('La sucursal no es válida');
    // `[MKT.51]` El rango libre: aquí sólo la FORMA; el significado (orden, futuro, máximo de días) lo revisa el servicio.
    if (Boolean(desde) !== Boolean(hasta)) throw new BadRequestException('El rango necesita las dos fechas: desde y hasta');
    if (desde && !/^\d{4}-\d{2}-\d{2}$/.test(desde)) throw new BadRequestException('La fecha «desde» no es válida, usa AAAA-MM-DD');
    if (hasta && !/^\d{4}-\d{2}-\d{2}$/.test(hasta)) throw new BadRequestException('La fecha «hasta» no es válida, usa AAAA-MM-DD');
    const z = String(zona ?? '').trim();
    if (z.length > 100) throw new BadRequestException('La zona no es válida');
    return { filtro: { canal: canal ? (canal as Canal) : null, sucursal: sucursal || null, zona: z || null }, rango: desde && hasta ? { desde, hasta } : undefined };
  }

  // ─────────── proveedor de la promoción (`[MKT.24]`) ───────────

  @Get('proveedores')
  @RequirePermissions(Permission.MKT_AGREEMENTS_VER)
  @ApiOperation({ summary: 'Proveedores activos (catalog.suppliers) para asignar a una promoción' })
  proveedores(): ReturnType<MktRankingService['proveedores']> {
    return this.service.proveedores();
  }

  @Put('promos/:id/proveedor')
  @RequirePermissions(Permission.MKT_AGREEMENTS_GESTIONAR)
  @ApiOperation({ summary: 'Asigna (o quita con null) el proveedor de una promoción: Kepler no lo trae' })
  asignarProveedor(@Param('id') id: string, @Body() body: { supplier_id?: string | null }, @Req() req: AuthedRequest): ReturnType<MktRankingService['asignarProveedor']> {
    return this.service.asignarProveedor(idPromo(id), body?.supplier_id ?? null, quien(req));
  }

  // ─────────── promociones ───────────

  @Get('promos')
  @RequirePermissions(Permission.MKT_AGREEMENTS_VER)
  @ApiOperation({ summary: 'Promociones dadas de alta (vigentes; `todas=1` incluye vencidas e inactivas)' })
  promos(@Query('todas') todas?: string): ReturnType<MktRankingService['listarPromos']> {
    return this.service.listarPromos({ todas: todas === '1' || todas === 'true' });
  }

  /**
   * `[MKT.68]` Los códigos de promoción de Kepler, libres u ocupados para las fechas de una promoción
   * (`desde`/`hasta`, AAAA-MM-DD; sin `hasta` = hasta agotar). `excluir`: la promoción misma. Sólo lectura.
   */
  @Get('codigos-kepler')
  @RequireAnyPermission(Permission.MKT_AGREEMENTS_VER, Permission.MKT_AGREEMENTS_GESTIONAR)
  @ApiOperation({ summary: 'Códigos de promoción de Kepler: libres u ocupados (venta de 28 días en todo canal, ruta incluida, u otra promoción en esas fechas)' })
  codigos(
    @Query('desde') desde?: string,
    @Query('hasta') hasta?: string,
    @Query('excluir') excluir?: string,
  ): ReturnType<MktRankingService['codigosKepler']> {
    const fecha = (v: string | undefined, nombre: string): string | undefined => {
      if (v === undefined || v === '') return undefined;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v + 'T00:00:00Z'))) throw new BadRequestException(`La fecha «${nombre}» no es válida, usa AAAA-MM-DD`);
      return v;
    };
    const d = fecha(desde, 'desde');
    const h = fecha(hasta, 'hasta');
    if (d && h && h < d) throw new BadRequestException('«hasta» no puede ser antes de «desde»');
    if (excluir && !UUID.test(excluir)) throw new BadRequestException('La promoción a excluir no es válida');
    return this.service.codigosKepler({ desde: d, hasta: h ?? null, excluir: excluir || null });
  }

  @Post('promos')
  @RequirePermissions(Permission.MKT_AGREEMENTS_GESTIONAR)
  crearPromo(@Body() dto: PromoDto, @Req() req: AuthedRequest): ReturnType<MktRankingService['crearPromo']> {
    return this.service.crearPromo(dto, quien(req));
  }

  @Patch('promos/:id')
  @RequirePermissions(Permission.MKT_AGREEMENTS_GESTIONAR)
  editarPromo(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PromoDto, @Req() req: AuthedRequest): ReturnType<MktRankingService['editarPromo']> {
    return this.service.editarPromo(id, dto, quien(req));
  }

  @Delete('promos/:id')
  @RequirePermissions(Permission.MKT_AGREEMENTS_GESTIONAR)
  borrarPromo(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest): ReturnType<MktRankingService['borrarPromo']> {
    return this.service.borrarPromo(id, quien(req));
  }

  // ─────────── objetivos ───────────

  @Get('promos/:id/objetivos')
  @RequirePermissions(Permission.MKT_AGREEMENTS_VER)
  objetivos(@Param('id') id: string): ReturnType<MktRankingService['objetivosDePromo']> {
    return this.service.objetivosDePromo(idPromo(id));
  }

  @Put('promos/:id/objetivos')
  @RequirePermissions(Permission.MKT_AGREEMENTS_GESTIONAR)
  guardarObjetivos(@Param('id') id: string, @Body() body: { items: ObjetivoDto[] }, @Req() req: AuthedRequest): ReturnType<MktRankingService['guardarObjetivos']> {
    return this.service.guardarObjetivos(idPromo(id), body?.items ?? [], quien(req));
  }

  /** `[MKT.71]` El objetivo GLOBAL de la promoción (paquetes a la semana); `null` o vacío lo quita. */
  @Put('promos/:id/objetivo-global')
  @RequirePermissions(Permission.MKT_AGREEMENTS_GESTIONAR)
  @ApiOperation({ summary: 'Fija o quita el objetivo global de una promoción (aparte de los objetivos por sucursal, canal y ruta)' })
  guardarObjetivoGlobal(@Param('id') id: string, @Body() body: { objetivo_semanal?: number | string | null }, @Req() req: AuthedRequest): ReturnType<MktRankingService['guardarObjetivoGlobal']> {
    return this.service.guardarObjetivoGlobal(idPromo(id), body?.objetivo_semanal ?? null, quien(req));
  }

  @Post('objetivos/sugerir')
  @RequirePermissions(Permission.MKT_AGREEMENTS_GESTIONAR)
  @ApiOperation({ summary: 'Sugiere objetivos (promedio de las 4 semanas previas). `aplicar` los guarda SÓLO donde no hay objetivo' })
  sugerir(@Body() body: { semana?: string; canal?: string; aplicar?: boolean }, @Req() req: AuthedRequest): ReturnType<MktRankingService['sugerirObjetivos']> {
    return this.service.sugerirObjetivos(body?.semana, body?.canal, body?.aplicar === true, quien(req));
  }

  // ─────────── incentivos ───────────

  @Get('incentivos')
  @RequirePermissions(Permission.MKT_AGREEMENTS_VER)
  @ApiOperation({ summary: 'Incentivos vigentes en la semana, con lo que lleva cada vendedor (semana y acumulado)' })
  incentivos(@Query('semana') semana?: string, @Query('todos') todos?: string): ReturnType<MktRankingService['incentivos']> {
    return this.service.incentivos(semana, { todos: todos === '1' || todos === 'true' });
  }

  @Post('incentivos')
  @RequirePermissions(Permission.MKT_AGREEMENTS_GESTIONAR)
  crearIncentivo(@Body() dto: IncentivoDto, @Req() req: AuthedRequest): ReturnType<MktRankingService['crearIncentivo']> {
    return this.service.crearIncentivo(dto, quien(req));
  }

  @Patch('incentivos/:id')
  @RequirePermissions(Permission.MKT_AGREEMENTS_GESTIONAR)
  editarIncentivo(@Param('id', ParseUUIDPipe) id: string, @Body() dto: IncentivoDto, @Req() req: AuthedRequest): ReturnType<MktRankingService['editarIncentivo']> {
    return this.service.editarIncentivo(id, dto, quien(req));
  }

  @Delete('incentivos/:id')
  @RequirePermissions(Permission.MKT_AGREEMENTS_GESTIONAR)
  borrarIncentivo(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest): ReturnType<MktRankingService['borrarIncentivo']> {
    return this.service.borrarIncentivo(id, quien(req));
  }

  @Put('incentivos/:id/capturas')
  @RequirePermissions(Permission.MKT_AGREEMENTS_GESTIONAR)
  capturas(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: { semana: string; items: Array<{ warehouse_code: string; vendor_code: string; cantidad: number }> },
    @Req() req: AuthedRequest,
  ): ReturnType<MktRankingService['guardarCapturas']> {
    return this.service.guardarCapturas(id, body?.semana, body?.items ?? [], quien(req));
  }
}
