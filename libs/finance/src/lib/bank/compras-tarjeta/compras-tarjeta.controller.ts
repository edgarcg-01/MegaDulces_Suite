import { Body, Controller, Get, HttpCode, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequirePermissions, RolesGuard } from '@megadulces/platform-core';

// `[CB.113]` El controlador declara los tipos del CONTRATO (los mismos que lee la pantalla): si el motor cambia la forma y
// el contrato no, el chequeo de tipos lo dice aquí, no la pantalla en producción.
import type { ComprasTarjetaDto, ConfirmarCompraTarjetaBody, ConfirmarCompraTarjetaDto } from '@megadulces/contracts';
import { ComprasTarjetaService } from './compras-tarjeta.service';

interface AuthedRequest { user?: { id?: string; sub?: string; username?: string } }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * `[CB.112]` — **Las compras con la tarjeta empresarial** (`finance/bank/compras-tarjeta`). Controlador propio para no
 * tocar la firma inyectada de los demás (#414), y sólo con el servicio que lee y confirma: el escritor no tiene
 * puerta HTTP (D6).
 *
 * - **Ver** (`GET`): `FINANCE_BANK_VER`, el mismo que ver Bancos.
 * - **Confirmar** el reparto (`POST confirmar`): `FINANCE_BANK_COMPRA_TARJETA_CONFIRMAR`, llave propia como la de los
 *   traspasos (`[CB-TR.5]`): confirmar hace que la Suite escriba tres documentos con póliza en el ERP, y medido el
 *   2026-12-05 `FINANCE_BANK_GESTIONAR` la tenían las mismas personas que pueden ver Bancos.
 */
@ApiTags('finance-bank')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('finance/bank/compras-tarjeta')
export class ComprasTarjetaController {
  constructor(private readonly svc: ComprasTarjetaService) {}

  @Get()
  @RequirePermissions(Permission.FINANCE_BANK_VER)
  @ApiOperation({ summary: '[CB.112] Las compras con la tarjeta de la ventana (5 semanas por omisión, 92 días como máximo): lo que la Suite propone para cada una, lo que ya está en Kepler, lo confirmado y lo que pasó al escribirlo, y los diales. Sólo lee.' })
  estado(@Query('date_from') desde?: string, @Query('date_to') hasta?: string): Promise<ComprasTarjetaDto> {
    return this.svc.estado(desde, hasta);
  }

  /** ⛔ El servicio vuelve a leer la compra y corre la misma validación que el escritor: no confía en el navegador. */
  @Post('confirmar')
  @HttpCode(200)
  @RequirePermissions(Permission.FINANCE_BANK_COMPRA_TARJETA_CONFIRMAR)
  @ApiOperation({ summary: '[CB.112] Confirma (o corrige, mientras nada se haya escrito) el reparto de una compra con tarjeta; la pasada la escribe en Kepler. Si la confirmación no podría escribirse, no se guarda y se devuelve con sus motivos.' })
  confirmar(@Body() body: Partial<ConfirmarCompraTarjetaBody>, @Req() req: AuthedRequest): Promise<ConfirmarCompraTarjetaDto> {
    const id = req.user?.id ?? req.user?.sub ?? null;
    return this.svc.confirmar(body, { id: id && UUID.test(id) ? id : null, nombre: req.user?.username || '' });
  }
}
