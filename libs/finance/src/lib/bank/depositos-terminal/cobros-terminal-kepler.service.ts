import { BadRequestException, Injectable } from '@nestjs/common';
import { TenantContextService, TenantKnexService, todayMx } from '@megadulces/platform-core';
import type { CobrosTerminalKeplerDto } from '@megadulces/contracts';

import { KeplerCobroSinkAdapter } from '../../customer-ledger/kepler-cobro-sink.adapter';
import { leerHechosDeDepositosTerminal } from './depositos-terminal.query';
import { correrPasada, leerEstado, type DependenciasPasada, type ResultadoPasadaCobrosTerminal } from './cobros-terminal.motor';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * `[CB.103.1]` — **Los cobros de terminal que la Suite escribe en Kepler: la pasada y su lectura.** Cablea el motor
 * (`cobros-terminal.motor.ts`) con la transacción del tenant, el lector del ODS y el escritor de `[CB.103]` (el mismo
 * `KeplerCobroSinkAdapter` de `[CC.33]`: una sola instancia, un solo pozo de conexiones por Kepler de sucursal).
 * Plan: docs/IMPLEMENTACION/FASES/FASE_CB_ANEXO_DEPOSITOS_DE_TERMINAL.md §4 C2.
 */
@Injectable()
export class CobrosTerminalKeplerService {
  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly kepler: KeplerCobroSinkAdapter,
  ) {}

  private dependencias(tenantId: string): DependenciasPasada {
    return {
      tenantId,
      run: (fn) => this.tk.run(tenantId, fn),
      leerHechos: (trx, rango) => leerHechosDeDepositosTerminal(trx, tenantId, rango),
      escritor: this.kepler,
    };
  }

  /**
   * La pasada: escribe en Kepler los cobros de terminal que el banco y el arqueo prueban, y vigila que la tienda no vuelva
   * a cobrar lo ya escrito. Idempotente. `[CB.103.3]` Con las nueve apagadas también pide el tenant: el vigía mira si la
   * bitácora tiene algo escrito (una consulta a una tabla chica) y, si no, termina sin leer los hechos.
   */
  async pasada(hoy = todayMx()): Promise<ResultadoPasadaCobrosTerminal> {
    return correrPasada(this.dependencias(this.tenantCtx.requireTenantId()), hoy);
  }

  /** `GET finance/bank/cobros-terminal`. Sólo lee. */
  async estado(desde: string, hasta: string): Promise<CobrosTerminalKeplerDto> {
    if (!FECHA.test(desde) || !FECHA.test(hasta) || desde > hasta) throw new BadRequestException('date_from y date_to: YYYY-MM-DD, en orden');
    return leerEstado(this.dependencias(this.tenantCtx.requireTenantId()), desde, hasta);
  }
}
