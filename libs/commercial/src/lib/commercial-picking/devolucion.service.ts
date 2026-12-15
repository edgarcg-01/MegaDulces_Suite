import { BadRequestException, ForbiddenException, HttpException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import type {
  Devolucion,
  DevolucionAbrirDto,
  DevolucionCerrarResponse,
  DevolucionEnPiso,
  DevolucionEtiqueta,
  DevolucionPorRegresar,
  DevolucionPorRegresarResponse,
  DevolucionRenglon,
  DevolucionResolverDto,
  DevolucionResumen,
} from '@megadulces/contracts';
import { ScopeService, TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import { cabeceraVigenteSql, documentoKepler } from './kepler-origen';
import { etiquetasCJ, keplerLeidoAl } from './checado.service';
import { bultosDelPedido, type BultoEsperado } from './embarque-carga.reglas';
import {
  CANCELADO,
  bloqueoDe,
  decidirAbrir,
  decidirCerrar,
  decidirDeshacer,
  decidirEtiquetas,
  decidirResolver,
  faltanParaCerrar,
  renglonesDeDevolucion,
  type FilaPiso,
} from './devolucion.reglas';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Sólo el trabajo en piso de los últimos N días entra a «Por regresar» (la respuesta lo dice). */
export const DIAS_POR_REGRESAR = 14;
const TZ = 'America/Mexico_City';

const iso = (v: Date | string | null | undefined): string | null => (v == null ? null : v instanceof Date ? v.toISOString() : String(v));
const numOrNull = (v: unknown): number | null => (v == null || v === '' ? null : Number(v));

interface Almacen {
  id: string;
  code: string;
  nombre: string;
}

interface RetFila {
  id: string;
  warehouse_id: string;
  order_id: string;
  order_code: string;
  destino_nombre: string | null;
  wave_id: string | null;
  check_id: string | null;
  status: 'abierta' | 'cerrada';
  opened_by_name: string;
  opened_at: Date | string;
  labels_removed_at: Date | string | null;
  labels_removed_by_name: string | null;
  closed_at: Date | string | null;
  closed_by_name: string | null;
}

/** Pedidos de Kepler con trabajo en piso de la Suite en esta sucursal, con su estatus VIGENTE (GP.10.0). */
const CANDIDATOS_SQL = `
WITH cand AS (
  -- a) La ola: surtida, o surtiéndose/cancelada con algo de ESTE pedido ya levantado.
  SELECT wo.order_id, wo.kepler_sucursal AS suc, wo.kepler_serie AS serie, wo.kepler_folio AS folio, wo.destino_nombre AS destino,
         coalesce(pw.finished_at, pw.updated_at) AS t
    FROM commercial.wave_orders wo
    JOIN commercial.picking_waves pw ON pw.id = wo.wave_id
   WHERE pw.warehouse_id = :wh AND wo.source = 'kepler'
     AND pw.status IN ('en_surtido', 'surtida', 'cancelada')
     AND coalesce(pw.finished_at, pw.updated_at) >= now() - make_interval(days => :dias)
     AND (pw.status = 'surtida' OR EXISTS (
           SELECT 1 FROM commercial.wave_lines wl
             JOIN commercial.wave_order_lines wol ON wol.wave_id = wl.wave_id AND wol.product_id = wl.product_id
            WHERE wl.wave_id = pw.id AND wol.order_id = wo.order_id AND wl.qty_picked > 0))
  UNION ALL
  -- b) Una carreta ocupada por el pedido (GP.11.2).
  SELECT o.order_id, o.kepler_sucursal, o.kepler_serie, o.kepler_folio, NULL, o.occupied_at
    FROM commercial.cart_occupations o
   WHERE o.warehouse_id = :wh AND o.source = 'kepler' AND o.released_at IS NULL
  UNION ALL
  -- c) El checado vivo; con él, sus bultos en posición (GP.14) y en una unidad (GP.15).
  SELECT oc.order_id, oc.kepler_sucursal, oc.kepler_serie, oc.kepler_folio, oc.destino_nombre, oc.started_at
    FROM commercial.order_checks oc
   WHERE oc.warehouse_id = :wh AND oc.status <> 'cancelado' AND oc.kepler_folio IS NOT NULL
     AND oc.started_at >= now() - make_interval(days => :dias)
), pedido AS (
  SELECT order_id, min(suc) AS suc, min(serie)::int AS serie, min(folio) AS folio, max(destino) AS destino, max(t) AS desde
    FROM cand
   WHERE suc IS NOT NULL AND serie IS NOT NULL AND folio IS NOT NULL
   GROUP BY order_id
)
SELECT p.order_id, p.suc, p.serie, p.folio, coalesce(p.destino, hh.destino_nombre) AS destino, p.desde
  FROM pedido p
  LEFT JOIN LATERAL (
    ${cabeceraVigenteSql({ sucursal: 'p.suc', serie: 'p.serie', folio: 'p.folio' })}
  ) hh ON true
 WHERE hh.estatus = '${CANCELADO}'
   -- Ya tiene devolución: se ve en «En devolución», no aquí.
   AND NOT EXISTS (SELECT 1 FROM commercial.order_returns r WHERE r.order_id = p.order_id)
   -- Ya salió en una unidad: eso es devolución del cliente, no de piso.
   AND NOT EXISTS (SELECT 1 FROM commercial.vehicle_load_orders lo
                     JOIN commercial.order_checks oc ON oc.id = lo.check_id
                     JOIN commercial.vehicle_loads l ON l.id = lo.load_id
                    WHERE oc.order_id = p.order_id AND lo.removed_at IS NULL AND l.status = 'terminada')
 ORDER BY p.desde, p.folio`;

/**
 * `[GP.16]` **La devolución de un pedido cancelado a medio camino** (FASE_GP D25; absorbe GP.4.3; UI.6).
 *
 *  · «Por regresar»: los `U-D-40` cancelados en Kepler (`c43 = 'C'`, GP.10.0) que tienen trabajo en el piso de la
 *    Suite (ola levantada o surtida, carreta, checado con bultos, posición de embarque, unidad abierta).
 *  · La devolución es un documento con máquina de estados (ley 3): abrir → regresar cada renglón (o «todo
 *    regresado») → retirar etiquetas → cerrar con quien lo regresó. Cada paso es UN método y UNA transacción;
 *    repetirlo no duplica (ley 6). Al cerrar se liberan la carreta y la posición y se baja de la unidad abierta.
 *  · En cuanto existe, el pedido sale de las colas de checar, acomodar y cargar (`sinDevolucionSql`).
 * ⛔ Nada escribe en Kepler. Las reglas viven en `devolucion.reglas.ts`.
 */
@Injectable()
export class DevolucionService {
  private readonly logger = new Logger(DevolucionService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly scope: ScopeService,
  ) {}

  // ── Por regresar ───────────────────────────────────────────────────────────────────────────

  async porRegresar(warehouseIdRaw: string): Promise<DevolucionPorRegresarResponse> {
    const wh = await this.almacen(warehouseIdRaw, false);
    return this.tk.run(async (trx) => {
      const { rows } = await trx.raw(CANDIDATOS_SQL.replace(/:wh/g, '?').replace(/:dias/g, '?'), this.params(CANDIDATOS_SQL, wh.id));
      type F = { order_id: string; suc: string; serie: number; folio: string; destino: string | null; desde: Date | string | null };
      const pendientes: DevolucionPorRegresar[] = [];
      for (const f of rows as F[]) {
        const piso = await this.enPiso(trx, wh.id, f.order_id);
        if (!this.hayAlgo(piso.en_piso)) continue;
        const b = bloqueoDe({ olaStatus: piso.en_piso.ola?.status ?? null, checadoStatus: piso.en_piso.checado?.status ?? null, checadoPor: piso.en_piso.checado?.por ?? null });
        pendientes.push({
          order_id: f.order_id, order_code: documentoKepler({ serie: Number(f.serie), folio: String(f.folio).trim() }), kepler_sucursal: String(f.suc).trim(),
          kepler_serie: Number(f.serie), kepler_folio: f.folio, destino: f.destino, desde: iso(f.desde),
          en_piso: piso.en_piso, bloqueo: b.bloqueo, bloqueo_texto: b.texto,
        });
      }
      const resumen = async (where: string, binds: Array<string | number>): Promise<DevolucionResumen[]> => {
        const { rows: rs } = await trx.raw(
          `SELECT r.id, r.order_code, r.destino_nombre, r.status, r.opened_by_name, r.opened_at, r.closed_by_name, r.closed_at,
                  (SELECT count(*)::int FROM commercial.order_return_lines l WHERE l.return_id = r.id) AS renglones,
                  (SELECT count(*)::int FROM commercial.order_return_lines l WHERE l.return_id = r.id AND l.outcome IS NOT NULL) AS resueltos
             FROM commercial.order_returns r
            WHERE r.warehouse_id = ? AND ${where}
            ORDER BY r.opened_at`,
          [wh.id, ...binds],
        );
        return (rs as Array<{ id: string; order_code: string; destino_nombre: string | null; status: 'abierta' | 'cerrada'; opened_by_name: string; opened_at: Date | string; closed_by_name: string | null; closed_at: Date | string | null; renglones: number; resueltos: number }>)
          .map((r) => ({
            id: r.id, order_code: r.order_code, destino: r.destino_nombre, status: r.status, abierta_por: r.opened_by_name,
            abierta_at: iso(r.opened_at) ?? '', renglones: Number(r.renglones), resueltos: Number(r.resueltos),
            cerrada_por: r.closed_by_name, cerrada_at: iso(r.closed_at),
          }));
      };
      return {
        warehouse: wh,
        dias: DIAS_POR_REGRESAR,
        kepler_al: await keplerLeidoAl(trx),
        pendientes,
        abiertas: await resumen(`r.status = 'abierta'`, []),
        cerradas_hoy: await resumen(
          `r.status = 'cerrada' AND r.closed_at >= (date_trunc('day', now() AT TIME ZONE '${TZ}') AT TIME ZONE '${TZ}')`, []),
      };
    });
  }

  // ── El documento ───────────────────────────────────────────────────────────────────────────

  /** Abre la devolución de un pedido cancelado con trabajo en piso. Si ya tiene una, devuelve ésa (ley 6). */
  async abrir(dto: DevolucionAbrirDto): Promise<Devolucion> {
    const wh = await this.almacen(dto?.warehouse_id, true);
    const orderId = this.uuid(dto?.order_id, 'Pedido');
    const { userId, nombre } = await this.quien();
    const id = await this.tk.run(async (trx) => {
      // Dos toques (o dos personas) a la vez: uno abre, el otro recibe la misma.
      await trx.raw(`SELECT pg_advisory_xact_lock(hashtext(?))`, [`gp16-devolucion:${orderId}`]);
      const existente = await trx('commercial.order_returns').where({ order_id: orderId }).first('id', 'warehouse_id');
      if (existente && existente.warehouse_id !== wh.id) throw new HttpException('Ese pedido tiene su devolución en otra sucursal.', 409);
      const llave = await this.llaveDe(trx, wh.id, orderId);
      if (!llave && !existente) throw new NotFoundException('Ese pedido no tiene trabajo en esta sucursal.');
      const piso = await this.enPiso(trx, wh.id, orderId);
      const salio = await trx.raw(
        `SELECT l.vehicle_label FROM commercial.vehicle_load_orders lo
           JOIN commercial.order_checks oc ON oc.id = lo.check_id
           JOIN commercial.vehicle_loads l ON l.id = lo.load_id
          WHERE oc.order_id = ? AND lo.removed_at IS NULL AND l.status = 'terminada' LIMIT 1`, [orderId]);
      const estatus = llave ? await this.estatusKepler(trx, llave) : null;
      const d = decidirAbrir({
        estatusKepler: estatus,
        enPiso: this.hayAlgo(piso.en_piso),
        bloqueo: bloqueoDe({ olaStatus: piso.en_piso.ola?.status ?? null, checadoStatus: piso.en_piso.checado?.status ?? null, checadoPor: piso.en_piso.checado?.por ?? null }),
        existente: existente ? { id: existente.id } : null,
        salioEn: (salio.rows[0] as { vehicle_label?: string } | undefined)?.vehicle_label ?? null,
      });
      if (!d.ok) throw new HttpException(d.motivo, d.status);
      if (d.accion === 'ya_estaba') return (d as { id: string }).id;
      if (!llave) throw new NotFoundException('Ese pedido no tiene trabajo en esta sucursal.');

      const filas = await this.filasPiso(trx, piso.waveId, orderId, piso.en_piso.checado?.id ?? null);
      const renglones = renglonesDeDevolucion(filas, {
        hayChecado: piso.en_piso.checado?.status === 'checado',
        olaSurtida: piso.en_piso.ola?.status === 'surtida',
        pedidosEnOla: piso.pedidosEnOla,
      });
      const [nueva] = await trx('commercial.order_returns')
        .insert({
          tenant_id: trx.raw('public.current_tenant_id()'), warehouse_id: wh.id, order_id: orderId,
          order_code: documentoKepler(llave), kepler_sucursal: llave.sucursal, kepler_serie: llave.serie, kepler_folio: llave.folio,
          destino_nombre: llave.destino ? llave.destino.slice(0, 120) : null, wave_id: piso.waveId, check_id: piso.en_piso.checado?.id ?? null,
          found: JSON.stringify({ ...piso.en_piso, kepler_estatus: estatus, renglones: renglones.length }),
          opened_by: userId, opened_by_name: nombre, created_by: userId, updated_by: userId,
        })
        .returning('id');
      const retId = (nueva as { id: string }).id;
      if (renglones.length) {
        await trx('commercial.order_return_lines').insert(renglones.map((r) => ({
          tenant_id: trx.raw('public.current_tenant_id()'), return_id: retId, product_id: r.product_id,
          sku: r.sku ? r.sku.slice(0, 20) : null, product_name: r.producto ? r.producto.slice(0, 200) : null,
          qty: r.cantidad, qty_unit: r.unidad ? r.unidad.slice(0, 20) : null, bin_code: r.lugar ? r.lugar.slice(0, 40) : null,
          qty_source: r.origen, created_by: userId, updated_by: userId,
        })));
      }
      this.logger.log(`[GP.16] devolución ${retId} abierta · ${documentoKepler(llave)} · ${renglones.length} renglón(es)`);
      return retId;
    });
    return this.detalle(id);
  }

  async detalle(idRaw: string): Promise<Devolucion> {
    const id = this.uuid(idRaw, 'Devolución');
    const d = await this.tk.run((trx) => this.armar(trx, id));
    await this.almacen(d.warehouse_id, false);
    return d;
  }

  /** Un renglón regresado a su lugar (o que faltó, con nota). Marcarlo otra vez igual no hace nada. */
  async resolver(idRaw: string, lineIdRaw: string, dto: DevolucionResolverDto): Promise<Devolucion> {
    const id = this.uuid(idRaw, 'Devolución');
    const lineId = this.uuid(lineIdRaw, 'Renglón');
    return this.escribir(id, async (trx, ret, quien) => {
      const l = await trx('commercial.order_return_lines').where({ id: lineId, return_id: id }).forUpdate().first('id', 'outcome');
      const d = decidirResolver({ abierta: ret.status === 'abierta', renglon: l ? { resultado: l.outcome } : null, resultado: dto?.resultado, nota: dto?.nota });
      if (!d.ok) throw new HttpException(d.motivo, d.status);
      if (d.accion === 'resolver') {
        await trx('commercial.order_return_lines').where({ id: lineId }).update({
          outcome: d.resultado, note: d.nota, resolved_at: trx.fn.now(), resolved_by: quien.userId, resolved_by_name: quien.nombre,
          updated_at: trx.fn.now(), updated_by: quien.userId,
        });
      }
    });
  }

  /** «Todo regresado»: los renglones pendientes quedan regresados; los ya resueltos no se tocan. */
  async todoRegresado(idRaw: string): Promise<Devolucion> {
    const id = this.uuid(idRaw, 'Devolución');
    return this.escribir(id, async (trx, ret, quien) => {
      if (ret.status !== 'abierta') throw new HttpException('La devolución ya se cerró: no se cambia.', 409);
      await trx('commercial.order_return_lines').where({ return_id: id }).whereNull('outcome').update({
        outcome: 'regresado', resolved_at: trx.fn.now(), resolved_by: quien.userId, resolved_by_name: quien.nombre,
        updated_at: trx.fn.now(), updated_by: quien.userId,
      });
    });
  }

  /** Deshace un renglón marcado por error (ley 13), mientras la devolución siga abierta. */
  async deshacer(idRaw: string, lineIdRaw: string): Promise<Devolucion> {
    const id = this.uuid(idRaw, 'Devolución');
    const lineId = this.uuid(lineIdRaw, 'Renglón');
    return this.escribir(id, async (trx, ret, quien) => {
      const l = await trx('commercial.order_return_lines').where({ id: lineId, return_id: id }).forUpdate().first('id', 'outcome');
      const d = decidirDeshacer(ret.status === 'abierta', l ? { resultado: l.outcome } : null);
      if (!d.ok) throw new HttpException(d.motivo, d.status);
      if (d.accion === 'deshacer') {
        await trx('commercial.order_return_lines').where({ id: lineId }).update({
          outcome: null, note: null, resolved_at: null, resolved_by: null, resolved_by_name: null, updated_at: trx.fn.now(), updated_by: quien.userId,
        });
      }
    });
  }

  /** Las etiquetas de los bultos se retiraron (confirmación de quien lo hizo). */
  async retirarEtiquetas(idRaw: string): Promise<Devolucion> {
    const id = this.uuid(idRaw, 'Devolución');
    return this.escribir(id, async (trx, ret, quien) => {
      const etiquetas = ret.check_id ? (await this.etiquetasDe(trx, ret.check_id, ret.order_code)).length : 0;
      const d = decidirEtiquetas(ret.status === 'abierta', etiquetas, !!ret.labels_removed_at);
      if (!d.ok) throw new HttpException(d.motivo, d.status);
      if (d.accion === 'retirar') {
        await trx('commercial.order_returns').where({ id }).update({
          labels_removed_at: trx.fn.now(), labels_removed_by: quien.userId, labels_removed_by_name: quien.nombre,
          updated_at: trx.fn.now(), updated_by: quien.userId,
        });
      }
    });
  }

  /**
   * Cierra la devolución con la firma de quien lo regresó. En la MISMA transacción: libera la carreta (motivo
   * `devuelto`), cierra los bultos en sus posiciones y, si subía a una unidad abierta, baja sus bultos y lo quita de
   * la carga. Cerrarla otra vez no hace nada.
   */
  async cerrar(idRaw: string): Promise<DevolucionCerrarResponse> {
    const id = this.uuid(idRaw, 'Devolución');
    let carretas: string[] = [];
    let posiciones = 0;
    let bajadoDe: string | null = null;
    const devolucion = await this.escribir(id, async (trx, ret, quien) => {
      const renglones = await trx('commercial.order_return_lines').where({ return_id: id }).select('product_name', 'sku', 'outcome');
      const etiquetas = ret.check_id ? (await this.etiquetasDe(trx, ret.check_id, ret.order_code)).length : 0;
      const d = decidirCerrar(ret.status, {
        renglones: (renglones as Array<{ product_name: string | null; sku: string | null; outcome: 'regresado' | 'faltante' | null }>)
          .map((r) => ({ producto: r.product_name, sku: r.sku, resultado: r.outcome })),
        etiquetas,
        etiquetasRetiradas: !!ret.labels_removed_at,
      });
      if (!d.ok) throw new HttpException(d.motivo, d.status);
      if (d.accion === 'ya_estaba') return;

      const { rows: cs } = await trx.raw(
        `UPDATE commercial.cart_occupations o
            SET released_at = now(), released_by = ?, released_by_name = ?, release_reason = 'devuelto', updated_at = now(), updated_by = ?
           FROM commercial.warehouse_bins b
          WHERE o.order_id = ? AND o.released_at IS NULL AND b.id = o.bin_id
          RETURNING b.code`,
        [quien.userId, quien.nombre, quien.userId, ret.order_id],
      );
      carretas = (cs as Array<{ code: string }>).map((r) => r.code).sort();
      if (ret.check_id) {
        posiciones = Number(await trx('commercial.staging_placements').where({ check_id: ret.check_id }).whereNull('moved_at')
          .update({ moved_at: trx.fn.now(), moved_reason: 'devuelto', updated_at: trx.fn.now(), updated_by: quien.userId }));
        const lo = await trx('commercial.vehicle_load_orders as o').join('commercial.vehicle_loads as l', 'l.id', 'o.load_id')
          .where('o.check_id', ret.check_id).whereNull('o.removed_at').where('l.status', 'abierta').forUpdate('o')
          .first('o.id', 'l.vehicle_label');
        if (lo) {
          await trx('commercial.vehicle_load_scans').where({ load_order_id: lo.id }).whereNull('undone_at')
            .update({ undone_at: trx.fn.now(), undone_by: quien.userId });
          // Bajado: ya no está completo y sale de la carga (no se borra: se cierra, como «Quitar» de GP.15).
          await trx('commercial.vehicle_load_orders').where({ id: lo.id }).update({
            loaded_at: null, removed_at: trx.fn.now(), removed_by: quien.userId, removed_by_name: quien.nombre, updated_at: trx.fn.now(), updated_by: quien.userId,
          });
          bajadoDe = lo.vehicle_label;
        }
      }
      await trx('commercial.order_returns').where({ id }).update({
        status: 'cerrada', closed_at: trx.fn.now(), closed_by: quien.userId, closed_by_name: quien.nombre, updated_at: trx.fn.now(), updated_by: quien.userId,
      });
      this.logger.log(`[GP.16] devolución ${id} cerrada · ${ret.order_code} · carretas ${carretas.join(',') || '—'} · ${posiciones} bulto(s) fuera de posición${bajadoDe ? ` · bajado de ${bajadoDe}` : ''}`);
    });
    return { devolucion, carretas_liberadas: carretas, posiciones_liberadas: posiciones, bajado_de: bajadoDe };
  }

  // ── Internos ───────────────────────────────────────────────────────────────────────────────

  /** Toda escritura: candado de la devolución, la sucursal en el alcance para escribir, el paso y el estado nuevo. */
  private async escribir(
    id: string,
    paso: (trx: Knex.Transaction, ret: RetFila, quien: { userId: string; nombre: string }) => Promise<void>,
  ): Promise<Devolucion> {
    const quien = await this.quien();
    const whId = await this.tk.run(async (trx) => (await this.fila(trx, id, false)).warehouse_id);
    await this.almacen(whId, true);
    return this.tk.run(async (trx) => {
      const ret = await this.fila(trx, id, true);
      await paso(trx, ret, quien);
      return this.armar(trx, id);
    });
  }

  private async fila(trx: Knex.Transaction, id: string, bloquear: boolean): Promise<RetFila> {
    const q = trx('commercial.order_returns').where({ id }).first(
      'id', 'warehouse_id', 'order_id', 'order_code', 'destino_nombre', 'wave_id', 'check_id', 'status', 'opened_by_name', 'opened_at',
      'labels_removed_at', 'labels_removed_by_name', 'closed_at', 'closed_by_name',
    );
    const r = (await (bloquear ? q.forUpdate() : q)) as RetFila | undefined;
    if (!r) throw new NotFoundException('Devolución no encontrada.');
    return r;
  }

  private async armar(trx: Knex.Transaction, id: string): Promise<Devolucion> {
    const r = await this.fila(trx, id, false);
    const piso = await this.enPiso(trx, r.warehouse_id, r.order_id);
    const lineas = await trx('commercial.order_return_lines').where({ return_id: id }).orderByRaw('bin_code NULLS LAST, sku')
      .select('id', 'product_id', 'sku', 'product_name', 'qty', 'qty_unit', 'bin_code', 'qty_source', 'outcome', 'note', 'resolved_by_name', 'resolved_at');
    const renglones: DevolucionRenglon[] = (lineas as Array<Record<string, unknown>>).map((l) => ({
      id: String(l['id']), product_id: String(l['product_id']), sku: (l['sku'] as string) ?? null, producto: (l['product_name'] as string) ?? null,
      cantidad: numOrNull(l['qty']), unidad: (l['qty_unit'] as string) ?? null, lugar: (l['bin_code'] as string) ?? null,
      origen: l['qty_source'] as DevolucionRenglon['origen'], resultado: (l['outcome'] as DevolucionRenglon['resultado']) ?? null,
      nota: (l['note'] as string) ?? null, resuelto_por: (l['resolved_by_name'] as string) ?? null, resuelto_at: iso(l['resolved_at'] as Date | null),
    }));
    const bultos = r.check_id ? await this.etiquetasDe(trx, r.check_id, r.order_code) : [];
    const pos: Array<{ bulto_tipo: string; bulto_numero: number; code: string }> = r.check_id
      ? await trx('commercial.staging_placements as p').join('commercial.warehouse_bins as b', 'b.id', 'p.bin_id')
          .where('p.check_id', r.check_id).whereNull('p.moved_at').select('p.bulto_tipo', 'p.bulto_numero', 'b.code')
      : [];
    const etiquetas: DevolucionEtiqueta[] = bultos.map((b) => ({
      etiqueta: b.etiqueta, codigo: b.codigo,
      posicion: pos.find((p) => p.bulto_tipo === b.tipo && Number(p.bulto_numero) === b.numero)?.code ?? null,
    }));
    const faltan = r.status === 'abierta'
      ? faltanParaCerrar({ renglones: renglones.map((x) => ({ producto: x.producto, sku: x.sku, resultado: x.resultado })), etiquetas: etiquetas.length, etiquetasRetiradas: !!r.labels_removed_at })
      : [];
    return {
      id: r.id, warehouse_id: r.warehouse_id, order_id: r.order_id, order_code: r.order_code, destino: r.destino_nombre, status: r.status,
      abierta_por: r.opened_by_name, abierta_at: iso(r.opened_at) ?? '', en_piso: piso.en_piso, renglones, etiquetas,
      etiquetas_retiradas_por: r.labels_removed_by_name, etiquetas_retiradas_at: iso(r.labels_removed_at),
      cerrada_por: r.closed_by_name, cerrada_at: iso(r.closed_at),
      puede_cerrar: r.status === 'abierta' && faltan.length === 0, faltan,
    };
  }

  /** Lo que el pedido tiene hoy en el piso de esta sucursal. */
  private async enPiso(trx: Knex.Transaction, warehouseId: string, orderId: string): Promise<{ en_piso: DevolucionEnPiso; waveId: string | null; pedidosEnOla: number }> {
    const chk = (await trx.raw(
      `SELECT oc.id, oc.status, oc.wave_id, oc.order_code, u.nombre
         FROM commercial.order_checks oc LEFT JOIN identity.users u ON u.id = oc.assigned_to
        WHERE oc.order_id = ? AND oc.warehouse_id = ? AND oc.status <> 'cancelado'
        ORDER BY oc.created_at DESC LIMIT 1`, [orderId, warehouseId])).rows[0] as
      { id: string; status: 'en_checado' | 'checado'; wave_id: string; order_code: string; nombre: string | null } | undefined;
    // La ola: la del checado si lo hay; si no, la más reciente que no sea una cancelada vacía.
    const ola = (await trx.raw(
      `SELECT pw.id, pw.code, pw.status,
              (SELECT count(DISTINCT x.order_id)::int FROM commercial.wave_orders x WHERE x.wave_id = pw.id) AS pedidos
         FROM commercial.wave_orders wo JOIN commercial.picking_waves pw ON pw.id = wo.wave_id
        WHERE wo.order_id = ? AND pw.warehouse_id = ? AND pw.status IN ('en_surtido', 'surtida', 'cancelada')
        ORDER BY (pw.id = ?::uuid) DESC, (pw.status = 'cancelada'), coalesce(pw.finished_at, pw.updated_at) DESC
        LIMIT 1`, [orderId, warehouseId, chk?.wave_id ?? null])).rows[0] as { id: string; code: string; status: string; pedidos: number } | undefined;
    let olaViva = ola ?? null;
    if (olaViva && olaViva.status !== 'surtida') {
      // Una ola sin surtir cuenta sólo si de ESTE pedido ya se levantó algo.
      const { rows } = await trx.raw(
        `SELECT EXISTS (SELECT 1 FROM commercial.wave_lines wl
                          JOIN commercial.wave_order_lines wol ON wol.wave_id = wl.wave_id AND wol.product_id = wl.product_id
                         WHERE wl.wave_id = ? AND wol.order_id = ? AND wl.qty_picked > 0) AS hay`, [olaViva.id, orderId]);
      if (!rows[0]?.hay) olaViva = null;
    }
    const carretas = ((await trx.raw(
      `SELECT b.code FROM commercial.cart_occupations o JOIN commercial.warehouse_bins b ON b.id = o.bin_id
        WHERE o.order_id = ? AND o.warehouse_id = ? AND o.released_at IS NULL ORDER BY b.code`, [orderId, warehouseId])).rows as Array<{ code: string }>).map((r) => r.code);
    let posiciones: string[] = [];
    let unidad: DevolucionEnPiso['unidad'] = null;
    let bultos = 0;
    if (chk) {
      bultos = (await this.etiquetasDe(trx, chk.id, chk.order_code)).length;
      posiciones = ((await trx.raw(
        `SELECT DISTINCT b.code FROM commercial.staging_placements p JOIN commercial.warehouse_bins b ON b.id = p.bin_id
          WHERE p.check_id = ? AND p.moved_at IS NULL ORDER BY b.code`, [chk.id])).rows as Array<{ code: string }>).map((r) => r.code);
      const u = (await trx.raw(
        `SELECT l.id, l.vehicle_label,
                (SELECT count(*)::int FROM commercial.vehicle_load_scans s WHERE s.load_order_id = o.id AND s.undone_at IS NULL) AS arriba
           FROM commercial.vehicle_load_orders o JOIN commercial.vehicle_loads l ON l.id = o.load_id
          WHERE o.check_id = ? AND o.removed_at IS NULL AND l.status = 'abierta' LIMIT 1`, [chk.id])).rows[0] as
        { id: string; vehicle_label: string; arriba: number } | undefined;
      if (u) unidad = { load_id: u.id, etiqueta: u.vehicle_label, arriba: Number(u.arriba) };
    }
    return {
      en_piso: {
        ola: olaViva ? { id: olaViva.id, code: olaViva.code, status: olaViva.status } : null,
        carretas,
        checado: chk ? { id: chk.id, status: chk.status, bultos, por: chk.nombre } : null,
        posiciones,
        unidad,
      },
      waveId: olaViva?.id ?? chk?.wave_id ?? null,
      pedidosEnOla: Number(olaViva?.pedidos ?? 0),
    };
  }

  private hayAlgo(p: DevolucionEnPiso): boolean {
    return !!(p.ola || p.carretas.length || p.checado || p.posiciones.length || p.unidad);
  }

  /** Todo lo que el piso registró de cada producto del pedido (ola + checado). */
  private async filasPiso(trx: Knex.Transaction, waveId: string | null, orderId: string, checkId: string | null): Promise<FilaPiso[]> {
    const out: FilaPiso[] = [];
    if (waveId) {
      const { rows } = await trx.raw(
        `SELECT wol.product_id, coalesce(p.sku, ocl.sku) AS sku, coalesce(p.nombre, ocl.product_name) AS producto,
                coalesce(wl.qty_unit, wol.qty_unit) AS unidad, wl.bin_code AS lugar,
                ocl.qty_checked AS checado, wa.qty_allocated AS asignado, wl.qty_picked AS levantado
           FROM commercial.wave_order_lines wol
           LEFT JOIN catalog.products p ON p.id = wol.product_id
           LEFT JOIN commercial.wave_allocations wa ON wa.wave_id = wol.wave_id AND wa.order_id = wol.order_id AND wa.product_id = wol.product_id
           LEFT JOIN commercial.wave_lines wl ON wl.wave_id = wol.wave_id AND wl.product_id = wol.product_id
           LEFT JOIN commercial.order_check_lines ocl ON ocl.check_id = ?::uuid AND ocl.product_id = wol.product_id
          WHERE wol.wave_id = ? AND wol.order_id = ?`,
        [checkId, waveId, orderId],
      );
      out.push(...(rows as Array<Record<string, unknown>>).map(aFila));
    }
    if (checkId) {
      // Lo checado que no venía en la ola (D29: agregado en el checado).
      const { rows } = await trx.raw(
        `SELECT ocl.product_id, ocl.sku, ocl.product_name AS producto, ocl.qty_unit AS unidad, NULL AS lugar,
                ocl.qty_checked AS checado, NULL AS asignado, NULL AS levantado
           FROM commercial.order_check_lines ocl
          WHERE ocl.check_id = ?
            AND NOT EXISTS (SELECT 1 FROM commercial.wave_order_lines wol WHERE wol.wave_id = ?::uuid AND wol.order_id = ? AND wol.product_id = ocl.product_id)`,
        [checkId, waveId, orderId],
      );
      out.push(...(rows as Array<Record<string, unknown>>).map(aFila));
    }
    return out;
  }

  /** Los bultos (etiquetas) de un checado, numerados como sus etiquetas: la misma cuenta que la carga (GP.ST.14). */
  private async etiquetasDe(trx: Knex.Transaction, checkId: string, orderCode: string): Promise<BultoEsperado[]> {
    const { rows: mayores } = await trx.raw(
      `SELECT l.sku, l.product_name, s.unidad, sum(s.qty_units) AS cajas
         FROM commercial.check_scans s JOIN commercial.order_check_lines l ON l.id = s.line_id
        WHERE s.check_id = ? AND s.kind = 'mayor' AND s.undone_at IS NULL
        GROUP BY l.sku, l.product_name, s.unidad`, [checkId]);
    const { rows: cajas } = await trx.raw(
      `SELECT numero FROM commercial.check_packages WHERE check_id = ? AND status = 'cerrada' ORDER BY numero`, [checkId]);
    const m = (mayores as Array<{ sku: string | null; product_name: string | null; unidad: string | null; cajas: string }>)
      .map((r) => ({ sku: r.sku, producto: r.product_name, unidad: r.unidad, cajas: Number(r.cajas) }));
    const ps = (cajas as Array<{ numero: number }>).map((r) => Number(r.numero));
    return bultosDelPedido(orderCode, etiquetasCJ(m, ps.length).length, ps);
  }

  /** La llave de Kepler del pedido, de lo que el piso registró de él en esta sucursal. */
  private async llaveDe(trx: Knex.Transaction, warehouseId: string, orderId: string): Promise<{ sucursal: string; serie: number; folio: string; destino: string | null } | null> {
    const { rows } = await trx.raw(
      `SELECT suc, serie, folio, destino FROM (
         SELECT wo.kepler_sucursal AS suc, wo.kepler_serie AS serie, wo.kepler_folio AS folio, wo.destino_nombre AS destino, 1 AS o
           FROM commercial.wave_orders wo JOIN commercial.picking_waves pw ON pw.id = wo.wave_id
          WHERE wo.order_id = ? AND pw.warehouse_id = ? AND wo.source = 'kepler'
         UNION ALL
         SELECT oc.kepler_sucursal, oc.kepler_serie, oc.kepler_folio, oc.destino_nombre, 2
           FROM commercial.order_checks oc WHERE oc.order_id = ? AND oc.warehouse_id = ?
         UNION ALL
         SELECT o.kepler_sucursal, o.kepler_serie, o.kepler_folio, NULL, 3
           FROM commercial.cart_occupations o WHERE o.order_id = ? AND o.warehouse_id = ? AND o.source = 'kepler'
       ) x WHERE suc IS NOT NULL AND serie IS NOT NULL AND folio IS NOT NULL
       ORDER BY o LIMIT 1`,
      [orderId, warehouseId, orderId, warehouseId, orderId, warehouseId],
    );
    const f = rows[0] as { suc: string; serie: number; folio: string; destino: string | null } | undefined;
    return f ? { sucursal: String(f.suc).trim(), serie: Number(f.serie), folio: String(f.folio).trim(), destino: f.destino } : null;
  }

  private async estatusKepler(trx: Knex.Transaction, k: { sucursal: string; serie: number; folio: string }): Promise<string | null> {
    const { rows } = await trx.raw(
      `SELECT hh.estatus FROM (SELECT ?::text AS suc, ?::int AS serie, ?::text AS folio) k
         LEFT JOIN LATERAL (${cabeceraVigenteSql({ sucursal: 'k.suc', serie: 'k.serie', folio: 'k.folio' })}) hh ON true`,
      [k.sucursal, k.serie, k.folio],
    );
    return (rows[0] as { estatus: string | null } | undefined)?.estatus ?? null;
  }

  /** Los parámetros de `CANDIDATOS_SQL` en el orden en que aparecen `:wh` y `:dias`. */
  private params(sql: string, whId: string): Array<string | number> {
    return [...sql.matchAll(/:(wh|dias)\b/g)].map((m) => (m[1] === 'wh' ? whId : DIAS_POR_REGRESAR));
  }

  private usuario(): string {
    const id = this.tenantCtx.get()?.userId;
    if (!id) throw new ForbiddenException('Sin usuario.');
    return id;
  }

  private async quien(): Promise<{ userId: string; nombre: string }> {
    const userId = this.usuario();
    const u = await this.tk.run((trx) => trx('identity.users').where({ id: userId }).first('nombre', 'username'));
    const nombre = String(u?.nombre ?? '').trim() || String(u?.username ?? '').trim() || 'Almacén';
    return { userId, nombre: nombre.slice(0, 160) };
  }

  private uuid(v: unknown, que: string): string {
    const s = String(v ?? '');
    if (!UUID_RE.test(s)) throw new BadRequestException(`${que} inválida.`);
    return s;
  }

  /** La sucursal, si está en el alcance de quien llama (y, para escribir, si puede escribir ahí). */
  private async almacen(warehouseIdRaw: unknown, escribir: boolean): Promise<Almacen> {
    const warehouseId = this.uuid(warehouseIdRaw, 'Sucursal');
    const w: { id: string; code: string | null; name: string | null } | undefined = await this.tk.run((trx) =>
      trx('commercial.warehouses').where({ id: warehouseId }).whereNull('deleted_at').first('id', 'code', 'name'),
    );
    const code = String(w?.code ?? '').trim();
    if (!w || !/^\d{2}$/.test(code)) throw new NotFoundException('Sucursal no encontrada.');
    const visibles = this.scope.intersect(await this.scope.current('almacen'), 'warehouse', null);
    if (visibles !== null && ![...visibles].includes(code)) throw new NotFoundException('Sucursal no encontrada.');
    if (escribir) await this.scope.assertCanWrite('warehouse', code, 'almacen');
    return { id: w.id, code, nombre: String(w.name ?? '').trim() || code };
  }
}

function aFila(r: Record<string, unknown>): FilaPiso {
  return {
    product_id: String(r['product_id']),
    sku: (r['sku'] as string) ?? null,
    producto: (r['producto'] as string) ?? null,
    unidad: (r['unidad'] as string) ?? null,
    lugar: (r['lugar'] as string) ?? null,
    checado: numOrNull(r['checado']),
    asignado: numOrNull(r['asignado']),
    levantado: numOrNull(r['levantado']),
  };
}
