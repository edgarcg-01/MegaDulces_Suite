import { Controller, Get, Injectable, NotFoundException, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { LimiteGavetaRespuesta } from '@megadulces/contracts/pos/protocolo-caja';
import {
  composeFreshness, evalInput, Permission, RequireAnyPermission, RolesGuard, ScopeService, TenantContextService,
  TenantKnexService, todayMx,
} from '@megadulces/platform-core';
import { sucursalDeCaja } from './pos-libro';
import { limiteVigente } from './pos-limites';

@Injectable()
export class PosLimitesService {
  constructor(
    private readonly tk: TenantKnexService,
    private readonly ctx: TenantContextService,
    private readonly scope: ScopeService,
  ) {}

  /** El límite que rige hoy (México) para la caja; `limite: null` si nadie lo ha fijado. */
  async vigente(deviceId: string): Promise<LimiteGavetaRespuesta> {
    const tenantId = this.ctx.requireTenantId();
    const id = String(deviceId ?? '').trim();
    // La sucursal sale del equipo registrado (y aquí se valida el UUID): el alcance se verifica antes de leer.
    const suc = await this.tk.run(tenantId, (trx) => sucursalDeCaja(trx, tenantId, id));
    if (!suc) throw new NotFoundException('Esa caja no está registrada.');
    await this.scope.assertCanRead('warehouse', suc);
    const fecha = todayMx();
    const r = await this.tk.run(tenantId, (trx) => limiteVigente(trx, tenantId, id, fecha));
    if (!r) throw new NotFoundException('Esa caja no está registrada.');
    const leido = new Date().toISOString();
    // La regla vive en una tabla de la Suite y se leyó en esta misma consulta: el dato es de este momento.
    return {
      device_id: id, warehouse_code: r.warehouse_code, fecha, limite: r.limite, generated_at: leido,
      freshness: composeFreshness([evalInput('commercial.pos_cash_limits', 'Límite de gaveta de la caja', leido, 24)]),
    };
  }
}

/**
 * `[PDV.AUT]` AUT.3 R1 — La caja baja su límite de gaveta (aviso y máximo de efectivo) y lo guarda para trabajar sin
 * red. Lo lee quien opera la caja (`STORE_POS_LIBRO_SUBIR`) o quien la registra (`STORE_POS_CAJA_REGISTRAR`), las
 * mismas llaves que leen el estado de una caja. Fijar o cerrar un límite es otro acto, con su propia llave (R2).
 */
@ApiTags('commercial-pos')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('commercial/pos/cash-limits')
export class PosLimitesController {
  constructor(private readonly service: PosLimitesService) {}

  @Get('current')
  @RequireAnyPermission(Permission.STORE_POS_LIBRO_SUBIR, Permission.STORE_POS_CAJA_REGISTRAR)
  @ApiQuery({ name: 'device_id', required: true, description: 'El id (UUID) de la caja registrada.' })
  @ApiOperation({ summary: 'El límite de gaveta que rige hoy para una caja (la regla del equipo gana sobre la de la sucursal).' })
  vigente(@Query('device_id') deviceId: string): Promise<LimiteGavetaRespuesta> {
    return this.service.vigente(deviceId);
  }
}
