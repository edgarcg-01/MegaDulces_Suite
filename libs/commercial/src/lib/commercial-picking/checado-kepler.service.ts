import { Injectable, Logger } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantKnexService, todayMx } from '@megadulces/platform-core';

import { KeplerPedidoChecadoAdapter } from './kepler-pedido-checado.adapter';
import { interruptorDe, pasadaDeBandeja, type ResultadoPasadaEstatus } from './kepler-bandeja-estatus';

const TABLA = 'commercial.order_check_kepler_writes';
export const TIPO_INTERRUPTOR_CHECADO = 'checado_pedido';

/** Lo que `terminar` sabe del checado al cerrarlo. */
export interface ChecadoTerminado {
  check_id: string;
  sucursal: string | null;
  serie: number | null;
  folio: string | null;
  renglones: number;
  diferencias: number;
  checked_by: string;
}

/** `[GP.12.4]` Por qué un checado no entra a la bandeja (para el log). `null` = sí entra. */
export function porQueNoSeEncola(c: ChecadoTerminado, interruptor: { encendida: boolean } | null): string | null {
  if (c.diferencias > 0) return 'salió con diferencias (segundo tiempo de D27: no se escribe todavía)';
  if (!interruptor) return `la sucursal ${c.sucursal ?? '?'} no tiene interruptor de checado (apagada)`;
  if (!interruptor.encendida) return `el interruptor de checado de la ${c.sucursal ?? '?'} está apagado`;
  if (!c.sucursal || !/^\d{2}$/.test(c.sucursal)) return 'el checado no trae la sucursal del pedido';
  if (!c.serie || c.serie <= 0) return 'el checado no trae la serie del pedido';
  if (!llaveFolio(c.folio)) return 'el checado no trae un folio válido';
  if (c.renglones <= 0) return 'el checado no tiene renglones';
  return null;
}

/** El folio como lo guarda Kepler: 7 dígitos. `null` si no es un folio. */
export function llaveFolio(folio: string | null): string | null {
  const f = String(folio ?? '').trim();
  return /^\d{1,7}$/.test(f) ? f.padStart(7, '0') : null;
}

export type ResultadoPasadaChecado = ResultadoPasadaEstatus;

/**
 * `[GP.12.4]` — **La bandeja del CHECADO hacia Kepler.**
 *
 * `encolar` corre DENTRO de la transacción de `terminar` (ley 6: si el checado se guarda, su escritura queda pedida;
 * si no, nada). `pasada` la lleva a Kepler sucursal por sucursal, con su interruptor y su tope del día, reclamando cada
 * renglón antes de escribir (dos pasadas a la vez no escriben el mismo). Modelo: `tickets-sin-factura` (CSU.41).
 */
@Injectable()
export class ChecadoKeplerService {
  private readonly logger = new Logger(ChecadoKeplerService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly kepler: KeplerPedidoChecadoAdapter,
  ) {}

  private interruptor(trx: Knex.Transaction, tenantId: string, sucursal: string | null) {
    return interruptorDe(trx, tenantId, TABLA, TIPO_INTERRUPTOR_CHECADO, sucursal);
  }

  /** Dentro de la transacción de `terminar`. Devuelve si quedó en la bandeja. Nunca tumba el checado. */
  async encolar(trx: Knex.Transaction, tenantId: string, c: ChecadoTerminado): Promise<boolean> {
    const sw = await this.interruptor(trx, tenantId, c.sucursal);
    const no = porQueNoSeEncola(c, sw);
    if (no) {
      if (sw?.encendida) this.logger.warn(`[GP.12.4] checado ${c.check_id} no va a Kepler: ${no}`);
      return false;
    }
    const ins = await trx(TABLA).insert({
      tenant_id: tenantId, check_id: c.check_id, branch: c.sucursal, order_series: c.serie, order_folio: llaveFolio(c.folio),
      lines: c.renglones, checked_by: c.checked_by, checked_at: trx.fn.now(), created_by: c.checked_by, updated_by: c.checked_by,
    }).onConflict(['tenant_id', 'branch', 'order_series', 'order_folio']).ignore().returning('id');
    return ins.length > 0;
  }

  /** Lleva a Kepler lo pendiente del tenant. */
  pasada(tenantId: string, hoy = todayMx()): Promise<ResultadoPasadaChecado> {
    return pasadaDeBandeja(this.tk, tenantId, hoy, {
      tabla: TABLA, tipo: TIPO_INTERRUPTOR_CHECADO, ordenarPor: 'checked_at', etiqueta: '[GP.12.4]',
      escribir: (f, hora) => this.kepler.escribir({ sucursal: f.branch, serie: f.order_series, folio: f.order_folio, renglones: f.lines, hora }),
    }, this.logger);
  }
}
