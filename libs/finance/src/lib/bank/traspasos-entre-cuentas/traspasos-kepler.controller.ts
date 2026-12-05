import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequirePermissions, RolesGuard, todayMx } from '@megadulces/platform-core';
import type { ConfirmarTraspasoBody, ConfirmarTraspasoDto, TraspasosKeplerDto } from '@megadulces/contracts';

import { TraspasosKeplerService } from './traspasos-kepler.service';

interface AuthedRequest { user?: { id?: string; sub?: string; username?: string } }
interface RespuestaPdf { setHeader(k: string, v: string): void; end(b: Buffer): void }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const primeroDelMes = (hoy: string) => `${hoy.slice(0, 7)}-01`;

/**
 * `[CB.96c]` — **Los traspasos entre cuentas propias que la Suite escribe en Kepler** (`finance/bank/traspasos`).
 * Controlador propio para no tocar la firma inyectada de los demás (#414).
 *
 * - **Ver** (`GET`, y el PDF de soporte): `FINANCE_BANK_VER`, el mismo que ver Bancos.
 * - **Confirmar** un «por confirmar» (`POST confirmar`): `FINANCE_BANK_GESTIONAR`, el permiso con el que Bancos ya
 *   escribe. Como las comisiones de `[CB.62.4]`, no una clave nueva: habría nacido sin nadie que la tenga (regla 20).
 * ⛔ La escritura NO tiene botón: la hace la pasada automática del worker (DTR1). Confirmar sólo la autoriza.
 */
@ApiTags('finance-bank')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('finance/bank/traspasos')
export class TraspasosKeplerController {
  constructor(private readonly svc: TraspasosKeplerService) {}

  @Get()
  @RequirePermissions(Permission.FINANCE_BANK_VER)
  @ApiOperation({ summary: '[CB.96c] Los traspasos entre cuentas propias que el banco movió en el rango: cuáles tiene Kepler, cuáles escribió la Suite (folio y PDF), cuáles están por confirmar, las piernas sueltas con su motivo y si la escritura está encendida. Sólo lee.' })
  estado(@Query('date_from') desde?: string, @Query('date_to') hasta?: string): Promise<TraspasosKeplerDto> {
    const hoy = todayMx();
    return this.svc.estado(desde || primeroDelMes(hoy), hasta || hoy);
  }

  /**
   * ⛔ El cuerpo sólo dice CUÁL: el servicio vuelve a correr el detector y exige que siga «por confirmar».
   *
   * `[CB-TR.5]` Llave PROPIA desde el 2026-12-05 (Edgar). Colgaba de `FINANCE_BANK_GESTIONAR`, y medido ese
   * día en prod eso significaba que **las mismas 37 personas** que podían VER Bancos podían escribir un
   * documento en el ERP: cero de sólo lectura, con `marketing` y `gerente_compras` entre ellas. Mirar los
   * libros y escribir en Kepler son dos actos distintos y ahora son dos llaves.
   */
  @Post('confirmar')
  @HttpCode(200)
  @RequirePermissions(Permission.FINANCE_BANK_TRASPASO_CONFIRMAR)
  @ApiOperation({ summary: '[CB.96c] Confirma un traspaso cuya evidencia no alcanzaba para escribirlo solo; la siguiente pasada lo escribe en Kepler.' })
  confirmar(@Body() body: ConfirmarTraspasoBody, @Req() req: AuthedRequest): Promise<ConfirmarTraspasoDto> {
    const id = req.user?.id ?? req.user?.sub ?? null;
    return this.svc.confirmar(body, { id: id && UUID.test(id) ? id : null, nombre: req.user?.username || 'sin usuario' });
  }

  @Get(':id/soporte.pdf')
  @RequirePermissions(Permission.FINANCE_BANK_VER)
  @ApiOperation({ summary: '[CB.96b] El PDF de soporte documental del traspaso: las dos piernas del banco tal como llegaron, la evidencia y lo que quedó en Kepler.' })
  async soporte(@Param('id') id: string, @Res() res: RespuestaPdf): Promise<void> {
    const { pdf, nombre } = await this.svc.soporte(id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${nombre}"`);
    res.end(pdf);
  }
}
