import {
  Body, Controller, ForbiddenException, Get, HttpCode, Injectable, NotFoundException, Param, Post, Query, UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import type {
  FijarLimiteGaveta, LimiteGavetaGuardado, LimiteGavetaRespuesta, LimitesGavetaRespuesta,
} from '@megadulces/contracts/pos/protocolo-caja';
import {
  composeFreshness, evalInput, Permission, RequireAnyPermission, RequirePermissions, RolesGuard, ScopeService,
  TenantContextService, TenantKnexService, todayMx,
} from '@megadulces/platform-core';
import { sucursalDeCaja } from './pos-libro';
import { fijarLimite, limiteVigente, quitarLimite, reglasDeSucursales, sucursalDeRegla } from './pos-limites';

@Injectable()
export class PosLimitesService {
  constructor(
    private readonly tk: TenantKnexService,
    private readonly ctx: TenantContextService,
    private readonly scope: ScopeService,
  ) {}

  private quien(): string {
    const u = this.ctx.get()?.username?.trim();
    if (!u) throw new ForbiddenException('La sesión no dice quién eres: vuelve a entrar.');
    return u;
  }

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

  /** `[PDV.AUT]` AUT.3 R2 — Las reglas de las sucursales que la persona alcanza, con sus cajas vivas. */
  async listar(): Promise<LimitesGavetaRespuesta> {
    const tenantId = this.ctx.requireTenantId();
    const alcance = await this.scope.current();
    const sucursales = await this.scope.optionsFor(alcance, 'warehouse');
    return this.tk.run(tenantId, (trx) => reglasDeSucursales(trx, tenantId, sucursales, todayMx()));
  }

  /**
   * ⛔ El alcance que se exige es el de LECTURA, no el de escritura, y es a propósito: quien fija el límite es quien
   * supervisa la sucursal (DL2), y Dirección tiene escritura «none» en todas (ID.17: ve la red, no captura en ella).
   * Lo que autoriza el acto es la llave `STORE_POS_LIMITE_FIJAR`, que sólo tienen supervisor, Dirección y superadmin;
   * el alcance de lectura recorta a qué sucursales.
   */
  async fijar(dto: FijarLimiteGaveta): Promise<LimiteGavetaGuardado> {
    const suc = String(dto?.warehouse_code ?? '').trim();
    await this.scope.assertCanRead('warehouse', suc);
    const quien = this.quien();
    const tenantId = this.ctx.requireTenantId();
    return this.tk.run(tenantId, (trx) => fijarLimite(trx, {
      tenantId, id: dto?.id, warehouseCode: suc, deviceId: dto?.device_id, aviso: dto?.aviso, maximo: dto?.maximo,
      motivo: dto?.motivo, quien, hoy: todayMx(),
    }));
  }

  async quitar(id: string, motivo: unknown): Promise<LimiteGavetaGuardado> {
    const tenantId = this.ctx.requireTenantId();
    const suc = await this.tk.run(tenantId, (trx) => sucursalDeRegla(trx, tenantId, id));
    if (!suc) throw new NotFoundException('Ese límite no existe.');
    await this.scope.assertCanRead('warehouse', suc);
    const quien = this.quien();
    return this.tk.run(tenantId, (trx) => quitarLimite(trx, { tenantId, id, motivo, quien, hoy: todayMx() }));
  }
}

/**
 * `[PDV.AUT]` AUT.3 — El límite de efectivo en la gaveta de las cajas (aviso y máximo).
 *
 *  · R1: la caja baja su límite con las llaves que ya leen el estado de una caja (`STORE_POS_LIBRO_SUBIR` o
 *    `STORE_POS_CAJA_REGISTRAR`).
 *  · R2: fijarlo, quitarlo y ver las reglas es de quien supervisa, con `STORE_POS_LIMITE_FIJAR` (DL2: supervisor y
 *    Dirección, no la encargada). Las tres rutas piden la misma llave: ver las reglas sólo sirve para fijarlas.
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

  @Get()
  @RequirePermissions(Permission.STORE_POS_LIMITE_FIJAR)
  @ApiOperation({ summary: 'Las reglas del límite de gaveta de las sucursales que la persona alcanza, con sus cajas vivas.' })
  listar(): Promise<LimitesGavetaRespuesta> {
    return this.service.listar();
  }

  @Post()
  @HttpCode(200)
  @RequirePermissions(Permission.STORE_POS_LIMITE_FIJAR)
  @ApiOperation({
    summary: 'Fijar desde hoy el límite de gaveta de una sucursal o de una de sus cajas',
    description: 'La regla que regía para el mismo alcance termina hoy, o se anula si empezó hoy. Idempotente por `id`.',
  })
  fijar(@Body() dto: FijarLimiteGaveta): Promise<LimiteGavetaGuardado> {
    return this.service.fijar(dto);
  }

  @Post(':id/end')
  @HttpCode(200)
  @RequirePermissions(Permission.STORE_POS_LIMITE_FIJAR)
  @ApiOperation({ summary: 'Quitar desde hoy una regla del límite de gaveta', description: 'Termina hoy, o se anula si empezó hoy. Con motivo.' })
  quitar(@Param('id') id: string, @Body() body: { motivo: string }): Promise<LimiteGavetaGuardado> {
    return this.service.quitar(id, body?.motivo);
  }
}
