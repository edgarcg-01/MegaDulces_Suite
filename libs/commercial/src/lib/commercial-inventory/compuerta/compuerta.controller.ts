import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequireAnyPermission, RequirePermissions, RolesGuard, SinGodMode } from '@megadulces/platform-core';
import { NoContadorDelFolioGuard } from '../no-contador-del-folio.guard';
import {
  InventoryGateService,
  type CompuertaDelFolio,
  type DetalleDeAnaquel,
  type ZonasDelFolio,
  type DeclararFueraDto,
  type FirmaDeActaRespuesta,
  type GuardarMuestraDto,
  type MuestraPropuesta,
  type RegistrarRecuentoDto,
} from './compuerta.service';

/**
 * ⭐⭐ `[ICR.Z1.6]` La compuerta del cuadre a cero y el acta de cobertura.
 *
 * Todo pide `SUPERVISAR` y, en el servicio, ser el **supervisor asignado al folio**. El guard de la
 * ceguera va en la clase y NINGUNA ruta lleva `@ContadorPuede()`: quien cuenta el folio no ve la
 * compuerta (dice qué productos pasan a cero, y eso es teórico disfrazado).
 */
@SinGodMode()
@ApiTags('commercial-inventory-gate')
@ApiBearerAuth()
@UseGuards(RolesGuard, NoContadorDelFolioGuard)
@Controller('commercial/inventory/counts')
export class InventoryGateController {
  constructor(private readonly service: InventoryGateService) {}

  @Get(':id/gate')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({
    summary:
      'Compuerta del cuadre a cero: las 5 condiciones evaluadas en el servidor AHORA, con sus listas (pasan a cero con dónde buscar y quién NO debe recontar, faltó en una ubicación, sobrantes). Sólo el supervisor del folio. ICR.Z1.6 / ICR.UI.3',
  })
  gate(@Param('id') id: string, @Query('limite') limite?: string): Promise<CompuertaDelFolio> {
    return this.service.gate(id, limite ? Number(limite) : 25);
  }

  @Post(':id/gate/sign')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Firmar el acta de cobertura con la sesión de quien firma; sólo con la compuerta verde en ese instante (409 si no). ICR.UI.1' })
  sign(@Param('id') id: string): Promise<FirmaDeActaRespuesta> {
    return this.service.sign(id);
  }

  @Post(':id/gate/recounts')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Registrar un recuento dirigido o la revisión de un sobrante (quién recontó, dónde y con qué resultado)' })
  recount(@Param('id') id: string, @Body() body: RegistrarRecuentoDto): Promise<{ ok: true; id: string }> {
    return this.service.registrarRecuento(id, body);
  }

  @Post(':id/gate/out-of-route')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Declarar tránsito, camionetas de ruta o mercancía de terceros (aunque sea «no hay»)' })
  outOfRoute(@Param('id') id: string, @Body() body: DeclararFueraDto): Promise<{ ok: true }> {
    return this.service.declararFuera(id, body);
  }

  @Get(':id/gate/sample')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'La muestra en dos sentidos de una zona (20 renglones, ciega). ICR.Z1.5' })
  sample(@Param('id') id: string, @Query('zona') zona: string): Promise<MuestraPropuesta> {
    return this.service.proponerMuestra(id, zona);
  }

  @Post(':id/gate/sample')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Guardar lo que se vio en la muestra; si coincide lo calcula el servidor. ICR.Z1.5' })
  saveSample(@Param('id') id: string, @Body() body: GuardarMuestraDto): Promise<MuestraPropuesta> {
    return this.service.guardarMuestra(id, body);
  }

  @Get(':id/gate/rack/:aisleId')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Detalle de un anaquel por vuelta: quién, cuándo, capturas, lo capturado y lo que el mapa pone ahí sin capturar. Cantidades SÓLO con la vuelta cerrada. aisleId = sin-rack para el montón.' })
  rack(@Param('id') id: string, @Param('aisleId') aisleId: string): Promise<DetalleDeAnaquel> {
    return this.service.rackDetail(id, aisleId);
  }

  /** La zona de cada supervisor la reparte el capitán desde «Asignar» (por eso también ASIGNAR). */
  @Get(':id/supervisor-zones')
  @RequireAnyPermission(Permission.COMMERCIAL_INVENTORY_SUPERVISAR, Permission.COMMERCIAL_INVENTORY_ASIGNAR)
  @ApiOperation({ summary: 'Zonas del mapa y la zona de cada supervisor del folio' })
  zones(@Param('id') id: string): Promise<ZonasDelFolio> {
    return this.service.listarZonas(id);
  }

  @Post(':id/supervisor-zones')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_ASIGNAR)
  @ApiOperation({ summary: 'Reemplazar las zonas de un supervisor del folio (body: {user_id, zonas})' })
  setZones(@Param('id') id: string, @Body() body: { user_id: string; zonas: string[] }): Promise<ZonasDelFolio> {
    return this.service.asignarZonas(id, body);
  }
}
