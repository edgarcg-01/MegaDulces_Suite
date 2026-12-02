import { BadRequestException, Injectable, Logger, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Knex } from 'knex';
import { ScopeService, TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import {
  LABEL_PAPERS,
  type LabelPaper,
  type LabelPrintsResponse,
  type RegisterLabelPrintsBody,
  type RegisterLabelPrintsResult,
} from '@megadulces/contracts';
import { almacenDeUbicaciones, contextoDeAlcance } from './warehouse-locations-scope';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RUTA = 'warehouse/locations';
const T = 'commercial.warehouse_bin_label_prints';
/** Una sucursal grande tiene ~600 niveles; el tope sólo evita un cuerpo absurdo. */
export const LABEL_PRINT_MAX = 3000;
const PAPELES = new Set<string>(LABEL_PAPERS);

/**
 * ¿Existe la tabla? (migración `20261202071937`). Se pregunta ANTES de leer o escribir: atrapar el 42P01
 * dejaría la transacción abortada y el commit la desharía en silencio.
 */
async function hayTabla(trx: Knex | Knex.Transaction): Promise<boolean> {
  return !!(await trx.raw('SELECT to_regclass(?) AS t', [T])).rows[0]?.t;
}

/**
 * `[ICR.Z.P2]` Qué etiquetas de nivel se mandaron a imprimir, para reimprimir sólo las que faltan.
 *
 * Imprimir es de quien LEE el catálogo (todo el piso etiqueta): el alcance que se pide es el de lectura.
 * Sin la migración, leer responde `medido: false` (nunca «ninguna impresa») y anotar responde 503
 * `MIGRACION_PENDIENTE`: la impresión no depende de esto.
 */
@Injectable()
export class WarehouseLabelPrintsService {
  private readonly logger = new Logger(WarehouseLabelPrintsService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly scope: ScopeService,
  ) {}

  async list(warehouseIdRaw: unknown): Promise<LabelPrintsResponse> {
    const warehouseId = uuid(warehouseIdRaw, 'warehouse_id');
    const ctx = await contextoDeAlcance(this.scope, RUTA);
    return this.tk.run(async (trx) => {
      const wh = await almacenDeUbicaciones(trx, this.scope, ctx, warehouseId, false);
      if (!(await hayTabla(trx))) {
        return { medido: false as const, warehouse_id: wh.id, motivo: 'Todavía no se registra qué etiquetas se imprimieron (falta aplicar la migración).' };
      }
      // La última impresión de cada nivel, con quién la mandó.
      const rows: Array<{ bin_id: string; veces: string | number; ultima_at: Date | string; ultima_por: string }> = (
        await trx.raw(
          `SELECT DISTINCT ON (bin_id) bin_id, count(*) OVER (PARTITION BY bin_id) AS veces,
                  printed_at AS ultima_at, printed_by_name AS ultima_por
             FROM ${T}
            WHERE warehouse_id = ?
            ORDER BY bin_id, printed_at DESC`,
          [wh.id],
        )
      ).rows;
      return {
        medido: true as const,
        warehouse_id: wh.id,
        impresas: rows.map((r) => ({ bin_id: r.bin_id, veces: Number(r.veces), ultima_at: iso(r.ultima_at), ultima_por: r.ultima_por })),
      };
    });
  }

  async register(body: RegisterLabelPrintsBody): Promise<RegisterLabelPrintsResult> {
    const warehouseId = uuid(body?.warehouse_id, 'warehouse_id');
    const paper = String(body?.paper ?? '');
    if (!PAPELES.has(paper)) throw new BadRequestException(`paper inválido: ${LABEL_PAPERS.join(', ')}.`);
    if (!Array.isArray(body?.bin_ids) || !body.bin_ids.length) throw new BadRequestException('bin_ids vacío.');
    if (body.bin_ids.length > LABEL_PRINT_MAX) throw new BadRequestException(`Máximo ${LABEL_PRINT_MAX} etiquetas por tanda.`);
    const binIds = [...new Set(body.bin_ids.map((b) => uuid(b, 'bin_ids')))];
    const userId = this.userId();
    const ctx = await contextoDeAlcance(this.scope, RUTA);
    return this.tk.run(async (trx) => {
      const wh = await almacenDeUbicaciones(trx, this.scope, ctx, warehouseId, false);
      if (!(await hayTabla(trx))) {
        throw new ServiceUnavailableException({ code: 'MIGRACION_PENDIENTE', message: 'Se imprimió, pero todavía no se puede anotar (falta aplicar la migración).' });
      }
      const u = await trx('identity.users').where({ id: userId }).first('nombre', 'username');
      const nombre = String(u?.nombre ?? '').trim() || String(u?.username ?? '').trim() || 'Sin nombre';
      // Sólo los niveles de ESTE almacén; lo demás se cuenta como ignorado (la FK también lo exige).
      const bins: Array<{ id: string; code: string }> = await trx('commercial.warehouse_bins')
        .where({ warehouse_id: wh.id })
        .whereIn('id', binIds)
        .select('id', 'code');
      const batch = randomUUID();
      const ahora = new Date();
      if (bins.length) {
        await trx(T).insert(bins.map((b) => ({
          tenant_id: trx.raw('public.current_tenant_id()'),
          warehouse_id: wh.id, bin_id: b.id, code: b.code, paper: paper as LabelPaper, print_batch_id: batch,
          printed_at: ahora, printed_by: userId, printed_by_name: nombre, created_by: userId, updated_by: userId,
        })));
      }
      this.logger.log(`etiquetas de nivel ${wh.code}: ${bins.length} anotadas (${paper}), ${binIds.length - bins.length} ignoradas`);
      return { print_batch_id: batch, anotadas: bins.length, ignoradas: binIds.length - bins.length, printed_at: ahora.toISOString() };
    });
  }

  private userId(): string {
    const id = this.tenantCtx.get()?.userId;
    if (!id) throw new UnauthorizedException('Sin usuario en la sesión.');
    return id;
  }
}

function uuid(v: unknown, campo: string): string {
  const s = String(v ?? '').trim().toLowerCase();
  if (!UUID.test(s)) throw new BadRequestException(`${campo} inválido`);
  return s;
}

const iso = (v: Date | string): string => (v instanceof Date ? v.toISOString() : String(v));
