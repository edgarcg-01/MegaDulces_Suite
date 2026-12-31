import { Injectable } from '@nestjs/common';
import type { AsignarTarjetaBody, BajaDeTarjetaBody, GuardarTarjetaDto, PersonaParaTarjetaDto, TarjetasDeEmpresaDto } from '@megadulces/contracts';
import { TenantContextService, TenantKnexService, todayMx } from '@megadulces/platform-core';

import { asignarTarjeta, darDeBaja, leerPersonas, leerTarjetas, type QuienConfirma } from './compras-tarjeta.tarjetas.repo';

/** `[CB.118]` Qué tarjeta es cada una, de qué sucursal y quién la trae. No escribe en Kepler. */
@Injectable()
export class TarjetasEmpresaService {
  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
  ) {}

  leer(hoy = todayMx()): Promise<TarjetasDeEmpresaDto> {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(tenantId, (trx) => leerTarjetas(trx, tenantId, hoy));
  }

  personas(): Promise<PersonaParaTarjetaDto[]> {
    return this.tk.run(this.tenantCtx.requireTenantId(), (trx) => leerPersonas(trx));
  }

  asignar(body: Partial<AsignarTarjetaBody>, quien: QuienConfirma, hoy = todayMx()): Promise<GuardarTarjetaDto> {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(tenantId, (trx) => asignarTarjeta(trx, tenantId, body, quien, hoy));
  }

  baja(body: Partial<BajaDeTarjetaBody>, quien: QuienConfirma, hoy = todayMx()): Promise<GuardarTarjetaDto> {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(tenantId, (trx) => darDeBaja(trx, tenantId, body, quien, hoy));
  }
}
