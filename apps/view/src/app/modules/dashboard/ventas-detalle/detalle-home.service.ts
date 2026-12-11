import { Injectable, inject } from '@angular/core';
import { Observable, catchError, forkJoin, map, of, shareReplay } from 'rxjs';
import {
  ComercialService, CostOrigin, SalesByRouteDashboard, SalesByRouteDashboardScope, SalesByRouteOption, SalesByRouteTops,
} from '../../comercial/comercial.service';

type Channel = 'rd' | 'vecinal';
type Range = { from: string; to: string };
type Coverage = SalesByRouteDashboard['coverage'];
type Metric = { cur: number | null; prev: number | null; delta_pct: number | null };

export interface DetalleQueryParams extends Range {
  canal?: 'all' | Channel;
  warehouse_code?: string;
  route_code?: string;
}

export type DetalleRouteCatalogItem = SalesByRouteOption;
export type DetalleTopProduct = SalesByRouteTops['top_products'][number];
export type DetalleCustomerRow = SalesByRouteTops['top_clients'][number];

export type DetalleRouteRow = SalesByRouteDashboard['by_route'][number] & {
  name: string;
  canal: Channel;
  canal_label: string;
  avg_ticket: number | null;
  basket: number | null;
  margin: number | null;
  margin_pct: number | null;
  /** [AUD-DAT.41] Qué parte de la venta de la ruta tiene costo: el universo de su margen. */
  cost_coverage_pct: number | null;
  share_pct: number | null;
};

export interface DetalleSummary {
  revenue: number;
  tickets: number;
  lines: number;
  routes_count: number;
  avg_ticket: number | null;
  margin: number | null;
  margin_pct: number | null;
  cost_coverage_pct: number | null;
  /** [AUD-DAT.41] De dónde salió el costo de las rutas que lo tienen, en orden fijo. */
  cost_origins: CostOrigin[];
  share_pct: number | null;
}

export interface DetalleReport {
  period: Range;
  prev_period: Range;
  comparable: boolean;
  observed: Range | null;
  partial: boolean;
  coverage: Coverage;
  kpis: Record<'revenue' | 'margin' | 'tickets' | 'avg_ticket' | 'basket' | 'avg_line', Metric>;
  series: Array<{ date: string; label: string; revenue: number | null; lines: number | null; tickets: number | null }>;
  channels: Array<DetalleSummary & { canal: Channel; label: string }>;
  by_route: DetalleRouteRow[];
  by_branch: Array<DetalleSummary & { code: string; name: string }>;
}

const DAY = 86_400_000;
const CHANNELS = { rd: 'Venta a bordo', vecinal: 'Preventa vecinal' } as const;
const COST_ORIGIN_ORDER: readonly CostOrigin[] = ['del_dia', 'hoy', 'registrado', 'otro'];
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const rounded = (n: number) => Math.round(n * 100) / 100;
const ratio = (n: number, d: number) => d > 0 ? n / d : null;

function metric(cur: number | null, prev: number | null, comparable: boolean): Metric {
  return {
    cur: cur === null ? null : rounded(cur),
    prev: prev === null ? null : rounded(prev),
    delta_pct: comparable && cur !== null && prev !== null && prev > 0 ? rounded((cur / prev - 1) * 100) : null,
  };
}

function netMargin(net: number, cost: number | null) {
  return cost === null ? null : rounded(net - cost);
}

function covered(range: Range, c: Coverage): boolean {
  return !!c.data_from && !!c.data_as_of && range.from >= c.data_from && range.to <= c.data_as_of;
}

function summarize(rows: DetalleRouteRow[], total: number): DetalleSummary {
  let revenue = 0, tickets = 0, lines = 0, netWithCost = 0, grossWithCost = 0, cost = 0;
  const origins = new Set<CostOrigin>();
  for (const row of rows) {
    revenue += row.revenue;
    tickets += row.tickets;
    lines += row.lines;
    if (row.cost !== null) {
      grossWithCost += row.revenue_with_cost;
      netWithCost += row.subtotal_with_cost;
      cost += row.cost;
    }
    for (const o of row.cost_origins ?? []) origins.add(o);
  }
  const margin = netMargin(netWithCost, netWithCost > 0 ? cost : null);
  return {
    revenue: rounded(revenue), tickets, lines, routes_count: rows.length,
    avg_ticket: ratio(revenue, tickets), margin,
    margin_pct: margin === null ? null : ratio(margin * 100, netWithCost),
    cost_coverage_pct: ratio(grossWithCost * 100, revenue),
    cost_origins: COST_ORIGIN_ORDER.filter((o) => origins.has(o)),
    share_pct: ratio(revenue * 100, total),
  };
}

function queryScope(params: DetalleQueryParams): SalesByRouteDashboardScope {
  return {
    channel: params.canal === 'all' ? undefined : params.canal,
    warehouse_code: params.warehouse_code,
    route_code: params.route_code,
  };
}

@Injectable({ providedIn: 'root' })
export class DetalleHomeService {
  private readonly comercial = inject(ComercialService);
  private routesCatalog$?: Observable<DetalleRouteCatalogItem[]>;

  loadRoutesCatalog(): Observable<DetalleRouteCatalogItem[]> {
    return (this.routesCatalog$ ??= this.comercial.salesByRouteRoutes().pipe(shareReplay(1)));
  }

  getDetalleReport(params: DetalleQueryParams): Observable<DetalleReport> {
    const { from, to } = params;
    const firstDay = Date.parse(from);
    const duration = Date.parse(to) - firstDay + DAY;
    const previous = { from: isoDay(firstDay - duration), to: isoDay(firstDay - DAY) };
    const scope = queryScope(params);

    return forkJoin({
      current: this.comercial.salesByRouteDashboard(from, to, scope),
      previous: this.comercial.salesByRouteDashboard(previous.from, previous.to, scope).pipe(catchError(() => of(null))),
    }).pipe(map(({ current, previous: prior }) => {
      const coverage = current.coverage;
      const rows = current.by_route.map((r): DetalleRouteRow => {
        const margin = netMargin(r.subtotal_with_cost, r.cost);
        return {
          ...r, name: `Ruta ${r.route_no}`, canal: r.channel, canal_label: CHANNELS[r.channel],
          avg_ticket: ratio(r.revenue, r.tickets), basket: ratio(r.lines, r.tickets),
          margin, margin_pct: margin === null ? null : ratio(margin * 100, r.subtotal_with_cost),
          cost_coverage_pct: ratio(r.revenue_with_cost * 100, r.revenue),
          share_pct: ratio(r.revenue * 100, coverage.revenue),
        };
      });
      const branches = new Map<string, DetalleRouteRow[]>();
      for (const row of rows) {
        const list = branches.get(row.warehouse_code) ?? [];
        list.push(row);
        branches.set(row.warehouse_code, list);
      }

      const observed = coverage.data_from && coverage.data_as_of
        ? { from: from < coverage.data_from ? coverage.data_from : from, to: to > coverage.data_as_of ? coverage.data_as_of : to }
        : null;
      const byDay = new Map(current.series.map((point) => [point.date, point]));
      const series: DetalleReport['series'] = [];
      const labeler = new Intl.DateTimeFormat('es-MX', { day: '2-digit', month: 'short', timeZone: 'UTC' });
      if (observed && rows.length) {
        for (let day = Date.parse(observed.from); day <= Date.parse(observed.to); day += DAY) {
          const date = isoDay(day);
          const point = byDay.get(date);
          series.push({ date, label: labeler.format(day), revenue: point?.revenue ?? null, lines: point?.lines ?? null, tickets: point?.tickets ?? null });
        }
      }

      const tickets = current.series.reduce((n, day) => n + day.tickets, 0);
      const lines = current.series.reduce((n, day) => n + day.lines, 0);
      const prevRevenue = prior?.by_route.length ? prior.coverage.revenue : null;
      const prevTickets = prior?.by_route.length ? prior.series.reduce((n, day) => n + day.tickets, 0) : null;
      const prevLines = prior?.by_route.length ? prior.series.reduce((n, day) => n + day.lines, 0) : null;
      const partial = !covered(params, coverage);
      const comparable = !partial && !!rows.length && !!prior?.by_route.length && covered(previous, prior.coverage);
      const margin = netMargin(coverage.subtotal_with_cost, coverage.cost);
      const prevMargin = prior ? netMargin(prior.coverage.subtotal_with_cost, prior.coverage.cost) : null;
      // El porcentaje de margen sólo se compara con costo completo y comparable en ambos periodos.
      const marginComparable = comparable && coverage.cost_coverage_pct >= 100 && prior.coverage.cost_coverage_pct >= 100
        && !coverage.includes_standard_cost && !prior.coverage.includes_standard_cost;
      const revenue = rows.length ? coverage.revenue : null;

      return {
        period: { from, to }, prev_period: previous, comparable,
        observed: observed && observed.from <= observed.to ? observed : null, partial, coverage,
        kpis: {
          revenue: metric(revenue, prevRevenue, comparable),
          tickets: metric(rows.length ? tickets : null, prevTickets, comparable),
          margin: metric(margin, prevMargin, marginComparable),
          avg_ticket: metric(revenue === null ? null : ratio(revenue, tickets), prevRevenue === null ? null : ratio(prevRevenue, prevTickets ?? 0), comparable),
          basket: metric(ratio(lines, tickets), prevLines === null ? null : ratio(prevLines, prevTickets ?? 0), comparable),
          avg_line: metric(revenue === null ? null : ratio(revenue, lines), prevRevenue === null ? null : ratio(prevRevenue, prevLines ?? 0), comparable),
        },
        series,
        channels: (Object.keys(CHANNELS) as Channel[]).filter((channel) => !scope.channel || scope.channel === channel)
          .map((canal) => ({ canal, label: CHANNELS[canal], ...summarize(rows.filter((r) => r.canal === canal), coverage.revenue) })),
        by_route: rows,
        by_branch: [...branches].map(([code, list]) => ({
          code, name: list[0].warehouse_name, ...summarize(list, coverage.revenue),
        })).sort((a, b) => b.revenue - a.revenue),
      };
    }));
  }

  getTops(params: DetalleQueryParams): Observable<SalesByRouteTops> {
    return this.comercial.salesByRouteTops(params.from, params.to, queryScope(params));
  }
}
