import { BadRequestException, Controller, Get, Injectable, Logger, NotFoundException, Param, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequirePermissions, RolesGuard, SinGodMode, TenantKnexService } from '@megadulces/platform-core';
import type { Knex } from 'knex';
import type { CodigoSinProducto, PreparacionDeSucursal, ProductoSinLugar } from '@megadulces/contracts';
import { puntosDePreparacion } from './preparacion';
import { leerCodigosSinProducto, leerPreparacion, leerSinLugar, type AlmacenARevisar } from './preparacion.sql';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `[ICR.8E.24]` La revisión del día anterior. Sólo lee: nada de aquí abre, enciende ni corrige. */
@Injectable()
export class InventoryPreparationService {
  private readonly logger = new Logger(InventoryPreparationService.name);
  constructor(private readonly tk: TenantKnexService) {}

  private async run<T>(warehouseId: string, fn: (t: Knex.Transaction, w: AlmacenARevisar) => Promise<T>): Promise<T> {
    if (!UUID.test(warehouseId ?? '')) throw new BadRequestException('warehouse_id inválido');
    return this.tk.run(async (trx) => {
      await trx.raw(`SET LOCAL statement_timeout = '10s'`);
      const w = (await trx('commercial.warehouses').where({ id: warehouseId }).first('id', 'code', 'kepler_code', 'name')) as AlmacenARevisar | undefined;
      if (!w) throw new NotFoundException('Almacén no encontrado');
      return fn(trx, w);
    });
  }

  revisar(warehouseId: string): Promise<PreparacionDeSucursal> {
    return this.run(warehouseId, async (trx, w) => {
      const leido = await leerPreparacion(trx, w, (que, e) =>
        this.logger.warn(`[ICR.8E.24] ${w.name}: no se pudo leer «${que}»: ${e instanceof Error ? e.message : String(e)}`));
      return { warehouse_id: w.id, almacen: w.name, medido_en: new Date().toISOString(), puntos: puntosDePreparacion(leido) };
    });
  }

  sinLugar(warehouseId: string): Promise<ProductoSinLugar[]> {
    return this.run(warehouseId, (trx) => leerSinLugar(trx, warehouseId));
  }

  codigosSinProducto(warehouseId: string): Promise<CodigoSinProducto[]> {
    return this.run(warehouseId, (trx) => leerCodigosSinProducto(trx, warehouseId));
  }
}

@ApiTags('commercial-inventory-counts')
@ApiBearerAuth()
@SinGodMode()
@UseGuards(RolesGuard)
@Controller('commercial/inventory/preparation')
export class InventoryPreparationController {
  constructor(private readonly service: InventoryPreparationService) {}

  @Get(':warehouseId')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Qué le falta a un almacén para poder contarse: cada punto con su estado, lo medido y quién lo resuelve — ICR.8E.24' })
  revisar(@Param('warehouseId') warehouseId: string): Promise<PreparacionDeSucursal> {
    return this.service.revisar(warehouseId);
  }

  @Get(':warehouseId/unplaced')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Productos con existencia en Kepler y sin lugar en el mapa, primero los que más valor guardan (sin importes) — ICR.8E.25' })
  sinLugar(@Param('warehouseId') warehouseId: string): Promise<ProductoSinLugar[]> {
    return this.service.sinLugar(warehouseId);
  }

  @Get(':warehouseId/unknown-codes')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Códigos leídos en inventarios reales que el catálogo no conoce, primero los de esta sucursal — ICR.8E.26' })
  codigosSinProducto(@Param('warehouseId') warehouseId: string): Promise<CodigoSinProducto[]> {
    return this.service.codigosSinProducto(warehouseId);
  }
}
