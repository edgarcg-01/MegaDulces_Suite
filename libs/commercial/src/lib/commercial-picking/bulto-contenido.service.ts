import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import {
  folioDeEtiqueta,
  leerCodigoBulto,
  type BultoContenidoPedido,
  type BultoContenidoResponse,
  type ChecadoContenido,
} from '@megadulces/contracts';
import { ScopeService, TenantKnexService } from '@megadulces/platform-core';
import { etiquetasCJ } from './checado.service';
import { contenidoDeBulto, type CajaPConContenido } from './bulto-contenido.reglas';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Lo mismo que la carga (`DIAS_ETIQUETA` de embarque-carga): una etiqueta de hace más de 60 días ya no se busca. */
const DIAS_ETIQUETA = 60;
const r3 = (n: number): number => Math.round(n * 1000) / 1000;

/**
 * `[GP.ST.11]` Qué lleva un bulto. Sólo lee: los checados de la sucursal con el folio de la etiqueta, sus etiquetas
 * de cerradas (mismo orden que las imprime el checado: `etiquetasCJDe`) y sus cajas P cerradas con lo escaneado.
 */
@Injectable()
export class BultoContenidoService {
  constructor(
    private readonly tk: TenantKnexService,
    private readonly scope: ScopeService,
  ) {}

  async contenido(warehouseIdRaw: unknown, codigoRaw: unknown): Promise<BultoContenidoResponse> {
    const warehouseId = String(warehouseIdRaw ?? '');
    if (!UUID_RE.test(warehouseId)) throw new BadRequestException('Sucursal inválida.');
    await this.sucursalVisible(warehouseId);
    const lectura = leerCodigoBulto(codigoRaw);
    const codigo = String(codigoRaw ?? '').replace(/\s+/g, '');
    if (!lectura.ok) return { encontrado: false, codigo, motivo: lectura.motivo };

    return this.tk.run(async (trx) => {
      const { rows } = await trx.raw(
        `SELECT oc.id, oc.order_code, oc.destino_nombre
           FROM commercial.order_checks oc
          WHERE oc.warehouse_id = ? AND oc.status = 'checado'
            AND oc.started_at >= now() - (? || ' days')::interval
            AND oc.order_code LIKE ?
          ORDER BY oc.started_at DESC`,
        [warehouseId, DIAS_ETIQUETA, `%${lectura.folio.replace(/^0+/, '')}`],
      );
      const checados = (rows as Array<{ id: string; order_code: string; destino_nombre: string | null }>)
        .filter((r) => folioDeEtiqueta(r.order_code) === lectura.folio);
      if (!checados.length) {
        return { encontrado: false, codigo: lectura.codigo, motivo: `Ningún pedido checado en esta sucursal tiene el folio ${lectura.folio}.` };
      }

      const pedidos: BultoContenidoPedido[] = [];
      let motivo = '';
      for (const c of checados) {
        const cerradas = await this.cerradasDe(trx, c.id);
        const cajasP = await this.cajasPDe(trx, c.id);
        const d = contenidoDeBulto(c.order_code, lectura.tipo, lectura.numero, cerradas, cajasP);
        if (!d.ok) { motivo ||= d.motivo; continue; }
        const pos = await trx('commercial.staging_placements as p').join('commercial.warehouse_bins as b', 'b.id', 'p.bin_id')
          .where({ 'p.check_id': c.id, 'p.bulto_tipo': lectura.tipo, 'p.bulto_numero': lectura.numero }).whereNull('p.moved_at').first('b.code');
        const subido = await trx('commercial.vehicle_load_scans as s').join('commercial.vehicle_loads as l', 'l.id', 's.load_id')
          .where({ 's.check_id': c.id, 's.bulto_tipo': lectura.tipo, 's.bulto_numero': lectura.numero }).whereNull('s.undone_at')
          .first('l.vehicle_label', 's.estiba');
        pedidos.push({
          order_code: c.order_code, destino: c.destino_nombre, etiqueta: d.etiqueta,
          posicion: pos?.code ?? null, subido_a: subido?.vehicle_label ?? null, estiba: subido?.estiba == null ? null : Number(subido.estiba),
          renglones: d.renglones,
        });
      }
      if (!pedidos.length) return { encontrado: false, codigo: lectura.codigo, motivo };
      return { encontrado: true, codigo: lectura.codigo, tipo: lectura.tipo, numero: lectura.numero, pedidos };
    });
  }

  /** La sucursal, si está en el alcance de quien consulta (mismo criterio que la carga). */
  private async sucursalVisible(warehouseId: string): Promise<void> {
    const w: { code: string | null } | undefined = await this.tk.run((trx) =>
      trx('commercial.warehouses').where({ id: warehouseId }).whereNull('deleted_at').first('code'),
    );
    const code = String(w?.code ?? '').trim();
    if (!w || !/^\d{2}$/.test(code)) throw new NotFoundException('Sucursal no encontrada.');
    const visibles = this.scope.intersect(await this.scope.current('almacen'), 'warehouse', null);
    if (visibles !== null && ![...visibles].includes(code)) throw new NotFoundException('Sucursal no encontrada.');
  }

  /** Las etiquetas de cerradas en el orden en que salieron impresas (el de `ChecadoService.etiquetasCJDe`). */
  private async cerradasDe(trx: Knex.Transaction, checkId: string) {
    const { rows } = await trx.raw(
      `SELECT l.sku, l.product_name, s.unidad, sum(s.qty_units) AS cajas
         FROM commercial.check_scans s
         JOIN commercial.order_check_lines l ON l.id = s.line_id
        WHERE s.check_id = ? AND s.kind = 'mayor' AND s.undone_at IS NULL
        GROUP BY l.sku, l.product_name, s.unidad
        ORDER BY l.product_name, l.sku`,
      [checkId],
    );
    return etiquetasCJ((rows as Array<{ sku: string | null; product_name: string | null; unidad: string | null; cajas: string }>)
      .map((r) => ({ sku: r.sku, producto: r.product_name, unidad: r.unidad, cajas: Number(r.cajas) })));
  }

  /** Las cajas P cerradas y lo escaneado suelto a cada una (lo ajeno no se mete a la caja). */
  private async cajasPDe(trx: Knex.Transaction, checkId: string): Promise<CajaPConContenido[]> {
    const { rows } = await trx.raw(
      `SELECT c.numero, s.sku, l.product_name, s.unidad, sum(s.qty_units) AS cantidad
         FROM commercial.check_packages c
         LEFT JOIN commercial.check_scans s ON s.package_id = c.id AND s.undone_at IS NULL AND s.kind <> 'ajeno'
         LEFT JOIN commercial.order_check_lines l ON l.id = s.line_id
        WHERE c.check_id = ? AND c.status = 'cerrada'
        GROUP BY c.numero, s.sku, l.product_name, s.unidad
        ORDER BY c.numero, l.product_name`,
      [checkId],
    );
    const out = new Map<number, ChecadoContenido[]>();
    for (const r of rows as Array<{ numero: number; sku: string | null; product_name: string | null; unidad: string | null; cantidad: string | null }>) {
      const n = Number(r.numero);
      const l = out.get(n) ?? [];
      if (r.cantidad != null && Number(r.cantidad) > 0) l.push({ sku: r.sku, producto: r.product_name, unidad: r.unidad, cantidad: r3(Number(r.cantidad)) });
      out.set(n, l);
    }
    return [...out.entries()].map(([numero, renglones]) => ({ numero, renglones }));
  }
}
