import { BadRequestException, Controller, Get, Injectable, NotFoundException, Param, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequireAnyPermission, RequirePermissions, RolesGuard, TenantKnexService } from '@megadulces/platform-core';
import type { Knex } from 'knex';
import type { CountedByClass, InventoryLocationClasses } from '@megadulces/contracts';
import { ContadorPuede, NoContadorDelFolioGuard } from './no-contador-del-folio.guard';
import { FolioNoEncontrado, leerLoContadoPorTipo, leerTiposDelAlmacen } from './tipo-de-ubicacion.lectura';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `[ICR.Z1.7]` Las dos lecturas del tipo de ubicación, con el tenant puesto y un tope de tiempo. */
@Injectable()
export class InventoryLocationClassService {
  constructor(private readonly tk: TenantKnexService) {}

  private run<T>(countId: string, fn: (t: Knex.Transaction) => Promise<T>): Promise<T> {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    return this.tk
      .run(async (trx) => {
        await trx.raw(`SET LOCAL statement_timeout = '15s'`);
        return fn(trx);
      })
      .catch((e: unknown) => {
        if (e instanceof FolioNoEncontrado) throw new NotFoundException('Folio no encontrado.');
        throw e;
      });
  }

  tipos(countId: string): Promise<InventoryLocationClasses> {
    return this.run(countId, (t) => leerTiposDelAlmacen(t, countId));
  }

  contadoPorTipo(countId: string): Promise<CountedByClass> {
    return this.run(countId, (t) => leerLoContadoPorTipo(t, countId));
  }
}

/**
 * `[ICR.Z1.7]` — **El tipo de ubicación, para el conteo.** Controlador aparte (mismo prefijo que
 * el del conteo) para no compartir archivo con las rutas que otros frentes editan.
 *
 *  · `location-classes` no lleva cantidades: lo lee también quien cuenta (`@ContadorPuede()`), para
 *    que su pantalla pueda decir «este anaquel es de consignación: cuéntalo igual».
 *  · `counted-by-class` lleva cantidades: SUPERVISAR y negado a quien cuenta ese folio.
 */
@ApiTags('commercial-inventory-counts')
@ApiBearerAuth()
@UseGuards(RolesGuard, NoContadorDelFolioGuard)
@Controller('commercial/inventory/counts')
export class InventoryLocationClassController {
  constructor(private readonly service: InventoryLocationClassService) {}

  @Get(':id/location-classes')
  @ContadorPuede()
  @RequireAnyPermission(Permission.COMMERCIAL_INVENTORY_CONTAR, Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Tipo para el inventario de cada rack y nivel del almacén del folio (sin cantidades) — ICR.Z1.7' })
  locationClasses(@Param('id') id: string): Promise<InventoryLocationClasses> {
    return this.service.tipos(id);
  }

  @Get(':id/counted-by-class')
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Qué parte de lo contado vino de cada tipo de ubicación, por renglón y vuelta — ICR.Z1.7' })
  countedByClass(@Param('id') id: string): Promise<CountedByClass> {
    return this.service.contadoPorTipo(id);
  }
}
