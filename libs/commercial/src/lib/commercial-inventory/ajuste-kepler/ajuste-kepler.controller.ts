import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequirePermissions, RolesGuard, SinGodMode } from '@megadulces/platform-core';
import type {
  AjusteAcuseDto,
  AjusteComplementoDto,
  AjusteComplementoRespuesta,
  AjusteContraajusteDto,
  AjusteExportarRespuesta,
  AjusteGenerarRespuesta,
  AjusteLote,
  AjusteResumen,
  KeplerInventarioResultado,
} from '@megadulces/contracts';
import { NoContadorDelFolioGuard } from '../no-contador-del-folio.guard';
import { AjusteKeplerService } from './ajuste-kepler.service';

/**
 * `[ICR.Z1.9]` `[ICR.Z7]` — **Ajuste y exportación** de un inventario total (etapa 7).
 *
 * Mismo prefijo que el folio (`commercial/inventory/counts/:id/...`) y la misma ceguera por omisión
 * (`NoContadorDelFolioGuard` en la clase): ninguna ruta de acá es trabajo de contador, porque todas
 * revelan la foto y la diferencia.
 *  · Leer: `SUPERVISAR`. · Generar, exportar, acusar, contraajustar, escribir: `RECONCILIAR`.
 */
@SinGodMode()
@ApiTags('commercial-inventory-adjustment')
@ApiBearerAuth()
@UseGuards(RolesGuard, NoContadorDelFolioGuard)
@Controller('commercial/inventory/counts')
export class AjusteKeplerController {
  constructor(private readonly service: AjusteKeplerService) {}

  @Get(':id/ajuste-kepler')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Resumen del ajuste contra la foto del corte: lotes N-A-30/N-D-30, neto y bruto a costo sin IVA, acuses y qué falta.' })
  resumen(@Param('id') id: string): Promise<AjusteResumen> {
    return this.service.resumen(id);
  }

  @Post(':id/ajuste-kepler/generar')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECONCILIAR)
  @ApiOperation({ summary: 'Genera los lotes del ajuste (idempotente). Un lote ya exportado no se toca: se contraajusta.' })
  generar(@Param('id') id: string, @Body() body: { releer_libro?: boolean }): Promise<AjusteGenerarRespuesta> {
    return this.service.generar(id, { releer_libro: body?.releer_libro === true });
  }

  @Post(':id/ajuste-kepler/complemento')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECONCILIAR)
  @ApiOperation({ summary: '13+13 cerrado: el complemento «todo a lo contado» (N-A-30/N-D-30 al corte) de lo que el cierre dejó como Kepler. `simular: true` no escribe.' })
  complemento(@Param('id') id: string, @Body() body: AjusteComplementoDto): Promise<AjusteComplementoRespuesta> {
    return this.service.complemento(id, { simular: body?.simular === true });
  }

  @Post(':id/ajuste-kepler/lotes/:loteId/exportar')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECONCILIAR)
  @ApiOperation({ summary: 'Exporta el lote a CSV para captura manual en Kepler. Una sola vez; `copia: true` devuelve la copia marcada.' })
  exportar(@Param('id') id: string, @Param('loteId') loteId: string, @Body() body: { copia?: boolean }): Promise<AjusteExportarRespuesta> {
    return this.service.exportar(id, loteId, { copia: body?.copia === true });
  }

  @Post(':id/ajuste-kepler/lotes/:loteId/acuse')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECONCILIAR)
  @ApiOperation({ summary: 'Acuse: el folio con que Kepler registró el documento y quién lo capturó (un tercero).' })
  acusar(@Param('id') id: string, @Param('loteId') loteId: string, @Body() body: AjusteAcuseDto): Promise<AjusteLote> {
    return this.service.acusar(id, loteId, body);
  }

  @Post(':id/ajuste-kepler/lotes/:loteId/contraajuste')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECONCILIAR)
  @ApiOperation({ summary: 'Contraajuste ligado de un lote que ya salió (documento contrario, mismos renglones, con motivo).' })
  contraajustar(@Param('id') id: string, @Param('loteId') loteId: string, @Body() body: AjusteContraajusteDto): Promise<AjusteLote> {
    return this.service.contraajustar(id, loteId, body);
  }

  @Post(':id/ajuste-kepler/escribir-en-kepler')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_RECONCILIAR)
  @ApiOperation({ summary: 'Escritor directo a Kepler (N-A-45 + N-A-30 + N-D-30). APAGADO: interruptor por sucursal + variable de entorno.' })
  escribir(@Param('id') id: string): Promise<{ resultado: KeplerInventarioResultado; resumen: AjusteResumen }> {
    return this.service.escribirEnKepler(id);
  }
}
