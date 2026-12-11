// @vitest-environment jsdom
import '@angular/compiler';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, of, throwError } from 'rxjs';
import { DetalleHomeService, DetalleQueryParams } from './detalle-home.service';
import { ComercialService, SalesByRouteDashboard, SalesByRouteDashboardScope } from '../../comercial/comercial.service';

const scope: DetalleQueryParams = { from: '2026-11-09', to: '2026-12-08', canal: 'rd', warehouse_code: '06', route_code: 'WIN-501' };
const bindings = { channel: 'rd', warehouse_code: '06', route_code: 'WIN-501' };

function dashboard(date: string, revenue: number, tickets: number, cost: number | null = null): SalesByRouteDashboard {
  return {
    series: [{ date, revenue, tickets, lines: tickets * 6, cost }],
    by_route: [{ route_code: 'WIN-501', route_no: '501', warehouse_code: '06', warehouse_name: 'Canindo', channel: 'rd',
      revenue, subtotal: revenue / 1.16, lines: tickets * 6, tickets, cost,
      revenue_with_cost: cost === null ? 0 : revenue, subtotal_with_cost: cost === null ? 0 : revenue / 1.16 }],
    coverage: { revenue, cost, margin_pct: null, cost_coverage_pct: cost === null ? 0 : 100, includes_standard_cost: false,
      revenue_with_cost: cost === null ? 0 : revenue, subtotal_with_cost: cost === null ? 0 : revenue / 1.16,
      data_from: '2026-05-22', data_as_of: '2026-12-08' },
  };
}

describe('DetalleHomeService', () => {
  let service: DetalleHomeService;
  const current = dashboard('2026-11-09', 2359931.44, 3834);
  const previous = dashboard('2026-10-10', 2050537.85, 3431);
  const api = {
    salesByRouteDashboard: vi.fn((_from: string, _to: string, _scope?: SalesByRouteDashboardScope) => of(current)),
    salesByRouteRoutes: vi.fn(() => of([{ value: '06|WIN-501', label: 'Canindo · Ruta 501' }])),
    salesByRouteTops: vi.fn((_from: string, _to: string, _scope?: SalesByRouteDashboardScope) => of({
      top_products: [], top_clients: [], unidentified_revenue: null,
      fuente: { incluye_wincaja: false, wincaja_ultimo_dia: null, motivo: '' },
    })),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    api.salesByRouteDashboard.mockImplementation((from) => of(from === scope.from ? current : previous));
    TestBed.configureTestingModule({ providers: [{ provide: ComercialService, useValue: api }] });
    service = TestBed.inject(DetalleHomeService);
  });

  it('compara Canindo con Canindo y el mismo canal y ruta en ambos periodos', async () => {
    const report = await firstValueFrom(service.getDetalleReport(scope));
    expect(api.salesByRouteDashboard.mock.calls).toEqual([
      ['2026-11-09', '2026-12-08', bindings], ['2026-10-10', '2026-11-08', bindings],
    ]);
    expect(report.kpis.revenue).toEqual({ cur: 2359931.44, prev: 2050537.85, delta_pct: 15.09 });
    expect(report.kpis.tickets.delta_pct).toBe(11.75);
    expect(report.kpis.margin.cur).toBeNull();
    expect(report.by_branch[0].revenue).toBe(report.kpis.revenue.cur);
    expect(report.series.reduce((sum, point) => sum + (point.revenue ?? 0), 0)).toBe(report.kpis.revenue.cur);
    expect(report.series[1].revenue).toBeNull();
    expect(report.channels.map((channel) => channel.canal)).toEqual(['rd']);
  });

  it('usa venta neta para el margen y el mismo denominador en el canal', async () => {
    api.salesByRouteDashboard.mockReturnValue(of(dashboard('2026-11-09', 116, 2, 70)));
    const report = await firstValueFrom(service.getDetalleReport(scope));
    expect(report.kpis.margin.cur).toBe(30);
    expect(report.channels[0].margin_pct).toBe(30);
  });

  it('declara una ventana anterior sin cobertura y conserva las cifras actuales', async () => {
    api.salesByRouteDashboard.mockImplementation((from) => of(from === scope.from ? current : {
      ...previous, coverage: { ...previous.coverage, data_from: '2026-11-01' },
    }));
    const report = await firstValueFrom(service.getDetalleReport(scope));
    expect(report.comparable).toBe(false);
    expect(report.kpis.revenue.delta_pct).toBeNull();
    expect(report.kpis.revenue.cur).toBe(current.coverage.revenue);
  });

  it('mantiene el error actual disponible y el error previo sin comparativo', async () => {
    const failure = new Error('sin respuesta');
    api.salesByRouteDashboard.mockImplementation((from) => from === scope.from ? of(current) : throwError(() => failure));
    const report = await firstValueFrom(service.getDetalleReport(scope));
    expect(report.kpis.revenue.prev).toBeNull();
    expect(report.comparable).toBe(false);
    api.salesByRouteDashboard.mockReturnValue(throwError(() => failure));
    await expect(firstValueFrom(service.getDetalleReport(scope))).rejects.toBe(failure);
  });

  it('usa la misma selección en los rankings y conserva el catálogo del servidor', async () => {
    await firstValueFrom(service.getTops(scope));
    expect(api.salesByRouteTops).toHaveBeenCalledWith(scope.from, scope.to, bindings);
    expect(await firstValueFrom(service.loadRoutesCatalog())).toEqual([{ value: '06|WIN-501', label: 'Canindo · Ruta 501' }]);
  });
});
