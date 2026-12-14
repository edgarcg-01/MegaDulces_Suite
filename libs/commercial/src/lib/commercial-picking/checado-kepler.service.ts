import { Injectable, Logger } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantKnexService, todayMx } from '@megadulces/platform-core';

import { KeplerPedidoChecadoAdapter } from './kepler-pedido-checado.adapter';
import { camposDelResultado } from './kepler-pedido-checado';
import { horaMx } from '../commercial-replenishment/kepler-requisition-sink.adapter';

const TABLA = 'commercial.order_check_kepler_writes';
export const TIPO_INTERRUPTOR_CHECADO = 'checado_pedido';
/** Cuántos pedidos escribe una pasada como máximo (el resto, en la siguiente). */
const TOPE_POR_PASADA = 20;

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

export interface ResultadoPasadaChecado {
  candidatos: number;
  escritos: number;
  reintentos: number;
  rechazados: number;
  en_duda: number;
  detenidas: string[];
}

interface FilaBandeja {
  id: string;
  branch: string;
  order_series: number;
  order_folio: string;
  lines: number;
  status: string;
  attempts: number;
}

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

  private async interruptor(trx: Knex.Transaction, tenantId: string, sucursal: string | null) {
    if (!sucursal) return null;
    if (!(await trx.raw(`SELECT to_regclass('${TABLA}') IS NOT NULL AS hay`)).rows[0]?.hay) return null;
    return (await trx('commercial.kepler_push_switch')
      .where({ tenant_id: tenantId, sucursal, tipo: TIPO_INTERRUPTOR_CHECADO })
      .first('encendida', 'tope_dia')) as { encendida: boolean; tope_dia: number | null } | undefined ?? null;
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
  async pasada(tenantId: string, hoy = todayMx()): Promise<ResultadoPasadaChecado> {
    const r: ResultadoPasadaChecado = { candidatos: 0, escritos: 0, reintentos: 0, rechazados: 0, en_duda: 0, detenidas: [] };
    const filas = await this.tk.run(tenantId, async (trx) => {
      if (!(await trx.raw(`SELECT to_regclass('${TABLA}') IS NOT NULL AS hay`)).rows[0]?.hay) return [] as FilaBandeja[];
      // `escribiendo` de hace más de 10 min = una pasada que se cayó a media escritura: se vuelve a leer de Kepler.
      return (await trx(TABLA).where({ tenant_id: tenantId })
        .where((q) => q.where('status', 'pendiente').orWhere((w) => w.where('status', 'escribiendo').where('updated_at', '<', trx.raw(`now() - interval '10 minutes'`))))
        .orderBy('checked_at').limit(200)
        .select('id', 'branch', 'order_series', 'order_folio', 'lines', 'status', 'attempts')) as FilaBandeja[];
    });
    r.candidatos = filas.length;
    let enLaPasada = 0;
    const porSucursal = new Map<string, FilaBandeja[]>();
    for (const f of filas) porSucursal.set(f.branch, [...(porSucursal.get(f.branch) ?? []), f]);

    for (const [sucursal, lista] of porSucursal) {
      const conf = await this.tk.run(tenantId, async (trx) => {
        const sw = await this.interruptor(trx, tenantId, sucursal);
        const hoyEscritos = Number((await trx(TABLA).where({ tenant_id: tenantId, branch: sucursal, status: 'escrito' })
          .whereRaw(`(written_at AT TIME ZONE 'America/Mexico_City')::date = ?::date`, [hoy]).count('* as n').first())?.n ?? 0);
        return { sw, hoyEscritos };
      });
      if (!conf.sw?.encendida) { r.detenidas.push(`${sucursal}: interruptor de checado apagado`); continue; }
      let disponibles = conf.sw.tope_dia == null ? Infinity : Math.max(0, conf.sw.tope_dia - conf.hoyEscritos);
      for (const f of lista) {
        if (disponibles <= 0) { r.detenidas.push(`${sucursal}: llegó a su tope de hoy (${conf.sw.tope_dia}); sigue mañana`); break; }
        if (enLaPasada >= TOPE_POR_PASADA) { r.detenidas.push(`${sucursal}: la pasada llegó a ${TOPE_POR_PASADA}; sigue en la siguiente`); break; }
        const reclamado = await this.tk.run(tenantId, (trx) => trx(TABLA)
          .where({ tenant_id: tenantId, id: f.id, status: f.status, attempts: f.attempts })
          .update({ status: 'escribiendo', attempts: trx.raw('attempts + 1'), updated_at: trx.fn.now() }));
        if (reclamado !== 1) continue;
        enLaPasada++;
        const res = await this.kepler.escribir({ sucursal, serie: f.order_series, folio: f.order_folio, renglones: f.lines, hora: horaMx() })
          .catch((e: unknown) => ({ estado: 'rechazado' as const, motivo: `El escritor falló: ${(e as Error)?.message}`, reintentable: true }));
        const campos = camposDelResultado(res, f.attempts + 1, new Date().toISOString());
        await this.tk.run(tenantId, (trx) => trx(TABLA).where({ tenant_id: tenantId, id: f.id }).update({ ...campos, updated_at: trx.fn.now() }));
        if (campos.status === 'escrito') { r.escritos++; disponibles--; }
        else if (campos.status === 'pendiente') r.reintentos++;
        else if (campos.status === 'en_duda') r.en_duda++;
        else r.rechazados++;
        if (campos.status !== 'escrito') this.logger.warn(`[GP.12.4] ${sucursal} ${f.order_series}-${f.order_folio}: ${campos.status} · ${campos.note ?? ''}`);
        if (res.estado === 'rechazado' && /no responde/.test(res.motivo ?? '')) { r.detenidas.push(`${sucursal}: Kepler no contesta; sigue en la siguiente`); break; }
      }
    }
    return r;
  }
}
