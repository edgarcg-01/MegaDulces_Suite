import { Injectable, Logger } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantKnexService, todayMx } from '@megadulces/platform-core';

import { KeplerPedidoEmbarcadoAdapter } from './kepler-pedido-embarcado.adapter';
import { interruptorDe, pasadaDeBandeja, type ResultadoPasadaEstatus } from './kepler-bandeja-estatus';

const TABLA = 'commercial.order_ship_kepler_writes';
const TABLA_CHECADO = 'commercial.order_check_kepler_writes';
export const TIPO_INTERRUPTOR_EMBARCADO = 'embarcado_pedido';

/** Un pedido de la carga, con lo que se sabe de su CHECADO en Kepler. */
export interface PedidoCargado {
  check_id: string;
  /** La fila de la bandeja de CHECADO (GP.12.4) de ese checado, si la hay. */
  checado: { status: string; branch: string; order_series: number; order_folio: string; lines: number } | null;
}

/**
 * `[GP.12.5]` Por qué un pedido cargado no entra a la bandeja de EMBARCADO. `null` = sí entra.
 * Primer tiempo: sólo el pedido cuyo CHECADO escribió la Suite (sus renglones se conocen y Kepler los tiene).
 */
export function porQueNoSeEmbarca(p: PedidoCargado, interruptor: { encendida: boolean } | null): string | null {
  if (!interruptor) return 'la sucursal no tiene interruptor de embarcado (apagada)';
  if (!interruptor.encendida) return 'el interruptor de embarcado de la sucursal está apagado';
  if (!p.checado) return 'su CHECADO no lo escribió la Suite (se recaptura en Kepler)';
  if (p.checado.status !== 'escrito') return `su CHECADO en Kepler está «${p.checado.status}», no escrito: se recaptura en Kepler`;
  if (p.checado.lines <= 0) return 'el checado no tiene renglones';
  return null;
}

/**
 * `[GP.12.5]` — **La bandeja del EMBARCADO hacia Kepler.**
 *
 * `encolar` corre DENTRO de la transacción de «Terminar carga» (ley 6): cada pedido de la unidad queda pedido o no
 * queda nada. `pasada` lo lleva a Kepler con la misma pasada que el CHECADO (`kepler-bandeja-estatus.ts`).
 */
@Injectable()
export class EmbarcadoKeplerService {
  private readonly logger = new Logger(EmbarcadoKeplerService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly kepler: KeplerPedidoEmbarcadoAdapter,
  ) {}

  /** Dentro de la transacción de «Terminar carga». Devuelve cuántos pedidos quedaron en la bandeja. Nunca tumba la carga. */
  async encolar(trx: Knex.Transaction, tenantId: string, loadId: string, userId: string): Promise<number> {
    if (!(await trx.raw(`SELECT to_regclass('${TABLA}') IS NOT NULL AND to_regclass('${TABLA_CHECADO}') IS NOT NULL AS hay`)).rows[0]?.hay) return 0;
    const { rows } = await trx.raw(
      `SELECT o.check_id, w.status, w.branch, w.order_series, w.order_folio, w.lines
         FROM commercial.vehicle_load_orders o
         LEFT JOIN ${TABLA_CHECADO} w ON w.check_id = o.check_id AND w.tenant_id = ?
        WHERE o.load_id = ? AND o.removed_at IS NULL`,
      [tenantId, loadId],
    );
    type F = { check_id: string; status: string | null; branch: string | null; order_series: number | null; order_folio: string | null; lines: number | null };
    let n = 0;
    const interruptores = new Map<string, { encendida: boolean } | null>();
    for (const f of rows as F[]) {
      const checado = f.status ? { status: f.status, branch: f.branch!, order_series: Number(f.order_series), order_folio: f.order_folio!, lines: Number(f.lines) } : null;
      const suc = checado?.branch ?? null;
      if (suc && !interruptores.has(suc)) interruptores.set(suc, await interruptorDe(trx, tenantId, TABLA, TIPO_INTERRUPTOR_EMBARCADO, suc));
      const sw = suc ? interruptores.get(suc) ?? null : null;
      const no = porQueNoSeEmbarca({ check_id: f.check_id, checado }, sw);
      if (no) {
        if (sw?.encendida) this.logger.warn(`[GP.12.5] checado ${f.check_id} no va a Kepler: ${no}`);
        continue;
      }
      const ins = await trx(TABLA).insert({
        tenant_id: tenantId, load_id: loadId, check_id: f.check_id, branch: checado!.branch, order_series: checado!.order_series,
        order_folio: checado!.order_folio, lines: checado!.lines, shipped_by: userId, shipped_at: trx.fn.now(),
        created_by: userId, updated_by: userId,
      }).onConflict(['tenant_id', 'branch', 'order_series', 'order_folio']).ignore().returning('id');
      n += ins.length;
    }
    return n;
  }

  /** Lleva a Kepler lo pendiente del tenant. */
  pasada(tenantId: string, hoy = todayMx()): Promise<ResultadoPasadaEstatus> {
    return pasadaDeBandeja(this.tk, tenantId, hoy, {
      tabla: TABLA, tipo: TIPO_INTERRUPTOR_EMBARCADO, ordenarPor: 'shipped_at', etiqueta: '[GP.12.5]',
      escribir: (f, hora) => this.kepler.escribir({ sucursal: f.branch, serie: f.order_series, folio: f.order_folio, renglones: f.lines, hora }),
    }, this.logger);
  }
}
