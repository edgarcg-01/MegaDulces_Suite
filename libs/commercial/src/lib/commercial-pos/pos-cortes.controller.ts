import { Controller, Get, Injectable, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CORTES_CAJA_TOPE, type CortesCajaRespuesta } from '@megadulces/contracts/pos/protocolo-caja';
import {
  CANONICAL_PARAM, composeFreshness, evalInput, Permission, RequirePermissions, RolesGuard, ScopeService,
  TenantContextService, TenantKnexService, todayMx,
} from '@megadulces/platform-core';
import { cortesDeCaja, cortesPorCajera } from './pos-cortes';
import { periodoDeExcepciones } from './pos-excepciones.controller';

@Injectable()
export class PosCortesService {
  constructor(private readonly tk: TenantKnexService, private readonly ctx: TenantContextService) {}

  async listar(periodo: { desde: string; hasta: string }, warehouse_codes: string[] | null): Promise<CortesCajaRespuesta> {
    const tenantId = this.ctx.requireTenantId();
    const filtro = { ...periodo, warehouse_codes };
    const { cajeras, ultimo_recibido, cortes, completos } = await this.tk.run(tenantId, async (trx) => ({
      ...(await cortesPorCajera(trx, tenantId, filtro)),
      ...(await cortesDeCaja(trx, tenantId, filtro, CORTES_CAJA_TOPE)),
    }));
    return {
      ...periodo,
      cajeras,
      cortes,
      cortes_completos: completos,
      generated_at: new Date().toISOString(),
      // Sin cortes en el periodo no hay edad que dar (`unknown`), no «fresco».
      freshness: composeFreshness([evalInput('commercial.pos_events', 'Cortes de las cajas de la Suite', ultimo_recibido, 24)]),
    };
  }
}

/**
 * `[PDV.AUT]` AUT.2 R2 — Los cortes de la caja de la Suite por cajera: contado contra lo esperado, del libro de la caja,
 * sin Kepler. La misma llave y el mismo periodo que las excepciones (`RECONCILIATION_VER`): lo ve quien supervisa los
 * arqueos, nunca la cajera (el corte es ciego). Se recorta al alcance de sucursales.
 */
@ApiTags('commercial-pos')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('commercial/pos/shift-closings')
export class PosCortesController {
  constructor(private readonly service: PosCortesService, private readonly scope: ScopeService) {}

  @Get()
  @RequirePermissions(Permission.RECONCILIATION_VER)
  @ApiQuery({ name: CANONICAL_PARAM.warehouse, required: false, description: 'Sucursal o CSV. Se recorta a tu alcance.' })
  @ApiQuery({ name: 'from', required: false, description: 'Desde (AAAA-MM-DD, México). Sin él, hoy.' })
  @ApiQuery({ name: 'to', required: false, description: 'Hasta (AAAA-MM-DD, inclusive). Sin él, el mismo día.' })
  @ApiOperation({ summary: 'Cortes de la caja de la Suite por cajera (contado contra lo esperado), del libro de la caja.' })
  async listar(@Query() query: Record<string, unknown>): Promise<CortesCajaRespuesta> {
    const periodo = periodoDeExcepciones(query['from'], query['to'], todayMx());
    const warehouse_codes = await this.scope.readParam(query, 'warehouse', 'commercial/pos/shift-closings');
    return this.service.listar(periodo, warehouse_codes);
  }
}
