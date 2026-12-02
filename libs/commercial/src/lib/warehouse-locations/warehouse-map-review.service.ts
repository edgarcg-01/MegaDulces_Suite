import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import { ScopeService, TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import {
  LOCATION_RACK_RE,
  normalizeLocationCode,
  type LocationZone,
  type MapReviewDeactivateResult,
  type MapReviewFinishBody,
  type MapReviewHeader,
  type MapReviewRack,
  type MapReviewResponse,
  type MapReviewVerdict,
  type MapReviewVerdictBody,
} from '@megadulces/contracts';
import { almacenDeUbicaciones, type AlmacenUbicaciones } from './warehouse-locations-scope';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VEREDICTOS = new Set<MapReviewVerdict>(['ok', 'faltan_etiquetas', 'no_existe']);
export const MOTIVO_SIN_MIGRACION_REVISION =
  'Falta actualizar el sistema (migración 20261202080009): todavía no se puede guardar la revisión del mapa.';
const MOTIVO_BAJA = 'Revisión del mapa: el anaquel no existe en el piso';
const NOTA_MAX = 500;

interface Nivel { bin_id: string; code: string; zona: LocationZone; pasillo: string; rack: number; nivel: number | null; pick_sequence: number | null }
interface FilaRevision {
  id: string; warehouse_id: string; status: 'abierta' | 'terminada';
  started_by_name: string | null; started_at: Date | string; finished_by_name: string | null; finished_at: Date | string | null;
  racks_total: number | null; racks_ok: number | null; racks_faltan_etiquetas: number | null; racks_no_existe: number | null;
  racks_dados_de_baja: number | null; fuera_del_mapa: number | null; fuera_del_mapa_nota: string | null;
}
interface FilaVeredicto {
  rack_code: string; zona: LocationZone; pasillo: string; rack: number; verdict: MapReviewVerdict;
  niveles_sin_etiqueta: number[] | null; checked_by_name: string | null; checked_at: Date | string; deactivated_at: Date | string | null;
}

const iso = (d: Date | string | null): string | null => (d == null ? null : d instanceof Date ? d.toISOString() : String(d));
const codigoDeRack = (zona: string, pasillo: string, rack: number) => `${zona}${pasillo}${String(rack).padStart(2, '0')}`;

/** El error de negocio con su código estable (la pantalla lo lee, no el texto). */
function conflicto(code: string, message: string, extra: Record<string, unknown> = {}): ConflictException {
  return new ConflictException({ code, message, ...extra });
}

/**
 * ⭐ `[ICR.Z0.2]` — **La revisión del mapa contra el piso.** El capitán (o un supervisor) recorre la
 * tienda zona por zona y dice de cada anaquel: existe y tiene etiqueta en cada nivel · le faltan
 * etiquetas (cuáles) · no existe. Al final declara cuántos anaqueles hay en el piso que el mapa no
 * tiene, y queda un resumen con quién y cuándo.
 *
 * ⛔ Dar de baja un anaquel que no existe: sólo con confirmación explícita, sólo si se dijo «no
 * existe» en esta revisión, y **nunca** si un producto asignado ahí tiene existencia en el almacén
 * (`analytics.v_erp_stock_on_hand`, la existencia derivada del ODS). Si esa existencia no se puede
 * leer, tampoco: no medido no es cero. Las asignaciones de productos SIN existencia se quitan con
 * el anaquel (quedan con `deleted_at`/`deleted_by`, no se borran).
 */
@Injectable()
export class WarehouseMapReviewService {
  private readonly logger = new Logger(WarehouseMapReviewService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly scope: ScopeService,
  ) {}

  private async ctx() {
    return { visibles: await this.scope.warehouseIds({}, 'warehouse/locations', 'almacen'), resuelto: await this.scope.current('almacen') };
  }

  private uid(): string {
    const u = this.tenantCtx.get()?.userId;
    if (!u) throw new BadRequestException('No se sabe quién eres: vuelve a iniciar sesión.');
    return u;
  }

  private static async hayTablas(t: Knex): Promise<boolean> {
    const { rows } = (await t.raw(`SELECT to_regclass('commercial.warehouse_map_review_racks') IS NOT NULL AS ok`)) as { rows: { ok: boolean }[] };
    return !!rows[0]?.ok;
  }

  private static async exigirTablas(t: Knex): Promise<void> {
    if (!(await WarehouseMapReviewService.hayTablas(t))) throw conflicto('REVISION_SIN_MIGRACION', MOTIVO_SIN_MIGRACION_REVISION);
  }

  // ── Lectura ──────────────────────────────────────────────────────────────────────────────────

  async get(warehouseIdRaw: string): Promise<MapReviewResponse> {
    this.tenantCtx.requireTenantId();
    const warehouseId = String(warehouseIdRaw ?? '').toLowerCase();
    if (!UUID.test(warehouseId)) throw new BadRequestException('warehouse_id inválido');
    const ctx = await this.ctx();
    return this.tk.run(async (trx) => {
      const wh = await almacenDeUbicaciones(trx, this.scope, ctx, warehouseId, false);
      return this.leer(trx, wh);
    });
  }

  private async leer(trx: Knex, wh: AlmacenUbicaciones): Promise<MapReviewResponse> {
    const warehouse = { id: wh.id, code: wh.code, name: wh.name };
    if (!(await WarehouseMapReviewService.hayTablas(trx))) return { medido: false, warehouse, motivo: MOTIVO_SIN_MIGRACION_REVISION };
    const rev = (await trx.raw(
      `SELECT r.*, COALESCE(us.nombre, us.username) AS started_by_name, COALESCE(uf.nombre, uf.username) AS finished_by_name
         FROM commercial.warehouse_map_reviews r
         LEFT JOIN identity.users us ON us.id = r.started_by
         LEFT JOIN identity.users uf ON uf.id = r.finished_by
        WHERE r.warehouse_id = ?
        ORDER BY (r.status = 'abierta') DESC, r.started_at DESC
        LIMIT 1`,
      [wh.id],
    )).rows[0] as FilaRevision | undefined;
    const vivos = await this.nivelesVivos(trx, wh.id);
    const veredictos = rev ? await this.veredictos(trx, rev.id) : [];
    return { medido: true, warehouse, revision: rev ? cabecera(rev) : null, anaqueles: armarAnaqueles(vivos, veredictos) };
  }

  private async nivelesVivos(trx: Knex, warehouseId: string, rackCode?: string): Promise<Nivel[]> {
    const q = trx('commercial.warehouse_bins as b')
      .where({ 'b.warehouse_id': warehouseId, 'b.familia': 'ubicacion' })
      .whereNot('b.estado', 'baja')
      .whereNotNull('b.rack')
      .select('b.id as bin_id', 'b.code', 'b.zona', 'b.pasillo', 'b.rack', 'b.nivel', 'b.pick_sequence')
      .orderBy([{ column: 'b.pick_sequence', order: 'asc', nulls: 'last' }, { column: 'b.code' }]);
    if (rackCode) {
      q.where({ 'b.zona': rackCode[0], 'b.pasillo': rackCode[1], 'b.rack': Number(rackCode.slice(2, 4)) });
    }
    return ((await q) as Nivel[]).map((n) => ({ ...n, rack: Number(n.rack), nivel: n.nivel == null ? null : Number(n.nivel) }));
  }

  private async veredictos(trx: Knex, reviewId: string): Promise<FilaVeredicto[]> {
    return (await trx.raw(
      `SELECT v.rack_code, v.zona, v.pasillo, v.rack, v.verdict, v.niveles_sin_etiqueta, v.checked_at, v.deactivated_at,
              COALESCE(u.nombre, u.username) AS checked_by_name
         FROM commercial.warehouse_map_review_racks v
         LEFT JOIN identity.users u ON u.id = v.checked_by
        WHERE v.review_id = ?`,
      [reviewId],
    )).rows as FilaVeredicto[];
  }

  // ── Escrituras ───────────────────────────────────────────────────────────────────────────────

  /** Empieza la revisión del almacén. Si ya hay una abierta, devuelve ésa (idempotente). */
  async start(warehouseIdRaw: string): Promise<MapReviewResponse> {
    this.tenantCtx.requireTenantId();
    const warehouseId = String(warehouseIdRaw ?? '').toLowerCase();
    if (!UUID.test(warehouseId)) throw new BadRequestException('warehouse_id inválido');
    const uid = this.uid();
    const ctx = await this.ctx();
    return this.tk.run(async (trx) => {
      const wh = await almacenDeUbicaciones(trx, this.scope, ctx, warehouseId, true);
      await WarehouseMapReviewService.exigirTablas(trx);
      await trx.raw(
        `INSERT INTO commercial.warehouse_map_reviews (tenant_id, warehouse_id, status, started_by, created_by, updated_by)
         VALUES (public.current_tenant_id(), ?, 'abierta', ?, ?, ?)
         ON CONFLICT (tenant_id, warehouse_id) WHERE status = 'abierta' DO NOTHING`,
        [wh.id, uid, uid, uid],
      );
      return this.leer(trx, wh);
    });
  }

  /** La revisión ABIERTA (bloqueada) y su almacén con alcance de escritura. */
  private async abierta(trx: Knex.Transaction, reviewId: string, ctx: Awaited<ReturnType<WarehouseMapReviewService['ctx']>>): Promise<{ wh: AlmacenUbicaciones; id: string }> {
    if (!UUID.test(reviewId)) throw new BadRequestException('Revisión inválida.');
    await WarehouseMapReviewService.exigirTablas(trx);
    const r = await trx('commercial.warehouse_map_reviews').where({ id: reviewId }).forUpdate().first('id', 'warehouse_id', 'status');
    if (!r) throw new NotFoundException('Revisión no encontrada.');
    const wh = await almacenDeUbicaciones(trx, this.scope, ctx, r.warehouse_id, true);
    if (r.status !== 'abierta') throw conflicto('REVISION_TERMINADA', 'Esta revisión ya se terminó. Empieza otra para cambiar algo.');
    return { wh, id: r.id };
  }

  private static rack(raw: string): string {
    const code = normalizeLocationCode(raw);
    if (!LOCATION_RACK_RE.test(code)) throw new BadRequestException(`${code || 'Eso'} no es un anaquel: zona, pasillo y 2 dígitos, como TA01.`);
    return code;
  }

  async setVerdict(reviewId: string, rackRaw: string, body: MapReviewVerdictBody): Promise<MapReviewRack> {
    this.tenantCtx.requireTenantId();
    const rack = WarehouseMapReviewService.rack(rackRaw);
    const verdict = body?.verdict;
    if (!VEREDICTOS.has(verdict)) throw new BadRequestException('Elige: existe con todas sus etiquetas, faltan etiquetas o no existe.');
    const crudos = body?.niveles_sin_etiqueta ?? [];
    if (!Array.isArray(crudos) || crudos.some((n) => !Number.isInteger(n))) throw new BadRequestException('Los niveles sin etiqueta van como números.');
    const niveles = [...new Set(crudos)].sort((a, b) => a - b);
    if (verdict === 'faltan_etiquetas' && !niveles.length) throw new BadRequestException('Marca qué niveles no tienen etiqueta.');
    if (verdict !== 'faltan_etiquetas' && niveles.length) throw new BadRequestException('Los niveles sin etiqueta sólo van con «Faltan etiquetas».');
    const uid = this.uid();
    const ctx = await this.ctx();
    return this.tk.run(async (trx) => {
      const { wh, id } = await this.abierta(trx, reviewId, ctx);
      const vivos = await this.nivelesVivos(trx, wh.id, rack);
      const previo = await trx('commercial.warehouse_map_review_racks').where({ review_id: id, rack_code: rack }).first('deactivated_at');
      if (previo?.deactivated_at) throw conflicto('RACK_DADO_DE_BAJA', `${rack} ya se dio de baja en esta revisión.`);
      if (!vivos.length) throw new NotFoundException(`${rack} no está en el mapa de ${wh.name}.`);
      const existentes = new Set(vivos.map((n) => n.nivel));
      const ajenos = niveles.filter((n) => !existentes.has(n));
      if (ajenos.length) throw new BadRequestException(`${rack} no tiene nivel ${ajenos.join(', ')} en el mapa.`);
      await trx.raw(
        `INSERT INTO commercial.warehouse_map_review_racks
           (tenant_id, review_id, rack_code, zona, pasillo, rack, verdict, niveles_sin_etiqueta, checked_by, created_by, updated_by)
         VALUES (public.current_tenant_id(), ?, ?, ?, ?, ?, ?, ?::smallint[], ?, ?, ?)
         ON CONFLICT (tenant_id, review_id, rack_code) DO UPDATE SET
           verdict = EXCLUDED.verdict, niveles_sin_etiqueta = EXCLUDED.niveles_sin_etiqueta,
           checked_by = EXCLUDED.checked_by, checked_at = now(), updated_by = EXCLUDED.updated_by, updated_at = now()`,
        [id, rack, rack[0], rack[1], Number(rack.slice(2, 4)), verdict, niveles, uid, uid, uid],
      );
      const v = (await this.veredictos(trx, id)).filter((x) => x.rack_code === rack);
      return armarAnaqueles(vivos, v)[0];
    });
  }

  /**
   * La existencia de los productos en el almacén, de la vista derivada del ODS. `protected` para
   * que la prueba de integración pueda poner una existencia conocida sin sembrar Kepler.
   * ⛔ Lanza si no se puede leer: quien llama NO lo trata como cero.
   */
  protected async existencia(trx: Knex, warehouseId: string, productIds: string[]): Promise<Map<string, number>> {
    if (!productIds.length) return new Map();
    const rows = await trx.transaction(async (sp) => {
      await sp.raw(`SET LOCAL statement_timeout = '10s'`);
      return (await sp.raw(
        `SELECT product_id, sum(qty_stock_units)::float8 AS q
           FROM analytics.v_erp_stock_on_hand
          WHERE warehouse_id = ? AND product_id = ANY(?::uuid[])
          GROUP BY product_id`,
        [warehouseId, productIds],
      )).rows as Array<{ product_id: string; q: number }>;
    });
    return new Map(rows.map((r) => [r.product_id, Number(r.q) || 0]));
  }

  async deactivate(reviewId: string, rackRaw: string, body: { confirmo?: boolean }): Promise<MapReviewDeactivateResult> {
    this.tenantCtx.requireTenantId();
    const rack = WarehouseMapReviewService.rack(rackRaw);
    if (body?.confirmo !== true) throw new BadRequestException({ code: 'CONFIRMACION_REQUERIDA', message: `Confirma que ${rack} no existe en el piso para darlo de baja.` });
    const uid = this.uid();
    const ctx = await this.ctx();
    return this.tk.run(async (trx) => {
      const { wh, id } = await this.abierta(trx, reviewId, ctx);
      const v = await trx('commercial.warehouse_map_review_racks').where({ review_id: id, rack_code: rack }).forUpdate().first('id', 'verdict', 'deactivated_at');
      if (!v || v.verdict !== 'no_existe') throw conflicto('PRIMERO_DI_QUE_NO_EXISTE', `Primero marca ${rack} como «No existe».`);
      if (v.deactivated_at) return { rack, dadas_de_baja: 0, asignaciones_quitadas: 0 };
      const bins = (await trx('commercial.warehouse_bins')
        .where({ warehouse_id: wh.id, familia: 'ubicacion', zona: rack[0], pasillo: rack[1], rack: Number(rack.slice(2, 4)) })
        .whereNot('estado', 'baja')
        .forUpdate()
        .select('id')) as Array<{ id: string }>;
      const binIds = bins.map((b) => b.id);
      const asign = binIds.length
        ? ((await trx('commercial.bin_assignments as a')
            .leftJoin('catalog.products as p', 'p.id', 'a.product_id')
            .whereIn('a.bin_id', binIds)
            .whereNull('a.deleted_at')
            .select('a.id', 'a.product_id', 'p.nombre', 'p.sku')) as Array<{ id: string; product_id: string; nombre: string | null; sku: string | null }>)
        : [];
      const productos = [...new Set(asign.map((a) => a.product_id))];
      let ex: Map<string, number>;
      try {
        ex = await this.existencia(trx, wh.id, productos);
      } catch (e) {
        this.logger.warn(`[ICR.Z0.2] existencia no medida al dar de baja ${rack}: ${(e as Error).message}`);
        throw conflicto('EXISTENCIA_NO_MEDIDA', `No se pudo leer la existencia de los productos de ${rack}; no se da de baja sin saberlo. Intenta en un momento.`);
      }
      const conExistencia = asign.filter((a) => (ex.get(a.product_id) ?? 0) > 0);
      if (conExistencia.length) {
        const nombres = [...new Set(conExistencia.map((a) => a.nombre ?? a.sku ?? a.product_id))];
        throw conflicto(
          'RACK_CON_EXISTENCIA',
          `${rack} no se da de baja: ${nombres.length} ${nombres.length === 1 ? 'producto asignado ahí tiene' : 'productos asignados ahí tienen'} existencia (${nombres.slice(0, 3).join(', ')}${nombres.length > 3 ? '…' : ''}). Búscalos y cámbialos de lugar primero.`,
          { productos: nombres },
        );
      }
      const quitadas = asign.length
        ? await trx('commercial.bin_assignments').whereIn('id', asign.map((a) => a.id)).update({ deleted_at: trx.fn.now(), deleted_by: uid, updated_by: uid, updated_at: trx.fn.now() })
        : 0;
      const dadas = binIds.length
        ? await trx('commercial.warehouse_bins').whereIn('id', binIds).update({ estado: 'baja', active: false, motivo_estado: MOTIVO_BAJA, updated_by: uid, updated_at: trx.fn.now() })
        : 0;
      await trx('commercial.warehouse_map_review_racks').where({ id: v.id }).update({ deactivated_by: uid, deactivated_at: trx.fn.now(), updated_by: uid, updated_at: trx.fn.now() });
      this.logger.log(`[ICR.Z0.2] ${wh.code} ${rack}: ${dadas} niveles de baja, ${quitadas} asignaciones sin existencia quitadas.`);
      return { rack, dadas_de_baja: Number(dadas), asignaciones_quitadas: Number(quitadas) };
    });
  }

  /** Termina: exige veredicto en TODOS los anaqueles vivos y congela el resumen con quién y cuándo. */
  async finish(reviewId: string, body: MapReviewFinishBody): Promise<MapReviewResponse> {
    this.tenantCtx.requireTenantId();
    const fuera = Number(body?.fuera_del_mapa);
    if (!Number.isInteger(fuera) || fuera < 0) throw new BadRequestException('Di cuántos anaqueles hay en el piso que no están en el mapa (0 si ninguno).');
    const nota = String(body?.nota ?? '').trim();
    if (fuera > 0 && !nota) throw new BadRequestException('Escribe dónde están los anaqueles que no están en el mapa.');
    if (nota.length > NOTA_MAX) throw new BadRequestException(`La nota no puede pasar de ${NOTA_MAX} caracteres.`);
    const uid = this.uid();
    const ctx = await this.ctx();
    return this.tk.run(async (trx) => {
      const { wh, id } = await this.abierta(trx, reviewId, ctx);
      const anaqueles = armarAnaqueles(await this.nivelesVivos(trx, wh.id), await this.veredictos(trx, id));
      const pendientes = anaqueles.filter((a) => !a.veredicto).map((a) => a.code);
      if (pendientes.length) {
        throw conflicto('FALTAN_ANAQUELES', `Faltan ${pendientes.length} ${pendientes.length === 1 ? 'anaquel' : 'anaqueles'} por revisar: ${pendientes.slice(0, 8).join(', ')}${pendientes.length > 8 ? '…' : ''}.`, { pendientes });
      }
      const r = resumirAnaqueles(anaqueles);
      await trx('commercial.warehouse_map_reviews').where({ id }).update({
        status: 'terminada', finished_by: uid, finished_at: trx.fn.now(),
        ...r, fuera_del_mapa: fuera, fuera_del_mapa_nota: nota || null, updated_by: uid, updated_at: trx.fn.now(),
      });
      return this.leer(trx, wh);
    });
  }
}

/** Los anaqueles del mapa vivo + los que se dieron de baja en la revisión, con su veredicto. */
export function armarAnaqueles(vivos: readonly Nivel[], veredictos: readonly FilaVeredicto[]): MapReviewRack[] {
  const porRack = new Map<string, { zona: LocationZone; pasillo: string; rack: number; orden: number; niveles: Nivel[] }>();
  for (const n of vivos) {
    const k = codigoDeRack(n.zona, n.pasillo, n.rack);
    const g = porRack.get(k) ?? { zona: n.zona, pasillo: n.pasillo, rack: n.rack, orden: Number.MAX_SAFE_INTEGER, niveles: [] };
    g.niveles.push(n);
    g.orden = Math.min(g.orden, n.pick_sequence ?? Number.MAX_SAFE_INTEGER);
    porRack.set(k, g);
  }
  const porVeredicto = new Map(veredictos.map((v) => [v.rack_code, v]));
  for (const v of veredictos) {
    if (!porRack.has(v.rack_code)) porRack.set(v.rack_code, { zona: v.zona, pasillo: v.pasillo, rack: Number(v.rack), orden: Number.MAX_SAFE_INTEGER, niveles: [] });
  }
  return [...porRack.entries()]
    .sort(([ka, a], [kb, b]) => a.orden - b.orden || ka.localeCompare(kb))
    .map(([code, g]) => {
      const v = porVeredicto.get(code);
      return {
        code,
        zona: g.zona,
        pasillo: g.pasillo,
        rack: g.rack,
        niveles: g.niveles.sort((a, b) => (a.nivel ?? 0) - (b.nivel ?? 0)).map((n) => ({ bin_id: n.bin_id, code: n.code, nivel: n.nivel })),
        veredicto: v
          ? {
              verdict: v.verdict,
              niveles_sin_etiqueta: (v.niveles_sin_etiqueta ?? []).map(Number),
              checked_by_name: v.checked_by_name,
              checked_at: iso(v.checked_at) as string,
              dado_de_baja: v.deactivated_at != null,
            }
          : null,
      };
    });
}

export function resumirAnaqueles(a: readonly MapReviewRack[]): Pick<FilaRevision, 'racks_total' | 'racks_ok' | 'racks_faltan_etiquetas' | 'racks_no_existe' | 'racks_dados_de_baja'> {
  const con = a.filter((x) => x.veredicto);
  return {
    racks_total: a.length,
    racks_ok: con.filter((x) => x.veredicto!.verdict === 'ok').length,
    racks_faltan_etiquetas: con.filter((x) => x.veredicto!.verdict === 'faltan_etiquetas').length,
    racks_no_existe: con.filter((x) => x.veredicto!.verdict === 'no_existe').length,
    racks_dados_de_baja: con.filter((x) => x.veredicto!.dado_de_baja).length,
  };
}

function cabecera(r: FilaRevision): MapReviewHeader {
  return {
    id: r.id,
    status: r.status,
    started_by_name: r.started_by_name,
    started_at: iso(r.started_at) as string,
    finished_by_name: r.finished_by_name,
    finished_at: iso(r.finished_at),
    resumen:
      r.status === 'terminada'
        ? {
            racks_total: Number(r.racks_total) || 0,
            racks_ok: Number(r.racks_ok) || 0,
            racks_faltan_etiquetas: Number(r.racks_faltan_etiquetas) || 0,
            racks_no_existe: Number(r.racks_no_existe) || 0,
            racks_dados_de_baja: Number(r.racks_dados_de_baja) || 0,
            fuera_del_mapa: Number(r.fuera_del_mapa) || 0,
            fuera_del_mapa_nota: r.fuera_del_mapa_nota,
          }
        : null,
  };
}
