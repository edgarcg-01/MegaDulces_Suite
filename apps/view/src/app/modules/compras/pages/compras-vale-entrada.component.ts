import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, effect, inject, signal } from '@angular/core';
import { Location } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { SelectModule } from 'primeng/select';
import { InputTextModule } from 'primeng/inputtext';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { DatePickerModule } from 'primeng/datepicker';
import { filtrarPorBusqueda } from '@megadulces/ui-web';
import { warehouseName } from '@megadulces/contracts';
import {
  facturasPorSucursal,
  type AvisoConfirmadoEnBandeja, type BandejaValeEntrada, type DestinoDelVale, type FacturaPorRegistrar,
} from '@megadulces/contracts/http/supplier-delivery-notice';
import { PageTabsComponent } from '../../../shared/components/page-tabs/page-tabs.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { money } from '../../../shared/util/money.util';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { SegmentedComponent, type SegOption } from '../../../shared/components/segmented/segmented.component';
import { exportXlsx, type XlsxCol } from '../../../shared/export/xlsx-export';
import { AvisosEntregaService } from '../avisos-entrega.service';
import { VALE_ENTRADA_TABS } from '../cadena-compra-tabs';
import {
  SIN_RANGO_DIAS, camposDeAviso, camposDeFactura, cumpleFiltroKepler, enRangoDias, fechaLocalDeIso, filtroKeplerDeLaDireccion,
  diferenciaDelTicket, hayRangoDias, isoDeFechaLocal, rangoDeLaDireccion, sumaDelTicket, textoDelRango, type FiltroKepler, type RangoDias,
  type TicketDeFactura,
} from '../vale-entrada-filtros';

/** La sucursal piloto del vale (anexo R, DR37): la pantalla abre ahí si la persona la ve (DN4). */
export const SUCURSAL_PILOTO_VALE = '01';

export type VistaVale = 'pendientes' | 'confirmadas';

/** Una factura por registrar, lista para la tabla: ordenable por sus columnas. */
export interface FilaPorRegistrar {
  uuid: string;
  fecha: string;
  factura: string;
  proveedor: string;
  rfc: string;
  /** El ticket de la factura (Edgar, 2026-12-20): Subtotal, Descuento, Impuestos y Total, del CFDI. */
  subtotal: number | null;
  descuento: number | null;
  impuestos: number | null;
  total: number | null;
  /** OC abiertas del proveedor en la sucursal elegida (`null` en toda la red). */
  oc: number | null;
  destinos: DestinoDelVale[];
  /** A dónde lleva «Emparejar» con una sucursal elegida; `null` en toda la red. */
  destino: { sucursal: string; proveedor: string | null; puede: boolean } | null;
}

export interface FilaConfirmada extends AvisoConfirmadoEnBandeja, TicketDeFactura {
  factura: string;
  proveedor: string;
  aplicada: string;
}

const folioDe = (f: { serie: string | null; folio: string | null; uuid: string }) =>
  [f.serie, f.folio].filter(Boolean).join('-') || f.uuid.slice(0, 8).toUpperCase();

/** Días entre la emisión (día de México, ISO) y hoy en México. */
export function diasDesde(isoDia: string, hoyMx: string): number {
  return Math.max(0, Math.round((Date.parse(`${hoyMx}T12:00:00Z`) - Date.parse(`${isoDia}T12:00:00Z`)) / 86_400_000));
}

/**
 * Las facturas por registrar de una sucursal ('' = toda la red), ya como filas. Con sucursal, la fila lleva a dónde
 * empareja: el proveedor sólo si es UNO en esa sucursal (si son dos, la propuesta lo pregunta).
 */
export function filasPorRegistrar(pendientes: readonly FacturaPorRegistrar[], sucursal: string): FilaPorRegistrar[] {
  return pendientes
    .filter((f) => !sucursal || f.destinations.some((d) => d.sucursal === sucursal))
    .map((f) => {
      const aqui = sucursal ? f.destinations.filter((d) => d.sucursal === sucursal) : [];
      const codigos = [...new Set(aqui.map((d) => d.supplier_code))];
      return {
        uuid: f.uuid, fecha: f.invoice_date, factura: folioDe(f), rfc: f.issuer_rfc,
        proveedor: f.issuer_name ?? f.destinations[0]?.supplier_name ?? f.issuer_rfc,
        subtotal: f.subtotal_before_tax, descuento: f.discount_before_tax, impuestos: f.taxes, total: f.total_with_tax,
        oc: sucursal ? aqui.reduce((s, d) => s + d.open_oc, 0) : null,
        destinos: f.destinations,
        destino: sucursal ? { sucursal, proveedor: codigos.length === 1 ? codigos[0] : null, puede: aqui.some((d) => d.can_confirm) } : null,
      };
    });
}

/**
 * `[PQ.112.5]` N2 — el apartado «Vale de entrada»: **Por registrar** (las facturas del SAT que esperan su vale) y
 * **Confirmadas** (los avisos ya confirmados). Tipo `bandeja`: arriba cuántas te tocan; la acción en la fila.
 *
 * La factura no dice a qué sucursal va (anexo R, M21: cada una cae en unas 4), así que se elige la sucursal arriba;
 * abre en Padre Hidalgo, la piloto (DN4). La propuesta no se arma aquí (6 minutos para la red, M20): «Emparejar» la
 * abre para UNA factura en UNA sucursal. Confirmar no escribe el vale en Kepler (DN1): la pantalla nunca lo dice
 * registrado allá.
 */
@Component({
  selector: 'app-compras-vale-entrada',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, FormsModule, ButtonModule, TableModule, SelectModule, InputTextModule, IconFieldModule, InputIconModule,
    DatePickerModule, PageTabsComponent, LoadStateComponent, MetricStripComponent, FreshnessPillComponent, SegmentedComponent],
  template: `
    <div class="surf-page in ve">
      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <h1>Vale de entrada · {{ vista === 'confirmadas' ? 'Confirmadas' : 'Por registrar' }}</h1>
          <p class="surf-page-sub">{{ vista === 'confirmadas'
            ? 'Confirmar no escribe el vale en Kepler: se captura allá.'
            : 'Facturas del SAT que esperan su vale.' }}</p>
        </div>
        <div class="ve-head">
          <app-freshness-pill measures="fetch" [since]="cargadoAt()" />
          <button pButton type="button" class="p-button-sm p-button-text" (click)="cargar()" [disabled]="cargando()">
            <span class="p-button-icon p-button-icon-left pi pi-refresh" aria-hidden="true"></span>
            <span class="p-button-label">Actualizar</span>
          </button>
        </div>
      </header>

      <app-page-tabs [tabs]="tabs" />

      @if (datos(); as d) {
        <app-metric-strip [items]="cifras()" [ariaLabel]="vista === 'confirmadas' ? 'Avisos confirmados' : 'Facturas por registrar'" />

        <div class="ve-filtros">
          <p-select [options]="opcionesSucursal()" optionLabel="label" optionValue="value" [ngModel]="sucursal()"
                    (ngModelChange)="sucursal.set($event)" ariaLabel="Sucursal" class="ve-suc" />
          <p-iconfield class="ve-buscar">
            <p-inputicon class="pi pi-search" />
            <input pInputText type="search" enterkeyhint="search" autocomplete="off" [ngModel]="busqueda()" (ngModelChange)="busqueda.set($event)"
                   placeholder="Folio, proveedor, RFC, UUID o importe" aria-label="Buscar por folio, proveedor, RFC, UUID o importe" />
          </p-iconfield>
          <div class="ve-campo">
            <label for="ve-rango">{{ vista === 'confirmadas' ? 'Confirmado' : 'Emitida' }}</label>
            <p-datepicker inputId="ve-rango" selectionMode="range" [ngModel]="rangoSel()" (ngModelChange)="cambiarRango($event)"
                          (onClose)="alCerrarRango()" (onClear)="quitarRango()" dateFormat="dd/mm/yy" [readonlyInput]="true"
                          [showIcon]="true" [showClear]="true" appendTo="body" placeholder="Todas las fechas" class="ve-rango" />
          </div>
          @if (vista === 'confirmadas' && datos()?.applied_measured) {
            <app-segmented [options]="opcionesKepler" [value]="enKepler()" (valueChange)="enKepler.set($any($event))" ariaLabel="En Kepler" />
          }
          <span class="ve-cuenta" aria-live="polite">{{ cuenta() }}</span>
          @if (hayFiltros()) {
            <button pButton type="button" class="p-button-text p-button-sm" (click)="quitarFiltros()">
              <span class="p-button-label">Quitar filtros</span>
            </button>
          }
          <button pButton type="button" class="p-button-text p-button-sm ve-exportar" icon="pi pi-download" (click)="exportar()"
                  [disabled]="vista === 'confirmadas' ? !confirmadas().length : !filas().length" aria-label="Exportar lo que se ve a Excel">
            <span class="p-button-label">Exportar</span>
          </button>
        </div>
        @for (n of d.notes; track n) { <p class="ve-nota">{{ n }}</p> }
      }

      <section class="ve-cuerpo dt-scope">
        @if (error()) {
          <app-load-state [error]="error()" errorTitle="No se pudieron cargar las facturas" (retry)="cargar()" />
        } @else if (cargando() && !datos()) {
          <app-load-state [loading]="true" [skeletonRows]="6" />
        } @else if (vista === 'pendientes') {
          @if (!filas().length) {
            <app-load-state [isEmpty]="true" emptyIcon="pi-check-circle"
                            [emptyTitle]="hayFiltros() ? 'Ninguna factura coincide' : 'Nada por registrar'"
                            [emptyHint]="hayFiltros() ? 'Quita los filtros o elige otra sucursal.' : vacioPendientes()" />
          } @else {
            <p-table [value]="filas()" size="small" class="surf-table surf-table--sticky dt-stack" dataKey="uuid"
                     sortField="fecha" [sortOrder]="1" [rowHover]="true">
              <ng-template #header>
                <tr>
                  <th scope="col" pSortableColumn="fecha">Emitida <p-sort-icon field="fecha" /></th>
                  <th scope="col" pSortableColumn="factura">Factura <p-sort-icon field="factura" /></th>
                  <th scope="col" pSortableColumn="proveedor">Proveedor <p-sort-icon field="proveedor" /></th>
                  <th scope="col" class="ta-r comm-num" pSortableColumn="subtotal">Subtotal sin impuestos <p-sort-icon field="subtotal" /></th>
                  @if (descuentoFilas()) { <th scope="col" class="ta-r comm-num" pSortableColumn="descuento">Descuento <p-sort-icon field="descuento" /></th> }
                  <th scope="col" class="ta-r comm-num" pSortableColumn="impuestos">Impuestos <p-sort-icon field="impuestos" /></th>
                  <th scope="col" class="ta-r comm-num" pSortableColumn="total">Total con impuestos <p-sort-icon field="total" /></th>
                  @if (sucursal()) {
                    <th scope="col" class="ta-r comm-num" pSortableColumn="oc">OC abiertas <p-sort-icon field="oc" /></th>
                    <th scope="col"><span class="sr-only">Acción</span></th>
                  } @else {
                    <th scope="col">Emparejar en</th>
                  }
                </tr>
              </ng-template>
              <ng-template #body let-f>
                <tr>
                  <td role="cell" class="num" data-label="Emitida">{{ dia(f.fecha) }}</td>
                  <td role="cell" data-label="Factura"><span class="comm-code">{{ f.factura }}</span></td>
                  <td role="cell" data-label="Proveedor">{{ f.proveedor }}</td>
                  <td role="cell" class="ta-r num" data-label="Subtotal sin impuestos">{{ importe(f.subtotal) }}</td>
                  @if (descuentoFilas()) { <td role="cell" class="ta-r num" data-label="Descuento">{{ importe(f.descuento) }}</td> }
                  <td role="cell" class="ta-r num" data-label="Impuestos">{{ importe(f.impuestos) }}</td>
                  <td role="cell" class="ta-r num" data-label="Total con impuestos">{{ importe(f.total) }}@if (diferencia(f); as d) { <span class="ve-sub">no cuadra por {{ money(d) }}</span> }</td>
                  @if (f.destino; as d) {
                    <td role="cell" class="ta-r num" data-label="OC abiertas">{{ f.oc }}</td>
                    <td role="cell" class="ta-r ve-acc" data-label="">
                      <!-- N2.3: una fila de 75 no lleva 75 botones de acción principal; contorno para emparejar, texto para sólo revisar -->
                      <a pButton class="p-button-sm" [class.p-button-outlined]="d.puede" [class.p-button-text]="!d.puede" [routerLink]="[rutaDe(d.puede)]"
                         [queryParams]="paramsEmparejar(f.uuid, d.sucursal, d.proveedor)"
                         [attr.aria-label]="(d.puede ? 'Emparejar' : 'Revisar') + ' la factura ' + f.factura + ' en ' + nombre(d.sucursal)">
                        <span class="p-button-label">{{ d.puede ? 'Emparejar' : 'Revisar' }}</span>
                      </a>
                    </td>
                  } @else {
                    <td role="cell" data-label="Emparejar en">
                      <span class="ve-destinos">
                        @for (s of sucursalesDe(f); track s.sucursal) {
                          <a class="ve-destino" [class.ve-destino--ver]="!s.puede" [routerLink]="[rutaDe(s.puede)]"
                             [queryParams]="paramsEmparejar(f.uuid, s.sucursal, s.proveedor)"
                             [attr.aria-label]="(s.puede ? 'Emparejar' : 'Revisar') + ' la factura ' + f.factura + ' en ' + nombre(s.sucursal)">{{ nombre(s.sucursal) }}@if (!s.puede) { <span class="ve-sub-inline">(sólo ver)</span> }</a>
                        }
                      </span>
                    </td>
                  }
                </tr>
              </ng-template>
              <ng-template #footer>
                <tr class="ve-total">
                  <td role="cell"><b>Total</b></td>
                  <td role="cell">{{ filas().length.toLocaleString('es-MX') }} {{ filas().length === 1 ? 'factura' : 'facturas' }}</td>
                  <td role="cell"></td>
                  <td role="cell" class="ta-r num"><b>{{ money(ticketFilas().subtotal) }}</b></td>
                  @if (descuentoFilas()) { <td role="cell" class="ta-r num"><b>{{ money(ticketFilas().descuento) }}</b></td> }
                  <td role="cell" class="ta-r num"><b>{{ money(ticketFilas().impuestos) }}</b></td>
                  <td role="cell" class="ta-r num"><b>{{ money(ticketFilas().total) }}</b>@if (ticketFilas().sinDesglose; as n) { <span class="ve-sub">{{ n }} sin desglose, no suman</span> }</td>
                  @if (sucursal()) { <td role="cell"></td><td role="cell"></td> } @else { <td role="cell"></td> }
                </tr>
              </ng-template>
            </p-table>
            <div class="dt-totales" role="group" aria-label="Totales de lo que se ve">
              <p>Lo que se ve · <strong>{{ filas().length.toLocaleString('es-MX') }}</strong> {{ filas().length === 1 ? 'factura' : 'facturas' }}</p>
              <dl>
                <div><dt>Subtotal sin impuestos</dt><dd>{{ money(ticketFilas().subtotal) }}</dd></div>
                @if (descuentoFilas()) { <div><dt>Descuento</dt><dd>{{ money(ticketFilas().descuento) }}</dd></div> }
                <div><dt>Impuestos</dt><dd>{{ money(ticketFilas().impuestos) }}</dd></div>
                <div><dt>Total con impuestos</dt><dd><strong>{{ money(ticketFilas().total) }}</strong></dd></div>
                @if (ticketFilas().sinDesglose; as n) { <div><dt>Sin desglose</dt><dd>{{ n }}, no suman</dd></div> }
              </dl>
            </div>
          }
        } @else {
          @if (!confirmadas().length) {
            <app-load-state [isEmpty]="true" emptyIcon="pi-inbox"
                            [emptyTitle]="hayFiltros() ? 'Ningún aviso coincide' : 'Sin avisos confirmados'"
                            [emptyHint]="hayFiltros() ? 'Quita los filtros o elige otra sucursal.' : vacioConfirmadas()" />
          } @else {
            <p-table [value]="confirmadas()" size="small" class="surf-table surf-table--sticky dt-stack" dataKey="id"
                     sortField="created_at" [sortOrder]="-1" [rowHover]="true">
              <ng-template #header>
                <tr>
                  <th scope="col" pSortableColumn="created_at">Confirmado <p-sort-icon field="created_at" /></th>
                  <th scope="col" pSortableColumn="sucursal">Sucursal <p-sort-icon field="sucursal" /></th>
                  <th scope="col" pSortableColumn="factura">Factura <p-sort-icon field="factura" /></th>
                  <th scope="col" pSortableColumn="proveedor">Proveedor <p-sort-icon field="proveedor" /></th>
                  <th scope="col" class="ta-r comm-num" pSortableColumn="subtotal">Subtotal sin impuestos <p-sort-icon field="subtotal" /></th>
                  @if (descuentoConfirmadas()) { <th scope="col" class="ta-r comm-num" pSortableColumn="descuento">Descuento <p-sort-icon field="descuento" /></th> }
                  <th scope="col" class="ta-r comm-num" pSortableColumn="impuestos">Impuestos <p-sort-icon field="impuestos" /></th>
                  <th scope="col" class="ta-r comm-num" pSortableColumn="total">Total con impuestos <p-sort-icon field="total" /></th>
                  <th scope="col" class="ta-r comm-num" pSortableColumn="linked_lines">Conceptos con OC <p-sort-icon field="linked_lines" /></th>
                  <th scope="col" pSortableColumn="aplicada">En Kepler <p-sort-icon field="aplicada" /></th>
                </tr>
              </ng-template>
              <ng-template #body let-a>
                <tr>
                  <td role="cell" class="num" data-label="Confirmado">
                    <a class="ve-destino" [routerLink]="['/compras/avisos-entrega', a.id]" [queryParams]="paramsVolver('vale-confirmadas')" [attr.aria-label]="'Ver el aviso de la factura ' + a.factura">{{ dia(diaMx(a.created_at)) }}</a>
                    <span class="ve-sub">{{ a.created_by }}</span>
                  </td>
                  <td role="cell" data-label="Sucursal">{{ nombre(a.sucursal) }}</td>
                  <td role="cell" data-label="Factura"><span class="comm-code">{{ a.factura }}</span></td>
                  <td role="cell" data-label="Proveedor">{{ a.proveedor }}</td>
                  <td role="cell" class="ta-r num" data-label="Subtotal sin impuestos">{{ importe(a.subtotal) }}</td>
                  @if (descuentoConfirmadas()) { <td role="cell" class="ta-r num" data-label="Descuento">{{ importe(a.descuento) }}</td> }
                  <td role="cell" class="ta-r num" data-label="Impuestos">{{ importe(a.impuestos) }}</td>
                  <td role="cell" class="ta-r num" data-label="Total con impuestos">{{ importe(a.total) }}@if (diferencia(a); as d) { <span class="ve-sub">no cuadra por {{ money(d) }}</span> }</td>
                  <td role="cell" class="ta-r num" data-label="Conceptos con OC">{{ a.linked_lines }} de {{ a.lines }}</td>
                  <td role="cell" data-label="En Kepler">
                    @if (a.applied; as ap) { <i class="pi pi-check" aria-hidden="true"></i> Aplicada · {{ ap.folio }} }
                    @else if (datos()?.applied_measured) { <span class="ve-sub">Sin aplicar</span> }
                    @else { <span class="ve-sub">Sin dato</span> }
                  </td>
                </tr>
              </ng-template>
              <ng-template #footer>
                <tr class="ve-total">
                  <td role="cell"><b>Total</b></td>
                  <td role="cell">{{ confirmadas().length.toLocaleString('es-MX') }} {{ confirmadas().length === 1 ? 'aviso' : 'avisos' }}</td>
                  <td role="cell"></td><td role="cell"></td>
                  <td role="cell" class="ta-r num"><b>{{ money(ticketConfirmadas().subtotal) }}</b></td>
                  @if (descuentoConfirmadas()) { <td role="cell" class="ta-r num"><b>{{ money(ticketConfirmadas().descuento) }}</b></td> }
                  <td role="cell" class="ta-r num"><b>{{ money(ticketConfirmadas().impuestos) }}</b></td>
                  <td role="cell" class="ta-r num"><b>{{ money(ticketConfirmadas().total) }}</b>@if (ticketConfirmadas().sinDesglose; as n) { <span class="ve-sub">{{ n }} sin desglose, no suman</span> }</td>
                  <td role="cell"></td><td role="cell"></td>
                </tr>
              </ng-template>
            </p-table>
            <div class="dt-totales" role="group" aria-label="Totales de lo que se ve">
              <p>Lo que se ve · <strong>{{ confirmadas().length.toLocaleString('es-MX') }}</strong> {{ confirmadas().length === 1 ? 'aviso' : 'avisos' }}</p>
              <dl>
                <div><dt>Subtotal sin impuestos</dt><dd>{{ money(ticketConfirmadas().subtotal) }}</dd></div>
                @if (descuentoConfirmadas()) { <div><dt>Descuento</dt><dd>{{ money(ticketConfirmadas().descuento) }}</dd></div> }
                <div><dt>Impuestos</dt><dd>{{ money(ticketConfirmadas().impuestos) }}</dd></div>
                <div><dt>Total con impuestos</dt><dd><strong>{{ money(ticketConfirmadas().total) }}</strong></dd></div>
                @if (ticketConfirmadas().sinDesglose; as n) { <div><dt>Sin desglose</dt><dd>{{ n }}, no suman</dd></div> }
              </dl>
            </div>
          }
        }
      </section>
    </div>
  `,
  styles: [`
    :host { display: block; }
    .ve-head { display: flex; align-items: center; gap: var(--sp-2); flex-wrap: wrap; }
    app-metric-strip { display: block; margin: var(--sp-3) 0 var(--sp-2); }
    .ve-filtros { display: flex; align-items: center; gap: var(--sp-2); flex-wrap: wrap; margin-bottom: var(--sp-2); }
    .ve-suc { min-width: 14rem; }
    .ve-buscar { flex: 1 1 16rem; max-width: 24rem; }
    .ve-buscar input { width: 100%; }
    .ve-cuenta { color: var(--text-muted); font-size: var(--fs-sm); }
    .ve-campo { display: flex; align-items: center; gap: var(--sp-2); }
    .ve-campo label { color: var(--text-muted); font-size: var(--fs-sm); }
    .ve-rango { min-width: 13rem; }
    .ve-exportar { margin-left: auto; }
    .ve-nota { margin: 0 0 var(--sp-2); color: var(--text-muted); font-size: var(--fs-sm); }
    .ve-destinos { display: flex; flex-wrap: wrap; gap: var(--sp-1) var(--sp-3); }
    .ve-destino { color: var(--text-main); text-decoration: underline; text-underline-offset: 2px; min-height: 2rem; display: inline-flex; align-items: center; }
    .ve-destino:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: var(--r-sm); }
    .ve-sub { display: block; color: var(--text-muted); font-size: var(--fs-xs); }
    .ve-destino--ver { color: var(--text-muted); }
    .ve-sub-inline { margin-left: var(--sp-1); font-size: var(--fs-xs); }
    .ve-acc { white-space: nowrap; }
    .ve-total td { border-top: 2px solid var(--border-color); }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    @media (pointer: coarse) { .ve-destino { min-height: 44px; } }
  `],
})
export class ComprasValeEntradaComponent implements OnInit {
  private readonly api = inject(AvisosEntregaService);
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);
  private readonly destroyRef = inject(DestroyRef);

  readonly tabs = VALE_ENTRADA_TABS;
  readonly vista: VistaVale = this.route.snapshot.data['vista'] === 'confirmadas' ? 'confirmadas' : 'pendientes';
  readonly money = money;
  /** Un importe del ticket: con centavos, y «—» donde el CFDI no lo trae. */
  importe(v: number | null): string { return v == null ? '—' : money(v); }
  readonly diferencia = diferenciaDelTicket;

  readonly datos = signal<BandejaValeEntrada | null>(null);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly cargadoAt = signal<Date | null>(null);

  /** '' = toda la red. Lo que pidió la dirección manda; si no, la piloto cuando se ve (se resuelve al cargar). */
  readonly sucursal = signal<string>(this.route.snapshot.queryParamMap.get('sucursal') ?? SUCURSAL_PILOTO_VALE);
  readonly busqueda = signal<string>(this.route.snapshot.queryParamMap.get('q') ?? '');
  /** Rango de días (emitida en «Por registrar», confirmado en «Confirmadas»). Recorta la tira, la tabla y el total por igual. */
  readonly rango = signal<RangoDias>(rangoDeLaDireccion(this.route.snapshot.queryParamMap.get('desde'), this.route.snapshot.queryParamMap.get('hasta')));
  /** Lo que muestra el calendario mientras se elige el segundo día. */
  readonly rangoSel = signal<Date[] | null>(hayRangoDias(this.rango())
    ? [fechaLocalDeIso(this.rango().desde ?? this.rango().hasta!), fechaLocalDeIso(this.rango().hasta ?? this.rango().desde!)]
    : null);
  readonly enKepler = signal<FiltroKepler>(filtroKeplerDeLaDireccion(this.route.snapshot.queryParamMap.get('kepler')));
  readonly opcionesKepler: SegOption[] = [
    { label: 'Todas', value: 'todas' }, { label: 'Sin aplicar', value: 'sin-aplicar' }, { label: 'Aplicadas', value: 'aplicadas' },
  ];
  private readonly hoyMx = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());

  private readonly todas = computed(() => filasPorRegistrar(this.datos()?.pending ?? [], this.sucursal())
    .filter((f) => enRangoDias(f.fecha, this.rango())));
  readonly filas = computed(() => filtrarPorBusqueda<FilaPorRegistrar>(this.todas(), this.busqueda(), camposDeFactura));
  /** El ticket de lo que se ve (Edgar, 2026-12-20). Lo que no trae desglose se dice en el pie, no se suma como cero. */
  readonly ticketFilas = computed(() => sumaDelTicket(this.filas()));
  readonly descuentoFilas = computed(() => this.filas().some((f) => !!f.descuento));

  private readonly todasConfirmadas = computed<FilaConfirmada[]>(() => (this.datos()?.confirmed ?? [])
    .filter((a) => (!this.sucursal() || a.sucursal === this.sucursal()) && enRangoDias(this.diaMx(a.created_at), this.rango()))
    .map((a) => ({ ...a, factura: folioDe(a), proveedor: a.issuer_name ?? a.supplier_code,
      subtotal: a.subtotal_before_tax, descuento: a.discount_before_tax, impuestos: a.taxes, total: a.total_with_tax, aplicada: a.applied ? `Aplicada ${a.applied.folio}` : '' })));
  /** «Sin aplicar» sólo filtra si se midió la aplicación: sin dato, el filtro no se ofrece y no recorta. */
  private readonly kepler = computed<FiltroKepler>(() => (this.datos()?.applied_measured ? this.enKepler() : 'todas'));
  readonly confirmadas = computed(() => filtrarPorBusqueda<FilaConfirmada>(
    this.todasConfirmadas().filter((a) => cumpleFiltroKepler(a, this.kepler())), this.busqueda(),
    (a) => [...camposDeAviso(a), a.created_by]));
  readonly ticketConfirmadas = computed(() => sumaDelTicket(this.confirmadas()));
  readonly descuentoConfirmadas = computed(() => this.confirmadas().some((a) => !!a.descuento));

  /** Cuántas facturas lleva cada sucursal: la de toda la red es el número de facturas, nunca la suma (una cae en varias). */
  readonly opcionesSucursal = computed(() => {
    const d = this.datos();
    if (!d) return [];
    const porSuc = this.vista === 'confirmadas'
      ? d.confirmed.reduce<Record<string, number>>((m, a) => ({ ...m, [a.sucursal]: (m[a.sucursal] ?? 0) + 1 }), {})
      : facturasPorSucursal(d.pending);
    const total = this.vista === 'confirmadas' ? d.confirmed.length : d.pending.length;
    const codigos = [...new Set([...(d.visible_sucursales ?? []), ...Object.keys(porSuc)])].sort();
    return [
      { label: `Toda la red (${total})`, value: '' },
      ...codigos.map((c) => ({ label: `${warehouseName(c)} (${porSuc[c] ?? 0})`, value: c })),
    ];
  });

  readonly cifras = computed<MetricStripItem[]>(() => {
    const donde = this.sucursal() ? warehouseName(this.sucursal()) : 'toda la red';
    const rangoTxt = textoDelRango(this.rango()) ? ` · ${textoDelRango(this.rango())}` : '';
    if (this.vista === 'confirmadas') {
      const c = this.todasConfirmadas();
      const medido = !!this.datos()?.applied_measured;
      return [
        { label: 'Confirmadas', value: c.length, format: 'number', sub: `${this.datos()?.confirmed_window_days ?? 30} días · ${donde}${rangoTxt}` },
        medido
          ? { label: 'Sin aplicar en Kepler', value: c.filter((a) => !a.applied).length, format: 'number', sub: 'la factura aún no se aplica allá' }
          : { label: 'Sin aplicar en Kepler', value: '—', format: 'text', sub: 'sin dato' },
      ];
    }
    const t = this.todas();
    const d = this.datos();
    const vieja = t.reduce<string | null>((m, f) => (!m || f.fecha < m ? f.fecha : m), null);
    // Una factura no dice su sucursal: con una elegida, el universo es «puede ir a», no «es de» (cae en unas 4).
    const universo = this.sucursal() ? `pueden ir a ${donde}` : donde;
    const avisos = [d?.pending_truncated ? 'hay más, se ven las más nuevas' : '', d && !d.applied_measured ? 'puede incluir ya aplicadas' : '']
      .filter(Boolean).join(' · ');
    return [
      { label: 'Por registrar', value: t.length, format: 'number',
        sub: `facturas de ${d?.window_days ?? 15} días · ${universo}${rangoTxt}${avisos ? ` · ${avisos}` : ''}` },
      { label: 'La más antigua', value: vieja ? `${diasDesde(vieja, this.hoyMx)} días` : '—', format: 'text', sub: vieja ? `emitida el ${this.dia(vieja)}` : 'sin facturas' },
    ];
  });

  readonly cuenta = computed(() => {
    const [n, de] = this.vista === 'confirmadas'
      ? [this.confirmadas().length, this.todasConfirmadas().length]
      : [this.filas().length, this.todas().length];
    const recorta = this.busqueda().trim() || (this.vista === 'confirmadas' && this.kepler() !== 'todas');
    return recorta ? `${n} de ${de}` : '';
  });

  /** Búsqueda, rango o «En Kepler»: la sucursal no cuenta, es el universo y no un filtro que se quite. */
  readonly hayFiltros = computed(() => !!this.busqueda().trim() || hayRangoDias(this.rango())
    || (this.vista === 'confirmadas' && this.kepler() !== 'todas'));

  constructor() {
    // Los filtros viajan en la dirección: un enlace compartido abre lo mismo.
    effect(() => {
      const params = new URLSearchParams();
      params.set('sucursal', this.sucursal());
      if (this.busqueda().trim()) params.set('q', this.busqueda().trim());
      const r = this.rango();
      if (r.desde) params.set('desde', r.desde);
      if (r.hasta) params.set('hasta', r.hasta);
      if (this.vista === 'confirmadas' && this.enKepler() !== 'todas') params.set('kepler', this.enKepler());
      this.location.replaceState(this.location.path().split('?')[0], params.toString());
    });
  }

  ngOnInit(): void {
    this.cargar();
  }

  cargar(): void {
    this.cargando.set(true);
    this.error.set(null);
    this.api.bandeja().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (b) => {
        const vis = b.visible_sucursales;
        // La piloto (o la pedida) sólo si la persona la ve; si no, toda la red.
        if (this.sucursal() && vis && !vis.includes(this.sucursal())) this.sucursal.set('');
        this.datos.set(b);
        this.cargadoAt.set(new Date());
        this.cargando.set(false);
      },
      error: (e) => {
        this.error.set(motivoHttp(e, 'cargar las facturas'));
        this.cargando.set(false);
      },
    });
  }

  nombre(codigo: string): string {
    return warehouseName(codigo);
  }

  /** dd/mm/aa de un día ISO, sin pasar por la zona del navegador. */
  dia(iso: string): string {
    const [a, m, d] = iso.slice(0, 10).split('-');
    return `${d}/${m}/${a.slice(2)}`;
  }

  /** El día de México de un instante (el `created_at` viaja en UTC: después de las 18:00 sería el día siguiente). */
  diaMx(instante: string): string {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date(instante));
  }

  sucursalesDe(f: FilaPorRegistrar): Array<{ sucursal: string; proveedor: string | null; puede: boolean }> {
    const por = new Map<string, { codigos: Set<string>; puede: boolean }>();
    for (const d of f.destinos) {
      const e = por.get(d.sucursal) ?? { codigos: new Set<string>(), puede: false };
      e.codigos.add(d.supplier_code);
      e.puede ||= d.can_confirm;
      por.set(d.sucursal, e);
    }
    return [...por].map(([sucursal, e]) => ({ sucursal, proveedor: e.codigos.size === 1 ? [...e.codigos][0] : null, puede: e.puede }));
  }

  /** N2.4: quien confirma contesta preguntas; quien sólo puede ver abre la tabla, que no le pide decidir nada. */
  rutaDe(puede: boolean): string { return puede ? '/compras/vale-entrada/registrar' : '/compras/avisos-entrega/emparejar'; }

  paramsEmparejar(uuid: string, sucursal: string, proveedor: string | null): Record<string, string> {
    const p: Record<string, string> = { uuid, sucursal, ...this.paramsVolver('vale-entrada') };
    if (proveedor) p['proveedor'] = proveedor;
    return p;
  }

  /** `[PQ.112.5]` N2.3 — «Volver» en Emparejar y en el aviso regresa a esta lista, con la misma sucursal. */
  paramsVolver(lista: 'vale-entrada' | 'vale-confirmadas'): Record<string, string> {
    return { from: lista, from_branch: this.sucursal() };
  }

  cambiarRango(r: Date[] | null): void {
    if (!r || !r[0]) { this.quitarRango(); return; }
    this.rangoSel.set(r);
    if (r[1]) this.rango.set({ desde: isoDeFechaLocal(r[0]), hasta: isoDeFechaLocal(r[1]) });
  }

  /** Cerrar el calendario con un solo día elegido filtra ese día, en vez de quedar a medias. */
  alCerrarRango(): void {
    const r = this.rangoSel();
    if (r?.[0] && !r[1]) {
      this.rangoSel.set([r[0], r[0]]);
      this.rango.set({ desde: isoDeFechaLocal(r[0]), hasta: isoDeFechaLocal(r[0]) });
    }
  }

  quitarRango(): void {
    this.rangoSel.set(null);
    this.rango.set(SIN_RANGO_DIAS);
  }

  quitarFiltros(): void {
    this.busqueda.set('');
    this.quitarRango();
    this.enKepler.set('todas');
  }

  /** Exporta lo que se ve: la misma sucursal, rango, búsqueda y orden de llegada que la tabla. */
  exportar(): void {
    const donde = this.sucursal() ? warehouseName(this.sucursal()) : 'Toda la red';
    const filtros = [donde, textoDelRango(this.rango()), this.busqueda().trim() ? `búsqueda «${this.busqueda().trim()}»` : '',
      this.vista === 'confirmadas' && this.kepler() !== 'todas' ? (this.kepler() === 'aplicadas' ? 'aplicadas en Kepler' : 'sin aplicar en Kepler') : '']
      .filter(Boolean).join(' · ');
    if (this.vista === 'confirmadas') {
      const cols: XlsxCol<FilaConfirmada>[] = [
        { header: 'Confirmado', get: (a) => this.diaMx(a.created_at), type: 'text', width: 12 },
        { header: 'Confirmó', get: (a) => a.created_by, type: 'text', width: 22 },
        { header: 'Sucursal', get: (a) => warehouseName(a.sucursal), type: 'text', width: 20 },
        { header: 'Factura', get: (a) => a.factura, type: 'text', width: 16 },
        { header: 'UUID', get: (a) => a.uuid, type: 'text', width: 38 },
        { header: 'Proveedor', get: (a) => a.proveedor, type: 'text', width: 36 },
        { header: 'Subtotal sin impuestos', get: (a) => a.subtotal, type: 'money', width: 16, total: true },
        { header: 'Descuento', get: (a) => a.descuento, type: 'money', width: 14, total: true },
        { header: 'Impuestos', get: (a) => a.impuestos, type: 'money', width: 14, total: true },
        { header: 'Total con impuestos', get: (a) => a.total, type: 'money', width: 16, total: true },
        { header: 'Conceptos con OC', get: (a) => `${a.linked_lines} de ${a.lines}`, type: 'text', width: 14 },
        { header: 'En Kepler', get: (a) => (a.applied ? `Aplicada ${a.applied.folio}` : this.datos()?.applied_measured ? 'Sin aplicar' : 'Sin dato'), type: 'text', width: 18 },
      ];
      void exportXlsx(`vale-entrada-confirmadas-${this.hoyMx}`, [{ name: 'Confirmadas', cols, rows: this.confirmadas(), title: 'Vale de entrada · Confirmadas', subtitle: filtros }]);
      return;
    }
    const cols: XlsxCol<FilaPorRegistrar>[] = [
      { header: 'Emitida', get: (f) => f.fecha.slice(0, 10), type: 'text', width: 12 },
      { header: 'Factura', get: (f) => f.factura, type: 'text', width: 16 },
      { header: 'UUID', get: (f) => f.uuid, type: 'text', width: 38 },
      { header: 'Proveedor', get: (f) => f.proveedor, type: 'text', width: 36 },
      { header: 'RFC', get: (f) => f.rfc, type: 'text', width: 15 },
      { header: 'Subtotal sin impuestos', get: (f) => f.subtotal, type: 'money', width: 16, total: true },
      { header: 'Descuento', get: (f) => f.descuento, type: 'money', width: 14, total: true },
      { header: 'Impuestos', get: (f) => f.impuestos, type: 'money', width: 14, total: true },
      { header: 'Total con impuestos', get: (f) => f.total, type: 'money', width: 16, total: true },
      { header: 'Puede ir a', get: (f) => this.sucursalesDe(f).map((s) => warehouseName(s.sucursal)).join(', '), type: 'text', width: 30 },
    ];
    void exportXlsx(`vale-entrada-por-registrar-${this.hoyMx}`, [{ name: 'Por registrar', cols, rows: this.filas(), title: 'Vale de entrada · Por registrar', subtitle: filtros }]);
  }

  vacioPendientes(): string {
    return this.sucursal()
      ? `Ninguna factura de ${this.datos()?.window_days ?? 15} días espera su vale en ${warehouseName(this.sucursal())}.`
      : `Ninguna factura de ${this.datos()?.window_days ?? 15} días espera su vale.`;
  }

  vacioConfirmadas(): string {
    const dias = this.datos()?.confirmed_window_days ?? 30;
    return this.sucursal()
      ? `Nadie confirmó un aviso en ${warehouseName(this.sucursal())} en ${dias} días.`
      : `Nadie confirmó un aviso en ${dias} días.`;
  }
}
