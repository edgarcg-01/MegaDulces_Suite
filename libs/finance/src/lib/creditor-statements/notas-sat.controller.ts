import { Body, Controller, Delete, Get, Param, Put, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequirePermissions, RolesGuard } from '@megadulces/platform-core';
import type { NotaSatRevision, NotaSatRevisionBody, NotasSatDeAcreedorResponse, NotasSatResponse } from '@megadulces/contracts';
import { NotasSatService } from './notas-sat.service';

interface AuthedRequest { user?: { username?: string; full_name?: string } }

/**
 * `[ECA.10.2]` Notas de crédito del SAT que Kepler no descontó (Finanzas › Deuda con proveedores › Notas del SAT).
 * Ver con el permiso de las demás pestañas de Deuda con proveedores; marcar con el de preparar pagos (D-NS2: las
 * dos claves ya están repartidas).
 */
@ApiTags('finance-sat-credit-notes')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('finance/sat-credit-notes')
export class NotasSatController {
  constructor(private readonly svc: NotasSatService) {}

  @Get()
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: 'Notas de crédito recibidas del SAT contra Kepler: por grupo nota↔factura, qué pasó en Kepler, lo que falta por proveedor. date_from=AAAA-MM-DD (por defecto, un año). refresh=1 vuelve a leer Kepler (si no, la lectura guardada de hasta 3 min).' })
  leer(@Query('date_from') desde?: string, @Query('refresh') refresh?: string): Promise<NotasSatResponse> {
    return this.svc.leer(desde, refresh === '1' || refresh === 'true');
  }

  /** `[ECA.10.5]` Las de un acreedor, para su estado de cuenta (Deuda con proveedores › Estado de cuenta). */
  @Get('acreedor/:codigo')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: 'Las notas del SAT de un acreedor de Kepler (grupos C*, B y D*) y lo que le falta: la misma lectura guardada de la pestaña, filtrada.' })
  deAcreedor(@Param('codigo') codigo: string): Promise<NotasSatDeAcreedorResponse> {
    return this.svc.leerDeAcreedor(codigo);
  }

  @Put(':uuid/review')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_GESTIONAR)
  @ApiOperation({ summary: 'Marca una nota: capturada_en_kepler · reclamada_al_proveedor · no_aplica (con motivo). La marca anterior queda como historia.' })
  marcar(@Param('uuid') uuid: string, @Body() body: NotaSatRevisionBody, @Req() req: AuthedRequest): Promise<{ uuid: string; revision: NotaSatRevision }> {
    return this.svc.marcar(uuid, body, req?.user?.full_name || req?.user?.username || '');
  }

  @Delete(':uuid/review')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_GESTIONAR)
  @ApiOperation({ summary: 'Quita la marca viva de una nota (queda como historia).' })
  quitar(@Param('uuid') uuid: string, @Req() req: AuthedRequest): Promise<{ uuid: string; quitada: true }> {
    return this.svc.quitar(uuid, req?.user?.full_name || req?.user?.username || '');
  }
}
