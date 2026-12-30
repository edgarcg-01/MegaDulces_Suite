/**
 * `[CAH.1.5]` El cierre del ciclo: lo ven Tesorería (abre, registra el regreso, entrega) y Finanzas
 * (autoriza). Abrir, el regreso y entregar llevan la llave de entregar préstamos: es dar dinero de la
 * cuenta de la empresa. Autorizar lleva la de autorizar préstamos.
 */
import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequireAnyPermission, RequirePermissions, RolesGuard } from '@megadulces/platform-core';
import type { VistaDelCierreHttp, ResultadoDelCierreHttp } from '@megadulces/contracts';
import { CajaDeAhorroCierreService } from './caja-de-ahorro-cierre.service';

interface PeticionConUsuario { user?: { id?: string; sub?: string; userId?: string } }

@ApiTags('rh-caja-de-ahorro')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('rh/caja-de-ahorro/cierre')
export class CajaDeAhorroCierreController {
  constructor(private readonly svc: CajaDeAhorroCierreService) {}

  @Get()
  @RequireAnyPermission(Permission.HR_CAJA_AHORRO_PRESTAMO_ENTREGAR, Permission.HR_CAJA_AHORRO_PRESTAMO_AUTORIZAR)
  @ApiOperation({ summary: '[CAH.1.5] El ciclo por cerrar, lo que frena, lo que se sabe antes del banco y el cierre vivo. NO escribe.' })
  ver(@Req() req: PeticionConUsuario): Promise<VistaDelCierreHttp> {
    return this.svc.ver(this.usuario(req));
  }

  @Post('abrir')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_PRESTAMO_ENTREGAR)
  @ApiOperation({ summary: '[CAH.1.5] Abre el cierre con el saldo del estado de cuenta del fondo: calcula y fija el rendimiento y lo de cada socio.' })
  abrir(
    @Body() body: { saldoDelBancoMinor?: string; fecha?: string; referencia?: string },
    @Req() req: PeticionConUsuario,
  ): Promise<ResultadoDelCierreHttp> {
    return this.svc.abrir(body ?? {}, this.usuario(req));
  }

  @Post(':folio/autorizar')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_PRESTAMO_AUTORIZAR)
  @ApiOperation({ summary: '[CAH.1.5] Autoriza el cierre (otra persona): lo vuelve a calcular, asienta el reparto y fija lo de cada socio.' })
  autorizar(@Param('folio') folio: string, @Req() req: PeticionConUsuario): Promise<ResultadoDelCierreHttp> {
    return this.svc.autorizar(folio, this.usuario(req));
  }

  @Post(':folio/regreso')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_PRESTAMO_ENTREGAR)
  @ApiOperation({ summary: '[CAH.1.5] Registra la transferencia con que el fondo regresa a la empresa lo que se entrega; salda su deuda con ella.' })
  regreso(
    @Param('folio') folio: string,
    @Body() body: { cuentaId?: string; referencia?: string; centavos?: string },
    @Req() req: PeticionConUsuario,
  ): Promise<ResultadoDelCierreHttp> {
    return this.svc.registrarRegreso(folio, body ?? {}, this.usuario(req));
  }

  @Post(':folio/socios/:empleado/entregar')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_PRESTAMO_ENTREGAR)
  @ApiOperation({ summary: '[CAH.1.5] Entrega a un socio su ahorro y su parte: cobra su préstamo y le transfiere el resto, en una transacción.' })
  entregar(
    @Param('folio') folio: string,
    @Param('empleado') empleado: string,
    @Body() body: { cuentaId?: string; referencia?: string },
    @Req() req: PeticionConUsuario,
  ): Promise<ResultadoDelCierreHttp> {
    return this.svc.entregar(folio, empleado, body ?? {}, this.usuario(req));
  }

  @Post(':folio/cancelar')
  @RequireAnyPermission(Permission.HR_CAJA_AHORRO_PRESTAMO_ENTREGAR, Permission.HR_CAJA_AHORRO_PRESTAMO_AUTORIZAR)
  @ApiOperation({ summary: '[CAH.1.5] Cancela un cierre por autorizar, con motivo. No se había asentado nada.' })
  cancelar(@Param('folio') folio: string, @Body() body: { motivo?: string }, @Req() req: PeticionConUsuario): Promise<ResultadoDelCierreHttp> {
    return this.svc.cancelar(folio, body ?? {}, this.usuario(req));
  }

  private usuario(req: PeticionConUsuario): { id?: string } {
    const u = req?.user ?? {};
    return { id: u.id ?? u.sub ?? u.userId };
  }
}
