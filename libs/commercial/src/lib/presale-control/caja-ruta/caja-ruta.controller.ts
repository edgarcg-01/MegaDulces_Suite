import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequireAuthGuard, RequirePermissions, RolesGuard, SinGodMode } from '@megadulces/platform-core';
import type { PresaleRegisterCut, PresaleRegisterOpenRequest, PresaleRegisterOpenResponse, PresaleRegisterStatus } from '@megadulces/contracts';

import { CajaRutaService } from './caja-ruta.service';

/**
 * `[MCP.71]` Abrir en Kepler la caja de la ruta (anexo TK §19). Prefijo propio: `warehouse/presale` ya tiene `@Get(':id')`.
 *
 * Sin god-mode, como el cobro: esta clave sustituye a la contraseña del gerente en Kepler (D-71.2), y nadie la tiene por ser
 * administrador. La cuenta de emergencia `superoot` conserva el atajo del guard, pero sin clave de Kepler ligada no abre.
 */
@ApiTags('warehouse-presale')
@ApiBearerAuth()
@UseGuards(RequireAuthGuard, RolesGuard)
@SinGodMode()
@Controller('warehouse/presale-register')
export class PresaleRegisterController {
  constructor(private readonly svc: CajaRutaService) {}

  @Get()
  @RequirePermissions(Permission.PREVENTA_ABRIR_CAJA_KEPLER)
  @ApiOperation({ summary: '[MCP.71] Cómo está en Kepler la caja de la ruta de su sucursal, si se puede abrir y, si no, todos los motivos. No escribe nada.' })
  estado(@Query() query: Record<string, unknown>): Promise<PresaleRegisterStatus> {
    return this.svc.estado(query);
  }

  /**
   * `[MCP.71] F2b` El corte, antes de hacerlo. Misma clave que abrir: la cajera no la tiene, así que no ve lo esperado y su
   * conteo sigue ciego. Escribir el corte llevará su propia clave (D-71.13).
   */
  @Get('cut')
  @RequirePermissions(Permission.PREVENTA_ABRIR_CAJA_KEPLER)
  @ApiOperation({ summary: '[MCP.71] F2b El corte del turno abierto de la caja de la ruta: lo que Kepler espera por forma de pago contra lo que la cajera contó en Arqueo. No escribe nada.' })
  corte(@Query() query: Record<string, unknown>): Promise<PresaleRegisterCut> {
    return this.svc.corte(query);
  }

  @Post('open')
  @RequirePermissions(Permission.PREVENTA_ABRIR_CAJA_KEPLER)
  @ApiOperation({ summary: '[MCP.71] Abre en Kepler la caja de la ruta a nombre de la cajera elegida. Idempotente por `request_id`; con la caja ya abierta hoy no abre otra.' })
  abrir(@Body() body: PresaleRegisterOpenRequest): Promise<PresaleRegisterOpenResponse> {
    return this.svc.abrir(body);
  }
}
