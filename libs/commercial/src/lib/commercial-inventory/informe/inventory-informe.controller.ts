import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequirePermissions, RolesGuard, SinGodMode } from '@megadulces/platform-core';
import type { FirmarInformeDto, Hallazgo, HallazgoDto, InformeDelInventario, NuevaVersionDto } from '@megadulces/contracts';
import { NoContadorDelFolioGuard } from '../no-contador-del-folio.guard';
import { InventoryInformeService } from './informe.service';

/**
 * `[ICR.Z.K]` **Informe final del inventario físico total** (secciones 0–9 y anexos), sus hallazgos,
 * su versión y sus firmas.
 *
 * Gate `COMMERCIAL_INVENTORY_SUPERVISAR` (ya repartido: supervisor, capitán y dirección; el mismo de
 * `:id/indicators`) y `NoContadorDelFolioGuard`: quien CUENTA este folio no ve el libro ni sus
 * diferencias. `@SinGodMode`: una firma la pone una persona, nunca el modo dios.
 */
@SinGodMode()
@ApiTags('commercial-inventory-informe')
@ApiBearerAuth()
@UseGuards(RolesGuard, NoContadorDelFolioGuard)
@Controller('commercial/inventory/counts')
export class InventoryInformeController {
  constructor(private readonly service: InventoryInformeService) {}

  @Get(':id/informe')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Informe final del folio (0–9 y anexos). Cada cifra con su universo; lo no medido sale medido:false. Firmado = lo que se firmó.' })
  informe(@Param('id', new ParseUUIDPipe()) id: string): Promise<InformeDelInventario> {
    return this.service.informe(id);
  }

  @Post(':id/informe/hallazgos')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Registra un hallazgo con su plan de acción. 409 INFORME_FIRMADO si la última versión está firmada.' })
  crearHallazgo(@Param('id', new ParseUUIDPipe()) id: string, @Body() body: HallazgoDto): Promise<Hallazgo> {
    return this.service.crearHallazgo(id, body);
  }

  @Patch(':id/informe/hallazgos/:hallazgoId')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Cambia un hallazgo (dueño, fecha, estado…). 409 INFORME_FIRMADO si la última versión está firmada.' })
  editarHallazgo(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('hallazgoId', new ParseUUIDPipe()) hallazgoId: string,
    @Body() body: HallazgoDto,
  ): Promise<Hallazgo> {
    return this.service.editarHallazgo(id, hallazgoId, body);
  }

  @Post(':id/informe/firmas')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Firma la versión vigente con un papel. La primera firma congela el contenido.' })
  firmar(@Param('id', new ParseUUIDPipe()) id: string, @Body() body: FirmarInformeDto): Promise<InformeDelInventario> {
    return this.service.firmar(id, body);
  }

  @Post(':id/informe/versiones')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Abre la versión siguiente de un informe firmado, diciendo qué cambia.' })
  nuevaVersion(@Param('id', new ParseUUIDPipe()) id: string, @Body() body: NuevaVersionDto): Promise<InformeDelInventario> {
    return this.service.nuevaVersion(id, body);
  }
}
