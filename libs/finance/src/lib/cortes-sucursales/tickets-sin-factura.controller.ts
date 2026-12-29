import { Body, Controller, Get, HttpCode, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequirePermissions, RolesGuard } from '@megadulces/platform-core';
import type {
  ConfirmarDiaSinFacturaBody, ConfirmarDiaSinFacturaDto, DiasDeBloqueDto, DiaTicketsSinFacturaDto, PolizasEscritasDto, TicketsSinFacturaDto,
  ValidacionSeleccionSinFacturaDto, ValidarSeleccionSinFacturaBody,
} from '@megadulces/contracts';

import { TicketsSinFacturaService } from './tickets-sin-factura.service';

interface AuthedRequest { user?: { id?: string; sub?: string; username?: string } }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * `[CSU.41]` — **Los tickets de contado que ninguna factura cubrió y su conversión a `UD1201`**
 * (`finance/cortes-sucursales/tickets-sin-factura`). Controlador propio para no tocar la firma inyectada del de Cortes (#414).
 *
 * - **Ver** (los días, la simulación de un día, las pólizas por mes): `FINANCE_CORTES_VER`, con el alcance por sucursal.
 * - **Confirmar** un día, o sus tickets marcados, y **validar** esa selección (`[CSU.43]`): `FINANCE_CORTES_CONVERTIR` (D7).
 *   Confirmar sólo encola; la escritura la hace la pasada del worker. Validar no escribe nada.
 */
@ApiTags('finance-cortes-sucursales')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('finance/cortes-sucursales/tickets-sin-factura')
export class TicketsSinFacturaController {
  constructor(private readonly svc: TicketsSinFacturaService) {}

  @Get()
  @RequirePermissions(Permission.FINANCE_CORTES_VER)
  @ApiOperation({ summary: '[CSU.41] Los días de una sucursal con tickets de contado que ninguna factura cubre, por clase (convertible, ya facturado, no cuadra…), lo que va de su conversión y si la escritura está encendida. Sólo lee. Filtros: sucursal (código; sin él, la primera de tu alcance) y bloque de días (hoy, semana, mes o antes; sin él, todos).' })
  estado(@Query('sucursal') sucursal?: string, @Query('bloque') bloque?: string): Promise<TicketsSinFacturaDto> {
    return this.svc.estado({ sucursal, bloque });
  }

  @Get('dias')
  @RequirePermissions(Permission.FINANCE_CORTES_VER)
  @ApiOperation({ summary: '[CSU.35b] Un bloque de días (hoy, semana, mes o antes) de todas las sucursales de tu alcance, en una respuesta: lo que hay por clase y lo que va de la conversión. Sólo lee. Filtro: bloque (obligatorio).' })
  dias(@Query('bloque') bloque?: string): Promise<DiasDeBloqueDto> {
    return this.svc.dias({ bloque });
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

  /**
   * `[CSU.43]` Valida los tickets marcados ANTES de convertir: la misma regla que confirmar, sin escribir nada. Pide la
   * llave de convertir porque es un paso de convertir (quien sólo ve, ve la simulación del día en `dia`).
   */
  @Post('validar')
  @HttpCode(200)
  @RequirePermissions(Permission.FINANCE_CORTES_CONVERTIR)
  @ApiOperation({ summary: '[CSU.43] Valida los tickets marcados de un día: de cada uno, si se convertiría ahora y por qué no, y la póliza de los que sí (CSU.35 y la simulación otra vez, y la bitácora). No escribe nada.' })
  validar(@Body() body: ValidarSeleccionSinFacturaBody): Promise<ValidacionSeleccionSinFacturaDto> {
    return this.svc.validar(body);
  }

  /**
   * ⛔ El cuerpo dice QUÉ día y, desde `[CSU.43]`, qué tickets marcó la persona: el servicio vuelve a correr CSU.35 y la
   * simulación y encola, de eso, lo que HOY es convertible.
   */
  @Post('confirmar')
  @HttpCode(200)
  @RequirePermissions(Permission.FINANCE_CORTES_CONVERTIR)
  @ApiOperation({ summary: '[CSU.44] Confirma los tickets marcados de un corte. Encola los que Kepler registra pagados por completo en efectivo y cumplen las reglas de conversión. Los demás vuelven con su motivo.' })
  confirmar(@Body() body: ConfirmarDiaSinFacturaBody, @Req() req: AuthedRequest): Promise<ConfirmarDiaSinFacturaDto> {
    const id = req.user?.id ?? req.user?.sub ?? null;
    return this.svc.confirmar(body, { id: id && UUID.test(id) ? id : null, nombre: req.user?.username || 'sin usuario' });
  }
}
