import { Injectable } from '@nestjs/common';
import { TenantKnexService, TenantContextService, todayMx } from '@megadulces/platform-core';
import { leerPropuesta, type PropuestaComisiones } from './comisiones-kepler.query';

/**
 * `[CB.62]` C2 de SÓLO LECTURA: la propuesta de las comisiones de la terminal que irían a Kepler, con lo que
 * Finanzas ya capturó a mano y lo que queda por revisar. No escribe en Kepler ni en la Suite.
 *
 * Pide sólo los dos globales de platform-core, como `EstadoDeCuentaService` (el candado de arranque lo cuenta).
 */
@Injectable()
export class ComisionesKeplerService {
  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
  ) {}

  /**
   * Los últimos `dias` (1–180, 14 por defecto) de la descarga del banco. Medido en prod: 143 ms con oct–nov.
   *
   * ⛔ `[CB.62.29]` El techo era **45** mientras `diasDelAutomatismo` topaba a 180 y el worker pedía 75: la
   * ventana real era un mes y medio y nada lo decía. Dos techos distintos para el mismo número es un número
   * que miente; ahora los dos son 180 y la configuración significa lo que dice.
   */
  async propuesta(dias = 14, hoy = todayMx()): Promise<PropuestaComisiones> {
    const tenantId = this.tenantCtx.requireTenantId();
    const ventana = Math.min(Math.max(1, Math.trunc(dias) || 14), 180);
    const d = new Date(`${hoy}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - ventana);
    const desde = d.toISOString().slice(0, 10);
    return this.tk.run((trx) => leerPropuesta(trx, tenantId, desde, hoy));
  }
}
