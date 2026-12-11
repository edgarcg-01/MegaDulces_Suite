import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription } from 'rxjs';
import { coincideBusqueda } from '@megadulces/ui-web';

// PrimeNG
import { SelectModule } from 'primeng/select';
import { DatePickerModule } from 'primeng/datepicker';
import { ButtonModule } from 'primeng/button';
import { SelectButtonModule } from 'primeng/selectbutton';
import { TableModule } from 'primeng/table';
import { ChartModule } from 'primeng/chart';
import { InputTextModule } from 'primeng/inputtext';

// Shared UI & Services
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { ThemeService } from '../../../core/services/theme.service';
import type { CostOrigin, SalesByRouteTops } from '../../comercial/comercial.service';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import {
  DetalleHomeService,
  DetalleReport,
  DetalleRouteRow,
  DetalleTopProduct,
  DetalleCustomerRow,
  DetalleRouteCatalogItem,
} from './detalle-home.service';

export type PresetKey =
  | '7d' | '30d' | '90d' | '180d'
  | 'mes' | 'mes_prev' | 'anio'
  | 'custom';

export interface PresetOpt {
  label: string;
  value: PresetKey;
}

export type DetalleTabId = 'trafico' | 'rutas' | 'productos' | 'clientes' | 'incentivos';

export interface DetalleTabItem {
  id: DetalleTabId;
  label: string;
  icon: string;
}

const iso = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * `[AUD-DAT.43]` De dónde salió el costo, en la tarjeta de cada canal. «A la fecha de venta» contra
 * «actual» es la diferencia que importa: el margen con el estándar actual de días pasados cambia si
 * Compras edita la ficha. La fuente Wincaja cubre los dos canales, por eso no va en el rótulo del margen.
 */
const COST_ORIGIN_LABEL: Record<CostOrigin, string> = {
  del_dia: 'estándar a la fecha de venta',
  hoy: 'estándar actual',
  registrado: 'registrado en Wincaja',
  otro: 'de otro origen',
};

/**
 * Módulo de **Venta al Detalle** (`/dashboard/ventas-detalle`, gateado por `STORE_ANALYTICS_VER`).
 *
 * Primera interfaz del equipo de ventas al detalle (Rutas Directas RD y Preventa Vecinal).
 * Mantiene fielmente el estilo y la filosofía de medición de Piso de Venta (tienda/analisis-semanal):
 *   - Venta, tickets y margen con el mismo alcance que su desglose.
 *   - Control único de tiempo con presets instantáneos y selector de rango.
 *   - Desglose por canal (Venta a bordo RD vs Preventa Vecinal).
 *   - Desglose por ruta, sucursal y canal.
 *   - Tendencia diaria con switch de variable y lectura Pareto de productos TOP.
 */
@Component({
  selector: 'app-ventas-detalle',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    SelectModule,
    DatePickerModule,
    ButtonModule,
    SelectButtonModule,
    TableModule,
    ChartModule,
    InputTextModule,
    MetricStripComponent,
    LoadStateComponent,
  ],
  templateUrl: './ventas-detalle.component.html',
  styleUrls: ['./ventas-detalle.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VentasDetalleComponent implements OnInit {
  private readonly detalleSvc = inject(DetalleHomeService);
  private readonly theme = inject(ThemeService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly hoy = new Date();

  // ── Pestañas de Navegación (estilo Piso de Venta) ──────────────────────
  readonly tabs: DetalleTabItem[] = [
    { id: 'trafico', label: 'Tráfico', icon: 'pi pi-chart-line' },
    { id: 'rutas', label: 'Rutas y Canales', icon: 'pi pi-truck' },
    { id: 'productos', label: 'Productos TOP', icon: 'pi pi-box' },
    { id: 'clientes', label: 'Clientes', icon: 'pi pi-users' },
    { id: 'incentivos', label: 'Incentivos y Liquidación', icon: 'pi pi-percentage' },
  ];
  readonly activeTab = signal<DetalleTabId>('trafico');

  // ── Filtros Globales ──────────────────────────────────────────────────
  readonly presetOptions: PresetOpt[] = [
    { label: 'Últimos 7 días', value: '7d' },
    { label: 'Últimos 30 días', value: '30d' },
    { label: 'Últimos 3 meses', value: '90d' },
    { label: 'Últimos 6 meses', value: '180d' },
    { label: 'Este mes', value: 'mes' },
    { label: 'Mes pasado', value: 'mes_prev' },
    { label: 'Este año', value: 'anio' },
    { label: 'Personalizado', value: 'custom' },
  ];
  readonly preset = signal<PresetKey>('30d');
  readonly from = signal<string>('');
  readonly to = signal<string>('');
  customRange: Date[] | null = null;

  // Canal: Todos, Venta a bordo RD o Preventa Vecinal
  readonly canalOptions = [
    { label: 'Todos los canales (RD + Preventa)', value: 'all' as const },
    { label: 'Venta a bordo (Rutas Directas RD)', value: 'rd' as const },
    { label: 'Preventa en campo (Vecinales RV)', value: 'vecinal' as const },
  ];
  readonly canalFilter = signal<'all' | 'rd' | 'vecinal'>('all');

  // Sucursal origen
  private readonly catalog = signal<DetalleRouteCatalogItem[]>([]);
  readonly branchOptions = computed(() => [
    { label: 'Todas las sucursales', value: '' },
    ...[...new Map(this.catalog().map((r) => [r.warehouse_code, r.warehouse_name]))]
      .map(([value, label]) => ({ value, label })),
    { label: 'Sin sucursal asignada', value: 'unassigned' },
  ]);
  readonly storeFilter = signal<string>('');

  // Ruta individual
  readonly routeFilter = signal<string>('');
  readonly routeCatalog = computed(() => [
    { label: 'Todas las rutas', value: '' },
    ...this.catalog().filter((r) => {
      const channel = /^(?:\dV\d|VEC-)/.test(r.route_no) ? 'vecinal' : 'rd';
      return (!this.storeFilter() || r.warehouse_code === this.storeFilter())
        && (this.canalFilter() === 'all' || channel === this.canalFilter());
    }),
  ]);

  // Búsqueda en tablas
  readonly routeSearch = signal<string>('');
  readonly productSearch = signal<string>('');
  readonly clientSearch = signal<string>('');

  // Variable de tendencia diaria
  readonly chartMetricOptions = [
    { label: 'Venta $', value: 'revenue' as const },
    { label: 'Tickets', value: 'tickets' as const },
    // `[AUD-DAT.21]` Decia «Unidades» y graficaba `count(*)` de renglones. La fuente por rango
    // no tiene cantidad vendida, asi que la serie se rotula por lo que de verdad cuenta.
    { label: 'Renglones', value: 'lines' as const },
  ];
  readonly chartMetric = signal<'revenue' | 'tickets' | 'lines'>('revenue');

  // ── Estado de Datos ───────────────────────────────────────────────────
  readonly loading = signal<boolean>(true);
  readonly error = signal<string | null>(null);
  readonly catalogError = signal<string | null>(null);
  readonly report = signal<DetalleReport | null>(null);
  readonly topsLoading = signal<boolean>(false);
  readonly topsError = signal<string | null>(null);
  readonly tops = signal<SalesByRouteTops | null>(null);
  private reportRequest?: Subscription;
  private topsRequest?: Subscription;
  private readonly dailyDetails = viewChild<ElementRef<HTMLDetailsElement>>('dailyDetails');

  readonly metrics = computed<MetricStripItem[]>(() => {
    const report = this.report();
    if (!report) return [];
    const { revenue, tickets, avg_ticket, margin } = report.kpis;
    return [
      { label: 'Venta con impuestos', value: revenue.cur ?? '—', format: 'currency2', delta: revenue.delta_pct, drill: report.series.length ? 'daily' : undefined },
      { label: 'Tickets', value: tickets.cur ?? '—', format: 'number', delta: tickets.delta_pct, sub: 'Documentos de venta', drill: report.series.length ? 'daily' : undefined },
      { label: 'Ticket promedio', value: avg_ticket.cur ?? '—', format: 'currency2', delta: avg_ticket.delta_pct, sub: 'Con impuestos', drill: report.series.length ? 'daily' : undefined },
      { label: 'Margen con costo disponible', value: margin.cur ?? '—', format: 'currency2', delta: margin.delta_pct,
        sub: this.margenSub(report), drill: margin.cur === null ? undefined : 'routes' },
    ];
  });

  openMetric(key: string): void {
    if (key === 'routes') { this.setTab('rutas'); return; }
    const el = this.dailyDetails()?.nativeElement;
    if (el) {
      el.open = true;
      el.querySelector('summary')?.focus();
    }
  }

  // Días transcurridos
  readonly days = computed(() => {
    const f = this.from(), t = this.to();
    if (!f || !t) return 30;
    return Math.max(1, Math.round((Date.parse(`${t}T00:00:00Z`) - Date.parse(`${f}T00:00:00Z`)) / 86400000) + 1);
  });

  // Rutas filtradas para la tabla
  readonly filteredRoutes = computed<DetalleRouteRow[]>(() => {
    const rep = this.report();
    if (!rep) return [];
    return rep.by_route.filter((r) => coincideBusqueda(this.routeSearch(), r.route_code, r.name, r.warehouse_name));
  });

  // Top productos filtrados
  readonly filteredProducts = computed<DetalleTopProduct[]>(() => {
    return (this.tops()?.top_products ?? []).filter((p) => coincideBusqueda(this.productSearch(), p.sku, p.name));
  });

  // Clientes filtrados
  readonly filteredCustomers = computed<DetalleCustomerRow[]>(() => {
    return (this.tops()?.top_clients ?? []).filter((c) => coincideBusqueda(this.clientSearch(), c.code, c.name));
  });

  // ── Gráfico de Tendencia Diaria ──────────────────────────────────────
  readonly chartData = computed(() => {
    this.theme.isMonochrome();
    const rep = this.report();
    const m = this.chartMetric();
    if (!rep || !rep.series.length) return { labels: [], datasets: [] };

    const color = this.cssVar('--action', '#F05A28');
    const pick = (s: typeof rep.series[0]) => (m === 'revenue' ? s.revenue : m === 'tickets' ? s.tickets : s.lines);

    return {
      labels: rep.series.map((s) => s.label),
      datasets: [
        {
          label: m === 'revenue' ? 'Venta con impuestos' : m === 'tickets' ? 'Tickets' : 'Renglones',
          data: rep.series.map(pick),
          backgroundColor: `color-mix(in srgb, ${color} 70%, transparent)`,
          borderColor: color,
          borderWidth: 1.5,
          borderRadius: 4,
          hoverBackgroundColor: color,
        },
      ],
    };
  });

  readonly chartOptions = computed(() => {
    this.theme.isMonochrome();
    const m = this.chartMetric();
    const axis = this.cssVar('--text-muted', '#6B7280');
    const grid = this.cssVar('--border-color', 'rgba(0,0,0,.08)');
    const fmt = (v: number) =>
      m === 'revenue'
        ? '$' + Number(v).toLocaleString('es-MX', { maximumFractionDigits: 0 })
        : Number(v).toLocaleString('es-MX');

    return {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (ctx: any) => ` ${ctx.dataset.label}: ${fmt(ctx.raw)}`,
          },
        },
      },
      scales: {
        x: { ticks: { color: axis, maxRotation: 0, autoSkip: true }, grid: { display: false } },
        y: { ticks: { color: axis, callback: (v: number) => fmt(v) }, grid: { color: grid } },
      },
    };
  });

  ngOnInit(): void {
    this.applyPreset('30d');
    this.loadCatalog();
  }

  loadCatalog(): void {
    this.catalogError.set(null);
    this.detalleSvc
      .loadRoutesCatalog()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (routes) => this.catalog.set(routes),
        error: (err) => this.catalogError.set(motivoHttp(err, 'cargar las sucursales y rutas')),
      });
  }

  onPresetChange(p: PresetKey): void {
    this.applyPreset(p);
  }

  applyPreset(p: PresetKey): void {
    this.preset.set(p);
    if (p === 'custom') {
      if (this.customRange?.length === 2 && this.customRange[1]) this.applyCustom();
      return;
    }
    const r = this.computePresetDates(p);
    if (!r) return;
    this.from.set(r.from);
    this.to.set(r.to);
    this.loadData();
  }

  applyCustom(): void {
    const r = this.customRange;
    if (!r || r.length < 2 || !r[0] || !r[1]) return;
    this.from.set(iso(r[0]));
    this.to.set(iso(r[1]));
    this.loadData();
  }

  onFilterChange(): void {
    if (!this.routeCatalog().some((route) => route.value === this.routeFilter())) this.routeFilter.set('');
    this.loadData();
  }

  setTab(tab: DetalleTabId): void {
    this.activeTab.set(tab);
    // `[AUD-DAT.20]` Abrir «Productos» o «Clientes» es lo que dispara su consulta.
    this.ensureTops();
  }

  private queryParams(from = this.from(), to = this.to()) {
    const route = this.catalog().find((r) => r.value === this.routeFilter());
    return { from, to, canal: this.canalFilter(), warehouse_code: this.storeFilter() || route?.warehouse_code, route_code: route?.route_code };
  }

  loadData(): void {
    if (!this.from() || !this.to()) return;
    this.reportRequest?.unsubscribe();
    this.topsRequest?.unsubscribe();
    this.report.set(null);
    this.tops.set(null);
    this.topsError.set(null);
    this.topsLoading.set(false);
    this.error.set(null);
    this.loading.set(true);

    this.reportRequest = this.detalleSvc.getDetalleReport(this.queryParams())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (report) => {
          this.report.set(report);
          this.loading.set(false);
          this.ensureTops();
        },
        error: (err) => {
          this.error.set(motivoHttp(err, 'cargar el análisis'));
          this.loading.set(false);
        },
      });
  }

  ensureTops(): void {
    const tab = this.activeTab();
    const report = this.report();
    if ((tab !== 'productos' && tab !== 'clientes') || !report?.observed || !report.by_route.length
      || this.tops() || this.topsLoading()) return;

    this.topsError.set(null);
    this.topsLoading.set(true);
    this.topsRequest = this.detalleSvc.getTops(this.queryParams(report.observed.from, report.observed.to))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          this.tops.set(data);
          this.topsLoading.set(false);
        },
        error: (err) => {
          this.topsError.set(motivoHttp(err, 'cargar el listado'));
          this.topsLoading.set(false);
        },
      });
  }


  private computePresetDates(p: PresetKey): { from: string; to: string } | null {
    const now = new Date();
    const back = (n: number) => {
      const f = new Date(now);
      f.setDate(f.getDate() - (n - 1));
      return { from: iso(f), to: iso(now) };
    };
    switch (p) {
      case '7d':
        return back(7);
      case '30d':
        return back(30);
      case '90d':
        return back(90);
      case '180d':
        return back(180);
      case 'mes':
        return { from: iso(new Date(now.getFullYear(), now.getMonth(), 1)), to: iso(now) };
      case 'mes_prev':
        return {
          from: iso(new Date(now.getFullYear(), now.getMonth() - 1, 1)),
          to: iso(new Date(now.getFullYear(), now.getMonth(), 0)),
        };
      case 'anio':
        return { from: iso(new Date(now.getFullYear(), 0, 1)), to: iso(now) };
      default:
        return null;
    }
  }

  /**
   * `[AUD-DAT.19]` El rotulo del margen DECLARA por que no hay numero.
   *
   * ⛔ Decia «sin venta en el período», que es falso y ademas tranquilizador: con $13.4M de venta
   * en pantalla, el motivo nunca fue que no se vendiera. El margen falta porque **el costo no
   * esta en la fuente** — medido en prod el 2026-09-29, el costo solo existia en el 12.4 % de la
   * venta de ruta. Desde `[AUD-DAT.43]` la venta a bordo lo trae (estandar a la fecha de venta).
   *
   * Y cuando SI hay margen, no se publica «% de la venta»: se publica sobre la venta QUE TIENE
   * COSTO, con su cobertura al lado, para que nadie lo lea como si cubriera el total.
   */
  margenSub(r: DetalleReport): string {
    if (r.kpis.margin.cur === null) return 'Sin costo disponible';
    const coverage = this.numDec(r.coverage.cost_coverage_pct);
    /*
     * `[AUD-DAT.43]` La misma forma corta de antes (cabe en la tira), pero la clase de costo sale
     * de `cost_origins`: `includes_standard_cost` sólo marca el estándar vecinal, y la venta a bordo
     * sola habría dicho «registrado». El detalle por canal (a la fecha de venta / actual / Wincaja)
     * vive en la tarjeta de cada canal, a la que lleva este mismo margen. Sin el campo, el de antes.
     */
    const origins = r.coverage.cost_origins;
    if (!origins?.length) {
      return `Sin impuestos · costo ${r.coverage.includes_standard_cost ? 'estándar o registrado' : 'registrado'} en ${coverage}% de la venta`;
    }
    const clases = [
      origins.some((o) => o === 'del_dia' || o === 'hoy') ? 'estándar' : null,
      origins.includes('registrado') ? 'registrado' : null,
      origins.includes('otro') ? 'de otro origen' : null,
    ].filter((c): c is string => c !== null);
    const clase = clases.length > 1 ? `${clases.slice(0, -1).join(', ')} o ${clases[clases.length - 1]}` : clases[0];
    return `Sin impuestos · costo ${clase} en ${coverage}% de la venta`;
  }

  /** `[AUD-DAT.43]` De dónde salió el costo de un canal, en palabras; «—» si no tiene. */
  costoOrigen(origins: readonly CostOrigin[] | undefined): string {
    const parts = (origins ?? []).map((o) => COST_ORIGIN_LABEL[o]);
    if (!parts.length) return '—';
    return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} y ${parts[parts.length - 1]}`;
  }

  /** Un porcentaje con un decimal, o «—» si no se puede calcular. */
  pctDec(v: number | null): string {
    return v == null ? '—' : `${this.numDec(v)}%`;
  }


  goToRouteDetails(r: DetalleRouteRow): void {
    this.router.navigate(['/comercial/ventas-por-ruta'], {
      queryParams: { route: r.route_code, year: this.to().slice(0, 4), from: this.from(), to: this.to() },
    });
  }

  goToAudit(): void {
    this.router.navigate(['/dashboard/route-audit']);
  }

  private cssVar(name: string, fallback: string): string {
    if (typeof document === 'undefined') return fallback;
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  }

  money(v: number | null): string {
    return v == null ? '—' : v.toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });
  }

  moneyDec(v: number | null): string {
    return v == null ? '—' : v.toLocaleString('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  num(v: number | null): string {
    return v == null ? '—' : v.toLocaleString('es-MX');
  }

  numDec(v: number | null, dec = 1): string {
    return v == null ? '—' : v.toLocaleString('es-MX', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }

  quantity(units: number | null, unit: string | null): string {
    if (units === null || !unit) return '—';
    const labels: Record<string, string> = { PZA: 'pz', PAQ: 'paq', CJA: 'cj', CAJA: 'cj', KG: 'kg', BTO: 'bto', CUB: 'cub' };
    return `${this.num(units)} ${labels[unit] ?? unit}`;
  }
}
