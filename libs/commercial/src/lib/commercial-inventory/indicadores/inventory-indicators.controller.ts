import { BadRequestException, Controller, Get, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequirePermissions, RolesGuard, TenantKnexService } from '@megadulces/platform-core';
import type { IndicadoresDelInventario, RastroDelRenglon } from '@megadulces/contracts';
import { NoContadorDelFolioGuard } from '../no-contador-del-folio.guard';
import { leerIndicadores } from './indicadores.lectura';
import { calcularIndicadores, HORAS_OBJETIVO_POR_DEFECTO } from './indicadores';
import { leerRastro } from './rastro.lectura';

/**
 * `[ICR.Z.A3]` **Indicadores del inventario** (etapa 8 del plan del cuadre a cero) y el reporte
 * final del folio: exactitud contra la línea base, cobertura, pasan a cero, diferencia neta y bruta
 * a costo sin IVA, cambio entre vueltas, ritmo, tiempo por ubicación, intervenciones y cuadrilla.
 *
 * Gate `COMMERCIAL_INVENTORY_SUPERVISAR` (supervisor y dirección: ya repartido, el mismo de
 * `:id/items`), más `NoContadorDelFolioGuard`: quien CUENTA este folio no ve el teórico ni sus
 * diferencias (`[ICR.M27]`). Sólo lectura.
 *
 * `GET :id/items/:itemId/trail` = el rastro de un renglón (mismo gate).
 *
 * `?horas=N` = horas en que se quiere terminar una vuelta (cuadrilla recomendada); 8 por defecto.
 */
@ApiTags('commercial-inventory-indicators')
@ApiBearerAuth()
@UseGuards(RolesGuard, NoContadorDelFolioGuard)
@Controller('commercial/inventory/counts')
export class InventoryIndicatorsController {
  constructor(private readonly tk: TenantKnexService) {}

  @Get(':id/indicators')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({
    summary:
      'Indicadores y reporte final del folio. Cada cifra trae su universo; lo que no se pudo medir sale medido:false, nunca 0.',
  })
  async indicators(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query('horas') horasCrudo?: string,
  ): Promise<IndicadoresDelInventario> {
    const horas = horasCrudo == null || horasCrudo === '' ? HORAS_OBJETIVO_POR_DEFECTO : Number(horasCrudo);
    if (!Number.isFinite(horas) || horas < 0.5 || horas > 24)
      throw new BadRequestException('horas debe ser un número entre 0.5 y 24 (horas para terminar una vuelta).');
    const entrada = await this.tk.run((knex) => leerIndicadores(knex, id));
    return calcularIndicadores(entrada, { horas_objetivo: horas });
  }

  /**
   * «De dónde viene» la diferencia de UN renglón: libro al corte, vueltas (cantidad, quién, dónde),
   * recuento, fijado a mano, documentos de Kepler alrededor del corte y tránsito, venta desde el
   * último conteo, y qué se hace. Lo usa el reporte y, antes de cerrar, la conciliación.
   */
  @Get(':id/items/:itemId/trail')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Rastro de un renglón del folio: de dónde viene su diferencia y qué se hace con ella. Sólo lectura.' })
  async trail(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('itemId', new ParseUUIDPipe()) itemId: string,
  ): Promise<RastroDelRenglon> {
    return this.tk.run((knex) => leerRastro(knex, id, itemId));
  }
}
