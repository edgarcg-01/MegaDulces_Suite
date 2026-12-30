import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import type { Knex } from 'knex';
import { cambiarEstado, TenantKnexService } from '@megadulces/platform-core';
import type { ProductPriceChangeKind } from '@megadulces/contracts';
import { armarEstados, folioDe, type FilaFicha, type FilaLista, type FilaTramo } from './estado-de-precio';
import { FICHAS_DEL_PRODUCTO_SQL, HISTORIAL_DEL_PRODUCTO_SQL, LISTA_DEL_PRODUCTO_SQL, TRAMOS_DEL_PRODUCTO_SQL } from './estado-de-precio.sql';
import { compararConKepler, type CasillaDelTestigo, type RenglonDeHistorial } from './testigo-de-kepler';
import { compararFichaUnicaConKepler } from './testigo-de-ficha-unica';
import { compararEscalasConKepler, type Limpieza } from './testigo-de-volumen';

const CAMBIO = 'commercial.product_price_changes';
const CASILLA = 'commercial.product_price_change_fields';
const MAQUINA = 'product_price_change';
/** Cuántos cambios aprobados revisa una corrida por tenant. Si se topa, lo dice el registro. */
const TOPE_POR_CORRIDA = 500;

export type DesenlaceDeLaRevision = 'visto' | 'vencido' | 'en_curso' | 'sin_captura' | 'ocupado' | 'ya_no';

export interface ResultadoDeLaCorrida {
  revisados: number;
  vistos: number;
  vencidos: number;
  en_curso: number;
  sin_captura: number;
  ocupados: number;
  fallaron: number;
}

interface FilaDelCambio {
  id: string;
  number: number;
  product_code: string;
  kind: ProductPriceChangeKind;
  status: string;
  created_at: Date | string;
}

/**
 * `[CPK.1.6]` — **El testigo corre solo: cada 10 minutos busca en Kepler los cambios aprobados y libera los que ya se
 * capturaron** (R1, firmada por Edgar el 2026-12-20; plan `FASE_CPK` §4.15). Las reglas viven en `testigo-de-kepler.ts`
 * (puras); aquí se lee el ODS, se guarda lo observado y se cierra por `cambiarEstado()` (ley 3).
 *
 *  · Cada cambio en su propia transacción, con el rol de la app y el tenant puesto (`tk.run(tenantId, …)`): uno que
 *    falla no detiene a los demás y no deja nada a medias.
 *  · `FOR UPDATE SKIP LOCKED` y se vuelve a mirar el estado bajo el candado: si alguien lo está cancelando o aprobando
 *    en ese momento, la corrida lo salta y lo ve en la siguiente. ⛔ Sin esa revisión, `cambiarEstado()` con el mismo
 *    estado escribe `set` y pisaría la fecha y el veredicto de un cambio ya visto.
 *  · Sólo escribe lo observado que cambió: repetir la corrida no escribe nada (ley 6).
 *  · El historial de precios (la consulta cara) sólo se lee si algo ya se movió en Kepler.
 *  · ⛔ Lee el ODS, no escribe en Kepler. El ODS es el de Mega Dulces (un solo tenant hoy), como en el resto del servicio.
 *
 * Se apaga con `ENABLE_CPK_TESTIGO=false` o con `DISABLE_CRONS=true`.
 */
@Injectable()
export class TestigoDeKeplerService {
  private readonly logger = new Logger(TestigoDeKeplerService.name);
  private corriendo = false;
  /** Por tenant, el último que alcanzó a revisar una corrida que se topó: la siguiente empieza después de él. */
  private readonly quedoEn = new Map<string, { en: string; id: string }>();

  constructor(private readonly tk: TenantKnexService) {}

  @Cron('0 */10 * * * *', { timeZone: 'America/Mexico_City' })
  async programado(): Promise<void> {
    if (process.env.DISABLE_CRONS === 'true' || process.env.ENABLE_CPK_TESTIGO === 'false') return;
    if (this.corriendo) { this.logger.warn('[CPK.1.6] Skip: la corrida anterior del testigo sigue'); return; }
    this.corriendo = true;
    try {
      const tenants = (await this.tk.global('public.tenants').where({ activo: true }).select('id')) as Array<{ id: string }>;
      for (const t of tenants) {
        await this.corrida(t.id).catch((e: unknown) => this.logger.error(`[CPK.1.6] corrida del testigo (${t.id}): ${(e as Error)?.message}`));
      }
    } finally {
      this.corriendo = false;
    }
  }

  /** Una corrida para un tenant. Pública para la prueba. */
  async corrida(tenantId: string, ahora: Date = new Date(), tope = TOPE_POR_CORRIDA): Promise<ResultadoDeLaCorrida> {
    const r: ResultadoDeLaCorrida = { revisados: 0, vistos: 0, vencidos: 0, en_curso: 0, sin_captura: 0, ocupados: 0, fallaron: 0 };
    // `[CPK.1.8.4]` Primero lo que lleva más tiempo sin revisarse: una corrida que se topa deja dicho dónde quedó y la
    // siguiente sigue de ahí y da la vuelta. Sin eso, lo detenido a medias taparía para siempre a lo nuevo.
    const marca = this.quedoEn.get(tenantId);
    const filas = (await this.tk.run(tenantId, (trx) => {
      const q = trx(CAMBIO).where({ status: 'approved' });
      if (marca) q.orderByRaw('(decided_at, id) <= (?::timestamptz, ?::uuid)', [marca.en, marca.id]);
      return q.orderBy('decided_at', 'asc').orderBy('id', 'asc').limit(tope + 1).select('id', trx.raw('decided_at::text AS en'));
    })) as { id: string; en: string }[];
    const ids = filas.slice(0, tope).map((f) => f.id);
    if (filas.length > tope) {
      this.quedoEn.set(tenantId, { en: filas[tope - 1].en, id: filas[tope - 1].id });
      this.logger.warn(`[CPK.1.6] más de ${tope} cambios aprobados: la corrida siguiente sigue donde quedó ésta`);
    } else this.quedoEn.delete(tenantId);
    for (const id of ids) {
      try {
        const d = await this.tk.run(tenantId, (trx) => this.revisar(trx, id, ahora));
        r.revisados++;
        if (d === 'visto') r.vistos++;
        else if (d === 'vencido') r.vencidos++;
        else if (d === 'en_curso') r.en_curso++;
        else if (d === 'sin_captura') r.sin_captura++;
        else if (d === 'ocupado') r.ocupados++;
      } catch (e: unknown) {
        r.fallaron++;
        this.logger.error(`[CPK.1.6] no se pudo revisar el cambio ${id}: ${(e as Error)?.message}`);
      }
    }
    if (r.vistos || r.vencidos || r.en_curso || r.fallaron) {
      this.logger.log(`[CPK.1.6] testigo: ${r.revisados} revisados · ${r.vistos} vistos en Kepler · ${r.vencidos} vencidos`
        + ` · ${r.en_curso} a medias o esperando · ${r.sin_captura} sin capturar · ${r.ocupados} ocupados · ${r.fallaron} fallaron`);
    }
    return r;
  }

  /** `[CPK.1.7.4]` La última limpieza del espejo que terminó bien y la última revisión sin error de cada sucursal. */
  // `kdpv_prod_util` llega por el carril espejo (`ops/k3s/23-ods-live-mirror`), no por el rápido.
  private async limpieza(trx: Knex.Transaction): Promise<Limpieza> {
    const corrida = await trx('analytics.cron_runs').whereRaw(`tenant_id = current_setting('app.tenant_id')::uuid`)
      .where({ job_key: 'cdc_reconcile_chicas', status: 'ok' }).first('last_start');
    const ramas = (await trx('analytics.ods_branch_checks').whereRaw(`tenant_id = current_setting('app.tenant_id')::uuid`)
      .where({ lane: 'ods_live_mirror' }).select('sucursal', 'last_check_at', 'last_error')) as { sucursal: string; last_check_at: Date | null; last_error: string | null }[];
    return { empezoAl: corrida?.last_start ?? null, revisadaAl: Object.fromEntries(ramas.map((r) => [r.sucursal, r.last_error ? null : r.last_check_at])) };
  }

  /** Un cambio, dentro de la transacción de quien llama. Pública para la prueba. */
  async revisar(trx: Knex.Transaction, id: string, ahora: Date = new Date()): Promise<DesenlaceDeLaRevision> {
    const c = (await trx(CAMBIO).where({ id }).forUpdate().skipLocked()
      .first('id', 'number', 'product_code', 'kind', 'status', 'created_at')) as FilaDelCambio | undefined;
    if (!c) return 'ocupado';
    if (c.status !== 'approved') return 'ya_no';

    const casillas = (await trx(CASILLA).where({ change_id: id })
      .select('id', 'server', 'kepler_table', 'row_key', 'field', 'old_value', 'planned_value', 'observed_value', 'observed_at', 'result')) as CasillaDelTestigo[];
    if (!casillas.length) return 'sin_captura';

    // En serie: una transacción es una conexión.
    const fichas = await trx.raw(FICHAS_DEL_PRODUCTO_SQL, [c.product_code]);
    const lista = await trx.raw(LISTA_DEL_PRODUCTO_SQL, [c.product_code]);
    const tramos = await trx.raw(TRAMOS_DEL_PRODUCTO_SQL, [c.product_code]);
    const estados = armarEstados((fichas.rows ?? []) as FilaFicha[], (lista.rows ?? []) as FilaLista[], (tramos.rows ?? []) as FilaTramo[]);
    const tablas = [...new Set(casillas.map((x) => x.kepler_table))];
    const sync = (await trx.from('kepler_ods._sync_status').whereIn('table_name', tablas).select('table_name', 'last_push_at')) as
      { table_name: string; last_push_at: Date | string | null }[];
    const ingestaAl = tablas.map((t) => sync.find((s) => s.table_name === t)?.last_push_at ?? null);
    const limpieza = c.kind === 'volume' || c.kind === 'price_sheet' ? await this.limpieza(trx) : null;
    const comparar = (historial: RenglonDeHistorial[]) =>
      limpieza && c.kind === 'price_sheet' ? compararFichaUnicaConKepler({ casillas, estados, historial, ingestaAl, limpieza, ahora })
      : limpieza ? compararEscalasConKepler({ casillas, estados, ingestaAl, limpieza, ahora }) : compararConKepler({ kind: c.kind, casillas, estados, historial, ingestaAl, ahora });

    let v = comparar([]);
    if (v.desenlace.tipo === 'nada' && !v.observaciones.some((o) => o.cambia)) return 'sin_captura';
    if (v.desenlace.tipo !== 'nada' && casillas.some((x) => x.kepler_table === 'kdpv_bitacora_precios')) {
      const servidores = [...new Set(casillas.map((x) => x.server))].sort().join(',');
      const desde = new Date(c.created_at).toISOString();
      const h = await trx.raw(HISTORIAL_DEL_PRODUCTO_SQL, [servidores, c.product_code, desde, desde]);
      v = comparar((h.rows ?? []) as RenglonDeHistorial[]);
    }

    for (const o of v.observaciones) {
      if (!o.cambia) continue;
      await trx(CASILLA).where({ id: o.id }).update({
        observed_value: o.observed_value,
        result: o.result,
        observed_at: o.result === 'pending' ? null : ahora,
        updated_at: trx.fn.now(),
      });
    }

    const nombre = `El cambio ${folioDe(c.number)}`;
    if (v.desenlace.tipo === 'capturado') {
      await cambiarEstado(trx, {
        machine: MAQUINA, table: CAMBIO, id, to: 'captured', actor: null, reason: v.desenlace.motivo, nombre,
        set: { captured_at: v.desenlace.vistoDesde, match: v.desenlace.match, updated_at: trx.fn.now() },
      });
      this.logger.log(`[CPK.1.6] ${folioDe(c.number)} ${c.product_code}: ${v.desenlace.motivo}`);
      return 'visto';
    }
    if (v.desenlace.tipo === 'vencido') {
      await cambiarEstado(trx, {
        machine: MAQUINA, table: CAMBIO, id, to: 'expired', actor: null, reason: v.desenlace.motivo, nombre,
        set: { updated_at: trx.fn.now() },
      });
      this.logger.warn(`[CPK.1.6] ${folioDe(c.number)} ${c.product_code} vencido: ${v.desenlace.motivo}`);
      return 'vencido';
    }
    return v.desenlace.tipo === 'en_curso' ? 'en_curso' : 'sin_captura';
  }
}
