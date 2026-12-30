import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequirePermissions, RolesGuard } from '@megadulces/platform-core';
import type {
  CerrarRecepcionRequest,
  CierreDeLaOcResponse,
  CorregirFechaDeLoRecibidoRequest,
  LecturaEnLaOc,
  LigarCodigoRequest,
  LoRecibidoEnLaOcResponse,
  OcParaRecibirDetalle,
  OcsParaRecibirResponse,
  SucursalesParaRecibirResponse,
  EtiquetasDeLoRecibidoRequest,
  EtiquetasDeLoRecibidoResponse,
  RecibidoRegistrado,
  RegistrarRecibidoRequest,
  RegistrarRecibidoResponse,
} from '@megadulces/contracts';
import { RecepcionPorOcCierreService } from './recepcion-por-oc.cierre.service';
import { RecepcionPorOcService, type QuienPide } from './recepcion-por-oc.service';

/** El request ya pasó por el RolesGuard, que deja los permisos FRESCOS de la base (no los del token). */
interface ConPermisos {
  user?: { permissions?: Record<string, boolean> };
}

/**
 * Supervisar la recepción es la clave del mapa, sin el atajo de admin: anular lo que registró otra persona es un acto del
 * jefe de recepción, no de quien administra la plataforma.
 */
const quienPide = (req: ConPermisos): QuienPide => ({
  supervisa: req?.user?.permissions?.[Permission.COMMERCIAL_INVENTORY_SUPERVISAR] === true,
});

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
  ) {}

  @Get()
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({ summary: 'Las OC abiertas de la sucursal, la más reciente primero, con cuántos productos traen y cuántos ya se recibieron. Con tope.' })
  ocs(@Query('sucursal') sucursal: string): Promise<OcsParaRecibirResponse> {
    return this.service.ocs(sucursal);
  }

  @Get('branches')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({ summary: 'Las sucursales donde quien entra puede recibir, según su alcance del área almacén.' })
  sucursales(): Promise<SucursalesParaRecibirResponse> {
    return this.service.sucursales();
  }

  @Get(':folio')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({ summary: 'Una OC para recibir: sus productos con lo recibido, lo que trae el vale y lo que falta, y lo que no venía en la OC.' })
  oc(@Param('folio') folio: string, @Query('sucursal') sucursal: string): Promise<OcParaRecibirDetalle> {
    return this.service.oc(folio, sucursal);
  }

  @Get(':folio/read')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({ summary: 'Qué es un código escaneado dentro de esta OC: producto, ambiguo, desconocido o número de caja ya etiquetada.' })
  leer(@Param('folio') folio: string, @Query('sucursal') sucursal: string, @Query('codigo') codigo: string): Promise<LecturaEnLaOc> {
    return this.service.leer(folio, sucursal, codigo);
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
      'Repetirlo devuelve el mismo cierre. Después ya no se registra ni se anula nada de esa OC.',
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
