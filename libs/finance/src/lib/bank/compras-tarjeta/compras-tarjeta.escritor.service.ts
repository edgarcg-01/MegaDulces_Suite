import { Injectable } from '@nestjs/common';
import { TenantContextService, todayMx } from '@megadulces/platform-core';

import { KeplerGastoSinkAdapter } from '../../expense-proofs/comprobacion-kepler/kepler-gasto-sink.adapter';
import { KeplerSolicitudGastoSinkAdapter } from '../../expense-proofs/solicitud-kepler/kepler-solicitud-gasto-sink.adapter';
import { KeplerPagoSinkAdapter } from '../../payment-calendar/kepler-pago/kepler-pago-sink.adapter';
import { correrPasada, escrituraAutomaticaDeCompras, escrituraDeComprasEncendida, type ResultadoPasadaCompras } from './compras-tarjeta.motor';
import { ComprasTarjetaService, horaMx } from './compras-tarjeta.service';

/**
 * `[CB.112]` C2 — **Escribe en Kepler las compras con tarjeta que una persona confirmó** (DTJ5).
 *
 * ⛔ No escribe él: encadena a los tres escritores que ya existen (solicitud, gasto, pago), como las comisiones de
 * `[CB.62.4]`. Las reglas viven en `compras-tarjeta.motor.ts`, puras o detrás de `dep`; esto sólo ata el tenant, el
 * dial y los escritores. Los adaptadores vienen de los módulos que importa `FinanceBankModule`, igual que en
 * comisiones (declararlos en `providers` abriría una segunda conexión por servidor).
 *
 * ⛔ No tiene puerta HTTP: la corre el oyente del worker (`ComprasTarjetaAvisoService`) con cada carga del banco y con
 * cada confirmación (D6: «que todo sea 100 % automático»). El único toque humano es la confirmación del reparto.
 */
@Injectable()
export class ComprasTarjetaEscritorService {
  constructor(
    private readonly tenantCtx: TenantContextService,
    private readonly lectura: ComprasTarjetaService,
    private readonly solicitudes: KeplerSolicitudGastoSinkAdapter,
    private readonly gastos: KeplerGastoSinkAdapter,
    private readonly pagos: KeplerPagoSinkAdapter,
  ) {}

  /** Las variables de entorno en un getter, no en el constructor (#414). */
  protected get env(): Readonly<Record<string, string | undefined>> { return process.env; }

  pasada(hoy = todayMx()): Promise<ResultadoPasadaCompras> {
    const tenantId = this.tenantCtx.requireTenantId();
    return correrPasada({
      ...this.lectura.dependencias(tenantId),
      encendida: escrituraDeComprasEncendida(this.env),
      // DTJ5 «sin intervención» (Edgar, 2026-12-07): la propuesta completa se escribe sola. Dial aparte, nace apagado.
      automatico: escrituraAutomaticaDeCompras(this.env),
      escritores: { solicitudes: this.solicitudes, gastos: this.gastos, pagos: this.pagos },
    }, hoy, horaMx());
  }
}
