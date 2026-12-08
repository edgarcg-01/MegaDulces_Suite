import { Injectable, Inject, Optional, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { Knex } from 'knex';
import { KNEX_NEW_DB, TenantContextService } from '@megadulces/platform-core';
import { FINANCE_NOTIFIER_PORT } from '@megadulces/contracts';
import type { FinanceNotifierPort } from '@megadulces/contracts';

/** Una fuente de movimientos que vigilamos por crecimiento (feed Kepler / ContPAQi). */
interface FeedSource {
  key: string;
  label: string;        // nombre para el aviso
  table: string;        // analytics.<tabla> (sin RLS → filtro tenant explícito)
  col: string;          // columna que avanza SOLO en lo que el aviso cuenta (ver `cuenta`)
  cuenta: 'nuevo(s) o modificado(s)' | 'nuevo(s)';  // lo que `col` mueve: el aviso lo dice, no lo supone
  piso: string;         // marca de partida si la fuente está vacía (texto: la compara Postgres con el tipo de `col`)
  route: string;        // deep-link de la campana
}

/**
 * CB (WS) — Aviso de FEED NUEVO para los usuarios de Finanzas.
 *
 * Detecta cuándo el feed de Kepler y/o ContPAQi trajo movimientos NUEVOS (o CAMBIADOS, donde
 * la columna de marca lo permite: ver `cuenta` de cada fuente) y empuja un aviso `finance_feed` a la campana (WS `/alerts`,
 * vía FINANCE_NOTIFIER_PORT.notify → AlertsService). La campana lo muestra solo a quien
 * tiene el módulo de Finanzas y hace deep-link a `/finanzas/bancos`.
 *
 * Watermark en memoria por (tenant × fuente): en el PRIMER scan tras el arranque fija la
 * línea base al máximo actual SIN avisar (evita un aluvión histórico al bootear); de ahí
 * en adelante cuenta lo que superó el watermark. Un reinicio del API no reenvía histórico
 * (el dato sigue visible en la página). Best-effort: sin binding del puerto, no avisa.
 */
@Injectable()
export class FinanceFeedScannerService {
  private readonly logger = new Logger(FinanceFeedScannerService.name);
  private running = false;
  /**
   * `${tenantId}:${sourceKey}` → última marca vista, como TEXTO (`max(col)::text`): Postgres la vuelve a leer con el
   * tipo de la columna, así que un `timestamptz` conserva sus microsegundos (un `Date` de JS los perdía y el escaneo
   * siguiente volvía a contar la fila de la marca) y un `bigint` no pasa por `number`. Sin entrada = aún sin línea base.
   */
  private readonly watermarks = new Map<string, string>();

  private readonly SOURCES: FeedSource[] = [
    { key: 'kepler_bank',   label: 'Kepler · Tesorería', table: 'analytics.kepler_bank_movements',
      col: 'computed_at', cuenta: 'nuevo(s) o modificado(s)', piso: '-infinity', route: '/finanzas/bancos' },
    // [CANON.7.9] ContPAQi · Bancos dejó de ser una tabla que un importer churn-free llenaba: es una VISTA sobre la
    // réplica `contpaqi_ods`, y su `computed_at` es cuándo la réplica COPIÓ la fila. La réplica recopia tramos enteros
    // (medido el 2026-12-07: 2,664 filas de bancos recopiadas a las 15:00, ninguna de la última semana), así que por
    // `computed_at` el aviso diría «2,664 movimientos nuevos» sin que hubiera uno. El id de ContPAQi es una identidad
    // creciente (lo capturado después lleva id mayor; medido por mes, ago–nov 2026): cuenta las ALTAS. Lo modificado
    // (p. ej. la marca de conciliado) ya no avisa, y el texto lo dice. `src_row_version` no se usa: su máximo es
    // 2,147,467,927, a 15 mil del tope de un int4 — sin medir por qué, no es una marca en la que confiar.
    { key: 'contpaqi_bank', label: 'ContPAQi · Bancos',  table: 'analytics.contpaqi_bank_movements',
      col: 'id_movimiento', cuenta: 'nuevo(s)', piso: '0', route: '/finanzas/bancos' },
  ];

  private readonly THRESHOLD = Math.max(1, Number(process.env.FINANCE_FEED_NOTIFY_MIN_ROWS || 1));

  constructor(
    @Inject(KNEX_NEW_DB) private readonly knex: Knex,
    private readonly tenantCtx: TenantContextService,
    @Optional() @Inject(FINANCE_NOTIFIER_PORT) private readonly notifier?: FinanceNotifierPort,
  ) {}

  // Cada 30 min. TZ MX explícito (el contenedor corre en MX; convención del repo).
  @Cron('0 */30 * * * *', { timeZone: 'America/Mexico_City' })
  async scheduled(): Promise<void> {
    if (this.running) { this.logger.warn('Skip: scan previo aún corriendo'); return; }
    await this.scanAll('cron');
  }

  /** Recorre todos los tenants activos. Devuelve el total de avisos emitidos. */
  async scanAll(source = 'cron'): Promise<{ tenants: number; avisos: number }> {
    this.running = true;
    let avisos = 0;
    try {
      const tenants = await this.knex('public.tenants').where({ activo: true }).select('id');
      for (const t of tenants) {
        try {
          const r = await this.tenantCtx.run({ tenantId: t.id }, () => this.scanTenant(t.id));
          avisos += r;
        } catch (e: any) {
          this.logger.warn(`scan tenant ${t.id} falló: ${e?.message || e}`);
        }
      }
      this.logger.log(`scan ${source}: ${tenants.length} tenants · ${avisos} aviso(s) de feed.`);
      return { tenants: tenants.length, avisos };
    } finally {
      this.running = false;
    }
  }

  /** Revisa cada fuente del tenant; avisa si crecieron los movimientos desde el watermark. */
  private async scanTenant(tenantId: string): Promise<number> {
    let avisos = 0;
    for (const s of this.SOURCES) {
      try {
        // ¿existe la tabla? (prod puede no tener el feed configurado aún)
        const reg = await this.knex.raw(`SELECT to_regclass(?) AS t`, [s.table]);
        if (!reg.rows[0]?.t) continue;

        const wmKey = `${tenantId}:${s.key}`;
        const wm = this.watermarks.get(wmKey);

        if (wm == null) {
          // Línea base: fija el watermark al máximo actual SIN avisar (evita spam histórico).
          const { rows } = await this.knex.raw(
            `SELECT max("${s.col}")::text AS mx FROM ${s.table} WHERE tenant_id = ?`, [tenantId]);
          this.watermarks.set(wmKey, rows[0]?.mx ?? s.piso);
          continue;
        }

        const { rows } = await this.knex.raw(
          `SELECT count(*)::int AS n, max("${s.col}")::text AS mx
             FROM ${s.table} WHERE tenant_id = ? AND "${s.col}" > ?`, [tenantId, wm]);
        const n = Number(rows[0]?.n || 0);

        const notify = this.notifier?.notify?.bind(this.notifier);
        if (n >= this.THRESHOLD && notify) {
          await notify(tenantId, {
            key: `feed_${s.key}`,
            severity: 'info',
            title: `${s.label}: ${n} movimiento(s) ${s.cuenta}`,
            message: `El feed de ${s.label} trajo ${n} movimiento(s) ${s.cuenta}. Ábrelo para conciliar.`,
            route: s.route,
            data: { source_key: s.key, count: n },
          }).then(() => { avisos++; })
            .catch((e) => this.logger.warn(`notify ${s.key} falló: ${e?.message || e}`));
        }
        // Lo contado es `col > wm`: si hubo filas, su máximo ya es mayor que la marca.
        if (n > 0 && rows[0]?.mx != null) this.watermarks.set(wmKey, rows[0].mx);
      } catch (e: any) {
        this.logger.warn(`fuente ${s.key} tenant ${tenantId} falló: ${e?.message || e}`);
      }
    }
    return avisos;
  }

  /**
   * Smoke: emite un aviso `finance_feed` de prueba al tenant del request (para verificar
   * que la campana lo recibe y hace deep-link). No toca watermarks.
   */
  async emitTest(): Promise<{ ok: boolean }> {
    const tenantId = this.tenantCtx.requireTenantId();
    const notify = this.notifier?.notify?.bind(this.notifier);
    if (!notify) return { ok: false };
    await notify(tenantId, {
      key: 'feed_test',
      severity: 'info',
      title: 'Prueba: feed de Finanzas',
      message: 'Aviso de prueba — Kepler/ContPAQi trajo movimientos nuevos.',
      route: '/finanzas/bancos',
      data: { test: true },
    });
    return { ok: true };
  }
}
