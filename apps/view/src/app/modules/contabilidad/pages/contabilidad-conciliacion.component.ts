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
import { MessageService } from 'primeng/api';
import { warehouseName } from '@megadulces/contracts';
import {
  ivaDeLoPagado, textoEstadoComplemento, textoFuenteComplemento,
  type ComplementosDePago, type EstadoComplemento, type FacturaConComplemento, type LigaKepler, type ProveedorConComplementos,
} from '@megadulces/contracts/finance/complemento-de-pago';
import { MetricStripComponent, MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { ContextHelpComponent } from '../../../shared/context-help/context-help.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { SegmentedComponent, SegOption } from '../../../shared/components/segmented/segmented.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { CfdiVisorComponent } from '../../../shared/components/cfdi-visor/cfdi-visor.component';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { ConciliacionService, PpdRow, ConciliacionStats, CruceStats, CfdiSinPoliza, PolizaSinCfdi, ConcFilters } from '../conciliacion.service';

type VistaComplementos = 'pedir' | 'sin_pagar' | 'sin_liga' | 'con_complemento';

/** `[CPAG.3]` Cada cuánto se vuelve a pedir mientras el servidor recalcula, y cuántas veces como mucho (~1 min). */
const ConciliacionComponentLimites = { ESPERA_MS: 4_000, REINTENTOS: 15 } as const;

const TEXTO_LIGA: Record<LigaKepler, string> = {
  ligada: 'Ligada a Kepler',
  varios: 'Varios documentos posibles',
  sin_documento: 'Sin documento en Kepler',
  sin_rfc: 'Kepler no tiene su RFC',
};
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/**
 * FISCAL.5 — Conciliación (Operations). Dos vistas: complementos de pago y cruce CFDI ↔ póliza.
 *
 * `[CPAG.3]` (2026-12-13) — **Recibidas: el estado real del complemento** (`[CPAG.2]`, `GET fiscal/conciliacion/complementos`).
 * La vista vieja contaba como «sin REP» toda PPD sin complemento, pagada o no; ahora sólo se pide lo pagado en Kepler
 * después del día 5 del mes siguiente al primer pago, por proveedor, y lo demás (sin pagar, sin liga, con complemento)
 * queda a un clic con su conteo. Tipo `bandeja`: ¿a qué proveedor le pido qué complemento?
 * Emitidas siguen con la regla vieja hasta la fase de cobranza (D8).
 */
@Component({
  selector: 'app-contabilidad-conciliacion',
  standalone: true,
  imports: [CommonModule, FormsModule, ButtonModule, TableModule, ToastModule, InputTextModule, IconFieldModule, InputIconModule, SelectButtonModule, DatePickerModule, TagModule, MetricStripComponent, FreshnessPillComponent, ContextHelpComponent, LoadStateComponent, SegmentedComponent, SidePeekComponent, CfdiVisorComponent, SucursalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [MessageService],
  template: `
    <div class="surf-page in">
      <p-toast></p-toast>

      <header class="surf-page-head co-head">
        <div class="surf-page-head-text">
          <h1 class="co-h1">Conciliación fiscal <app-context-help topic="conciliacion" /></h1>
          <p class="surf-page-sub">Complementos de pago y cruce de CFDI contra la póliza.</p>
        </div>
        <div class="co-head-actions">
          <button pButton type="button" class="p-button-sm p-button-text" [loading]="loading() || compLoading() || esperandoRecalculo()" [disabled]="loading() || compLoading() || esperandoRecalculo()" (click)="reload(true)"><span class="p-button-icon p-button-icon-left pi pi-refresh" aria-hidden="true"></span><span class="p-button-label">Actualizar</span></button>
          <!-- [CPAG.3] En recibidas la píldora mide el DATO (cuándo calculó el servidor), no cuándo cargó la pantalla. -->
          @if (esRecibidas() && comp(); as d) { <app-freshness-pill measures="data" [since]="d.calculado_en" label="calculado" [staleAfterSec]="600" /> }
          @else if (loadedAt()) { <app-freshness-pill measures="fetch" [since]="loadedAt()" /> }
        </div>
      </header>

      <div class="co-viewsel">
        <p-selectbutton styleClass="sb-liquid" [options]="viewOpts" [ngModel]="view()" (ngModelChange)="setView($event)" optionLabel="label" optionValue="value" [allowEmpty]="false" ariaLabel="Vista de conciliación" />
      </div>

      <div class="co-filters">
        <p-iconfield iconPosition="left" class="co-search">
          <p-inputicon class="pi pi-search" />
          <input type="text" pInputText placeholder="Buscar RFC del proveedor…" [(ngModel)]="rfc" (keyup.enter)="applyFilters()" aria-label="Buscar por RFC" enterkeyhint="search" autocomplete="off" />
        </p-iconfield>
        <label class="co-field"><span>{{ view() === 'cruce' ? 'Desde' : 'Factura desde' }}</span>
          <p-datepicker [(ngModel)]="fromD" (onSelect)="applyFilters()" (onClear)="applyFilters()" dateFormat="yy-mm-dd" [showIcon]="true" [showClear]="true" appendTo="body" [placeholder]="rangoPorOmision('desde')" />
        </label>
        <label class="co-field"><span>Hasta</span>
          <p-datepicker [(ngModel)]="toD" (onSelect)="applyFilters()" (onClear)="applyFilters()" dateFormat="yy-mm-dd" [showIcon]="true" [showClear]="true" appendTo="body" [placeholder]="rangoPorOmision('hasta')" />
        </label>
        @if (view() === 'rep') {
          <p-selectbutton styleClass="sb-liquid" [options]="rolOpts" [ngModel]="rol()" (ngModelChange)="setRol($event)" optionLabel="label" optionValue="value" [allowEmpty]="false" ariaLabel="Facturas recibidas o emitidas" />
        }
        <button pButton type="button" class="p-button-sm p-button-outlined" (click)="applyFilters()"><span class="p-button-icon p-button-icon-left pi pi-filter" aria-hidden="true"></span><span class="p-button-label">Buscar</span></button>
        @if (hasFilters()) { <button pButton type="button" class="p-button-sm p-button-text" (click)="clearFilters()"><span class="p-button-icon p-button-icon-left pi pi-times" aria-hidden="true"></span><span class="p-button-label">Limpiar</span></button> }
      </div>

      @if (view() === 'rep' && rol() === 'recibidas') {
        @if (comp(); as d) {
          <app-metric-strip [items]="compItems(d)" ariaLabel="Complementos de pago de las facturas recibidas" />
          <p class="co-universo">
            Facturas PPD recibidas del {{ fechaLarga(d.desde) }} al {{ fechaLarga(d.hasta) }}, montos con impuestos
            · complementos del SAT al <span [class.co-viejo]="fuenteVieja(d.fuentes.sat_hasta, d.hoy)">{{ fechaFuente(d.fuentes.sat_hasta, d.hoy) }}</span>
            y de ContPAQi al <span [class.co-viejo]="fuenteVieja(d.fuentes.contpaqi_hasta, d.hoy)">{{ fechaFuente(d.fuentes.contpaqi_hasta, d.hoy) }}</span>
            @if (d.resumen.por_estado.en_plazo.facturas; as n) { · {{ n === 1 ? '1 pagada en plazo todavía no se pide' : n + ' pagadas en plazo todavía no se piden' }} }
            @if (d.otra_moneda) { · {{ d.otra_moneda }} en otra moneda no se suman }
            @if (d.recalculando && esperandoRecalculo()) { · <span class="co-recalc" role="status">recalculando con lo más nuevo…</span> }
          </p>
          @if (avisoSat(d); as aviso) {
            <p class="co-aviso" role="status"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i><span>{{ aviso }}</span></p>
          }
        }
        <div class="co-subseg">
          <app-segmented [options]="compOpts()" [value]="compTab()" (valueChange)="setCompTab($event)" ariaLabel="Qué facturas ver" />
        </div>
        <div class="card-premium card-flat dt-scope">
          <app-load-state [loading]="compLoading()" [error]="compError()" [isEmpty]="compVacio()" [emptyTitle]="vacioTitulo()"
                          [emptyIcon]="vacioIcono()" [emptyHint]="rfc.trim() ? 'Con el filtro de RFC puesto.' : null" [emptyCta]="rfc.trim() ? 'Quitar el filtro' : null"
                          emptyCtaIcon="pi pi-times" (cta)="clearFilters()"
                          errorTitle="No se pudieron cargar los complementos" (retry)="cargarComplementos()">
            @if (compTab() === 'pedir') {
              <p-table [value]="proveedores()" dataKey="emisor_rfc" class="surf-table surf-table--plain dt-stack co-table" [rowHover]="true">
                <ng-template #header>
                  <tr>
                    <th style="width:2.75rem"><span class="sr-only">Facturas</span></th>
                    <th>Proveedor</th>
                    <th>Sucursal</th>
                    <th class="ta-r comm-num">Complemento vencido</th>
                    <th class="ta-r comm-num">Pagado, complemento vencido</th>
                    <th class="ta-r comm-num">Pagado en plazo</th>
                  </tr>
                </ng-template>
                <ng-template #body let-p let-expanded="expanded">
                  <tr>
                    <td class="dt-actions co-tg" role="cell"><p-button type="button" [pRowToggler]="p" severity="secondary" styleClass="p-button-text p-button-sm p-button-rounded co-exp-btn"
                                  [icon]="expanded ? 'pi pi-chevron-down' : 'pi pi-chevron-right'" [ariaLabel]="(expanded ? 'Cerrar' : 'Ver') + ' facturas de ' + nombre(p)" /></td>
                    <td class="dt-id" role="cell"><div><div class="co-name">{{ nombre(p) }}</div><div class="co-rfc mono">{{ p.emisor_rfc }}@if (p.acreedores.length) { · {{ p.acreedores.join(', ') }} }</div></div></td>
                    <td data-label="Sucursal" role="cell">{{ sucursales(p.sucursales) }}</td>
                    <td data-label="Complemento vencido" role="cell" class="ta-r comm-num dt-num">@if (p.vencidas) {
                      <div><div>{{ facturas(p.vencidas) }}</div>@if (p.dias_mas_atrasada != null) { <div class="co-atraso">hasta {{ dias(p.dias_mas_atrasada) }} de atraso</div> }</div>
                    } @else { — }</td>
                    <td data-label="Pagado, complemento vencido, con impuestos" role="cell" class="ta-r comm-num dt-num">@if (p.vencidas) {
                      <div><div class="strong">{{ money(p.pagado_vencido) }}</div><div class="co-rfc">IVA {{ p.iva_vencido != null ? money(p.iva_vencido) : 'sin dato' }}</div></div>
                    } @else { — }</td>
                    <td data-label="Pagado en plazo, con impuestos" role="cell" class="ta-r comm-num dt-num">@if (p.en_plazo) {
                      <div><div>{{ money(p.pagado_en_plazo) }}</div><div class="co-rfc">{{ facturas(p.en_plazo) }}</div></div>
                    } @else { — }</td>
                  </tr>
                </ng-template>
                <ng-template #expandedrow let-p>
                  <tr>
                    <td colspan="6" class="co-exp">
                      <p-table [value]="facturasDe(p.emisor_rfc)" dataKey="uuid" class="surf-table surf-table--plain dt-stack co-table co-sub">
                        <ng-template #header>
                          <tr>
                            <th>Factura</th><th>Documento de Kepler</th><th>Primer pago</th><th>Vence</th>
                            <th class="ta-r comm-num">Atraso</th><th class="ta-r comm-num">Pagado</th><th class="ta-r comm-num">Total con impuestos</th>
                          </tr>
                        </ng-template>
                        <ng-template #body let-f>
                          <tr class="co-fila" role="button" tabindex="0" [attr.aria-label]="'Abrir la factura ' + folio(f)"
                              (click)="abrir(f)" (keydown.enter)="abrir(f)" (keydown.space)="$event.preventDefault(); abrir(f)">
                            <td class="dt-id" role="cell"><div><div class="mono">{{ folio(f) }}</div><div class="co-rfc">{{ corta(f.fecha) }}</div></div></td>
                            <td data-label="Documento de Kepler" role="cell"><div>{{ f.sucursal | sucursal }} · <span class="mono co-nw">{{ f.documento }}</span></div></td>
                            <td data-label="Primer pago" role="cell" class="mono">{{ corta(f.primer_pago) }}</td>
                            <td data-label="Vence" role="cell" class="mono">{{ corta(f.vence) }}</td>
                            <td data-label="Atraso" role="cell" class="ta-r comm-num dt-num" [class.bad]="f.estado === 'vencido'">{{ f.estado === 'vencido' ? dias(f.dias_de_atraso) : 'En plazo' }}</td>
                            <td data-label="Pagado, con impuestos" role="cell" class="ta-r comm-num dt-num"><div><div class="strong">{{ money(f.pagado) }}</div><div class="co-rfc">IVA {{ ivaPagado(f) != null ? money(ivaPagado(f)) : 'sin dato' }}</div></div></td>
                            <td data-label="Total, con impuestos" role="cell" class="ta-r comm-num dt-num">{{ money(f.total) }}</td>
                          </tr>
                        </ng-template>
                      </p-table>
                    </td>
                  </tr>
                </ng-template>
              </p-table>
            } @else {
              <p-table [value]="facturasDelEstado()" dataKey="uuid" class="surf-table surf-table--plain dt-stack co-table" [rowHover]="true"
                       [paginator]="facturasDelEstado().length > 50" [rows]="50">
                <ng-template #header>
                  <tr>
                    <th>Proveedor</th><th>Factura</th>
                    <th>{{ detalleRotulo() }}</th>
                    <th class="ta-r comm-num">Total con impuestos</th>
                  </tr>
                </ng-template>
                <ng-template #body let-f>
                  <tr class="co-fila" role="button" tabindex="0" [attr.aria-label]="'Abrir la factura ' + folio(f)"
                      (click)="abrir(f)" (keydown.enter)="abrir(f)" (keydown.space)="$event.preventDefault(); abrir(f)">
                    <td class="dt-id" role="cell"><div><div class="co-name">{{ f.emisor_nombre || f.emisor_rfc }}</div><div class="co-rfc mono">{{ f.emisor_rfc }}</div></div></td>
                    <td data-label="Factura" role="cell"><div><div class="mono">{{ folio(f) }}</div><div class="co-rfc">{{ corta(f.fecha) }}</div></div></td>
                    <td [attr.data-label]="detalleRotulo()" role="cell"><div>
                      @switch (compTab()) {
                        @case ('con_complemento') { {{ f.fuente ? fuente(f.fuente) : '—' }} }
                        @case ('sin_liga') { {{ f.liga ? liga(f.liga) : '—' }} }
                        @default { {{ f.sucursal | sucursal }} · <span class="mono">{{ f.documento }}</span> }
                      }
                    </div></td>
                    <td data-label="Total, con impuestos" role="cell" class="ta-r comm-num dt-num strong">{{ money(f.total) }}</td>
                  </tr>
                </ng-template>
              </p-table>
            }
          </app-load-state>
        </div>
      } @else if (view() === 'rep') {
        @if (repStats(); as s) {
          <app-metric-strip [items]="repItems(s)" ariaLabel="Resumen de complementos de las facturas emitidas" />
        }
        <div class="co-subseg">
          <p-selectbutton styleClass="sb-liquid" [options]="repTabOpts" [ngModel]="repTab()" (ngModelChange)="setRepTab($event)" optionLabel="label" optionValue="value" [allowEmpty]="false" ariaLabel="Sub-vista REP" />
        </div>
        <div class="card-premium card-flat">
          <p-table [value]="repRows()" styleClass="p-datatable-sm co-table" [rowHover]="true" [loading]="loading()" [scrollable]="true" scrollHeight="520px"
                   [lazy]="true" [paginator]="total() > 50" [rows]="50" [first]="offset()" [totalRecords]="total()" (onLazyLoad)="onPage($event)">
            <ng-template #header>
              <tr><th>Cliente</th><th style="width:12rem">UUID</th><th style="width:7rem">Fecha</th><th class="ta-r" style="width:9rem">Total</th><th class="ta-r" style="width:9rem">Pagado</th><th class="ta-r" style="width:9rem">Saldo</th></tr>
            </ng-template>
            <ng-template #body let-r>
              <tr>
                <td><div class="co-name">{{ r.emisor_nombre || r.emisor_rfc || '—' }}</div><div class="co-rfc mono">{{ r.emisor_rfc }}</div></td>
                <td class="mono co-uuid">{{ r.uuid }}</td>
                <td class="mono">{{ r.fecha ? (r.fecha | date:'dd/MM/yy') : '—' }}</td>
                <td class="ta-r mono">{{ money0(r.total) }}</td>
                <td class="ta-r mono">{{ money0(r.pagado) }}</td>
                <td class="ta-r strong mono" [class.bad]="+r.saldo > 0">{{ money0(r.saldo) }}</td>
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
                <td class="ta-r strong mono">{{ money0(r.importe) }}</td></tr>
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
                <td class="ta-r strong mono">{{ money0(r.total) }}</td></tr>
              </ng-template>
              <ng-template #emptymessage><tr><td colspan="5" class="co-empty">{{ emptyMsg() }}@if (errored()) { <button pButton type="button" class="p-button-sm p-button-text" (click)="reload()"><span class="p-button-label">Reintentar</span></button> }</td></tr></ng-template>
            </p-table>
          }
        </div>
      }

      <app-side-peek [open]="!!abierta()" (openChange)="$event || abierta.set(null)" [title]="abierta() ? folio(abierta()!) : ''"
                     [subtitle]="abierta() ? (abierta()!.emisor_nombre || abierta()!.emisor_rfc) : null" [width]="560">
        @if (abierta(); as f) {
          <section class="co-p-sec" aria-label="El complemento">
            <h3 class="co-p-h">El complemento</h3>
            <p><p-tag [value]="estado(f.estado)" [severity]="f.estado === 'vencido' ? 'danger' : 'secondary'" /></p>
            <dl class="co-p-dl">
              @if (f.fuente) { <dt>De dónde</dt><dd>{{ fuente(f.fuente) }}</dd> }
              @if (f.vence) { <dt>Vence</dt><dd>{{ fechaLarga(f.vence) }}</dd> }
              @if (f.dias_de_atraso != null) { <dt>Atraso</dt><dd class="bad">{{ dias(f.dias_de_atraso) }}</dd> }
              @if (f.liga && f.liga !== 'ligada') { <dt>Kepler</dt><dd>{{ liga(f.liga) }}</dd> }
            </dl>
            @if (sinConfirmarEnSat(f)) {
              <p class="co-aviso"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i><span>La descarga del SAT {{ comp()?.fuentes?.sat_hasta ? 'llega al ' + fechaLarga(comp()!.fuentes.sat_hasta) : 'no tiene fecha' }}: si el complemento se emitió después, todavía no se ve aquí.</span></p>
            }
          </section>
          @if (f.documento) {
            <section class="co-p-sec" aria-label="El pago en Kepler">
              <h3 class="co-p-h">El pago en Kepler</h3>
              <dl class="co-p-dl">
                <dt>Documento</dt><dd>{{ f.sucursal | sucursal }} · <span class="mono">{{ f.documento }}</span> · clave {{ f.acreedor }}</dd>
                <dt>Pagado, con impuestos</dt><dd class="strong">{{ money(f.pagado) }} de {{ money(f.total) }}</dd>
                <dt>Primer pago</dt><dd>{{ fechaLarga(f.primer_pago) }}</dd>
                @if (f.ultimo_pago && f.ultimo_pago !== f.primer_pago) { <dt>Último pago</dt><dd>{{ fechaLarga(f.ultimo_pago) }}</dd> }
                <dt>IVA de lo pagado</dt><dd>@if (ivaPagado(f) != null) { {{ money(ivaPagado(f)) }} de {{ money(f.iva) }} del CFDI } @else { Sin dato: el CFDI no trae su IVA }</dd>
              </dl>
            </section>
          }
          <section class="co-p-sec" aria-label="La factura">
            <h3 class="co-p-h">La factura</h3>
            <p class="co-rfc mono">{{ f.uuid }}</p>
            <app-cfdi-visor [uuid]="f.uuid" />
          </section>
        }
      </app-side-peek>
    </div>
  `,
  styles: [`
    :host { display: block; }
    .co-head { display: flex; align-items: flex-start; gap: 1rem; }
    .co-h1 { display: inline-flex; align-items: center; gap: .3rem; }
    .co-head-actions { margin-left: auto; display: flex; flex-direction: column; align-items: flex-end; gap: .4rem; }
    .co-viewsel { margin-bottom: 1rem; }
    .co-filters { display: flex; gap: .6rem; flex-wrap: wrap; align-items: flex-end; margin-bottom: 1rem; }
    .co-search input { min-width: 240px; }
    .co-field { display: flex; flex-direction: column; gap: .15rem; font-size: var(--fs-xs); color: var(--text-muted); }
    .co-subseg { display: inline-flex; gap: .3rem; margin-bottom: .8rem; }
    app-metric-strip { display:block; margin-bottom: .5rem; }
    .co-universo { margin: 0 0 .25rem; font-size: var(--fs-sm); color: var(--text-muted); }
    .co-universo:last-of-type { margin-bottom: 1rem; }
    .co-viejo { font-weight: 700; color: var(--text-main); }
    .co-recalc { white-space: nowrap; }
    .co-aviso { display: flex; gap: .5rem; align-items: baseline; margin: 0 0 1rem; font-size: var(--fs-sm); color: var(--text-main); }
    .co-aviso .pi { color: var(--warn-fg); }
    .co-nw { white-space: nowrap; }
    .co-table { font-variant-numeric: tabular-nums; }
    .co-exp { padding: 0 0 .75rem 2.75rem; }
    .co-fila { cursor: pointer; }
    .co-fila:focus-visible { outline: 2px solid var(--focus-ring, var(--action)); outline-offset: -2px; }
    .ta-r { text-align: right; } .strong { font-weight: 700; } .bad { color: var(--bad-fg); }
    .mono { font-family: var(--font-mono, ui-monospace, monospace); font-size: .85em; }
    .co-uuid { color: var(--text-muted); max-width: 12rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .co-name { font-weight: 600; color: var(--text-main); }
    .co-rfc { color: var(--text-muted); margin-top: .05rem; }
    .co-atraso { color: var(--bad-fg); margin-top: .05rem; }
    :host ::ng-deep .co-exp-btn.p-button { min-width: var(--tap-min); min-height: var(--tap-min); }
    :host ::ng-deep .co-chip .p-tag { font-size: var(--fs-xs); font-weight: 700; padding: .1rem .5rem; }
    .co-empty { padding: 2.5rem 1rem; text-align: center; color: var(--text-muted); }
    .co-p-sec { margin-bottom: 1.25rem; }
    .co-p-h { margin: 0 0 .5rem; font-size: var(--fs-sm); color: var(--text-muted); }
    .co-p-dl { display: grid; grid-template-columns: max-content 1fr; gap: .3rem .9rem; margin: .5rem 0 0; }
    .co-p-dl dt { color: var(--text-muted); }
    .co-p-dl dd { margin: 0; }
    /* Apilada (dt-stack), la flecha que abre las facturas va al final de la tarjeta, como toda acción de fila. */
    @container densetable (max-width: 34rem) { .co-tg { order: 99; } }
    /* La sangría de las facturas abiertas sólo donde sobra ancho: en una tarjeta angosta empujaba la tabla fuera. */
    @container densetable (max-width: 48rem) { .co-exp { padding-left: 0; } }
    @media (max-width: 40rem) { .co-search input { min-width: 0; width: 100%; } }
  `],
})
export class ContabilidadConciliacionComponent implements OnInit {
  private readonly svc = inject(ConciliacionService);
  private readonly toast = inject(MessageService);
  private readonly destroyRef = inject(DestroyRef);

  readonly rolOpts = [{ label: 'Recibidas', value: 'recibidas' }, { label: 'Emitidas', value: 'emitidas' }];
  readonly viewOpts = [{ label: 'Complementos de pago', value: 'rep' }, { label: 'CFDI ↔ póliza', value: 'cruce' }];
  readonly repTabOpts = [{ label: 'PPD sin REP', value: 'sin_rep' }, { label: 'Con saldo insoluto', value: 'saldo' }];
  readonly cruceTabOpts = [{ label: 'Gastos sin CFDI', value: 'poliza' }, { label: 'CFDI sin póliza', value: 'cfdi' }];

  readonly view = signal<'rep' | 'cruce'>('rep');
  readonly repTab = signal<'sin_rep' | 'saldo'>('sin_rep');
  readonly cruceTab = signal<'poliza' | 'cfdi'>('poliza');
  readonly loading = signal(false);
  readonly errored = signal(false);
  readonly loadedAt = signal<number | null>(null);

  // filtros (el backend ya los acepta)
  fromD: Date | null = null; toD: Date | null = null; rfc = '';
  readonly rol = signal<'recibidas' | 'emitidas'>('recibidas');
  readonly offset = signal(0);

  readonly repStats = signal<ConciliacionStats | null>(null);
  readonly cruceStats = signal<CruceStats | null>(null);
  readonly ppdSinRep = signal<PpdRow[]>([]);
  readonly saldoInsoluto = signal<PpdRow[]>([]);
  readonly cfdiSinPoliza = signal<CfdiSinPoliza[]>([]);
  readonly polizaSinCfdi = signal<PolizaSinCfdi[]>([]);

  // ── [CPAG.3] Recibidas: el estado real del complemento ─────────────────────────────────────
  readonly comp = signal<ComplementosDePago | null>(null);
  readonly compLoading = signal(true);
  readonly compError = signal<string | null>(null);
  readonly compTab = signal<VistaComplementos>('pedir');
  readonly abierta = signal<FacturaConComplemento | null>(null);
  private llaveComp: string | null = null;
  /** `[CPAG.3]` La próxima carga de recibidas recalcula en el servidor (sólo el botón «Actualizar»). */
  private recalcular = false;
  private reintento: ReturnType<typeof setTimeout> | null = null;
  /** El servidor recalcula por detrás y la pantalla espera lo nuevo: el botón «Actualizar» gira y lo dice. */
  readonly esperandoRecalculo = signal(false);

  readonly proveedores = computed<ProveedorConComplementos[]>(() => this.comp()?.proveedores ?? []);
  /** Las facturas por pedir de cada proveedor: la vencida más vieja primero, luego las que vencen antes. */
  private readonly porPedir = computed(() => {
    const m = new Map<string, FacturaConComplemento[]>();
    for (const f of this.comp()?.facturas ?? []) {
      if (f.estado !== 'vencido' && f.estado !== 'en_plazo') continue;
      m.set(f.emisor_rfc, [...(m.get(f.emisor_rfc) ?? []), f]);
    }
    for (const lista of m.values()) {
      lista.sort((a, b) => (b.dias_de_atraso ?? -1) - (a.dias_de_atraso ?? -1) || (a.vence ?? '').localeCompare(b.vence ?? ''));
    }
    return m;
  });
  readonly facturasDelEstado = computed<FacturaConComplemento[]>(() => {
    const tab = this.compTab();
    const facturas = this.comp()?.facturas ?? [];
    if (tab === 'pedir') return [];
    return facturas.filter((f) => f.estado === tab).sort((a, b) => b.total - a.total);
  });
  readonly compOpts = computed<SegOption[]>(() => {
    const d = this.comp();
    const n = (e: EstadoComplemento) => (d ? d.resumen.por_estado[e].facturas : undefined);
    return [
      { label: 'Por proveedor', value: 'pedir', count: d ? d.proveedores.length : undefined },
      { label: 'Sin pagar', value: 'sin_pagar', count: n('sin_pagar') },
      { label: 'Sin liga a Kepler', value: 'sin_liga', count: n('sin_liga') },
      { label: 'Con complemento', value: 'con_complemento', count: n('con_complemento') },
    ];
  });
  /** El rótulo de la tercera columna de la lista plana: lo mismo en el encabezado y en la celda apilada. */
  readonly detalleRotulo = computed(() => (this.compTab() === 'con_complemento' ? 'Complemento' : this.compTab() === 'sin_liga' ? 'Por qué' : 'Documento de Kepler'));
  readonly compVacio = computed(() => (this.compTab() === 'pedir' ? this.proveedores().length === 0 : this.facturasDelEstado().length === 0));
  /** Sin ninguna PPD en el rango no es «todo bien»: es que no hay qué revisar (o la descarga no trajo nada). */
  private readonly sinFacturas = computed(() => (this.comp()?.facturas.length ?? 0) === 0);
  readonly vacioTitulo = computed(() => {
    const d = this.comp();
    if (d && this.sinFacturas()) return `No hay facturas PPD recibidas del ${this.fechaLarga(d.desde)} al ${this.fechaLarga(d.hasta)}`;
    return ({
      pedir: 'Ningún complemento por pedir', sin_pagar: 'Ninguna factura sin pagar', sin_liga: 'Todas se ligan a Kepler', con_complemento: 'Ninguna con complemento',
    } as const)[this.compTab()];
  });
  /** La palomita sólo cuando de verdad no hay nada que pedir, sin filtro y con facturas en el rango. */
  vacioIcono(): string { return this.compTab() === 'pedir' && !this.sinFacturas() && !this.rfc.trim() ? 'pi-check-circle' : 'pi-inbox'; }

  /**
   * La tira dice sólo lo vencido, con el mismo nombre que su columna («complemento vencido»): lo pagado en plazo
   * todavía no se pide y va en la línea del universo. Dinero con centavos, como en las filas.
   */
  compItems(d: ComplementosDePago): MetricStripItem[] {
    const v = d.resumen.por_estado.vencido;
    const conVencidas = d.proveedores.filter((x) => x.vencidas > 0);
    const sinIva = conVencidas.some((x) => x.iva_vencido === null);
    const iva = Math.round(conVencidas.reduce((s, x) => s + (x.iva_vencido ?? 0), 0) * 100) / 100;
    const peor = conVencidas.reduce<ProveedorConComplementos | null>((a, x) => (!a || (x.dias_mas_atrasada ?? 0) > (a.dias_mas_atrasada ?? 0) ? x : a), null);
    return [
      { label: 'Complemento vencido', value: v.facturas, sub: `${v.facturas === 1 ? 'factura' : 'facturas'} de ${conVencidas.length} ${conVencidas.length === 1 ? 'proveedor' : 'proveedores'}` },
      { label: 'Pagado, complemento vencido', value: v.pagado, format: 'currency2', sub: 'con impuestos' },
      sinIva
        ? { label: 'IVA, complemento vencido', value: '—', format: 'text', state: 'no_medido', stateNote: 'Alguna factura no trae su IVA', sub: 'alguna factura no trae su IVA' }
        : { label: 'IVA, complemento vencido', value: iva, format: 'currency2', sub: 'espera su complemento' },
      peor
        ? { label: 'El más atrasado', value: this.dias(peor.dias_mas_atrasada), format: 'text', sub: this.nombre(peor) }
        : { label: 'El más atrasado', value: 'Ninguno', format: 'text', sub: 'sin complementos vencidos' },
    ];
  }

  /**
   * `[CPAG.3]` Si la descarga del SAT no está al día, una factura puede salir vencida con su complemento ya emitido:
   * se dice arriba, con cuántas no se pueden confirmar (las que vencieron después de lo último que trae la descarga).
   * ContPAQi sólo tiene los complementos que Contabilidad ya cargó: el SAT es el que los ve todos.
   */
  avisoSat(d: ComplementosDePago): string | null {
    const sat = d.fuentes.sat_hasta;
    if (sat && !this.fuenteVieja(sat, d.hoy)) return null;
    const vencidas = d.facturas.filter((f) => f.estado === 'vencido');
    const n = vencidas.filter((f) => this.sinConfirmarEnSat(f)).length;
    const cuantas = n === 0 ? '' : ` ${n} de las ${vencidas.length} vencidas vencieron después: el SAT todavía no puede confirmarlas.`;
    return sat
      ? `La descarga del SAT llega al ${this.fechaLarga(sat)}: un complemento emitido después todavía no se ve aquí.${cuantas}`
      : `Sin dato de la descarga del SAT: sólo se buscó el complemento en ContPAQi.${cuantas}`;
  }
  /** Vencida después de lo último que trae la descarga del SAT (o sin descarga): su complemento puede existir y no verse. */
  sinConfirmarEnSat(f: FacturaConComplemento): boolean {
    const d = this.comp();
    if (!d || f.estado !== 'vencido' || !f.vence) return false;
    const sat = d.fuentes.sat_hasta;
    return !sat || (this.fuenteVieja(sat, d.hoy) && f.vence > sat);
  }
  fuenteVieja(hasta: string | null, hoy: string): boolean { return !hasta || this.diasDesde(hasta, hoy) > 3; }
  ivaPagado(f: FacturaConComplemento): number | null { return ivaDeLoPagado(f); }
  facturas(n: number): string { return n === 1 ? '1 factura' : `${n} facturas`; }
  /** En Recibidas el servidor pone un año si no se elige rango: se muestra en el campo vacío, no se esconde. */
  rangoPorOmision(cual: 'desde' | 'hasta'): string {
    const d = this.comp();
    if (!this.esRecibidas() || !d) return cual === 'desde' ? 'Desde' : 'Hasta';
    return this.fechaLarga(cual === 'desde' ? d.desde : d.hasta);
  }

  // ── Vistas viejas (emitidas y cruce) ────────────────────────────────────────────────────────
  readonly repRows = computed(() => this.repTab() === 'sin_rep' ? this.ppdSinRep() : this.saldoInsoluto());

  /** total del KPI que corresponde a la tabla visible → totalRecords de la paginación lazy. */
  readonly total = computed(() => {
    if (this.view() === 'rep') {
      const s = this.repStats(); if (!s) return 0;
      return this.repTab() === 'sin_rep' ? s.ppd_sin_rep : s.con_saldo;
    }
    const s = this.cruceStats(); if (!s) return 0;
    return this.cruceTab() === 'poliza' ? s.poliza_sin_cfdi : s.cfdi_sin_poliza;
  });

  repItems(s: ConciliacionStats): MetricStripItem[] {
    return [
      { label: 'PPD sin REP', value: s.ppd_sin_rep, tone: s.ppd_sin_rep > 0 ? 'warn' : 'default' },
      { label: 'Con saldo insoluto', value: s.con_saldo },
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

  ngOnInit() {
    this.destroyRef.onDestroy(() => this.cancelarReintento());
    this.reload();
  }

  private fmt(d: Date | null): string | undefined {
    if (!d) return undefined;
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  private filters(): ConcFilters {
    return { from: this.fmt(this.fromD), to: this.fmt(this.toD), rfc: this.rfc.trim() || undefined, rol: this.rol(), limit: 50, offset: this.offset() };
  }
  hasFilters(): boolean { return !!(this.fromD || this.toD || this.rfc.trim() || (this.view() === 'rep' && this.rol() !== 'recibidas')); }
  esRecibidas(): boolean { return this.view() === 'rep' && this.rol() === 'recibidas'; }

  /** Recarga lo visible con los filtros actuales (y las cifras del cruce, para cambiar de vista sin esperar). */
  /** `recalcular`: el botón «Actualizar» — en recibidas el servidor calcula en el momento en vez de servir lo guardado. */
  reload(recalcular = false) {
    this.recalcular = recalcular;
    const f = this.filters();
    if (this.view() === 'rep' && this.rol() === 'emitidas') {
      // Si las cifras fallan, la tira se quita: las del filtro anterior ya no dicen nada de éste.
      this.svc.stats(f).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: (s) => this.repStats.set(s), error: () => this.repStats.set(null) });
    }
    this.svc.cruceStats(f).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: (s) => this.cruceStats.set(s), error: () => {} });
    this.loadVisible();
  }

  /** `[CPAG.3]` Las PPD recibidas con el estado de su complemento (el rango por omisión lo pone el servidor). */
  cargarComplementos() {
    const f = this.filters();
    const recalcular = this.recalcular;
    this.recalcular = false;
    this.cancelarReintento();
    // Con otro filtro, la tira de la consulta anterior ya no dice nada de ésta; si la consulta falla, tampoco.
    const llave = [f.from ?? '', f.to ?? '', f.rfc ?? ''].join('|');
    if (llave !== this.llaveComp) this.comp.set(null);
    this.compLoading.set(true); this.compError.set(null);
    this.svc.complementos(f, recalcular).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => { this.comp.set(d); this.llaveComp = llave; this.compLoading.set(false); this.loadedAt.set(Date.now()); this.seguirRecalculo(d, llave, 0); },
      error: (e) => { this.comp.set(null); this.llaveComp = null; this.compError.set(motivoHttp(e, 'cargar los complementos')); this.compLoading.set(false); },
    });
  }

  /**
   * `[CPAG.3]` Si el servidor dijo que está recalculando, se vuelve a pedir en silencio (lo que se ve no se borra ni
   * parpadea) hasta que llegue lo nuevo; con tope, y si un reintento falla se queda lo que hay, con su edad a la vista.
   */
  private seguirRecalculo(d: ComplementosDePago, llave: string, intento: number) {
    if (!d.recalculando || intento >= ConciliacionComponentLimites.REINTENTOS) { this.esperandoRecalculo.set(false); return; }
    this.esperandoRecalculo.set(true);
    this.reintento = setTimeout(() => {
      this.reintento = null;
      if (llave !== this.llaveComp || !this.esRecibidas()) { this.esperandoRecalculo.set(false); return; }
      this.svc.complementos(this.filters()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (n) => { if (llave === this.llaveComp) { this.comp.set(n); this.seguirRecalculo(n, llave, intento + 1); } else this.esperandoRecalculo.set(false); },
        error: () => this.esperandoRecalculo.set(false),
      });
    }, ConciliacionComponentLimites.ESPERA_MS);
  }
  private cancelarReintento() {
    if (this.reintento) { clearTimeout(this.reintento); this.reintento = null; }
    this.esperandoRecalculo.set(false);
  }

  /** Carga solo la tabla visible (con limit/offset) — no re-consulta las demás. */
  private loadVisible() {
    if (this.esRecibidas()) { this.cargarComplementos(); return; }
    const f = this.filters();
    this.loading.set(true); this.errored.set(false);
    const done = () => { this.loading.set(false); this.loadedAt.set(Date.now()); };
    const fail = () => { this.errored.set(true); done(); };
    if (this.view() === 'rep') {
      if (this.repTab() === 'sin_rep') this.svc.ppdSinRep(f).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: (r) => { this.ppdSinRep.set(r); done(); }, error: fail });
      else this.svc.saldoInsoluto(f).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: (r) => { this.saldoInsoluto.set(r); done(); }, error: fail });
    } else {
      if (this.cruceTab() === 'poliza') this.svc.polizaSinCfdi(f).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: (r) => { this.polizaSinCfdi.set(r); done(); }, error: fail });
      else this.svc.cfdiSinPoliza(f).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: (r) => { this.cfdiSinPoliza.set(r); done(); }, error: fail });
    }
  }

  applyFilters() { this.offset.set(0); this.reload(); }
  clearFilters() { this.fromD = null; this.toD = null; this.rfc = ''; this.rol.set('recibidas'); this.applyFilters(); }
  onPage(e: { first?: number }) { const f = e.first ?? 0; if (f !== this.offset()) { this.offset.set(f); this.loadVisible(); } }
  setView(v: 'rep' | 'cruce') { if (v === this.view()) return; this.view.set(v); this.offset.set(0); this.loadVisible(); }
  setRepTab(t: 'sin_rep' | 'saldo') { if (t === this.repTab()) return; this.repTab.set(t); this.offset.set(0); this.loadVisible(); }
  setCruceTab(t: 'poliza' | 'cfdi') { if (t === this.cruceTab()) return; this.cruceTab.set(t); this.offset.set(0); this.loadVisible(); }
  setCompTab(t: string) { this.compTab.set(t as VistaComplementos); }
  setRol(r: 'recibidas' | 'emitidas') { this.rol.set(r); this.applyFilters(); }
  abrir(f: FacturaConComplemento) { this.abierta.set(f); }

  emptyMsg(): string {
    if (this.loading()) return 'Cargando…';
    if (this.errored()) return 'No se pudo cargar la conciliación.';
    if (this.hasFilters()) return 'Sin resultados para este filtro. Amplía el rango de fechas o quita el RFC.';
    return 'Sin resultados. Se llena al correr la descarga masiva de CFDI del SAT.';
  }

  // ── Textos ──────────────────────────────────────────────────────────────────────────────────
  facturasDe(rfc: string): FacturaConComplemento[] { return this.porPedir().get(rfc) ?? []; }
  nombre(p: ProveedorConComplementos): string { return p.emisor_nombre || p.emisor_rfc; }
  sucursales(codigos: string[]): string { return codigos.length ? codigos.map((c) => warehouseName(c)).join(', ') : '—'; }
  folio(f: FacturaConComplemento): string { return f.serie_folio || 'Sin serie ni folio'; }
  estado(e: EstadoComplemento): string { return textoEstadoComplemento(e); }
  fuente(x: NonNullable<FacturaConComplemento['fuente']>): string { return textoFuenteComplemento(x); }
  liga(l: LigaKepler): string { return TEXTO_LIGA[l]; }
  dias(n: number | null): string { return n == null ? '—' : n === 1 ? '1 día' : `${n} días`; }
  /** `2026-12-13` → `13/12/26`, sin pasar por Date (un día sin hora leído como UTC se corre al anterior en México). */
  corta(d: string | null): string { return d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)}` : '—'; }
  fechaLarga(d: string | null): string { return d ? `${Number(d.slice(8, 10))} ${MESES[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}` : '—'; }
  diasDesde(d: string | null, hoy: string): number {
    if (!d) return 0;
    return Math.round((Date.parse(`${hoy}T12:00:00Z`) - Date.parse(`${d}T12:00:00Z`)) / 86_400_000);
  }
  /** La fecha hasta la que sabe una fuente; si tiene más de tres días, cuántos. */
  fechaFuente(d: string | null, hoy: string): string {
    if (!d) return '—';
    const n = this.diasDesde(d, hoy);
    return n > 3 ? `${this.fechaLarga(d)} (hace ${n} días)` : this.fechaLarga(d);
  }
  money(v: number | string | null | undefined): string {
    return v == null ? '—' : (Number(v) || 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  money0(v: number | string | null | undefined): string { return (Number(v ?? 0) || 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }); }
}
