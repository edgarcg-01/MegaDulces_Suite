import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { isPlatformAdminRole, Permission, RequireAnyPermission, RequirePermissions, RolesGuard } from '@megadulces/platform-core';
import type {
  AvisarCamionSinOrdenRequest,
  CerrarRecepcionRequest,
  CierreDeLaOcResponse,
  CorregirFechaDeLoRecibidoRequest,
  DocumentoDeLaCompra,
  LecturaEnLaOc,
  LecturasDeLaOcResponse,
  LigarCodigoRequest,
  LoRecibidoEnLaOcResponse,
  MismaMercanciaRequest,
  MismaMercanciaResponse,
  OcParaRecibirDetalle,
  OcsParaRecibirResponse,
  OrdenDeEntradaDetalle,
  OrdenDetenidaDetalle,
  SucursalesParaRecibirResponse,
  EtiquetasDeLoRecibidoRequest,
  EtiquetasDeLoRecibidoResponse,
  RecibidoRegistrado,
  RegistrarRecibidoRequest,
  RegistrarRecibidoResponse,
  VieneDespuesRequest,
} from '@megadulces/contracts';
import { OrdenDetenidaService, type QuienContesta } from './orden-detenida.service';
import { RecepcionPorOcCierreService } from './recepcion-por-oc.cierre.service';
import { RecepcionPorOcControlService } from './recepcion-por-oc.control.service';
import { RecepcionPorOcService, type QuienPide } from './recepcion-por-oc.service';

/** El request ya pasó por el RolesGuard, que deja los permisos FRESCOS de la base (no los del token). */
interface ConPermisos {
  user?: { permissions?: Record<string, boolean>; role_name?: string; roles_frescos?: string[] };
}

/**
 * Supervisar la recepción es la clave del mapa, sin el atajo de admin: anular lo que registró otra persona es un acto del
 * jefe de recepción, no de quien administra la plataforma.
 */
const quienPide = (req: ConPermisos): QuienPide => ({
  supervisa: req?.user?.permissions?.[Permission.COMMERCIAL_INVENTORY_SUPERVISAR] === true,
});

/**
 * Quién contesta si la mercancía de una orden es la misma que ya entró (`[PQ.112.23]`). El admin de la plataforma entra a todo
 * aunque su mapa no traiga las claves.
 */
const quienContesta = (req: ConPermisos): QuienContesta => {
  const p = req?.user?.permissions;
  const admin = [req?.user?.role_name, ...(req?.user?.roles_frescos ?? [])].some((r) => isPlatformAdminRole(r));
  return {
    recibe: admin || p?.[Permission.COMMERCIAL_INVENTORY_RECIBIR] === true,
    supervisa: p?.[Permission.COMMERCIAL_INVENTORY_SUPERVISAR] === true,
    decide: admin || p?.[Permission.COMPRAS_COSTO_DECIDIR] === true,
  };
};

/**
 * `[PQ.112.13]` Recibir el camión contra la OC de Kepler, escaneando (E2a, anexo R §9b), en sombra: nada mueve
 * existencia ni escribe en Kepler.
 *
 * La clave es la del Andén, `COMMERCIAL_INVENTORY_RECIBIR`: es el mismo acto —recibir lo que llegó—. Las cajas que se
 * registran aquí no piden además `ALMACEN_ETIQUETAS_CAJA`: quien recibe etiqueta lo que recibe (DR24, ambas al puesto).
 * El alcance por sucursal lo aplica el servicio.
 */
@ApiTags('commercial-receiving')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('commercial/receiving/oc')
export class RecepcionPorOcController {
  constructor(
    private readonly service: RecepcionPorOcService,
    private readonly cierre: RecepcionPorOcCierreService,
    private readonly control: RecepcionPorOcControlService,
    private readonly detenida: OrdenDetenidaService,
  ) {}

  @Get()
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({
    summary:
      '[PQ.112.23] Las órdenes de la sucursal y cuántas hay en cada estado. Sin state ni q, las que se pueden recibir. ' +
      'q busca en todos los estados: folio, vale, orden de entrada, proveedor, producto, código de barras o etiqueta de caja. Por páginas. ' +
      'different=1 con state=completada: sólo las que llegaron distintas a lo pedido.',
  })
  ocs(
    @Query('sucursal') sucursal: string, @Query('state') estado?: string, @Query('q') q?: string, @Query('offset') desde?: string,
    @Query('different') distintas?: string,
  ): Promise<OcsParaRecibirResponse> {
    return this.control.ordenes(sucursal, { estado, q, desde, distintas: distintas === '1' });
  }

  @Get('branches')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({ summary: 'Las sucursales donde quien entra puede recibir, según su alcance del área almacén.' })
  sucursales(): Promise<SucursalesParaRecibirResponse> {
    return this.service.sucursales();
  }

  @Post('notices')
  @HttpCode(200)
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({ summary: '[PQ.112.23] Llegó un camión y su orden no está: Compras recibe el aviso para hacerla. Repetir el envío no avisa dos veces.' })
  avisarCamion(@Body() body: AvisarCamionSinOrdenRequest): Promise<{ ok: true }> {
    return this.detenida.avisarCamion(body);
  }

  @Get(':folio')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({ summary: 'Una OC para recibir: sus productos con lo recibido, lo que trae el vale y lo que falta, y lo que no venía en la OC.' })
  oc(@Param('folio') folio: string, @Query('sucursal') sucursal: string): Promise<OcParaRecibirDetalle> {
    return this.service.oc(folio, sucursal);
  }

  @Get(':folio/entry')
  @RequireAnyPermission(Permission.COMMERCIAL_INVENTORY_RECIBIR, Permission.COMPRAS_COSTO_DECIDIR)
  @ApiOperation({ summary: '[PQ.112.23] Una compra completada o cancelada, para verla: sus vales, sus órdenes de entrada, quién la recibió y qué entró con su caducidad. Sin precios.' })
  entrada(@Param('folio') folio: string, @Query('sucursal') sucursal: string, @Req() req: ConPermisos): Promise<OrdenDeEntradaDetalle> {
    return this.control.entrada(folio, sucursal, quienContesta(req));
  }

  @Get(':folio/stopped')
  @RequireAnyPermission(Permission.COMMERCIAL_INVENTORY_RECIBIR, Permission.COMPRAS_COSTO_DECIDIR)
  @ApiOperation({ summary: '[PQ.112.23] Una orden que no avanza: qué la detiene, con qué órdenes entró ya lo escaneado, producto por producto, y si quien pide puede contestar.' })
  detenidaDe(@Param('folio') folio: string, @Query('sucursal') sucursal: string, @Req() req: ConPermisos): Promise<OrdenDetenidaDetalle> {
    return this.detenida.detalle(folio, sucursal, quienContesta(req));
  }

  @Post(':folio/same-goods')
  @HttpCode(200)
  @RequireAnyPermission(Permission.COMMERCIAL_INVENTORY_RECIBIR, Permission.COMPRAS_COSTO_DECIDIR)
  @ApiOperation({
    summary:
      '[PQ.112.23] ¿Es la misma mercancía que ya entró? «misma»: lo escaneado pasa a la orden con la que entró, lo repetido se anula y el cierre también. ' +
      '«aparte»: sigue su camino. De una recepción cerrada sólo contesta COMPRAS_COSTO_DECIDIR (403). No escribe en Kepler. request_key: repetirlo devuelve lo mismo.',
  })
  mercancia(@Param('folio') folio: string, @Body() body: MismaMercanciaRequest, @Req() req: ConPermisos): Promise<MismaMercanciaResponse> {
    return this.detenida.mercancia(folio, body, quienContesta(req));
  }

  @Post(':folio/later')
  @HttpCode(200)
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({ summary: '[PQ.112.23] Lo que falta de esta orden viene otro día: sigue abierta y queda escrito quién lo dijo.' })
  vieneDespues(@Param('folio') folio: string, @Body() body: VieneDespuesRequest): Promise<{ ok: true }> {
    return this.detenida.vieneDespues(folio, body);
  }

  @Get(':folio/document')
  @RequireAnyPermission(Permission.COMMERCIAL_INVENTORY_RECIBIR, Permission.COMPRAS_COSTO_DECIDIR)
  @ApiOperation({ summary: '[PQ.112.23] Un documento de la compra (kind: compra, vale o entrada) con sus renglones, sin precios.' })
  documento(
    @Param('folio') folio: string, @Query('sucursal') sucursal: string, @Query('kind') clase: string, @Query('document') documento: string, @Req() req: ConPermisos,
  ): Promise<DocumentoDeLaCompra> {
    return this.control.documento(folio, sucursal, clase, documento, quienContesta(req));
  }

  @Get(':folio/read')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({ summary: 'Qué es un código escaneado dentro de esta OC: producto, ambiguo, desconocido o número de caja ya etiquetada.' })
  leer(@Param('folio') folio: string, @Query('sucursal') sucursal: string, @Query('codigo') codigo: string): Promise<LecturaEnLaOc> {
    return this.service.leer(folio, sucursal, codigo);
  }

  @Get(':folio/readings')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({ summary: '[PQ.112.23] Los códigos de los productos de esta OC y de su vale, con lo que contestaría read: para seguir escaneando sin señal.' })
  lecturas(@Param('folio') folio: string, @Query('sucursal') sucursal: string): Promise<LecturasDeLaOcResponse> {
    return this.service.lecturas(folio, sucursal);
  }

  @Get(':folio/product')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({ summary: 'Un producto de esta OC por su clave, para recibir el que no trae código de barras. Sin la cantidad pedida.' })
  producto(@Param('folio') folio: string, @Query('sucursal') sucursal: string, @Query('sku') sku: string): Promise<LecturaEnLaOc> {
    return this.service.producto(folio, sucursal, sku);
  }

  @Get(':folio/received')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({
    summary: 'Lo recibido de la OC renglón por renglón (quién, cuándo, cajas vigentes, si quien pide puede anularlo) y quién está recibiendo ahora. Con tope.',
  })
  recibido(@Param('folio') folio: string, @Query('sucursal') sucursal: string, @Req() req: ConPermisos): Promise<LoRecibidoEnLaOcResponse> {
    return this.service.recibido(folio, sucursal, quienPide(req));
  }

  @Get(':folio/closing')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({
    summary: '[PQ.112.6] Antes de cerrar: lo recibido por producto en unidad base contra el vale de Kepler (del ODS), las diferencias renglón por renglón y si la Suite escribirá la orden de entrada.',
  })
  vistaDelCierre(@Param('folio') folio: string, @Query('sucursal') sucursal: string): Promise<CierreDeLaOcResponse> {
    return this.cierre.vista(folio, sucursal);
  }

  @Post(':folio/close')
  @HttpCode(200)
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({
    summary:
      '[PQ.112.6] Cierra la recepción de la OC: congela lo recibido y encola la orden de entrada X-A-40. Con diferencias contra el vale pide confirmo_diferencias (409). ' +
      'Repetirlo devuelve el mismo cierre. Después ya no se registra ni se anula nada de esa OC. ' +
      'faltantes dice qué pasa con lo que falta: sin_etiqueta (se recibe lo del vale) o no_llegaron (Compras recibe el aviso).',
  })
  cerrar(@Param('folio') folio: string, @Body() body: CerrarRecepcionRequest): Promise<CierreDeLaOcResponse> {
    return this.cierre.cerrar(folio, body);
  }

  @Post(':folio/links')
  @HttpCode(200)
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({ summary: 'Liga un código que Kepler no conoce a un producto de la OC; queda pendiente de Compras. Repetirla no duplica.' })
  ligar(@Param('folio') folio: string, @Body() body: LigarCodigoRequest): Promise<LecturaEnLaOc> {
    return this.service.ligar(folio, body);
  }

  @Post(':folio/received')
  @HttpCode(200)
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({
    summary:
      'Lo recibido de UN producto y sus cajas (cada una con su caducidad y su número) en un solo acto. ' +
      'request_key: repetir el mismo envío devuelve lo mismo (repetido=true), no crea otro.',
  })
  registrar(@Param('folio') folio: string, @Body() body: RegistrarRecibidoRequest): Promise<RegistrarRecibidoResponse> {
    return this.service.registrar(folio, body);
  }

  @Post('received/:id/labels')
  @HttpCode(200)
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({ summary: 'Las etiquetas de lo recibido de un producto, otra vez, a la PC de quien lo pide (y en la respuesta). Sólo cajas vigentes; deja el evento «reimpresa».' })
  etiquetas(@Param('id') id: string, @Body() body: EtiquetasDeLoRecibidoRequest): Promise<EtiquetasDeLoRecibidoResponse> {
    return this.service.etiquetasDeLoRecibido(id, body?.request_key);
  }

  @Post('received/:id/expiry')
  @HttpCode(200)
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({
    summary:
      'Corrige la fecha de las cajas vigentes de un producto recibido que dicen «de» y devuelve sus etiquetas nuevas (también a la PC de quien lo pide). ' +
      'Lo de otra persona sólo con COMMERCIAL_INVENTORY_SUPERVISAR (403); con la recepción cerrada, 409.',
  })
  corregirFecha(
    @Param('id') id: string, @Body() body: CorregirFechaDeLoRecibidoRequest, @Req() req: ConPermisos,
  ): Promise<EtiquetasDeLoRecibidoResponse> {
    return this.service.corregirFecha(id, body, quienPide(req));
  }

  @Post('received/:id/void')
  @HttpCode(200)
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({
    summary: 'Anula lo recibido de un producto y sus cajas vigentes, con motivo. Lo de otra persona sólo con COMMERCIAL_INVENTORY_SUPERVISAR (403). No borra; la segunda vez no hace nada.',
  })
  anular(@Param('id') id: string, @Body() body: { motivo?: string | null }, @Req() req: ConPermisos): Promise<RecibidoRegistrado> {
    return this.service.anular(id, body?.motivo, quienPide(req));
  }
}
