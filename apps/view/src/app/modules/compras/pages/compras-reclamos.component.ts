import { DOCUMENT, DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, type ParamMap } from '@angular/router';
import { ConfirmationService, MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { DatePickerModule } from 'primeng/datepicker';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { InputTextModule } from 'primeng/inputtext';
import { RadioButtonModule } from 'primeng/radiobutton';
import { SelectModule } from 'primeng/select';
import { TableModule } from 'primeng/table';
import { TextareaModule } from 'primeng/textarea';
import { ToastModule } from 'primeng/toast';
import { EMPTY, Subject, catchError, concatMap, debounceTime, expand, firstValueFrom, from, map, of, reduce, switchMap, toArray } from 'rxjs';
import {
  TEXTO_DE_LA_DECISION, decisionesPara, estadoDeLaDecision, textoDeCumplido, warehouseName, type CerrarReclamoRequest, type DecisionDeReclamo,
} from '@megadulces/contracts';

import { Permission } from '../../../core/constants/permissions';
import { PermissionsService } from '../../../core/services/permissions.service';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { MetricStripComponent, MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { PageTabsComponent } from '../../../shared/components/page-tabs/page-tabs.component';
import { SegmentedComponent } from '../../../shared/components/segmented/segmented.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { exportXlsx, type XlsxCol } from '../../../shared/export/xlsx-export';
import { motivoHttp, type ErrorHttpLike } from '../../almacen/shared/http-motivo';
import { ComercialService } from '../../comercial/comercial.service';
import { ORDEN_ENTRADA_TABS } from '../cadena-compra-tabs';
import { ComprasAvisosRecepcionComponent } from '../components/compras-avisos-recepcion.component';
import { fechaDeIso } from '../citas-proveedores';
import { ReceivingClaim, ReceivingClaimKpis, ReceivingClaimsService, type ClaimsQuery } from '../receiving-claims.service';
import {
  TEXTO_DEL_TIPO, cantidadDelReclamo, cualesDelVale, decisionesAnteriores, delMismoVale, estaAbierto, reclamoEnLista, siguientePorDecidir, totalDeReclamos,
  type ReclamoEnLista,
} from '../reclamos-en-lista';
import { isoDeFechaLocal } from '../vale-entrada-filtros';

/** Qué parte de la bandeja se ve. Al entrar, lo que espera una decisión. */
type Estado = 'open' | 'abiertos' | 'cerrados' | 'todos';
const ESTADOS: ReadonlyArray<{ label: string; value: Estado }> = [
  { label: 'Falta decidir', value: 'open' }, { label: 'Abiertos', value: 'abiertos' }, { label: 'Cerrados', value: 'cerrados' }, { label: 'Todos', value: 'todos' },
];
const POR_PAGINA = 200;
/** Lo más que se trae a la pantalla (1,000 renglones). Si hay más, se dice; el reporte los lleva todos. */
const PAGINAS = 5;
/** Lo que la dirección guarda de los filtros. */
const EN_LA_DIRECCION = ['status', 'kind', 'wh', 'search', 'supplier_id', 'responsible_kind', 'date_from', 'date_to'] as const;
type Cierre = CerrarReclamoRequest['resolution'];

/**
 * Reclamos de recepción (WMS-REC.8, ADR-053): lo que no cuadró al recibir, y lo que Compras decide hacer.
 *
 * `[PQ.112.19]` Desde el 2026-12-29 llega aquí solo lo que no cuadra con el vale al cerrar la recepción de una orden de compra
 * (Edgar: «si no cuadra se pasa a compras para ver qué hacer: nota de crédito, devolución, etc.»). Un acto: decidir. La fila
 * abre el panel, se escoge qué se hace y sigue el siguiente. Un reclamo cerrado no se reabre (ADR-053): por eso lo que cierra
 * pregunta antes. La ve quien ve los hallazgos de Compras; decide sólo Compras.
 */
@Component({
  selector: 'app-compras-reclamos',
  standalone: true,
  imports: [
    DatePipe, FormsModule, ButtonModule, ConfirmDialogModule, DatePickerModule, IconFieldModule, InputIconModule, InputTextModule, RadioButtonModule,
    SelectModule, TableModule, TextareaModule, ToastModule, ComprasAvisosRecepcionComponent, LoadStateComponent, MetricStripComponent, PageTabsComponent, SegmentedComponent, SidePeekComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [MessageService, ConfirmationService],
  template: `
    <div class="surf-page in">
      <!-- Abajo a la izquierda: arriba a la derecha taparía el título del producto que sigue. -->
      <p-toast position="bottom-left" />
      <p-confirmdialog [style]="{ maxWidth: '30rem' }" />

      <header class="surf-page-head">
        <div class="surf-page-head-text"><h1>Reclamos de recepción</h1></div>
        <div class="rc-acciones">
          <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" [disabled]="cargando()" (click)="cargar()">
            <span class="p-button-icon p-button-icon-left pi pi-refresh" aria-hidden="true"></span><span class="p-button-label">Actualizar</span>
          </button>
          <button pButton type="button" class="p-button-sm p-button-outlined p-button-secondary" [disabled]="!filas().length || exportando()" (click)="exportar()">
            <span class="p-button-icon p-button-icon-left pi pi-file-excel" aria-hidden="true"></span><span class="p-button-label">Exportar reporte</span>
          </button>
        </div>
      </header>

      <app-page-tabs [tabs]="apartadoTabs" />

      <div class="rc-arriba">
        <app-segmented [options]="estados" [value]="estado()" (valueChange)="ponerEstado($event)" ariaLabel="Qué reclamos ver" />
        <app-metric-strip [items]="cifras()" [instant]="true" density="compact" (drill)="ponerEstado($event)" ariaLabel="Lo que no cuadró al recibir" />
      </div>

      @if (puedeDecidir && estado() === 'open') { <app-compras-avisos-recepcion [sucursal]="sucursal()" (cuantos)="avisos.set($event)" /> }

      @if (puedeAsignar && sinOrigen(); as s) {
        <p class="rc-aviso" role="status">
          {{ s === 1 ? '1 reclamo de traspaso no dice' : s + ' reclamos de traspaso no dicen' }} qué sucursal lo envió.
          @if (primeroSinOrigen(); as p) { <button type="button" class="rc-liga" (click)="abrir(p)">Asignar sucursal</button> }
        </p>
      }

      <div class="rc-filtros">
        @if (sucursales().length > 2) {
          <div class="rc-campo"><label for="rc-suc">Sucursal</label>
            <p-select inputId="rc-suc" [options]="sucursales()" optionLabel="label" optionValue="value" [ngModel]="sucursal()"
                      (onChange)="sucursal.set($event.value ?? ''); filtrar()" appendTo="body" class="rc-sel" /></div>
        }
        <div class="rc-campo"><label for="rc-tipo">Qué pasó</label>
          <p-select inputId="rc-tipo" [options]="tipos" optionLabel="label" optionValue="value" [ngModel]="tipo()"
                    (onChange)="tipo.set($event.value ?? ''); filtrar()" appendTo="body" class="rc-sel" /></div>
        <div class="rc-campo"><label for="rc-rango">Cierre de la recepción</label>
          <p-datepicker inputId="rc-rango" selectionMode="range" [ngModel]="rango()" (ngModelChange)="cambiarRango($event)" (onClose)="alCerrarRango()"
                        (onClear)="cambiarRango(null)" dateFormat="dd/mm/yy" [readonlyInput]="true" [showIcon]="true" iconAriaLabel="Abrir el calendario" [showClear]="true"
                        appendTo="body" placeholder="Todas las fechas" class="rc-sel" /></div>
        <div class="rc-campo rc-buscar"><label for="rc-q">Buscar</label>
          <p-iconfield>
            <p-inputicon><i class="pi pi-search" aria-hidden="true"></i></p-inputicon>
            <input pInputText id="rc-q" type="search" autocomplete="off" enterkeyhint="search" class="rc-q" [ngModel]="busca()"
                   (ngModelChange)="busca.set($event); teclea$.next()" placeholder="Vale, orden, producto o proveedor" />
          </p-iconfield></div>
        <span class="rc-cuantos" aria-live="polite">{{ cuantos() }}</span>
      </div>
      @if (proveedor() || deQuien()) {
        <p class="rc-aviso">
          {{ proveedor() ? 'Sólo de ' + (nombreDelProveedor() || 'un proveedor') : deQuien() === 'branch' ? 'Sólo traspasos' : 'Sólo proveedores' }}
          <button type="button" class="rc-liga" (click)="quitarProveedor()">Ver todos</button>
        </p>
      }

      <app-load-state [loading]="cargando() && !respuesta()" [error]="error()" [isEmpty]="!filas().length" [skeletonRows]="8" emptyIcon="pi-check-circle"
                      [emptyTitle]="vacio().titulo" [emptyCta]="vacio().boton" [emptyCtaIcon]="hayFiltro() ? 'pi pi-filter-slash' : 'pi pi-arrow-right'"
                      (retry)="cargar()" (cta)="hayFiltro() ? quitarFiltros() : ponerEstado('abiertos')" class="dt-scope">
        <p-table [value]="filas()" [paginator]="filas().length > 50" [rows]="50" size="small" class="surf-table surf-table--sticky dt-stack" [rowHover]="true" dataKey="id" selectionMode="single"
                 [selection]="sel()" (selectionChange)="abrir($event)">
          <ng-template #header>
            <tr>
              <th scope="col" pSortableColumn="folio">Vale <p-sort-icon field="folio" /></th>
              <th scope="col" pSortableColumn="opened_at">Recepción <p-sort-icon field="opened_at" /></th>
              <th scope="col" pSortableColumn="sucursal_t">Sucursal <p-sort-icon field="sucursal_t" /></th>
              <th scope="col" pSortableColumn="proveedor_t">Proveedor <p-sort-icon field="proveedor_t" /></th>
              <th scope="col" pSortableColumn="producto_t">Producto <p-sort-icon field="producto_t" /></th>
              <th scope="col" class="ta-r comm-num" pSortableColumn="expected_qty">En el vale <p-sort-icon field="expected_qty" /></th>
              <th scope="col" class="ta-r comm-num" pSortableColumn="received_qty">Llegó <p-sort-icon field="received_qty" /></th>
              <th scope="col" pSortableColumn="diferencia_n">Diferencia <p-sort-icon field="diferencia_n" /></th>
              <th scope="col" class="ta-r comm-num" pSortableColumn="amount">Importe con impuestos <p-sort-icon field="amount" /></th>
              @if (estado() !== 'open') { <th scope="col" pSortableColumn="decision_t">Decisión <p-sort-icon field="decision_t" /></th> }
            </tr>
          </ng-template>
          <ng-template #body let-c>
            <tr [pSelectableRow]="c" [attr.aria-label]="c.producto_t + ', vale ' + c.folio + ': ' + c.diferencia_t">
              <td role="cell" class="dt-id num" data-label="Vale"><div class="rc-celda">{{ c.folio }}@if (c.oc_folio) { <span class="rc-sub">OC {{ c.oc_folio }}</span> }</div></td>
              <td role="cell" class="num" data-label="Recepción"><div class="rc-celda rc-junto">{{ c.opened_at | date: 'dd/MM/yy' }}@if (abierto(c)) { <span class="rc-sub">{{ hace(c.age_days) }}</span> }</div></td>
              <td role="cell" data-label="Sucursal">{{ c.sucursal_t }}</td>
              <td role="cell" data-label="Proveedor">{{ c.proveedor_t }}</td>
              <td role="cell" data-label="Producto"><div class="rc-celda">{{ c.producto_t }}@if (c.sku && c.product_name) { <span class="rc-sub num">{{ c.sku }}</span> }</div></td>
              <td role="cell" class="ta-r comm-num" data-label="En el vale">{{ c.expected_qty ? cantidad(c.expected_qty, c.qty_unit) : 'No viene' }}</td>
              <td role="cell" class="ta-r comm-num" data-label="Llegó">{{ cantidad(c.received_qty, c.qty_unit) }}</td>
              <td role="cell" data-label="Diferencia"><div class="rc-celda"><span class="rc-fuerte">{{ c.diferencia_t }}</span>@if (c.entry_write_id && c.notes) { <span class="rc-sub">{{ c.notes }}</span> }</div></td>
              <td role="cell" class="ta-r comm-num" data-label="Importe con impuestos"><div class="rc-celda">
                @if (c.amount === null) { <span class="rc-sub">Sin costo</span> }
                @else { {{ pesos(c.amount) }}@if (c.amount_source !== 'con_impuesto') { <span class="rc-sub">sin impuestos</span> } }</div></td>
              @if (estado() !== 'open') { <td role="cell" data-label="Decisión">{{ c.decision_t }}</td> }
            </tr>
          </ng-template>
          <ng-template #footer>
            <tr class="rc-total">
              <td role="cell" colspan="8"><span class="rc-fuerte">Total</span> <span class="rc-sub">{{ cuantos() }}</span></td>
              <td role="cell" class="ta-r comm-num" data-label="Importe con impuestos"><div class="rc-celda">
                <span class="rc-fuerte">{{ pesos(total().reclamado) }}</span>
                @if (total().deMas) { <span class="rc-sub">{{ pesos(total().deMas) }} llegó de más</span> }
                @if (total().sinImpuestos) { <span class="rc-sub">{{ pesos(total().sinImpuestos) }} sin impuestos</span> }</div></td>
              @if (estado() !== 'open') { <td role="cell"></td> }
            </tr>
          </ng-template>
        </p-table>
      </app-load-state>

      <app-side-peek [open]="!!sel()" (openChange)="!$event && cerrar()" [width]="480" [sucio]="sucio()" textoDescartar="La decisión no se ha guardado."
                     [title]="sel()?.producto_t ?? ''" [subtitle]="subtitulo()">
        @if (sel(); as c) {
          <div class="rc-panel">
            <section>
              <p class="rc-dif">{{ c.diferencia_t }}</p>
              @if (c.notes) { <p class="rc-sub">{{ c.notes }}</p> }
              <dl class="rc-datos">
                <dt>En el vale</dt><dd class="num">{{ c.expected_qty ? cantidad(c.expected_qty, c.qty_unit) : 'No viene' }}</dd>
                <dt>Llegó</dt><dd class="num">{{ cantidad(c.received_qty, c.qty_unit) }}</dd>
                <dt>{{ c.amount_source === 'erp_line' ? 'Importe sin impuestos' : 'Importe con impuestos' }}</dt>
                <dd class="num">{{ c.amount === null ? 'Sin costo' : pesos(c.amount) }}</dd>
                <dt>{{ c.responsible_kind === 'branch' ? 'Envió' : 'Proveedor' }}</dt>
                <dd>{{ c.responsible_warehouse_code ? nombreDe(c.responsible_warehouse_code) : c.proveedor_t }}</dd>
                @if (c.oc_folio) { <dt>Orden de compra</dt><dd class="num">{{ c.oc_folio }}</dd> }
                @if (c.counted_by) { <dt>Contó</dt><dd>{{ c.counted_by }}</dd> }
                <dt>Cerró la recepción</dt><dd>{{ c.opened_at | date: 'dd/MM/yy HH:mm' }}@if (c.closed_by) { · {{ c.closed_by }} }</dd>
              </dl>
            </section>

            @if (abierto(c) && puedeDecidir) {
              @if (c.qty_claimed === null) {
                <div class="rc-fila">
                  <label for="rc-cant">Cuánto se reclama</label>
                  <input pInputText id="rc-cant" type="text" inputmode="decimal" autocomplete="off" class="rc-cant" [ngModel]="cantidadNueva()" (ngModelChange)="cantidadNueva.set($event)" />
                  <button pButton type="button" class="p-button-sm p-button-outlined" [disabled]="ocupado() || !cantidadValida()" (click)="guardarCantidad(c)"><span class="p-button-label">Guardar cantidad</span></button>
                </div>
              }
              @if (faltaOrigen(c) && puedeAsignar) {
                <div class="rc-fila">
                  <label for="rc-origen">Sucursal que lo envió</label>
                  <p-select inputId="rc-origen" [options]="almacenes()" optionLabel="label" optionValue="value" [ngModel]="origen()" (onChange)="origen.set($event.value)"
                            placeholder="Escoge una" appendTo="body" class="rc-sel" />
                  <button pButton type="button" class="p-button-sm p-button-outlined" [disabled]="ocupado() || !origen()" (click)="guardarOrigen(c)"><span class="p-button-label">Guardar sucursal</span></button>
                </div>
              }

              @if (cerrando(); as x) {
                <section>
                  <p class="rc-decidido">{{ textoDeCerrar(c, x) }}</p>
                  <p class="rc-sub">Se cierra el reclamo y ya no se puede cambiar.</p>
                </section>
                <label class="rc-nota-l" for="rc-nota">{{ x === 'discarded' ? 'Qué se contó mal' : c.decision === 'nota_credito' && x === 'accepted' ? 'Folio de la nota de crédito (opcional)' : 'Nota (opcional)' }}</label>
                <textarea pTextarea id="rc-nota" rows="2" maxlength="500" class="rc-nota" [ngModel]="nota()" (ngModelChange)="nota.set($event)"></textarea>
                @if (falla(); as f) { <p class="rc-falla" role="alert">{{ f }}</p> }
                <div class="rc-botones">
                  <button pButton type="button" [disabled]="ocupado() || (x === 'discarded' && !nota().trim())" (click)="cerrarReclamo(c, x)"><span class="p-button-label">Cerrar reclamo</span></button>
                  <button pButton type="button" class="p-button-text p-button-secondary" [disabled]="ocupado()" (click)="regresar()"><span class="p-button-label">Regresar</span></button>
                </div>
              } @else if (c.status === 'open' || cambiando()) {
                <fieldset class="rc-opciones">
                  <legend>¿Qué se hace?</legend>
                  @for (d of opciones(); track d) {
                    <label class="rc-opcion" [for]="'rc-d-' + d">
                      <p-radiobutton [inputId]="'rc-d-' + d" name="rc-decision" [value]="d" [ngModel]="decision()" (ngModelChange)="decision.set($event)" />
                      {{ textos[d] }}
                    </label>
                  }
                </fieldset>
                <label class="rc-nota-l" for="rc-nota">Nota (opcional)</label>
                <textarea pTextarea id="rc-nota" rows="2" maxlength="500" class="rc-nota" [ngModel]="nota()" (ngModelChange)="nota.set($event)"></textarea>
                @if (decision() === 'vale_mal') { <p class="rc-sub">El vale se corrige en Kepler: aquí sólo se cierra el reclamo.</p> }
                @if (falla(); as f) { <p class="rc-falla" role="alert">{{ f }}</p> }
                <div class="rc-botones">
                  <button pButton type="button" [disabled]="ocupado() || !hayQueGuardar()" (click)="guardar([c])"><span class="p-button-label">Guardar decisión</span></button>
                  @if (hermanos().length > 1) {
                    <button pButton type="button" class="p-button-outlined" [disabled]="ocupado() || !decision()" (click)="guardar(hermanos())">
                      <span class="p-button-label">Guardar en {{ cuales(c, hermanos().length) }}</span></button>
                  }
                  @if (cambiando()) { <button pButton type="button" class="p-button-text p-button-secondary" [disabled]="ocupado()" (click)="regresar()"><span class="p-button-label">Regresar</span></button> }
                </div>
              } @else {
                <section>
                  <p class="rc-decidido">{{ c.decision_t }}</p>
                  <p class="rc-sub">{{ quienDecidio(c) }}</p>
                  @if (c.resolution_note) { <p class="rc-dicho">{{ c.resolution_note }}</p> }
                </section>
                @if (falla(); as f) { <p class="rc-falla" role="alert">{{ f }}</p> }
                <div class="rc-botones">
                  <button pButton type="button" [disabled]="ocupado()" (click)="pedirCierre('accepted')"><span class="p-button-label">{{ textoDeCerrar(c, 'accepted') }}</span></button>
                  <button pButton type="button" class="p-button-outlined" [disabled]="ocupado()" (click)="cambiar(c)"><span class="p-button-label">Cambiar decisión</span></button>
                </div>
              }
              @if (!cerrando()) {
                <div class="rc-botones rc-lejos">
                  @if (c.kind !== 'sobrante') {
                    <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" [disabled]="ocupado()" (click)="pedirCierre('written_off')"><span class="p-button-label">No se recupera</span></button>
                  }
                  <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" [disabled]="ocupado()" (click)="pedirCierre('discarded')"><span class="p-button-label">Fue error de conteo</span></button>
                </div>
              }
            } @else {
              <section>
                <p class="rc-decidido">{{ c.decision_t }}</p>
                <p class="rc-sub">{{ quienDecidio(c) }}</p>
                @if (c.resolution_note && c.resolution_note !== c.decision_t) { <p class="rc-dicho">{{ c.resolution_note }}</p> }
              </section>
              @if (falla(); as f) { <p class="rc-falla" role="alert">{{ f }}</p> }
            }

            @if (anteriores(c); as antes) {
              @if (antes.length) {
                <section><h3 class="rc-h">Antes se decidió</h3>
                  <ul class="rc-antes">@for (d of antes; track $index) { <li>{{ textos[d.decision] }} <span class="rc-sub">{{ d.at | date: 'dd/MM/yy HH:mm' }}@if (d.by) { · {{ d.by }} }@if (d.note) { · {{ d.note }} }</span></li> }</ul></section>
              }
            }
          </div>
        }
      </app-side-peek>
    </div>
  `,
  styles: [`
    :host { display:block; }
    .surf-page-head { display:flex; justify-content:space-between; align-items:flex-start; gap:var(--sp-4); flex-wrap:wrap; }
    .rc-acciones { display:flex; gap:var(--sp-2); align-items:center; flex-wrap:wrap; }
    .rc-arriba { display:flex; flex-wrap:wrap; align-items:center; gap:var(--sp-3) var(--sp-6); margin-top:var(--sp-3); }
    .rc-arriba app-metric-strip { flex:1 1 26rem; min-width:0; }
    .rc-aviso { margin:var(--sp-2) 0; font-size:var(--fs-sm); color:var(--text-main); }
    .rc-liga { border:0; background:none; padding:var(--sp-1); font:inherit; color:var(--text-main); text-decoration:underline; text-underline-offset:3px; cursor:pointer; }
    .rc-liga:focus-visible { outline:2px solid var(--focus-ring); outline-offset:2px; border-radius:var(--r-sm); }
    .rc-filtros { display:flex; flex-wrap:wrap; gap:var(--sp-3); align-items:flex-end; margin:var(--sp-3) 0; }
    .rc-campo { display:flex; flex-direction:column; gap:var(--sp-1); min-width:0; }
    .rc-campo label { font-size:var(--fs-xs); color:var(--text-muted); }
    .rc-sel { min-width:11rem; }
    .rc-buscar { flex:1 1 16rem; max-width:24rem; }
    .rc-buscar p-iconfield, .rc-q { width:100%; }
    .rc-cuantos { margin-left:auto; font-size:var(--fs-sm); color:var(--text-muted); font-variant-numeric:tabular-nums; }
    .rc-celda { min-width:0; }
    .rc-sub { font-size:var(--fs-xs); color:var(--text-muted); font-weight:400; }
    .rc-celda .rc-sub { display:block; }
    .rc-fuerte + .rc-sub { margin-left:var(--sp-2); }
    .rc-celda .rc-fuerte + .rc-sub { margin-left:0; }
    .rc-fuerte { font-weight:600; }
    .num { font-variant-numeric:tabular-nums; }
    .ta-r { text-align:right; }
    .rc-junto { white-space:nowrap; }
    :host ::ng-deep tr.rc-total > td { border-top:2px solid var(--border-color); font-variant-numeric:tabular-nums; }
    /* dense-table.css esconde el pie al apilar (34rem): aquí el total sí se ve, como una ficha más con sus rótulos. */
    @container densetable (max-width: 34rem) {
      :host ::ng-deep .dt-stack tfoot { display:block; }
      :host ::ng-deep .dt-stack tfoot > tr.rc-total { display:flex; flex-direction:column; gap:.25rem; padding:.5rem 0; border-top:2px solid var(--border-color); }
      :host ::ng-deep .dt-stack tfoot > tr.rc-total > td { display:flex; justify-content:space-between; align-items:baseline; flex-wrap:wrap; gap:var(--sp-1) var(--sp-3); border:0; padding:0 .25rem; min-width:0; }
      :host ::ng-deep .dt-stack tfoot > tr.rc-total > td:empty { display:none; }
      :host ::ng-deep .dt-stack tfoot > tr.rc-total > td[data-label]::before { content:attr(data-label); flex:0 0 auto; max-width:45%; color:var(--text-muted); font-size:var(--fs-xs); font-weight:500; text-align:left; }
    }

    .rc-panel { display:flex; flex-direction:column; gap:var(--sp-5); }
    .rc-panel p { margin:0; }
    .rc-dif { font-size:var(--fs-h2); font-weight:700; line-height:1.2; color:var(--text-main); }
    .rc-datos { display:grid; grid-template-columns:auto 1fr; gap:var(--sp-1) var(--sp-4); margin:var(--sp-3) 0 0; font-size:var(--fs-sm); }
    .rc-datos dt { color:var(--text-muted); }
    .rc-datos dd { margin:0; text-align:right; }
    .rc-opciones { border:0; margin:0; padding:0; display:flex; flex-direction:column; }
    .rc-opciones legend, .rc-h { padding:0; margin:0 0 var(--sp-1); font-size:var(--fs-sm); font-weight:600; color:var(--text-main); }
    .rc-opcion { display:flex; align-items:center; gap:var(--sp-3); min-height:44px; font-size:var(--fs-body); cursor:pointer; }
    .rc-nota-l { font-size:var(--fs-sm); color:var(--text-muted); margin-bottom:calc(-1 * var(--sp-4)); }
    .rc-nota { width:100%; }
    .rc-fila { display:flex; flex-wrap:wrap; align-items:center; gap:var(--sp-2); font-size:var(--fs-sm); }
    .rc-fila label { flex:1 1 100%; color:var(--text-muted); }
    .rc-cant { width:8rem; text-align:right; }
    .rc-botones { display:flex; flex-wrap:wrap; gap:var(--sp-2); }
    .rc-lejos { border-top:1px solid var(--border-color); padding-top:var(--sp-3); }
    .rc-decidido { font-size:var(--fs-lg); font-weight:600; color:var(--text-main); }
    .rc-dicho { margin-top:var(--sp-2); font-size:var(--fs-sm); color:var(--text-main); }
    .rc-falla { font-size:var(--fs-sm); color:var(--bad-soft-fg); }
    .rc-antes { list-style:none; margin:0; padding:0; font-size:var(--fs-sm); }

    @media (max-width: 48rem) {
      .rc-campo { flex:1 1 9rem; }
      .rc-arriba app-metric-strip, .rc-buscar { flex:1 1 100%; max-width:none; }
      .rc-sel { width:100%; min-width:0; }
      .rc-cuantos { margin-left:0; }
      .rc-botones > button { flex:1 1 auto; }
    }
    @media (max-width: 48rem), (pointer: coarse) {
      .rc-acciones > button, .rc-botones > button, .rc-fila > button, .rc-liga { min-height:44px; }
    }
  `],
})
export class ComprasReclamosComponent implements OnInit {
  /** [NAV.7] La barra del apartado «Orden de entrada» del sidebar de Compras: la pintan todas sus páginas. */
  readonly apartadoTabs = ORDEN_ENTRADA_TABS;
  private readonly api = inject(ReceivingClaimsService);
  private readonly comercial = inject(ComercialService);
  private readonly toast = inject(MessageService);
  private readonly confirmar = inject(ConfirmationService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly doc = inject(DOCUMENT);
  // `has()` ya pasa a los roles de plataforma: su JSONB no enumera las claves nuevas (GOTCHAS §4).
  private readonly permisos = inject(PermissionsService);
  readonly puedeDecidir = this.permisos.has(Permission.COMPRAS_COSTO_DECIDIR);
  readonly puedeAsignar = this.permisos.has(Permission.COMMERCIAL_WAREHOUSES_GESTIONAR);

  readonly textos = TEXTO_DE_LA_DECISION;
  readonly estados = [...ESTADOS];
  readonly tipos = [{ label: 'Todo', value: '' }, ...Object.entries(TEXTO_DEL_TIPO).map(([value, label]) => ({ label, value }))];

  readonly estado = signal<Estado>('open');
  readonly sucursal = signal('');
  readonly tipo = signal('');
  readonly rango = signal<Date[] | null>(null);
  readonly busca = signal('');
  /** Llegan desde Proveedores («ver los reclamos de este proveedor») o de un enlace guardado. */
  readonly proveedor = signal('');
  readonly deQuien = signal('');
  /** Con qué filtros está la pantalla: si la dirección cambia a otros, fue un enlace de afuera. */
  private enPantalla = '';
  readonly teclea$ = new Subject<void>();
  private readonly pedir$ = new Subject<void>();

  readonly respuesta = signal<{ total: number; kpis: ReceivingClaimKpis; warehouses: string[] } | null>(null);
  readonly filas = signal<ReclamoEnLista[]>([]);
  readonly cargando = signal(false);
  readonly exportando = signal(false);
  readonly error = signal<string | null>(null);

  /** `[PQ.112.23]` Los avisos de la recepción que se ven arriba de la lista. */
  readonly avisos = signal(0);
  readonly sel = signal<ReclamoEnLista | null>(null);
  readonly decision = signal<DecisionDeReclamo | null>(null);
  readonly nota = signal('');
  readonly cambiando = signal(false);
  /** Cómo se va a cerrar, mientras se escribe la nota. */
  readonly cerrando = signal<Cierre | null>(null);
  readonly ocupado = signal(false);
  readonly falla = signal<string | null>(null);
  readonly cantidadNueva = signal('');
  readonly origen = signal<string | null>(null);
  readonly almacenes = signal<Array<{ label: string; value: string }>>([]);

  readonly cantidad = cantidadDelReclamo;
  readonly abierto = estaAbierto;
  readonly cuales = cualesDelVale;
  /** Las decisiones que ya no valen: la vigente se ve arriba. */
  readonly anteriores = decisionesAnteriores;
  readonly nombreDe = (codigo: string) => warehouseName(codigo);

  readonly cifras = computed<MetricStripItem[]>(() => {
    const k = this.respuesta()?.kpis;
    const debajo = k ? [k.open_without_amount ? `falta sumar ${k.open_without_amount} sin costo` : '', k.open_amount_net ? `más ${this.pesos(k.open_amount_net)} sin impuestos` : ''].filter(Boolean).join(' · ') : '';
    return [
      {
        label: this.avisos() ? 'Reclamos por decidir' : 'Falta decidir', value: k?.undecided ?? '—', format: k ? 'number' : 'text', drill: 'open', drillLabel: 'Ver los que falta decidir',
        sub: k?.undecided ? `${k.undecided === 1 ? 'es de' : 'el más viejo, de'} ${this.hace(k.oldest_undecided_days)}` : undefined,
      },
      { label: 'Por reclamar, con impuestos', value: k?.open_amount ?? '—', format: k ? 'currency2' : 'text', sub: debajo || undefined, drill: 'abiertos', drillLabel: 'Ver los abiertos' },
    ];
  });
  readonly sucursales = computed(() => [{ label: 'Todas', value: '' }, ...(this.respuesta()?.warehouses ?? []).map((c) => ({ label: warehouseName(c), value: c }))]);
  readonly total = computed(() => totalDeReclamos(this.filas()));
  readonly cuantos = computed(() => {
    if (!this.respuesta() || this.error()) return '';
    const total = this.respuesta()?.total ?? 0;
    const a = this.filas().length;
    if (total > a) return `${a.toLocaleString('es-MX')} de ${total.toLocaleString('es-MX')} reclamos`;
    return a === 1 ? '1 reclamo' : `${a} reclamos`;
  });
  readonly hayFiltro = computed(() => !!(this.sucursal() || this.tipo() || this.rango() || this.busca().trim() || this.proveedor() || this.deQuien()));
  /** Una lista vacía dice de qué está vacía, y a dónde ir si hay algo más. */
  readonly vacio = computed<{ titulo: string; boton: string | null }>(() => {
    if (this.hayFiltro()) return { titulo: 'Ningún reclamo con estos filtros', boton: 'Quitar filtros' };
    const abiertos = this.respuesta()?.kpis.open_count ?? 0;
    switch (this.estado()) {
      case 'open': return { titulo: this.avisos() ? 'Ningún reclamo por decidir' : 'Nada por decidir', boton: abiertos ? `Ver ${abiertos === 1 ? 'el abierto' : `los ${abiertos} abiertos`}` : null };
      case 'abiertos': return { titulo: 'Ningún reclamo abierto', boton: null };
      case 'cerrados': return { titulo: 'Ningún reclamo cerrado', boton: null };
      default: return { titulo: 'Ningún reclamo todavía', boton: null };
    }
  });
  readonly nombreDelProveedor = computed(() => this.filas().find((c) => c.supplier_id === this.proveedor())?.supplier_name ?? null);
  readonly faltaOrigen = (c: ReceivingClaim) => c.responsible_kind === 'branch' && !c.responsible_warehouse_id;
  readonly sinOrigen = computed(() => this.respuesta()?.kpis.transfer_without_owner ?? 0);
  readonly primeroSinOrigen = computed(() => (this.puedeAsignar ? this.filas().find((c) => this.faltaOrigen(c)) ?? null : null));

  readonly opciones = computed(() => decisionesPara(this.sel()?.kind));
  /** Al cambiar una ya tomada, sólo si algo cambia: la decisión, o una nota que agregar. */
  readonly hayQueGuardar = computed(() => { const c = this.sel(); return !!c && !!this.decision() && (c.status === 'open' || this.decision() !== c.decision || !!this.nota().trim()); });
  /** Los demás del mismo vale: sólo al decidir por primera vez, no al cambiar uno. */
  readonly hermanos = computed(() => { const c = this.sel(); return c?.status === 'open' ? delMismoVale(c, this.filas()) : []; });
  readonly sucio = computed(() => !!this.sel() && (!!this.nota().trim() || (!!this.decision() && this.decision() !== this.sel()!.decision)));
  readonly subtitulo = computed(() => { const c = this.sel(); return c ? `Vale ${c.folio} · ${c.sucursal_t}` : null; });
  /** «1,250.5» y «12.5» se entienden; vacío o cero no es una cantidad. */
  readonly cantidadValida = computed(() => { const x = Number(this.cantidadNueva().replace(/,/g, '').trim()); return Number.isFinite(x) && x > 0 ? x : null; });

  ngOnInit(): void {
    this.teclea$.pipe(debounceTime(300), takeUntilDestroyed(this.destroyRef)).subscribe(() => this.filtrar());
    // La última petición gana: una respuesta vieja no pisa el filtro nuevo.
    this.pedir$.pipe(
      switchMap(() => this.traer().pipe(map((r) => ({ r, e: null })), catchError((x) => of({ r: null, e: this.motivo(x, 'cargar los reclamos') })))),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(({ r, e: falla }) => {
      this.cargando.set(false);
      this.error.set(falla);
      // Sin respuesta, las cifras de arriba tampoco valen: se quedan en «—», no en las de antes.
      this.respuesta.set(r ? { total: r.total, kpis: r.kpis, warehouses: r.warehouses } : null);
      if (r) this.filas.set(r.data.map(reclamoEnLista));
    });
    // Un aviso de la campana abre esta misma pantalla con otros filtros, aunque ya esté abierta.
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((q) => this.leerDireccion(q));
    if (this.puedeAsignar) {
      this.comercial.listWarehouses(true).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (ws) => this.almacenes.set((ws ?? []).map((w: { id: string; code: string }) => ({ label: warehouseName(w.code), value: w.id }))),
        error: (x) => this.toast.add({ severity: 'warn', summary: 'No se cargaron las sucursales', detail: motivoHttp(x, 'cargar las sucursales') }),
      });
    }
  }

  private leerDireccion(q: ParamMap): void {
    const nueva = EN_LA_DIRECCION.map((k) => q.get(k) ?? '').join('|');
    if (nueva === this.enPantalla) return;
    this.enPantalla = nueva;
    if (this.sel() && !this.sucio()) this.cerrar();
    this.sucursal.set(q.get('wh') ?? '');
    this.tipo.set(q.get('kind') ?? '');
    this.busca.set(q.get('search') ?? '');
    this.proveedor.set(q.get('supplier_id') ?? '');
    this.deQuien.set(q.get('responsible_kind') ?? '');
    const desde = q.get('date_from');
    this.rango.set(desde ? [fechaDeIso(desde), fechaDeIso(q.get('date_to') ?? desde)] : null);
    const e = q.get('status');
    // Un enlace que busca algo (el aviso de una recepción) lo enseña aunque ya esté decidido.
    this.estado.set(ESTADOS.some((x) => x.value === e) ? (e as Estado) : this.busca() ? 'todos' : 'open');
    this.cargar();
  }

  /** La primera página y, si hay más, las que siguen, hasta `PAGINAS`. */
  private traer() {
    return this.api.list(this.consulta(1)).pipe(
      expand((r) => (r.page < PAGINAS && r.page * POR_PAGINA < r.total ? this.api.list(this.consulta(r.page + 1)) : EMPTY)),
      reduce((todo, r) => ({ ...todo, data: [...todo.data, ...r.data] })),
    );
  }

  /** «No tienes permiso» aquí quiere decir otra cosa que en el almacén: decide sólo Compras. */
  private motivo(x: ErrorHttpLike, que: string): string {
    return x?.status === 403 ? 'Tu usuario no tiene permiso para esto: lo que no cuadra lo decide Compras.' : motivoHttp(x, que);
  }

  private consulta(page: number): ClaimsQuery {
    const r = this.rango();
    return {
      status: this.estado() === 'todos' ? undefined : this.estado(),
      responsible_kind: (this.deQuien() || undefined) as ClaimsQuery['responsible_kind'],
      kind: (this.tipo() || undefined) as ClaimsQuery['kind'],
      warehouse_code: this.sucursal() || undefined,
      supplier_id: this.proveedor() || undefined,
      date_from: r?.[0] ? isoDeFechaLocal(r[0]) : undefined,
      date_to: r?.[1] ? isoDeFechaLocal(r[1]) : undefined,
      search: this.busca().trim() || undefined,
      page, pageSize: POR_PAGINA,
    };
  }

  cargar(): void {
    this.cargando.set(true);
    this.pedir$.next();
  }

  filtrar(): void {
    const q = this.consulta(1);
    const queryParams: Record<(typeof EN_LA_DIRECCION)[number], string | null> = {
      status: this.estado(), kind: q.kind ?? null, wh: q.warehouse_code ?? null, search: q.search ?? null, supplier_id: q.supplier_id ?? null,
      responsible_kind: q.responsible_kind ?? null, date_from: q.date_from ?? null, date_to: q.date_to ?? null,
    };
    this.enPantalla = EN_LA_DIRECCION.map((k) => queryParams[k] ?? '').join('|');
    void this.router.navigate([], { relativeTo: this.route, replaceUrl: true, queryParams, queryParamsHandling: 'merge' });
    this.cargar();
  }

  ponerEstado(v: string): void { this.estado.set(v as Estado); this.filtrar(); }
  cambiarRango(r: Date[] | null): void {
    this.rango.set(r?.[0] ? r : null);
    if (!r?.[0] || r[1]) this.filtrar();
  }
  /** Un solo día escogido es un rango de un día. */
  alCerrarRango(): void {
    const r = this.rango();
    if (r?.[0] && !r[1]) this.cambiarRango([r[0], r[0]]);
  }
  quitarProveedor(): void { this.proveedor.set(''); this.deQuien.set(''); this.filtrar(); }
  quitarFiltros(): void {
    this.sucursal.set(''); this.tipo.set(''); this.rango.set(null); this.busca.set(''); this.proveedor.set(''); this.deQuien.set('');
    this.filtrar();
  }

  abrir(c: ReclamoEnLista | null): void {
    if (!c) return;
    this.sel.set(c);
    this.regresar();
    this.cantidadNueva.set('');
    this.origen.set(null);
  }
  cerrar(): void { this.sel.set(null); }
  cambiar(c: ReclamoEnLista): void { this.cambiando.set(true); this.decision.set(c.decision); this.falla.set(null); }
  /** Al estado en que se abrió el panel: sin decisión nueva, sin cierre a medias y sin nota. */
  regresar(): void { this.cambiando.set(false); this.cerrando.set(null); this.decision.set(null); this.nota.set(''); this.falla.set(null); }

  /** La misma decisión en uno o en todos los de la recepción. Las que cierran preguntan antes: un reclamo cerrado no se reabre. */
  guardar(cuales: readonly ReclamoEnLista[]): void {
    const d = this.decision();
    if (!d || !cuales.length || this.ocupado()) return;
    if (['open', 'claimed'].includes(estadoDeLaDecision(d))) { this.mandar(d, cuales); return; }
    const varios = cuales.length > 1;
    this.confirmar.confirm({
      header: TEXTO_DE_LA_DECISION[d],
      message: varios ? `Se cierran ${cuales.length} productos del vale ${cuales[0].folio} y ya no se pueden cambiar.` : `Se cierra el reclamo de ${cuales[0].producto_t} y ya no se puede cambiar.`,
      acceptLabel: varios ? `Cerrar los ${cuales.length}` : 'Cerrar reclamo', rejectLabel: 'Regresar', rejectButtonProps: { severity: 'secondary', outlined: true },
      accept: () => this.mandar(d, cuales),
    });
  }

  /** Lo que falla se queda abierto y se dice cuál fue. */
  private mandar(d: DecisionDeReclamo, cuales: readonly ReclamoEnLista[]): void {
    if (this.ocupado()) return;
    const note = this.nota().trim() || undefined;
    this.ocupado.set(true);
    this.falla.set(null);
    from(cuales).pipe(
      concatMap((c) => this.api.decide(c.id, { decision: d, note, seen_decision: c.decision }).pipe(
        map((r) => ({ c, r, e: '', choque: false })),
        catchError((x: ErrorHttpLike) => of({ c, r: null, e: this.motivo(x, 'guardar la decisión'), choque: x?.status === 409 })))),
      toArray(), takeUntilDestroyed(this.destroyRef),
    ).subscribe((hechos) => {
      this.ocupado.set(false);
      const bien = hechos.filter((h) => h.r);
      const mal = hechos.filter((h) => !h.r);
      for (const h of bien) this.poner(h.r!);
      if (bien.length) this.avisar(TEXTO_DE_LA_DECISION[d], bien.length === 1 ? bien[0].c.producto_t : `${bien.length} productos del vale ${bien[0].c.folio}`);
      if (mal.length) {
        if (!mal.some((m) => m.c.id === this.sel()?.id)) this.sel.set(this.filas().find((x) => x.id === mal[0].c.id) ?? null);
        this.falla.set(mal.length === 1 ? `${mal[0].c.producto_t}: ${mal[0].e}` : `Faltaron ${mal.length} productos. ${mal[0].e}`);
        if (mal.some((m) => m.choque)) this.releer();
        else if (bien.length) this.cargar();
        return;
      }
      this.seguir(new Set(bien.map((h) => h.c.id)));
    });
  }

  textoDeCerrar(c: ReclamoEnLista, x: Cierre): string {
    return x === 'written_off' ? 'No se recupera' : x === 'discarded' ? 'Fue error de conteo' : textoDeCumplido(c.decision);
  }

  /** El segundo paso, en el mismo panel: dice que ya no se cambia y pide la nota de ese cierre. */
  pedirCierre(x: Cierre): void {
    this.regresar();
    this.cerrando.set(x);
    this.enfocar('rc-nota');
  }

  /** Cierra el reclamo (no se reabre, ADR-053). Si estaba sin decidir, sigue el siguiente; si ya se había decidido, se queda en la lista. */
  cerrarReclamo(c: ReclamoEnLista, resolution: Cierre): void {
    const note = this.nota().trim() || undefined;
    if (this.ocupado() || (resolution === 'discarded' && !note)) return;
    const sinDecidir = c.status === 'open';
    const texto = this.textoDeCerrar(c, resolution);
    this.ocupado.set(true);
    this.falla.set(null);
    this.api.resolve(c.id, { resolution, note, seen_decision: c.decision }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.ocupado.set(false);
        this.poner(r);
        this.avisar(texto, c.producto_t);
        if (sinDecidir) this.seguir(new Set([c.id])); else { this.cerrar(); this.cargar(); }
      },
      error: (x: ErrorHttpLike) => {
        this.ocupado.set(false);
        this.falla.set(this.motivo(x, 'cerrar el reclamo'));
        if (x?.status === 409) this.releer();
      },
    });
  }

  /** Alguien más lo cambió: la lista y el panel enseñan cómo quedó, con el motivo a la vista. */
  private releer(): void {
    const id = this.sel()?.id;
    this.cerrando.set(null);
    this.cambiando.set(false);
    this.cargar();
    if (id) this.api.detail(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => { if (r.status !== 'open') this.decision.set(null); this.poner(r); },
      error: () => undefined,
    });
  }

  guardarCantidad(c: ReclamoEnLista): void {
    const cuanto = this.cantidadValida();
    if (!cuanto || this.ocupado()) return;
    this.ocupado.set(true);
    this.falla.set(null);
    this.api.setQty(c.id, cuanto).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => { this.ocupado.set(false); this.poner(r); this.avisar('Cantidad guardada', c.producto_t); this.cargar(); },
      error: (x) => { this.ocupado.set(false); this.falla.set(this.motivo(x, 'guardar la cantidad')); },
    });
  }

  guardarOrigen(c: ReclamoEnLista): void {
    const almacen = this.origen();
    if (!almacen || !c.responsible_code || this.ocupado()) return;
    this.ocupado.set(true);
    this.falla.set(null);
    this.api.setTransferOrigin(c.responsible_code, almacen).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => { this.ocupado.set(false); this.avisar('Sucursal asignada', r.claims_reassigned === 1 ? '1 reclamo' : `${r.claims_reassigned} reclamos`); this.cerrar(); this.cargar(); },
      error: (x) => { this.ocupado.set(false); this.falla.set(motivoHttp(x, 'asignar la sucursal')); },
    });
  }

  /** El que sigue por decidir se abre solo, listo para escoger; si ya no queda, se cierra el panel. */
  private seguir(resueltos: ReadonlySet<string>): void {
    const sig = siguientePorDecidir(this.filas(), resueltos);
    if (sig) { this.abrir(sig); this.enfocar(`rc-d-${decisionesPara(sig.kind)[0]}`); } else this.cerrar();
    this.cargar();
  }
  private poner(r: ReceivingClaim): void {
    this.filas.update((fs) => fs.map((x) => (x.id === r.id ? reclamoEnLista({ ...x, ...r }) : x)));
    // El abierto se queda abierto aunque la lista nueva ya no lo traiga: lo que otra persona decidió sale de «Falta decidir».
    this.sel.update((s) => (s?.id === r.id ? reclamoEnLista({ ...s, ...r }) : s));
  }
  private avisar(summary: string, detail: string): void { this.toast.add({ severity: 'success', summary, detail }); }
  private enfocar(id: string): void { setTimeout(() => this.doc.getElementById(id)?.focus()); }

  quienDecidio(c: ReclamoEnLista): string {
    const quien = c.resolved_at ? c.resolved_by_username : c.claimed_by_username;
    const cuando = c.resolved_at ?? c.claimed_at;
    if (!cuando) return '';
    const f = new Date(cuando).toLocaleString('es-MX', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
    return quien ? `${quien} · ${f}` : f;
  }

  /** Todo lo que cumple el filtro, no sólo lo que cabe en la pantalla. */
  async exportar(): Promise<void> {
    if (this.exportando()) return;
    this.exportando.set(true);
    try {
      const todas = [...this.filas()];
      for (let p = Math.ceil(todas.length / POR_PAGINA) + 1; todas.length < (this.respuesta()?.total ?? 0); p++) {
        const r = await firstValueFrom(this.api.list(this.consulta(p)));
        if (!r.data.length) break;
        todas.push(...r.data.map(reclamoEnLista));
      }
      const cols: XlsxCol<ReclamoEnLista>[] = [
        { header: 'Cierre de la recepción', get: (c) => isoDeFechaLocal(new Date(c.opened_at)), type: 'date', width: 16 },
        { header: 'Sucursal', get: (c) => c.sucursal_t, width: 20 },
        { header: 'Vale', get: (c) => c.folio },
        { header: 'Orden de compra', get: (c) => c.oc_folio ?? '' },
        { header: 'Proveedor', get: (c) => c.proveedor_t, width: 32 },
        { header: 'SKU', get: (c) => c.sku ?? '' },
        { header: 'Producto', get: (c) => c.product_name ?? '', width: 40 },
        { header: 'Qué pasó', get: (c) => TEXTO_DEL_TIPO[c.kind], width: 18 },
        { header: 'En el vale', get: (c) => c.expected_qty, type: 'decimal' },
        { header: 'Llegó', get: (c) => c.received_qty, type: 'decimal' },
        { header: 'Diferencia', get: (c) => (c.qty_claimed == null ? null : c.diferencia_n), type: 'decimal' },
        { header: 'Unidad', get: (c) => this.unidad(c) },
        { header: 'En cajas', get: (c) => (c.entry_write_id ? c.notes ?? '' : ''), width: 26 },
        { header: 'Faltó, con impuestos', get: (c) => (c.amount_source === 'con_impuesto' && c.kind !== 'sobrante' ? c.amount : null), type: 'money', width: 18, total: true },
        { header: 'Llegó de más, con impuestos', get: (c) => (c.amount_source === 'con_impuesto' && c.kind === 'sobrante' ? c.amount : null), type: 'money', width: 18, total: true },
        ...(todas.some((c) => c.amount != null && c.amount_source !== 'con_impuesto')
          ? [{ header: 'Importe, sin impuestos', get: (c: ReclamoEnLista) => (c.amount_source === 'con_impuesto' ? null : c.amount), type: 'money' as const, width: 18, total: true }] : []),
        { header: 'Decisión', get: (c) => c.decision_t, width: 20 },
        { header: 'Nota', get: (c) => c.resolution_note ?? '', width: 32 },
        { header: 'Se cerró', get: (c) => (c.resolved_at ? isoDeFechaLocal(new Date(c.resolved_at)) : null), type: 'date' },
        { header: 'Contó', get: (c) => c.counted_by ?? '', width: 18 },
        { header: 'Cerró la recepción', get: (c) => c.closed_by ?? '', width: 18 },
      ];
      await exportXlsx(`reclamos-de-recepcion-${isoDeFechaLocal(new Date())}`, [
        { name: 'Reclamos de recepción', title: 'Lo que no cuadró al recibir', subtitle: this.alcance(), rows: todas, cols },
      ]);
    } catch (x) {
      this.toast.add({ severity: 'error', summary: 'No se exportó el reporte', detail: this.motivo(x as ErrorHttpLike, 'exportar el reporte') });
    } finally {
      this.exportando.set(false);
    }
  }
  /** Con qué filtros salió el reporte. */
  private alcance(): string {
    const r = this.rango();
    const f = (d: Date) => d.toLocaleDateString('es-MX');
    return [
      ESTADOS.find((e) => e.value === this.estado())!.label,
      this.sucursal() ? warehouseName(this.sucursal()) : 'Todas las sucursales',
      this.tipo() ? TEXTO_DEL_TIPO[this.tipo() as keyof typeof TEXTO_DEL_TIPO] : '',
      this.proveedor() ? `Proveedor: ${this.nombreDelProveedor() ?? 'el del enlace'}` : '',
      this.deQuien() ? (this.deQuien() === 'branch' ? 'Sólo traspasos' : 'Sólo proveedores') : '',
      r?.[0] ? `Del ${f(r[0])} al ${f(r[1] ?? r[0])}` : '',
      this.busca().trim() ? `Busca: ${this.busca().trim()}` : '',
    ].filter(Boolean).join(' · ');
  }
  private unidad(c: ReclamoEnLista): string { return c.qty_unit === 'ambigua' ? '' : cantidadDelReclamo(1, c.qty_unit).replace(/^1\s*/, ''); }

  hace(dias: number): string { return dias === 0 ? 'hoy' : dias === 1 ? 'hace 1 día' : `hace ${dias} días`; }
  pesos(v: number): string { return v.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' }); }
}
