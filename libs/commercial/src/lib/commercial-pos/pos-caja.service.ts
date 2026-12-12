import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ScopeService, TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import type { RespuestaLoteCaja } from '@megadulces/contracts/pos/protocolo-caja';
import {
  darDeBajaDispositivo, estadoDeCaja, ingerirLoteCaja, listarDispositivos, registrarDispositivo, sucursalDeCaja,
  type CajaDeSucursal,
} from './pos-libro';

export interface RegistrarCajaDto {
  /** El id lo genera la caja (UUID) y lo guarda en su base local: es el mismo con que firma su libro. */
  device_id: string;
  /** Código de la sucursal. Viaja explícito, nunca se deduce del usuario. */
  warehouse_code: string;
  /** Cómo la llaman en la sucursal («Caja 2», «Mostrador»). */
  label: string;
}

export interface EstadoCaja { device_id: string; marca: number; max: number; huecos: number[] }

/**
 * `[PDV.R0b]` — El libro de la caja, por HTTP.
 *
 * ── El alcance se verifica ANTES de tocar el libro ───────────────────────────────────────────
 * El permiso dice «puede subir un libro»; el alcance dice «de QUÉ sucursal» (ADR-050). La sucursal de una caja
 * registrada se lee de la base, nunca del cuerpo: el cuerpo la repite en cada evento y el libro la compara, pero quien
 * decide si esta persona puede escribir ahí es la caja guardada. La columna no se puede cambiar (app_runtime no tiene
 * UPDATE sobre ella), así que no hay carrera entre leerla y escribir.
 *
 * ── Una caja que no está registrada ──────────────────────────────────────────────────────────
 * Subir su libro no da 404: cada evento vuelve rechazado con `dispositivo_no_registrado`, que es lo que el protocolo
 * promete y lo que la caja conserva. Registrarla es otro acto, con otra llave.
 *
 * ── Quién ────────────────────────────────────────────────────────────────────────────────────
 * Quien registra, da de baja o sube sale de la sesión. El `actor` de cada evento lo pone la caja y puede ser otra
 * persona (la cajera que vendió sin red mientras otra sube): por eso el libro guarda los dos.
 */
@Injectable()
export class PosCajaService {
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

  private async sucursalOError(deviceId: string): Promise<string> {
    const suc = await this.tk.run((trx) => sucursalDeCaja(trx, this.ctx.requireTenantId(), deviceId));
    if (!suc) throw new NotFoundException('Esa caja no está registrada.');
    return suc;
  }

  async registrar(dto: RegistrarCajaDto): Promise<{ nuevo: boolean }> {
    const suc = String(dto?.warehouse_code ?? '').trim();
    await this.scope.assertCanWrite('warehouse', suc);
    const quien = this.quien();
    const tenantId = this.ctx.requireTenantId();
    return this.tk.run(tenantId, (trx) => registrarDispositivo(trx, {
      tenantId, deviceId: String(dto?.device_id ?? ''), warehouseCode: suc, label: String(dto?.label ?? ''), registradoPor: quien,
    }));
  }

  async listar(warehouseCode: string): Promise<CajaDeSucursal[]> {
    const suc = String(warehouseCode ?? '').trim();
    await this.scope.assertCanRead('warehouse', suc);
    const tenantId = this.ctx.requireTenantId();
    return this.tk.run(tenantId, (trx) => listarDispositivos(trx, tenantId, suc));
  }

  async darDeBaja(deviceId: string, motivo: string): Promise<{ retired_at: string }> {
    const suc = await this.sucursalOError(deviceId);
    await this.scope.assertCanWrite('warehouse', suc);
    const quien = this.quien();
    const tenantId = this.ctx.requireTenantId();
    return this.tk.run(tenantId, (trx) => darDeBajaDispositivo(trx, { tenantId, deviceId, motivo: String(motivo ?? ''), porQuien: quien }));
  }

  async estado(deviceId: string): Promise<EstadoCaja> {
    const suc = await this.sucursalOError(deviceId);
    await this.scope.assertCanRead('warehouse', suc);
    const tenantId = this.ctx.requireTenantId();
    const e = await this.tk.run(tenantId, (trx) => estadoDeCaja(trx, tenantId, deviceId));
    return { device_id: deviceId, ...e };
  }

  async subir(deviceId: string, eventos: unknown[]): Promise<RespuestaLoteCaja> {
    const tenantId = this.ctx.requireTenantId();
    const suc = await this.tk.run(tenantId, (trx) => sucursalDeCaja(trx, tenantId, deviceId));
    if (suc) await this.scope.assertCanWrite('warehouse', suc);
    const quien = this.quien();
    return this.tk.run(tenantId, (trx) => ingerirLoteCaja(trx, { tenantId, deviceId, eventos, subidoPor: quien }));
  }
}
