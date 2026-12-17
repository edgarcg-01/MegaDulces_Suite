import { Body, Controller, Get, HttpCode, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequirePermissions, RolesGuard } from '@megadulces/platform-core';
import type {
  AbrirCargaRequest,
  CargaAbierta,
  CargaRequest,
  CargasPorRecibirResponse,
  CerrarCargaRequest,
  CierreDeCarga,
  ConteoDeCarga,
  DeshacerEnCargaRequest,
  EmbarquesPorRecibirResponse,
  LecturaEnCarga,
  LeerEnCargaRequest,
  RecontarEnCargaRequest,
  ResultadoDeCarga,
} from '@megadulces/contracts';
import { ReceivingLoadService } from './receiving-load.service';

/**
 * `[PQ.190]` La carga de traspaso en el Andén (anexo T §10.9): contar juntos, y a ciegas, todos los embarques que llegaron
 * de un origen. La clave es la del Andén, `COMMERCIAL_INVENTORY_RECIBIR`: es el mismo acto. El alcance por sucursal lo
 * aplica el servicio. Todo lo que nombra la carga va por POST: sus vales no caben en la dirección.
 */
@ApiTags('commercial-receiving')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('commercial/receiving/loads')
export class ReceivingLoadController {
  constructor(private readonly service: ReceivingLoadService) {}

  @Get()
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({ summary: 'Las cargas de traspaso que esperan recibirse en una sucursal, la más vieja primero. Sólo de dónde vienen y desde cuándo: nada de lo que traen.' })
  pendientes(@Query('sucursal') sucursal: string): Promise<CargasPorRecibirResponse> {
    return this.service.pendientes(sucursal);
  }

  @Get('shipments')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({ summary: 'Los embarques de un origen que esperan recibirse, para elegir cuáles vienen en el camión. Folio y día: nada de lo que traen.' })
  embarquesPorRecibir(@Query('sucursal') sucursal: string, @Query('origin') origin: string): Promise<EmbarquesPorRecibirResponse> {
    return this.service.embarquesPorRecibir(sucursal, origin);
  }

  @Post('open')
  @HttpCode(200)
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({ summary: 'Abre la carga: un vale por embarque que viene en el camión (shipments; sin la lista, todos los pendientes de ese origen), todos o ninguno. Repetirlo da los mismos.' })
  abrir(@Body() body: AbrirCargaRequest): Promise<CargaAbierta> {
    return this.service.abrir(body);
  }

  @Post('counted')
  @HttpCode(200)
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({ summary: 'Lo contado hasta ahora, por producto, sin lo esperado.' })
  contado(@Body() body: CargaRequest): Promise<ConteoDeCarga> {
    return this.service.contado(body);
  }

  @Post('scan')
  @HttpCode(200)
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({
    summary:
      'Una lectura de la carga, con cuántas iguales son. Contesta qué es y cuánto suma, nunca cuánto venía. ' +
      'client_uuid: repetir la misma no suma otra vez (repeated=true). Sin sumar: 404 codigo_desconocido, 409 codigo_ambiguo, 409 contar_a_mano.',
  })
  leer(@Body() body: LeerEnCargaRequest): Promise<LecturaEnCarga> {
    return this.service.leer(body);
  }

  @Post('undo')
  @HttpCode(200)
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({ summary: 'Deshace una lectura entera. Queda marcada con quién y cuándo, no se borra. Repetirlo no falla (repeated=true).' })
  deshacer(@Body() body: DeshacerEnCargaRequest): Promise<LecturaEnCarga> {
    return this.service.deshacer(body);
  }

  @Post('recount')
  @HttpCode(200)
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({ summary: 'Pone en cero lo contado de un producto para contarlo otra vez.' })
  recontar(@Body() body: RecontarEnCargaRequest): Promise<ConteoDeCarga> {
    return this.service.recontar(body);
  }

  @Post('finish')
  @HttpCode(200)
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({ summary: '«Terminé de contar»: pone cada caja en su embarque y destapa las diferencias, los embarques que no llegaron y la revisión con que se cierra. La primera vez queda escrito quién y cuándo.' })
  terminar(@Body() body: CargaRequest): Promise<ResultadoDeCarga> {
    return this.service.terminar(body);
  }

  @Post('close')
  @HttpCode(200)
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECIBIR)
  @ApiOperation({ summary: 'Cierra los vales que llegaron, uno por uno, y dice cuáles no y por qué, cuántos faltantes quedaron reclamados y qué no entró a la existencia. 409 conteo_cambio si alguien contó después de ver las diferencias.' })
  cerrar(@Body() body: CerrarCargaRequest): Promise<CierreDeCarga> {
    return this.service.cerrar(body);
  }
}
