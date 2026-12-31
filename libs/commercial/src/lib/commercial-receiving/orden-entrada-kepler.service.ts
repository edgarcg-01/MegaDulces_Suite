import { Injectable, Logger, Optional } from '@nestjs/common';
import type { Knex } from 'knex';
import { CAPTURISTA_SUITE, TenantKnexService, todayMx } from '@megadulces/platform-core';

import { AvisoAComprasService } from './aviso-a-compras.service';
import { lasOc } from './avisos-de-la-orden';
import { EsperanAComprasService } from './esperan-a-compras.service';
import { KeplerOrdenEntradaAdapter } from './orden-entrada-kepler.adapter';
import { pasarDiferenciasACompras, type PasadoACompras } from './reclamos-de-la-oc';
import { leerValeDeLaOc } from './vale-de-la-oc';
import { cerradasQueYaEntraron } from './ya-entro-con-otra';
import {
  acumuladosQueNoCuadran,
  camposDelIntento,
  candidatosDeLaPasada,
  disponiblesHoy,
  TIPO_INTERRUPTOR,
  type AcumuladoDelProducto,
  type EstadoOrdenKepler,
  type FilaOrdenKepler,
  type IntentoDeOrden,
  type RecibidoDelProducto,
} from './orden-entrada-kepler.pasada';

export const TABLA_ORDEN_ENTRADA = 'commercial.purchase_entry_kepler_writes';
/** Lo más que escribe una pasada, sumando sucursales: lo demás sigue en la siguiente. */
const TOPE_POR_PASADA = 20;
const RETOMABLES: EstadoOrdenKepler[] = ['pendiente', 'apagado', 'en_duda', 'escribiendo'];
/** Hasta cuándo se espera el vale de una recepción cerrada para compararla. */
export const DIAS_PARA_COMPARAR = 60;
const SIN_BANDEJA = ' · Compras no la recibió en su bandeja';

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
  /** Lo que no se escribió: sucursales apagadas, en su tope del día o con Kepler sin contestar, y órdenes que esperan a Compras. */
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
 *      rechazada o en duda. Si lo recibido no cuadró con el vale vivo, la diferencia pasa a Compras (`[PQ.112.19]`).
 * ⛔ `[PQ.112.23]` No escribe una recepción cuya mercancía parece haber entrado ya con otra orden (DR46): quedaría dos veces en la
 * existencia. Espera, sin gastar intentos, a que Compras conteste. Si esa revisión falla, la sucursal no escribe en esta pasada.
 * Al final compara contra su vale lo que se cerró sin él y esta pasada no escribe (`compararCerradas`), y avisa a Compras de lo que
 * no avanza (`EsperanAComprasService.revisar`).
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
    @Optional() private readonly aviso?: AvisoAComprasService,
    @Optional() private readonly esperan?: EsperanAComprasService,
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
      const yaEntraron = await this.tk.run(tenantId, (trx) => cerradasQueYaEntraron(trx, tenantId, sucursal, lista.map((f) => f.oc_folio)))
        .catch((e: unknown) => { this.logger.error(`[PQ.112.23] ${sucursal}: no se pudo revisar si la mercancía ya había entrado: ${(e as Error)?.message}`); return null; });
      if (!yaEntraron) { r.detenidas.push(`${sucursal}: no se pudo revisar si la mercancía ya había entrado con otra orden; no se escribe`); continue; }
      let disponibles = disponiblesHoy(conf.tope_dia, conf.escritas_hoy);
      for (const f of lista) {
        const otras = yaEntraron.get(f.oc_folio);
        if (otras) { r.detenidas.push(`${sucursal} OC ${f.oc_folio}: parece haber entrado ya con ${lasOc(otras)}; espera a Compras`); continue; }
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
          : await this.escribir(tenantId, sucursal, f.oc_folio, recibido, conf.reinicia_acumulados).catch((e: unknown): IntentoDeOrden =>
            ({ tipo: 'no_conecta', motivo: `El escritor falló: ${(e as Error)?.message}`, reintentable: true }));

        // 3. Guardar lo que pasó.
        const campos = camposDelIntento(i, intento, f.attempts, new Date().toISOString());
        const oc = `${sucursal} OC ${f.oc_folio}`;
        const comparada = i.tipo === 'vale' && !('lanzo' in i.res);
        const paraCompras = await this.tk.run(tenantId, async (trx) => {
          await trx(TABLA_ORDEN_ENTRADA).where({ tenant_id: tenantId, id: f.id })
            .update({ ...campos, ...(comparada ? { compared_at: trx.fn.now() } : {}), updated_at: trx.fn.now(), updated_by: CAPTURISTA_SUITE });
          if (i.tipo !== 'vale' || !i.noCuadra || !recibido) return null;
          const datos = { tenantId, cierreId: f.id, sucursal, ocFolio: f.oc_folio, vale: i.vale, delVale: i.noCuadra, recibido, cerradaEn: f.closed_at };
          // En su propio punto de retorno: si falla, el estado de la orden se guarda igual, y la nota dice que Compras no la tiene.
          return trx.transaction((sp) => pasarDiferenciasACompras(sp, datos, { userId: null })).catch(async (e: unknown) => {
            const m = (e as Error)?.message ?? String(e);
            this.logger.error(`[PQ.112.19] ${oc}: la diferencia no pasó a Compras: ${m}`);
            r.fallas.push(`${oc}: la diferencia no pasó a Compras (${m})`);
            await trx(TABLA_ORDEN_ENTRADA).where({ tenant_id: tenantId, id: f.id }).update({ note: `${campos.note}${SIN_BANDEJA}`, compared_at: null });
            return null;
          });
        });
        if (paraCompras && this.aviso) await this.aviso.avisar(tenantId, paraCompras);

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
    await this.compararCerradas(tenantId, r);
    await this.esperan?.revisar(tenantId).catch((e: unknown) => this.logger.error(`[PQ.112.23] no se pudo avisar a Compras de lo que no avanza: ${(e as Error)?.message}`));
    if (r.candidatos) {
      this.logger.log(`[PQ.112.6] orden de entrada: ${r.candidatos} candidatas · ${r.escritas} escritas · ${r.ya_estaban} ya estaban · ${r.esperando} esperando el vale`
        + ` · ${r.a_mano} a mano · ${r.reintentos} reintentos · ${r.rechazadas} rechazadas · ${r.en_duda} en duda`);
    }
    return r;
  }

  /**
   * `[PQ.112.19]` **Lo que se cerró sin vale se compara cuando Recepción lo captura.** Son las recepciones que la escritura no
   * va a tomar (a mano, rechazadas, o con el interruptor apagado): sin esto, lo que faltó nunca le llegaría a Compras. Sólo lee
   * el vale en el ODS; no escribe nada en Kepler. Con varios vales vivos no se sabe cuál es: se espera a que quede uno.
   */
  private async compararCerradas(tenantId: string, r: ResultadoPasadaOrden): Promise<void> {
    const filas = await this.tk.run(tenantId, async (trx) => trx(`${TABLA_ORDEN_ENTRADA} as w`)
      .leftJoin('commercial.kepler_push_switch as s', function () {
        this.on('s.tenant_id', '=', 'w.tenant_id').andOn('s.sucursal', '=', 'w.sucursal').andOnVal('s.tipo', '=', TIPO_INTERRUPTOR);
      })
      .whereNull('w.compared_at').whereNot('w.status', 'anulado').whereRaw(`w.closed_at > now() - make_interval(days => ?::int)`, [DIAS_PARA_COMPARAR])
      .where((q) => { q.whereNotIn('w.status', RETOMABLES).orWhereRaw('s.encendida IS NOT TRUE'); })
      .orderBy('w.closed_at').select('w.id', 'w.sucursal', 'w.oc_folio', 'w.received', 'w.closed_at')).catch((e: unknown) => {
      this.logger.error(`[PQ.112.19] no se pudo leer lo que falta comparar con su vale: ${(e as Error)?.message}`);
      return [];
    });
    for (const f of filas as Array<{ id: string; sucursal: string; oc_folio: string; received: unknown; closed_at: unknown }>) {
      try {
        const pasado = await this.tk.run(tenantId, (trx) => this.comparar(trx, tenantId, f));
        if (pasado && this.aviso) await this.aviso.avisar(tenantId, pasado);
      } catch (e: unknown) {
        this.logger.error(`[PQ.112.19] ${f.sucursal} OC ${f.oc_folio}: la diferencia no pasó a Compras: ${(e as Error)?.message}`);
        r.fallas.push(`${f.sucursal} OC ${f.oc_folio}: la diferencia no pasó a Compras (${(e as Error)?.message})`);
      }
    }
  }

  private async comparar(
    trx: Knex.Transaction, tenantId: string, f: { id: string; sucursal: string; oc_folio: string; received: unknown; closed_at: unknown },
  ): Promise<PasadoACompras | null> {
    // Dos procesos a la vez (el cierre en la API y el oyente en el worker): el segundo espera y ya la ve comparada.
    if (!(await trx(TABLA_ORDEN_ENTRADA).where({ tenant_id: tenantId, id: f.id }).whereNull('compared_at').forUpdate().first('id'))) return null;
    const recibido = recibidoDeLaFila(f.received);
    const { vale, renglones } = await leerValeDeLaOc(trx, f.sucursal, f.oc_folio);
    // Un vale sin renglones todavía no terminó de llegar: compararlo diría que todo sobró.
    if (!recibido || !vale || !renglones.length) return null;
    const pasado = await pasarDiferenciasACompras(trx, {
      tenantId, cierreId: f.id, sucursal: f.sucursal, ocFolio: f.oc_folio, vale, delVale: renglones, recibido, cerradaEn: iso(f.closed_at),
    }, { userId: null });
    await trx(TABLA_ORDEN_ENTRADA).where({ tenant_id: tenantId, id: f.id })
      .update({ compared_at: trx.fn.now(), note: trx.raw('replace(note, ?, ?)', [SIN_BANDEJA, '']), updated_at: trx.fn.now(), updated_by: CAPTURISTA_SUITE });
    return pasado;
  }

  /**
   * Escribe con el freno que le toca a la sucursal (anexo R §3g). Si Kepler de esa sucursal puede reiniciar acumulados,
   * el escritor frena por mes. Si está medido que no, no frena por mes, pero antes cada producto tiene que cuadrar su
   * acumulado de entradas con su kardex del ODS: uno que no cuadra dice que la sucursal empezó a reiniciar, y la OC va a mano.
   */
  private async escribir(tenantId: string, sucursal: string, ocFolio: string, recibido: RecibidoDelProducto[], reinicia: boolean): Promise<IntentoDeOrden> {
    if (reinicia) return this.kepler.escribir(sucursal, ocFolio, recibido, { frenoPorMes: true });
    const acumulados = await this.tk.run(tenantId, (trx) => this.acumuladosEnElOds(trx, sucursal, recibido.map((r) => r.sku)));
    const fuera = acumuladosQueNoCuadran(acumulados);
    if (fuera.length) {
      return { tipo: 'sin_vale', caso: 'a_mano', motivo: `Kepler pudo reiniciar acumulados en esta sucursal (${fuera.join('; ')}): se captura a mano` };
    }
    return this.kepler.escribir(sucursal, ocFolio, recibido, { frenoPorMes: false });
  }

  /** Acumulado de entradas (`kdik.c5`) y suma del kardex (`kdij`, `c30 = 'E'`) de cada producto, del ODS. Dos fichas = sin ficha. */
  private async acumuladosEnElOds(trx: Knex.Transaction, sucursal: string, skus: string[]): Promise<AcumuladoDelProducto[]> {
    const { rows } = await trx.raw(
      `SELECT s.sku, k.acumulado,
              (SELECT coalesce(sum(j.c11), 0)::float8 FROM kepler_ods.kdij j
                WHERE j.sucursal = ? AND j.c1 = ? AND j.c2 = 1 AND j.c3 = s.sku AND j.c30 = 'E') AS kardex
         FROM unnest(?::text[]) AS s(sku)
         LEFT JOIN LATERAL (SELECT CASE WHEN count(*) = 1 THEN max(c5)::float8 END AS acumulado FROM kepler_ods.kdik
                             WHERE sucursal = ? AND btrim(c1::text) = ? AND btrim(c2) = s.sku) k ON true`,
      [sucursal, sucursal, [...new Set(skus)], sucursal, sucursal]);
    return (rows as Array<Record<string, unknown>>).map((x) => ({
      sku: String(x['sku']),
      acumulado: x['acumulado'] == null ? null : Number(x['acumulado']),
      kardex: Number(x['kardex'] ?? 0),
    }));
  }

  /** El interruptor de la sucursal y lo que la Suite ya escribió hoy (hora de México), que cuenta contra el tope. */
  private async configuracion(trx: Knex.Transaction, tenantId: string, sucursal: string, hoy: string): Promise<{ encendida: boolean; tope_dia: number | null; escritas_hoy: number; reinicia_acumulados: boolean }> {
    const sw = await trx('commercial.kepler_push_switch').where({ tenant_id: tenantId, sucursal, tipo: TIPO_INTERRUPTOR }).first('encendida', 'tope_dia', 'reinicia_acumulados');
    const { rows } = await trx.raw(
      `SELECT count(*)::int AS n FROM ${TABLA_ORDEN_ENTRADA}
        WHERE tenant_id = ? AND sucursal = ? AND status = 'escrito' AND entry_captured_by = ?
          AND (entry_written_at AT TIME ZONE 'America/Mexico_City')::date = ?::date`, [tenantId, sucursal, CAPTURISTA_SUITE, hoy]);
    return {
      encendida: sw?.encendida === true,
      tope_dia: sw?.tope_dia == null ? null : Number(sw.tope_dia),
      escritas_hoy: Number(rows[0]?.n ?? 0),
      // Falla cerrada: sólo un `false` explícito quita el freno por mes.
      reinicia_acumulados: sw?.reinicia_acumulados !== false,
    };
  }
}
