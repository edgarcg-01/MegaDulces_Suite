import { BadRequestException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import type { Knex } from 'knex';
import type { Freshness, SellerSalesProductsResponse, SellerSalesResponse } from '@megadulces/contracts';
import {
  FRESHNESS_UNKNOWN, TenantContextService, TenantKnexService, composeFreshness, evalInput, laneAt,
} from '@megadulces/platform-core';
import { relojMx } from '../warehouse-orders/warehouse-orders.engine';
import { loadRouteCatalog } from './route-scope';
import { type RouteDaySale, SIN_MEDIR, attributeSales, progressPct, round2, saleKey } from './supervisor-board.engine';
import { routesForDays } from './visit-monitor.service';
import {
  type PedidoLevantado, type Rango, type TicketDeRuta, clientesDe, diasDe, levantado, puenteDe, rangoDe,
} from './seller-sales.engine';

const MX = `AT TIME ZONE 'America/Mexico_City'`;
/** El folio digital de un ticket de contado: sucursal + `UD10` + caja a dos dígitos + folio (como `erp_sale_tickets`). */
const FOLIO_SQL = `d.warehouse_code || 'UD10' || lpad(d.caja, 2, '0') || '-' || d.folio`;
const SIN_RUTA = 'No tuviste ruta en estas fechas, y la venta cobrada se cuenta por ruta.';
const SIN_FUENTE = 'No se pudo leer la venta cobrada en Kepler. Intenta otra vez en unos minutos.';
const SIN_CLAVE = 'A tu ruta le falta su clave de Kepler. Pídele a tu supervisor que la capturen.';
const SIN_KEPLER = 'La venta de tu ruta no se cobra en Kepler, así que aquí no hay cifra.';

/** Sus rutas-día, y las que tienen venta en Kepler como dos listas paralelas (código, día). */
interface RutasDelPeriodo {
  routeDays: { date: string; route: string }[];
  codes: string[];
  days: string[];
  catalog: Awaited<ReturnType<typeof loadRouteCatalog>>;
}

/**
 * `[MCP.92]` «Mi venta»: lo que Kepler le cobró a la ruta del vendedor en sesión, contra su meta y contra lo que levantó.
 *
 * ⛔ La persona sale SIEMPRE de la sesión: no hay parámetro para pedir la de otro.
 * La venta, la catorcena y la atribución por ruta son las del tablero del supervisor (`[MCP.3.9]`), para que los dos vean
 * la misma cifra. Sólo lee.
 */
@Injectable()
export class SellerSalesService {
  private readonly logger = new Logger(SellerSalesService.name);

  constructor(private readonly tk: TenantKnexService, private readonly tenantCtx: TenantContextService) {}

  async sales(period?: string, from?: string, to?: string): Promise<SellerSalesResponse> {
    const { me, hoy, rango } = this.pedir(period, from, to);
    return this.tk.run(async (trx) => {
      const rutas = await this.rutas(trx, me, rango);
      const pedidos = await this.pedidos(trx, me, rango);
      const tickets = await this.tickets(trx, me, rutas);
      const venta = this.atribuir(rutas, tickets);
      const meta = rango.fortnight
        ? await trx('commercial.vendor_targets').where({ user_id: me, period_start: rango.fortnight.start }).whereNull('deleted_at').first('amount')
        : undefined;
      const target = meta ? Number(meta.amount) : null;
      const cobrados = venta.amount === null || !tickets ? [] : tickets;
      return {
        period: rango.period,
        from: rango.from,
        to: rango.to,
        today: hoy,
        fortnight: rango.fortnight,
        target,
        progress_pct: progressPct(target, venta.amount),
        collected: {
          amount: venta.amount,
          tickets: cobrados.length,
          customers: new Set(cobrados.map((t) => t.customer_key).filter(Boolean)).size,
          unmeasured_reason: venta.reason,
        },
        raised: levantado(pedidos),
        bridge: venta.amount === null ? null : puenteDe(pedidos, cobrados),
        days: venta.amount === null ? [] : diasDe(pedidos, cobrados),
        customers: clientesDe(cobrados),
        freshness: await this.frescura(trx),
      };
    });
  }

  async products(period?: string, from?: string, to?: string): Promise<SellerSalesProductsResponse> {
    const { me, rango } = this.pedir(period, from, to);
    const base = { from: rango.from, to: rango.to, products: [], unexplained: 0, total: null };
    return this.tk.run(async (trx) => {
      const rutas = await this.rutas(trx, me, rango);
      const tickets = await this.tickets(trx, me, rutas);
      const venta = this.atribuir(rutas, tickets);
      if (venta.amount === null) return { ...base, unmeasured_reason: venta.reason };
      const filas = rutas.codes.length ? await this.leer<{ sku: string; name: string | null; unit: string | null; qty: string; amount: string }>(trx,
        `SELECT l.sku, max(l.producto) AS name, l.unidad AS unit, sum(l.qty) AS qty, sum(l.importe) AS amount
           FROM analytics.v_kepler_vecinal_sales_lines l
          WHERE l.tenant_id = public.current_tenant_id()
            AND upper(l.route_no) = ANY(?::text[])
            AND l.business_date >= ?::date AND l.business_date <= ?::date
            AND (upper(l.route_no), l.business_date) IN (SELECT * FROM unnest(?::text[], ?::date[]))
          GROUP BY l.sku, l.unidad
          ORDER BY amount DESC, l.sku`,
        [[...new Set(rutas.codes)], rango.from, rango.to, rutas.codes, rutas.days]) : [];
      if (!filas) return { ...base, unmeasured_reason: SIN_FUENTE };
      const products = filas.map((f) => ({ sku: f.sku, name: f.name, unit: f.unit, qty: Number(f.qty) || 0, amount: round2(Number(f.amount) || 0) }));
      return {
        ...base,
        products,
        total: venta.amount,
        unexplained: round2(venta.amount - products.reduce((s, p) => s + p.amount, 0)),
        unmeasured_reason: null,
      };
    });
  }

  private pedir(period?: string, from?: string, to?: string): { me: string; hoy: string; rango: Rango } {
    const me = this.tenantCtx.get()?.userId;
    if (!me) throw new UnauthorizedException('Sin usuario en la sesión.');
    const hoy = relojMx(new Date()).fecha;
    const rango = rangoDe(period, from, to, hoy);
    if (typeof rango === 'string') throw new BadRequestException(rango);
    return { me, hoy, rango };
  }

  private async rutas(trx: Knex.Transaction, me: string, r: Rango): Promise<RutasDelPeriodo> {
    const [catalog, porDia] = [await loadRouteCatalog(trx), await routesForDays(trx, [me], r.from, r.to)];
    const routeDays = [...porDia].flatMap(([date, m]) => (m.get(me)?.routes ?? []).map((route) => ({ date, route })));
    const pares = new Map<string, [string, string]>();
    for (const rd of routeDays) {
      const code = catalog.kindOf(rd.route) === 'vecinal' ? catalog.keplerCode(rd.route) : null;
      if (code) pares.set(saleKey(code, rd.date), [code, rd.date]);
    }
    const lista = [...pares.values()];
    return { routeDays, catalog, codes: lista.map((p) => p[0]), days: lista.map((p) => p[1]) };
  }

  /** La cifra con la regla del tablero: si una ruta-día no se puede medir, no se publica un total a medias. */
  private atribuir(rutas: RutasDelPeriodo, tickets: TicketDeRuta[] | null): { amount: number | null; reason: string | null } {
    const porLlave = tickets && new Map<string, RouteDaySale>();
    for (const t of tickets ?? []) {
      const k = saleKey(t.route, t.date);
      const s = porLlave!.get(k) ?? { amount: 0, tickets: 0 };
      porLlave!.set(k, { amount: s.amount + t.amount, tickets: s.tickets + 1 });
    }
    const { sales } = attributeSales(rutas.routeDays, rutas.catalog, porLlave, SIN_RUTA);
    const motivo = sales.unmeasured_reason;
    // Los textos del tablero son para el supervisor; a la vendedora se le dice lo mismo sin nombres internos.
    const sinClave = rutas.routeDays.some((rd) => motivo === SIN_MEDIR.sinCodigo(rd.route));
    const reason = !motivo || motivo === SIN_RUTA ? motivo : motivo === SIN_MEDIR.sinFuente ? SIN_FUENTE : sinClave ? SIN_CLAVE : SIN_KEPLER;
    return { amount: sales.amount, reason };
  }

  /** Los tickets de sus rutas-día, con el pedido suyo que tengan ligado. `null` = no se pudo leer. */
  private async tickets(trx: Knex.Transaction, me: string, r: RutasDelPeriodo): Promise<TicketDeRuta[] | null> {
    if (!r.codes.length) return [];
    const orden = [...r.days].sort();
    const filas = await this.leer<Omit<TicketDeRuta, 'amount' | 'order_code'> & { amount: string }>(trx,
      `SELECT ${FOLIO_SQL} AS folio, upper(d.route_no) AS route, to_char(d.business_date, 'YYYY-MM-DD') AS date,
              d.warehouse_code || '|' || d.cliente AS customer_key, coalesce(c.name, d.cliente) AS customer_name, d.total AS amount
         FROM analytics.v_kepler_vecinal_sales_docs d
         LEFT JOIN LATERAL (
           SELECT cu.name FROM commercial.customers cu
            WHERE cu.tenant_id = d.tenant_id AND cu.erp_customer_code = d.cliente AND cu.erp_source_branch = d.warehouse_code
            ORDER BY cu.deleted_at IS NOT NULL, cu.created_at LIMIT 1
         ) c ON true
        WHERE d.tenant_id = public.current_tenant_id()
          AND upper(d.route_no) = ANY(?::text[])
          AND d.business_date >= ?::date AND d.business_date <= ?::date
          AND (upper(d.route_no), d.business_date) IN (SELECT * FROM unnest(?::text[], ?::date[]))
        ORDER BY d.business_date DESC, d.folio DESC`,
      [[...new Set(r.codes)], orden[0], orden[orden.length - 1], r.codes, r.days]);
    if (!filas) return null;
    const ligas = filas.length
      ? await trx('commercial.order_kepler_documents as k')
        .join('commercial.orders as o', function () { this.on('o.id', '=', 'k.order_id').andOn('o.tenant_id', '=', 'k.tenant_id'); })
        .where('o.user_id', me)
        .whereNull('k.unlinked_at')
        .whereIn('k.folio_digital', filas.map((f) => f.folio))
        .select('k.folio_digital', 'o.code')
      : [];
    const pedidoDe = new Map((ligas as { folio_digital: string; code: string }[]).map((l) => [l.folio_digital, l.code]));
    return filas.map((f) => ({ ...f, amount: Number(f.amount) || 0, order_code: pedidoDe.get(f.folio) ?? null }));
  }

  /** Lo que levantó: ni borrador ni cancelado, el mismo universo que el recuento del día (`[MCP.19]`). */
  private async pedidos(trx: Knex.Transaction, me: string, r: Rango): Promise<PedidoLevantado[]> {
    const { rows } = await trx.raw(
      `SELECT o.id, o.code, o.group_id, to_char((o.created_at ${MX})::date, 'YYYY-MM-DD') AS date, c.name AS customer_name, o.total,
              coalesce(pp.report->>'total_before', pp.review->>'total_before') AS total_before,
              coalesce(pp.review->>'total_after', pp.report->>'total_after') AS total_after,
              k.folio_digital AS folio
         FROM commercial.orders o
         LEFT JOIN commercial.customers c ON c.id = o.customer_id AND c.tenant_id = o.tenant_id
         LEFT JOIN commercial.presale_picks pp ON pp.order_id = o.id AND pp.tenant_id = o.tenant_id AND pp.finished_at IS NOT NULL
         LEFT JOIN commercial.order_kepler_documents k ON k.order_id = o.id AND k.tenant_id = o.tenant_id AND k.unlinked_at IS NULL
        WHERE o.tenant_id = public.current_tenant_id() AND o.user_id = ?::uuid AND o.deleted_at IS NULL
          AND o.status NOT IN ('draft', 'cancelled')
          AND o.created_at >= (?::date)::timestamp ${MX} AND o.created_at < (?::date + 1)::timestamp ${MX}
        ORDER BY o.created_at DESC, o.code`,
      [me, r.from, r.to],
    );
    const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
    return (rows as Record<string, unknown>[]).map((o) => ({
      ...(o as unknown as PedidoLevantado), total: Number(o['total']) || 0, total_before: num(o['total_before']), total_after: num(o['total_after']),
    }));
  }

  /** Lectura del ODS en su SAVEPOINT: si falla, se declara sin medir (`null`) y lo demás sigue. */
  private async leer<T>(trx: Knex.Transaction, sql: string, b: Knex.RawBinding[]): Promise<T[] | null> {
    try {
      return ((await trx.transaction((sp) => sp.raw(sql, b))) as { rows: T[] }).rows;
    } catch (e) {
      this.logger.warn(`[MCP.92] venta de Kepler sin medir: ${(e as Error)?.message ?? e}`);
      return null;
    }
  }

  private async frescura(trx: Knex.Transaction): Promise<Freshness> {
    try {
      const carril = await trx.transaction((sp) => laneAt(sp, 'ods_live_hot'));
      return composeFreshness([evalInput('ods_live_hot', 'Ventas de Kepler (ODS)', carril, 1)]);
    } catch {
      return FRESHNESS_UNKNOWN;
    }
  }
}
