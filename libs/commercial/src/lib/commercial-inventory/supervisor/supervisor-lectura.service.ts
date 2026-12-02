/**
 * ⭐⭐ `[ICR.UI.S]` Las lecturas del panel del supervisor que el servidor no publicaba (entrega de J,
 * 2026-12-02): el anaquel nivel por nivel, la gente (dónde está, su ritmo, su recorrido) y las
 * capturas en vivo de un anaquel. **Sólo lectura.** Las reglas viven en `supervisor-lectura.ts`.
 *
 * ── Quién ─────────────────────────────────────────────────────────────────────────────────────
 * Igual que la compuerta (C): la llave `SUPERVISAR` en el controlador y, aquí, ser el supervisor
 * ASIGNADO al folio o su capitán. El supervisor con zona sólo ve su zona (contrato §5): un anaquel
 * de otra zona da 403 `FUERA_DE_TU_ZONA`; la gente se filtra por las zonas de su recorrido.
 * ⚠️ La regla «supervisor o capitán» está COPIADA de `InventoryGateService.exigirSupervisorDelFolio`
 * (privada, en `compuerta/`, archivo de otro frente): deuda con nombre — subirla a un primitivo
 * compartido cuando la integración toque la compuerta (ADR-056).
 *
 * ── Ciego ─────────────────────────────────────────────────────────────────────────────────────
 * Ninguna cantidad viaja mientras el conteo de ESE anaquel está abierto; nunca el teórico.
 */
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import { nivelesDelRack } from '../niveles-del-rack';
import { zonaDelSupervisorSql } from './zona-del-supervisor';
import {
  MAX_EN_VIVO,
  ZONA_HORARIA,
  armarDesglose,
  armarGente,
  capturaEnVivo,
  diaDelNegocio,
  sqlHoraDeLaCaptura,
  type CapturaLeida,
  type CapturasEnVivo,
  type DesgloseDelAnaquel,
  type FilaRackDePersona,
  type GenteDelFolio,
  type GranoDeCaptura,
  type UltimaDePersona,
} from './supervisor-lectura';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DIA = /^\d{4}-\d{2}-\d{2}$/;

/** Códigos estables (la pantalla los distingue sin leer el texto). */
export const CODIGOS_SUPERVISOR = {
  noEresSupervisor: 'NO_ERES_SUPERVISOR_DEL_FOLIO',
  fueraDeTuZona: 'FUERA_DE_TU_ZONA',
} as const;

interface Alcance {
  rol: 'capitan' | 'supervisor';
  zonas: string[] | null;
}

interface FolioLeido {
  id: string;
  folio: string;
  warehouse_id: string;
}

interface Esquema {
  conNivel: boolean;
  conTelefono: boolean;
  conPliegue: boolean;
  conVacios: boolean;
  conOtros: boolean;
  conDuenos: boolean;
  conRackVacio: boolean;
}

@Injectable()
export class InventorySupervisorLecturaService {
  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
  ) {}

  // ═════════════════════════════════════════════════════════════════════════════════════════
  // GET counts/:id/supervisor/rack/:aisleId
  // ═════════════════════════════════════════════════════════════════════════════════════════

  async rack(countId: string, aisleId: string): Promise<DesgloseDelAnaquel> {
    const uid = this.userId();
    const rackId = this.rackId(aisleId);
    return this.tk.run(async (trx) => {
      const f = await this.folio(trx, countId);
      const alcance = await this.alcance(trx, countId, uid);
      const esq = await this.esquema(trx);
      const anaquel = await this.anaquel(trx, f, rackId, alcance);
      const noMedido: string[] = [];
      if (!esq.conNivel) noMedido.push('Nivel de cada captura: falta la migración 20261202005143 (todas salen «sin nivel»).');
      if (!esq.conTelefono) noMedido.push('Hora del teléfono: falta la migración 20261202005143 (se usa la hora de llegada).');
      if (!esq.conDuenos) noMedido.push('Quién ayuda en cada nivel: falta la migración de la ayuda por niveles (20261202071719).');

      const { rows: vueltas } = (await trx.raw(
        `SELECT s.pass::int AS pass, s.status, COALESCE(h.nombre, h.username) AS tiene, s.taken_at,
                ${esq.conRackVacio ? 's.closed_empty' : 'NULL::boolean AS closed_empty'}
           FROM commercial.inventory_count_rack_state s
           LEFT JOIN identity.users h ON h.id = s.holder_id
          WHERE s.count_id = ? AND s.aisle_id IS NOT DISTINCT FROM ?::uuid
          ORDER BY s.pass`,
        [countId, rackId],
      )) as { rows: { pass: number; status: string; tiene: string | null; taken_at: Date | null; closed_empty: boolean | null }[] };

      const capturas = await this.capturasDelAnaquel(trx, countId, rackId, esq);
      const niveles = await nivelesDelRack(trx, rackId);

      const vacios = esq.conVacios && rackId
        ? ((
            await trx.raw(
              `SELECT e.pass::int AS pass, e.bin_id, COALESCE(u.nombre, u.username) AS por, e.declared_at AS en
                 FROM commercial.inventory_count_level_state e
                 LEFT JOIN identity.users u ON u.id = e.declared_by
                WHERE e.count_id = ? AND e.aisle_id = ?::uuid AND e.empty = true`,
              [countId, rackId],
            )
          ).rows as { pass: number; bin_id: string; por: string | null; en: Date }[])
        : [];

      const otros = esq.conOtros && rackId
        ? ((
            await trx.raw(
              `SELECT o.pass::int AS pass, o.bin_id, o.item_id::text AS item_id,
                      COALESCE(p.nombre, p.sku, i.product_sku) AS producto,
                      COALESCE(u.nombre, u.username) AS por, o.reported_at AS en
                 FROM commercial.inventory_count_needs_other_counter o
                 JOIN commercial.inventory_count_items i ON i.id = o.item_id
                 LEFT JOIN catalog.products p ON p.id = i.product_id
                 LEFT JOIN identity.users u ON u.id = o.reported_by
                WHERE o.count_id = ? AND o.aisle_id = ?::uuid`,
              [countId, rackId],
            )
          ).rows as { pass: number; bin_id: string | null; item_id: string; producto: string | null; por: string | null; en: Date }[])
        : [];

      // El mapa: lo que UB pone en las ubicaciones de este anaquel (cualquier nivel) y es renglón del folio.
      const mapa = rackId
        ? ((
            await trx.raw(
              `SELECT DISTINCT v.bin_id, i.id::text AS item_id, COALESCE(p.nombre, p.sku, i.product_sku) AS producto,
                      COALESCE(p.sku, i.product_sku) AS sku, v.presentacion_rotulo AS presentacion
                 FROM commercial.warehouse_bins rb
                 JOIN commercial.v_product_bin_location v
                   ON v.warehouse_id = rb.warehouse_id AND v.zona IS NOT DISTINCT FROM rb.zona
                  AND v.pasillo IS NOT DISTINCT FROM rb.pasillo AND v.rack IS NOT DISTINCT FROM rb.rack
                 JOIN commercial.inventory_count_items i ON i.product_id = v.product_id AND i.count_id = ?
                 LEFT JOIN catalog.products p ON p.id = i.product_id
                WHERE rb.id = ?::uuid
                ORDER BY 3`,
              [countId, rackId],
            )
          ).rows as { bin_id: string; item_id: string; producto: string; sku: string | null; presentacion: string | null }[])
        : null;

      const duenos = esq.conDuenos && rackId
        ? ((
            await trx.raw(
              `SELECT o.pass::int AS pass, o.bin_id, COALESCE(u.nombre, u.username) AS nombre, o.since, o.closed_at,
                      (o.given_by_user_id IS NOT NULL) AS es_ayuda
                 FROM commercial.inventory_count_level_owner o
                 LEFT JOIN identity.users u ON u.id = o.owner_user_id
                WHERE o.count_id = ? AND o.aisle_id = ?::uuid`,
              [countId, rackId],
            )
          ).rows as { pass: number; bin_id: string; nombre: string | null; since: Date; closed_at: Date | null; es_ayuda: boolean }[])
        : esq.conDuenos
          ? []
          : null;

      return armarDesglose({ folio: f.folio, anaquel, leidaEn: new Date(), vueltas, niveles, capturas, vacios, otros, mapa, duenos, noMedido });
    });
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════
  // GET counts/:id/supervisor/rack/:aisleId/live
  // ═════════════════════════════════════════════════════════════════════════════════════════

  async live(countId: string, aisleId: string, limite?: number): Promise<CapturasEnVivo> {
    const uid = this.userId();
    const rackId = this.rackId(aisleId);
    const lim = Number.isFinite(limite) ? Math.min(Math.max(Math.floor(limite as number), 1), MAX_EN_VIVO) : 20;
    return this.tk.run(async (trx) => {
      const f = await this.folio(trx, countId);
      const alcance = await this.alcance(trx, countId, uid);
      const esq = await this.esquema(trx);
      const anaquel = await this.anaquel(trx, f, rackId, alcance);
      const { rows: estados } = (await trx.raw(
        `SELECT pass::int AS pass, status FROM commercial.inventory_count_rack_state WHERE count_id = ? AND aisle_id IS NOT DISTINCT FROM ?::uuid`,
        [countId, rackId],
      )) as { rows: { pass: number; status: string }[] };
      const cerradas = new Set(estados.filter((e) => e.status === 'done').map((e) => Number(e.pass)));
      const h = sqlHoraDeLaCaptura('l', esq.conTelefono);
      const { rows } = (await trx.raw(
        `SELECT l.scan_uuid::text AS scan_uuid, l.item_id::text AS item_id, l.slot, l.aisle_id, l.applied_by, l.applied_at,
                ${esq.conTelefono ? 'l.client_captured_at' : 'NULL::timestamptz AS client_captured_at'},
                l.quantity, l.quantity_native, l.unit,
                ${esq.conPliegue ? 'l.capture_kind, l.undoes_scan_uuid' : 'NULL::text AS capture_kind, NULL::uuid AS undoes_scan_uuid'},
                ${esq.conNivel ? 'l.bin_id, wb.code AS nivel_codigo' : 'NULL::uuid AS bin_id, NULL::text AS nivel_codigo'},
                COALESCE(p.nombre, p.sku, i.product_sku) AS producto, COALESCE(p.sku, i.product_sku) AS sku,
                COALESCE(u.nombre, u.username) AS persona,
                ${
                  esq.conPliegue
                    ? `EXISTS (SELECT 1 FROM commercial.inventory_count_scan_log d
                                WHERE d.tenant_id = l.tenant_id AND d.count_id = l.count_id AND d.capture_kind = 'undo'
                                  AND d.undoes_scan_uuid = l.scan_uuid AND d.applied_by = l.applied_by)`
                    : 'false'
                } AS deshecha,
                count(*) OVER ()::int AS total
           FROM commercial.inventory_count_scan_log l
           LEFT JOIN commercial.inventory_count_items i ON i.id = l.item_id
           LEFT JOIN catalog.products p ON p.id = i.product_id
           LEFT JOIN identity.users u ON u.id = l.applied_by
           ${esq.conNivel ? 'LEFT JOIN commercial.warehouse_bins wb ON wb.id = l.bin_id' : ''}
          WHERE l.count_id = ? AND l.aisle_id IS NOT DISTINCT FROM ?::uuid AND l.item_id IS NOT NULL
          ORDER BY ${h.hora} DESC, l.applied_at DESC, l.scan_uuid DESC
          LIMIT ?`,
        [countId, rackId, lim],
      )) as { rows: (CapturaLeida & { nivel_codigo: string | null; deshecha: boolean; total: number })[] };
      const noMedido: string[] = [];
      if (!esq.conTelefono) noMedido.push('Hora del teléfono: falta la migración 20261202005143 (se usa la hora de llegada).');
      return {
        folio: f.folio,
        anaquel,
        leida_en: new Date().toISOString(),
        vueltas_abiertas: estados.length ? estados.map((e) => Number(e.pass)).filter((p) => !cerradas.has(p)).sort((a, b) => a - b) : [1],
        capturas: rows.map((r) => capturaEnVivo(r, cerradas)),
        total: rows[0] ? Number(rows[0].total) : 0,
        no_medido: noMedido,
      };
    });
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════
  // GET counts/:id/supervisor/people
  // ═════════════════════════════════════════════════════════════════════════════════════════

  async people(countId: string, dia?: string): Promise<GenteDelFolio> {
    const uid = this.userId();
    if (dia != null && dia !== '' && !DIA.test(dia)) throw new BadRequestException('dia inválido (YYYY-MM-DD)');
    const leidaEn = new Date();
    const elDia = dia || diaDelNegocio(leidaEn);
    return this.tk.run(async (trx) => {
      const f = await this.folio(trx, countId);
      const alcance = await this.alcance(trx, countId, uid);
      const esq = await this.esquema(trx);
      const h = sqlHoraDeLaCaptura('l', esq.conTelefono);
      const noMedido: string[] = [];
      if (!esq.conTelefono) noMedido.push('Hora del teléfono: falta la migración 20261202005143 (todo sale con la hora de llegada).');
      if (!esq.conNivel) noMedido.push('Nivel donde está cada quien: falta la migración 20261202005143.');
      if (!esq.conDuenos) noMedido.push('Ayuda por niveles en el recorrido: falta la migración 20261202071719.');
      noMedido.push('Capturas que siguen en el teléfono sin subir: el servidor no las ve hasta que llegan.');

      // Una sola pasada por la bitácora del folio: la hora creíble de cada fila y si cuenta como captura.
      const cte = `${esq.conPliegue ? `deshace AS MATERIALIZED (SELECT undoes_scan_uuid, applied_by FROM commercial.inventory_count_scan_log WHERE count_id = ? AND capture_kind = 'undo' AND undoes_scan_uuid IS NOT NULL),` : ''}
      cap AS MATERIALIZED (
        SELECT l.applied_by, l.aisle_id, l.slot, l.applied_at,
               ${esq.conNivel ? 'l.bin_id' : 'NULL::uuid AS bin_id'},
               ${h.hora} AS hora, ${h.delTelefono} AS del_telefono,
               ${
                 esq.conPliegue
                   ? `(l.capture_kind IS DISTINCT FROM 'undo' AND NOT EXISTS (
                        SELECT 1 FROM deshace d WHERE d.undoes_scan_uuid = l.scan_uuid AND d.applied_by = l.applied_by))`
                   : 'true'
               } AS cuenta
          FROM commercial.inventory_count_scan_log l
         WHERE l.count_id = ? AND l.applied_by IS NOT NULL AND l.item_id IS NOT NULL
      )`;
      const binds = esq.conPliegue ? [countId, countId] : [countId];
      const { rows: granos } = (await trx.raw(
        `WITH ${cte}
         SELECT c.applied_by, c.aisle_id, c.slot, c.bin_id, wb.code AS bin_codigo, wb.nivel AS bin_nivel,
                to_char(date_trunc('hour', c.hora AT TIME ZONE '${ZONA_HORARIA}'), 'YYYY-MM-DD"T"HH24:00') AS hora_local,
                count(*) FILTER (WHERE c.cuenta)::int AS capturas,
                count(*) FILTER (WHERE c.cuenta AND c.del_telefono)::int AS del_telefono,
                min(c.hora) AS primera, max(c.hora) AS ultima
           FROM cap c
           LEFT JOIN commercial.warehouse_bins wb ON wb.id = c.bin_id
          WHERE (c.hora AT TIME ZONE '${ZONA_HORARIA}')::date = ?::date
          GROUP BY 1, 2, 3, 4, 5, 6, 7`,
        [...binds, elDia],
      )) as { rows: GranoDeCaptura[] };

      // La última fila de cada persona en TODO el folio (también un deshacer: es actividad).
      const { rows: ultimas } = (await trx.raw(
        `WITH ${cte}
         SELECT DISTINCT ON (c.applied_by) c.applied_by, c.hora, c.del_telefono, c.aisle_id, c.slot,
                wb.code AS bin_codigo, wb.nivel AS bin_nivel
           FROM cap c
           LEFT JOIN commercial.warehouse_bins wb ON wb.id = c.bin_id
          ORDER BY c.applied_by, c.hora DESC, c.applied_at DESC`,
        binds,
      )) as { rows: UltimaDePersona[] };

      const { rows: racks } = (await trx.raw(
        `SELECT s.aisle_id, COALESCE(r.code, CASE WHEN s.aisle_id IS NULL THEN 'Sin rack' ELSE 'anaquel sin código' END) AS codigo,
                ${zonaDelSupervisorSql('b')} AS zona, s.pass::int AS pass, s.status, s.holder_id, s.taken_at, s.finished_at, s.finished_by, s.released_at,
                COALESCE(s.held_by, '{}') AS held_by
           FROM commercial.inventory_count_rack_state s
           LEFT JOIN commercial.v_warehouse_racks r ON r.id = s.aisle_id AND r.warehouse_id = ?::uuid
           LEFT JOIN commercial.warehouse_bins b ON b.id = s.aisle_id
          WHERE s.count_id = ?`,
        [f.warehouse_id, countId],
      )) as { rows: FilaRackDePersona[] };

      const ayudas = esq.conDuenos
        ? ((
            await trx.raw(
              `SELECT o.aisle_id, o.pass::int AS pass, o.owner_user_id, o.since, o.closed_at,
                      (o.given_by_user_id IS NOT NULL) AS es_ayuda, wb.code AS bin_codigo, wb.nivel AS bin_nivel
                 FROM commercial.inventory_count_level_owner o
                 LEFT JOIN commercial.warehouse_bins wb ON wb.id = o.bin_id
                WHERE o.count_id = ?`,
              [countId],
            )
          ).rows as { aisle_id: string; pass: number; owner_user_id: string; since: Date; closed_at: Date | null; es_ayuda: boolean; bin_codigo: string | null; bin_nivel: number | null }[])
        : null;

      const asignados = ((await trx('commercial.inventory_count_assignments')
        .where({ count_id: countId, assignment_role: 'counter' })
        .pluck('user_id')) as string[]);

      const ids = new Set<string>([...asignados, ...granos.map((g) => g.applied_by), ...racks.flatMap((r) => r.held_by ?? []), ...(ayudas ?? []).map((a) => a.owner_user_id)]);
      const nombres = new Map<string, string>();
      if (ids.size) {
        const us = (await trx('identity.users').whereIn('id', [...ids]).select('id', 'nombre', 'username')) as { id: string; nombre: string | null; username: string | null }[];
        for (const u of us) nombres.set(u.id, u.nombre || u.username || u.id);
      }
      return armarGente({ folio: f.folio, leidaEn, dia: elDia, alcance, nombres, asignados, granos, ultimas, racks, ayudas, noMedido });
    });
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════
  // Piezas
  // ═════════════════════════════════════════════════════════════════════════════════════════

  private userId(): string {
    const uid = this.tenantCtx.get()?.userId;
    if (!uid) throw new ForbiddenException('Sesión sin usuario: la supervisión habla de una persona.');
    return uid;
  }

  private rackId(aisleId: string): string | null {
    if (aisleId === 'sin-rack') return null;
    if (!UUID.test(String(aisleId ?? ''))) throw new BadRequestException('anaquel inválido');
    return aisleId;
  }

  private async folio(trx: Knex.Transaction, countId: string): Promise<FolioLeido> {
    if (!UUID.test(String(countId ?? ''))) throw new BadRequestException('count_id inválido');
    const f = (await trx('commercial.inventory_counts').where({ id: countId }).first('id', 'folio', 'warehouse_id')) as FolioLeido | undefined;
    if (!f) throw new NotFoundException('Folio no encontrado');
    return f;
  }

  /** ⛔ El supervisor asignado o el capitán (copia de la regla de la compuerta; ver cabecera). */
  private async alcance(trx: Knex.Transaction, countId: string, uid: string): Promise<Alcance> {
    if (await this.hayColumna(trx, 'commercial.inventory_counts', 'captain_user_id')) {
      const c = (await trx('commercial.inventory_counts').where({ id: countId }).first('captain_user_id')) as { captain_user_id: string | null } | undefined;
      if (c?.captain_user_id === uid) return { rol: 'capitan', zonas: null };
    }
    const sups = (await trx('commercial.inventory_count_assignments').where({ count_id: countId, assignment_role: 'supervisor' }).pluck('user_id')) as string[];
    if (!sups.includes(uid)) {
      throw new ForbiddenException({
        statusCode: 403,
        error: 'Forbidden',
        code: CODIGOS_SUPERVISOR.noEresSupervisor,
        message: sups.length ? 'No eres supervisor de este folio.' : 'Este folio no tiene supervisor asignado. Asígnalo en «Asignar».',
      });
    }
    if (!(await this.existe(trx, 'commercial.inventory_count_supervisor_zones'))) return { rol: 'supervisor', zonas: null };
    const zonas = ((await trx('commercial.inventory_count_supervisor_zones').where({ count_id: countId, user_id: uid }).pluck('zona')) as string[]).sort();
    return { rol: 'supervisor', zonas: zonas.length ? zonas : null };
  }

  /** El anaquel (del almacén del folio) y la regla de zona. */
  private async anaquel(trx: Knex.Transaction, f: FolioLeido, rackId: string | null, alcance: Alcance): Promise<{ id: string | null; codigo: string; zona: string | null }> {
    if (!rackId) return { id: null, codigo: 'Sin rack', zona: null };
    const r = (await trx('commercial.v_warehouse_racks as r')
      .join('commercial.warehouse_bins as b', 'b.id', 'r.id')
      .where({ 'r.id': rackId, 'r.warehouse_id': f.warehouse_id })
      .first('r.code', trx.raw(`${zonaDelSupervisorSql('b')} AS zona`))) as { code: string; zona: string | null } | undefined;
    if (!r) throw new NotFoundException('Ese anaquel no es del mapa de este almacén.');
    const zona = r.zona ?? '-';
    if (alcance.zonas && !alcance.zonas.includes(zona)) {
      throw new ForbiddenException({ statusCode: 403, error: 'Forbidden', code: CODIGOS_SUPERVISOR.fueraDeTuZona, message: `El anaquel ${r.code} no es de tu zona.` });
    }
    return { id: rackId, codigo: r.code, zona: r.zona };
  }

  private async capturasDelAnaquel(trx: Knex.Transaction, countId: string, rackId: string | null, esq: Esquema): Promise<CapturaLeida[]> {
    const { rows } = (await trx.raw(
      `SELECT l.scan_uuid::text AS scan_uuid, l.item_id::text AS item_id, l.slot, l.aisle_id, l.applied_by, l.applied_at,
              l.quantity, l.quantity_native, l.unit,
              ${esq.conTelefono ? 'l.client_captured_at' : 'NULL::timestamptz AS client_captured_at'},
              ${esq.conPliegue ? 'l.capture_kind, l.undoes_scan_uuid::text AS undoes_scan_uuid' : 'NULL::text AS capture_kind, NULL::text AS undoes_scan_uuid'},
              ${esq.conNivel ? 'l.bin_id' : 'NULL::uuid AS bin_id'},
              COALESCE(p.nombre, p.sku, i.product_sku) AS producto, COALESCE(p.sku, i.product_sku) AS sku,
              COALESCE(u.nombre, u.username) AS persona
         FROM commercial.inventory_count_scan_log l
         JOIN commercial.inventory_count_items i ON i.id = l.item_id
         LEFT JOIN catalog.products p ON p.id = i.product_id
         LEFT JOIN identity.users u ON u.id = l.applied_by
        WHERE l.count_id = ? AND l.aisle_id IS NOT DISTINCT FROM ?::uuid
        ORDER BY l.applied_at, l.scan_uuid`,
      [countId, rackId],
    )) as { rows: CapturaLeida[] };
    return rows;
  }

  private async esquema(trx: Knex.Transaction): Promise<Esquema> {
    const { rows } = (await trx.raw(
      `SELECT
         EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('commercial.inventory_count_scan_log') AND attname = 'bin_id' AND NOT attisdropped) AS con_nivel,
         EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('commercial.inventory_count_scan_log') AND attname = 'client_captured_at' AND NOT attisdropped) AS con_telefono,
         EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('commercial.inventory_count_scan_log') AND attname = 'undoes_scan_uuid' AND NOT attisdropped) AS con_pliegue,
         EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('commercial.inventory_count_rack_state') AND attname = 'closed_empty' AND NOT attisdropped) AS con_rack_vacio,
         to_regclass('commercial.inventory_count_level_state') IS NOT NULL AS con_vacios,
         to_regclass('commercial.inventory_count_needs_other_counter') IS NOT NULL AS con_otros,
         to_regclass('commercial.inventory_count_level_owner') IS NOT NULL AS con_duenos`,
    )) as { rows: { con_nivel: boolean; con_telefono: boolean; con_pliegue: boolean; con_rack_vacio: boolean; con_vacios: boolean; con_otros: boolean; con_duenos: boolean }[] };
    const r = rows[0];
    return {
      conNivel: !!r?.con_nivel,
      conTelefono: !!r?.con_telefono,
      conPliegue: !!r?.con_pliegue,
      conRackVacio: !!r?.con_rack_vacio,
      conVacios: !!r?.con_vacios,
      conOtros: !!r?.con_otros,
      conDuenos: !!r?.con_duenos,
    };
  }

  private async hayColumna(trx: Knex.Transaction, rel: string, col: string): Promise<boolean> {
    const { rows } = (await trx.raw(
      `SELECT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass(?) AND attname = ? AND NOT attisdropped) AS ok`,
      [rel, col],
    )) as { rows: { ok: boolean }[] };
    return !!rows[0]?.ok;
  }

  private async existe(trx: Knex.Transaction, rel: string): Promise<boolean> {
    const { rows } = (await trx.raw(`SELECT to_regclass(?) IS NOT NULL AS ok`, [rel])) as { rows: { ok: boolean }[] };
    return !!rows[0]?.ok;
  }
}
