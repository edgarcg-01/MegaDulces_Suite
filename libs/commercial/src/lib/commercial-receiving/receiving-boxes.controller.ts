import { Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequirePermissions, RolesGuard } from '@megadulces/platform-core';
import type {
  AnularCajaRequest,
  BuscarProductoParaCajaResponse,
  CajasDelDiaResponse,
  CajaConEtiquetaResponse,
  CorregirCaducidadRequest,
  RegistrarCajasRequest,
  RegistrarCajasResponse,
} from '@megadulces/contracts';
import { ReceivingBoxesService } from './receiving-boxes.service';

/**
 * `[PQ.112.12]` La caja tiene número: registrar las cajas de un producto y actuar sobre una caja por su número.
 *
 * Misma clave que las etiquetas de caja de RE.ETQ, `ALMACEN_ETIQUETAS_CAJA` (ya repartida en prod): es el mismo acto
 * —etiquetar la caja que llegó— con otra etiqueta. El alcance por sucursal lo aplica el servicio.
 */
@ApiTags('commercial-receiving')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('commercial/receiving/boxes')
export class ReceivingBoxesController {
  constructor(private readonly service: ReceivingBoxesService) {}

  @Post()
  @HttpCode(200)
  @RequirePermissions(Permission.ALMACEN_ETIQUETAS_CAJA)
  @ApiOperation({
    summary:
      'Da número a las cajas de UN producto (una caducidad por caja) y devuelve sus etiquetas y el rollo que va puesto. ' +
      'request_key: repetir el mismo envío devuelve las mismas cajas (repetido=true), no crea otras.',
  })
  registrar(@Body() body: RegistrarCajasRequest): Promise<RegistrarCajasResponse> {
    return this.service.registrar(body);
  }

  @Get()
  @RequirePermissions(Permission.ALMACEN_ETIQUETAS_CAJA)
  @ApiOperation({ summary: 'Las cajas etiquetadas un día en la sucursal (hoy por omisión), lo más reciente primero, con total y tope.' })
  delDia(@Query('sucursal') sucursal: string, @Query('dia') dia?: string): Promise<CajasDelDiaResponse> {
    return this.service.cajasDelDia(sucursal, dia);
  }

  @Get('products')
  @RequirePermissions(Permission.ALMACEN_ETIQUETAS_CAJA)
  @ApiOperation({
    summary: 'El producto de un código escaneado, un SKU o parte del nombre, en la ficha de la sucursal, con su caja (o por qué no tiene).',
  })
  productos(@Query('sucursal') sucursal: string, @Query('q') q: string): Promise<BuscarProductoParaCajaResponse> {
    return this.service.buscarProducto(sucursal, q);
  }

  @Get('roll')
  @RequirePermissions(Permission.ALMACEN_ETIQUETAS_CAJA)
  @ApiOperation({ summary: 'El rollo que tiene que estar puesto hoy: el color del mes de llegada vigente (DR23), o null si no hay regla.' })
  rollo(): Promise<{ dia: string; mes: string; color: string | null; hex: string | null }> {
    return this.service.rolloDeHoy();
  }

  @Get(':numero')
  @RequirePermissions(Permission.ALMACEN_ETIQUETAS_CAJA)
  @ApiOperation({ summary: 'La caja de una etiqueta, por su número de 10 dígitos, con su etiqueta.' })
  caja(@Param('numero') numero: string): Promise<CajaConEtiquetaResponse> {
    return this.service.caja(numero);
  }

  @Post(':numero/reprint')
  @HttpCode(200)
  @RequirePermissions(Permission.ALMACEN_ETIQUETAS_CAJA)
  @ApiOperation({ summary: 'La misma etiqueta otra vez (queda el evento «reimpresa»). Una caja anulada no se reimprime.' })
  reimprimir(@Param('numero') numero: string): Promise<CajaConEtiquetaResponse> {
    return this.service.reimprimir(numero);
  }

  @Post(':numero/expiry')
  @HttpCode(200)
  @RequirePermissions(Permission.ALMACEN_ETIQUETAS_CAJA)
  @ApiOperation({ summary: 'Corrige la caducidad de la caja (con motivo; queda antes y después) y devuelve la etiqueta nueva.' })
  corregirCaducidad(@Param('numero') numero: string, @Body() body: CorregirCaducidadRequest): Promise<CajaConEtiquetaResponse> {
    return this.service.corregirCaducidad(numero, body);
  }

  @Post(':numero/void')
  @HttpCode(200)
  @RequirePermissions(Permission.ALMACEN_ETIQUETAS_CAJA)
  @ApiOperation({ summary: 'Anula la caja (con motivo). No se borra. Anular dos veces no hace nada la segunda.' })
  anular(@Param('numero') numero: string, @Body() body: AnularCajaRequest): Promise<CajaConEtiquetaResponse> {
    return this.service.anular(numero, body);
  }
}
