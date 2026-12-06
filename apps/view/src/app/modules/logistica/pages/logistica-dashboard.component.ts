import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { DatePickerModule } from 'primeng/datepicker';
import { TooltipModule } from 'primeng/tooltip';
import { forkJoin } from 'rxjs';
import {
  AnalyticsOverview,
  FleetUtilizationRow,
  KpiCards,
  LogisticaService,
  PendingByRouteRow,
  ShipmentProfitabilityRow,
} from '../logistica.service';
import { MetricCardComponent, MetricChip } from '../../../shared/components/metric-card/metric-card.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { leerTablero, limitePedidos, sinCerrados, textoKepler } from './logistica-dashboard.logic';

/**
 * J.9.1 — Dashboard logística operacional.
 *
 * Migrado del repo `_imported/logistica/.../features/dashboard/`:
 * KPI cards (volumen, ingreso, costo, margen) + top embarques por rentabilidad
 * + utilización por unidad.
 *
 * `[FCO.R.1]` (2026-12-04) La Suite nunca ha cerrado un embarque, así que las cuatro tarjetas
 * publicaban $0 en la página de entrada de Logística. Ahora:
 *  - sin embarques cerrados, en lugar de las tarjetas se DECLARA que no hay cifra y se dice cuántos
 *    viajes registró Kepler en el mismo rango, con la liga a esos viajes;
 *  - con embarques cerrados, la tarjeta cuyo flete o gasto nadie capturó dice «sin capturar» en
 *    vez de $0, y la que lo trae en algunos dice en cuántos (chip);
 *  - el cambio contra un periodo previo vacío ya no se dibuja como «0 %»;
 *  - «Pedidos por embarcar» decía que 2,727 pedidos esperaban embarque: dice qué es la lista y lo
 *    que no sabe, y que el valor es con impuestos;
 *  - las tablas leen los campos que el backend manda (`actual_km`, `shipments_realized`,
 *    `gross_margin`) y sólo aparecen cuando hay embarques cerrados;
 *  - cargando, error y vacío se distinguen (`app-load-state`).
 */
@Component({
  selector: 'app-logistica-dashboard',
  standalone: true,
  imports: [
    CommonModule, FormsModule, RouterLink,
    ButtonModule, TableModule, DatePickerModule, TooltipModule,
    MetricCardComponent, LoadStateComponent,
  ],
  template: `
    <div class="surf-page logd">
      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <h1>Dashboard Operativo</h1>
          <p class="surf-page-sub">Margen, flete y costo de los embarques de la Suite entregados o cerrados en el periodo.</p>
        </div>
        <div class="filter-bar">
          <div class="filter-daterange" role="group" aria-label="Rango de fechas">
            <label class="filter-label" for="ld-from">Desde</label>
            <p-datepicker inputId="ld-from" [(ngModel)]="from" dateFormat="yy-mm-dd" placeholder="Desde" [showButtonBar]="true"></p-datepicker>
            <i class="pi pi-arrow-right filter-arrow" aria-hidden="true"></i>
            <label class="filter-label" for="ld-to">Hasta</label>
            <p-datepicker inputId="ld-to" [(ngModel)]="to" dateFormat="yy-mm-dd" placeholder="Hasta" [showButtonBar]="true"></p-datepicker>
          </div>
          <button pButton styleClass="btn-spin-hover" (click)="reload()" [loading]="loading()"><span class="p-button-icon p-button-icon-left pi pi-refresh" aria-hidden="true"></span><span class="p-button-label">Actualizar</span></button>
        </div>
      </header>

      <!-- [FCO.R.1] Sin embarques cerrados no hay cifra: se declara, nunca $0. -->
      <app-load-state
        [loading]="loading()" [error]="error()" [isEmpty]="!lectura()?.cerrados" [skeletonRows]="4"
        errorTitle="No se pudo leer el tablero de logística"
        emptyIcon="pi-truck" [emptyTitle]="vacio().titulo" [emptyHint]="vacio().pista"
        emptyCta="Ver los viajes de Kepler" emptyCtaIcon="pi pi-arrow-right"
        (retry)="reload()" (cta)="verViajesKepler()">
        @if (kpis(); as k) {
          @if (lectura(); as l) {
            <div class="surf-grid">
              <app-metric-card class="panel-col-6"
                label="Margen operativo" [large]="true" accent="var(--action)"
                [variant]="l.margen.medida ? 'sparkline' : 'plain'"
                [format]="l.margen.medida ? 'currency' : 'text'" valueText="Sin calcular"
                [value]="k.margin.value"
                [delta]="l.margen.medida ? k.margin.delta_pct : null"
                [series]="l.margen.medida ? k.margin.series : []"
                [chips]="chips().margen"
                [sub]="l.margen.medida ? ((k.margin.pct | number:'1.1-1') + '% margen bruto') : 'Falta flete o gasto capturado en los embarques cerrados'">
              </app-metric-card>
              <app-metric-card class="panel-col-3"
                label="Ingreso flete" accent="var(--chart-2)"
                [variant]="l.flete.medida ? 'sparkline' : 'plain'"
                [format]="l.flete.medida ? 'currency' : 'text'" valueText="Sin capturar"
                [value]="k.revenue.value"
                [delta]="l.flete.medida ? k.revenue.delta_pct : null"
                [series]="l.flete.medida ? k.revenue.series : []"
                [chips]="chips().flete"
                [sub]="l.flete.medida ? 'Flete cobrado' : 'Ningún embarque cerrado trae su flete'">
              </app-metric-card>
              <app-metric-card class="panel-col-3"
                label="Embarques cerrados" variant="bars" accent="var(--chart-6)"
                [value]="k.shipments.value" format="number"
                [delta]="k.shipments.delta_pct"
                [series]="k.shipments.series.slice(-10)"
                [sub]="(overview()?.shipments?.total_boxes || 0) + ' cajas'">
              </app-metric-card>
              <app-metric-card class="panel-col-12"
                label="Costo operativo" accent="var(--chart-3)"
                [variant]="l.gasto.medida ? 'sparkline' : 'plain'"
                [format]="l.gasto.medida ? 'currency' : 'text'" valueText="Sin capturar"
                [value]="k.cost.value"
                [series]="l.gasto.medida ? k.cost.series : []"
                [chips]="chips().gasto"
                [sub]="l.gasto.medida ? ((overview()?.cost?.per_km || 0 | currency:'MXN':'symbol-narrow':'1.2-2') + '/km · tendencia del periodo') : 'Ningún embarque cerrado trae su gasto'">
              </app-metric-card>
            </div>
            <p class="logd-kepler">
              <i class="pi pi-truck" aria-hidden="true"></i>
              <span>{{ kepler() }}</span>
              <a pButton [text]="true" size="small" routerLink="/logistica/shipments"><span class="p-button-label">Ver los viajes de Kepler</span><span class="p-button-icon p-button-icon-right pi pi-arrow-right" aria-hidden="true"></span></a>
            </p>
          }
        }
      </app-load-state>

      @if (!error()) {
        <!-- [FCO.R.1] Pedidos confirmados sin embarque EN LA SUITE: no es «por embarcar», y se dice. -->
        <section class="surf-panel">
          <div class="surf-panel-head logd-pipe-head">
            <h3><i class="pi pi-inbox" aria-hidden="true"></i> Pedidos confirmados sin embarque en la Suite</h3>
            @if (!loading()) {
              <div class="pipeline-totals">
                <div class="pt-block">
                  <span class="pt-label">Pedidos</span>
                  <span class="pt-value">{{ pipelineTotals().count | number }}</span>
                </div>
                <div class="pt-block">
                  <span class="pt-label">Valor con impuestos</span>
                  <span class="pt-value">{{ pipelineTotals().value | currency:'MXN':'symbol-narrow':'1.2-2' }}</span>
                </div>
              </div>
            }
          </div>
          @if (!loading() && limite(); as lim) {
            <p class="logd-limite"><i class="pi pi-info-circle" aria-hidden="true"></i> {{ lim }}</p>
          }
          <div class="surf-panel-body is-flush">
            <p-table [value]="pendingRows()" [loading]="loading()" styleClass="p-datatable-sm surf-table surf-table--sticky">
              <ng-template #header>
                <tr>
                  <th scope="col">Ruta</th>
                  <th scope="col" class="comm-num">Pedidos</th>
                  <th scope="col" class="comm-num">Confirmados</th>
                  <th scope="col" class="comm-num">Por aprobar</th>
                  <th scope="col" class="comm-num">Valor con impuestos</th>
                  <th scope="col">Más antiguo</th>
                  <th scope="col"><span class="sr-only">Acciones</span></th>
                </tr>
              </ng-template>
              <ng-template #body let-r>
                <tr>
                  <td>
                    @if (r.route_id) {
                      <strong>{{ r.route_name }}</strong>
                    }
                    @if (!r.route_id) {
                      <span class="comm-muted">{{ r.route_name }}</span>
                    }
                  </td>
                  <td class="comm-num is-strong">{{ r.orders_count | number }}</td>
                  <td class="comm-num">{{ r.orders_confirmed | number }}</td>
                  <td class="comm-num">
                    @if (r.orders_pending_approval > 0) {
                      <span class="comm-pill is-warn no-dot">
                        {{ r.orders_pending_approval }}
                      </span>
                    }
                    @if (r.orders_pending_approval === 0) {
                      <span class="comm-muted">0</span>
                    }
                  </td>
                  <td class="comm-num">{{ r.total_value | currency:'MXN':'symbol-narrow':'1.2-2' }}</td>
                  <td>
                    <span [pTooltip]="(r.oldest_order_at | date:'medium') || ''">
                      {{ ageOf(r.oldest_order_at) }}
                    </span>
                  </td>
                  <td class="comm-num">
                    @if (r.route_id) {
                      <a pButton size="small" [routerLink]="['/logistica/shipments']" [queryParams]="{ route_id: r.route_id }" pTooltip="Crear embarque para esta ruta"><span class="p-button-icon p-button-icon-left pi pi-plus" aria-hidden="true"></span><span class="p-button-label">Embarque</span></a>
                    }
                    @if (!r.route_id) {
                      <span class="comm-muted is-small">Asigna ruta al cliente</span>
                    }
                  </td>
                </tr>
              </ng-template>
              <ng-template #emptymessage>
                <tr><td colspan="7" class="comm-muted logd-empty">Ningún pedido confirmado sin embarque en la Suite.</td></tr>
              </ng-template>
            </p-table>
          </div>
        </section>
      }

      <!-- [FCO.R.1] Las dos tablas sólo cuando hay embarques cerrados: sin ellos, la declaración de arriba ya lo dice. -->
      @if (!loading() && !error() && (lectura()?.cerrados ?? 0) > 0) {
        <div class="surf-grid">
          <section class="surf-panel panel-col-6">
            <div class="surf-panel-head"><h3><i class="pi pi-chart-line" aria-hidden="true"></i> Top embarques por margen</h3></div>
            <div class="surf-panel-body is-flush">
              <p-table [value]="topShipments()" styleClass="p-datatable-sm surf-table surf-table--sticky">
                <ng-template #header>
                  <tr>
                    <th scope="col">Folio</th>
                    <th scope="col">Ruta</th>
                    <th scope="col" class="comm-num">Km</th>
                    <th scope="col" class="comm-num">Ingreso</th>
                    <th scope="col" class="comm-num">Costo</th>
                    <th scope="col" class="comm-num">Margen</th>
                  </tr>
                </ng-template>
                <ng-template #body let-r>
                  <tr>
                    <td><code class="comm-code">{{ r.folio }}</code></td>
                    <td>{{ r.route_name || '—' }}</td>
                    <td class="comm-num">{{ r.actual_km | number:'1.0-0' }}</td>
                    <td class="comm-num">
                      @if (r.revenue > 0) { {{ r.revenue | currency:'MXN':'symbol-narrow':'1.2-2' }} } @else { <span class="comm-muted">sin capturar</span> }
                    </td>
                    <td class="comm-num">
                      @if (r.cost > 0) { {{ r.cost | currency:'MXN':'symbol-narrow':'1.2-2' }} } @else { <span class="comm-muted">sin capturar</span> }
                    </td>
                    @if (r.revenue > 0 && r.cost > 0) {
                      <td class="comm-num" [class.pos]="r.margin >= 0" [class.neg]="r.margin < 0">
                        {{ r.margin | currency:'MXN':'symbol-narrow':'1.2-2' }}
                        <small class="comm-muted">({{ r.margin_pct | number:'1.1-1' }}%)</small>
                      </td>
                    } @else {
                      <td class="comm-num"><span class="comm-muted">sin calcular</span></td>
                    }
                  </tr>
                </ng-template>
                <ng-template #emptymessage>
                  <tr><td colspan="6" class="comm-muted logd-empty">Ningún embarque de la Suite se cerró en este periodo.</td></tr>
                </ng-template>
              </p-table>
            </div>
          </section>

          <section class="surf-panel panel-col-6">
            <div class="surf-panel-head"><h3><i class="pi pi-truck" aria-hidden="true"></i> Utilización por unidad</h3></div>
            <div class="surf-panel-body is-flush">
              <p-table [value]="fleetConEmbarques()" styleClass="p-datatable-sm surf-table surf-table--sticky">
                <ng-template #header>
                  <tr>
                    <th scope="col">Placa</th>
                    <th scope="col" class="comm-num">Embarques cerrados</th>
                    <th scope="col" class="comm-num">Km</th>
                    <th scope="col" class="comm-num">Ingreso</th>
                    <th scope="col" class="comm-num">Margen</th>
                  </tr>
                </ng-template>
                <ng-template #body let-v>
                  <tr>
                    <td><code class="comm-code">{{ v.plate }}</code></td>
                    <td class="comm-num">{{ v.shipments_realized }}</td>
                    <td class="comm-num">{{ v.total_km | number:'1.0-0' }}</td>
                    <td class="comm-num">
                      @if (v.total_revenue > 0) { {{ v.total_revenue | currency:'MXN':'symbol-narrow':'1.2-2' }} } @else { <span class="comm-muted">sin capturar</span> }
                    </td>
                    @if (v.total_revenue > 0 && v.total_cost > 0) {
                      <td class="comm-num" [class.pos]="v.gross_margin >= 0" [class.neg]="v.gross_margin < 0">
                        {{ v.gross_margin | currency:'MXN':'symbol-narrow':'1.2-2' }}
                      </td>
                    } @else {
                      <td class="comm-num"><span class="comm-muted">sin calcular</span></td>
                    }
                  </tr>
                </ng-template>
                <ng-template #emptymessage>
                  <tr><td colspan="5" class="comm-muted logd-empty">Ningún embarque cerrado en este periodo tiene unidad asignada.</td></tr>
                </ng-template>
              </p-table>
            </div>
          </section>
        </div>
      }
    </div>
    `,
  styles: [`
    :host { display:block; }

    /* ── FILTER BAR (rango de fechas + refresh) ── */
    .filter-bar { display:flex; gap:.5rem; align-items:flex-end; flex-wrap:wrap; }
    .filter-daterange {
      display:inline-flex;
      align-items:flex-end;
      gap:.5rem;
      padding: .5rem .75rem;
      background: var(--c-surface-1);
      border: 1px solid var(--c-divider);
      border-radius: 10px;
    }
    .filter-label {
      display: block;
      font-size: var(--fs-micro);
      font-weight: var(--fw-bold);
      text-transform: uppercase;
      letter-spacing: .08em;
      color: var(--c-text-2);
      margin-bottom: .25rem;
    }
    .filter-arrow {
      color: var(--c-text-3);
      font-size: .7rem;
      padding-bottom: .65rem;
    }

    /* Margen: dirección crítica (verde/rojo) en celda numérica. */
    .pos { color: var(--c-ok); font-weight: var(--fw-medium); }
    .neg { color: var(--c-bad); font-weight: var(--fw-medium); }

    /* [FCO.R.1] Dónde está la operación: los viajes de Kepler del mismo rango. */
    .logd-kepler {
      display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-2);
      margin: var(--sp-2) 0 0; font-size: var(--fs-sm); color: var(--c-text-2);
    }
    /* [FCO.R.1] Lo que la lista de pedidos no sabe, dicho arriba de la lista. */
    .logd-limite {
      display: flex; align-items: flex-start; gap: var(--sp-2);
      margin: 0; padding: var(--sp-2) var(--sp-3);
      font-size: var(--fs-sm); color: var(--c-text-2);
      border-bottom: 1px solid var(--c-divider);
    }
    .logd-limite .pi { margin-top: .15rem; }

    /* ── PIPELINE panel head (con totales a la derecha) ── */
    .logd-pipe-head { flex-wrap: wrap; }
    .pipeline-totals { display:flex; gap:1.5rem; }
    .pt-block { display:flex; flex-direction:column; align-items:flex-end; }
    .pt-label { font-size:var(--fs-micro); text-transform:uppercase; letter-spacing:.06em; color: var(--c-text-2); font-weight: var(--fw-bold); }
    .pt-value { font-size:var(--fs-h3); font-weight:var(--fw-bold); font-variant-numeric: tabular-nums; }

    .is-small { font-size: var(--fs-xs); }
    .logd-empty { padding: 1.5rem !important; text-align: center !important; }

    /* Micro-hover: el icono de Actualizar gira (Design Spell: Stripe/Supabase). */
    :host ::ng-deep .btn-spin-hover .p-button-icon { transition: transform .35s var(--ease-out, cubic-bezier(.23,1,.32,1)); }
    :host ::ng-deep .btn-spin-hover:not(:disabled):hover .p-button-icon { transform: rotate(180deg); }
    @media (prefers-reduced-motion: reduce) { :host ::ng-deep .btn-spin-hover .p-button-icon { transition:none; } }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LogisticaDashboardComponent {
  private readonly api = inject(LogisticaService);
  private readonly router = inject(Router);

  from: Date | null = (() => { const d = new Date(); d.setDate(d.getDate() - 30); return d; })();
  to: Date | null = new Date();

  readonly overview = signal<AnalyticsOverview | null>(null);
  readonly kpis = signal<KpiCards | null>(null);
  readonly topShipments = signal<ShipmentProfitabilityRow[]>([]);
  readonly fleetRows = signal<FleetUtilizationRow[]>([]);
  readonly pendingRows = signal<PendingByRouteRow[]>([]);
  readonly loading = signal(false);
  /** `[FCO.R.1]` Un error NO es un periodo vacío: se dice y se ofrece reintentar. */
  readonly error = signal<string | null>(null);

  /** `[FCO.R.1]` Qué cifra se publica, cuál se declara parcial y cuál no se calcula. */
  readonly lectura = computed(() => {
    const k = this.kpis();
    return k?.coverage ? leerTablero(k.coverage) : null;
  });

  readonly vacio = computed(() => {
    const k = this.kpis();
    return k ? sinCerrados(k.range, k.kepler_trips) : { titulo: '', pista: '' };
  });

  readonly kepler = computed(() => textoKepler(this.kpis()?.kepler_trips));

  /** Chip de cobertura por tarjeta: dice en cuántos embarques está la cifra cuando no está en todos. */
  readonly chips = computed(() => {
    const l = this.lectura();
    const chip = (t: string | null | undefined): MetricChip[] => (t ? [{ texto: t, tono: 'warn', icono: 'pi-exclamation-circle' }] : []);
    return { flete: chip(l?.flete.parcial), gasto: chip(l?.gasto.parcial), margen: chip(l?.margen.parcial) };
  });

  readonly limite = computed(() => limitePedidos(this.pendingRows()));

  /** Sólo las unidades con algún embarque cerrado: las demás no dicen nada de utilización. */
  readonly fleetConEmbarques = computed(() => this.fleetRows().filter((v) => v.shipments_realized > 0));

  readonly pipelineTotals = computed(() => {
    const rows = this.pendingRows();
    return {
      count: rows.reduce((acc, r) => acc + r.orders_count, 0),
      value: rows.reduce((acc, r) => acc + (Number(r.total_value) || 0), 0),
    };
  });

  /** Antigüedad humana del pedido más viejo de una ruta (para alertar colas frías). */
  ageOf(iso: string): string {
    if (!iso) return '—';
    const ms = Date.now() - new Date(iso).getTime();
    const days = Math.floor(ms / 86400000);
    if (days >= 1) return `${days}d`;
    const hours = Math.floor(ms / 3600000);
    if (hours >= 1) return `${hours}h`;
    const mins = Math.max(1, Math.floor(ms / 60000));
    return `${mins}m`;
  }

  constructor() {
    this.reload();
  }

  fmtDate(d: Date | null): string | undefined {
    if (!d) return undefined;
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  verViajesKepler(): void {
    this.router.navigate(['/logistica/shipments']);
  }

  reload(): void {
    this.loading.set(true);
    this.error.set(null);
    const f = this.fmtDate(this.from);
    const t = this.fmtDate(this.to);
    forkJoin({
      ov: this.api.analyticsOverview(f, t),
      kpis: this.api.analyticsKpiCards(f, t),
      top: this.api.shipmentProfitability({ from: f, to: t, limit: 10 }),
      fleet: this.api.fleetUtilization(f, t),
      // El pipeline (pedidos sin embarque) NO depende del rango — es el snapshot
      // actual de la cola operacional, así el operador siempre lo ve completo.
      pending: this.api.pendingByRoute(),
    }).subscribe({
      next: ({ ov, kpis, top, fleet, pending }) => {
        this.overview.set(ov);
        this.kpis.set(kpis);
        this.topShipments.set(top || []);
        this.fleetRows.set(fleet || []);
        this.pendingRows.set(pending || []);
        this.loading.set(false);
      },
      error: () => {
        this.loading.set(false);
        this.error.set('Revisa la conexión y vuelve a intentar. Ninguna cifra de esta pantalla se pudo leer.');
      },
    });
  }
}
