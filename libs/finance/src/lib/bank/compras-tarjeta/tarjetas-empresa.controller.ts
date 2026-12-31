import { Body, Controller, Get, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AsignarTarjetaBody, BajaDeTarjetaBody, GuardarTarjetaDto, PersonaParaTarjetaDto, TarjetasDeEmpresaDto } from '@megadulces/contracts';
import { Permission, RequirePermissions, RolesGuard } from '@megadulces/platform-core';

import type { QuienConfirma } from './compras-tarjeta.tarjetas.repo';
import { TarjetasEmpresaService } from './tarjetas-empresa.service';

interface AuthedRequest { user?: { id?: string; sub?: string; username?: string } }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const quienEs = (req: AuthedRequest): QuienConfirma => {
  const id = req.user?.id ?? req.user?.sub ?? null;
  return { id: id && UUID.test(id) ? id : null, nombre: req.user?.username || '' };
};

/**
 * `[CB.118]` **Las tarjetas de la empresa** (`finance/bank/tarjetas`). Controlador propio: el de las compras sólo lee y
 * confirma compras, y su prueba lo exige.
 *
 * - **Ver**: `FINANCE_BANK_VER`, el mismo que ver Bancos.
 * - **Confirmar, cambiar y dar de baja**, y **la lista de personas** para elegir: `FINANCE_BANK_COMPRA_TARJETA_CONFIRMAR`,
 *   la llave de quien ya resuelve las compras (DTJ6). Los nombres de la nómina no se le dan a quien sólo mira.
 */
@ApiTags('finance-bank')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('finance/bank/tarjetas')
export class TarjetasEmpresaController {
  constructor(private readonly svc: TarjetasEmpresaService) {}

  @Get()
  @RequirePermissions(Permission.FINANCE_BANK_VER)
  @ApiOperation({ summary: '[CB.118] Las tarjetas que trae el estado de cuenta: qué es cada una, de qué sucursal, quién la trae y desde cuándo, con lo que dicen de ella sus gastos en Kepler. Sólo lee.' })
  leer(): Promise<TarjetasDeEmpresaDto> { return this.svc.leer(); }

  @Get('personas')
  @RequirePermissions(Permission.FINANCE_BANK_COMPRA_TARJETA_CONFIRMAR)
  @ApiOperation({ summary: '[CB.118] Quién trabaja hoy aquí según la nómina (clave y nombre), para elegir quién trae la tarjeta.' })
  personas(): Promise<PersonaParaTarjetaDto[]> { return this.svc.personas(); }

  @Post('asignar')
  @HttpCode(200)
  @RequirePermissions(Permission.FINANCE_BANK_COMPRA_TARJETA_CONFIRMAR)
  @ApiOperation({ summary: '[CB.118] Confirma o cambia qué es la tarjeta, su sucursal y quién la trae, desde un día. El cambio cierra lo anterior; con la misma fecha o una anterior, lo corrige. Repetir la llave no duplica.' })
  asignar(@Body() body: Partial<AsignarTarjetaBody>, @Req() req: AuthedRequest): Promise<GuardarTarjetaDto> { return this.svc.asignar(body, quienEs(req)); }

  @Post('baja')
  @HttpCode(200)
  @RequirePermissions(Permission.FINANCE_BANK_COMPRA_TARJETA_CONFIRMAR)
  @ApiOperation({ summary: '[CB.118] Da de baja una tarjeta que ya no se usa. Si el banco trae una compra posterior, la lista lo señala.' })
  baja(@Body() body: Partial<BajaDeTarjetaBody>, @Req() req: AuthedRequest): Promise<GuardarTarjetaDto> { return this.svc.baja(body, quienEs(req)); }
}
