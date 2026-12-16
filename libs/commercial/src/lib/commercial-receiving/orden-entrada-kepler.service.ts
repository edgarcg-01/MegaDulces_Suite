import { Injectable, Logger } from '@nestjs/common';
import type { Knex } from 'knex';
import { CAPTURISTA_SUITE, TenantKnexService, todayMx } from '@megadulces/platform-core';

import { KeplerOrdenEntradaAdapter } from './orden-entrada-kepler.adapter';
import {
  camposDelIntento,
  candidatosDeLaPasada,
  disponiblesHoy,
  TIPO_INTERRUPTOR,
  type EstadoOrdenKepler,
  type FilaOrdenKepler,
  type IntentoDeOrden,
  type RecibidoDelProducto,
} from './orden-entrada-kepler.pasada';

export const TABLA_ORDEN_ENTRADA = 'commercial.purchase_entry_kepler_writes';
/** Lo más que escribe una pasada, sumando sucursales: lo demás sigue en la siguiente. */
const TOPE_POR_PASADA = 20;
const RETOMABLES: EstadoOrdenKepler[] = ['pendiente', 'apagado', 'en_duda', 'escribiendo'];

interface FilaDeLaBandeja extends FilaOrdenKepler {
  sucursal: string;
  oc_folio: string;
  received: unknown;
}

export interface ResultadoPasadaOrden {
  candidatos: number;
  escritas: number;
  /** El vale ya tenía su orden (de un intento anterior, o la capturó Recepción). */
  ya_estaban: number;
  /** Sin vale capturado todavía: siguen esperando, sin gastar intentos. */
  esperando: number;
  a_mano: number;
  reintentos: number;
  rechazadas: number;
  en_duda: number;
  /** Sucursales que no escribieron: apagadas, en su tope del día o con Kepler sin contestar. */
  detenidas: string[];
  fallas: string[];
}

const iso = (x: unknown): string => (x instanceof Date ? x.toISOString() : String(x ?? ''));

/** `received` de la fila, como lo guardó el cierre. Algo ilegible no se manda a Kepler: la fila se va a mano. */
function recibidoDeLaFila(x: unknown): RecibidoDelProducto[] | null {
  const arr = typeof x === 'string' ? (() => { try { return JSON.parse(x) as unknown; } catch { return null; } })() : x;
  if (!Array.isArray(arr) || !arr.length) return null;
  const out: RecibidoDelProducto[] = [];
  for (const r of arr) {
    const sku = String((r as { sku?: unknown })?.sku ?? '').trim();
    const cantidad = Number((r as { cantidad?: unknown })?.cantidad);
    if (!sku || !Number.isFinite(cantidad) || cantidad <= 0) return null;
    out.push({ sku, cantidad });
  }
  return out;
}

/**
 * `[PQ.112.6]` E4d — **La pasada de la orden de entrada: lleva a Kepler las recepciones cerradas** (anexo R §9b, DR30).
 *
 * Sucursal por sucursal, con su interruptor `orden_entrada` y su tope del día (las que la Suite escribió hoy). Por fila:
 *   1. **la reclama** en su propia transacción (`escribiendo`, intentos + 1; si otra pasada la tomó, la salta);
 *   2. el adaptador busca el vale de la OC en el Kepler vivo, lo cuadra y escribe, todo o nada;
 *   3. guarda lo que pasó (`camposDelIntento`): escrita, a mano, esperando el vale (sin gastar el intento), reintento,
 *      rechazada o en duda.
 * Idempotente: dos pasadas a la vez no escriben la misma OC (el reclamo exige el estado y los intentos leídos), y el
 * escritor reconoce por el vale una orden que ya llegó. La disparan el cierre (en cuanto queda `pendiente`) y el oyente
 * del worker cuando llega un documento de Kepler (`OrdenEntradaKeplerAvisoService`).
 */
@Injectable()
export class OrdenEntradaKeplerService {
  private readonly logger = new Logger(OrdenEntradaKeplerService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly kepler: KeplerOrdenEntradaAdapter,
  ) {}

  async pasada(tenantId: string, hoy = todayMx()): Promise<ResultadoPasadaOrden> {
    const r: ResultadoPasadaOrden = {
      candidatos: 0, escritas: 0, ya_estaban: 0, esperando: 0, a_mano: 0, reintentos: 0, rechazadas: 0, en_duda: 0, detenidas: [], fallas: [],
    };
    const filas: FilaDeLaBandeja[] = await this.tk.run(tenantId, async (trx) =>
      (await trx(TABLA_ORDEN_ENTRADA).whereIn('status', RETOMABLES)
        .select('id', 'sucursal', 'oc_folio', 'received', 'status', 'attempts', 'updated_at', 'closed_at'))
        .map((f: Record<string, unknown>) => ({
          id: String(f['id']), sucursal: String(f['sucursal']), oc_folio: String(f['oc_folio']), received: f['received'],
          status: f['status'] as EstadoOrdenKepler, attempts: Number(f['attempts'] ?? 0), updated_at: iso(f['updated_at']), closed_at: iso(f['closed_at']),
        })));
    const candidatos = candidatosDeLaPasada(filas, new Date().toISOString());
    r.candidatos = candidatos.length;

    const porSucursal = new Map<string, FilaDeLaBandeja[]>();
    for (const f of candidatos) porSucursal.set(f.sucursal, [...(porSucursal.get(f.sucursal) ?? []), f]);

    let enLaPasada = 0;
    for (const [sucursal, lista] of porSucursal) {
      const conf = await this.tk.run(tenantId, (trx) => this.configuracion(trx, tenantId, sucursal, hoy));
      if (!conf.encendida) { r.detenidas.push(`${sucursal}: la escritura de la orden de entrada está apagada`); continue; }
      let disponibles = disponiblesHoy(conf.tope_dia, conf.escritas_hoy);
      for (const f of lista) {
        if (disponibles <= 0) { r.detenidas.push(`${sucursal}: llegó a su tope de hoy (${conf.tope_dia}); sigue mañana`); break; }
        if (enLaPasada >= TOPE_POR_PASADA) { r.detenidas.push(`${sucursal}: la pasada llegó a ${TOPE_POR_PASADA}; sigue en la siguiente`); break; }

        // 1. Reclamar.
        const reclamada = await this.tk.run(tenantId, (trx) => trx(TABLA_ORDEN_ENTRADA)
          .where({ tenant_id: tenantId, id: f.id, status: f.status, attempts: f.attempts })
          .update({ status: 'escribiendo', attempts: trx.raw('attempts + 1'), updated_at: trx.fn.now(), updated_by: CAPTURISTA_SUITE }));
        if (reclamada !== 1) continue;
        enLaPasada++;
        const intento = f.attempts + 1;

        // 2. Escribir.
        const recibido = recibidoDeLaFila(f.received);
        const i: IntentoDeOrden = !recibido
          ? { tipo: 'sin_vale', caso: 'a_mano', motivo: 'Lo recibido guardado al cerrar no se puede leer: se captura a mano' }
          : await this.kepler.escribir(sucursal, f.oc_folio, recibido).catch((e: unknown): IntentoDeOrden =>
            ({ tipo: 'no_conecta', motivo: `El escritor falló: ${(e as Error)?.message}`, reintentable: true }));

        // 3. Guardar lo que pasó.
        const campos = camposDelIntento(i, intento, f.attempts, new Date().toISOString());
        await this.tk.run(tenantId, (trx) => trx(TABLA_ORDEN_ENTRADA).where({ tenant_id: tenantId, id: f.id })
          .update({ ...campos, updated_at: trx.fn.now(), updated_by: CAPTURISTA_SUITE }));

        const oc = `${sucursal} OC ${f.oc_folio}`;
        const nueva = i.tipo === 'vale' && !('lanzo' in i.res) && i.res.ok && !i.res.yaExistia;
        if (campos.status === 'escrito') { if (nueva) { r.escritas++; disponibles--; } else r.ya_estaban++; }
        else if (campos.status === 'a_mano') { r.a_mano++; r.fallas.push(`${oc}: ${campos.note}`); }
        else if (campos.status === 'en_duda') { r.en_duda++; r.fallas.push(`${oc}: ${campos.note}`); }
        else if (campos.status === 'rechazado') { r.rechazadas++; r.fallas.push(`${oc}: ${campos.note}`); }
        else if (i.tipo === 'sin_vale') r.esperando++;
        else r.reintentos++;
        // Kepler no contesta: seguir sería intentar cada OC contra un servidor caído. Lo demás, en la siguiente.
        if (i.tipo === 'no_conecta' && i.reintentable) { r.detenidas.push(`${sucursal}: Kepler no contesta; sigue en la siguiente`); break; }
      }
    }
    if (r.candidatos) {
      this.logger.log(`[PQ.112.6] orden de entrada: ${r.candidatos} candidatas · ${r.escritas} escritas · ${r.ya_estaban} ya estaban · ${r.esperando} esperando el vale`
        + ` · ${r.a_mano} a mano · ${r.reintentos} reintentos · ${r.rechazadas} rechazadas · ${r.en_duda} en duda`);
    }
    return r;
  }

  /** El interruptor de la sucursal y lo que la Suite ya escribió hoy (hora de México), que cuenta contra el tope. */
  private async configuracion(trx: Knex.Transaction, tenantId: string, sucursal: string, hoy: string): Promise<{ encendida: boolean; tope_dia: number | null; escritas_hoy: number }> {
    const sw = await trx('commercial.kepler_push_switch').where({ tenant_id: tenantId, sucursal, tipo: TIPO_INTERRUPTOR }).first('encendida', 'tope_dia');
    const { rows } = await trx.raw(
      `SELECT count(*)::int AS n FROM ${TABLA_ORDEN_ENTRADA}
        WHERE tenant_id = ? AND sucursal = ? AND status = 'escrito' AND entry_captured_by = ?
          AND (entry_written_at AT TIME ZONE 'America/Mexico_City')::date = ?::date`, [tenantId, sucursal, CAPTURISTA_SUITE, hoy]);
    return {
      encendida: sw?.encendida === true,
      tope_dia: sw?.tope_dia == null ? null : Number(sw.tope_dia),
      escritas_hoy: Number(rows[0]?.n ?? 0),
    };
  }
}
