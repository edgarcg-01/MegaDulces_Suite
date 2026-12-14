import { BadRequestException, Injectable } from '@nestjs/common';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import type { CobrosClientesDto } from '@megadulces/contracts';

import { armarCobrosClientes } from './cobros-clientes.armado';
import { leerHechosCobrosClientes } from './cobros-clientes.query';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
/** Más de dos meses de depósitos ya no es una bandeja: es un reporte, y lee demasiado. */
const DIAS_MAXIMOS = 62;

/**
 * `[CAU.1.4]` — **Los cobros de clientes que el banco prueba, en sombra.** Sólo lee: la propuesta de cada depósito y lo
 * que la persona ya tecleó en Kepler. La escritura (CAU.1.3) llega con su interruptor, su bitácora y su permiso propio.
 * Plan: docs/IMPLEMENTACION/FASES/FASE_CAU_COBRANZA_AUTOMATICA.md §3 R1.
 */
@Injectable()
export class CobrosClientesService {
  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
  ) {}

  async bandeja(desde: string, hasta: string): Promise<CobrosClientesDto> {
    if (!FECHA.test(desde) || !FECHA.test(hasta) || desde > hasta) throw new BadRequestException('date_from y date_to: YYYY-MM-DD, en orden');
    const dias = (Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) / 86_400_000;
    if (dias > DIAS_MAXIMOS) throw new BadRequestException(`el rango es de ${DIAS_MAXIMOS} días como máximo`);
    const tenantId = this.tenantCtx.requireTenantId();
    const hechos = await this.tk.run(tenantId, (trx) => leerHechosCobrosClientes(trx, tenantId, desde, hasta));
    return armarCobrosClientes(hechos, desde, hasta);
  }
}
