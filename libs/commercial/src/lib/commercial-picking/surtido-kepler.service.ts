import { Injectable, Logger } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantKnexService, todayMx } from '@megadulces/platform-core';

import { KeplerPedidoSurtidoAdapter } from './kepler-pedido-surtido.adapter';
import { interruptorDe, pasadaDeBandeja, type ResultadoPasadaEstatus } from './kepler-bandeja-estatus';
import { llaveFolio } from './checado-kepler.service';
import type { ClaveSurtida, ModoSurtido } from './kepler-pedido-surtido';

export const TABLA_SURTIDO = 'commercial.order_pick_kepler_writes';
export const TIPO_INTERRUPTOR_SURTIDO = 'surtido_pedido';
export const TIPO_INTERRUPTOR_SURTIDO_DIFERENCIAS = 'surtido_pedido_diferencias';
export const tipoDeModo = (m: ModoSurtido): string => (m === 'completo' ? TIPO_INTERRUPTOR_SURTIDO : TIPO_INTERRUPTOR_SURTIDO_DIFERENCIAS);

/** Una clave de un pedido Kepler de la ola, al cerrarla: lo congelado, lo repartido y cómo quedó su renglón de la ola. */
export interface FilaSurtidoDelPedido {
  sku: string | null;
  /** `wave_order_lines.qty_requested`, unidad base. */
  pedido: number;
  /** `wave_allocations.qty_allocated`, unidad base. */
  surtido: number;
  /** `wave_lines.status` del producto (`surtido`, `faltante`, `agotado`, `danado`). */
  estado_renglon: string | null;
  /** `wave_lines.reason_code`. */
  motivo: string | null;
}

export type ModoDelPedido = { modo: ModoSurtido; esperado: ClaveSurtida[] } | { modo: null; motivo: string };

const mil = (n: number) => Math.round(n * 1000);

/**
 * `[GP.12.1]` `[GP.12.2]` Cómo salió el surtido de UN pedido de Kepler (puro). `completo` = todas sus claves se surtieron
 * como se pidieron y ningún renglón de la ola lleva motivo; `diferencias` = las que faltan no se surtieron NADA;
 * cualquier otra cosa no va a Kepler (con su porqué).
 */
export function modoDelPedido(filas: readonly FilaSurtidoDelPedido[], ctx: { origen: string | null; cambios: readonly string[] }): ModoDelPedido {
  if (ctx.origen !== 'TELEMARK') return { modo: null, motivo: `la ola es de ${ctx.origen ?? 'origen mixto'}, no de Telemarketing` };
  if (ctx.cambios.length) return { modo: null, motivo: `el pedido cambió en Kepler durante el surtido (${ctx.cambios[0]})` };
  if (!filas.length) return { modo: null, motivo: 'no tiene lo pedido congelado al arrancar' };
  if (filas.some((f) => !f.sku)) return { modo: null, motivo: 'una clave no está en el catálogo' };
  const porSku = new Map<string, ClaveSurtida>();
  for (const f of filas) {
    const k = f.sku!.trim();
    const g = porSku.get(k) ?? { sku: k, pedido: 0, surtido: 0 };
    g.pedido = (mil(g.pedido) + mil(f.pedido)) / 1000;
    g.surtido = (mil(g.surtido) + mil(f.surtido)) / 1000;
    porSku.set(k, g);
  }
  const esperado = [...porSku.values()];
  const completas = esperado.every((x) => mil(x.surtido) === mil(x.pedido));
  const sinMotivo = filas.every((f) => f.estado_renglon === 'surtido' && !f.motivo);
  if (completas && sinMotivo) return { modo: 'completo', esperado };
  if (completas) return { modo: null, motivo: 'la ola tuvo renglones con faltante o motivo (de otro pedido): se captura en Kepler' };
  const parcial = esperado.find((x) => mil(x.surtido) > 0 && mil(x.surtido) < mil(x.pedido));
  if (parcial) return { modo: null, motivo: `la clave ${parcial.sku} se surtió en parte: NO MEDIDO cómo lo escribe Kepler; se captura en Kepler` };
  if (esperado.every((x) => mil(x.surtido) === 0)) return { modo: null, motivo: 'no se surtió nada del pedido' };
  return { modo: 'diferencias', esperado };
}

/** `[GP.12.1]` Por qué un pedido surtido no entra a la bandeja. `null` = sí entra. */
export function porQueNoSeEncolaSurtido(
  m: ModoDelPedido,
  llave: { sucursal: string | null; serie: number | null; folio: string | null },
  interruptor: { encendida: boolean } | null,
): string | null {
  if (m.modo === null) return m.motivo;
  if (!llave.sucursal || !/^\d{2}$/.test(llave.sucursal)) return 'el pedido no trae su sucursal';
  if (!llave.serie || llave.serie <= 0) return 'el pedido no trae su serie';
  if (!llaveFolio(llave.folio)) return 'el pedido no trae un folio válido';
  const tipo = tipoDeModo(m.modo);
  if (!interruptor) return `la sucursal ${llave.sucursal} no tiene interruptor ${tipo} (apagada)`;
  if (!interruptor.encendida) return `el interruptor ${tipo} de la ${llave.sucursal} está apagado`;
  return null;
}

/** Lo que `finishPicking` sabe al cerrar la ola. */
export interface OlaSurtida {
  wave_id: string;
  origen: string | null;
  /** Lo que cambió en Kepler desde que arrancó (`cambiosDesdeArranque`). */
  cambios: readonly string[];
  user_id: string | null;
}

/**
 * `[GP.12.1]` `[GP.12.2]` — **La bandeja del SURTIDO hacia Kepler.**
 *
 * `encolar` corre DENTRO de la transacción de `finishPicking` (ley 6: si la ola se cierra, su escritura queda pedida;
 * si no, nada). `pasada` la lleva a Kepler con la misma pasada que CHECADO y EMBARCADO (`kepler-bandeja-estatus.ts`):
 * una vez por modo, porque cada modo tiene su interruptor (`surtido_pedido`, `surtido_pedido_diferencias`).
 */
@Injectable()
export class SurtidoKeplerService {
  private readonly logger = new Logger(SurtidoKeplerService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly kepler: KeplerPedidoSurtidoAdapter,
  ) {}

  /** Dentro de la transacción de `finishPicking`. Devuelve cuántos pedidos quedaron en la bandeja. Nunca tumba el cierre. */
  async encolar(trx: Knex.Transaction, tenantId: string, ola: OlaSurtida): Promise<number> {
    if (!(await trx.raw(`SELECT to_regclass('${TABLA_SURTIDO}') IS NOT NULL AS hay`)).rows[0]?.hay) return 0;
    const { rows } = await trx.raw(
      `SELECT wo.order_id, btrim(wo.kepler_sucursal) AS sucursal, wo.kepler_serie::int AS serie, btrim(wo.kepler_folio) AS folio,
              btrim(p.sku) AS sku, wol.qty_requested::float8 AS pedido, coalesce(wa.qty_allocated, 0)::float8 AS surtido,
              wl.status AS estado_renglon, wl.reason_code AS motivo
         FROM commercial.wave_orders wo
         JOIN commercial.wave_order_lines wol ON wol.wave_id = wo.wave_id AND wol.order_id = wo.order_id
         LEFT JOIN catalog.products p ON p.id = wol.product_id AND p.tenant_id = wo.tenant_id
         LEFT JOIN commercial.wave_allocations wa
           ON wa.wave_id = wo.wave_id AND wa.order_id = wo.order_id AND wa.product_id = wol.product_id
         LEFT JOIN commercial.wave_lines wl ON wl.wave_id = wo.wave_id AND wl.product_id = wol.product_id
        WHERE wo.wave_id = ? AND wo.source = 'kepler'
        ORDER BY wo.order_id`,
      [ola.wave_id],
    );
    type F = FilaSurtidoDelPedido & { order_id: string; sucursal: string | null; serie: number | null; folio: string | null };
    const porPedido = new Map<string, F[]>();
    for (const f of rows as F[]) porPedido.set(f.order_id, [...(porPedido.get(f.order_id) ?? []), f]);

    let n = 0;
    for (const [orderId, filas] of porPedido) {
      const f0 = filas[0];
      const m = modoDelPedido(filas, { origen: ola.origen, cambios: ola.cambios });
      const sw = m.modo ? await interruptorDe(trx, tenantId, TABLA_SURTIDO, tipoDeModo(m.modo), f0.sucursal) : null;
      const no = porQueNoSeEncolaSurtido(m, f0, sw);
      if (no) {
        if (sw?.encendida || (m.modo === null && ola.origen === 'TELEMARK')) this.logger.log(`[GP.12.1] pedido ${f0.sucursal} ${f0.serie}-${f0.folio} no va a Kepler: ${no}`);
        continue;
      }
      const ok = m as { modo: ModoSurtido; esperado: ClaveSurtida[] };
      const ins = await trx(TABLA_SURTIDO).insert({
        tenant_id: tenantId, wave_id: ola.wave_id, order_id: orderId, branch: f0.sucursal, order_series: f0.serie,
        order_folio: llaveFolio(f0.folio), mode: ok.modo, expected: JSON.stringify(ok.esperado), lines: ok.esperado.length,
        picked_by: ola.user_id, picked_at: trx.fn.now(), created_by: ola.user_id, updated_by: ola.user_id,
      }).onConflict(['tenant_id', 'branch', 'order_series', 'order_folio']).ignore().returning('id');
      n += ins.length;
    }
    return n;
  }

  /** Lleva a Kepler lo pendiente del tenant: primero lo completo (R1), luego lo que tiene diferencias (R2). */
  async pasada(tenantId: string, hoy = todayMx()): Promise<ResultadoPasadaEstatus> {
    const correr = (modo: ModoSurtido) => pasadaDeBandeja(this.tk, tenantId, hoy, {
      tabla: TABLA_SURTIDO, tipo: tipoDeModo(modo), ordenarPor: 'picked_at', etiqueta: modo === 'completo' ? '[GP.12.1]' : '[GP.12.2]',
      donde: { mode: modo },
      escribir: async (f, hora) => {
        const fila = await this.tk.run(tenantId, (trx) => trx(TABLA_SURTIDO).where({ tenant_id: tenantId, id: f.id }).first('expected'));
        const esperado = (typeof fila?.expected === 'string' ? JSON.parse(fila.expected) : fila?.expected ?? []) as ClaveSurtida[];
        return this.kepler.escribir({ sucursal: f.branch, serie: f.order_series, folio: f.order_folio, modo, esperado, hora });
      },
    }, this.logger);
    const a = await correr('completo');
    const b = await correr('diferencias');
    return {
      candidatos: a.candidatos + b.candidatos, escritos: a.escritos + b.escritos, reintentos: a.reintentos + b.reintentos,
      rechazados: a.rechazados + b.rechazados, en_duda: a.en_duda + b.en_duda, detenidas: [...a.detenidas, ...b.detenidas],
    };
  }
}
