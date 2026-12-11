// @vitest-environment jsdom
import '@angular/compiler';
import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, of } from 'rxjs';
import { DetalleHomeService, DetalleQueryParams } from './detalle-home.service';
import { ComercialService, CostOrigin, SalesByRouteDashboard } from '../../comercial/comercial.service';

/**
 * `[AUD-DAT.43]` Cada margen de «Venta al detalle» viaja con su universo: la tabla de rutas y la de
 * sucursales dicen qué parte de su venta tiene costo, y la tarjeta de cada canal dice de dónde salió
 * ese costo. Antes las rutas de camioneta salían en «—»; desde que traen el costo a la fecha de venta
 * muestran un margen, y sin su cobertura al lado se leería como si cubriera toda su venta.
 */
type Ruta = SalesByRouteDashboard['by_route'][number];
const ruta = (route_no: string, channel: 'rd' | 'vecinal', revenue: number, conCosto: number,
  cost: number | null, cost_origins: CostOrigin[] | undefined): Ruta => ({
  route_code: `WIN-${route_no}`, route_no, warehouse_code: '06', warehouse_name: 'Canindo', channel,
  revenue, subtotal: revenue / 1.16, lines: 10, tickets: 2, cost,
  revenue_with_cost: conCosto, subtotal_with_cost: conCosto / 1.16, cost_origins,
});

const scope: DetalleQueryParams = { from: '2026-11-09', to: '2026-12-08' };

async function reporte(by_route: Ruta[]) {
  const revenue = by_route.reduce((s, r) => s + r.revenue, 0);
  const dash: SalesByRouteDashboard = {
    series: [{ date: '2026-11-09', revenue, tickets: 2, lines: 10, cost: null }],
    by_route,
    coverage: { revenue, cost: null, margin_pct: null, cost_coverage_pct: 0, includes_standard_cost: false,
      revenue_with_cost: 0, subtotal_with_cost: 0, data_from: '2026-05-22', data_as_of: '2026-12-08' },
  };
  const api = {
    salesByRouteDashboard: () => of(dash),
    salesByRouteRoutes: () => of([]),
    salesByRouteTops: () => of({ top_products: [], top_clients: [], unidentified_revenue: null,
      fuente: { incluye_wincaja: false, wincaja_ultimo_dia: null, motivo: '' } }),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [{ provide: ComercialService, useValue: api }] });
  return firstValueFrom(TestBed.inject(DetalleHomeService).getDetalleReport(scope));
}

describe('AUD-DAT.43 · cada margen con su universo', () => {
  it('la ruta dice qué parte de su venta tiene costo', async () => {
    const r = await reporte([ruta('21', 'rd', 1000, 600, 400, ['del_dia']), ruta('22', 'rd', 500, 0, null, [])]);
    const por = Object.fromEntries(r.by_route.map((x) => [x.route_no, x.cost_coverage_pct]));
    expect(por).toEqual({ '21': 60, '22': 0 });
  });

  it('la sucursal suma la venta con costo de sus rutas', async () => {
    const r = await reporte([ruta('21', 'rd', 1000, 600, 400, ['del_dia']), ruta('22', 'rd', 500, 0, null, [])]);
    expect(r.by_branch[0].cost_coverage_pct).toBe(40);
  });

  it('el canal junta de dónde salió el costo de sus rutas, en orden fijo y sin repetir', async () => {
    const r = await reporte([
      ruta('21', 'rd', 1000, 1000, 800, ['registrado', 'del_dia']),
      ruta('22', 'rd', 500, 500, 400, ['del_dia']),
      ruta('2V005', 'vecinal', 300, 300, 250, ['hoy']),
    ]);
    const por = Object.fromEntries(r.channels.map((c) => [c.canal, c.cost_origins]));
    expect(por).toEqual({ rd: ['del_dia', 'registrado'], vecinal: ['hoy'] });
  });

  it('sin el campo (un API anterior) el canal no inventa un origen', async () => {
    const r = await reporte([ruta('21', 'rd', 1000, 1000, 800, undefined)]);
    expect(r.channels[0].cost_origins).toEqual([]);
  });
});
