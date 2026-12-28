import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequirePermissions, RolesGuard, SinGodMode } from '@megadulces/platform-core';
import { NoContadorDelFolioGuard, SupervisorDelFolioPuede } from '../no-contador-del-folio.guard';
import { InventorySinNombreService } from './sin-nombre.service';
import type { CandidatoDeNombre, CodigosCruzados, NombrePuesto, SinNombreDelFolio, SugerenciaDeNombre } from './sin-nombre';

/**
 * ⭐⭐ `[ICR.Z1.17]` Los productos sin nombre del folio (para el supervisor) y los códigos cruzados
 * (para el informe final). `SUPERVISAR` + supervisor asignado o capitán (en el servicio); la zona
 * del supervisor se respeta. Mismo guard de ceguera que las lecturas del supervisor: quien cuenta
 * el folio no entra aquí.
 *
 * `[ICR.8E.37]` El supervisor de un 13+13 SÍ entra a las cinco primeras: enseñan qué se escaneó, dónde y quién, sin teórico
 * ni existencia. Sin la marca recibía 403 en su propio panel: el 2026-12-27 se le negó en 98 de 98 intentos y los códigos
 * sin nombre llegaron al cierre. `codigos-cruzados` es del informe final y se queda cerrada.
 */
@SinGodMode()
@ApiTags('commercial-inventory-supervisor')
@ApiBearerAuth()
@UseGuards(RolesGuard, NoContadorDelFolioGuard)
@Controller('commercial/inventory/counts')
export class InventorySinNombreController {
  constructor(private readonly service: InventorySinNombreService) {}

  @Get(':id/sin-nombre')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @SupervisorDelFolioPuede()
  @ApiOperation({ summary: 'Escaneos con código desconocido que nadie ha identificado, de TODO el folio (filtrados a la zona de quien pide). ICR.Z1.17' })
  pendientes(@Param('id') id: string): Promise<SinNombreDelFolio> {
    return this.service.pendientes(id);
  }

  @Get(':id/sin-nombre/buscar')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @SupervisorDelFolioPuede()
  @ApiOperation({ summary: 'Busca por nombre entre los productos del folio (la búsqueda de ICR.M49). ICR.Z1.17' })
  buscar(@Param('id') id: string, @Query('q') q: string): Promise<CandidatoDeNombre[]> {
    return this.service.buscar(id, q);
  }

  @Get(':id/sin-nombre/:pendienteId/sugerencias')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @SupervisorDelFolioPuede()
  @ApiOperation({ summary: 'Hasta 5 productos sugeridos para un escaneo sin nombre: los del mapa en ese nivel sin captura y los de la misma marca (prefijo GS1). Sólo lectura. ICR.Z1.31' })
  sugerencias(@Param('id') id: string, @Param('pendienteId') pendienteId: string): Promise<SugerenciaDeNombre[]> {
    return this.service.sugerencias(id, pendienteId);
  }

  @Post(':id/sin-nombre/:pendienteId/nombre')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @SupervisorDelFolioPuede()
  @ApiOperation({ summary: 'Ponerle nombre: el escaneo entra al folio a nombre de quien contó; queda quién le puso nombre. ICR.Z1.17' })
  ponerNombre(
    @Param('id') id: string,
    @Param('pendienteId') pendienteId: string,
    @Body() body: { product_id?: string; unit?: string },
  ): Promise<NombrePuesto> {
    return this.service.ponerNombre(id, pendienteId, body);
  }

  @Post(':id/sin-nombre/:pendienteId/descartar')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @SupervisorDelFolioPuede()
  @ApiOperation({ summary: 'Descartar una captura que no debe entrar, con motivo. Queda guardada con quién y por qué. ICR.8E.1' })
  descartar(@Param('id') id: string, @Param('pendienteId') pendienteId: string, @Body() body: { motivo?: string }): Promise<{ ok: true; mensaje: string }> {
    return this.service.descartar(id, pendienteId, body?.motivo);
  }

  @Get(':id/codigos-cruzados')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Códigos escaneados que el catálogo reconoce como OTRO producto del anotado, y códigos sin ficha a los que se les puso nombre. Para el informe final. ICR.Z1.17' })
  codigosCruzados(@Param('id') id: string): Promise<CodigosCruzados> {
    return this.service.codigosCruzados(id);
  }
}
