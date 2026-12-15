import { BadRequestException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import type { Knex } from 'knex';
import type {
  KeplerEtapa, KeplerInterruptorEstado, KeplerNoEscritoEstado, KeplerNoEscritoFila, KeplerNoEscritoResponse, KeplerReintentoResponse,
} from '@megadulces/contracts';
import { ScopeService, TenantContextService, TenantKnexService } from '@megadulces/platform-core';

import { ChecadoKeplerService, TIPO_INTERRUPTOR_CHECADO } from './checado-kepler.service';
import { EmbarcadoKeplerService, TIPO_INTERRUPTOR_EMBARCADO } from './embarcado-kepler.service';
import {
  SurtidoKeplerService, TABLA_SURTIDO, TIPO_INTERRUPTOR_SURTIDO, TIPO_INTERRUPTOR_SURTIDO_DIFERENCIAS,
} from './surtido-kepler.service';

/** Un `pendiente` creado hace más que esto ya es «atorado» y se muestra. */
export const PENDIENTE_MIN = 30;

/** Las tres bandejas de estatus hacia Kepler: tabla, columna de «cuándo» y sus interruptores. */
export const BANDEJAS: ReadonlyArray<{ etapa: KeplerEtapa; tabla: string; cuando: string; tipos: string[] }> = [
  { etapa: 'surtido', tabla: TABLA_SURTIDO, cuando: 'picked_at', tipos: [TIPO_INTERRUPTOR_SURTIDO, TIPO_INTERRUPTOR_SURTIDO_DIFERENCIAS] },
  { etapa: 'checado', tabla: 'commercial.order_check_kepler_writes', cuando: 'checked_at', tipos: [TIPO_INTERRUPTOR_CHECADO] },
  { etapa: 'embarcado', tabla: 'commercial.order_ship_kepler_writes', cuando: 'shipped_at', tipos: [TIPO_INTERRUPTOR_EMBARCADO] },
];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const REINTENTABLES = ['rechazado', 'en_duda'] as const;

/** Una fila cruda de cualquiera de las tres bandejas. */
export interface FilaCrudaNoEscrito {
  id: string;
  branch: string;
  order_series: number;
  order_folio: string;
  status: string;
  note: string | null;
  attempts: number;
  cuando: string | Date;
  retried_by_name: string | null;
  retried_at: string | Date | null;
}

const iso = (v: string | Date | null): string | null => (v == null ? null : new Date(v).toISOString());

/** `[GP.12.3]` La fila de la pantalla (pura). */
export function filaNoEscrito(etapa: KeplerEtapa, f: FilaCrudaNoEscrito): KeplerNoEscritoFila {
  const estado: KeplerNoEscritoEstado = f.status === 'rechazado' || f.status === 'en_duda' ? f.status : 'pendiente';
  return {
    id: f.id, etapa, sucursal: f.branch,
    code: `UD40${String(f.order_series).padStart(2, '0')}-${f.order_folio}`,
    estado, motivo: f.note ?? null, intentos: Number(f.attempts) || 0,
    cuando: iso(f.cuando)!, reintentado_por: f.retried_by_name ?? null, reintentado_en: iso(f.retried_at),
    puede_reintentar: (REINTENTABLES as readonly string[]).includes(f.status),
  };
}

/**
 * `[GP.12.3]` — **«Por capturar en Kepler» como bandeja de lo que la Suite no pudo escribir** (plan §5). Lee las TRES
 * bandejas de estatus (SURTIDO, CHECADO, EMBARCADO) con el alcance por sucursal de quien consulta, dice cómo están los
 * interruptores (apagado ≠ «todo bien») y deja reintentar lo rechazado o en duda.
 */
@Injectable()
export class KeplerNoEscritoService {
  private readonly logger = new Logger(KeplerNoEscritoService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly scope: ScopeService,
    @Optional() private readonly surtido?: SurtidoKeplerService,
    @Optional() private readonly checado?: ChecadoKeplerService,
    @Optional() private readonly embarcado?: EmbarcadoKeplerService,
  ) {}

  private async sucursalesVisibles(): Promise<string[] | null> {
    const v = this.scope.intersect(await this.scope.current('almacen'), 'warehouse', null);
    return v === null ? null : [...v];
  }

  async listar(): Promise<KeplerNoEscritoResponse> {
    const tenantId = this.tenantCtx.requireTenantId();
    const lista = await this.sucursalesVisibles();
    const base = { generado_en: new Date().toISOString(), pendiente_min: PENDIENTE_MIN };
    if (lista && !lista.length) return { ...base, medido: true, sin_alcance: true, sucursales: [], filas: [], interruptores: [] };

    return this.tk.run(async (trx) => {
      const filas: KeplerNoEscritoFila[] = [];
      // La migración de GP.12.1 crea la bandeja de surtido y agrega `retried_*` a las otras dos: sin ella, no se lee nada.
      let medido = await this.existe(trx, TABLA_SURTIDO);
      for (const b of medido ? BANDEJAS : []) {
        if (!(await this.existe(trx, b.tabla))) { medido = false; continue; }
        const { rows } = await trx.raw(
          `SELECT t.id, t.branch, t.order_series, t.order_folio, t.status, t.note, t.attempts, t.${b.cuando} AS cuando,
                  COALESCE(NULLIF(btrim(u.nombre), ''), u.username) AS retried_by_name, t.retried_at
             FROM ${b.tabla} t
             LEFT JOIN identity.users u ON u.id = t.retried_by
            WHERE t.tenant_id = ?
              AND (t.status IN ('rechazado', 'en_duda')
                   OR (t.status IN ('pendiente', 'escribiendo') AND t.created_at < now() - (? || ' minutes')::interval))
              AND (?::text[] IS NULL OR t.branch = ANY(?::text[]))
            ORDER BY t.${b.cuando} DESC
            LIMIT 200`,
          [tenantId, PENDIENTE_MIN, lista, lista],
        );
        for (const r of rows as FilaCrudaNoEscrito[]) filas.push(filaNoEscrito(b.etapa, r));
      }
      filas.sort((a, c) => c.cuando.localeCompare(a.cuando));

      const interruptores: KeplerInterruptorEstado[] = [];
      if (await this.existe(trx, 'commercial.kepler_push_switch')) {
        const tipos = BANDEJAS.flatMap((b) => b.tipos);
        const etapaDe = new Map(BANDEJAS.flatMap((b) => b.tipos.map((t) => [t, b.etapa] as const)));
        const q = trx('commercial.kepler_push_switch').where({ tenant_id: tenantId }).whereIn('tipo', tipos);
        if (lista) q.whereIn('sucursal', lista);
        for (const s of (await q.orderBy(['sucursal', 'tipo']).select('sucursal', 'tipo', 'encendida', 'tope_dia')) as Array<{ sucursal: string; tipo: string; encendida: boolean; tope_dia: number | null }>) {
          interruptores.push({ sucursal: s.sucursal, etapa: etapaDe.get(s.tipo)!, tipo: s.tipo, encendida: !!s.encendida, tope_dia: s.tope_dia == null ? null : Number(s.tope_dia) });
        }
      } else medido = false;

      return { ...base, medido, sin_alcance: false, sucursales: lista ?? [...new Set(interruptores.map((i) => i.sucursal))], filas, interruptores };
    });
  }

  /**
   * Pasa a `pendiente` un rechazado o en duda (idempotente: si ya está en la fila no hace nada), con quién y cuándo, y
   * dispara la pasada de su etapa. Sólo dentro del alcance de quien lo pide.
   */
  async reintentar(etapa: string, id: string): Promise<KeplerReintentoResponse> {
    const b = BANDEJAS.find((x) => x.etapa === etapa);
    if (!b) throw new BadRequestException(`etapa inválida: ${etapa}. Válidas: ${BANDEJAS.map((x) => x.etapa).join(', ')}`);
    if (!UUID_RE.test(id)) throw new BadRequestException('id inválido');
    const tenantId = this.tenantCtx.requireTenantId();
    const userId = this.tenantCtx.get()?.userId ?? null;
    const lista = await this.sucursalesVisibles();

    const r = await this.tk.run(async (trx) => {
      if (!(await this.existe(trx, b.tabla)) || !(await this.existe(trx, TABLA_SURTIDO))) throw new NotFoundException('La bandeja todavía no existe en esta base');
      const fila = await trx(b.tabla).where({ tenant_id: tenantId, id }).forUpdate().first('id', 'branch', 'status');
      if (!fila || (lista && !lista.includes(fila.branch))) throw new NotFoundException('No se encontró ese pedido en la bandeja');
      if (!(REINTENTABLES as readonly string[]).includes(fila.status)) return { ya_estaba: true, estado: String(fila.status) };
      await trx(b.tabla).where({ tenant_id: tenantId, id, status: fila.status }).update({
        status: 'pendiente', attempts: 0, retried_by: userId, retried_at: trx.fn.now(), updated_by: userId, updated_at: trx.fn.now(),
      });
      return { ya_estaba: false, estado: 'pendiente' };
    });

    if (!r.ya_estaba) {
      const svc = etapa === 'surtido' ? this.surtido : etapa === 'checado' ? this.checado : this.embarcado;
      if (svc) {
        void svc.pasada(tenantId)
          .catch((e: unknown) => this.logger.error(`[GP.12.3] la pasada de ${etapa} tras reintentar falló: ${(e as Error)?.message}`));
      }
    }
    return r;
  }

  private async existe(trx: Knex.Transaction, tabla: string): Promise<boolean> {
    return !!(await trx.raw(`SELECT to_regclass(?) IS NOT NULL AS hay`, [tabla])).rows[0]?.hay;
  }
}
