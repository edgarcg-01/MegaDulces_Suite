import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequireAnyPermission, RequirePermissions, RolesGuard } from '@megadulces/platform-core';
import type { CancelacionDecidida, CancelacionPedida, CancelacionesDeSolicitudes } from '@megadulces/contracts';

import { CancelacionSolicitudService } from './cancelacion-solicitud.service';

interface AuthedRequest { user?: { username?: string; full_name?: string } }
const quien = (req?: AuthedRequest) => ({ username: req?.user?.username, full_name: req?.user?.full_name });

/**
 * `[PGP.122.23]` **Cancelar una solicitud de gasto.** Ruta propia (no `finance/expenses/proofs/...`, donde `GET :id` se
 * comería la lista, como pasó con `[PGP.79]`).
 *
 *  · Pedir: quien pidió el gasto (el servicio comprueba que lo sea). El decorador sólo deja entrar a quien trabaja con
 *    gastos; la cerradura de verdad es la del servicio, como en «Agregar evidencia» (`[GX.87]`).
 *  · Listar y decidir: el permiso que ya firma gastos (`COMPROBAR`), no una clave nueva (regla 20). Quien la pidió no
 *    decide la suya (lo comprueba el servicio).
 */
@ApiTags('finance-expense-proofs')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('finance/expenses/cancelaciones')
export class CancelacionSolicitudController {
  constructor(private readonly svc: CancelacionSolicitudService) {}

  @Post()
  @RequireAnyPermission(Permission.FINANCE_EXPENSES_VER, Permission.FINANCE_EXPENSES_CAPTURAR, Permission.FINANCE_EXPENSES_COMPROBAR)
  @ApiOperation({ summary: '[PGP.122.23] Quien pidió el gasto cancela su solicitud: sin firmar se cancela ya; firmada, queda pedida y la autoriza otra persona.' })
  pedir(@Body() body: { proof_id?: unknown; motivo?: unknown }, @Req() req?: AuthedRequest): Promise<CancelacionPedida> {
    return this.svc.pedir(body?.proof_id, body?.motivo, quien(req));
  }

  @Get()
  @RequirePermissions(Permission.FINANCE_EXPENSES_COMPROBAR)
  @ApiOperation({ summary: '[PGP.122.23] Las cancelaciones: por autorizar (ya firmadas), decididas y las canceladas sin firmar, de los últimos 30 días.' })
  lista(): Promise<CancelacionesDeSolicitudes> {
    return this.svc.lista();
  }

  @Post('desde-aprobacion')
  @RequirePermissions(Permission.FINANCE_EXPENSES_COMPROBAR)
  @ApiOperation({ summary: '[PGP.122.23] DS76: quien autoriza gastos cancela una solicitud de la Suite desde el vale (firmada o no), con motivo; queda registrada y se avisa a quien la pidió.' })
  cancelarDesdeAprobacion(@Body() body: { proof_id?: unknown; motivo?: unknown }, @Req() req?: AuthedRequest): Promise<CancelacionDecidida> {
    return this.svc.cancelarDesdeAprobacion(body?.proof_id, body?.motivo, quien(req));
  }

  @Post(':id/decidir')
  @RequirePermissions(Permission.FINANCE_EXPENSES_COMPROBAR)
  @ApiOperation({ summary: '[PGP.122.23] Autoriza (la cancela en Kepler o en la Suite) o no autoriza una cancelación pedida, con nota.' })
  decidir(@Param('id') id: string, @Body() body: { autoriza?: unknown; nota?: unknown }, @Req() req?: AuthedRequest): Promise<CancelacionDecidida> {
    return this.svc.decidir(id, body?.autoriza === true, body?.nota, quien(req));
  }
}
