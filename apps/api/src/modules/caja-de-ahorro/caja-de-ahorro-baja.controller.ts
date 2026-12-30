/**
 * `[CAH.1.1c]` La liquidación de quien se da de baja: la bandeja de Tesorería, entregar y cancelar.
 * Dar dinero lleva la llave de entregar préstamos: es la misma persona y el mismo acto (sale dinero de
 * la cuenta de la empresa a la cuenta de nómina de alguien).
 */
import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequirePermissions, RolesGuard } from '@megadulces/platform-core';
import type { BandejaDeBajasHttp, ResultadoDeBajaHttp } from '@megadulces/contracts';
import { CajaDeAhorroBajaService } from './caja-de-ahorro-baja.service';

interface PeticionConUsuario { user?: { id?: string; sub?: string; userId?: string } }

@ApiTags('rh-caja-de-ahorro')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('rh/caja-de-ahorro/bajas')
export class CajaDeAhorroBajaController {
  constructor(private readonly svc: CajaDeAhorroBajaService) {}

  @Get()
  @RequirePermissions(Permission.HR_CAJA_AHORRO_PRESTAMO_ENTREGAR)
  @ApiOperation({ summary: '[CAH.1.1c] Las bajas por entregar, con su liquidación en vivo, y las de los últimos días. NO escribe.' })
  bandeja(@Req() req: PeticionConUsuario): Promise<BandejaDeBajasHttp> {
    return this.svc.bandeja(this.usuario(req));
  }

  @Post(':folio/entregar')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_PRESTAMO_ENTREGAR)
  @ApiOperation({
    summary: '[CAH.1.1c] Entrega la liquidación: cobra de su ahorro su préstamo y le transfiere el resto desde la cuenta de la empresa. ' +
      'Fija los importes y los asienta en el libro, en una transacción.',
  })
  entregar(
    @Param('folio') folio: string,
    @Body() body: { cuentaId?: string; referencia?: string },
    @Req() req: PeticionConUsuario,
  ): Promise<ResultadoDeBajaHttp> {
    return this.svc.entregar(folio, body ?? {}, this.usuario(req));
  }

  @Post(':folio/cancelar')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_PRESTAMO_ENTREGAR)
  @ApiOperation({ summary: '[CAH.1.1c] Cancela una liquidación por entregar, con motivo. No sale dinero.' })
  cancelar(@Param('folio') folio: string, @Body() body: { motivo?: string }, @Req() req: PeticionConUsuario): Promise<ResultadoDeBajaHttp> {
    return this.svc.cancelar(folio, body ?? {}, this.usuario(req));
  }

  private usuario(req: PeticionConUsuario): { id?: string } {
    const u = req?.user ?? {};
    return { id: u.id ?? u.sub ?? u.userId };
  }
}
