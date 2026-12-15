import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { ToastModule } from 'primeng/toast';
import { InputTextModule } from 'primeng/inputtext';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { SelectButtonModule } from 'primeng/selectbutton';
import { DatePickerModule } from 'primeng/datepicker';
import { TagModule } from 'primeng/tag';
import { DialogModule } from 'primeng/dialog';
import { TextareaModule } from 'primeng/textarea';
import { MessageService } from 'primeng/api';
import type { FiscalProveedorRepDto, FiscalReclamoRepDto, FiscalRepPorReclamarDto } from '@megadulces/contracts';
import { filtrarPorBusqueda } from '@megadulces/ui-web';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { MetricStripComponent, MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { ContextHelpComponent } from '../../../shared/context-help/context-help.component';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { ConciliacionService, PpdRow, ConciliacionStats, CruceStats, CfdiSinPoliza, PolizaSinCfdi, ConcFilters } from '../conciliacion.service';
import {
  avisoDeProveedor, dineroExacto, estadoDelReclamo, fechaCorta, lineaSinPago, motivoValido, proveedoresSinReclamar,
  puedeMarcarReclamado, resumenRep, textoCorreo, ultimoRepEnPalabras, uuidsParaReclamar, type EstadoDelReclamo, type ResumenRep,
} from '../rep-por-reclamar-formato';

type Vista = 'reclamar' | 'rep' | 'cruce';
/** Qué lista pinta la tabla por proveedor: sólo las vencidas se reclaman; las por vencer no se copian. */
type ModoRep = 'vencidas' | 'por_vencer' | 'sin_ligar';

/**
 * FISCAL.5 — Conciliación (Operations). Tres vistas:
 *  - `[PGP.259]` **REP por reclamar** (la primera y por omisión): las PPD recibidas que ya pagamos y no
 *    tienen su complemento de pago, por proveedor, para que Contabilidad se lo pida. Sin REP no se
 *    acredita el IVA ni el IEPS. «Copiar para el correo» deja listo el texto para el proveedor.
 *    R2: la lista principal es sólo lo VENCIDO (pago en Kepler, o egreso en ContPAQi desde R3, y ya pasó el día 5 del mes siguiente);
 *    lo que sigue en plazo va plegado en «Por vencer». Quien tiene `FISCAL_REP_RECLAMAR` marca al
 *    proveedor como reclamado (después de copiar se le ofrece, nunca en automático) y lo deshace con motivo.
 *  - **Saldo insoluto**: PPD con pagos parciales.
 *  - **CFDI ↔ póliza** (heurístico, sobre los periodos descargados).
 *
 * La sub-pestaña «PPD sin REP» se quitó: mezclaba facturas sin pagar y no miraba la réplica de ContPAQi,
 * así que contaba otra cosa que la lista nueva con casi el mismo nombre (ley 12).
 */
@Component({
  selector: 'app-contabilidad-conciliacion',
  standalone: true,
  imports: [CommonModule, FormsModule, ButtonModule, TableModule, ToastModule, InputTextModule, IconFieldModule, InputIconModule, SelectButtonModule, DatePickerModule, TagModule, DialogModule, TextareaModule, MetricStripComponent, FreshnessPillComponent, LoadStateComponent, ContextHelpComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [MessageService],
  template: `
    <div class="surf-page in">
      <p-toast></p-toast>

      <!-- R2 · Deshacer un reclamo: el motivo es obligatorio y el botón rojo es la confirmación. -->
      <p-dialog [visible]="!!aDeshacer()" (visibleChange)="!$event && cerrarDeshacer()" [modal]="true" [style]="{ width: '480px' }"
                header="Deshacer reclamo" [dismissableMask]="!deshaciendo()" [closable]="!deshaciendo()">
        @if (aDeshacer(); as x) {
          <div class="co-dlg">
            <p class="co-dlg-quien">{{ x.nombre }} · reclamado el {{ fechaCorta(x.reclamo.claimed_on) }} · {{ x.reclamo.facturas }} {{ x.reclamo.facturas === 1 ? 'factura' : 'facturas' }}</p>
            <label class="co-dlg-field" for="co-motivo">Motivo
              <textarea pTextarea id="co-motivo" name="motivo" rows="2" maxlength="500" [disabled]="deshaciendo()"
                        placeholder="Se marcó al proveedor equivocado" aria-describedby="co-motivo-ayuda"
                        [ngModel]="motivo()" (ngModelChange)="motivo.set($event)"></textarea>
            </label>
            <p id="co-motivo-ayuda" class="co-dlg-ayuda" aria-live="polite">{{ motivoOk() ? 'Queda escrito con tu nombre y la fecha.' : 'Escribe el motivo (4 caracteres o más).' }}</p>
          </div>
        }
        <ng-template #footer>
          <button pButton type="button" [text]="true" severity="secondary" (click)="cerrarDeshacer()" [disabled]="deshaciendo()"><span class="p-button-label">Cancelar</span></button>
          <button pButton type="button" severity="danger" (click)="confirmarDeshacer()" [disabled]="!motivoOk() || deshaciendo()">
            <span class="p-button-label">{{ deshaciendo() ? 'Deshaciendo…' : 'Deshacer reclamo' }}</span>
          </button>
        </ng-template>
      </p-dialog>

      <header class="surf-page-head co-head">
        <div class="surf-page-head-text">
          <h1 class="co-h1">Conciliación fiscal <app-context-help topic="conciliacion" /></h1>
          <p class="surf-page-sub">Complementos de pago por reclamar, saldo insoluto y cruce con pólizas.</p>
        </div>
        <div class="co-head-actions">
          <button pButton type="button" class="p-button-sm p-button-text" [loading]="loading() || repLoading()" (click)="reload()"><span class="p-button-icon p-button-icon-left pi pi-refresh" aria-hidden="true"></span><span class="p-button-label">Actualizar</span></button>
          @if (loadedAt()) { <app-freshness-pill measures="fetch" [since]="loadedAt()" /> }
        </div>
      </header>

      <div class="co-viewsel">
        <p-selectbutton styleClass="sb-liquid" [options]="viewOpts" [ngModel]="view()" (ngModelChange)="setView($event)" optionLabel="label" optionValue="value" [allowEmpty]="false" ariaLabel="Vista de conciliación" />
      </div>

      <div class="co-filters">
        <p-iconfield iconPosition="left" class="co-search">
          <p-inputicon class="pi pi-search" />
          <input type="text" pInputText [placeholder]="view() === 'reclamar' ? 'Buscar proveedor o RFC…' : 'Buscar RFC del proveedor…'" [ngModel]="rfc" (ngModelChange)="onBuscar($event)" (keyup.enter)="view() !== 'reclamar' && applyFilters()" enterkeyhint="search" autocomplete="off" aria-label="Buscar por proveedor o RFC" />
        </p-iconfield>
        <label class="co-field"><span>Desde</span>
          <p-datepicker [(ngModel)]="fromD" (onSelect)="applyFilters()" (onClear)="applyFilters()" dateFormat="yy-mm-dd" [showIcon]="true" [showClear]="true" appendTo="body" placeholder="Desde" />
        </label>
        @if (view() !== 'reclamar') {
          <label class="co-field"><span>Hasta</span>
            <p-datepicker [(ngModel)]="toD" (onSelect)="applyFilters()" (onClear)="applyFilters()" dateFormat="yy-mm-dd" [showIcon]="true" [showClear]="true" appendTo="body" placeholder="Hasta" />
          </label>
        }
        @if (view() === 'rep') {
          <p-selectbutton styleClass="sb-liquid" [options]="rolOpts" [ngModel]="rol()" (ngModelChange)="setRol($event)" optionLabel="label" optionValue="value" [allowEmpty]="false" ariaLabel="Rol de los comprobantes" />
        }
        @if (view() !== 'reclamar') {
          <button pButton type="button" class="p-button-sm p-button-outlined" (click)="applyFilters()"><span class="p-button-icon p-button-icon-left pi pi-filter" aria-hidden="true"></span><span class="p-button-label">Buscar</span></button>
        }
        @if (hasFilters()) { <button pButton type="button" class="p-button-sm p-button-text" (click)="clearFilters()"><span class="p-button-icon p-button-icon-left pi pi-times" aria-hidden="true"></span><span class="p-button-label">Limpiar</span></button> }
      </div>

      @if (view() === 'reclamar') {
        <app-load-state [loading]="repLoading() && !repData()" [error]="repError()" [isEmpty]="reclamarVacio()" [skeletonRows]="8"
                        errorTitle="No se pudieron cargar los REP por reclamar" emptyIcon="pi-check-circle"
                        [emptyTitle]="'Sin REP por reclamar desde ' + fechaCorta(repData()?.desde)" [emptyHint]="sinPagoLinea()"
                        (retry)="cargarReclamar()">
          @if (repData(); as d) {
            <app-metric-strip [items]="reclamarItems()" ariaLabel="REP por reclamar" />
            <p class="co-linea">REP vistos hasta: ContPAQi {{ fechaCorta(d.fuentes.replica_contpaqi_hasta) }} · descarga del SAT {{ fechaCorta(d.fuentes.descarga_sat_hasta) }} · facturas desde {{ fechaCorta(d.desde) }}@if (d.fuentes.egresos_contpaqi === false) { · sin pólizas de ContPAQi: el pago sólo se leyó de Kepler }</p>
            @if (sinPagoLinea(); as a) { <p class="co-linea co-muted">{{ a }}</p> }

            <section class="co-block dt-scope" aria-labelledby="co-h-pag">
              <div class="co-bh"><h2 id="co-h-pag" class="co-h2">Vencidas sin REP</h2>
                <span class="co-count" aria-live="polite">{{ pagadasVis().length }} de {{ d.proveedores.length }} proveedores</span></div>
              <ng-container *ngTemplateOutlet="tablaProv; context: { $implicit: pagadasVis(), modo: 'vencidas', res: resPag() }" />
            </section>

            @if (d.por_vencer.length) {
              <section class="co-block dt-scope">
                <button type="button" class="co-plegable" [attr.aria-expanded]="verPorVencer()" aria-controls="co-porvencer" (click)="verPorVencer.set(!verPorVencer())">
                  <i class="pi" [class.pi-chevron-down]="verPorVencer()" [class.pi-chevron-right]="!verPorVencer()" aria-hidden="true"></i>
                  <span class="co-h2">Por vencer: pagadas, todavía en plazo</span>
                  <span class="co-count">{{ resPor().facturas }} facturas de {{ porVencerVis().length }} de {{ d.por_vencer.length }} proveedores</span>
                </button>
                @if (verPorVencer()) {
                  <div id="co-porvencer">
                    <ng-container *ngTemplateOutlet="tablaProv; context: { $implicit: porVencerVis(), modo: 'por_vencer', res: resPor() }" />
                  </div>
                }
              </section>
            }

            @if (d.sin_ligar.length) {
              <section class="co-block dt-scope">
                <button type="button" class="co-plegable" [attr.aria-expanded]="verSinLigar()" aria-controls="co-sinligar" (click)="verSinLigar.set(!verSinLigar())">
                  <i class="pi" [class.pi-chevron-down]="verSinLigar()" [class.pi-chevron-right]="!verSinLigar()" aria-hidden="true"></i>
                  <span class="co-h2">Sin ligar a un pago: no se sabe si se pagaron</span>
                  <span class="co-count">{{ resSin().facturas }} facturas de {{ sinLigarVis().length }} de {{ d.sin_ligar.length }} proveedores</span>
                </button>
                @if (verSinLigar()) {
                  <div id="co-sinligar">
                    <ng-container *ngTemplateOutlet="tablaProv; context: { $implicit: sinLigarVis(), modo: 'sin_ligar', res: resSin() }" />
                  </div>
                }
              </section>
            }
          }
        </app-load-state>
      } @else if (view() === 'rep') {
        @if (repStats(); as s) {
          <app-metric-strip [items]="repItems(s)" ariaLabel="Resumen saldo insoluto" />
        }
        <div class="card-premium card-flat">
          <p-table [value]="saldoInsoluto()" styleClass="p-datatable-sm co-table" [rowHover]="true" [loading]="loading()" [scrollable]="true" scrollHeight="520px"
                   [lazy]="true" [paginator]="total() > 50" [rows]="50" [first]="offset()" [totalRecords]="total()" (onLazyLoad)="onPage($event)">
            <ng-template #header>
              <tr><th>Proveedor</th><th style="width:12rem">UUID</th><th style="width:7rem">Fecha</th><th class="ta-r" style="width:9rem">Total</th><th class="ta-r" style="width:9rem">Pagado</th><th class="ta-r" style="width:9rem">Saldo</th></tr>
            </ng-template>
            <ng-template #body let-r>
              <tr>
                <td><div class="co-name">{{ r.emisor_nombre || r.emisor_rfc || '—' }}</div><div class="co-rfc mono">{{ r.emisor_rfc }}</div></td>
                <td class="mono co-uuid">{{ r.uuid }}</td>
                <td class="mono">{{ r.fecha ? (r.fecha | date:'dd/MM/yy') : '—' }}</td>
                <td class="ta-r mono">{{ money(r.total) }}</td>
                <td class="ta-r mono">{{ money(r.pagado) }}</td>
                <td class="ta-r strong mono" [class.bad]="+r.saldo > 0">{{ money(r.saldo) }}</td>
              </tr>
            </ng-template>
            <ng-template #emptymessage><tr><td colspan="6" class="co-empty">{{ emptyMsg() }}@if (errored()) { <button pButton type="button" class="p-button-sm p-button-text" (click)="reload()"><span class="p-button-label">Reintentar</span></button> }</td></tr></ng-template>
          </p-table>
        </div>
      } @else {
        @if (cruceStats(); as s) {
          <app-metric-strip [items]="cruceItems(s)" ariaLabel="Resumen cruce pólizas/CFDI" />
        }
        <div class="co-subseg">
          <p-selectbutton styleClass="sb-liquid" [options]="cruceTabOpts" [ngModel]="cruceTab()" (ngModelChange)="setCruceTab($event)" optionLabel="label" optionValue="value" [allowEmpty]="false" ariaLabel="Sub-vista cruce" />
        </div>
        <div class="card-premium card-flat">
          @if (cruceTab() === 'poliza') {
            <p-table [value]="polizaSinCfdi()" styleClass="p-datatable-sm co-table" [rowHover]="true" [loading]="loading()" [scrollable]="true" scrollHeight="520px"
                     [lazy]="true" [paginator]="total() > 50" [rows]="50" [first]="offset()" [totalRecords]="total()" (onLazyLoad)="onPage($event)">
              <ng-template #header><tr><th>Beneficiario</th><th style="width:10rem">Documento</th><th style="width:7rem">Fecha</th><th class="ta-r" style="width:10rem">Importe</th></tr></ng-template>
              <ng-template #body let-r>
                <tr><td><div class="co-name">{{ r.beneficiario || r.rfc || '—' }}</div><div class="co-rfc mono">{{ r.rfc }}</div></td>
                <td class="mono">{{ r.sucursal }}/{{ r.doc_tipo }}/{{ r.doc_folio }}</td>
                <td class="mono">{{ r.fecha ? (r.fecha | date:'dd/MM/yy') : '—' }}</td>
                <td class="ta-r strong mono">{{ money(r.importe) }}</td></tr>
              </ng-template>
              <ng-template #emptymessage><tr><td colspan="4" class="co-empty">{{ emptyMsg() }}@if (errored()) { <button pButton type="button" class="p-button-sm p-button-text" (click)="reload()"><span class="p-button-label">Reintentar</span></button> }</td></tr></ng-template>
            </p-table>
          } @else {
            <p-table [value]="cfdiSinPoliza()" styleClass="p-datatable-sm co-table" [rowHover]="true" [loading]="loading()" [scrollable]="true" scrollHeight="520px"
                     [lazy]="true" [paginator]="total() > 50" [rows]="50" [first]="offset()" [totalRecords]="total()" (onLazyLoad)="onPage($event)">
              <ng-template #header><tr><th>Emisor</th><th style="width:12rem">UUID</th><th style="width:7rem">Fecha</th><th style="width:5rem">Método</th><th class="ta-r" style="width:10rem">Total</th></tr></ng-template>
              <ng-template #body let-r>
                <tr><td><div class="co-name">{{ r.emisor_nombre || r.emisor_rfc || '—' }}</div><div class="co-rfc mono">{{ r.emisor_rfc }}</div></td>
                <td class="mono co-uuid">{{ r.uuid }}</td>
                <td class="mono">{{ r.fecha ? (r.fecha | date:'dd/MM/yy') : '—' }}</td>
                <td>@if (r.metodo_pago) { <p-tag [value]="r.metodo_pago" severity="secondary" styleClass="co-chip" /> } @else { — }</td>
                <td class="ta-r strong mono">{{ money(r.total) }}</td></tr>
              </ng-template>
              <ng-template #emptymessage><tr><td colspan="5" class="co-empty">{{ emptyMsg() }}@if (errored()) { <button pButton type="button" class="p-button-sm p-button-text" (click)="reload()"><span class="p-button-label">Reintentar</span></button> }</td></tr></ng-template>
            </p-table>
          }
        </div>
      }
    </div>

    <!-- [PGP.259] La tabla por proveedor: la misma para las vencidas, las por vencer y las sin ligar; el modo
         decide qué columnas lleva. El pie va ANTES que el desglose para que la compuerta de contrato de tabla lea
         el pie de esta tabla. -->
    <ng-template #tablaProv let-lista let-modo="modo" let-res="res">
      <p-table [value]="lista" dataKey="emisor_rfc" size="small" class="surf-table surf-table--plain dt-stack co-prov-table" [rowHover]="true"
               [paginator]="lista.length > 50" [rows]="50">
        <ng-template #header>
          <tr>
            <th scope="col" class="co-tog"><span class="sr-only">Facturas</span></th>
            <th scope="col" pSortableColumn="emisor_nombre">Proveedor <p-sort-icon field="emisor_nombre" /></th>
            <th scope="col" class="ta-r comm-num" pSortableColumn="facturas.length">Facturas <p-sort-icon field="facturas.length" /></th>
            <th scope="col" class="ta-r comm-num" pSortableColumn="total">Total con impuestos <p-sort-icon field="total" /></th>
            <th scope="col" class="ta-r comm-num" pSortableColumn="iva">IVA <p-sort-icon field="iva" /></th>
            <th scope="col" class="ta-r comm-num" pSortableColumn="ieps">IEPS <p-sort-icon field="ieps" /></th>
            <th scope="col" class="ta-r comm-num" pSortableColumn="dias_mas_vieja">Días de la más vieja <p-sort-icon field="dias_mas_vieja" /></th>
            <th scope="col" pSortableColumn="ultimo_rep">Fecha del último REP <p-sort-icon field="ultimo_rep" /></th>
            @if (modo === 'vencidas') {
              <th scope="col" pSortableColumn="reclamo.claimed_on">Reclamo <p-sort-icon field="reclamo.claimed_on" /></th>
            }
            @if (modo !== 'por_vencer') { <th scope="col"><span class="sr-only">Acción</span></th> }
          </tr>
        </ng-template>
        <ng-template #body let-p let-expanded="expanded">
          <tr>
            <td class="co-tog">
              <button type="button" class="co-tog-btn" [pRowToggler]="p" [attr.aria-expanded]="expanded"
                      [attr.aria-label]="(expanded ? 'Ocultar facturas de ' : 'Ver facturas de ') + (p.emisor_nombre || p.emisor_rfc)">
                <i class="pi" [class.pi-chevron-down]="expanded" [class.pi-chevron-right]="!expanded" aria-hidden="true"></i>
              </button>
            </td>
            <td data-label="Proveedor">
              <div class="co-prov">{{ p.emisor_nombre || p.emisor_rfc }}</div>
              <div class="co-rfc mono">{{ p.emisor_rfc }}</div>
              @if (aviso(p); as a) { <div class="co-aviso">{{ a }}</div> }
            </td>
            <td class="ta-r comm-num" data-label="Facturas">{{ p.facturas.length }}</td>
            <td class="ta-r comm-num strong" data-label="Total con impuestos">{{ money(p.total) }}</td>
            <td class="ta-r comm-num" data-label="IVA">{{ money(p.iva) }}</td>
            <td class="ta-r comm-num" data-label="IEPS">{{ money(p.ieps) }}</td>
            <td class="ta-r comm-num" data-label="Días de la más vieja">{{ p.dias_mas_vieja }}</td>
            <td data-label="Fecha del último REP">{{ ultimoRep(p.ultimo_rep) }}</td>
            @if (modo === 'vencidas') {
              <td data-label="Reclamo">
                @if (reclamoDe(p); as r) {
                  @if (r.linea) {
                    <div class="co-rec">{{ r.linea }}</div>
                    @if (r.nuevas) { <div class="co-rec-nuevas">{{ r.nuevas }}</div> }
                    @if (puedeReclamar() && p.reclamo) {
                      <button pButton type="button" class="p-button-sm p-button-text p-button-danger co-deshacer" (click)="abrirDeshacer(p)"
                              [disabled]="!!marcando() || deshaciendo()" [attr.aria-label]="'Deshacer el reclamo a ' + (p.emisor_nombre || p.emisor_rfc)">
                        <span class="p-button-label">Deshacer</span>
                      </button>
                    }
                  } @else {
                    <span class="co-muted">Sin reclamar</span>
                  }
                }
              </td>
            }
            @if (modo !== 'por_vencer') {
              <td class="ta-r">
                <div class="co-acciones">
                  <button pButton type="button" class="p-button-sm p-button-outlined co-copiar" [id]="'co-copiar-' + p.emisor_rfc" (click)="copiar(p, modo)" [attr.aria-label]="'Copiar para el correo a ' + (p.emisor_nombre || p.emisor_rfc)">
                    <span class="p-button-icon p-button-icon-left pi pi-copy" aria-hidden="true"></span><span class="p-button-label">Copiar para el correo</span>
                  </button>
                  @if (modo === 'vencidas' && puedeReclamar() && puedeMarcar(p)) {
                    <button pButton type="button" class="p-button-sm p-button-outlined co-marcar" [class.co-marcar-ofrecido]="recienCopiado() === p.emisor_rfc"
                            [id]="'co-marcar-' + p.emisor_rfc" (click)="marcarReclamado(p)" [disabled]="!!marcando() || deshaciendo()"
                            [attr.aria-label]="'Marcar reclamado a ' + (p.emisor_nombre || p.emisor_rfc)">
                      <span class="p-button-icon p-button-icon-left pi" [class.pi-check]="marcando() !== p.emisor_rfc" [class.pi-spin]="marcando() === p.emisor_rfc" [class.pi-spinner]="marcando() === p.emisor_rfc" aria-hidden="true"></span>
                      <span class="p-button-label">{{ marcando() === p.emisor_rfc ? 'Marcando…' : 'Marcar reclamado' }}</span>
                    </button>
                  }
                </div>
              </td>
            }
          </tr>
        </ng-template>
        <!-- El total de lo que se ve con la búsqueda, todas las páginas. A 390 px dense-table.css lo esconde; en las
             vencidas la tira de arriba cuenta lo mismo. -->
        <ng-template #footer>
          <tr class="co-total">
            <td></td>
            <td><span class="strong">Total</span> <span class="co-muted">{{ res.proveedores }} {{ res.proveedores === 1 ? 'proveedor' : 'proveedores' }}</span></td>
            <td class="ta-r comm-num" data-label="Facturas">{{ res.facturas }}</td>
            <td class="ta-r comm-num strong" data-label="Total con impuestos">{{ money(res.total) }}</td>
            <td class="ta-r comm-num" data-label="IVA">{{ money(res.iva) }}</td>
            <td class="ta-r comm-num" data-label="IEPS">{{ money(res.ieps) }}</td>
            <td [attr.colspan]="columnasProv(modo) - 6"></td>
          </tr>
        </ng-template>
        <ng-template #emptymessage>
          <tr><td [attr.colspan]="columnasProv(modo)" class="co-empty">@if (rfc.trim()) { Ningún proveedor coincide con «{{ rfc.trim() }}». } @else { Nada vencido sin REP. }</td></tr>
        </ng-template>
        <ng-template #expandedrow let-p>
          <tr class="co-exp">
            <td [attr.colspan]="columnasProv(modo)">
              <p-table [value]="p.facturas" dataKey="uuid" size="small" class="surf-table surf-table--plain dt-stack co-fact-table">
                <ng-template #header>
                  <tr>
                    <th scope="col">UUID</th>
                    <th scope="col">Serie-folio</th>
                    <th scope="col" pSortableColumn="fecha">Fecha <p-sort-icon field="fecha" /></th>
                    <th scope="col" class="ta-r comm-num" pSortableColumn="dias">Días <p-sort-icon field="dias" /></th>
                    <th scope="col" class="ta-r comm-num" pSortableColumn="total">Total con impuestos <p-sort-icon field="total" /></th>
                    <th scope="col" class="ta-r comm-num" pSortableColumn="iva">IVA <p-sort-icon field="iva" /></th>
                    <th scope="col" class="ta-r comm-num" pSortableColumn="ieps">IEPS <p-sort-icon field="ieps" /></th>
                    @if (modo !== 'sin_ligar') {
                      <th scope="col" pSortableColumn="primer_pago">Fecha de pago <p-sort-icon field="primer_pago" /></th>
                      <th scope="col" pSortableColumn="limite_rep">Límite del REP <p-sort-icon field="limite_rep" /></th>
                    }
                    @if (modo === 'vencidas') {
                      <th scope="col" pSortableColumn="reclamada_el">Reclamada <p-sort-icon field="reclamada_el" /></th>
                    }
                    <th scope="col">Documento de Kepler</th>
                  </tr>
                </ng-template>
                <ng-template #body let-f>
                  <tr>
                    <td class="mono co-uuid-full" data-label="UUID">{{ f.uuid }}</td>
                    <td class="mono" data-label="Serie-folio">{{ f.serie_folio || '—' }}</td>
                    <td data-label="Fecha">{{ fechaCorta(f.fecha) }}</td>
                    <td class="ta-r comm-num" data-label="Días">{{ f.dias }}</td>
                    <td class="ta-r comm-num" data-label="Total con impuestos">{{ dineroExacto(f.total, f.moneda) }}</td>
                    <td class="ta-r comm-num" data-label="IVA">@if (f.iva === null) { <span class="co-muted">Sin desglose</span> } @else { {{ dineroExacto(f.iva, f.moneda) }} }</td>
                    <td class="ta-r comm-num" data-label="IEPS">@if (f.ieps === null) { <span class="co-muted">Sin desglose</span> } @else { {{ dineroExacto(f.ieps, f.moneda) }} }</td>
                    @if (modo !== 'sin_ligar') {
                      <td data-label="Fecha de pago">{{ fechaCorta(f.primer_pago) }}@if (f.pago_fuente === 'contpaqi') { <div class="co-aviso">ContPAQi</div> }</td>
                      <td data-label="Límite del REP">{{ fechaCorta(f.limite_rep) }}</td>
                    }
                    @if (modo === 'vencidas') {
                      <td data-label="Reclamada">@if (f.reclamada_el) { <i class="pi pi-check co-ok" aria-hidden="true"></i> {{ fechaCorta(f.reclamada_el) }} } @else { <span class="co-muted">Sin reclamar</span> }</td>
                    }
                    <td class="mono" data-label="Documento de Kepler">{{ f.documentos || '—' }}</td>
                  </tr>
                </ng-template>
              </p-table>
            </td>
          </tr>
        </ng-template>
      </p-table>
    </ng-template>
  `,
  styles: [`
    :host { display: block; }
    .co-head { display: flex; align-items: flex-start; gap: 1rem; }
    .co-h1 { display: inline-flex; align-items: center; gap: .3rem; }
    .co-head-actions { margin-left: auto; display: flex; flex-direction: column; align-items: flex-end; gap: .4rem; }
    .co-viewsel { margin-bottom: 1rem; }
    .co-filters { display: flex; gap: .6rem; flex-wrap: wrap; align-items: flex-end; margin-bottom: 1rem; }
    .co-search input { min-width: 240px; }
    .co-field { display: flex; flex-direction: column; gap: .15rem; font-size: .68rem; color: var(--text-muted); text-transform: uppercase; letter-spacing: .03em; }
    .co-subseg { display: inline-flex; gap: .3rem; margin-bottom: .8rem; }
    app-metric-strip { display:block; margin-bottom: 1rem; }
    .co-table { font-variant-numeric: tabular-nums; }
    .ta-r { text-align: right; } .strong { font-weight: 700; } .bad { color: var(--bad-fg); }
    .mono { font-family: var(--font-mono, ui-monospace, monospace); font-size: .85em; }
    .co-uuid { color: var(--text-muted); max-width: 12rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .co-name { font-weight: 600; color: var(--text-main); max-width: 28ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .co-rfc { color: var(--text-muted); margin-top: .05rem; }
    :host ::ng-deep .co-chip .p-tag { font-size: .66rem; font-weight: 700; padding: .1rem .5rem; }
    .co-empty { padding: 2.5rem 1rem; text-align: center; color: var(--text-muted); }

    /* [PGP.259] REP por reclamar */
    .co-linea { margin: 0 0 var(--sp-2); font-size: var(--fs-sm); color: var(--text-main); }
    .co-muted { color: var(--text-muted); }
    .co-block { margin: var(--sp-4) 0; min-width: 0; }
    .co-bh { display: flex; align-items: baseline; flex-wrap: wrap; gap: var(--sp-1) var(--sp-3); margin-bottom: var(--sp-2); }
    .co-h2 { margin: 0; font-size: var(--fs-h3); font-weight: 700; color: var(--text-main); }
    .co-count { font-size: var(--fs-sm); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .co-plegable { display: flex; align-items: baseline; flex-wrap: wrap; gap: var(--sp-1) var(--sp-3); width: 100%; padding: var(--sp-2) 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
    .co-plegable:focus-visible, .co-tog-btn:focus-visible { outline: 2px solid var(--focus-ring, var(--action)); outline-offset: 2px; border-radius: var(--r-sm); }
    .co-plegable .pi { color: var(--text-muted); }
    .co-prov { font-weight: 600; color: var(--text-main); overflow-wrap: anywhere; }
    .co-aviso { margin-top: .15rem; font-size: var(--fs-xs); color: var(--text-muted); }
    .co-tog { width: 2.75rem; }
    .co-tog-btn { display: inline-flex; align-items: center; justify-content: center; width: 2rem; height: 2rem; border: 0; border-radius: var(--r-sm); background: none; color: var(--text-muted); cursor: pointer; }
    .co-tog-btn:hover { background: var(--overlay-hover); color: var(--text-main); }
    @media (pointer: coarse) { .co-tog-btn { width: 44px; height: 44px; } }
    .co-copiar { white-space: nowrap; }
    .co-exp > td { background: var(--overlay-hover); padding: var(--sp-2) var(--sp-3) var(--sp-3); }
    .co-uuid-full { overflow-wrap: anywhere; color: var(--text-muted); }
    .co-prov-table, .co-fact-table { font-variant-numeric: tabular-nums; }
    .co-total > td { border-top: 2px solid var(--border-color); }

    /* R2 · el reclamo */
    .co-rec { font-size: var(--fs-sm); color: var(--text-main); }
    .co-rec-nuevas { font-size: var(--fs-xs); font-weight: 600; color: var(--text-main); }
    .co-deshacer { margin-top: .1rem; padding-left: 0; padding-right: 0; }
    .co-acciones { display: inline-flex; flex-wrap: wrap; justify-content: flex-end; gap: var(--sp-2); }
    .co-marcar { white-space: nowrap; }
    .co-marcar-ofrecido { font-weight: 700; border-color: var(--text-main); color: var(--text-main); }
    .co-ok { font-size: var(--fs-xs); color: var(--text-muted); }
    .co-dlg { display: grid; gap: var(--sp-3); }
    .co-dlg-quien { margin: 0; font-size: var(--fs-sm); font-weight: 600; color: var(--text-main); overflow-wrap: anywhere; }
    .co-dlg-field { display: grid; gap: var(--sp-1); font-size: var(--fs-sm); color: var(--text-muted); }
    .co-dlg-field textarea { width: 100%; resize: vertical; }
    .co-dlg-ayuda { margin: 0; font-size: var(--fs-xs); color: var(--text-muted); }
  `],
})
export class ContabilidadConciliacionComponent implements OnInit {
  private readonly svc = inject(ConciliacionService);
  private readonly toast = inject(MessageService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly perms = inject(PermissionsService);

  readonly rolOpts = [{ label: 'Recibidas', value: 'recibidas' }, { label: 'Emitidas', value: 'emitidas' }, { label: 'Todos', value: 'all' }];
  readonly viewOpts = [{ label: 'REP por reclamar', value: 'reclamar' }, { label: 'Saldo insoluto', value: 'rep' }, { label: 'CFDI ↔ póliza', value: 'cruce' }];
  readonly cruceTabOpts = [{ label: 'Gastos sin CFDI', value: 'poliza' }, { label: 'CFDI sin póliza', value: 'cfdi' }];

  readonly view = signal<Vista>('reclamar');
  readonly cruceTab = signal<'poliza' | 'cfdi'>('poliza');
  readonly loading = signal(false);
  readonly errored = signal(false);
  readonly loadedAt = signal<number | null>(null);

  // filtros (el backend ya los acepta)
  fromD: Date | null = null; toD: Date | null = null; rfc = '';
  readonly rol = signal<'recibidas' | 'emitidas' | 'all'>('recibidas');
  readonly offset = signal(0);

  readonly repStats = signal<ConciliacionStats | null>(null);
  readonly cruceStats = signal<CruceStats | null>(null);
  readonly saldoInsoluto = signal<PpdRow[]>([]);
  readonly cfdiSinPoliza = signal<CfdiSinPoliza[]>([]);
  readonly polizaSinCfdi = signal<PolizaSinCfdi[]>([]);

  // ── [PGP.259] REP por reclamar ────────────────────────────────────────────────────────────
  readonly repData = signal<FiscalRepPorReclamarDto | null>(null);
  readonly repLoading = signal(false);
  readonly repError = signal<string | null>(null);
  /** Lo que se escribe en el buscador: en esta vista filtra en el cliente, sin ir al servidor. */
  readonly q = signal('');
  readonly verSinLigar = signal(false);
  readonly verPorVencer = signal(false);

  readonly pagadasVis = computed(() => filtrarPorBusqueda(this.repData()?.proveedores ?? [], this.q(), (p) => [p.emisor_rfc, p.emisor_nombre]));
  readonly porVencerVis = computed(() => filtrarPorBusqueda(this.repData()?.por_vencer ?? [], this.q(), (p) => [p.emisor_rfc, p.emisor_nombre]));
  readonly sinLigarVis = computed(() => filtrarPorBusqueda(this.repData()?.sin_ligar ?? [], this.q(), (p) => [p.emisor_rfc, p.emisor_nombre]));
  /** La tira, la tabla y su pie cuentan el mismo universo: lo que deja ver la búsqueda. */
  readonly resPag = computed<ResumenRep>(() => resumenRep(this.pagadasVis()));
  readonly resPor = computed<ResumenRep>(() => resumenRep(this.porVencerVis()));
  readonly resSin = computed<ResumenRep>(() => resumenRep(this.sinLigarVis()));
  readonly reclamarVacio = computed(() => {
    const d = this.repData();
    return !!d && !d.proveedores.length && !d.por_vencer.length && !d.sin_ligar.length;
  });
  readonly reclamarItems = computed<MetricStripItem[]>(() => {
    const r = this.resPag();
    const sin = proveedoresSinReclamar(this.pagadasVis());
    return [
      { label: 'Proveedores sin reclamar', value: sin, tone: sin > 0 ? 'warn' : 'default' },
      { label: 'Facturas vencidas sin REP', value: r.facturas },
      { label: 'IVA en juego', value: r.iva, format: 'currency' },
      { label: 'IEPS en juego', value: r.ieps, format: 'currency' },
    ];
  });
  readonly sinPagoLinea = computed(() => {
    const d = this.repData();
    return lineaSinPago(d?.sin_pago, d?.fuentes.egresos_contpaqi !== false);
  });

  // ── R2 · el reclamo ─────────────────────────────────────────────────────────────────────────
  /** Sólo el puesto con la llave ve las acciones que escriben; el servidor la vuelve a exigir. */
  readonly puedeReclamar = this.perms.has$(Permission.FISCAL_REP_RECLAMAR);
  /** RFC del proveedor que se está marcando: deshabilita los botones en el mismo clic (el doble clic no repite). */
  readonly marcando = signal<string | null>(null);
  /** RFC del último «Copiar para el correo»: su «Marcar reclamado» queda resaltado y con el foco. */
  readonly recienCopiado = signal<string | null>(null);
  readonly aDeshacer = signal<{ nombre: string; reclamo: FiscalReclamoRepDto } | null>(null);
  readonly motivo = signal('');
  readonly motivoOk = computed(() => motivoValido(this.motivo()));
  readonly deshaciendo = signal(false);

  /** total del KPI que corresponde a la tabla visible → totalRecords de la paginación lazy. */
  readonly total = computed(() => {
    if (this.view() === 'rep') return this.repStats()?.con_saldo ?? 0;
    const s = this.cruceStats(); if (!s) return 0;
    return this.cruceTab() === 'poliza' ? s.poliza_sin_cfdi : s.cfdi_sin_poliza;
  });

  repItems(s: ConciliacionStats): MetricStripItem[] {
    return [
      { label: 'Con saldo insoluto', value: s.con_saldo, tone: s.con_saldo > 0 ? 'warn' : 'default' },
      { label: 'Saldo insoluto total', value: s.saldo_total, format: 'currency' },
      { label: 'Facturas PPD', value: s.ppd_total },
    ];
  }
  cruceItems(s: CruceStats): MetricStripItem[] {
    return [
      { label: 'Gastos sin CFDI', value: s.poliza_sin_cfdi, tone: s.poliza_sin_cfdi > 0 ? 'warn' : 'default' },
      { label: '$ sin comprobante', value: s.poliza_sin_cfdi_monto, format: 'currency' },
      { label: 'CFDI sin registrar', value: s.cfdi_sin_poliza },
      { label: '$ sin registrar', value: s.cfdi_sin_poliza_monto, format: 'currency' },
    ];
  }

  ngOnInit() { this.reload(); }

  private fmt(d: Date | null): string | undefined {
    if (!d) return undefined;
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  private filters(): ConcFilters {
    return { from: this.fmt(this.fromD), to: this.fmt(this.toD), rfc: this.rfc.trim() || undefined, rol: this.rol() === 'all' ? undefined : this.rol(), limit: 50, offset: this.offset() };
  }
  hasFilters(): boolean {
    if (this.view() === 'reclamar') return !!(this.fromD || this.rfc.trim());
    return !!(this.fromD || this.toD || this.rfc.trim() || (this.view() === 'rep' && this.rol() !== 'recibidas'));
  }

  /** Recarga los stats (KPIs + totalRecords) y la vista visible con los filtros actuales. */
  reload() {
    const f = this.filters();
    this.svc.stats(f).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: (s) => this.repStats.set(s), error: () => {} });
    this.svc.cruceStats(f).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: (s) => this.cruceStats.set(s), error: () => {} });
    this.loadVisible();
  }

  /** Carga solo la vista visible (con limit/offset) — no re-consulta las demás. */
  private loadVisible() {
    if (this.view() === 'reclamar') { this.cargarReclamar(); return; }
    const f = this.filters();
    this.loading.set(true); this.errored.set(false);
    const done = () => { this.loading.set(false); this.loadedAt.set(Date.now()); };
    const fail = () => { this.errored.set(true); done(); };
    if (this.view() === 'rep') {
      this.svc.saldoInsoluto(f).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: (r) => { this.saldoInsoluto.set(r); done(); }, error: fail });
    } else {
      if (this.cruceTab() === 'poliza') this.svc.polizaSinCfdi(f).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: (r) => { this.polizaSinCfdi.set(r); done(); }, error: fail });
      else this.svc.cfdiSinPoliza(f).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: (r) => { this.cfdiSinPoliza.set(r); done(); }, error: fail });
    }
  }

  /** `[PGP.259]` Un 503 es que falta una fuente: se dice, nunca se pinta «0 por reclamar». */
  cargarReclamar(despues?: () => void) {
    this.repLoading.set(true); this.repError.set(null);
    this.svc.repPorReclamar(this.fmt(this.fromD)).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => { this.repData.set(d); this.repLoading.set(false); this.loadedAt.set(Date.now()); despues?.(); },
      error: (e) => {
        this.repData.set(null);
        this.repError.set(e?.status === 503
          ? 'No se puede medir: falta una de las fuentes de los REP en esta base. Avisa a sistemas.'
          : motivoHttp(e, 'cargar los REP por reclamar'));
        this.repLoading.set(false);
      },
    });
  }

  /**
   * «Copiar para el correo»: el texto para el proveedor, con todas sus facturas. En las vencidas, y con la
   * llave, el siguiente paso —«Marcar reclamado» de ese proveedor— queda resaltado y con el foco: un Enter lo
   * marca. Nunca se marca solo: copiar no es haber enviado el correo.
   */
  async copiar(p: FiscalProveedorRepDto, modo: ModoRep = 'vencidas'): Promise<void> {
    const n = p.facturas.length;
    const texto = textoCorreo(p, modo);
    let ok = false;
    // Por http (la Suite en la red local) `navigator.clipboard` no existe: plan B con un textarea.
    try { if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(texto); ok = true; } } catch { ok = false; }
    if (!ok) ok = this.copiarConTextarea(texto);
    if (!ok) { this.toast.add({ severity: 'warn', summary: 'No se pudo copiar', detail: 'Abre sus facturas y cópialas a mano.' }); return; }
    const ofrece = modo === 'vencidas' && this.puedeReclamar() && this.puedeMarcar(p);
    this.toast.add({
      severity: 'success', summary: `Copiado: ${n} ${n === 1 ? 'factura' : 'facturas'}`,
      detail: ofrece ? 'Al enviar el correo, márcalo como reclamado.' : undefined, life: 3000,
    });
    if (ofrece) { this.recienCopiado.set(p.emisor_rfc); this.enfocar(`co-marcar-${p.emisor_rfc}`); }
  }

  /** Marca al proveedor como reclamado con sus facturas vencidas visibles. El mismo día, el servidor no duplica. */
  marcarReclamado(p: FiscalProveedorRepDto): void {
    if (this.marcando() || !this.puedeReclamar()) return;
    const uuids = uuidsParaReclamar(p);
    if (!uuids.length) { this.toast.add({ severity: 'warn', summary: 'Sin facturas vencidas', detail: 'Actualiza la lista y vuelve a intentar.' }); return; }
    this.marcando.set(p.emisor_rfc);
    const nombre = p.emisor_nombre || p.emisor_rfc;
    const siguiente = this.siguienteSinReclamar(p.emisor_rfc);
    this.svc.reclamar({ emisor_rfc: p.emisor_rfc, uuids }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.marcando.set(null); this.recienCopiado.set(null);
        this.toast.add(r.ya_existia
          ? { severity: 'info', summary: `${nombre} ya estaba reclamado hoy`, detail: 'No se duplicó.', life: 3000 }
          : { severity: 'success', summary: `Reclamado: ${nombre}`, detail: `${r.reclamo.facturas} ${r.reclamo.facturas === 1 ? 'factura' : 'facturas'}`, life: 2500 });
        // Bandeja: al resolver uno, el foco pasa al siguiente que falta reclamar.
        this.cargarReclamar(() => { if (siguiente) this.enfocar(`co-copiar-${siguiente}`); });
      },
      error: (e) => {
        this.marcando.set(null);
        this.toast.add({ severity: 'error', summary: 'No se marcó el reclamo', detail: motivoHttp(e, 'marcar el reclamo') });
      },
    });
  }

  abrirDeshacer(p: FiscalProveedorRepDto): void {
    if (!p.reclamo || !this.puedeReclamar()) return;
    this.motivo.set('');
    this.aDeshacer.set({ nombre: p.emisor_nombre || p.emisor_rfc, reclamo: p.reclamo });
  }
  cerrarDeshacer(): void { if (this.deshaciendo()) return; this.aDeshacer.set(null); this.motivo.set(''); }

  confirmarDeshacer(): void {
    const x = this.aDeshacer();
    if (!x || this.deshaciendo() || !this.motivoOk()) return;
    this.deshaciendo.set(true);
    this.svc.deshacer({ id: x.reclamo.id, note: this.motivo().trim() }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.deshaciendo.set(false); this.aDeshacer.set(null); this.motivo.set('');
        this.toast.add({ severity: 'success', summary: `Reclamo deshecho: ${x.nombre}`, life: 2500 });
        this.cargarReclamar();
      },
      error: (e) => {
        this.deshaciendo.set(false);
        this.toast.add({ severity: 'error', summary: 'No se deshizo el reclamo', detail: motivoHttp(e, 'deshacer el reclamo') });
      },
    });
  }

  /** El siguiente proveedor de la lista visible que todavía tiene facturas sin reclamar. */
  private siguienteSinReclamar(rfc: string): string | null {
    const lista = this.pagadasVis();
    const i = lista.findIndex((p) => p.emisor_rfc === rfc);
    const sig = lista.slice(i + 1).find((p) => p.sin_reclamar > 0) ?? lista.slice(0, Math.max(i, 0)).find((p) => p.sin_reclamar > 0);
    return sig?.emisor_rfc ?? null;
  }

  /** Pone el foco en un botón cuando ya se pintó. */
  private enfocar(id: string): void {
    setTimeout(() => (document.getElementById(id) as HTMLElement | null)?.focus(), 0);
  }

  private copiarConTextarea(texto: string): boolean {
    const ta = document.createElement('textarea');
    ta.value = texto; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { return document.execCommand('copy'); } catch { return false; } finally { document.body.removeChild(ta); }
  }

  onBuscar(v: string) { this.rfc = v ?? ''; this.q.set(this.rfc); }
  applyFilters() { this.offset.set(0); this.reload(); }
  clearFilters() { this.fromD = null; this.toD = null; this.rfc = ''; this.q.set(''); this.rol.set('recibidas'); this.applyFilters(); }
  onPage(e: { first?: number }) { const f = e.first ?? 0; if (f !== this.offset()) { this.offset.set(f); this.loadVisible(); } }
  setView(v: Vista) { if (v === this.view()) return; this.view.set(v); this.offset.set(0); this.loadVisible(); }
  setCruceTab(t: 'poliza' | 'cfdi') { if (t === this.cruceTab()) return; this.cruceTab.set(t); this.offset.set(0); this.loadVisible(); }
  setRol(r: 'recibidas' | 'emitidas' | 'all') { this.rol.set(r); this.applyFilters(); }

  emptyMsg(): string {
    if (this.loading()) return 'Cargando…';
    if (this.errored()) return 'No se pudo cargar la conciliación.';
    if (this.hasFilters()) return 'Sin resultados para este filtro. Amplía el rango de fechas o quita el RFC.';
    return 'Sin resultados. Se llena al correr la descarga masiva de CFDI del SAT.';
  }
  money(v: number | string | null | undefined): string { return (Number(v ?? 0) || 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }); }

  // ── formato de la vista REP por reclamar (funciones puras, probadas aparte) ────────────────
  readonly fechaCorta = fechaCorta;
  readonly dineroExacto = dineroExacto;
  ultimoRep(fecha: string | null): string { return ultimoRepEnPalabras(fecha); }
  aviso(p: FiscalProveedorRepDto): string | null { return avisoDeProveedor(p); }
  reclamoDe(p: FiscalProveedorRepDto): EstadoDelReclamo { return estadoDelReclamo(p); }
  puedeMarcar(p: FiscalProveedorRepDto): boolean { return puedeMarcarReclamado(p, this.repData()?.hoy); }
  /** Columnas de la tabla por proveedor: las vencidas suman «Reclamo»; las por vencer no llevan acción. */
  columnasProv(modo: ModoRep): number { return 8 + (modo === 'vencidas' ? 1 : 0) + (modo !== 'por_vencer' ? 1 : 0); }
}
