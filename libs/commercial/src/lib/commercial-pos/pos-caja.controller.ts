import { Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequireAnyPermission, RequirePermissions, RolesGuard } from '@megadulces/platform-core';
import type { RespuestaLoteCaja } from '@megadulces/contracts/pos/protocolo-caja';
import { PosCajaService, type EstadoCaja, type RegistrarCajaDto } from './pos-caja.service';
import type { CajaDeSucursal } from './pos-libro';

/**
 * `[PDV.R0b]` — Las cajas de mostrador y su libro (ADR-135, plan PDV §0).
 *
 * ── Dos llaves, porque son dos oficios ───────────────────────────────────────────────────────
 *  · `STORE_POS_CAJA_REGISTRAR` — dar de alta una caja en una sucursal y darla de baja. Ata un equipo a una sucursal y
 *    a una numeración: lo hace la encargada, no la cajera.
 *  · `STORE_POS_LIBRO_SUBIR` — subir el libro de la caja y leer hasta dónde llegó. Lo hace la caja con la sesión de
 *    quien esté en ella: cajera, auxiliar, piso o encargada (los mismos que hoy capturan el arqueo).
 * Listar las cajas de una sucursal y leer el estado de una se abre con cualquiera de las dos: quien sube tiene que saber
 * en qué caja está, y quien registra, qué lleva subido cada una.
 *
 * ⚠️ Cambiar el nombre de una caja NO existe a propósito: la caja se identifica por su id y su sucursal, y `app_runtime`
 * sólo puede tocar las columnas de la baja. Una caja mal nombrada se da de baja y se registra otra.
 */
@ApiTags('commercial-pos')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('commercial/pos/devices')
export class PosCajaController {
  constructor(private readonly service: PosCajaService) {}

  @Post()
  @RequirePermissions(Permission.STORE_POS_CAJA_REGISTRAR)
  @ApiOperation({ summary: 'Registrar una caja en una sucursal', description: 'Idempotente: la misma caja en la misma sucursal no hace nada. En otra sucursal, o dada de baja, da 409.' })
  registrar(@Body() dto: RegistrarCajaDto): Promise<{ nuevo: boolean }> {
    return this.service.registrar(dto);
  }

  @Get()
  @RequireAnyPermission(Permission.STORE_POS_CAJA_REGISTRAR, Permission.STORE_POS_LIBRO_SUBIR)
  @ApiOperation({ summary: 'Las cajas de una sucursal, vivas y dadas de baja, con lo que llevan subido' })
  listar(@Query('warehouse_code') warehouseCode: string): Promise<CajaDeSucursal[]> {
    return this.service.listar(warehouseCode);
  }

  @Post(':id/retire')
  @HttpCode(200)
  @RequirePermissions(Permission.STORE_POS_CAJA_REGISTRAR)
  @ApiOperation({ summary: 'Dar de baja una caja', description: 'Definitiva y con motivo. Lo que la caja hizo antes de la baja sigue entrando al libro.' })
  darDeBaja(@Param('id') id: string, @Body() body: { reason: string }): Promise<{ retired_at: string }> {
    return this.service.darDeBaja(id, body?.reason);
  }

  @Get(':id/state')
  @RequireAnyPermission(Permission.STORE_POS_LIBRO_SUBIR, Permission.STORE_POS_CAJA_REGISTRAR)
  @ApiOperation({ summary: 'Hasta dónde llegó el libro de una caja', description: '`marca`: hasta ahí está todo guardado y la caja puede borrar su copia (de lo confirmado). `huecos`: consecutivos que faltan, hasta 100.' })
  estado(@Param('id') id: string): Promise<EstadoCaja> {
    return this.service.estado(id);
  }

  @Post(':id/events')
  @HttpCode(200)
  @RequirePermissions(Permission.STORE_POS_LIBRO_SUBIR)
  @ApiOperation({ summary: 'Subir un lote del libro de una caja', description: 'Al menos una vez e idempotente: repetir un lote da «duplicado» por evento, nunca error. Un rechazo se nombra por evento y la caja lo conserva.' })
  subir(@Param('id') id: string, @Body() body: { events: unknown[] }): Promise<RespuestaLoteCaja> {
    return this.service.subir(id, body?.events);
  }
}
