import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { MultiSelectModule } from 'primeng/multiselect';
import { CheckboxModule } from 'primeng/checkbox';
import { DatePickerModule } from 'primeng/datepicker';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { InputTextModule } from 'primeng/inputtext';
import { ToastModule } from 'primeng/toast';
import { PaginatorModule, PaginatorState } from 'primeng/paginator';
import { MessageService } from 'primeng/api';
import {
  ComercialService,
  SellOutBrandRow,
  SellOutCell,
  SellOutExtra,
  SellOutParams,
  SellOutRow,
  SellOutReport,
  SellOutView,
  SellOutWarehouseRow,
  SellOutTreeGroup,
  SelloutTargetsReport,
  SelloutTargetRow,
} from '../comercial.service';
import { PageTabsComponent } from '../../../shared/components/page-tabs/page-tabs.component';
import { MetricStripComponent, MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { SegmentedComponent } from '../../../shared/components/segmented/segmented.component';
import { ProductSearchComponent, ProductHit } from '../components/product-search.component';
import { REPORTES_GENERALES_TABS } from '../reports-tabs';

type PeriodMode = 'month' | 'quarter' | 'year' | 'range';
type Measure = 'cajas' | 'monto' | 'ambas';
/** Entrada por pregunta (B): cada trabajo fija reportMode + agrupado por default. */
type SellOutJob = 'sucursales' | 'canales' | 'vendedores' | 'objetivo';

/**
 * ⚠️ [VSO.1] RESPALDO, no fuente. El vocabulario de canal lo declara
 * `analytics.sellout_channel_map` y llega por `GET sell-out/channels`; estas listas sólo cubren el
 * primer pintado y un backend viejo.
 *
 * Por qué dejaron de ser la fuente: tenían CUATRO canales y el universo publica SEIS. Medido en
 * prod el 2026-09-28, `mayoreo` (el telemarketing Kepler, U-D-8 — $21,373,739 en 90 días) y
 * `contado_nf` ($381,787) no tenían casilla, y "Mayoreo" mandaba `credito`, que del lado Kepler ya
 * no existe: el filtro traía sólo la mitad Wincaja del mismo canal.
 */
const CHANNEL_OPTS = [
  { label: 'Mostrador', value: 'mostrador' },
  { label: 'Vecinal', value: 'preventa' },
  { label: 'Ruta', value: 'ruta' },
  { label: 'Mayoreo', value: 'mayoreo' },
  { label: 'Otro', value: 'otro' },
];

/** Canales seleccionables en el filtro Canal (respaldo del de arriba, sin `otro`). */
const CHANNEL_SEL_OPTS = [
  { label: 'Mostrador', value: 'mostrador' },
  { label: 'Ruta', value: 'ruta' },
  { label: 'Vecinal', value: 'preventa' },
  { label: 'Mayoreo', value: 'mayoreo' },
];

/** RS — Generador de reportes Sell-Out por empresa (marca/proveedor). */
@Component({
  selector: 'app-comercial-sell-out',
  standalone: true,
  imports: [
    CommonModule, RouterLink, FormsModule, ButtonModule, SelectModule, MultiSelectModule, CheckboxModule,
    DatePickerModule, ToggleSwitchModule, InputTextModule, ToastModule, PaginatorModule,
    PageTabsComponent, SegmentedComponent, ProductSearchComponent, MetricStripComponent,
  ],
  providers: [MessageService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="surf-page in">
      <p-toast></p-toast>
      <!-- [MKT.69] En la casa de MKT (/mkt/sell-out) no va la barra de «Reportes de venta» de Comercial. -->
      @if (!enMkt) { <app-page-tabs [tabs]="reportTabs" /> }

      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <h1>Sell-Out por empresa</h1>
          <p class="surf-page-sub">Venta real consolidada (Kepler + Wincaja) por producto y sucursal · exporta XLSX / PDF</p>
        </div>
        <button type="button" class="so-about-btn" [class.is-open]="aboutOpen()"
                [attr.aria-expanded]="aboutOpen()" (click)="aboutOpen.set(!aboutOpen())">
          <i class="pi pi-info-circle"></i><span>¿Qué filtra cada filtro?</span>
        </button>
      </header>

      <!-- About: qué filtra cada control (plegable) -->
      @if (aboutOpen()) {
        <div class="so-about card-premium card-flat">
          <p class="so-about-lead">
            Todos los filtros y la tabla derivan del <strong>mismo universo</strong> de venta,
            acotado al periodo que elijas — lo que aparece en un filtro es exactamente lo que suma
            en la matriz (sin doble conteo entre Kepler y Wincaja).
          </p>
          <dl class="so-about-list">
            <div><dt>¿Qué quieres ver?</dt><dd>El punto de partida. <b>Sucursales</b> = una columna por plaza para compararlas; <b>Canales</b> = abre las columnas por canal (Mostrador, Ruta, Vecinal, Mayoreo); <b>Vendedores</b> = por persona y ruta (p.ej. la vecinal de PH en Candy y Rafael); <b>vs Objetivo</b> = avance contra la meta del mes. No esconde filtros: sólo reencuadra.</dd></div>
            <div><dt>Periodo</dt><dd>El rango de fechas (mes, trimestre, año o rango libre). Meses cerrados salen del consolidado nocturno; el mes en curso, en vivo.</dd></div>
            <div><dt>Empresa</dt><dd>Marca / proveedor. Deja las filas de sus productos. Vacío = todas las empresas.</dd></div>
            <div><dt>Sucursal · Canal</dt><dd>Acota a una o varias plazas y canales. Vacío = todos. También puedes hacer <b>clic en el encabezado de una columna</b> del cuadro para acotar a esa sucursal.</dd></div>
            <div><dt>Vendedor</dt><dd>En «Vendedores»: acota a uno o varios vendedores por nombre.</dd></div>
            <div><dt>Buscar SKU</dt><dd>Acota a un producto por SKU o descripción, en todas las empresas a la vez.</dd></div>
            <div><dt>Avanzado</dt><dd>Cruce fino canal × almacén (o vendedor) en árbol. Al usarlo, gana sobre los filtros Sucursal/Canal.</dd></div>
            <div><dt>Filtros activos</dt><dd>Cada filtro vigente aparece como una etiqueta removible — venga del dropdown, del trabajo o de un clic. Clic en la etiqueta lo quita.</dd></div>
            <div><dt>Opciones de vista</dt><dd>Cómo se ve, no qué datos: <b>Medida</b> (cajas/monto), <b>Formato</b>, <b>Vista</b>, <b>Promos</b>, <b>Concentrar</b>, <b>Incluir sin venta</b>. No cambian el total.</dd></div>
            <div><dt>Limpiar</dt><dd>Restablece todos los controles a sus valores por defecto.</dd></div>
          </dl>
        </div>
      }

      <!-- B — Entrada por pregunta: qué quieres ver (fija el encuadre, no esconde filtros) -->
      <div class="so-jobs card-premium card-flat" role="radiogroup" aria-label="¿Qué quieres ver?">
        <span class="so-jobs-lead">¿Qué quieres ver?</span>
        @for (j of jobOpts; track j.value) {
          <button type="button" class="so-job" [class.is-active]="job() === j.value"
                  role="radio" [attr.aria-checked]="job() === j.value" (click)="setJob(j.value)">
            <span class="so-job-t">{{ j.label }}</span>
            <span class="so-job-d">{{ j.desc }}</span>
          </button>
        }
      </div>

      <!-- A — Filtros: qué datos ves -->
      <div class="so-filters card-premium card-flat">
        <div class="so-field">
          <label>Periodo</label>
          <app-segmented [options]="modeOpts" [value]="periodMode()" (valueChange)="setMode($event)" ariaLabel="Periodo" />
        </div>

        @switch (periodMode()) {
          @case ('month') {
            <div class="so-field">
              <label>Mes</label>
              <p-datepicker [(ngModel)]="monthDate" view="month" dateFormat="MM yy" [showIcon]="true"
                            appendTo="body" (onSelect)="refreshPeriod()" (onClose)="refreshPeriod()" />
            </div>
          }
          @case ('quarter') {
            <div class="so-field">
              <label>Trimestre</label>
              <p-select [options]="quarterOpts" [(ngModel)]="quarter" optionLabel="label" optionValue="value"
                        appendTo="body" (onChange)="refreshPeriod()" />
            </div>
            <div class="so-field so-year">
              <label>Año</label>
              <p-select [options]="yearOpts()" [(ngModel)]="year" appendTo="body" (onChange)="refreshPeriod()" />
            </div>
          }
          @case ('year') {
            <div class="so-field so-year">
              <label>Año</label>
              <p-select [options]="yearOpts()" [(ngModel)]="year" appendTo="body" (onChange)="refreshPeriod()" />
            </div>
          }
          @case ('range') {
            <div class="so-field">
              <label>Rango</label>
              <p-datepicker [(ngModel)]="rangeDates" selectionMode="range" dateFormat="dd/mm/yy"
                            [showIcon]="true" appendTo="body" (onSelect)="refreshPeriod()" (onClose)="refreshPeriod()" />
            </div>
          }
        }

        @if (job() !== 'objetivo') {
          <div class="so-field so-empresa">
            <label>Empresa</label>
            <p-select [options]="brands()" [ngModel]="brandId()" (ngModelChange)="brandId.set($event)" optionLabel="nombre" optionValue="id"
                      [filter]="true" filterBy="nombre,code" [showClear]="true" placeholder="Todas las empresas"
                      [loading]="loadingBrands()" appendTo="body" styleClass="w-full"
                      (onChange)="generate()" (onClear)="generate()">
              <ng-template let-b #item>
                <span>{{ b.nombre }}</span>
                <span class="so-badge">{{ b.products }}</span>
              </ng-template>
            </p-select>
          </div>

          @if (reportMode() === 'canal') {
            <div class="so-field so-ms">
              <label>Sucursal</label>
              <p-multiselect [options]="warehouseOpts()" [ngModel]="warehouses()" (ngModelChange)="warehouses.set($event)"
                             optionLabel="name" optionValue="code" [filter]="true" filterBy="name,code"
                             placeholder="Todas" appendTo="body" styleClass="w-full" [maxSelectedLabels]="2"
                             selectedItemsLabel="{0} sucursales" (onPanelHide)="onFilterMultiChange()" />
            </div>
            <div class="so-field so-ms">
              <label>Canal</label>
              <p-multiselect [options]="channelSelOpts()" [ngModel]="channels()" (ngModelChange)="channels.set($event)"
                             optionLabel="label" optionValue="value" placeholder="Todos" appendTo="body"
                             styleClass="w-full" [maxSelectedLabels]="2" selectedItemsLabel="{0} canales"
                             (onPanelHide)="onChannelMultiChange()" />
            </div>
          } @else {
            <div class="so-field so-ms so-ms-wide">
              <label>Vendedor</label>
              <p-multiselect [options]="vendorOptions()" [ngModel]="vendorSelArray()" (ngModelChange)="onVendorSel($event)"
                             optionLabel="label" optionValue="value" [filter]="true" filterBy="label"
                             placeholder="Todos" appendTo="body" styleClass="w-full" [maxSelectedLabels]="1"
                             selectedItemsLabel="{0} vendedores" (onPanelHide)="generate()" />
            </div>
          }

          <div class="so-field so-search-field">
            <label>Buscar SKU</label>
            <app-product-search [includeInactive]="true" placeholder="SKU (5 díg.) o descripción…" (productSelected)="onProductPick($event)" />
          </div>

          <div class="so-field so-adv-field">
            <label>&nbsp;</label>
            <button type="button" class="so-adv" [class.is-open]="slicerOpen()" [class.has-val]="selectedCount() > 0"
                    [attr.aria-expanded]="slicerOpen()"
                    [attr.aria-label]="'Filtro avanzado por canal, sucursal o vendedor'"
                    (click)="toggleSlicer()">
              <i class="pi pi-sitemap"></i><span>Avanzado{{ selectedCount() ? ' · ' + selectedCount() : '' }}</span>
            </button>
          </div>
        } @else {
          <p class="so-obj-hint"><i class="pi pi-info-circle"></i> Las metas son por <b>mes</b> y se capturan en <a routerLink="/comercial/analisis">Análisis</a>.</p>
        }

        <div class="so-field so-reset-field">
          <label>&nbsp;</label>
          <button type="button" class="so-reset" (click)="resetFilters()" title="Restablecer todos los filtros a sus valores por defecto">
            <i class="pi pi-filter-slash"></i><span>Limpiar</span>
          </button>
        </div>
      </div>

      <!-- C — Chips de filtros activos (removibles; sea del dropdown, del preset o de un clic) -->
      @if (job() !== 'objetivo' && activeChips().length) {
        <div class="so-chips">
          <span class="so-chips-lead">Activos</span>
          @for (c of activeChips(); track c.kind + c.key) {
            <button type="button" class="so-chip" (click)="removeChip(c)"
                    [attr.aria-label]="'Quitar ' + c.type + ': ' + c.label">
              <span class="so-chip-t">{{ c.type }}:</span> {{ c.label }} <i class="pi pi-times"></i>
            </button>
          }
        </div>
      }

      <!-- Opciones de vista (plegable) — separa "cómo se ve" de "qué se ve" -->
      @if (job() !== 'objetivo') {
        <div class="so-viewopts">
          <button type="button" class="so-viewopts-btn" [class.is-open]="viewOpen()"
                  [attr.aria-expanded]="viewOpen()" (click)="viewOpen.set(!viewOpen())">
            <i class="pi" [class.pi-chevron-right]="!viewOpen()" [class.pi-chevron-down]="viewOpen()"></i>
            <span>Opciones de vista</span>
            <span class="so-viewopts-sum">Medida · Formato · Promos · Concentrar@if (extrasActivos().length) { · <b>{{ extrasActivos().length }} al Excel</b> }</span>
          </button>
          @if (viewOpen()) {
            <div class="so-viewopts-body">
              <div class="so-field">
                <label>Medida</label>
                <app-segmented [options]="measureOpts" [value]="measure()" (valueChange)="setMeasure($event)" ariaLabel="Medida" />
              </div>
              <!-- [SO.U] MEDIDA y UNIDAD son dos preguntas distintas y la pantalla sólo hacía la
                   primera: "Cajas | Monto | Ambas" elige QUÉ se mide, no EN QUÉ unidad. La cantidad
                   salía siempre en cajas, sin ofrecer nunca la unidad en la que el ERP registró el
                   renglón. Sólo aparece cuando hay columna de cantidad que mirar. -->
              @if (showCajas()) {
                <div class="so-field">
                  <label>Unidad</label>
                  <app-segmented [options]="unidadOpts" [value]="unidad()" (valueChange)="setUnidad($event)" ariaLabel="Unidad de medida" />
                </div>
              }
              @if (reportMode() === 'canal') {
                <div class="so-field">
                  <label>Formato</label>
                  <app-segmented [options]="layoutOpts" [value]="layout()" (valueChange)="setLayout($event)" ariaLabel="Formato del reporte" />
                </div>
                @if (layout() !== 'plaza') {
                  <div class="so-field">
                    <label>Vista</label>
                    <app-segmented [options]="viewOpts" [value]="view()" (valueChange)="setView($event)" ariaLabel="Vista del reporte" />
                  </div>
                }
              }
              <div class="so-field">
                <label>Promos</label>
                <app-segmented [options]="promoOpts" [value]="promo()" (valueChange)="setPromo($event)" ariaLabel="Filtro de promociones" />
              </div>
              @if (reportMode() === 'canal') {
                <div class="so-field">
                  <label>Concentrar por</label>
                  <app-segmented [options]="concentrarOpts" [value]="concentrar()" (valueChange)="setConcentrar($event)" ariaLabel="Concentrado por dimensión" />
                </div>
                @if (layout() !== 'plaza' && view() !== 'month_summary') {
                  <div class="so-field so-toggles">
                    <label class="so-toggle"><p-toggleswitch [(ngModel)]="includeZeros" (ngModelChange)="generate()" /> <span>Incluir sin venta</span></label>
                  </div>
                }
                @if (layout() === 'plaza') {
                  <p class="so-viewopts-note"><i class="pi pi-info-circle"></i> «Por plaza» fija la medida en <b>cajas</b> y muestra <b>todos los SKUs</b>.</p>
                }
              }
              <!-- [MKT.66] Lo que Mercadotecnia decide sumar a SU Excel. Todo apagado = el reporte de siempre
                   (lo usan 13 puestos). Las hojas sólo van en el archivo; «Vecinal aparte» cambia también la tabla. -->
              <fieldset class="so-extras">
                <legend>Agregar al Excel</legend>
                @for (o of extraOpts; track o.value) {
                  @if (o.value !== 'vecinal' || esPlaza()) {
                    <div class="so-extra">
                      <p-checkbox [binary]="true" [ngModel]="tieneExtra(o.value)" (onChange)="toggleExtra(o.value)" [inputId]="'so-extra-' + o.value"
                                  [disabled]="o.value === 'neto' && measure() === 'cajas'" />
                      <label [for]="'so-extra-' + o.value"><span class="so-extra-t">{{ o.label }}</span><span class="so-extra-d">{{ o.value === 'neto' && measure() === 'cajas' ? 'Elige Medida «Monto» o «Ambas»: un neto sin su monto al lado no se puede leer.' : o.desc }}</span></label>
                    </div>
                  }
                }
                @if ((tieneExtra('clientes') || tieneExtra('perdidos')) && !brandId()) {
                  <p class="so-viewopts-note"><i class="pi pi-info-circle"></i> Las hojas de clientes necesitan una empresa; con «Todas las empresas» salen con ese aviso.</p>
                }
              </fieldset>
            </div>
          }
        </div>
      }

      <!-- RS.4 — Slicer jerárquico Canal→Sucursal / Grupo→Vendedor -->
      @if (slicerOpen()) {
        <div class="so-slicer card-premium card-flat">
          <div class="so-slicer-head">
            <span>{{ reportMode() === 'vendedor' ? 'Filtrar por vendedor (solo Wincaja)' : 'Filtrar por canal y sucursal' }}</span>
            <span class="so-slicer-actions">
              <button type="button" class="so-link" (click)="clearCells()">Limpiar</button>
              <button type="button" class="so-apply" (click)="applyCells()">Aplicar</button>
            </span>
          </div>
          <div class="so-slicer-groups">
            @for (g of activeTree(); track g.group) {
              <div class="so-slicer-col">
                <label class="so-slicer-group">
                  <p-checkbox [binary]="true" [ngModel]="groupAllSel(g)" (onChange)="toggleGroup(g)" />
                  <span>{{ g.group_label }}</span>
                </label>
                @for (leaf of g.leaves; track leaf.code) {
                  <label class="so-slicer-leaf">
                    <p-checkbox [binary]="true" [ngModel]="isLeafSel(g, leaf)" (onChange)="toggleLeaf(g, leaf)" />
                    <span>{{ leaf.name }}</span>
                  </label>
                }
              </div>
            } @empty {
              <p class="so-slicer-empty">Sin datos para este modo.</p>
            }
          </div>
        </div>
      }

      @if (job() === 'objetivo') {
        <!-- vs Objetivo (BI.9): avance Meta/Real por sucursal, reusa sell-out/targets -->
        <div class="card-premium card-flat so-matrix-card so-obj-card">
          <div class="so-matrix-head">
            <h3 class="text-sm font-bold text-content-main">Avance vs objetivo · {{ targetMonthLabel() }}</h3>
            @if (targetsReport(); as t) { <span class="so-matrix-count">{{ t.branches.length }} sucursales</span> }
          </div>
          @if (loadingTargets()) {
            <div class="so-skel-table">@for (i of skelRows; track i) { <div class="so-skel-row shim"></div> }</div>
          } @else if (targetsReport(); as t) {
            @if (t.branches.length) {
              <div class="so-matrix-wrap">
                <table class="so-obj-table">
                  <thead><tr><th class="l">Sucursal</th><th class="n">Meta</th><th class="n">Real</th><th class="bar">Avance</th><th class="n">%</th></tr></thead>
                  <tbody>
                    @for (b of t.branches; track b.scope_key) {
                      <tr>
                        <td class="l">{{ b.label }}</td>
                        <td class="n">{{ b.target | currency:'MXN':'symbol-narrow':'1.0-0' }}</td>
                        <td class="n b">{{ b.actual | currency:'MXN':'symbol-narrow':'1.0-0' }}</td>
                        <td class="bar"><span class="so-obj-track"><span class="so-obj-fill" [class]="targetTone(b)" [style.width.%]="barPct(b)"></span></span></td>
                        <td class="n pct" [class]="targetTone(b)">{{ b.pct != null ? (b.pct | percent:'1.0-0') : '—' }}</td>
                      </tr>
                    }
                  </tbody>
                  <tfoot>
                    <tr class="tot-row">
                      <td class="l">TOTAL</td>
                      <td class="n">{{ t.total.target | currency:'MXN':'symbol-narrow':'1.0-0' }}</td>
                      <td class="n b">{{ t.total.actual | currency:'MXN':'symbol-narrow':'1.0-0' }}</td>
                      <td class="bar"><span class="so-obj-track"><span class="so-obj-fill" [class]="targetTone(t.total)" [style.width.%]="barPct(t.total)"></span></span></td>
                      <td class="n pct" [class]="targetTone(t.total)">{{ t.total.pct != null ? (t.total.pct | percent:'1.0-0') : '—' }}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            } @else {
              <div class="comm-empty"><div class="comm-empty-icon"><i class="pi pi-flag"></i></div>
                <h3>Sin metas capturadas</h3><p>No hay objetivos para {{ targetMonthLabel() }}. Captura metas en <a routerLink="/comercial/analisis">Análisis</a>.</p></div>
            }
          } @else {
            <div class="comm-empty"><div class="comm-empty-icon"><i class="pi pi-flag"></i></div>
              <h3>Sin metas</h3><p>Elige un mes para ver el avance vs objetivo.</p></div>
          }
        </div>
      } @else {
      <div class="so-actions">
        <button pButton size="small" [loading]="loading()" (click)="generate()"><span class="p-button-icon p-button-icon-left pi pi-search" aria-hidden="true"></span><span class="p-button-label">Generar</span></button>
      </div>

      @if (loading()) {
        <div class="so-skel" aria-hidden="true">
          <div class="so-skel-bar shim"></div>
          <div class="so-kpi-grid">
            <div class="so-skel-card shim"></div>
            <div class="so-skel-card shim"></div>
            <div class="so-skel-card shim"></div>
            <div class="so-skel-card shim"></div>
          </div>
          <div class="so-skel-table">
            @for (i of skelRows; track i) { <div class="so-skel-row shim"></div> }
          </div>
        </div>
      } @else {
        @if (report(); as r) {
        <!-- Eco de la consulta + descargas -->
        <div class="so-actions-bar">
          @if (meta(); as m) {
            <div class="so-echo">
              <strong>{{ m.brand }}</strong>
              <span class="so-echo-sep">·</span><span>{{ m.period }}</span>
              <span class="so-echo-sep">·</span><span>{{ m.channels }}</span>
            </div>
          }
          <div class="so-dl">
            <button pButton size="small" severity="secondary" [outlined]="true" [loading]="dl() === 'xlsx'" (click)="download('xlsx')"><span class="p-button-icon p-button-icon-left pi pi-file-excel" aria-hidden="true"></span><span class="p-button-label">XLSX</span></button>
            <button pButton size="small" severity="secondary" [outlined]="true" [loading]="dl() === 'pdf'" (click)="download('pdf')"><span class="p-button-icon p-button-icon-left pi pi-file-pdf" aria-hidden="true"></span><span class="p-button-label">PDF</span></button>
          </div>
        </div>

        <!-- KPIs (MetricStrip compartido, sin caja) -->
        <app-metric-strip [items]="kpiItems()" ariaLabel="Resumen del sell-out" />

        @if (concentrar()) {
          <!-- CONCENTRADO: un total consolidado por dimensión (colapsa el detalle) -->
          <div class="card-premium card-flat so-conc">
            <div class="so-conc-head">
              <span class="so-conc-badge">Concentrado por {{ concentrarLabel() }}</span>
              <span class="so-conc-scope">{{ concentradoCount() }} {{ concentradoNoun().toLowerCase() }} con venta · {{ (meta()?.period) || '' }}</span>
            </div>
            <div class="so-conc-grid">
              <div class="so-conc-kpi"><span class="k-lbl">Monto consolidado</span><span class="k-val">{{ r.grand_total.monto | currency:'MXN':'symbol-narrow':'1.0-0' }}</span></div>
              <div class="so-conc-kpi"><span class="k-lbl">Cajas</span><span class="k-val">{{ r.grand_total.cajas | number:'1.0-1' }}</span></div>
              <div class="so-conc-kpi"><span class="k-lbl">{{ concentradoNoun() }}</span><span class="k-val">{{ concentradoCount() }}</span></div>
              <div class="so-conc-kpi"><span class="k-lbl">Productos</span><span class="k-val">{{ r.rows.length | number }}</span></div>
            </div>
          </div>
        }

        <!--
          [VP.0.3] El reporte declara la EDAD del dato con el que se calculó, no la hora en que
          respondio el servidor. Las matvistas que arman este pivote se refrescan de noche; si una
          falla, los guards de poblado no lo ven (relispopulated queda en true para siempre) y el
          reporte sale con una pierna vieja y otra fresca sin decir nada. Eso es exactamente "los
          numeros cambiaron y nadie toco nada". No bloquea: declara, y nombra el eslabon.
        -->
        @if (r.freshness.status !== 'fresh') {
          <p class="so-note so-note-stale" role="status">
            <i class="pi" [class.pi-clock]="r.freshness.status === 'stale'"
               [class.pi-question-circle]="r.freshness.status === 'unknown'"></i>
            @if (r.freshness.status === 'stale') {
              <strong>Datos de hace {{ r.freshness.age_human }}</strong> — el consolidado nocturno no corrio.
            } @else {
              <strong>No se pudo verificar que tan actual es este consolidado.</strong>
            }
            @if (staleLanes(r).length) {
              <span class="so-note-lanes">
                @for (i of staleLanes(r); track i.key) {
                  {{ i.label }}: {{ i.age_human || 'sin señal' }}{{ $last ? '' : ' · ' }}
                }
              </span>
            }
          </p>
        }

        @if (r.coverage.note) {
          <p class="so-note"><i class="pi pi-info-circle"></i> {{ r.coverage.note }}</p>
        }

        <!--
          [U.7] La venta que el resolvedor de unidades NO pudo expresar en cajas (fila sin método en
          v_unit_truth) se DECLARA, no se dibuja como cero mudo (ADR-056/057). El backend la manda en
          sin_metodo; sin esta nota, el "Monto total" contaba el 100% pero la columna Cajas omitía ese
          volumen sin avisar — el pecado que la fase U existe para prohibir. El guard es opcional porque
          un backend previo a U.7 responde sin el campo.
        -->
        @if (r.sin_metodo && r.sin_metodo.monto > 0) {
          <p class="so-note so-note-sinmetodo" role="status">
            <i class="pi pi-exclamation-triangle"></i>
            <span><strong>{{ r.sin_metodo.monto | currency:'MXN':'symbol-narrow':'1.0-0' }}</strong>
            de venta ({{ r.sin_metodo.skus | number }} {{ r.sin_metodo.skus === 1 ? 'producto' : 'productos' }})
            no se pudo expresar en cajas — su <b>monto sí cuenta</b> en el total, pero <b>no suma a la columna Cajas</b>.</span>
          </p>
        }

        <!-- [SO.U] Leer en unidad del ERP NO es leer en otra escala: es leer en VARIAS. Se declara
             antes de la tabla, no en un tooltip: medido en prod (ago-2026) el 49% de los renglones
             y el 70% del dinero traen dos unidades entre columnas. -->
        @if (unidad() === 'base' && showCajas() && r.rows.length && !concentrar()) {
          <p class="so-note so-note-unidad" role="status">
            <i class="pi pi-info-circle"></i>
            <span>Cantidades en la <b>unidad del ERP</b>, sin convertir. Cada columna trae la suya
            (Kepler guarda la cantidad base; Wincaja, la de su unidad de venta) — por eso los
            renglones que mezclan llevan el rótulo en cada celda y <b>no publican total</b>.
            Los totales de abajo siguen en <b>cajas</b>: son la única unidad común.</span>
          </p>
        }

        @if (r.rows.length && !concentrar()) {
          <!-- Matriz (dentro de card premium, como las secciones de reports) -->
          <div class="card-premium card-flat so-matrix-card">
            <div class="so-matrix-head">
              <h3 class="text-sm font-bold text-content-main">{{ matrixTitle(r) }}</h3>
              <span class="so-matrix-count">{{ r.rows.length | number }} {{ rowNoun(r) }} · {{ r.columns.length }} columnas@if (totalRows() > pageSize()) { <span class="so-matrix-page">· viendo {{ pageLabel() }}</span> }</span>
            </div>
          <div class="so-matrix-wrap">
            <table class="so-matrix">
              <thead>
                <tr>
                  @if (r.row_dim === 'month') {
                    <th class="frz c0 only" rowspan="2">Mes</th>
                  } @else {
                    <th class="frz c0" rowspan="2">Código</th>
                    <th class="frz c1" rowspan="2">{{ r.row_dim === 'brand' ? 'Empresa' : 'Descripción' }}</th>
                    <th class="frz c2" rowspan="2">UXC</th>
                  }
                  @for (c of r.columns; track c.key) {
                    <th [attr.colspan]="grpColspan()" class="grp"
                        [class.so-col-click]="canCrossFilter(c)" [class.is-picked]="isBranchPicked(c)"
                        [attr.title]="canCrossFilter(c) ? (isBranchPicked(c) ? 'Quitar filtro de ' + c.branch_name : 'Filtrar a ' + c.branch_name) : null"
                        (click)="canCrossFilter(c) && toggleColBranch(c)">{{ colLabel(c) }}@if (isBranchPicked(c)) { <i class="pi pi-filter so-col-flag"></i> }</th>
                  }
                  <th [attr.colspan]="grpColspan()" class="grp tot">TOTAL</th>
                </tr>
                <tr>
                  @for (c of r.columns; track c.key) {
                    @if (showCajas()) { <th class="sub" [title]="qtyTitulo()">{{ qtyHeader() }}</th> }
                    @if (showMonto()) { <th class="sub m">Monto</th> }
                  }
                  @if (showCajas()) { <th class="sub" [title]="qtyTitulo()">{{ qtyHeader() }}</th> }
                  @if (showMonto()) { <th class="sub m">Monto</th> }
                </tr>
              </thead>
              <tbody>
                @for (row of pagedRows(); track row.product_id) {
                  <tr [class.so-drill]="r.row_dim === 'brand'"
                      (click)="r.row_dim === 'brand' && drillBrand(row)"
                      [attr.title]="r.row_dim === 'brand' ? 'Ver productos de ' + row.nombre : null">
                    @if (r.row_dim === 'month') {
                      <td class="frz c0 only name">{{ row.nombre }}</td>
                    } @else {
                      <td class="frz c0 mono">{{ row.sku }}</td>
                      <td class="frz c1 name">{{ row.nombre }}
                        @if (row.unit_kind === 'weight') { <span class="so-kg-tag" title="Producto a granel: la cantidad está en kilos, no en cajas">granel</span> }
                      </td>
                      <!-- [UXC.1] El UxC sale del resolvedor canónico, y cuando no hay número
                           DICE por qué. Antes salía de catalog.products.factor_sale y publicaba
                           1 en 208 productos donde el ERP y lo pagado al proveedor dicen más
                           (96504 RUFFLES QUESO 27G: 1 contra 58). Un guion mudo se lee igual
                           que "no aplica" — ADR-056. -->
                      <td class="frz c2 n" [title]="uxcTitulo(row)">
                        @if (row.unit_kind === 'weight') { kg }
                        @else if (row.uxc != null) { {{ row.uxc }} }
                        @else if (row.uxc_veredicto === 'difiere_entre_plazas') {
                          <span class="so-uxc-warn">≠</span>
                        } @else { — }
                      </td>
                    }
                    @for (c of r.columns; track c.key) {
                      @if (showCajas()) { <td class="n" [title]="celdaTitulo(row)">{{ qty(row, c.key) }}@if (cellUnit(row, c.key); as u) { <span class="so-u">{{ u }}</span> }</td> }
                      @if (showMonto()) { <td class="n m">{{ cell(row, c.key)?.monto != null ? (cell(row, c.key)!.monto | currency:'MXN':'symbol-narrow':'1.0-0') : '·' }}</td> }
                    }
                    @if (showCajas()) { <td class="n b" [title]="totalFilaTitulo(row)">{{ qtyTotal(row) }}@if (unidad() === 'base' && rowUnit(row)) { <span class="so-u">{{ rowUnit(row) }}</span> }</td> }
                    @if (showMonto()) { <td class="n m b">{{ row.total.monto | currency:'MXN':'symbol-narrow':'1.0-0' }}</td> }
                  </tr>
                }
              </tbody>
              <tfoot>
                <tr class="tot-row">
                  <td class="frz c0" [attr.colspan]="r.row_dim === 'month' ? 1 : 3">TOTAL</td>
                  @for (c of r.columns; track c.key) {
                    @if (showCajas()) { <td class="n" [title]="pieTitulo()">{{ colTotal(r, c.key).cajas | number:'1.0-2' }}@if (unidad() === 'base') { <span class="so-u">cjs</span> }</td> }
                    @if (showMonto()) { <td class="n m">{{ colTotal(r, c.key).monto | currency:'MXN':'symbol-narrow':'1.0-0' }}</td> }
                  }
                  @if (showCajas()) { <td class="n" [title]="pieTitulo()">{{ r.grand_total.cajas | number:'1.0-2' }}@if (unidad() === 'base') { <span class="so-u">cjs</span> }</td> }
                  @if (showMonto()) { <td class="n m">{{ r.grand_total.monto | currency:'MXN':'symbol-narrow':'1.0-0' }}</td> }
                </tr>
              </tfoot>
            </table>
          </div>
          @if (totalRows() > pageSize()) {
            <p-paginator [first]="page() * pageSize()" [rows]="pageSize()" [totalRecords]="totalRows()"
                         [rowsPerPageOptions]="[50, 100, 200]" (onPageChange)="onPage($event)"
                         styleClass="so-pager"
                         currentPageReportTemplate="{first} – {last} de {totalRecords}"
                         [showCurrentPageReport]="true" />
          }
          </div>
        } @else if (!concentrar()) {
          <div class="comm-empty"><div class="comm-empty-icon"><i class="pi pi-inbox"></i></div>
            <h3>Sin venta en el periodo</h3><p>No hay ventas de esta empresa en el rango elegido.</p></div>
        }
        } @else {
          <div class="comm-empty"><div class="comm-empty-icon"><i class="pi pi-file-excel"></i></div>
            <h3>Genera un reporte</h3><p>Elige empresa y periodo, luego «Generar».</p></div>
        }
      }
      }
    </div>
  `,
  styles: [`
    :host { display:block; }
    /* About: botón en el head + panel plegable con la leyenda de cada filtro. */
    .so-about-btn { display:inline-flex; align-items:center; gap:.4rem; align-self:center; white-space:nowrap;
      background:var(--card-bg); border:1px solid var(--border-color); border-radius:var(--r-sm,8px);
      color:var(--text-muted); font-size:.8rem; font-weight:600; cursor:pointer; padding:.4rem .7rem;
      transition:border-color .15s ease, color .15s ease, background-color .15s ease; }
    .so-about-btn:hover { border-color:var(--action); color:var(--text-main); }
    .so-about-btn.is-open { border-color:var(--action); color:var(--action); box-shadow:0 0 0 2px var(--action-ring); }
    .so-about-btn i { font-size:.85rem; }
    .so-about { padding:1rem 1.25rem; margin-bottom:1rem; }
    .so-about-lead { margin:0 0 .85rem; font-size:.82rem; line-height:1.5; color:var(--text-muted); }
    .so-about-lead strong { color:var(--text-main); font-weight:700; }
    .so-about-list { display:grid; grid-template-columns:repeat(auto-fill,minmax(320px,1fr)); gap:.55rem 1.5rem; margin:0; }
    .so-about-list > div { display:grid; grid-template-columns:minmax(9rem,auto) 1fr; gap:.6rem; align-items:baseline;
      padding-bottom:.5rem; border-bottom:1px solid var(--border-color); }
    .so-about-list dt { font-size:.78rem; font-weight:700; color:var(--text-main); }
    .so-about-list dd { margin:0; font-size:.78rem; line-height:1.45; color:var(--text-muted); }
    .so-about-list dd b { color:var(--text-main); font-weight:600; }
    .so-filters { display:flex; flex-wrap:wrap; gap:.75rem 1rem; align-items:flex-end; margin-bottom:1rem; }
    .so-field { display:flex; flex-direction:column; gap:.3rem; }
    .so-field > label { font-size:.72rem; font-weight:600; color:var(--text-muted); text-transform:uppercase; letter-spacing:.03em; }
    .so-empresa { flex:0 1 300px; min-width:240px; }
    .so-search-field { flex:0 1 260px; min-width:200px; }
    .so-search-field app-product-search { display:block; width:100%; }
    :host ::ng-deep .so-search-field .ps-ac,
    :host ::ng-deep .so-search-field .ps-ac .p-autocomplete-input { width:100%; min-width:0; }
    .so-year { max-width:110px; }
    .so-badge { margin-left:.5rem; font-size:.7rem; color:var(--text-muted); }
    /* B — Entrada por pregunta: fila de trabajos (define el encuadre). */
    .so-jobs { display:flex; flex-wrap:wrap; align-items:stretch; gap:.5rem; padding:.6rem .75rem; margin-bottom:.75rem; }
    .so-jobs-lead { align-self:center; font-size:.72rem; font-weight:700; text-transform:uppercase; letter-spacing:.04em;
      color:var(--text-muted); margin-right:.35rem; }
    .so-job { flex:1 1 auto; min-width:9.5rem; display:flex; flex-direction:column; gap:.1rem; text-align:left;
      background:var(--card-bg); border:1px solid var(--border-color); border-radius:var(--r-sm,8px); cursor:pointer;
      padding:.5rem .7rem; transition:border-color .15s ease, background-color .15s ease, box-shadow .15s ease; }
    .so-job:hover { border-color:var(--action); }
    .so-job.is-active { border-color:var(--action); background:var(--action-soft,var(--surface-selected-bg)); box-shadow:0 0 0 1px var(--action); }
    .so-job-t { font-size:.85rem; font-weight:700; color:var(--text-main); }
    .so-job-d { font-size:.7rem; color:var(--text-muted); line-height:1.25; }
    .so-job.is-active .so-job-d { color:var(--text-main); }
    /* A — filtros: multiselect visibles + link "Avanzado" + hint objetivo. */
    .so-ms { flex:0 1 200px; min-width:160px; }
    .so-ms-wide { flex:0 1 300px; min-width:220px; }
    .so-ms :where(p-multiselect) { display:block; width:100%; }
    .so-adv-field { justify-content:flex-end; }
    .so-adv { display:inline-flex; align-items:center; gap:.4rem; min-height:2.5rem; padding:.4rem .75rem;
      background:var(--card-bg); border:1px solid var(--border-color); border-radius:var(--r-md); cursor:pointer;
      font-size:.8rem; color:var(--text-main); white-space:nowrap;
      transition:border-color .15s ease, box-shadow .15s ease; }
    .so-adv:hover { border-color:var(--action); }
    .so-adv.is-open, .so-adv.has-val { border-color:var(--action); }
    .so-adv.has-val { color:var(--action); font-weight:600; }
    .so-adv i { font-size:.85rem; color:var(--text-muted); }
    .so-adv.has-val i { color:var(--action); }
    .so-obj-hint { align-self:center; margin:0; font-size:.8rem; color:var(--text-muted); display:inline-flex; align-items:center; gap:.4rem; }
    .so-obj-hint a { color:var(--action); font-weight:600; }
    /* C — chips de filtros activos (removibles). */
    .so-chips { display:flex; flex-wrap:wrap; align-items:center; gap:.4rem; margin:-.25rem 0 1rem; }
    .so-chips-lead { font-size:.7rem; font-weight:700; text-transform:uppercase; letter-spacing:.04em; color:var(--text-muted); }
    .so-chip { display:inline-flex; align-items:center; gap:.35rem; padding:.2rem .3rem .2rem .55rem; cursor:pointer;
      background:var(--action-soft,var(--surface-selected-bg)); border:1px solid var(--action); color:var(--text-main);
      border-radius:999px; font-size:.76rem; font-weight:600; transition:background-color .12s ease; }
    .so-chip:hover { background:var(--surface-hover-bg); }
    .so-chip-t { color:var(--action); font-weight:700; }
    .so-chip i { font-size:.6rem; width:16px; height:16px; display:grid; place-items:center; border-radius:50%;
      background:var(--action); color:#fff; }
    /* Opciones de vista (plegable). */
    .so-viewopts { margin-bottom:1rem; }
    .so-viewopts-btn { display:inline-flex; align-items:center; gap:.5rem; background:none; border:none; cursor:pointer;
      color:var(--text-muted); font-size:.8rem; font-weight:600; padding:.3rem 0; }
    .so-viewopts-btn:hover { color:var(--text-main); }
    .so-viewopts-btn i { font-size:.72rem; }
    .so-viewopts-sum { color:var(--text-faint); font-weight:400; font-size:.74rem; }
    .so-viewopts-body { display:flex; flex-wrap:wrap; gap:.75rem 1.25rem; align-items:flex-end; margin-top:.6rem;
      padding:.85rem 1rem; border:1px solid var(--border-color); border-radius:var(--r-md); background:var(--layout-bg); }
    /* [MKT.66] «Agregar al Excel»: renglón propio dentro de Opciones de vista. */
    .so-extras { flex-basis:100%; border:0; margin:0; padding:var(--sp-2) 0 0; border-top:1px solid var(--border-color);
                 display:grid; grid-template-columns:repeat(auto-fill, minmax(15rem, 1fr)); gap:var(--sp-2) var(--sp-4); }
    .so-extras legend { padding:0; margin-bottom:var(--sp-2); font-size:var(--fs-xs); font-weight:600; color:var(--text-muted);
                        text-transform:uppercase; letter-spacing:.04em; }
    .so-extra { display:flex; align-items:flex-start; gap:var(--sp-2); }
    .so-extra label { display:flex; flex-direction:column; gap:2px; cursor:pointer; }
    .so-extra-t { font-size:var(--fs-sm); font-weight:600; color:var(--text-main); }
    .so-extra-d { font-size:var(--fs-xs); color:var(--text-muted); }
    .so-viewopts-note { flex-basis:100%; margin:0; font-size:.74rem; color:var(--text-muted); display:inline-flex; align-items:center; gap:.4rem; }
    /* vs Objetivo: tabla Meta/Real/Avance con barra. */
    .so-obj-card { padding:1.25rem; margin-top:0; }
    .so-obj-table { width:100%; border-collapse:separate; border-spacing:0; font-size:.82rem; }
    .so-obj-table th, .so-obj-table td { border-bottom:1px solid var(--border-color); padding:.5rem .7rem; }
    .so-obj-table thead th { background:var(--layout-bg); font-weight:700; text-align:right; color:var(--text-muted);
      font-size:.72rem; text-transform:uppercase; letter-spacing:.03em; }
    .so-obj-table th.l, .so-obj-table td.l { text-align:left; }
    .so-obj-table td.n { text-align:right; font-variant-numeric:tabular-nums; }
    .so-obj-table td.b { font-weight:700; color:var(--text-main); }
    .so-obj-table td.pct { font-weight:700; }
    .so-obj-table td.pct.ok { color:var(--good-fg,#3f7d3f); }
    .so-obj-table td.pct.warn { color:var(--warn-fg); }
    .so-obj-table td.pct.bad { color:var(--bad-fg); }
    .so-obj-table th.bar, .so-obj-table td.bar { width:32%; }
    .so-obj-track { display:block; height:8px; border-radius:5px; background:var(--border-color); overflow:hidden; }
    .so-obj-fill { display:block; height:100%; border-radius:5px; }
    .so-obj-fill.ok { background:var(--good-fg,#3f7d3f); }
    .so-obj-fill.warn { background:var(--warn-fg); }
    .so-obj-fill.bad { background:var(--bad-fg); }
    .so-obj-table tfoot .tot-row td { background:var(--surface-selected-bg); font-weight:700; border-top:1px solid var(--border-color); }
    /* segmented → app-segmented (átomo compartido) */
    .so-toggles { flex-direction:row; gap:1rem; align-items:center; }
    /* RS.4 — slicer jerárquico Canal/Vendedor */
    /* Trigger tipo select (consistente con los p-select de la barra): mismo alto,
       radio, hover, foco anillado y estado "abierto". */
    .so-slicer-btn { display:inline-flex; align-items:center; gap:.5rem; width:100%; min-width:13rem;
      min-height:2.5rem; padding:.4rem .75rem;
      background:var(--card-bg); border:1px solid var(--border-color); border-radius:var(--r-md);
      font-size:.82rem; color:var(--text-main); cursor:pointer; justify-content:space-between;
      transition:border-color .15s ease, box-shadow .15s ease, background-color .15s ease; }
    .so-slicer-btn:hover { border-color:var(--action); background:var(--surface-hover-bg); }
    .so-slicer-btn:focus-visible { outline:none; border-color:var(--action); box-shadow:0 0 0 2px var(--action-ring); }
    .so-slicer-btn.is-open { border-color:var(--action); box-shadow:0 0 0 2px var(--action-ring); }
    .so-slicer-lead { color:var(--text-muted); font-size:.85rem; }
    .so-slicer-val { flex:1; text-align:left; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .so-slicer-btn.has-val .so-slicer-val { font-weight:600; }
    .so-slicer-caret { color:var(--text-muted); font-size:.72rem; }
    .so-slicer { margin-bottom:1rem; padding:.9rem 1rem; }
    .so-slicer-head { display:flex; justify-content:space-between; align-items:center; margin-bottom:.75rem;
      font-size:.82rem; font-weight:700; color:var(--text-main); }
    .so-slicer-actions { display:flex; gap:.5rem; }
    .so-link { background:none; border:none; color:var(--text-muted); font-size:.78rem; cursor:pointer; padding:.2rem .4rem; }
    .so-link:hover { color:var(--text-main); }
    .so-apply { background:var(--action); color:#fff; border:none; border-radius:var(--r-xs,6px); font-size:.78rem;
      font-weight:600; cursor:pointer; padding:.28rem .7rem; }
    .so-reset { display:inline-flex; align-items:center; gap:.4rem; background:none; color:var(--text-muted);
      border:1px solid var(--border-color); border-radius:var(--r-xs,6px); font-size:.8rem; cursor:pointer;
      padding:.4rem .7rem; white-space:nowrap; }
    .so-reset:hover { color:var(--bad-fg); border-color:var(--bad-border,var(--bad-fg)); }
    .so-slicer-groups { display:flex; flex-wrap:wrap; gap:1.5rem; }
    .so-slicer-col { display:flex; flex-direction:column; gap:.35rem; min-width:11rem; }
    .so-slicer-group { display:flex; align-items:center; gap:.5rem; font-weight:700; font-size:.8rem;
      color:var(--text-main); padding-bottom:.3rem; border-bottom:1px solid var(--border-color); margin-bottom:.15rem; }
    .so-slicer-leaf { display:flex; align-items:center; gap:.5rem; font-size:.8rem; color:var(--text-main);
      cursor:pointer; padding-left:.3rem; }
    .so-slicer-empty { color:var(--text-muted); font-size:.82rem; }
    .so-toggle { display:inline-flex; align-items:center; gap:.4rem; font-size:.8rem; color:var(--text-main); }
    .so-actions { margin-left:auto; }
    .so-actions-bar { display:flex; align-items:center; justify-content:space-between; gap:1rem; flex-wrap:wrap; margin-bottom:1rem; }
    .so-echo { display:flex; align-items:center; gap:.5rem; flex-wrap:wrap; font-size:.85rem; color:var(--text-muted); }
    .so-echo strong { color:var(--text-main); font-weight:700; }
    .so-echo-sep { color:var(--text-faint); }
    .so-dl { display:flex; gap:.5rem; margin-left:auto; }
    /* KPI grid — mismo lenguaje que /dashboard/reports (card-premium + rk-card). */
    app-metric-strip { display:block; margin-bottom:1rem; }
    .so-note { font-size:.78rem; color:var(--text-muted); background:var(--layout-bg); border:1px solid var(--border-color);
      border-radius:var(--r-sm); padding:.5rem .7rem; margin:0 0 1rem; display:flex; gap:.4rem; align-items:baseline; flex-wrap:wrap; }
    /* [VP.0.3] Condicion del DATO, no de una accion: tono warn y no se puede cerrar. */
    .so-note-stale { color:var(--warn-fg); border-color:color-mix(in srgb, var(--warn-fg) 35%, var(--border-color)); }
    .so-note-stale strong { font-weight:700; }
    .so-note-lanes { flex-basis:100%; opacity:.85; font-size:var(--fs-xs,.72rem); padding-left:1.2rem; }
    /* [U.7] Venta no expresable en cajas: declarada, tono warn (misma familia que la de frescura). */
    .so-note-sinmetodo { color:var(--warn-fg); border-color:color-mix(in srgb, var(--warn-fg) 35%, var(--border-color)); }
    /* [SO.U] Informativa, no alarma: la mezcla de unidades es el estado NORMAL del dato. */
    .so-note-unidad { color:var(--text-muted); }
    .so-note-sinmetodo strong, .so-note-sinmetodo b { color:var(--warn-fg); font-weight:700; }
    /* Concentrado: total consolidado por dimensión */
    .so-conc { padding:1.25rem 1.5rem; margin-top:1rem; }
    .so-conc-head { display:flex; align-items:baseline; gap:.75rem; flex-wrap:wrap; margin-bottom:1rem; }
    .so-conc-badge { font-size:var(--fs-sm,.8rem); font-weight:700; letter-spacing:.02em; color:var(--action); text-transform:uppercase; }
    .so-conc-scope { font-size:var(--fs-xs,.75rem); color:var(--text-faint); }
    .so-conc-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); gap:1rem; }
    .so-conc-kpi { display:flex; flex-direction:column; gap:.2rem; }
    .so-conc-kpi .k-lbl { font-size:var(--fs-xs,.72rem); color:var(--text-faint); text-transform:uppercase; letter-spacing:.03em; }
    .so-conc-kpi .k-val { font-size:1.6rem; font-weight:700; color:var(--text-main); line-height:1.1; }
    .so-matrix-card { padding:1.25rem; }
    .so-matrix-head { display:flex; align-items:center; justify-content:space-between; gap:.75rem; margin-bottom:.75rem; flex-wrap:wrap; }
    .so-matrix-tools { display:flex; align-items:center; gap:1rem; }
    .so-matrix-count { font-size:var(--fs-xs); color:var(--text-muted); }
    /* Cuántas filas se están viendo del total — la matriz pagina, el TOTAL del pie no. */
    .so-matrix-page { color:var(--text-faint); font-variant-numeric:tabular-nums; margin-left:.25rem; }
    /* Paginación abajo de la tabla (Jakob: tabla = Excel). Hairline superior, sin caja. */
    :host ::ng-deep .so-pager { border-top:1px solid var(--border-color); margin-top:.5rem; padding-top:.25rem; background:transparent; }
    :host ::ng-deep .so-pager .p-paginator { background:transparent; padding:.25rem 0; font-size:var(--fs-xs); }
    /* Buscador de producto: el input neutraliza el outline global (input:focus !important). */
    .so-search { display:inline-flex; align-items:center; gap:.4rem; height:32px; width:240px; max-width:100%;
      background:var(--card-bg); border:1px solid var(--border-color); border-radius:var(--r-sm,8px); padding:0 .5rem;
      transition:border-color 120ms var(--ease-standard); }
    .so-search:focus-within { border-color:var(--action); box-shadow:0 0 0 3px var(--action-ring); }
    .so-search > i { color:var(--text-faint); font-size:var(--fs-sm,.85rem); flex-shrink:0; }
    .so-search input { flex:1; min-width:0; border:none !important; outline:none !important; box-shadow:none !important;
      background:transparent; font-size:.8rem; color:var(--text-main); padding:0; height:28px; }
      .so-search input:focus-visible { outline: 2px solid var(--focus-ring) !important; outline-offset: -2px !important; }
    .so-search input::placeholder { color:var(--text-faint); }
    .so-search-clear { background:transparent; border:none; width:20px; height:20px; border-radius:4px; flex-shrink:0;
      color:var(--text-faint); cursor:pointer; display:grid; place-items:center; font-size:var(--fs-xs,.75rem); }
    .so-search-clear:hover { color:var(--text-main); background:var(--hover-bg); }
    .so-matrix-empty { text-align:center; color:var(--text-muted); padding:1.5rem; }
    .so-matrix-wrap { overflow-x:auto; border:1px solid var(--border-color); border-radius:var(--r-md); }
    .so-matrix { border-collapse:separate; border-spacing:0; font-size:.78rem; white-space:nowrap; min-width:100%; --so-h1:2.15rem; }
    /* Reglas horizontales solamente; verticales SOLO en fronteras de grupo (look de reporte, no de hoja de cálculo). */
    .so-matrix th, .so-matrix td { border-bottom:1px solid var(--border-color); padding:.34rem .6rem; }
    .so-matrix thead th { background:var(--layout-bg); font-weight:700; text-align:center; position:sticky; top:0; z-index:2; }
    /* Header de 2 niveles: la sub-fila (Cajas/Monto) baja bajo la fila de grupos, si no se solapan al hacer scroll. */
    .so-matrix thead tr:first-child th { height:var(--so-h1); top:0; }
    .so-matrix thead tr:nth-child(2) th { top:var(--so-h1); border-bottom:2px solid var(--border-color); }
    .so-matrix thead th.c0, .so-matrix thead th.c1 { text-align:left; }
    .so-matrix thead th.c2 { text-align:right; }
    .so-matrix thead th.grp { text-align:center; font-size:.72rem; border-right:1px solid var(--border-color); }
    .so-matrix thead th.grp.tot { background:var(--surface-selected-bg); }
    /* Cross-filter (C): el encabezado de columna acota a esa sucursal al hacer clic. */
    .so-matrix thead th.grp.so-col-click { cursor:pointer; }
    .so-matrix thead th.grp.so-col-click:hover { color:var(--action); background:var(--surface-hover-bg); }
    .so-matrix thead th.grp.is-picked { color:var(--action); background:var(--action-soft,var(--surface-selected-bg)); }
    .so-col-flag { font-size:.62rem; margin-left:.3rem; }
    /* Sub-headers Cajas/Monto: micro-label alineado a su número. */
    .so-matrix .sub { font-size:.66rem; font-weight:700; color:var(--text-muted); text-transform:uppercase; letter-spacing:.04em; text-align:right; }
    /* Separador continuo en cada frontera de grupo-sucursal (fin de cada Monto). */
    .so-matrix .m { border-right:1px solid var(--border-color); }
    /* Números: Cajas = secundario (muted), Monto = primario (fuerte). */
    .so-matrix td.n { text-align:right; font-variant-numeric:tabular-nums; min-width:64px; }
    .so-matrix td.n:not(.m):not(.b) { color:var(--text-muted); }
    .so-matrix td.name { max-width:280px; overflow:hidden; text-overflow:ellipsis; }
    /* RS.3 — marca de producto a granel: su cantidad va en kg, no en cajas. */
    .so-kg-tag { display:inline-block; margin-left:.4rem; font-size:.62rem; font-weight:700; text-transform:uppercase;
      letter-spacing:.04em; color:var(--text-muted); border:1px solid var(--border-color); border-radius:var(--r-xs,4px);
      padding:.02rem .28rem; vertical-align:middle; }
    /* [UXC.1] Las plazas no coinciden en el factor de caja: se marca, no se promedia. */
    .so-uxc-warn { font-weight:700; color:var(--warning-fg,#b45309); cursor:help; }
    /* [SO.U] El rotulo de la unidad, pegado a la cifra y en tono secundario: acompana, no compite. */
    .so-u { margin-left:.22rem; font-size:.62rem; font-weight:600; color:var(--text-muted);
      text-transform:lowercase; letter-spacing:.02em; }
    .so-matrix td.mono { font-family:var(--font-mono); font-size:.74rem; }
    .so-matrix td.b { font-weight:700; }
    /* Bloque congelado: identidad del producto; divisores internos suaves + sombra de borde. */
    .so-matrix .frz { position:sticky; background:var(--card-bg); z-index:1; }
    .so-matrix thead .frz { z-index:3; }
    .so-matrix .c0, .so-matrix .c1 { border-right:1px solid var(--border-color); }
    .so-matrix .c0 { left:0; } .so-matrix .c1 { left:70px; } .so-matrix .c2 { left:350px; }
    .so-matrix .c2 { box-shadow:6px 0 6px -4px rgba(0,0,0,.16); }
    /* Resumen mensual: única columna congelada (Mes) → borde + sombra propios. */
    .so-matrix .c0.only { border-right:1px solid var(--border-color); box-shadow:6px 0 6px -4px rgba(0,0,0,.16); text-align:left; min-width:120px; }
    /* Columna TOTAL: resumen destacado (tinte + borde izquierdo marcado, header→foot). */
    .so-matrix tbody td:last-child, .so-matrix tbody td:nth-last-child(2),
    .so-matrix tfoot td:last-child, .so-matrix tfoot td:nth-last-child(2) { background:var(--surface-selected-bg); }
    .so-matrix tbody td:nth-last-child(2),
    .so-matrix tfoot td:nth-last-child(2),
    .so-matrix thead tr:first-child th.tot,
    .so-matrix thead tr:nth-child(2) th:nth-last-child(2) { border-left:2px solid var(--border-color); }
    .so-matrix tbody tr:hover td:not(.frz) { background:var(--table-hover); }
    .so-matrix tbody tr:hover td.frz { background:var(--hover-bg); }
    /* Reporte general: filas de empresa clicables (drill a productos). */
    .so-matrix tbody tr.so-drill { cursor:pointer; }
    .so-matrix tbody tr.so-drill:hover td.frz.c1 { color:var(--action); }
    .so-matrix tfoot td { position:sticky; bottom:0; background:var(--surface-selected-bg); font-weight:700; z-index:2; }
    /* Skeleton de carga (mientras se genera el reporte) */
    .so-skel { display:flex; flex-direction:column; gap:1rem; }
    .so-skel-bar { height:2rem; width:min(420px,60%); border-radius:var(--r-sm); }
    .so-skel-card { height:104px; border-radius:var(--r-md); }
    .so-skel-table { display:flex; flex-direction:column; gap:.4rem; border:1px solid var(--border-color); border-radius:var(--r-md); padding:.75rem; }
    .so-skel-row { height:1.9rem; border-radius:var(--r-sm); }
    .shim { position:relative; overflow:hidden; background:var(--skeleton-bg); }
    .shim::after { content:''; position:absolute; inset:0; transform:translateX(-100%);
      background:linear-gradient(90deg,transparent,rgba(255,255,255,.22),transparent); animation:so-shim 1.2s infinite; }
    @keyframes so-shim { 100% { transform:translateX(100%); } }
    /* Congelado responsive: en móvil solo Código queda fijo (los px de c1/c2 comen el viewport). */
    @media (max-width:40rem) {
      .so-matrix .c1, .so-matrix .c2 { position:static; }
      .so-matrix .c2 { box-shadow:none; }
      .so-matrix .c0 { box-shadow:6px 0 6px -4px rgba(0,0,0,.16); }
    }
    @media (prefers-reduced-motion:reduce) { .shim::after { animation:none; } }
  `],
})
export class ComercialSellOutComponent {
  readonly reportTabs = REPORTES_GENERALES_TABS; // [NAV.8.1] la barra de SU apartado, no la tira combinada de 11
  readonly channelOpts = CHANNEL_OPTS;
  readonly modes: { key: PeriodMode; label: string }[] = [
    { key: 'month', label: 'Mes' },
    { key: 'quarter', label: 'Trimestre' },
    { key: 'year', label: 'Año' },
    { key: 'range', label: 'Rango' },
  ];
  readonly quarterOpts = [
    { label: 'Q1 (Ene–Mar)', value: 1 },
    { label: 'Q2 (Abr–Jun)', value: 2 },
    { label: 'Q3 (Jul–Sep)', value: 3 },
    { label: 'Q4 (Oct–Dic)', value: 4 },
  ];

  private readonly svc = inject(ComercialService);
  private readonly toast = inject(MessageService);
  private readonly destroyRef = inject(DestroyRef);
  /** `[MKT.69]` La misma pantalla montada en `/mkt/sell-out` (data `casa: 'mkt'`): sin la barra de Comercial. */
  readonly enMkt = inject(ActivatedRoute).snapshot.data['casa'] === 'mkt';
  // Persistencia de filtros en localStorage (mismo patrón que /compras/pedido) →
  // se mantienen al cambiar de tab, navegar y hasta un reload completo.
  private static readonly FKEY = 'sell-out-filters:v1';

  brands = signal<SellOutBrandRow[]>([]);
  loadingBrands = signal(false);
  loading = signal(false);
  dl = signal<'' | 'xlsx' | 'pdf'>('');
  report = signal<SellOutReport | null>(null);

  // ── Paginación de la matriz (DESIGN §datos densos 7) ─────────────────────────
  // La matriz pintaba TODAS las filas: con una empresa grande son miles de <tr> ×
  // (columnas × 2 subcolumnas) → el DOM explota y el scroll se arrastra. El reporte
  // llega completo en un payload, así que la página se corta en cliente: el TOTAL del
  // pie NO se toca (viene de r.column_totals / r.grand_total, calculados en el server
  // sobre TODO el periodo) y el export XLSX sigue exportando el set completo.
  readonly page = signal(0);
  readonly pageSize = signal(50);
  readonly totalRows = computed(() => this.report()?.rows.length ?? 0);
  readonly pagedRows = computed(() => {
    const rows = this.report()?.rows ?? [];
    const from = this.page() * this.pageSize();
    return rows.slice(from, from + this.pageSize());
  });
  /** Lectura en llano de qué se está viendo (§Q.2), no sólo el total crudo. */
  readonly pageLabel = computed(() => {
    const total = this.totalRows();
    if (!total) return '';
    const from = this.page() * this.pageSize();
    return `${(from + 1).toLocaleString('es-MX')}–${Math.min(from + this.pageSize(), total).toLocaleString('es-MX')} de ${total.toLocaleString('es-MX')}`;
  });
  onPage(e: PaginatorState) {
    this.page.set(e.page ?? 0);
    this.pageSize.set(e.rows ?? 50);
  }
  readonly kpiItems = computed<MetricStripItem[]>(() => {
    const r = this.report();
    if (!r) return [];
    return [
      { label: 'Monto total', value: r.grand_total.monto, format: 'currency', sub: 'Sell-out del periodo' },
      // [U.7] Las cajas salen de v_unit_truth.metodo_cajas (dinero>peso>divisor verificado>declarar),
      // NO de "Unidades / UXC" (esa cascada se retiró: publicaba 716,742 piezas como cajas).
      { label: 'Cajas', value: r.grand_total.cajas, format: 'decimal1', sub: 'Venta convertida a caja' },
      // [VSO.14] Este KPI contaba RENGLONES y los rotulaba «Con venta en el periodo». Dejó de ser
      // cierto el día que el backend pasó a traer el CATÁLOGO COMPLETO por decisión de Edgar
      // (2026-07-15: «mostrar TODO producto activo, venta 0 permitido»), y nadie tocó la etiqueta.
      // Medido en prod con Hershey ago-2026: la pantalla decía **127** y con venta hubo **70** —
      // 58 renglones (45.3%) sin un peso. El número que se publica ahora es el que vendió, y el
      // renglonaje se declara al lado en vez de disfrazarse de venta.
      ...(() => {
        const conVenta = r.rows.filter((x) => Number(x.total?.monto ?? 0) !== 0).length;
        const sinVenta = r.rows.length - conVenta;
        const sub = r.row_dim === 'brand' ? 'Con venta · click para ver'
          : r.row_dim === 'month' ? 'Meses con venta'
            : sinVenta > 0 ? `Con venta · ${r.rows.length.toLocaleString('es-MX')} en la tabla (${sinVenta.toLocaleString('es-MX')} sin venta)`
              : 'Con venta en el periodo';
        return [{ label: this.rowNounCap(r), value: conVenta, sub }];
      })(),
      { label: 'Sucursales', value: r.coverage.branches_with_data.length, sub: r.columns.length + ' columnas' },
    ];
  });
  meta = signal<{ brand: string; period: string; channels: string } | null>(null);
  // Filtro por producto (SKU/descr) — server-side, aplica en TODAS las empresas.
  search = signal('');
  readonly skelRows = [0, 1, 2, 3, 4, 5, 6];
  readonly modeOpts = this.modes.map((m) => ({ label: m.label, value: m.key }));

  // form state
  brandId = signal<string | null>(null);
  periodMode = signal<PeriodMode>('month');
  // Medida visible en la matriz (display-only; el backend siempre trae cajas+monto).
  measure = signal<Measure>('ambas');
  readonly measureOpts = [
    { label: 'Cajas', value: 'cajas' },
    { label: 'Monto', value: 'monto' },
    { label: 'Ambas', value: 'ambas' },
  ];
  showCajas = computed(() => this.measure() !== 'monto');
  showMonto = computed(() => this.measure() !== 'cajas');
  grpColspan = computed(() => (this.measure() === 'ambas' ? 2 : 1));
  setMeasure(m: string) { this.measure.set(m as Measure); }

  // ─────────────── [SO.U] En qué UNIDAD se lee la cantidad ───────────────
  //
  // Pedido de Edgar (2026-09-12), el mismo que cerró `/compras/existencia`: *"aquí debería tener un
  // selector de en qué unidad de medida se quiere ver, y la unidad de medida. Nosotros siempre
  // usaremos por default cajas."*
  //
  // ⚠️ NO se confunde con "Medida": ésa elige QUÉ se mide (cantidad / dinero / las dos). Ésta elige
  // en qué unidad se expresa la cantidad, y son preguntas independientes.
  //
  // Las CAJAS de esta pantalla no salen de un divisor: salen del DINERO (ingreso ÷ precio de caja,
  // U.7) en el 87.8% del volumen, justamente porque `sales_daily.units` mezcla peldaños. La unidad
  // BASE es lo contrario: es `units` crudo, lo que el ERP registró, sin convertir nada. Cambiar de
  // unidad acá no recalcula — elige cuál de las dos cifras se muestra.
  readonly unidad = signal<'caja' | 'base'>('caja');

  // `[MKT.66]` «Agregar al Excel». Todo apagado por default: el reporte de los 13 puestos no cambia.
  readonly extras = signal<SellOutExtra[]>([]);
  readonly extraOpts: { value: SellOutExtra; label: string; desc: string }[] = [
    { value: 'vecinal', label: 'Vecinal en su propia columna', desc: 'En «Por plaza» separa la venta vecinal de la columna SUCURSAL, también en la tabla.' },
    { value: 'vendedores', label: 'Hoja Vendedores', desc: 'Mayoreo por vendedor, vecinal por ruta y reparto por sucursal.' },
    { value: 'promociones', label: 'Hoja Promociones', desc: 'Cada código de promoción. El monto es lo cobrado en esos renglones, no la venta del paquete.' },
    { value: 'clientes', label: 'Hoja Clientes distintos', desc: 'Por producto y canal, de la venta de Kepler con cliente. El mostrador sin cliente no se cuenta.' },
    { value: 'perdidos', label: 'Hoja Dejaron de comprar', desc: 'Clientes que compraron en el periodo anterior (mismo largo) y no en éste, con su vendedor.' },
    { value: 'neto', label: 'Monto neto de descuentos', desc: 'Una columna más junto al monto. No es «sin IVA».' },
  ];
  readonly esPlaza = computed(() => this.reportMode() === 'canal' && this.layout() === 'plaza');
  /** Lo marcado que aplica al formato actual («Vecinal aparte» sólo en «Por plaza»; el neto, sólo con monto). */
  readonly extrasActivos = computed(() => {
    const plaza = this.esPlaza();
    const conMonto = this.measure() !== 'cajas';
    return this.extras().filter((e) => (e !== 'vecinal' || plaza) && (e !== 'neto' || conMonto));
  });
  tieneExtra(v: SellOutExtra): boolean { return this.extras().includes(v); }
  toggleExtra(v: SellOutExtra): void {
    const cur = this.extras();
    this.extras.set(cur.includes(v) ? cur.filter((e) => e !== v) : [...cur, v]);
    this.saveFilters();
    // Sólo «Vecinal aparte» cambia la tabla; las hojas y el neto son del archivo.
    if (v === 'vecinal' && this.esPlaza() && this.report()) this.generate();
  }
  readonly unidadOpts = [
    { label: 'Cajas', value: 'caja' },
    { label: 'Unidad del ERP', value: 'base' },
  ];
  setUnidad(u: string) {
    this.unidad.set(u === 'base' ? 'base' : 'caja');
    this.saveFilters();
  }

  qtyHeader(): string { return this.unidad() === 'base' ? 'Unidad ERP' : 'Cajas'; }

  qtyTitulo(): string {
    return this.unidad() === 'base'
      ? 'Cantidad en la unidad BASE del ERP (la que el renglón realmente trae: piezas, kilos, '
        + 'paquetes…), sin convertir. ⛔ No es comparable entre ERPs: Kepler guarda la cantidad '
        + 'base y Wincaja la de su unidad de venta (ADR-055). Los totales siguen en cajas.'
      : 'Cantidad en CAJAS. En la mayor parte del volumen NO sale de dividir: sale del dinero '
        + '(ingreso ÷ precio de caja), que es inmune a la unidad de la cantidad. Es la única '
        + 'unidad comparable entre sucursales y entre los dos ERPs.';
  }

  /** La cantidad de UNA celda, en la unidad elegida. `·` = la celda no existe (no hubo venta). */
  qty(row: SellOutRow, key: string): string {
    const c = this.cell(row, key);
    if (!c) return '·';
    // `[MKT.65]` La celda que junta unidades distintas (PAQ de una sucursal con PZA de otra) no tiene cifra.
    if (this.unidad() === 'base' && c.unit_mixta) return '—';
    return this.unidad() === 'base'
      ? (c.units ?? 0).toLocaleString('es-MX', { maximumFractionDigits: 2 })
      : c.cajas.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  /**
   * El total de la FILA. En unidad base sólo se publica si TODAS las columnas de esa fila están en
   * la misma unidad; si la fila mezcla (Kepler con Wincaja), queda en raya — sumar paquetes con
   * piezas da un número que no está en ninguna unidad.
   */
  qtyTotal(row: SellOutRow): string {
    if (this.unidad() !== 'base') {
      return row.total.cajas.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    if (row.base_label_mixto) return '—';
    return (row.total.units ?? 0).toLocaleString('es-MX', { maximumFractionDigits: 2 });
  }

  /** El rótulo de la unidad base de la fila. Vacío = nadie la declara, y no se inventa. */
  rowUnit(row: SellOutRow): string { return row.base_label ?? ''; }

  /**
   * El rótulo DENTRO de la celda. Sólo aparece cuando hace falta para no engañar: en las filas que
   * mezclan unidades entre columnas. Medido en prod (ago-2026) son **el 49% de los renglones y el
   * 70% del dinero** — típicamente `PAQ` en las columnas Wincaja contra `PZA` en las Kepler. En
   * una fila homogénea el rótulo iría repetido en cada columna sin agregar nada: ahí va una sola
   * vez, en el total.
   */
  cellUnit(row: SellOutRow, key: string): string {
    if (this.unidad() !== 'base' || !row.base_label_mixto) return '';
    return this.cell(row, key)?.unit ?? '';
  }

  celdaTitulo(row: SellOutRow): string {
    if (this.unidad() !== 'base') return '';
    if (row.base_label_mixto) {
      return 'Las columnas de este renglón NO están en la misma unidad (mezcla Kepler, que guarda '
        + 'la cantidad base, con Wincaja, que guarda la de su unidad de venta). Cada celda es '
        + 'correcta en SU unidad; el total de la fila no se publica por eso.';
    }
    return row.base_label
      ? `Cantidad en ${row.base_label}, tal como la registró el ERP.`
      : 'Ninguna fuente declara en qué unidad está esta cantidad. Se muestra el número crudo del '
        + 'ERP, sin rótulo: inventarle uno sería peor que no tenerlo.';
  }

  totalFilaTitulo(row: SellOutRow): string {
    if (this.unidad() !== 'base') return 'Total de la fila, en cajas.';
    return row.base_label_mixto
      ? 'Sin total en unidad base: las columnas de esta fila están en unidades distintas.'
      : this.celdaTitulo(row);
  }

  pieTitulo(): string {
    return this.unidad() === 'base'
      ? 'Los totales van SIEMPRE en cajas, también cuando la matriz se lee en la unidad del ERP: '
        + 'una columna suma productos distintos (piezas con kilos con paquetes) y ahí no hay una '
        + 'sola unidad que nombrar. La caja sí es común a todos.'
      : '';
  }
  // RS — filtro de promos: sin (default, excluye marcadores $0.01) / solo / todo.
  promo = signal<'sin' | 'solo' | 'todo'>('sin');
  readonly promoOpts = [
    { label: 'Sin promos', value: 'sin' },
    { label: 'Solo promos', value: 'solo' },
    { label: 'Todo', value: 'todo' },
  ];
  setPromo(p: string) { this.promo.set(p as 'sin' | 'solo' | 'todo'); this.generate(); }
  // RS — CONCENTRADO: colapsa el detalle y muestra UN total consolidado por dimensión.
  // '' = off (matriz normal). 'ruta' además acota el alcance al canal ruta.
  concentrar = signal<'' | 'ruta' | 'canal' | 'sucursal' | 'empresa'>('');
  readonly concentrarOpts = [
    { label: 'Ninguno', value: '' },
    { label: 'Ruta', value: 'ruta' },
    { label: 'Canal', value: 'canal' },
    { label: 'Sucursal', value: 'sucursal' },
    { label: 'Empresa', value: 'empresa' },
  ];
  setConcentrar(v: string) {
    const c = v as '' | 'ruta' | 'canal' | 'sucursal' | 'empresa';
    // Sincronía: "Concentrar por ruta" acota a ruta → toma la dimensión Canal (limpia el multiselect
    // para no dejar dos filtros de canal en conflicto). Los demás concentrados no filtran.
    if (c === 'ruta' && this.channels().length) this.channels.set([]);
    this.concentrar.set(c);
    this.generate();
  }
  /**
   * [VP.0.3] Los eslabones que fallan, para que el aviso nombre algo accionable ("la MV de Kepler
   * lleva 3 días") y no un genérico "hay rezago" que nadie sabe a quién escalar.
   */
  staleLanes(r: SellOutReport) { return (r.freshness?.inputs || []).filter((i) => i.stale); }

  private readonly concLabels: Record<string, string> = { ruta: 'Rutas', canal: 'Canales', sucursal: 'Sucursales', empresa: 'Empresas' };
  concentrarLabel = computed(() => (this.concLabels[this.concentrar()] ?? '').toUpperCase());
  concentradoNoun = computed(() => this.concLabels[this.concentrar()] ?? '');
  concentradoCount = computed(() => {
    const r = this.report(); const dim = this.concentrar();
    if (!r || !dim) return 0;
    if (dim === 'canal') return new Set(r.columns.map((c) => c.channel).filter(Boolean)).size;
    if (dim === 'sucursal' || dim === 'ruta') return new Set(r.columns.map((c) => c.branch_code)).size;
    return r.row_dim === 'brand' ? r.rows.length : 1; // empresa
  });
  // RS.2 — vista del reporte: por producto (default) / mes en columnas / resumen mensual.
  view = signal<SellOutView>('product');
  readonly viewOpts = [
    { label: 'Por producto', value: 'product' },
    { label: 'Mes en columnas', value: 'month_columns' },
    { label: 'Resumen mensual', value: 'month_summary' },
  ];
  setView(v: string) { this.view.set(v as SellOutView); this.generate(); }
  monthDate: Date = new Date();
  rangeDates: Date[] | null = null;
  quarter = 1;
  year = new Date().getFullYear();
  // Signals (no campos planos) para que los chips de "filtros activos" reaccionen.
  channels = signal<string[]>([]);
  warehouses = signal<string[]>([]);
  byChannel = false; // default = trabajo "Sucursales" (una columna por plaza, sin abrir canal)
  includeZeros = false;
  /** [VSO.1] Los canales los declara el backend (`analytics.sellout_channel_map`), no este archivo.
   *  `CHANNEL_SEL_OPTS` queda SÓLO como respaldo para el primer pintado y para un backend viejo. */
  channelSelOpts = signal(CHANNEL_SEL_OPTS);

  warehouseOpts = signal<SellOutWarehouseRow[]>([]);
  loadingWarehouses = signal(false);

  // ── Entrada por pregunta (B): el trabajo elegido fija reportMode + agrupado ──
  job = signal<SellOutJob>('sucursales');
  readonly jobOpts: { value: SellOutJob; label: string; desc: string }[] = [
    { value: 'sucursales', label: 'Sucursales', desc: 'Comparar plazas entre sí' },
    { value: 'canales',    label: 'Canales',    desc: 'Mostrador · Ruta · Vecinal · Mayoreo' },
    { value: 'vendedores', label: 'Vendedores', desc: 'Por persona y ruta' },
    { value: 'objetivo',   label: 'vs Objetivo', desc: 'Avance contra la meta del mes' },
  ];
  // "Opciones de vista" plegable (medida/formato/vista/promos/concentrar/sin-venta).
  viewOpen = signal(false);

  // vs Objetivo (BI.9) — reusa el endpoint de metas; tabla Meta/Real/Avance por sucursal.
  targetsReport = signal<SelloutTargetsReport | null>(null);
  loadingTargets = signal(false);
  readonly targetMonthLabel = computed(() => {
    const m = (this.curTo || this.curFrom).slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(m)) return '';
    const [y, mo] = m.split('-');
    const names = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    return `${names[+mo - 1]} ${y}`;
  });
  barPct(b: SelloutTargetRow): number { return Math.min(100, Math.max(0, (b.pct ?? 0) * 100)); }
  targetTone(b: SelloutTargetRow): 'ok' | 'warn' | 'bad' {
    const p = b.pct ?? 0;
    return p >= 0.95 ? 'ok' : p >= 0.8 ? 'warn' : 'bad';
  }

  // Vendedores como opciones planas del multiselect (aplana el árbol de vendedores).
  readonly vendorOptions = computed(() =>
    this.vendorTree().flatMap((g) => g.leaves.map((l) => ({ label: `${l.name} · ${g.group_label}`, value: this.leafToken(g, l) }))));
  readonly vendorSelArray = computed(() => Array.from(this.selectedCells()));

  /**
   * SINCRONÍA DE FILTROS — canal EFECTIVO: la única fuente de verdad de qué canales van al backend.
   * `buildParams` Y los chips leen de acá, así el chip NUNCA miente. `Concentrar por ruta` acota a
   * ruta (comportamiento histórico), pero acá queda declarado en vez de pisar en silencio el Canal.
   */
  readonly effectiveChannels = computed<string[]>(() =>
    this.concentrar() === 'ruta' ? ['ruta'] : this.channels(),
  );

  /**
   * Chips de "filtros activos" (C): reflejan el REQUEST EFECTIVO, no las señales crudas — venga del
   * dropdown, del preset del trabajo, de un clic en el cuadro o de `concentrar`. Removibles → limpian
   * ESE filtro y regeneran. (Sincronía: si algo pisa a otro, el chip lo dice.)
   */
  readonly activeChips = computed<{ kind: string; type: string; label: string; key: string }[]>(() => {
    const out: { kind: string; type: string; label: string; key: string }[] = [];
    const bid = this.brandId();
    if (bid) out.push({ kind: 'brand', type: 'Empresa', label: this.brands().find((b) => b.id === bid)?.nombre ?? '—', key: bid });
    for (const w of this.warehouses()) out.push({ kind: 'wh', type: 'Sucursal', label: this.warehouseOpts().find((o) => o.code === w)?.name ?? w, key: w });
    const forcedRuta = this.concentrar() === 'ruta';
    for (const c of this.effectiveChannels()) {
      const lbl = this.channelSelOpts().find((o) => o.value === c)?.label ?? c;
      out.push(forcedRuta && c === 'ruta'
        ? { kind: 'conc', type: 'Concentrado', label: lbl, key: c }
        : { kind: 'ch', type: 'Canal', label: lbl, key: c });
    }
    for (const t of this.selectedCells()) {
      const isVen = this.reportMode() === 'vendedor';
      const label = isVen ? (this.vendorOptions().find((o) => o.value === t)?.label ?? t) : t;
      out.push({ kind: 'cell', type: isVen ? 'Vendedor' : 'Avanzado', label, key: t });
    }
    if (this.search()) out.push({ kind: 'search', type: 'SKU', label: this.search(), key: this.search() });
    return out;
  });
  removeChip(c: { kind: string; key: string }): void {
    switch (c.kind) {
      case 'brand': this.brandId.set(null); break;
      case 'wh': this.warehouses.set(this.warehouses().filter((x) => x !== c.key)); break;
      case 'ch': this.channels.set(this.channels().filter((x) => x !== c.key)); break;
      case 'conc': this.concentrar.set(''); break; // el chip forzado por "Concentrar por ruta"
      case 'cell': { const s = new Set(this.selectedCells()); s.delete(c.key); this.selectedCells.set(s); break; }
      case 'search': this.search.set(''); break;
    }
    this.generate();
  }

  // RS.4 — modo del reporte + slicer jerárquico (CANAL o VENDEDOR). Lo fija el trabajo (setJob).
  reportMode = signal<'canal' | 'vendedor'>('canal');
  // RS.13 — formato de columnas: 'detalle' (dinámico) o 'plaza' (formato estándar plaza×tipo).
  layout = signal<'detalle' | 'plaza'>('detalle');
  readonly layoutOpts = [
    { label: 'Detalle', value: 'detalle' },
    { label: 'Por plaza', value: 'plaza' },
  ];
  setLayout(v: string) {
    const l = v as 'detalle' | 'plaza';
    this.layout.set(l);
    // El formato estándar es en CAJAS, por producto, con TODOS los SKUs (incluye sin venta).
    if (l === 'plaza') { this.measure.set('cajas'); this.includeZeros = true; this.view.set('product'); this.concentrar.set(''); }
    this.generate();
  }
  canalTree = signal<SellOutTreeGroup[]>([]);
  vendorTree = signal<SellOutTreeGroup[]>([]);
  activeTree = computed(() => (this.reportMode() === 'vendedor' ? this.vendorTree() : this.canalTree()));
  // tokens seleccionados ("<canal|grupo>|<code>"). Vacío = todos.
  selectedCells = signal<Set<string>>(new Set());
  slicerOpen = signal(false);
  readonly selectedCount = computed(() => this.selectedCells().size);
  // "About" plegable: qué filtra cada control (los filtros y la tabla derivan del MISMO
  // universo `analytics.v_sellout_daily`, acotado al periodo → lo que ves en el slicer suma
  // en la matriz, sin doble conteo Kepler↔Wincaja).
  aboutOpen = signal(false);

  private curFrom = '';
  private curTo = '';

  yearOpts = computed(() => {
    const y = new Date().getFullYear();
    return [y, y - 1, y - 2, y - 3];
  });

  constructor() {
    const now = new Date();
    // Default = mes anterior (cerrado). El mes en curso casi no tiene venta
    // consolidada todavía → arrancar ahí daba "sin venta" en todas las marcas.
    this.monthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    this.year = this.monthDate.getFullYear();
    this.quarter = Math.floor(this.monthDate.getMonth() / 3) + 1;
    // Restaura los filtros guardados (sobrevive cambio de tab / navegación / reload);
    // re-consulta fresco. Si es la 1ra vez → defaults de arriba.
    this.restoreFilters();
    this.syncPeriod();
    this.loadBrands();
    this.loadWarehouses();
    this.loadChannelOpts();
    this.loadTrees();
    // Al entrar: despacha según el trabajo restaurado (matriz general, o metas si era 'objetivo').
    if (this.job() === 'objetivo') this.loadTargets(); else this.generate();
  }

  /**
   * [VSO.1] Trae los canales de NEGOCIO del resolvedor. Si el backend es viejo o falla, se queda
   * con el respaldo estático — degradar es correcto; lo que no puede pasar es que el filtro ofrezca
   * un vocabulario que el reporte ya no habla (así se perdieron $21.4M de Mayoreo Kepler).
   */
  private loadChannelOpts(): void {
    this.svc.sellOutChannels().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => { if (r?.channels?.length) this.channelSelOpts.set(r.channels); },
      error: () => { /* respaldo estático ya cargado */ },
    });
  }

  // Los árboles se piden ACOTADOS AL RANGO (from/to) → sus hojas reflejan exactamente lo que el reporte
  // muestra para el periodo elegido (sintonía filtros↔datos). PERF: se piden BAJO DEMANDA (abrir
  // "Avanzado" o entrar a modo Vendedor), no en cada carga. Antes se pedían LOS DOS siempre
  // (canales + vendors) aunque el slicer estuviera cerrado y el modo fuera canal → 3 escaneos del
  // universo desperdiciados por load y por cambio de periodo. NO afecta el reporte: los árboles sólo
  // pueblan la UI de filtros (slicer + multiselect de Vendedor), nunca la matriz/totales.
  private treeRangeKey = { canal: '', vendedor: '' };
  private rangeKey(): string { return `${this.curFrom}|${this.curTo}`; }

  private ensureCanalTree(): void {
    const k = this.rangeKey();
    if (!this.curFrom || !this.curTo || this.treeRangeKey.canal === k) return;
    this.treeRangeKey.canal = k;
    this.svc.sellOutCanales(this.curFrom, this.curTo).pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (t) => { this.canalTree.set(t); if (this.reportMode() === 'canal') this.pruneStaleCells(); },
                   error: () => { this.treeRangeKey.canal = ''; } });
  }
  private ensureVendorTree(): void {
    const k = this.rangeKey();
    if (!this.curFrom || !this.curTo || this.treeRangeKey.vendedor === k) return;
    this.treeRangeKey.vendedor = k;
    this.svc.sellOutVendors(this.curFrom, this.curTo).pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (t) => { this.vendorTree.set(t); if (this.reportMode() === 'vendedor') this.pruneStaleCells(); },
                   error: () => { this.treeRangeKey.vendedor = ''; } });
  }

  /** Carga los árboles que la UI necesita AHORA + refresca los YA cargados al cambiar de rango.
   *  Los que nadie abrió no se piden. Se llama en el constructor y en cada cambio de periodo. */
  private loadTrees() {
    const hadCanal = this.treeRangeKey.canal !== '';
    const hadVendor = this.treeRangeKey.vendedor !== '';
    this.treeRangeKey = { canal: '', vendedor: '' }; // el rango pudo cambiar → invalida el cache
    // Vendedor: el multiselect de Vendedor está visible en modo vendedor → necesita el árbol ya.
    if (this.reportMode() === 'vendedor' || hadVendor) this.ensureVendorTree();
    // Canal: el árbol vive detrás de "Avanzado" (lazy). Sólo eager si ya estaba cargado (slicer
    // abierto) o si hay celdas restauradas que podar/etiquetar.
    if (hadCanal || this.selectedCells().size) this.ensureCanalTree();
  }

  /** Abre/cierra "Avanzado" y, al abrir, garantiza el árbol del modo activo (lazy-load). */
  toggleSlicer(): void {
    const open = !this.slicerOpen();
    this.slicerOpen.set(open);
    if (open) { if (this.reportMode() === 'vendedor') this.ensureVendorTree(); else this.ensureCanalTree(); }
  }

  /**
   * Poda celdas seleccionadas que YA NO existen en el árbol vigente (p.ej. una sucursal de
   * Mayoreo guardada antes de que el slicer pasara a vendedores → token colgado que filtra
   * a $0). Si algo cambió, re-genera. Conserva los comodines 'grupo|*'.
   */
  private pruneStaleCells() {
    const cur = this.selectedCells();
    if (!cur.size) return;
    const tree = this.reportMode() === 'vendedor' ? this.vendorTree() : this.canalTree();
    if (!tree.length) return;
    const valid = new Set<string>();
    for (const g of tree) for (const l of g.leaves) valid.add(this.leafToken(g, l));
    const next = new Set([...cur].filter((t) => t.endsWith('|*') || valid.has(t)));
    if (next.size !== cur.size) { this.selectedCells.set(next); this.generate(); }
  }

  /**
   * Entrada por pregunta (B): cada trabajo fija reportMode + agrupado por default, SIN esconder
   * controles (los filtros limpios quedan disponibles). No borra empresa/periodo/SKU — sólo
   * reencuadra. 'objetivo' pide las metas del mes en curso.
   */
  setJob(j: SellOutJob) {
    if (this.job() === j) return;
    this.job.set(j);
    switch (j) {
      case 'sucursales': // comparación limpia entre plazas: una columna por sucursal
        this.reportMode.set('canal'); this.byChannel = false; this.concentrar.set(''); this.layout.set('detalle');
        this.selectedCells.set(new Set());
        break;
      case 'canales': // abre las columnas por canal
        this.reportMode.set('canal'); this.byChannel = true; this.concentrar.set(''); this.layout.set('detalle');
        this.selectedCells.set(new Set());
        break;
      case 'vendedores':
        this.reportMode.set('vendedor'); this.selectedCells.set(new Set());
        this.ensureVendorTree(); // el multiselect de Vendedor necesita el árbol ya (lazy antes = vacío)
        break;
      case 'objetivo':
        this.loadTargets(); return; // no dispara el reporte matriz
    }
    this.generate();
  }

  /** vs Objetivo — reusa `sell-out/targets` (mes del periodo en curso). */
  private loadTargets() {
    this.syncPeriod();
    const month = (this.curTo || this.curFrom).slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month)) return;
    this.loadingTargets.set(true);
    this.svc.sellOutTargets(month).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (t) => { this.targetsReport.set(t); this.loadingTargets.set(false); },
      error: () => { this.loadingTargets.set(false); this.targetsReport.set(null); },
    });
  }

  /** Cambio en un multiselect visible (Sucursal/Canal): usar la vía SIMPLE limpia el árbol
   *  avanzado (`cells`) para no mezclar dos filtros de la misma dimensión, y regenera. */
  onFilterMultiChange() {
    if (this.selectedCells().size) this.selectedCells.set(new Set());
    this.generate();
  }
  /** Cambio en el multiselect de CANAL: además, si estaba "Concentrar por ruta" (que acota a ruta)
   *  lo suelta — el usuario ahora elige canal explícito. Sincronía: una vía activa por dimensión. */
  onChannelMultiChange() {
    if (this.concentrar() === 'ruta') this.concentrar.set('');
    this.onFilterMultiChange();
  }
  /** Selección del multiselect de Vendedor → escribe los tokens `grupo|code` en selectedCells.
   *  Regenera al cerrar el panel (onPanelHide), no en cada toggle. */
  onVendorSel(vals: string[]) { this.selectedCells.set(new Set(vals ?? [])); }

  // ── Cross-filter (C): clic en el encabezado de columna acota a esa sucursal ──
  /** La columna es clicable sólo cuando su `branch_code` es un almacén real (modo canal, no plaza). */
  canCrossFilter(c: { branch_code: string }): boolean {
    return this.reportMode() === 'canal' && this.layout() !== 'plaza'
      && !!c.branch_code && this.warehouseOpts().some((o) => o.code === c.branch_code);
  }
  isBranchPicked(c: { branch_code: string }): boolean { return this.warehouses().includes(c.branch_code); }
  toggleColBranch(c: { branch_code: string }) {
    const cur = this.warehouses();
    this.warehouses.set(cur.includes(c.branch_code) ? cur.filter((x) => x !== c.branch_code) : [...cur, c.branch_code]);
    this.onFilterMultiChange();
  }

  // Token de una hoja: canal usa leaf.channel; vendedor usa el grupo.
  leafToken(g: SellOutTreeGroup, leaf: { channel?: string; code: string }): string {
    return `${(leaf.channel ?? g.group)}|${leaf.code}`.toLowerCase();
  }
  isLeafSel(g: SellOutTreeGroup, leaf: { channel?: string; code: string }): boolean {
    return this.selectedCells().has(this.leafToken(g, leaf));
  }
  toggleLeaf(g: SellOutTreeGroup, leaf: { channel?: string; code: string }) {
    const s = new Set(this.selectedCells());
    const t = this.leafToken(g, leaf);
    s.has(t) ? s.delete(t) : s.add(t);
    this.selectedCells.set(s);
  }
  groupAllSel(g: SellOutTreeGroup): boolean {
    return g.leaves.length > 0 && g.leaves.every((l) => this.isLeafSel(g, l));
  }
  toggleGroup(g: SellOutTreeGroup) {
    const s = new Set(this.selectedCells());
    const all = this.groupAllSel(g);
    for (const l of g.leaves) { const t = this.leafToken(g, l); all ? s.delete(t) : s.add(t); }
    this.selectedCells.set(s);
  }
  clearCells() { this.selectedCells.set(new Set()); this.generate(); }

  /** Restablece TODOS los filtros a los defaults (empresa, periodo, medida, promos, celdas,
   *  búsqueda, concentrado, vista, modo) y borra lo persistido. Luego regenera. */
  resetFilters(): void {
    this.brandId.set(null);
    this.search.set('');
    this.promo.set('sin');
    this.concentrar.set('');
    this.view.set('product');
    this.reportMode.set('canal');
    this.layout.set('detalle');
    this.measure.set('ambas');
    this.unidad.set('caja');   // [SO.U] el default es CAJAS, siempre
    this.periodMode.set('month');
    this.selectedCells.set(new Set());
    this.channels.set([]);
    this.warehouses.set([]);
    this.byChannel = false; // default = trabajo "Sucursales" (una columna por plaza)
    this.includeZeros = false;
    this.rangeDates = null;
    this.job.set('sucursales');
    // Periodo default = mes anterior cerrado (igual que el constructor).
    const now = new Date();
    this.monthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    this.year = this.monthDate.getFullYear();
    this.quarter = Math.floor(this.monthDate.getMonth() / 3) + 1;
    try { localStorage.removeItem(ComercialSellOutComponent.FKEY); } catch { /* no-op */ }
    this.syncPeriod();
    this.generate();
  }
  /** Aplicar el árbol AVANZADO (`cells` = canal|almacén). Sincronía: el avanzado abarca sucursal Y
   *  canal por hoja, así que toma esas dimensiones — limpia los multiselect simples y el concentrar-ruta
   *  para no combinar dos filtros de lo mismo (que en el backend se AND-ean y confunden). */
  applyCells() {
    if (this.selectedCells().size && this.reportMode() === 'canal') {
      if (this.warehouses().length) this.warehouses.set([]);
      if (this.channels().length) this.channels.set([]);
      if (this.concentrar() === 'ruta') this.concentrar.set('');
    }
    this.slicerOpen.set(false);
    this.generate();
  }

  /** Autocomplete de producto (todas las empresas): al elegir uno, filtra por su SKU y regenera.
   *  Al elegir un SKU específico ponemos Promos en "Todo" — el usuario pidió ESE producto, así que
   *  no debe esconderlo el filtro default "Sin promos" si resulta ser un marcador de promo ($0.01). */
  onProductPick(hit: ProductHit | null): void {
    this.search.set(hit ? (hit.sku || hit.label) : '');
    if (hit && this.promo() === 'sin') this.promo.set('todo');
    this.generate();
  }

  /** Drill del reporte general: click en una empresa → detalle de sus productos. */
  drillBrand(row: { product_id: string }): void {
    if (!row.product_id) return;
    this.brandId.set(row.product_id);
    this.generate();
  }

  private loadBrands() {
    this.loadingBrands.set(true);
    this.svc.sellOutBrands()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (b) => { this.brands.set(b); this.loadingBrands.set(false); },
        error: () => { this.loadingBrands.set(false); this.toast.add({ severity: 'error', summary: 'Error al cargar empresas' }); },
      });
  }

  private loadWarehouses() {
    this.loadingWarehouses.set(true);
    this.svc.sellOutWarehouses(this.curFrom, this.curTo)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (w) => { this.warehouseOpts.set(w); this.loadingWarehouses.set(false); },
        error: () => { this.loadingWarehouses.set(false); },
      });
  }

  setMode(m: string) { this.periodMode.set(m as PeriodMode); this.refreshPeriod(); }

  /** Cambio de periodo/selector → recalcula rango y RE-GENERA solo (como Vista/Promos),
   *  salvo rango incompleto (from/to vacíos → espera a que el usuario complete + Generar). */
  refreshPeriod() {
    this.syncPeriod();
    if (this.curFrom && this.curTo) {
      // Filtros y datos van juntos: al mover el rango, re-pedí los árboles/almacenes acotados y re-generá.
      this.loadWarehouses();
      this.loadTrees();
      if (this.job() === 'objetivo') this.loadTargets(); else this.generate();
    }
  }

  private iso(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  /** Recalcula from/to según el modo de periodo activo. */
  syncPeriod() {
    const mode = this.periodMode();
    if (mode === 'month' && this.monthDate) {
      const d = this.monthDate;
      this.curFrom = this.iso(new Date(d.getFullYear(), d.getMonth(), 1));
      this.curTo = this.iso(new Date(d.getFullYear(), d.getMonth() + 1, 0));
    } else if (mode === 'quarter') {
      const m0 = (this.quarter - 1) * 3;
      this.curFrom = this.iso(new Date(this.year, m0, 1));
      this.curTo = this.iso(new Date(this.year, m0 + 3, 0));
    } else if (mode === 'year') {
      this.curFrom = this.iso(new Date(this.year, 0, 1));
      this.curTo = this.iso(new Date(this.year, 11, 31));
    } else if (mode === 'range') {
      if (this.rangeDates?.[0] && this.rangeDates?.[1]) {
        this.curFrom = this.iso(this.rangeDates[0]);
        this.curTo = this.iso(this.rangeDates[1]);
      } else { this.curFrom = ''; this.curTo = ''; } // rango incompleto → no re-generar
    }
  }

  private fmtDMY(iso: string): string {
    const [y, m, d] = iso.split('-');
    return d ? `${d}/${m}/${y}` : iso;
  }

  private buildMeta(): { brand: string; period: string; channels: string } {
    const brand = this.brandId()
      ? (this.brands().find((b) => b.id === this.brandId())?.nombre ?? '—')
      : 'Todas las empresas';
    const period = this.curFrom === this.curTo
      ? this.fmtDMY(this.curFrom)
      : `${this.fmtDMY(this.curFrom)} – ${this.fmtDMY(this.curTo)}`;
    const channels = this.channels().length
      ? this.channels().map((c) => this.channelOpts.find((o) => o.value === c)?.label ?? c).join(', ')
      : 'Todos los canales';
    const productLabel = this.search() ? ` · SKU «${this.search()}»` : '';
    return { brand, period, channels: channels + productLabel };
  }

  private buildParams(): SellOutParams {
    return {
      brand_id: this.brandId() || undefined,
      from: this.curFrom,
      to: this.curTo,
      group_by: this.byChannel ? 'branch_channel' : 'branch',
      view: this.view(),
      channels: this.effectiveChannels().length ? this.effectiveChannels() : undefined,
      warehouses: this.warehouses().length ? this.warehouses() : undefined,
      cells: this.selectedCells().size ? Array.from(this.selectedCells()) : undefined,
      mode: this.reportMode(),
      include_zeros: this.includeZeros,
      search: this.search() || undefined,
      promo: this.promo() !== 'sin' ? this.promo() : undefined,
      layout: this.reportMode() === 'canal' && this.layout() === 'plaza' ? 'plaza' : undefined,
      // La matriz de pantalla filtra la medida en cliente, pero el XLSX/PDF se arma en el
      // server: sin mandarla, "Ambas" + "Por plaza" salía sin la columna de monto.
      measure: this.measure(),
      // [MKT.61] La unidad también viaja: el archivo sale en la que se lee en pantalla.
      unidad: this.unidad(),
      // [MKT.66] Lo marcado en «Agregar al Excel» que aplica a este formato.
      extras: this.extrasActivos().length ? this.extrasActivos() : undefined,
    };
  }

  /** Persiste TODOS los filtros. Fechas → ISO; Set → array (JSON-safe). */
  private saveFilters(): void {
    try {
      localStorage.setItem(ComercialSellOutComponent.FKEY, JSON.stringify({
        brandId: this.brandId(), periodMode: this.periodMode(), measure: this.measure(),
        unidad: this.unidad(), extras: this.extras(),
        promo: this.promo(), concentrar: this.concentrar(), view: this.view(),
        reportMode: this.reportMode(), layout: this.layout(), search: this.search(),
        selectedCells: Array.from(this.selectedCells()),
        monthDate: this.iso(this.monthDate),
        rangeDates: this.rangeDates?.map((d) => this.iso(d)) ?? null,
        quarter: this.quarter, year: this.year,
        channels: this.channels(), warehouses: this.warehouses(),
        byChannel: this.byChannel, includeZeros: this.includeZeros, job: this.job(),
      }));
    } catch { /* localStorage no disponible */ }
  }
  private restoreFilters(): void {
    try {
      const raw = localStorage.getItem(ComercialSellOutComponent.FKEY);
      if (!raw) return;
      const s = JSON.parse(raw);
      if (s.periodMode === 'month' || s.periodMode === 'quarter' || s.periodMode === 'year' || s.periodMode === 'range') this.periodMode.set(s.periodMode);
      if ('brandId' in s) this.brandId.set(s.brandId ?? null);
      if (s.measure === 'cajas' || s.measure === 'monto' || s.measure === 'ambas') this.measure.set(s.measure);
      // [SO.U] Sin nada guardado manda el default pedido: CAJAS.
      if (s.unidad === 'caja' || s.unidad === 'base') this.unidad.set(s.unidad);
      if (Array.isArray(s.extras)) this.extras.set(this.extraOpts.map((o) => o.value).filter((v) => s.extras.includes(v)));
      if (s.promo === 'sin' || s.promo === 'solo' || s.promo === 'todo') this.promo.set(s.promo);
      if (['', 'ruta', 'canal', 'sucursal', 'empresa'].includes(s.concentrar)) this.concentrar.set(s.concentrar);
      if (s.view === 'product' || s.view === 'month_columns' || s.view === 'month_summary') this.view.set(s.view);
      if (s.reportMode === 'canal' || s.reportMode === 'vendedor') this.reportMode.set(s.reportMode);
      if (s.layout === 'detalle' || s.layout === 'plaza') this.layout.set(s.layout);
      if (typeof s.search === 'string') this.search.set(s.search);
      if (Array.isArray(s.selectedCells)) this.selectedCells.set(new Set(s.selectedCells));
      // Parse LOCAL (no `new Date(iso)` que interpreta UTC → correría el mes en TZ MX).
      const parseLocal = (v: string): Date | null => {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
        return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
      };
      if (typeof s.monthDate === 'string') { const d = parseLocal(s.monthDate); if (d) this.monthDate = d; }
      if (Array.isArray(s.rangeDates)) {
        const ds = s.rangeDates.map((x: string) => parseLocal(x)).filter((d: Date | null): d is Date => !!d);
        this.rangeDates = ds.length ? ds : null;
      }
      if (typeof s.quarter === 'number') this.quarter = s.quarter;
      if (typeof s.year === 'number') this.year = s.year;
      // [VSO.1] Los filtros guardados traen el vocabulario viejo (`credito` por Mayoreo). El
      // backend lo normaliza igual, pero el multiselect no lo pintaría marcado — quedaría un
      // filtro ACTIVO e invisible, que es peor que uno que no se aplica.
      if (Array.isArray(s.channels)) this.channels.set(s.channels.map((c: string) => (c === 'credito' ? 'mayoreo' : c)));
      if (Array.isArray(s.warehouses)) this.warehouses.set(s.warehouses);
      if (typeof s.byChannel === 'boolean') this.byChannel = s.byChannel;
      if (typeof s.includeZeros === 'boolean') this.includeZeros = s.includeZeros;
      if (['sucursales', 'canales', 'vendedores', 'objetivo'].includes(s.job)) this.job.set(s.job);
    } catch { /* JSON inválido */ }
  }

  generate() {
    this.syncPeriod();
    if (!this.curFrom || !this.curTo) {
      this.toast.add({ severity: 'warn', summary: 'Elige un periodo' });
      return;
    }
    this.saveFilters();
    this.loading.set(true);
    const req = this.reportMode() === 'vendedor'
      ? this.svc.sellOutByVendor(this.buildParams())
      : this.svc.sellOut(this.buildParams());
    req
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => { this.report.set(r); this.page.set(0); this.meta.set(this.buildMeta()); this.loading.set(false); },
        // Al fallar: limpiar el reporte previo. Si no, quedaba el del periodo anterior en
        // pantalla y parecía que "ignoraba" el filtro (ej. elegir julio → seguía viéndose junio).
        error: (e) => {
          this.report.set(null);
          this.meta.set(null);
          this.loading.set(false);
          this.toast.add({ severity: 'error', summary: 'Error al generar', detail: e?.error?.message });
        },
      });
  }

  download(fmt: 'xlsx' | 'pdf') {
    if (!this.report()) return;
    this.dl.set(fmt);
    this.svc.sellOutDownload(this.buildParams(), fmt)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (resp) => {
          this.dl.set('');
          const blob = resp.body!;
          const cd = resp.headers.get('content-disposition') || '';
          const name = this.filenameFrom(cd, fmt);
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url; a.download = name; a.click();
          URL.revokeObjectURL(url);
        },
        error: () => { this.dl.set(''); this.toast.add({ severity: 'error', summary: `Error al descargar ${fmt.toUpperCase()}` }); },
      });
  }

  private filenameFrom(contentDisposition: string, fmt: string): string {
    const star = /filename\*=UTF-8''([^;]+)/i.exec(contentDisposition);
    if (star) { try { return decodeURIComponent(star[1]); } catch { /* noop */ } }
    const plain = /filename="?([^";]+)"?/i.exec(contentDisposition);
    if (plain) return plain[1];
    return `sell-out.${fmt}`;
  }

  colLabel(c: { branch_name: string; channel_label?: string; source_label?: string }): string {
    const base = c.channel_label ? `${c.branch_name} · ${c.channel_label}` : c.branch_name;
    return c.source_label ? `${base} · ${c.source_label}` : base;
  }

  /** Sustantivo de la fila según la vista (para conteos/labels). */
  rowNoun(r: SellOutReport): string {
    return r.row_dim === 'month' ? 'meses' : r.row_dim === 'brand' ? 'empresas' : 'productos';
  }
  rowNounCap(r: SellOutReport): string {
    return r.row_dim === 'month' ? 'Meses' : r.row_dim === 'brand' ? 'Empresas' : 'Productos';
  }
  matrixTitle(r: SellOutReport): string {
    return r.row_dim === 'month' ? 'Resumen mensual' : r.row_dim === 'brand' ? 'Detalle por empresa' : 'Detalle por producto';
  }

  cell(row: SellOutReport['rows'][number], key: string): SellOutCell | undefined {
    return row.cells[key];
  }

  /**
   * [UXC.1] Por qué el UxC dice lo que dice. Un guion sin explicación se lee igual que
   * "no aplica", y acá la diferencia importa: `≠` es *las plazas no coinciden* (488 productos)
   * y `—` es *nadie lo declara* (2,197). El número, cuando lo hay, trae su fuente.
   */
  uxcTitulo(row: SellOutReport['rows'][number]): string {
    if (row.unit_kind === 'weight') return 'Producto a granel: la cantidad va en kilos, no en cajas';
    if (row.uxc != null) return `${row.uxc} piezas por caja — las plazas con testigo coinciden`;
    if (row.uxc_veredicto === 'difiere_entre_plazas') {
      return row.uxc_rango
        ? `Las plazas no coinciden (${row.uxc_rango} piezas por caja). No se publica un número: sería inventar una moda`
        : 'Las plazas no coinciden en el factor de caja. No se publica un número';
    }
    if (row.uxc_veredicto === 'sin_testigo') return 'Ningún almacén declara el factor de caja para este producto';
    return 'Sin dato de factor de caja';
  }

  colTotal(r: SellOutReport, key: string) {
    return r.column_totals[key] ?? { cajas: 0, monto: 0 };
  }
}
