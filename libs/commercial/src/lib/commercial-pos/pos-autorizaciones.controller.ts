import { Body, Controller, ForbiddenException, Get, HttpCode, Injectable, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { LlavesDeAutorizacion, MiAutorizacion, PedirAutorizacion, RegistrarTelefono, RespuestaAutorizacion } from '@megadulces/contracts/pos/autorizacion-caja';
import {
  isPlatformAdminRole, Permission, PermissionsCacheService, RequirePermissions, RolesGuard, ScopeService, TenantContextService, TenantKnexService,
} from '@megadulces/platform-core';
import { prendidaEn } from './pos-a-distancia';
import { PosADistanciaAvisos } from './pos-a-distancia-avisos';
import { autorizar, fijarPin, llavesDeSucursal, miAutorizacion, quitarTelefono, registrarTelefono, type PuedeAutorizar } from './pos-autorizaciones';

@Injectable()
export class PosAutorizacionesService {
  constructor(
    private readonly tk: TenantKnexService,
    private readonly ctx: TenantContextService,
    private readonly scope: ScopeService,
    private readonly permisos: PermissionsCacheService,
    private readonly avisos: PosADistanciaAvisos,
  ) {}

  yo(): { tenantId: string; userId: string; username: string } {
    const c = this.ctx.get();
    const username = c?.username?.trim().toUpperCase();
    if (!c?.userId || !username) throw new ForbiddenException('La sesión no dice quién eres: vuelve a entrar.');
    return { tenantId: this.ctx.requireTenantId(), userId: c.userId, username };
  }

  /** La llave del acto y la sucursal en su alcance, medidas AHORA (no cuando registró el teléfono). */
  puedeEn(tenantId: string, suc: string): PuedeAutorizar {
    return async (userId, roleName) => {
      if (!isPlatformAdminRole(roleName) && (await this.permisos.getPermissionsForUser(userId, tenantId, roleName))[Permission.STORE_POS_AUTORIZAR] !== true) return false;
      return this.scope.canRead(await this.scope.forUser(tenantId, userId, roleName), 'warehouse', suc);
    };
  }

  mia(): Promise<MiAutorizacion> {
    const q = this.yo();
    return this.tk.run(q.tenantId, (trx) => miAutorizacion(trx, q));
  }

  async telefono(b: RegistrarTelefono): Promise<MiAutorizacion> {
    const q = this.yo();
    const [antes, m] = await this.tk.run(q.tenantId, async (trx) => {
      const previo = (await miAutorizacion(trx, q)).telefono;
      await registrarTelefono(trx, q, b?.public_key, b?.label);
      return [previo, await miAutorizacion(trx, q)] as const;
    });
    if (antes && m.telefono && antes.key_code !== m.telefono.key_code) void this.avisos.otroTelefono(q.userId, m.telefono.label);
    return m;
  }

  quitarTelefono(): Promise<MiAutorizacion> {
    const q = this.yo();
    return this.tk.run(q.tenantId, async (trx) => { await quitarTelefono(trx, q); return miAutorizacion(trx, q); });
  }

  pin(pin: unknown): Promise<MiAutorizacion> {
    const q = this.yo();
    return this.tk.run(q.tenantId, async (trx) => { await fijarPin(trx, q, pin); return miAutorizacion(trx, q); });
  }

  async llaves(warehouseCode: string): Promise<LlavesDeAutorizacion> {
    const suc = String(warehouseCode ?? '').trim();
    await this.scope.assertCanRead('warehouse', suc);
    const tenantId = this.ctx.requireTenantId();
    const r = await this.tk.run(tenantId, async (trx) => ({
      ...(await llavesDeSucursal(trx, tenantId, this.puedeEn(tenantId, suc))), a_distancia: await prendidaEn(trx, tenantId, suc),
    }));
    const leido = new Date().toISOString();
    return { warehouse_code: suc, ...r, generated_at: leido, data_as_of: leido };
  }

  async autorizar(p: PedirAutorizacion): Promise<RespuestaAutorizacion> {
    const suc = String(p?.warehouse_code ?? '').trim();
    await this.scope.assertCanRead('warehouse', suc);
    const q = this.yo();
    return this.tk.run(q.tenantId, (trx) => autorizar(trx, { ...q, p: { ...p, warehouse_code: suc, device_id: p.device_id || null }, puede: this.puedeEn(q.tenantId, suc) }));
  }
}

/**
 * `[PDV.QR]` DH — Dos puertas distintas (ley 8): registrar el teléfono y el PIN es de quien AUTORIZA (`STORE_POS_AUTORIZAR`);
 * pedir la autorización es de la caja, con la llave con que sube su libro (`STORE_POS_LIBRO_SUBIR`).
 */
@ApiTags('commercial-pos')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('commercial/pos/approvals')
export class PosAutorizacionesController {
  constructor(private readonly service: PosAutorizacionesService) {}

  @Get('me')
  @RequirePermissions(Permission.STORE_POS_AUTORIZAR)
  @ApiOperation({ summary: 'Mi teléfono registrado para autorizar en la caja y si tengo PIN de respaldo.' })
  mia(): Promise<MiAutorizacion> { return this.service.mia(); }

  @Post('phone')
  @HttpCode(200)
  @RequirePermissions(Permission.STORE_POS_AUTORIZAR)
  @ApiOperation({ summary: 'Registrar este teléfono para autorizar', description: 'Guarda su llave pública (P-256, base64). El teléfono anterior deja de servir.' })
  telefono(@Body() b: RegistrarTelefono): Promise<MiAutorizacion> { return this.service.telefono(b); }

  @Post('phone/revoke')
  @HttpCode(200)
  @RequirePermissions(Permission.STORE_POS_AUTORIZAR)
  @ApiOperation({ summary: 'Quitar mi teléfono: sus códigos dejan de servir.' })
  quitarTelefono(): Promise<MiAutorizacion> { return this.service.quitarTelefono(); }

  @Post('pin')
  @HttpCode(200)
  @RequirePermissions(Permission.STORE_POS_AUTORIZAR)
  @ApiOperation({ summary: 'Crear o cambiar mi PIN de respaldo (seis números). Se guarda su huella, nunca los números.' })
  pin(@Body() b: { pin: string }): Promise<MiAutorizacion> { return this.service.pin(b?.pin); }

  @Get('keys')
  @RequirePermissions(Permission.STORE_POS_LIBRO_SUBIR)
  @ApiOperation({ summary: 'Las llaves públicas de quienes autorizan en una sucursal, para comprobar un código sin red.' })
  llaves(@Query('warehouse_code') warehouseCode: string): Promise<LlavesDeAutorizacion> { return this.service.llaves(warehouseCode); }

  @Post()
  @HttpCode(200)
  @RequirePermissions(Permission.STORE_POS_LIBRO_SUBIR)
  @ApiOperation({
    summary: 'Autorizar un acto de la caja con el código del teléfono o el PIN de respaldo',
    description: 'Contesta 200 también cuando no autoriza, con el motivo: cada intento queda anotado. Idempotente por id.',
  })
  autorizar(@Body() p: PedirAutorizacion): Promise<RespuestaAutorizacion> { return this.service.autorizar(p); }
}
