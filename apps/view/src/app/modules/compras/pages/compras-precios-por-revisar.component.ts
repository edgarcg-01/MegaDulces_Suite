import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Location } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { TableModule } from 'primeng/table';
import { filtrarPorBusqueda } from '@megadulces/ui-web';
import type { ProductPriceReviewItemDto, ProductPriceReviewListDto, ProductPriceReviewReason } from '@megadulces/contracts';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { SegmentedComponent, type SegOption } from '../../../shared/components/segmented/segmented.component';
import { AuthService } from '../../../core/services/auth.service';
import { Permission } from '../../../core/constants/permissions';
import { CambiosPrecioService } from '../cambios-precio.service';
import { ESTADO_TEXTO, fechaMx, haceCuanto, motivoDelCambio, pesos, sucursalesTexto, unidadTexto } from '../cambios-precio';
import { CatalogoMenuComponent } from './catalogo-menu.component';

type Filtro = 'todos' | ProductPriceReviewReason;
/** Las fichas se leen de Kepler cada pocos minutos: pasada media hora, algo se detuvo (igual que en Catálogo › Precios). */
const ATRASADO_SEG = 30 * 60;

/** Un renglón como se lee y como se ordena: los importes ya en número. */
interface Renglon extends ProductPriceReviewItemDto {
  que: string;
  detalle: string;
  precio: number | null;
  minimo: number | null;
  falta: number | null;
  venta: number;
  donde: string;
  enCamino: string | null;
}

/**
 * `[CPK.1.9.5]` — **Precios por revisar** (bandeja). Pregunta: «¿qué precio corrijo primero?». Ficha: FASE_CPK §4.19 y D27.
 *
 *  · Dos motivos en una sola lista: una unidad que sale más barata suelta que por la mayor, y un costo nuevo que dejó el precio sin
 *    terminar en .00 ni .50. De lo que más se vende a lo que menos.
 *  · «Corregir» abre la propuesta con el producto puesto. Con un cambio en camino, abre ése: dos a la vez no se puede.
 *  · Se lee de Kepler cada vez: lo corregido sale solo. Con una regla apagada o la lectura atrasada, lo dice; nunca «nada por revisar».
 */
@Component({
  selector: 'app-compras-precios-por-revisar',
  standalone: true,
  imports: [FormsModule, RouterLink, ButtonModule, InputTextModule, TableModule, FreshnessPillComponent, LoadStateComponent, MetricStripComponent, SegmentedComponent, CatalogoMenuComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="surf-page ppr">
      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <h1>Precios por revisar</h1>
          @if (!apagadas() && datos(); as d) {
            <p class="surf-page-sub">
              @if (d.read_at) { <app-freshness-pill measures="data" [since]="d.read_at" [staleAfterSec]="atrasadoSeg" label="precios de Kepler" /> }
              @else { <span id="ppr-sin-hora">No se sabe de cuándo son estos precios.</span> }
            </p>
          }
        </div>
        <div class="ppr-acciones">
          <a pButton routerLink="/compras/catalogo/cambios" class="p-button-text p-button-sm"><i class="pi pi-arrow-left" aria-hidden="true"></i><span class="p-button-label">Volver a cambios</span></a>
          <button pButton type="button" class="p-button-outlined p-button-sm" [loading]="exportando()" [disabled]="!filtrados().length" (click)="exportar()"><span class="p-button-label">Exportar Excel</span></button>
        </div>
      </header>

      <app-catalogo-menu />

      @if (datos() && !error()) {
        @if (datos()!.total) { <app-metric-strip [items]="kpis()" density="compact" [instant]="true" ariaLabel="Precios por revisar" /> }
        @for (a of avisos(); track a) { <p class="ppr-aviso"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ a }}</p> }
      }

      @if (datos()?.total) {
        <div class="ppr-barra">
          <app-segmented [options]="opciones()" [value]="filtro()" (valueChange)="filtrar($event)" ariaLabel="Qué revisar" />
          <input pInputText type="search" class="ppr-buscar" [ngModel]="q()" (ngModelChange)="buscar($event)" placeholder="Buscar SKU o producto"
                 aria-label="Buscar SKU o producto" autocomplete="off" enterkeyhint="search" />
          <span class="ppr-cuenta" aria-live="polite">{{ filtrados().length }} de {{ datos()!.total }}</span>
        </div>
      }

      <app-load-state class="dt-scope" [loading]="cargando()" [error]="error()" [isEmpty]="!!datos() && !datos()!.total" [skeletonRows]="8"
                      [emptyIcon]="apagadas() ? 'pi-minus-circle' : 'pi-check-circle'" [emptyTitle]="apagadas() ? 'La revisión de precios está apagada' : 'Nada por revisar'" (retry)="cargar()">
        <p-table [value]="filtrados()" dataKey="product_code" class="dt-stack surf-table surf-table--plain surf-table--sticky" size="small" [rowHover]="true"
                 [paginator]="filtrados().length > porPagina" [rows]="porPagina" [tableStyle]="{ 'min-width': '48rem' }" sortField="venta" [sortOrder]="-1">
          <ng-template #header>
            <tr>
              <th pSortableColumn="description">Producto <p-sort-icon field="description" /></th>
              <th pSortableColumn="que">Qué revisar <p-sort-icon field="que" /></th>
              <th class="comm-num" pSortableColumn="precio">Hoy, con impuestos <p-sort-icon field="precio" /></th>
              <th class="comm-num" pSortableColumn="minimo">Debe costar al menos, con impuestos <p-sort-icon field="minimo" /></th>
              <th pSortableColumn="donde">Dónde <p-sort-icon field="donde" /></th>
              <th class="comm-num" pSortableColumn="venta">Venta de 30 días, con impuestos <p-sort-icon field="venta" /></th>
              <th><span class="sr-only">Acción</span></th>
            </tr>
          </ng-template>
          <ng-template #body let-r>
            <tr>
              <td role="cell" data-label="Producto"><div class="ppr-celda"><span>{{ r.description || 'Sin descripción' }}</span><span class="ppr-sub">SKU {{ r.product_code }}</span></div></td>
              <td role="cell" data-label="Qué revisar"><div class="ppr-celda"><span>{{ r.que }}</span><span class="ppr-sub">{{ r.detalle }}</span></div></td>
              <td role="cell" data-label="Hoy, con impuestos" class="comm-num">{{ pesos(r.price) }}</td>
              <td role="cell" data-label="Debe costar al menos, con impuestos" class="comm-num">
                <div class="ppr-celda"><span class="ppr-fuerte">{{ pesos(r.minimum) }}</span>@if (r.falta != null) { <span class="ppr-sub">{{ pesos('' + r.falta) }} más</span> }</div>
              </td>
              <td role="cell" data-label="Dónde">{{ r.donde }}</td>
              <td role="cell" data-label="Venta de 30 días, con impuestos" class="comm-num">{{ pesos(r.sales_30d) }}</td>
              <td role="cell" data-label="" class="ppr-accion">
                @if (r.active_change; as c) {
                  <a pButton class="p-button-text p-button-sm" routerLink="/compras/catalogo/cambios" [queryParams]="{ estado: c.status, cambio: c.id }"
                     [attr.aria-label]="'Ver el cambio ' + c.folio + ' de ' + (r.description || r.product_code)"><span class="p-button-label">{{ r.enCamino }}</span></a>
                } @else if (puedeProponer()) {
                  <a pButton class="p-button-outlined p-button-sm" routerLink="/compras/catalogo/cambios/nuevo" [queryParams]="{ sku: r.product_code, cambia: 'precio', sugerir: 1 }"
                     [attr.aria-label]="'Corregir ' + (r.description || r.product_code)"><span class="p-button-label">Corregir</span></a>
                }
              </td>
            </tr>
          </ng-template>
          <ng-template #footer>
            <tr class="dt-total"><td colspan="5">Venta de {{ filtrados().length }} {{ filtrados().length === 1 ? 'producto' : 'productos' }}</td><td class="comm-num ppr-fuerte">{{ pesos('' + ventaTotal()) }}</td><td></td></tr>
          </ng-template>
          <ng-template #emptymessage><tr><td colspan="7" class="ppr-sub">Ningún producto con ese filtro.</td></tr></ng-template>
        </p-table>
      </app-load-state>
    </div>
  `,
  styles: [`
    :host { display: block; }
    .ppr-acciones { display: flex; flex-wrap: wrap; gap: var(--sp-2); align-items: center; }
    .ppr .surf-page-head { flex-wrap: wrap; }
    .ppr .surf-page-head-text { flex: 1 1 16rem; }
    .ppr-barra { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3); margin: var(--sp-3) 0; }
    .ppr-buscar { flex: 1 1 16rem; min-width: 0; }
    .ppr-cuenta, .ppr-sub { color: var(--text-muted); font-size: var(--fs-sm); font-variant-numeric: tabular-nums; }
    .ppr-celda { display: flex; flex-direction: column; gap: 2px; }
    .ppr-fuerte { font-weight: 600; }
    .ppr-aviso { margin: var(--sp-2) 0 0; font-size: var(--fs-sm); }
    .ppr-aviso .pi { color: var(--warn-fg); }
    .ppr .comm-num, .ppr-accion { text-align: right; }
    .ppr-accion { white-space: nowrap; }
    @media (pointer: coarse) { .ppr-accion a, .ppr-acciones a, .ppr-acciones button { min-height: var(--tap-min); } }
  `],
})
export class ComprasPreciosPorRevisarComponent implements OnInit {
  private readonly svc = inject(CambiosPrecioService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly destroyRef = inject(DestroyRef);

  readonly pesos = pesos;
  readonly atrasadoSeg = ATRASADO_SEG;
  readonly porPagina = 50;

  readonly datos = signal<ProductPriceReviewListDto | null>(null);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly exportando = signal(false);
  readonly filtro = signal<Filtro>('todos');
  readonly q = signal('');

  readonly puedeProponer = computed(() => this.auth.user()?.permissions?.[Permission.COMMERCIAL_PRICE_CHANGE_PROPONER] === true);

  readonly renglones = computed<Renglon[]>(() => (this.datos()?.items ?? []).map((i) => this.renglon(i, this.datos()?.servers_total ?? 0)));
  readonly filtrados = computed(() => {
    const f = this.filtro();
    return filtrarPorBusqueda(f === 'todos' ? this.renglones() : this.renglones().filter((r) => r.reasons.includes(f)), this.q(), (r) => [r.product_code, r.description]);
  });
  /** En centavos: la suma de lo que se ve, todas las páginas. */
  readonly ventaTotal = computed(() => this.filtrados().reduce((s, r) => s + Math.round(r.venta * 100), 0) / 100);

  readonly opciones = computed<SegOption[]>(() => {
    const d = this.datos();
    return [
      { label: 'Todos', value: 'todos', count: d?.total },
      { label: 'Conviene suelto', value: 'unit_gap', count: d?.by_reason.unit_gap },
      { label: 'Costo nuevo', value: 'new_cost', count: d?.by_reason.new_cost },
    ];
  });
  readonly kpis = computed<MetricStripItem[]>(() => {
    const d = this.datos(), enCamino = d?.items.filter((i) => i.active_change).length ?? 0;
    return [{ label: 'Por revisar', value: (d?.total ?? 0) - enCamino, format: 'number', ...(enCamino ? { sub: `${enCamino} más con un cambio en camino` } : {}) }];
  });

  readonly apagadas = computed(() => { const d = this.datos(); return !!d && d.min_unit_gap_pct == null && !d.rounding_on; });
  /** Lo que la lista NO está mirando: sin esto, una lista corta se lee como que todo está bien. */
  readonly avisos = computed(() => {
    const d = this.datos();
    if (!d) return [];
    const t: string[] = [];
    if (!this.apagadas() && d.min_unit_gap_pct == null) t.push('Falta encender el mínimo entre unidades: no se revisa si algo sale más barato suelto.');
    if (!this.apagadas() && !d.rounding_on) t.push('Falta encender el redondeo: no se revisan los precios con costo nuevo.');
    if (d.read_at && Date.now() - Date.parse(d.read_at) > ATRASADO_SEG * 1000) t.push('Los precios están atrasados: lo que ya corregiste en Kepler puede seguir aquí.');
    if (d.total > d.items.length) t.push(`Se ven los ${d.items.length} que más se venden de ${d.total}: el buscador mira sólo ésos.`);
    return t;
  });

  ngOnInit(): void {
    const qp = this.route.snapshot.queryParamMap, f = qp.get('motivo');
    if (f === 'unit_gap' || f === 'new_cost') this.filtro.set(f);
    this.q.set(qp.get('q') ?? '');
    this.cargar();
  }

  cargar(): void {
    this.cargando.set(true);
    this.error.set(null);
    this.svc.porRevisar().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => { this.datos.set(d); this.cargando.set(false); },
      error: (e) => { this.error.set(motivoDelCambio(e, 'ver los precios por revisar')); this.cargando.set(false); },
    });
  }

  filtrar(v: string): void { this.filtro.set(v as Filtro); this.guardarEnDireccion(); }
  buscar(v: string): void { this.q.set(v); this.guardarEnDireccion(); }

  async exportar(): Promise<void> {
    if (this.exportando()) return;
    this.exportando.set(true);
    try {
      const { exportXlsx } = await import('../../../shared/export/xlsx-export');
      await exportXlsx('precios-por-revisar.xlsx', [{
        name: 'Precios por revisar', subtitle: `Precios y venta con impuestos · leídos de Kepler: ${fechaMx(this.datos()?.read_at)}`, rows: this.filtrados(),
        cols: [
          { header: 'SKU', get: (r: Renglon) => r.product_code }, { header: 'Producto', get: (r: Renglon) => r.description, width: 40 },
          { header: 'Qué revisar', get: (r: Renglon) => r.que, width: 24 }, { header: 'Detalle', get: (r: Renglon) => r.detalle, width: 40 },
          { header: 'Hoy', get: (r: Renglon) => r.precio, type: 'money' }, { header: 'Debe costar al menos', get: (r: Renglon) => r.minimum, type: 'money' },
          { header: 'Dónde', get: (r: Renglon) => r.donde, width: 30 }, { header: 'Venta de 30 días', get: (r: Renglon) => r.venta, type: 'money', total: true },
          { header: 'Cambio en camino', get: (r: Renglon) => r.active_change?.folio ?? '' },
        ],
      }]);
    } finally { this.exportando.set(false); }
  }

  private renglon(i: ProductPriceReviewItemDto, red: number): Renglon {
    const enCamino = i.active_change ? `${ESTADO_TEXTO[i.active_change.status]}: ${i.active_change.folio}` : null;
    const u = unidadTexto(i.unit), precio = i.price == null ? null : Number(i.price);
    const costo = i.reasons.includes('new_cost') ? `El costo cambió ${haceCuanto(i.cost_seen_at)} y el precio ya no termina en .00 o .50` : null;
    if (!i.reasons.includes('unit_gap')) return { ...i, enCamino, que: 'Costo nuevo', detalle: costo ?? '', precio, minimo: null, falta: null, venta: Number(i.sales_30d), donde: `Las ${red}` };
    const otros = i.prices_below - 1, pct = Number(this.datos()?.min_unit_gap_pct ?? 0), mas = pct ? `; debe costar ${pct} % más` : '';
    return {
      ...i, enCamino, precio, minimo: Number(i.minimum), venta: Number(i.sales_30d), falta: Math.round((Number(i.minimum) - Number(i.price)) * 100) / 100,
      que: u.charAt(0).toUpperCase() + u.slice(1) + (i.from ? ` desde ${i.from}` : ''),
      detalle: [`Por ${unidadTexto(i.larger_unit)} sale a ${pesos(i.price_by_larger)}${mas}`, otros ? `${otros} ${otros === 1 ? 'precio más' : 'precios más'} igual` : null, costo].filter(Boolean).join(' · '),
      donde: sucursalesTexto(i.servers, red),
    };
  }

  private guardarEnDireccion(): void {
    const params: Record<string, string> = {};
    if (this.filtro() !== 'todos') params['motivo'] = this.filtro();
    if (this.q().trim()) params['q'] = this.q().trim();
    this.location.replaceState(this.router.createUrlTree([], { relativeTo: this.route, queryParams: params }).toString());
  }
}
