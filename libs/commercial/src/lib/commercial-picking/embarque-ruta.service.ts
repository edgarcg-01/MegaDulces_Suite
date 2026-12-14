import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import type {
  BultosEstado,
  ParadaDePedido,
  ParadaMetodo,
  PlanCargaPedido,
  PlanCargaResponse,
} from '@megadulces/contracts';
import { ScopeService, TenantKnexService, todayMx } from '@megadulces/platform-core';
import { documentoKepler, keplerOrderId, VENTANA_POOL_DIAS } from './kepler-origen';
import { etiquetasCJ } from './checado.service';
import { aParada, llaveDeOrderCode, planDeCarga, restarDias } from './embarque-ruta.reglas';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SUC_RE = /^\d{2}$/;
/** La clave de unidad tal como la escribe Kepler (`00013`, `RAM-1`…). Se compara EXACTA. */
const UNIDAD_RE = /^[0-9A-Za-z_-]{1,20}$/;
/** Tope de pedidos por consulta de paradas: la carga de un camión son decenas, no miles. */
const MAX_CODIGOS = 500;
/** Lo que está físicamente en el almacén y puede subir al camión: ya surtido y sin salida dada. */
const ESTATUS_POR_CARGAR = ['SURTIDO', 'CHECADO', 'EMBARCADO'];

/** Una fila de `analytics.erp_order_stops`. */
interface FilaParada {
  sucursal: string;
  serie: number;
  folio: string;
  fecha: string;
  estatus: string | null;
  destino_nombre: string | null;
  unidad: string | null;
  ruta_clave: string | null;
  ruta_nombre: string | null;
  orden_visita: string | number | null;
  parada_metodo: ParadaMetodo;
}

/**
 * `[GP.ST.10]` / `[GP.ST.12]` La parada de cada pedido abierto y el plan de carga de una unidad
 * (`FASE_GP_ANEXO_SURTIDO_TLMK_2026-12-09.md` §9). Sólo LEE: la parada de
 * `analytics.erp_order_stops` (Kepler, derive-no-copy) y los bultos del checado de la Suite. No
 * escribe ni en la Suite ni en Kepler.
 */
@Injectable()
export class EmbarqueRutaService {
  private readonly logger = new Logger(EmbarqueRutaService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly scope: ScopeService,
  ) {}

  /**
   * La parada de cada pedido, por su `order_code` (`UD4001-0002781`). Para la carga por escaneo
   * (GP.14/GP.15/GP.5/GP.ST.6).
   *
   * ⚠️ El folio es POR SUCURSAL: sin `sucursal`, un mismo código puede salir de varias sucursales
   * (una fila por cada una) y la consulta no usa el índice. Pásala siempre que se sepa.
   * Un código que no se encuentra (o que no es de un `U-D-40`) sale con `fuente: 'sin_dato'`.
   */
  async paradasDePedidos(orderCodes: string[], sucursal?: string): Promise<ParadaDePedido[]> {
    const suc = sucursal == null ? null : String(sucursal).trim();
    if (suc != null && !SUC_RE.test(suc)) throw new BadRequestException('Sucursal inválida.');
    const codigos = [...new Set((orderCodes ?? []).map((c) => String(c ?? '').trim().toUpperCase()).filter(Boolean))];
    if (codigos.length > MAX_CODIGOS) throw new BadRequestException(`Hasta ${MAX_CODIGOS} pedidos por consulta.`);
    const llaves = codigos.map((c) => ({ code: c, llave: llaveDeOrderCode(c) }));
    const validas = llaves.filter((x) => x.llave).map((x) => x.llave as { serie: number; folio: string });
    const filas = validas.length ? await this.tk.run((trx) => this.leerParadas(trx, validas, suc)) : [];

    const porCodigo = new Map<string, FilaParada[]>();
    for (const f of vigentes(filas)) {
      const code = documentoKepler({ serie: Number(f.serie), folio: f.folio });
      porCodigo.set(code, [...(porCodigo.get(code) ?? []), f]);
    }
    const out: ParadaDePedido[] = [];
    for (const { code, llave } of llaves) {
      const encontradas = llave ? porCodigo.get(documentoKepler(llave)) ?? [] : [];
      if (!encontradas.length) {
        out.push({ order_code: code, sucursal: suc ?? '', unidad: null, parada: null, ruta: null, fuente: 'sin_dato' });
        continue;
      }
      for (const f of encontradas) {
        out.push({
          order_code: code,
          sucursal: f.sucursal,
          unidad: f.unidad,
          parada: aParada(f.orden_visita),
          ruta: f.ruta_clave,
          fuente: 'kepler_pedido',
        });
      }
    }
    return out;
  }

  /**
   * El plan de carga de una unidad en un almacén: sus pedidos ya surtidos y sin salida, en el orden
   * inverso a las paradas (el primero en cargarse = la última parada).
   */
  async planDeCarga(warehouseId: string, unidadRaw: string, diasRaw?: unknown): Promise<PlanCargaResponse> {
    const unidad = String(unidadRaw ?? '').trim();
    if (!UNIDAD_RE.test(unidad)) throw new BadRequestException('Unidad inválida.');
    const dias = diasRaw == null || diasRaw === '' ? VENTANA_POOL_DIAS : Number(diasRaw);
    if (!Number.isInteger(dias) || dias < 1 || dias > 30) throw new BadRequestException('dias va de 1 a 30.');
    const alm = await this.almacenEnAlcance(warehouseId);
    const desde = restarDias(todayMx(), dias);

    return this.tk.run(async (trx) => {
      const { rows } = await trx.raw(
        `SELECT v.sucursal, v.serie, v.folio, to_char(v.fecha, 'YYYY-MM-DD') AS fecha, v.estatus, v.destino_nombre,
                v.unidad, v.ruta_clave, v.ruta_nombre, v.orden_visita, v.parada_metodo, v.facturacion
           FROM analytics.erp_order_stops v
          WHERE v.sucursal = ? AND v.fecha >= ?::date`,
        [alm.code, desde],
      );
      // La versión vigente de cada pedido PRIMERO; el filtro de unidad y estatus, después (una versión
      // vieja con otra unidad no debe colar el pedido).
      const pedidos = vigentes(rows as Array<FilaParada & { facturacion: string | null }>).filter(
        (f) =>
          f.unidad === unidad &&
          ESTATUS_POR_CARGAR.includes(String(f.estatus ?? '')) &&
          // `c43 = 'F'`: la Salida por Embarque ya se dio, el pedido ya no está en el almacén.
          f.facturacion !== 'F',
      );
      const bultos = await this.bultosDe(trx, alm.code, pedidos);

      const plan = planDeCarga(
        pedidos.map((f) => {
          const order_code = documentoKepler({ serie: Number(f.serie), folio: f.folio });
          const b = bultos.get(order_code) ?? { bultos: null, estado: 'sin_checado_suite' as BultosEstado };
          return {
            order_code,
            sucursal: f.sucursal,
            ruta: f.ruta_clave,
            ruta_nombre: f.ruta_nombre,
            parada: aParada(f.orden_visita),
            parada_metodo: f.parada_metodo,
            destino: f.destino_nombre,
            estatus: f.estatus,
            bultos: b.bultos,
            bultos_estado: b.estado,
          };
        }),
      );
      const filas: PlanCargaPedido[] = plan.orden.map((x) => ({
        secuencia: x.secuencia,
        order_code: x.pedido.order_code,
        sucursal: x.pedido.sucursal,
        ruta: x.pedido.ruta,
        ruta_nombre: x.pedido.ruta_nombre,
        parada: x.pedido.parada,
        parada_metodo: x.pedido.parada_metodo,
        destino: x.pedido.destino,
        estatus: x.pedido.estatus,
        bultos: x.pedido.bultos,
        bultos_estado: x.pedido.bultos_estado,
        sin_parada: x.sin_parada,
        empate: x.empate,
      }));
      this.logger.debug(`[GP.ST.12] plan de carga ${alm.code}/${unidad}: ${filas.length} pedidos desde ${desde}`);
      return {
        warehouse_id: alm.id,
        sucursal: alm.code,
        unidad,
        desde,
        pedidos: filas,
        bultos_medidos: plan.bultos_medidos,
        pedidos_sin_bultos: plan.pedidos_sin_bultos,
        sin_parada: plan.sin_parada,
        empates: plan.empates,
        rutas: plan.rutas,
        avisos: plan.avisos,
      };
    });
  }

  // ── Internos ─────────────────────────────────────────────────────────────────────────────

  private async leerParadas(
    trx: Knex.Transaction,
    llaves: Array<{ serie: number; folio: string }>,
    sucursal: string | null,
  ): Promise<FilaParada[]> {
    const { rows } = await trx.raw(
      `SELECT v.sucursal, v.serie, v.folio, to_char(v.fecha, 'YYYY-MM-DD') AS fecha, v.estatus, v.destino_nombre,
              v.unidad, v.ruta_clave, v.ruta_nombre, v.orden_visita, v.parada_metodo
         FROM jsonb_to_recordset(?::jsonb) AS k(serie int, folio text)
         JOIN analytics.erp_order_stops v
           ON v.serie = k.serie AND v.folio = k.folio
          AND (?::text IS NULL OR v.sucursal = ?::text)`,
      [JSON.stringify(llaves), sucursal, sucursal],
    );
    return rows as FilaParada[];
  }

  /**
   * Bultos de cada pedido según el checado de la Suite, con la MISMA regla de las etiquetas
   * (`etiquetasCJ`: una por caja cerrada, más las cajas P cerradas). Sólo un checado terminado da
   * bultos; uno en curso o ninguno es `null` con su estado, nunca 0.
   */
  private async bultosDe(
    trx: Knex.Transaction,
    sucursal: string,
    pedidos: Array<{ serie: number; folio: string }>,
  ): Promise<Map<string, { bultos: number | null; estado: BultosEstado }>> {
    const out = new Map<string, { bultos: number | null; estado: BultosEstado }>();
    if (!pedidos.length) return out;
    const ids = pedidos.map((p) => keplerOrderId({ sucursal, serie: Number(p.serie), folio: p.folio }));
    const checks: Array<{ id: string; order_id: string; status: string; kepler_serie: number; kepler_folio: string }> =
      await trx('commercial.order_checks')
        .whereIn('order_id', ids)
        .whereNot('status', 'cancelado')
        .select('id', 'order_id', 'status', 'kepler_serie', 'kepler_folio');
    const cerrados = checks.filter((c) => c.status === 'checado').map((c) => c.id);
    const grupos = new Map<string, Array<{ sku: string | null; producto: string | null; unidad: string | null; cajas: number }>>();
    const cajasP = new Map<string, number>();
    if (cerrados.length) {
      const { rows: g } = await trx.raw(
        `SELECT s.check_id, l.sku, l.product_name, s.unidad, sum(s.qty_units) AS cajas
           FROM commercial.check_scans s
           JOIN commercial.order_check_lines l ON l.id = s.line_id
          WHERE s.check_id = ANY(?::uuid[]) AND s.kind = 'mayor' AND s.undone_at IS NULL
          GROUP BY s.check_id, l.sku, l.product_name, s.unidad`,
        [cerrados],
      );
      for (const r of g as Array<{ check_id: string; sku: string | null; product_name: string | null; unidad: string | null; cajas: string }>) {
        grupos.set(r.check_id, [...(grupos.get(r.check_id) ?? []), { sku: r.sku, producto: r.product_name, unidad: r.unidad, cajas: Number(r.cajas) }]);
      }
      const { rows: p } = await trx.raw(
        `SELECT check_id, count(*)::int AS n FROM commercial.check_packages
          WHERE check_id = ANY(?::uuid[]) AND status = 'cerrada' GROUP BY check_id`,
        [cerrados],
      );
      for (const r of p as Array<{ check_id: string; n: number }>) cajasP.set(r.check_id, Number(r.n));
    }
    for (const c of checks) {
      const code = documentoKepler({ serie: Number(c.kepler_serie), folio: String(c.kepler_folio) });
      if (c.status !== 'checado') {
        out.set(code, { bultos: null, estado: 'en_checado' });
        continue;
      }
      const p = cajasP.get(c.id) ?? 0;
      out.set(code, { bultos: etiquetasCJ(grupos.get(c.id) ?? [], p).length + p, estado: 'checado' });
    }
    return out;
  }

  /** El almacén, si es una sucursal Kepler dentro del alcance de LECTURA de quien consulta. */
  private async almacenEnAlcance(warehouseId: string): Promise<{ id: string; code: string }> {
    if (!UUID_RE.test(warehouseId || '')) throw new BadRequestException('warehouse_id inválido');
    const w: { id: string; code: string | null } | undefined = await this.tk.run((trx) =>
      trx('commercial.warehouses').where({ id: warehouseId }).whereNull('deleted_at').first('id', 'code'),
    );
    const code = String(w?.code ?? '').trim();
    if (!w || !SUC_RE.test(code)) throw new NotFoundException('Almacén no encontrado.');
    const visibles = this.scope.intersect(await this.scope.current('almacen'), 'warehouse', null);
    if (visibles !== null && ![...visibles].includes(code)) throw new NotFoundException('Almacén no encontrado.');
    return { id: w.id, code };
  }
}

/**
 * Una fila por pedido: si el ODS trae dos versiones del mismo `(sucursal, serie, folio)`, gana la de
 * fecha más reciente (el criterio de `cabeceraVigenteSql`).
 */
function vigentes<T extends { sucursal: string; serie: number; folio: string; fecha: string }>(filas: readonly T[]): T[] {
  const m = new Map<string, T>();
  for (const f of filas) {
    const k = `${f.sucursal}|${Number(f.serie)}|${f.folio}`;
    const prev = m.get(k);
    if (!prev || String(f.fecha) > String(prev.fecha)) m.set(k, f);
  }
  return [...m.values()];
}
