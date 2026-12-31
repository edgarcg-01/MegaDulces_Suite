import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { SelectModule } from 'primeng/select';
import { TagModule } from 'primeng/tag';
import { InputTextModule } from 'primeng/inputtext';
import {
  DeliveryGuide,
  Driver,
  GuideStatus,
  LogisticaService,
} from '../logistica.service';
import { MetricCardComponent } from '../../../shared/components/metric-card/metric-card.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import {
  ETIQUETA_ESTADO,
  EstadoChoferes,
  etiquetaPersona,
  filasDeGuias,
  filtrarGuias,
  pieDeComisiones,
  resumenDeGuias,
} from './logistica-guides.logic';

type Severity = 'success' | 'info' | 'warn' | 'danger' | 'secondary' | 'contrast';

/**
 * J.9.3 — Guides page dedicada. Vista global de todas las guías de entrega (vs solo dentro del
 * shipment-detail). KPIs por estado, filtros por chofer/estado, drill-down al embarque.
 *
 * FCO.R.2 (2026-12-04) — los montos se SUMAN como número (antes se pegaban como texto y el formato
 * de moneda tronaba); una guía incompleta dice «sin calcular», no $0.00; el buscador sí filtra
 * (leía un campo que ninguna señal vigilaba) y busca también por nombre; los nombres de la
 * tripulación se recalculan cuando llegan los choferes; cargando, error y vacío se distinguen.
 *
 * `[EMB.MAS-AYUDANTES]` La columna Ayudantes lleva a todos (hasta seis, en orden), la comisión suma la de
 * cada uno, y el buscador y el filtro por persona también los encuentran.
 */
@Component({
  selector: 'app-logistica-guides',
  standalone: true,
  imports: [
    CommonModule, FormsModule, RouterLink,
    ButtonModule, TableModule, SelectModule, TagModule, InputTextModule,
    MetricCardComponent, LoadStateComponent,
  ],
  template: `
    <div class="surf-page logg">
      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <h1>Guías de entrega</h1>
          <p class="surf-page-sub">Todas las guías de entrega. Para crear una, abre su embarque.</p>
        </div>
      </header>

      <app-load-state
        [loading]="loading()"
        [error]="error()"
        [isEmpty]="!guias().length"
        errorTitle="No se pudieron leer las guías"
        emptyIcon="pi-file-edit"
        emptyTitle="Todavía no hay guías de entrega"
        emptyHint="Una guía nace en su embarque: ábrelo y agrégala desde ahí."
        emptyCta="Ver embarques"
        emptyCtaIcon="pi pi-truck"
        (retry)="reload()"
        (cta)="verEmbarques()">

        <div class="surf-grid">
          <app-metric-card class="panel-col-6" [large]="true"
            label="Total guías" [value]="resumen().total" format="number"
            accent="var(--chart-2)" sub="guías de entrega registradas"></app-metric-card>
          <app-metric-card class="panel-col-3"
            label="Pendientes" [value]="resumen().pendientes" format="number" accent="var(--warn-fg)"></app-metric-card>
          <app-metric-card class="panel-col-3"
            label="En ruta" [value]="resumen().en_ruta" format="number" accent="var(--action)"></app-metric-card>
          <app-metric-card class="panel-col-6"
            label="Entregadas" variant="gauge"
            [value]="resumen().entregadas" [gaugeMax]="resumen().total || 1"
            accent="var(--ok-fg)" [sub]="resumen().entregadas + ' de ' + resumen().total"></app-metric-card>
          <app-metric-card class="panel-col-6"
            label="Comisiones de las guías completas"
            [format]="resumen().comisiones === null ? 'text' : 'currency'"
            [value]="resumen().comisiones ?? 0" valueText="Sin calcular"
            [sub]="pieComisiones()" accent="var(--chart-6)"></app-metric-card>
        </div>

        <div class="filter-row">
          <input pInputText type="search" [ngModel]="busqueda()" (ngModelChange)="busqueda.set($event)"
            placeholder="Buscar guía o persona" aria-label="Buscar por guía, chofer o ayudante"
            inputmode="search" enterkeyhint="search" autocapitalize="none" autocorrect="off" spellcheck="false" />
          <p-select [ngModel]="estado()" (ngModelChange)="estado.set($event)" [options]="statusOptions"
            optionLabel="label" optionValue="value" placeholder="Estado" [showClear]="true"
            ariaLabel="Filtrar por estado" styleClass="filter-select"></p-select>
          <p-select [ngModel]="persona()" (ngModelChange)="persona.set($event)" [options]="driverOptions()"
            optionLabel="full_name" optionValue="id" placeholder="Chofer o ayudante" [showClear]="true"
            ariaLabel="Filtrar por chofer o ayudante" styleClass="filter-select"></p-select>
          <span class="muted small" aria-live="polite">{{ filtradas().length }} de {{ guias().length }} guías</span>
        </div>
        @if (choferes() === 'error') {
          <p class="logg-aviso" role="status">
            No se pudieron leer los nombres de la tripulación: donde la guía sí tiene a alguien dice «sin nombre», y la
            búsqueda por nombre no encuentra a nadie.
            <button pButton type="button" size="small" [text]="true" (click)="cargarChoferes()"><span class="p-button-icon p-button-icon-left pi pi-refresh" aria-hidden="true"></span><span class="p-button-label">Reintentar</span></button>
          </p>
        }

        <section class="surf-panel">
          <div class="surf-panel-body is-flush">
            <p-table [value]="filtradas()" styleClass="surf-table surf-table--sticky surf-table--frozen-first" [paginator]="true" [rows]="25" [rowsPerPageOptions]="[25, 50, 100, 200]">
              <ng-template #header>
                <tr>
                  <th scope="col">Número</th>
                  <th scope="col">Embarque</th>
                  <th scope="col">Chofer</th>
                  <th scope="col">Ayudantes</th>
                  <th scope="col" class="num">Comisión</th>
                  <th scope="col" class="num">Viáticos</th>
                  <th scope="col">Estado</th>
                  <th scope="col"><span class="sr-only">Acciones</span></th>
                </tr>
              </ng-template>
              <ng-template #body let-g>
                <tr>
                  <td>
                    <code class="comm-code">{{ g.number }}</code>
                    @if (g.incompleta) { <span class="comm-pill is-warn logg-incompleta">Incompleta</span> }
                  </td>
                  <td>
                    <a [routerLink]="['/logistica/shipments', g.shipment_id]" class="link" [attr.aria-label]="'Abrir el embarque de ' + g.number"><i class="pi pi-external-link" aria-hidden="true"></i></a>
                  </td>
                  <td>{{ quien(g.driver_id, g.driver_name) }}</td>
                  <!-- [EMB.MAS-AYUDANTES] Todos los ayudantes, en orden: 1, 2 y del 3 al 6. -->
                  <td class="helpers">
                    @for (a of g.ayudantes; track $index; let primero = $first) {
                      <span>{{ primero ? '' : ' · ' }}{{ quien(a.driver_id, a.name) }}</span>
                    } @empty {
                      <span class="muted">—</span>
                    }
                  </td>
                  <td class="num">
                    @if (g.comision === null) { <span class="muted">sin calcular</span> }
                    @else { {{ g.comision | currency:'MXN':'symbol-narrow':'1.2-2' }} }
                  </td>
                  <td class="num">
                    @if (g.viaticos === null) { <span class="muted">sin calcular</span> }
                    @else { {{ g.viaticos | currency:'MXN':'symbol-narrow':'1.2-2' }} }
                  </td>
                  <td><p-tag [severity]="severityStatus(g.status)" [value]="etiqueta(g.status)"></p-tag></td>
                  <td class="actions">
                    <a pButton size="small" severity="secondary" [text]="true" [routerLink]="['/logistica/shipments', g.shipment_id]" [attr.aria-label]="'Ver el embarque de ' + g.number"><span class="p-button-icon p-button-icon-left pi pi-eye" aria-hidden="true"></span></a>
                  </td>
                </tr>
              </ng-template>
              <ng-template #emptymessage>
                <tr>
                  <td colspan="8">
                    <div class="comm-empty">
                      <i class="pi pi-inbox comm-empty-icon" aria-hidden="true"></i>
                      <span>Ninguna guía coincide con la búsqueda o el filtro.</span>
                    </div>
                  </td>
                </tr>
              </ng-template>
            </p-table>
          </div>
        </section>
      </app-load-state>
    </div>
  `,
  styles: [`
    :host { display:block; }
    .muted { color: var(--c-text-2); font-size: var(--fs-sm); }
    .small { font-size: var(--fs-xs); }

    .filter-row { display:flex; gap:.75rem; align-items:center; flex-wrap:wrap; }
    .filter-row input { min-width: 240px; max-width: 100%; }
    :host ::ng-deep .filter-select { min-width: 180px; }

    .num { text-align:right; font-variant-numeric: tabular-nums; font-family: var(--font-mono); }
    /* «sin calcular» es una palabra, no una cifra: va en la letra del texto. */
    .num .muted { font-family: var(--font-body); }
    .helpers { font-size: var(--fs-sm); }
    .actions { display:flex; gap:.25rem; justify-content:flex-end; }
    .link { color: var(--action); }
    .logg-incompleta { margin-left: .375rem; }
    /* La primera columna va fija: en angosto la píldora baja debajo del folio para no comerse la pantalla. */
    @media (max-width: 47.5rem) { .logg-incompleta { display: block; width: max-content; margin: .25rem 0 0; } }
    .logg-aviso { margin: 0; color: var(--c-text-2); font-size: var(--fs-sm); display:flex; align-items:center; gap:.5rem; flex-wrap:wrap; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LogisticaGuidesComponent {
  private readonly api = inject(LogisticaService);
  private readonly router = inject(Router);

  private readonly crudas = signal<DeliveryGuide[]>([]);
  readonly drivers = signal<Driver[]>([]);
  readonly choferes = signal<EstadoChoferes>('cargando');
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  readonly busqueda = signal('');
  readonly estado = signal<GuideStatus | null>(null);
  readonly persona = signal<string | null>(null);

  readonly statusOptions: { label: string; value: GuideStatus }[] = (
    Object.keys(ETIQUETA_ESTADO) as GuideStatus[]
  ).map((value) => ({ label: ETIQUETA_ESTADO[value], value }));

  readonly driverOptions = computed(() => this.drivers().filter((d) => d.active));

  /** Las guías con su tripulación y sus montos; se recalcula cuando llegan los choferes. */
  readonly guias = computed(() => filasDeGuias(this.crudas(), this.drivers()));
  readonly resumen = computed(() => resumenDeGuias(this.guias()));
  readonly pieComisiones = computed(() => pieDeComisiones(this.resumen()));
  readonly filtradas = computed(() =>
    filtrarGuias(this.guias(), { q: this.busqueda(), estado: this.estado(), persona: this.persona() }),
  );

  constructor() {
    this.cargarChoferes();
    this.reload();
  }

  cargarChoferes(): void {
    this.choferes.set('cargando');
    this.api.listDrivers().subscribe({
      next: (d) => { this.drivers.set(d || []); this.choferes.set('listos'); },
      error: () => { this.drivers.set([]); this.choferes.set('error'); },
    });
  }

  quien(id: string | null | undefined, nombre: string | null): string {
    return etiquetaPersona(id, nombre, this.choferes());
  }

  reload(): void {
    this.loading.set(true);
    this.error.set(null);
    this.api.listGuides().subscribe({
      next: (list) => {
        this.crudas.set(list || []);
        this.loading.set(false);
      },
      error: () => {
        this.crudas.set([]);
        this.loading.set(false);
        this.error.set('Revisa la conexión y vuelve a intentar. Ninguna cifra de esta pantalla se pudo leer.');
      },
    });
  }

  verEmbarques(): void {
    this.router.navigate(['/logistica/shipments']);
  }

  etiqueta(s: GuideStatus): string {
    return ETIQUETA_ESTADO[s] ?? s;
  }

  severityStatus(s: GuideStatus): Severity {
    if (s === 'pendiente') return 'info';
    if (s === 'en_ruta') return 'warn';
    if (s === 'entregada') return 'success';
    return 'danger';
  }
}
