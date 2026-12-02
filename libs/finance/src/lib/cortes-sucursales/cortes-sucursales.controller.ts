import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RolesGuard, RequirePermissions, Permission } from '@megadulces/platform-core';
import type { CortesLlegadaAnexo, CortesSucursalesResponse, FacturasContadoResponse } from '@megadulces/contracts';
import { CortesSucursalesService } from './cortes-sucursales.service';

/**
 * `[CSU.1]` Cortes/Sucursales: corte de caja POS (`U-D-23`, cliente CONTADO) → cobros aplicados →
 * arqueo del turno. Sólo lectura sobre Kepler: el cobro se sigue capturando en el ERP.
 */
@ApiTags('finance-cortes-sucursales')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('finance/cortes-sucursales')
export class CortesSucursalesController {
  constructor(private readonly svc: CortesSucursalesService) {}

  @Get()
  @RequirePermissions(Permission.FINANCE_CORTES_VER)
  @ApiOperation({ summary: 'Cortes de caja POS por sucursal con su cobro y su arqueo. Filtros: month (AAAA-MM, default mes en curso) o from+to (AAAA-MM-DD). llegada=aparte: sin la llegada al banco ni la venta del turno (van en GET llegada).' })
  list(
    @Query('month') month?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('llegada') llegada?: string,
  ): Promise<CortesSucursalesResponse> {
    return this.svc.list({ month, from, to, llegada });
  }

  /**
   * `[CSU.33]` La llegada al banco y la venta del turno de los MISMOS cortes, aparte, para que la lista no las espere.
   * Mismo permiso y mismo alcance que la lista.
   */
  @Get('llegada')
  @RequirePermissions(Permission.FINANCE_CORTES_VER)
  @ApiOperation({ summary: 'La llegada al banco de cada depósito y la venta del turno de cada corte del periodo (el anexo de la lista pedida con llegada=aparte). Filtros: month o from+to.' })
  llegada(
    @Query('month') month?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<CortesLlegadaAnexo> {
    return this.svc.llegada({ month, from, to });
  }

  /**
   * `[CSU.30]` Facturas de contado por tipo, con sus notas de crédito y el corte de su turno (y si su dinero llegó).
   * Mismo permiso y alcance que la lista: una sucursal fuera del alcance es 403.
   */
  @Get('facturas')
  @RequirePermissions(Permission.FINANCE_CORTES_VER)
  @ApiOperation({ summary: 'Facturas de contado (U-D-5, U-D-12) por tipo, con sus notas y el corte de su turno. Filtros: month o from+to; sucursal (código, opcional); corte (clave, opcional: las facturas de su turno).' })
  facturas(
    @Query('month') month?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('sucursal') sucursal?: string,
    @Query('corte') corte?: string,
  ): Promise<FacturasContadoResponse> {
    return this.svc.facturas({ month, from, to, sucursal, corte });
  }
}
