import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import { ScopeService, TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import type { ReparticionCompraDto } from '@megadulces/contracts';

import { filtroSucursalOc } from './oc-abiertas';
import {
  armarReparticion, type CambioOrdenReparto, type EntradaReparticion, type RenglonOrdenReparto, type RenglonRequisicionReparto,
} from './reparticion-compra';

const AREA = 'compras';
const UUID_RX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * `[PQ.196]` Lee lo que necesita la repartición de una compra y deja que `armarReparticion` decida. Sólo lee:
 * no escribe en la Suite ni en Kepler (plan §22, R1).
 *
 * Dos entradas al mismo dato: desde la ficha de la requisición (por su id) y desde el panel de la orden de
 * Kepler (por su llave sucursal + folio, como `oc-abiertas`).
 */
@Injectable()
export class ReparticionCompraService {
  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly scope: ScopeService,
  ) {}

  /** Desde la ficha de la requisición. Mismo alcance que `getRequisition`: el permiso de ver requisiciones. */
  async porRequisicion(id: string): Promise<ReparticionCompraDto> {
    if (!UUID_RX.test(String(id ?? ''))) throw new BadRequestException('id inválido');
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const e = await this.leer(trx, tenantId, id, null);
      if (!e) throw new NotFoundException('Requisición no encontrada');
      return armarReparticion(e);
    });
  }

  /** Desde el panel de la orden. Mismo alcance por sucursal que el detalle de la orden. */
  async porOrden(sucursal: string, folio: string): Promise<ReparticionCompraDto> {
    const s = String(sucursal ?? '').trim();
    const f = String(folio ?? '').trim();
    if (!/^\d{2}$/.test(s)) throw new BadRequestException('sucursal inválida');
    if (!/^[A-Za-z0-9-]{1,30}$/.test(f)) throw new BadRequestException('folio inválido');
    const alcance = filtroSucursalOc(
      await this.scope.readParam({ warehouse_codes: s }, 'warehouse', 'compras/oc-abiertas', AREA));
    // Fuera de alcance responde igual que «no existe»: no se confirma que la orden exista.
    if (!(alcance.todas || alcance.codigos.includes(s))) throw new NotFoundException('Orden de compra no encontrada');
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      // La requisición madre de esa orden. Algunas guardaron el folio sin ceros a la izquierda ('7247').
      const req = (await trx('commercial.purchase_requisitions')
        .where({ tenant_id: tenantId, oc_sucursal: s })
        .whereIn('oc_folio', [f, f.replace(/^0+(?=\d)/, '')])
        .whereNull('origin_requisition_id')
        .orderBy('created_at', 'desc')
        .first('id')) as { id: string } | undefined;
      const e = await this.leer(trx, tenantId, req?.id ?? null, { sucursal: s, folio: folioKepler(f) });
      if (!e) throw new NotFoundException('Orden de compra no encontrada');
      return armarReparticion(e);
    });
  }

  /**
   * Junta la entrada de la regla. `null` = ni la requisición ni la orden existen.
   * `ocDada` es la orden por la que se preguntó (desde el panel); si no, la de la requisición.
   */
  private async leer(
    trx: Knex.Transaction, tenantId: string, reqId: string | null, ocDada: { sucursal: string; folio: string } | null,
  ): Promise<EntradaReparticion | null> {
    let requisicion: EntradaReparticion['requisicion'] = null;
    let renglones: RenglonRequisicionReparto[] = [];
    let orden = ocDada;
    if (reqId) {
      const h = (await trx('commercial.purchase_requisitions as r')
        .leftJoin('commercial.warehouses as w', (j) => j.on('w.tenant_id', 'r.tenant_id').andOn('w.id', 'r.warehouse_id'))
        .where({ 'r.tenant_id': tenantId, 'r.id': reqId })
        .first('r.id', 'r.folio', 'r.estado', 'r.warehouse_id', 'r.oc_sucursal', 'r.oc_folio',
          trx.raw('w.code AS recibe_code'), trx.raw('w.name AS recibe_nombre'))) as {
        id: string; folio: string | null; estado: string | null; warehouse_id: string; oc_sucursal: string | null; oc_folio: string | null;
        recibe_code: string | null; recibe_nombre: string | null;
      } | undefined;
      if (!h) return null;
      requisicion = { id: h.id, folio: h.folio, recibe_code: h.recibe_code, recibe_nombre: h.recibe_nombre, cancelada: h.estado === 'cancelled' };
      if (!orden && h.oc_sucursal && h.oc_folio) orden = { sucursal: h.oc_sucursal, folio: folioKepler(h.oc_folio) };

      const lineas = (await trx('commercial.purchase_requisition_lines as l')
        .join('catalog.products as p', (j) => j.on('p.tenant_id', 'l.tenant_id').andOn('p.id', 'l.product_id'))
        .leftJoin('commercial.warehouses as dw', (j) => j.on('dw.tenant_id', 'l.tenant_id').andOn('dw.id', 'l.destination_warehouse_id'))
        .where({ 'l.tenant_id': tenantId, 'l.requisition_id': reqId })
        .select('l.product_id', 'l.final_qty', trx.raw('p.sku AS sku'), trx.raw('p.nombre AS nombre'),
          trx.raw('dw.code AS destino_code'), trx.raw('dw.name AS destino_nombre'))) as Array<{
        product_id: string; final_qty: string | number | null; sku: string; nombre: string | null;
        destino_code: string | null; destino_nombre: string | null;
      }>;
      // El factor del plan del almacén que recibe: el mismo que usa el detalle de la requisición (`[PQ.166]`).
      const factor = new Map<string, number>();
      if (lineas.length) {
        const plan = (await trx('analytics.replenishment_plan')
          .where({ tenant_id: tenantId, warehouse_id: h.warehouse_id })
          .whereIn('product_id', [...new Set(lineas.map((l) => l.product_id))])
          .select('product_id', 'bf')) as Array<{ product_id: string; bf: string | number | null }>;
        for (const p of plan) if (Number(p.bf) > 0) factor.set(String(p.product_id), Number(p.bf));
      }
      // La unidad base de la ficha de Kepler de la sucursal de la orden (o de la que recibe): en ella se mide el
      // factor del plan. Sin esto, el total sumaba piezas con kilos bajo un mismo rótulo (auditoría [PQ.196]).
      const base = new Map<string, string>();
      const sucFicha = (orden?.sucursal ?? h.recibe_code ?? '').trim();
      if (lineas.length && /^\d{2}$/.test(sucFicha)) {
        const fichas = ((await trx.raw(
          `SELECT btrim(sku) AS sku, u1_label FROM analytics.v_kepler_unit_ladder WHERE sucursal = ? AND sku = ANY(?::text[])`,
          [sucFicha, [...new Set(lineas.map((l) => String(l.sku).trim()))]])).rows ?? []) as Array<{ sku: string; u1_label: string | null }>;
        for (const fi of fichas) if (fi.u1_label && !base.has(fi.sku)) base.set(fi.sku, String(fi.u1_label).trim());
      }
      renglones = lineas.map((l) => ({
        sku: String(l.sku).trim(), nombre: (l.nombre ?? '').trim() || String(l.sku).trim(),
        cajas: Number(l.final_qty) || 0,
        destino_code: l.destino_code ?? null, destino_nombre: l.destino_nombre?.trim() || null,
        factor_plan: factor.get(String(l.product_id)) ?? null,
        unidad_base: base.get(String(l.sku).trim()) ?? null,
      }));
    }

    let ordenReplica: EntradaReparticion['orden_replica'] = null;
    let ordenRenglones: RenglonOrdenReparto[] = [];
    let edicion: EntradaReparticion['edicion'] = null;
    let cambiosEdiciones: CambioOrdenReparto[][] = [];
    if (orden) {
      const d = (await trx('analytics.erp_purchase_docs')
        .where({ tenant_id: tenantId, doctype: 'XA3501', sucursal: orden.sucursal, folio: orden.folio })
        .first('estatus')) as { estatus: string | null } | undefined;
      if (d) {
        ordenReplica = { estatus_kepler: d.estatus != null ? String(d.estatus).trim() : null };
        ordenRenglones = ((await trx('analytics.erp_purchase_doc_lines')
          .where({ tenant_id: tenantId, doctype: 'XA3501', sucursal: orden.sucursal, folio: orden.folio })
          .select('linea', 'sku', 'nombre', 'cantidad', 'unidad', 'unidades_por_caja')) as Array<{
          linea: string | null; sku: string | null; nombre: string | null; cantidad: string | number | null; unidad: string | null; unidades_por_caja: string | number | null;
        }>)
          .filter((l) => l.sku)
          .map((l) => ({
            renglon: l.linea == null || !Number.isFinite(Number(l.linea)) ? null : Number(l.linea),
            sku: String(l.sku).trim(), nombre: l.nombre ?? null, cantidad: Number(l.cantidad) || 0,
            unidad: l.unidad ? String(l.unidad).trim() : null,
            unidades_por_caja: l.unidades_por_caja == null ? null : Number(l.unidades_por_caja),
          }));
      } else if (!requisicion) {
        return null;
      }
      // `[PQ.160]` La última edición aplicada desde la Suite: es una de las causas del aviso de D52. Y lo que cambió
      // cada una (`[PQ.196.1]`): con eso se sabe si la copia de Kepler ya trae la cantidad nueva.
      if ((await trx.raw(`SELECT to_regclass('commercial.purchase_order_edits') AS t`)).rows[0]?.t) {
        const eds = (await trx('commercial.purchase_order_edits')
          .where({ tenant_id: tenantId, sucursal: orden.sucursal, estado: 'aplicada' })
          .whereIn('oc_folio', [orden.folio, orden.folio.replace(/^0+(?=\d)/, '')])
          .whereNull('deleted_at')
          .orderBy('created_at', 'desc')
          .select('motivo', 'created_by_username', 'created_at', 'cambios')) as
          Array<{ motivo: string; created_by_username: string | null; created_at: string | Date; cambios: CambioOrdenReparto[] | null }>;
        const ed = eds[0];
        cambiosEdiciones = eds.map((x) => (Array.isArray(x.cambios) ? x.cambios : []));
        if (ed) edicion = { motivo: ed.motivo, por: ed.created_by_username ?? null, en: new Date(ed.created_at).toISOString() };
      }
    }
    return {
      requisicion, orden, orden_replica: ordenReplica, renglones, orden_renglones: ordenRenglones, edicion,
      cambios_ediciones: cambiosEdiciones,
    };
  }
}

/** El folio de Kepler va con 7 dígitos (`0007678`); algunas requisiciones lo guardaron sin ceros. */
export function folioKepler(f: string): string {
  const t = String(f).trim();
  return /^\d{1,7}$/.test(t) ? t.padStart(7, '0') : t;
}
