import { Body, Controller, Get, HttpCode, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequirePermissions, RolesGuard } from '@megadulces/platform-core';
import type {
  ConfirmarDiaSinFacturaBody, ConfirmarDiaSinFacturaDto, DiaTicketsSinFacturaDto, PolizasEscritasDto, TicketsSinFacturaDto,
} from '@megadulces/contracts';

import { TicketsSinFacturaService } from './tickets-sin-factura.service';

interface AuthedRequest { user?: { id?: string; sub?: string; username?: string } }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * `[CSU.41]` — **Los tickets de contado que ninguna factura cubrió y su conversión a `UD1201`**
 * (`finance/cortes-sucursales/tickets-sin-factura`). Controlador propio para no tocar la firma inyectada del de Cortes (#414).
 *
 * - **Ver** (los días, la simulación de un día, las pólizas por mes): `FINANCE_CORTES_VER`, con el alcance por sucursal.
 * - **Confirmar** un día: `FINANCE_CORTES_CONVERTIR` (D7). Sólo encola; la escritura la hace la pasada del worker.
 */
@ApiTags('finance-cortes-sucursales')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('finance/cortes-sucursales/tickets-sin-factura')
export class TicketsSinFacturaController {
  constructor(private readonly svc: TicketsSinFacturaService) {}

  @Get()
  @RequirePermissions(Permission.FINANCE_CORTES_VER)
  @ApiOperation({ summary: '[CSU.41] Los días de una sucursal con tickets de contado que ninguna factura cubre, por clase (convertible, ya facturado, no cuadra…), lo que va de su conversión y si la escritura está encendida. Sólo lee. Filtro: sucursal (código, obligatorio).' })
  estado(@Query('sucursal') sucursal?: string): Promise<TicketsSinFacturaDto> {
    return this.svc.estado({ sucursal });
  }

  @Get('dia')
  @RequirePermissions(Permission.FINANCE_CORTES_VER)
  @ApiOperation({ summary: '[CSU.41] Simula un día de una sucursal: cada ticket con su clase, la póliza que se escribiría (sin escribir) y su conversión; la póliza del día sumada por cuenta. Sólo lee.' })
  dia(@Query('sucursal') sucursal?: string, @Query('fecha') fecha?: string): Promise<DiaTicketsSinFacturaDto> {
    return this.svc.dia({ sucursal, fecha });
  }

  @Get('polizas')
  @RequirePermissions(Permission.FINANCE_CORTES_VER)
  @ApiOperation({ summary: '[CSU.41] Las facturas no fiscales (UD1201) que la Suite escribió en Kepler, por mes contable (el del ticket), con su póliza y si se escribieron después de ese mes. Sólo lee. Filtro: mes (AAAA-MM).' })
  polizas(@Query('mes') mes?: string): Promise<PolizasEscritasDto> {
    return this.svc.polizas({ mes });
  }

  /** ⛔ El cuerpo sólo dice QUÉ día: el servicio vuelve a correr CSU.35 y la simulación y encola lo que HOY es convertible. */
  @Post('confirmar')
  @HttpCode(200)
  @RequirePermissions(Permission.FINANCE_CORTES_CONVERTIR)
  @ApiOperation({ summary: '[CSU.41] Confirma un día de una sucursal: encola sus tickets convertibles y la pasada del worker escribe la UD1201 de cada uno en Kepler (ADR-129), con el interruptor factura_no_fiscal y su tope diario.' })
  confirmar(@Body() body: ConfirmarDiaSinFacturaBody, @Req() req: AuthedRequest): Promise<ConfirmarDiaSinFacturaDto> {
    const id = req.user?.id ?? req.user?.sub ?? null;
    return this.svc.confirmar(body, { id: id && UUID.test(id) ? id : null, nombre: req.user?.username || 'sin usuario' });
  }
}
