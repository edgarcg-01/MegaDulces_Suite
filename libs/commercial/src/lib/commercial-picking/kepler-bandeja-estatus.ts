import type { Logger } from '@nestjs/common';
import type { Knex } from 'knex';

import { camposDelResultado, type ResultadoEscritura } from './kepler-pedido-checado';
import { horaMx } from '../commercial-replenishment/kepler-requisition-sink.adapter';

/** Cuántos pedidos escribe una pasada como máximo (el resto, en la siguiente). */
export const TOPE_POR_PASADA = 20;

export interface ResultadoPasadaEstatus {
  candidatos: number;
  escritos: number;
  reintentos: number;
  rechazados: number;
  en_duda: number;
  detenidas: string[];
}

export interface FilaBandejaEstatus {
  id: string;
  branch: string;
  order_series: number;
  order_folio: string;
  lines: number;
  status: string;
  attempts: number;
}

/** Lo mínimo de `TenantKnexService` que usa la pasada (las pruebas pasan uno falso). */
export interface CorreEnTenant {
  run<T>(tenantId: string, fn: (trx: Knex.Transaction) => Promise<T>): Promise<T>;
}

export interface BandejaEstatus {
  /** `commercial.order_check_kepler_writes`, `commercial.order_ship_kepler_writes`. */
  tabla: string;
  /** El tipo de `commercial.kepler_push_switch`. */
  tipo: string;
  /** Columna por la que se atiende (la más vieja primero). */
  ordenarPor: string;
  /** `[GP.12.4]`, para el log. */
  etiqueta: string;
  /** `[GP.12.2]` Filtro extra de la tabla (p. ej. `{ mode: 'diferencias' }`): dos interruptores sobre una sola bandeja. */
  donde?: Record<string, string>;
  escribir: (f: FilaBandejaEstatus, hora: string) => Promise<ResultadoEscritura>;
}

/** El interruptor de la sucursal; `null` si no hay (apagado) o si la bandeja todavía no existe. */
export async function interruptorDe(trx: Knex.Transaction, tenantId: string, tabla: string, tipo: string, sucursal: string | null) {
  if (!sucursal) return null;
  if (!(await trx.raw(`SELECT to_regclass('${tabla}') IS NOT NULL AS hay`)).rows[0]?.hay) return null;
  return (await trx('commercial.kepler_push_switch')
    .where({ tenant_id: tenantId, sucursal, tipo })
    .first('encendida', 'tope_dia')) as { encendida: boolean; tope_dia: number | null } | undefined ?? null;
}

/**
 * `[GP.12.4]` `[GP.12.5]` — **Una pasada de una bandeja de estatus hacia Kepler.** Sucursal por sucursal, con su
 * interruptor y su tope del día, reclamando cada renglón antes de escribir (dos pasadas a la vez no escriben el mismo).
 * Modelo: `tickets-sin-factura` (CSU.41).
 */
export async function pasadaDeBandeja(tk: CorreEnTenant, tenantId: string, hoy: string, b: BandejaEstatus, logger: Logger): Promise<ResultadoPasadaEstatus> {
  const r: ResultadoPasadaEstatus = { candidatos: 0, escritos: 0, reintentos: 0, rechazados: 0, en_duda: 0, detenidas: [] };
  const filas = await tk.run(tenantId, async (trx) => {
    if (!(await trx.raw(`SELECT to_regclass('${b.tabla}') IS NOT NULL AS hay`)).rows[0]?.hay) return [] as FilaBandejaEstatus[];
    // `escribiendo` de hace más de 10 min = una pasada que se cayó a media escritura: se vuelve a leer de Kepler.
    return (await trx(b.tabla).where({ tenant_id: tenantId, ...(b.donde ?? {}) })
      .where((q) => q.where('status', 'pendiente').orWhere((w) => w.where('status', 'escribiendo').where('updated_at', '<', trx.raw(`now() - interval '10 minutes'`))))
      .orderBy(b.ordenarPor).limit(200)
      .select('id', 'branch', 'order_series', 'order_folio', 'lines', 'status', 'attempts')) as FilaBandejaEstatus[];
  });
  r.candidatos = filas.length;
  let enLaPasada = 0;
  const porSucursal = new Map<string, FilaBandejaEstatus[]>();
  for (const f of filas) porSucursal.set(f.branch, [...(porSucursal.get(f.branch) ?? []), f]);

  for (const [sucursal, lista] of porSucursal) {
    const conf = await tk.run(tenantId, async (trx) => {
      const sw = await interruptorDe(trx, tenantId, b.tabla, b.tipo, sucursal);
      const hoyEscritos = Number((await trx(b.tabla).where({ tenant_id: tenantId, branch: sucursal, status: 'escrito', ...(b.donde ?? {}) })
        .whereRaw(`(written_at AT TIME ZONE 'America/Mexico_City')::date = ?::date`, [hoy]).count('* as n').first())?.n ?? 0);
      return { sw, hoyEscritos };
    });
    if (!conf.sw?.encendida) { r.detenidas.push(`${sucursal}: interruptor ${b.tipo} apagado`); continue; }
    let disponibles = conf.sw.tope_dia == null ? Infinity : Math.max(0, conf.sw.tope_dia - conf.hoyEscritos);
    for (const f of lista) {
      if (disponibles <= 0) { r.detenidas.push(`${sucursal}: llegó a su tope de hoy (${conf.sw.tope_dia}); sigue mañana`); break; }
      if (enLaPasada >= TOPE_POR_PASADA) { r.detenidas.push(`${sucursal}: la pasada llegó a ${TOPE_POR_PASADA}; sigue en la siguiente`); break; }
      const reclamado = await tk.run(tenantId, (trx) => trx(b.tabla)
        .where({ tenant_id: tenantId, id: f.id, status: f.status, attempts: f.attempts })
        .update({ status: 'escribiendo', attempts: trx.raw('attempts + 1'), updated_at: trx.fn.now() }));
      if (reclamado !== 1) continue;
      enLaPasada++;
      const res = await b.escribir(f, horaMx())
        .catch((e: unknown) => ({ estado: 'rechazado' as const, motivo: `El escritor falló: ${(e as Error)?.message}`, reintentable: true }));
      const campos = camposDelResultado(res, f.attempts + 1, new Date().toISOString());
      await tk.run(tenantId, (trx) => trx(b.tabla).where({ tenant_id: tenantId, id: f.id }).update({ ...campos, updated_at: trx.fn.now() }));
      if (campos.status === 'escrito') { r.escritos++; disponibles--; }
      else if (campos.status === 'pendiente') r.reintentos++;
      else if (campos.status === 'en_duda') r.en_duda++;
      else r.rechazados++;
      if (campos.status !== 'escrito') logger.warn(`${b.etiqueta} ${sucursal} ${f.order_series}-${f.order_folio}: ${campos.status} · ${campos.note ?? ''}`);
      if (res.estado === 'rechazado' && /no responde/.test(res.motivo ?? '')) { r.detenidas.push(`${sucursal}: Kepler no contesta; sigue en la siguiente`); break; }
    }
  }
  return r;
}
