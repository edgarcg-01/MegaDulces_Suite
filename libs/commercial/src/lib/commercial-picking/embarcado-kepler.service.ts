import { Injectable, Logger } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantKnexService, todayMx } from '@megadulces/platform-core';

import { KeplerPedidoEmbarcadoAdapter } from './kepler-pedido-embarcado.adapter';
import { interruptorDe, pasadaDeBandeja, type ResultadoPasadaEstatus } from './kepler-bandeja-estatus';

const TABLA = 'commercial.order_ship_kepler_writes';
const TABLA_CHECADO = 'commercial.order_check_kepler_writes';
export const TIPO_INTERRUPTOR_EMBARCADO = 'embarcado_pedido';
/** `[GP.12.6]` Hasta cuántos días después de terminar la carga se recoge un pedido cuyo CHECADO llegó tarde a Kepler. */
export const DIAS_REZAGO = 7;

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
  if (p.checado.status === 'pendiente' || p.checado.status === 'escribiendo') {
    return `su CHECADO en Kepler está «${p.checado.status}»: el EMBARCADO entra solo cuando se escriba (GP.12.6)`;
  }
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
      n += await this.insertar(trx, tenantId, loadId, f.check_id, checado!, userId, trx.fn.now());
    }
    return n;
  }

  /**
   * `[GP.12.6]` **Los pedidos que se quedaron sin EMBARCADO porque su CHECADO llegó tarde a Kepler.** Al terminar la
   * carga, un pedido cuyo CHECADO seguía `pendiente` no entra a la bandeja (`porQueNoSeEmbarca`). Cuando el reintento
   * de GP.12.6 lo escribe, nadie vuelve a terminar esa carga: aquí se recoge. Misma regla que `encolar`, a nombre de
   * quien terminó la carga y con su hora. Sólo cargas terminadas en los últimos `DIAS_REZAGO` días.
   */
  async encolarRezagados(trx: Knex.Transaction, tenantId: string): Promise<number> {
    if (!(await trx.raw(`SELECT to_regclass('${TABLA}') IS NOT NULL AND to_regclass('${TABLA_CHECADO}') IS NOT NULL AS hay`)).rows[0]?.hay) return 0;
    const { rows } = await trx.raw(
      `SELECT o.load_id, o.check_id, l.finished_by, l.finished_at, w.status, w.branch, w.order_series, w.order_folio, w.lines
         FROM commercial.vehicle_load_orders o
         JOIN commercial.vehicle_loads l ON l.id = o.load_id AND l.status = 'terminada'
         JOIN ${TABLA_CHECADO} w ON w.check_id = o.check_id AND w.tenant_id = ? AND w.status = 'escrito'
        WHERE o.removed_at IS NULL AND l.finished_by IS NOT NULL
          AND l.finished_at >= now() - (? || ' days')::interval
          AND NOT EXISTS (SELECT 1 FROM ${TABLA} s WHERE s.tenant_id = ? AND s.check_id = o.check_id)
        ORDER BY l.finished_at
        LIMIT 200`,
      [tenantId, String(DIAS_REZAGO), tenantId],
    );
    type F = { load_id: string; check_id: string; finished_by: string; finished_at: Date | string; status: string; branch: string; order_series: number; order_folio: string; lines: number };
    let n = 0;
    const interruptores = new Map<string, { encendida: boolean } | null>();
    for (const f of rows as F[]) {
      const checado = { status: f.status, branch: f.branch, order_series: Number(f.order_series), order_folio: f.order_folio, lines: Number(f.lines) };
      if (!interruptores.has(f.branch)) interruptores.set(f.branch, await interruptorDe(trx, tenantId, TABLA, TIPO_INTERRUPTOR_EMBARCADO, f.branch));
      if (porQueNoSeEmbarca({ check_id: f.check_id, checado }, interruptores.get(f.branch) ?? null)) continue;
      const k = await this.insertar(trx, tenantId, f.load_id, f.check_id, checado, f.finished_by, f.finished_at);
      if (k) this.logger.log(`[GP.12.6] ${f.branch} ${f.order_series}-${f.order_folio}: su CHECADO llegó tarde; entra al EMBARCADO`);
      n += k;
    }
    return n;
  }

  private async insertar(
    trx: Knex.Transaction, tenantId: string, loadId: string, checkId: string,
    c: NonNullable<PedidoCargado['checado']>, userId: string, cuando: unknown,
  ): Promise<number> {
    const ins = await trx(TABLA).insert({
      tenant_id: tenantId, load_id: loadId, check_id: checkId, branch: c.branch, order_series: c.order_series,
      order_folio: c.order_folio, lines: c.lines, shipped_by: userId, shipped_at: cuando,
      created_by: userId, updated_by: userId,
    }).onConflict().ignore().returning('id');
    return ins.length;
  }

  /**
   * Lleva a Kepler lo pendiente del tenant. Primero recoge los rezagados (`encolarRezagados`): como esta pasada corre
   * después de la del CHECADO (`KeplerPasadasService`), un CHECADO que se escribe en esta vuelta embarca en la misma.
   */
  async pasada(tenantId: string, hoy = todayMx()): Promise<ResultadoPasadaEstatus> {
    await this.tk.run(tenantId, (trx) => this.encolarRezagados(trx, tenantId))
      .catch((e: unknown) => this.logger.warn(`[GP.12.6] no se pudieron recoger los rezagados: ${(e as Error)?.message}`));
    return pasadaDeBandeja(this.tk, tenantId, hoy, {
      tabla: TABLA, tipo: TIPO_INTERRUPTOR_EMBARCADO, ordenarPor: 'shipped_at', etiqueta: '[GP.12.5]',
      escribir: (f, hora) => this.kepler.escribir({ sucursal: f.branch, serie: f.order_series, folio: f.order_folio, renglones: f.lines, hora }),
    }, this.logger);
  }
}
