import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RolesGuard, RequireAnyPermission, RequirePermissions, Permission } from '@megadulces/platform-core';
import type { IncomeForecastActivated, IncomeForecastResponse, IncomeForecastVersionsResponse, IncomeUploadResult } from '@megadulces/contracts';
import { BudgetIncomeForecastService } from './budget-income-forecast.service';
import { IncomeForecastVersionsService } from './income-forecast-versions.service';

interface AuthedRequest { user?: { username?: string } }
const quien = (req: AuthedRequest) => req.user?.username || 'sistema';

/**
 * `[PU.13]` El estimado de ingresos por día. Controlador propio y no un endpoint más en
 * `BudgetComparisonController`: aquel lo editan varias sesiones a la vez y esto no comparte nada
 * con él. Leer pide `PRESUPUESTOS_VER`.
 *
 * `[PU.22]` Subir el estimado y ponerlo a trabajar son dos actos con dos llaves (Edgar, 2026-12-15): Finanzas sube
 * (`PRESUPUESTOS_INGRESOS_SUBIR`) y Dirección pone vigente (`PRESUPUESTOS_APROBAR`).
 */
@ApiTags('finance-budget')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('finance/budget')
export class BudgetIncomeForecastController {
  constructor(
    private readonly svc: BudgetIncomeForecastService,
    private readonly versiones: IncomeForecastVersionsService,
  ) {}

  @Get('income-forecast')
  @RequirePermissions(Permission.PRESUPUESTOS_VER)
  @ApiOperation({
    summary:
      'Estimado de ingresos por día (bancos y caja general) de la versión vigente, con lo real al lado ' +
      '(cobranza del módulo de Bancos, leída en el momento). Lo real va en null después del último día cargado.',
  })
  vigente(): Promise<IncomeForecastResponse> {
    return this.svc.vigente();
  }

  @Get('income-forecast/versions')
  @RequirePermissions(Permission.PRESUPUESTOS_VER)
  @ApiOperation({ summary: 'El borrador por revisar (con sus días), la versión vigente y las anteriores.' })
  listar(@Req() req: AuthedRequest): Promise<IncomeForecastVersionsResponse> {
    return this.versiones.listar(quien(req));
  }

  @Post('income-forecast/drafts')
  @RequirePermissions(Permission.PRESUPUESTOS_INGRESOS_SUBIR)
  @ApiOperation({
    summary:
      'Sube el Excel del estimado (base64) y lo guarda como borrador: no mueve ningún tope. Si trae un error no guarda nada y ' +
      'contesta 400 con cada problema y su renglón. El mismo archivo dos veces devuelve el mismo borrador.',
  })
  subir(@Body() body: { file_base64?: string; file_name?: string; note?: string }, @Req() req: AuthedRequest): Promise<IncomeUploadResult> {
    return this.versiones.subir(body, quien(req));
  }

  @Post('income-forecast/:id/activate')
  @RequirePermissions(Permission.PRESUPUESTOS_APROBAR)
  @ApiOperation({ summary: 'Pone vigente un borrador, o regresa a una versión anterior (pide `reason`). Quien lo subió no puede.' })
  activar(@Param('id') id: string, @Body() body: { reason?: string }, @Req() req: AuthedRequest): Promise<IncomeForecastActivated> {
    return this.versiones.activar(id, body?.reason, quien(req));
  }

  @Post('income-forecast/:id/discard')
  @RequireAnyPermission(Permission.PRESUPUESTOS_INGRESOS_SUBIR, Permission.PRESUPUESTOS_APROBAR)
  @ApiOperation({ summary: 'Descarta un borrador (pide `reason`). Queda en la base con quién y por qué.' })
  descartar(@Param('id') id: string, @Body() body: { reason?: string }, @Req() req: AuthedRequest): Promise<{ id: string; status: 'discarded' }> {
    return this.versiones.descartar(id, body?.reason, quien(req));
  }
}
