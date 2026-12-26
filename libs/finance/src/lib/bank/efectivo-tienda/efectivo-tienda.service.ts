import { BadRequestException, Injectable } from '@nestjs/common';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import type { EfectivoTiendaDto, ReferenciasDeDepositoDto } from '@megadulces/contracts';

import { armarEfectivoTienda } from './efectivo-tienda.armador';
import { leerHechosEfectivoTienda } from './efectivo-tienda.query';
import { VENTANA_LLAVE_DIAS } from './efectivo-tienda.llave';
import { leerDiasParaDepositar } from './referencias.query';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
/** El rango más largo que se lee de una vez: dos meses de descarga (la pestaña pide uno). */
const MAX_DIAS = 62;

/**
 * `[CB.132.1]` — **El efectivo de las tiendas, leído por su llave.** Sólo lee, dentro de la transacción del tenant.
 * Plan: docs/IMPLEMENTACION/FASES/FASE_CB_ANEXO_EFECTIVO_DE_TIENDA_2026-12-09.md §8.
 */
@Injectable()
export class EfectivoTiendaService {
  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
  ) {}

  /** `GET finance/bank/efectivo-tienda`. */
  async estado(desde: string, hasta: string): Promise<EfectivoTiendaDto> {
    if (!FECHA.test(desde) || !FECHA.test(hasta) || desde > hasta) throw new BadRequestException('date_from y date_to: YYYY-MM-DD, en orden');
    if ((Date.parse(hasta) - Date.parse(desde)) / 86_400_000 > MAX_DIAS) throw new BadRequestException(`El rango va hasta ${MAX_DIAS} días`);
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(tenantId, async (trx) => armarEfectivoTienda(await leerHechosEfectivoTienda(trx, tenantId, { desde, hasta })));
  }

  /**
   * `[CB.132.3]` `GET finance/bank/efectivo-tienda/referencias` — con qué número deposita la tienda.
   *
   * @param sucursales Lo que ya recortó `ScopeService`: `null` = sin recorte (alcance `all`).
   * @param hoy El día de México, de `todayMx()`.
   */
  async referencias(sucursales: string[] | null, hoy: string): Promise<ReferenciasDeDepositoDto> {
    const tenantId = this.tenantCtx.requireTenantId();
    const leido = await this.tk.run(tenantId, async (trx) => leerDiasParaDepositar(trx, sucursales, hoy));
    return { dias: leido.dias, sucursales: leido.sucursales, ventana_dias: VENTANA_LLAVE_DIAS, arqueo_hasta: leido.arqueoHasta };
  }
}
