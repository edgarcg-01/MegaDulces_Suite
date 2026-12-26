import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequirePermissions, RolesGuard } from '@megadulces/platform-core';
import type { GlobalDeMasListaDto } from '@megadulces/contracts';

import { GlobalDeMasService } from './global-de-mas.service';

/**
 * `[NCC.R1]` — **Lo que la factura global de contado facturó de más por piezas devueltas** (FASE_NCC §3), para las notas de
 * compensación de Contabilidad. Sólo lee. Con el permiso y el alcance de la pestaña Factura global, que lee los mismos documentos.
 */
@ApiTags('finance-cortes-sucursales')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('finance/cortes-sucursales/global-de-mas')
export class GlobalDeMasController {
  constructor(private readonly svc: GlobalDeMasService) {}

  @Get()
  @RequirePermissions(Permission.FINANCE_CORTES_VER)
  @ApiOperation({ summary: '[NCC.R1] Por sucursal y mes de la global: lo que facturó de más por piezas devueltas en caja, por global (con su folio fiscal y las notas de crédito que ya la citan) y por ticket. Sólo lee. Filtros: from y to, días de la global (AAAA-MM-DD, 92 días o menos; sin ellos, los tres meses de calendario hasta hoy: del primero de hace dos meses a hoy).' })
  lista(@Query('from') from?: string, @Query('to') to?: string): Promise<GlobalDeMasListaDto> {
    return this.svc.lista({ from, to });
  }
}
