import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, OnInit, computed, effect, inject, linkedSignal, signal, viewChild } from '@angular/core';
import { Location } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { EMPTY, catchError, exhaustMap, timer, type Subscription } from 'rxjs';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { SelectModule } from 'primeng/select';
import { DatePickerModule } from 'primeng/datepicker';
import { TagModule } from 'primeng/tag';
import { InputTextModule } from 'primeng/inputtext';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { ToastModule } from 'primeng/toast';
import { filtrarPorBusqueda } from '@megadulces/ui-web';
import type { DiaFacturaGlobalDetalleDto, DiaFacturaGlobalDto, FacturaGlobalDto, GlobalKeplerDto, PedidoFacturaGlobalDto, PedidosFacturaGlobalDto } from '@megadulces/contracts';
import { environment } from '../../../../environments/environment';
import { Permission } from '../../../core/constants/permissions';
import { PermissionsService } from '../../../core/services/permissions.service';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { MetricStripComponent, MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { PageTabsComponent } from '../../../shared/components/page-tabs/page-tabs.component';
import { SegmentedComponent, SegOption } from '../../../shared/components/segmented/segmented.component';
import { CfdiVisorComponent } from '../../../shared/components/cfdi-visor/cfdi-visor.component';
import { leerCfdiXml } from '../../../shared/components/cfdi-visor/cfdi-xml';
import { descargarArchivo } from '../../../shared/util/descargar-archivo';
import { textoDe } from '../../../core/http/blob-error';
import { ContextHelpComponent } from '../../../shared/context-help/context-help.component';
import { exportXlsx } from '../../../shared/export/xlsx-export';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { CORTES_ARQUEOS_TABS } from '../cortes-arqueos-tabs';
import { money, dmy } from './finanzas-format';
import { SUCURSALES_POS } from './finanzas-facturas-contado.component';
import { fechaDeIso, isoDeFecha, plural, sumaImportes } from './tickets-sin-factura.shared';
import {
  DIAS_MAXIMOS, ETAPAS, FILTROS, atraso, camposDelTicket, conMayuscula, cubre, diasDeVenta, enumera, estadoEnPalabras, gruposDelDia, idDe, lectura, nombreDelDia,
  pasaFiltro, porTimbrar, queSigue, revision, seTimbraDesde, sinNada, sinVenta, ticketsDelGrupo, timbradas, totalGlobales, totales, universo, ventaDe, type Filtro,
  type Grupo, type Renglon, type RenglonTicket, type Vista,
} from './factura-global.shared';
import { accionDe, capturaDe, enCurso, notaDelPedido, pedidaDesdeAqui, type Etapa } from './factura-global-pedidos.shared';
import { FacturaGlobalTimbrarComponent } from '../components/factura-global-timbrar.component';

/** Cada cuánto se pregunta cómo va lo pedido, mientras haya algo en curso. */
const CADA_MS = 4000;

/** La página en la que se estaba, si lo que se ve es lo mismo y todavía existe; si no, la primera. */
const mismaPagina = (s: { clave: string; n: number }, antes?: { source: { clave: string }; value: number }): number =>
  (antes && antes.source.clave === s.clave && antes.value < s.n ? antes.value : 0);

/**
 * `[CSU.GL.1]` — **Factura global** (`/finanzas/cortes-sucursales/factura-global`), pestaña de Cortes y arqueos.
 *
 * Anexo TF §8i (D1–D7 firmadas por Edgar el 2026-12-14; la ficha de pantalla, ahí mismo). Contesta *¿qué global me falta
 * timbrar?*: primero los días sin global con sus cortes cerrados, y a un clic las timbradas, con lo que sobró o faltó.
 * Al abrir un día: cuánto debe entrar, qué sigue, y cada ticket con su motivo y sus documentos.
 *
 * `[CSU.GL.4]` En una sucursal encendida, Contabilidad la timbra desde el panel (`app-factura-global-timbrar`); en las demás se
 * hace en Kepler y la pantalla lo dice. Aquí se leen los pedidos y, mientras haya uno en curso, se vuelven a leer solos.
 *
 * `[CSU.GL.6.3]` En una sucursal que timbra por semana, el renglón es la semana: «Semana abierta» mientras no cierra, y su panel
 * la abre día por día («Por día») con cada ticket y su día.
 */
@Component({
  selector: 'app-finanzas-factura-global',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, ButtonModule, TableModule, SelectModule, DatePickerModule, TagModule, InputTextModule, IconFieldModule, InputIconModule,
    SidePeekComponent, MetricStripComponent, LoadStateComponent, FreshnessPillComponent, PageTabsComponent, SegmentedComponent, CfdiVisorComponent,
    ContextHelpComponent, ToastModule, FacturaGlobalTimbrarComponent],
  providers: [MessageService],
  template: `
    <p-toast />
    <div class="surf-page in">
      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <h1>Factura global</h1>
          <p class="surf-page-sub">La venta de contado de cada día, en una factura.</p>
        </div>
        <div class="fg-actions">
          <app-freshness-pill measures="fetch" [since]="leidoEn()" />
          <app-context-help topic="factura-global" />
          <button pButton type="button" class="p-button-sm p-button-outlined fg-tap" [loading]="loading()" (click)="recargar()"><span class="p-button-icon p-button-icon-left pi pi-refresh" aria-hidden="true"></span><span class="p-button-label">Actualizar</span></button>
        </div>
      </header>

      <app-page-tabs [tabs]="apartadoTabs" />

      <div class="fg-filters">
        <div class="fg-field fg-ver"><span class="fg-lbl">Ver</span>
          <app-segmented [options]="vistas()" [value]="vista()" (valueChange)="ponerVista($any($event))" ariaLabel="Qué ver" /></div>
        @if (opcionesSucursal().length > 2) {
          <div class="fg-field fg-campo-suc"><label for="fg-suc">Sucursal</label>
            <p-select inputId="fg-suc" [options]="opcionesSucursal()" optionLabel="label" optionValue="value" [ngModel]="suc()" (onChange)="suc.set($event.value ?? '')" appendTo="body" class="fg-sel" /></div>
        }
        <div class="fg-field fg-campo-rango"><label for="fg-rango">Día de venta</label>
          <p-datepicker inputId="fg-rango" selectionMode="range" [ngModel]="rangoSel()" (ngModelChange)="cambiarRango($event)" (onClose)="alCerrarRango()" [maxDate]="ayer"
                        dateFormat="dd/mm/y" [readonlyInput]="true" [showIcon]="true" appendTo="body" class="fg-sel fg-rango" [attr.aria-describedby]="avisoRango() ? 'fg-rango-av' : null" />
          @if (avisoRango()) { <span id="fg-rango-av" class="fg-mal" role="alert">{{ avisoRango() }}</span> }</div>
        @if (vista() === 'hist') {
          <div class="fg-field fg-buscar"><label for="fg-q">Buscar</label>
            <p-iconfield>
              <p-inputicon><i class="pi pi-search" aria-hidden="true"></i></p-inputicon>
              <input pInputText id="fg-q" type="search" class="fg-q" autocomplete="off" inputmode="numeric" enterkeyhint="search" [ngModel]="q()" (ngModelChange)="q.set($event)" (keydown.escape)="q.set('')" placeholder="Folio de la factura" />
            </p-iconfield></div>
        }
      </div>

      <app-load-state [loading]="loading() && !data()" [error]="err()" [isEmpty]="!!data() && !data()!.dias.length" emptyIcon="pi-calendar"
                      [emptyTitle]="vacio().titulo" [emptyHint]="vacio().pista" (retry)="cargar()">
        @if (data()) {
          <app-metric-strip [items]="kpis()" [instant]="true" [ariaLabel]="vista() === 'pend' ? 'Resumen de lo que falta timbrar' : 'Resumen de las timbradas'" [selected]="filtro() || null" (drill)="drill($event)" />

          <section class="fg-block dt-scope" aria-labelledby="fg-h">
            <div class="fg-bh"><h2 id="fg-h" #titulo tabindex="-1">{{ vista() === 'pend' ? 'Por timbrar' : 'Timbradas' }}</h2>
              <span class="fg-hint" aria-live="polite">{{ cuenta() }} · {{ periodoTexto() }}@if (filtrado()) { · <button type="button" class="fg-link" (click)="verTodas()">Ver todas</button> }</span>
              @if (visibles().length) {
                <button pButton type="button" class="p-button-sm p-button-outlined fg-tap" [loading]="exportando()" (click)="exportarLista()"><span class="p-button-icon p-button-icon-left pi pi-file-excel" aria-hidden="true"></span><span class="p-button-label">Excel</span></button>
              }</div>

            @if (!visibles().length) {
              <div class="fg-empty">
                @if (filtrado()) { <i class="pi pi-filter-slash" aria-hidden="true"></i><span>Ninguna con este filtro.</span> }
                @else if (vista() === 'pend') { <i class="pi pi-check-circle" aria-hidden="true"></i><span>Nada por timbrar</span> }
                @else { <span>Ninguna timbrada en estos días</span> }
              </div>
            } @else if (vista() === 'pend') {
              <p-table [value]="visibles()" size="small" class="surf-table surf-table--sticky dt-stack" [rowHover]="true" dataKey="id" [rowTrackBy]="porId" selectionMode="single" [selection]="abierto()" (selectionChange)="abrir($event)"
                       [paginator]="visibles().length > 50" [rows]="50" [(first)]="primera" [pageLinks]="3" [showCurrentPageReport]="true" currentPageReportTemplate="{first}–{last} de {totalRecords}">
                <ng-template #header><tr class="fg-thr">
                  <th scope="col" pSortableColumn="nombre">Sucursal <p-sort-icon field="nombre" /></th>
                  <th scope="col" pSortableColumn="fecha">Día de venta <p-sort-icon field="fecha" /></th>
                  <th scope="col" pSortableColumn="orden">Estado <p-sort-icon field="orden" /></th>
                  <th scope="col" class="ta-r comm-num" pSortableColumn="tickets">Deben entrar <p-sort-icon field="tickets" /></th>
                  @if (hayEsperan()) { <th scope="col" class="ta-r comm-num" pSortableColumn="esperan">Esperan su corte <p-sort-icon field="esperan" /></th> }
                  <th scope="col" class="ta-r comm-num" pSortableColumn="fuera">Ya con factura <p-sort-icon field="fuera" /></th>
                  <th scope="col" class="ta-r comm-num" pSortableColumn="total">Total con impuestos <p-sort-icon field="total" /></th>
                </tr></ng-template>
                <ng-template #body let-r>
                  <tr [pSelectableRow]="r" [attr.aria-label]="'Abrir ' + r.nombre + ', ' + diasDeVenta(r.dia)">
                    <td role="cell" data-label="Sucursal"><span class="fg-strong">{{ r.nombre }}</span></td>
                    <td role="cell" data-label="Día de venta"><div class="fg-celda"><span class="num">{{ diasDeVenta(r.dia) }}</span>@if (subDelDia(r); as e) { <span class="fg-sub">{{ e }}</span> }</div></td>
                    <td role="cell" data-label="Estado"><div class="fg-celda">
                      @if (r.etapa) { <span class="fg-ico"><i class="pi" [class.pi-question-circle]="r.etapa === 'por_confirmar'" [class.pi-sync]="r.etapa === 'timbrando'" aria-hidden="true"></i> {{ enEtapa(r.etapa) }}</span> }
                      @else if (r.dia.estado === 'por_timbrar') { <span class="fg-ico"><i class="pi pi-check" aria-hidden="true"></i> Lista</span> }
                      @else if (r.dia.estado === 'semana_abierta') { <span class="fg-ico"><i class="pi pi-calendar" aria-hidden="true"></i> Semana abierta</span> }
                      @else { <span class="fg-ico"><i class="pi pi-clock" aria-hidden="true"></i> Falta un corte</span> }
                      <span class="fg-sub">{{ subDelEstado(r) }}</span></div></td>
                    <td role="cell" class="ta-r num" data-label="Deben entrar">{{ n(r.tickets) }}</td>
                    @if (hayEsperan()) { <td role="cell" class="ta-r num" data-label="Esperan su corte">{{ n(r.esperan) }}</td> }
                    <td role="cell" class="ta-r num" data-label="Ya con factura">{{ n(r.fuera) }}</td>
                    <td role="cell" class="ta-r num" data-label="Total con impuestos"><div class="fg-celda"><span class="fg-strong">{{ money(r.total) }}</span>@if (r.dia.estado === 'falta_corte' || r.dia.estado === 'semana_abierta') { <span class="fg-sub">hasta ahora</span> }</div></td>
                  </tr>
                </ng-template>
                <ng-template #footer><tr class="fg-total">
                  <td role="cell" colspan="3"><span class="fg-strong">Total</span></td>
                  <td role="cell" class="ta-r num" data-label="Deben entrar">{{ n(suma().tickets) }}</td>
                  @if (hayEsperan()) { <td role="cell" class="ta-r num" data-label="Esperan su corte">{{ n(suma().esperan) }}</td> }
                  <td role="cell" class="ta-r num" data-label="Ya con factura">{{ n(suma().fuera) }}</td>
                  <td role="cell" class="ta-r num" data-label="Total con impuestos"><div class="fg-celda"><span class="fg-strong">{{ money(suma().total) }}</span>@if (hastaAhora()) { <span class="fg-sub">hasta ahora</span> }</div></td>
                </tr></ng-template>
              </p-table>
            } @else {
              <p-table [value]="visibles()" size="small" class="surf-table surf-table--sticky dt-stack" [rowHover]="true" dataKey="id" [rowTrackBy]="porId" selectionMode="single" [selection]="abierto()" (selectionChange)="abrir($event)"
                       [paginator]="visibles().length > 50" [rows]="50" [(first)]="primera" [pageLinks]="3" [showCurrentPageReport]="true" currentPageReportTemplate="{first}–{last} de {totalRecords}">
                <ng-template #header><tr class="fg-thr">
                  <th scope="col" pSortableColumn="folios">Factura <p-sort-icon field="folios" /></th>
                  <th scope="col" pSortableColumn="nombre">Sucursal <p-sort-icon field="nombre" /></th>
                  <th scope="col" pSortableColumn="fecha">Día de venta <p-sort-icon field="fecha" /></th>
                  <th scope="col" class="ta-r comm-num" pSortableColumn="tickets">Tickets <p-sort-icon field="tickets" /></th>
                  <th scope="col" class="ta-r comm-num" pSortableColumn="total">Total con impuestos <p-sort-icon field="total" /></th>
                  <th scope="col" class="fg-sep" pSortableColumn="orden">Revisión <p-sort-icon field="orden" /></th>
                  <th scope="col" pSortableColumn="capturada">Timbrada <p-sort-icon field="capturada" /></th>
                </tr></ng-template>
                <ng-template #body let-r>
                  <tr [pSelectableRow]="r" [attr.aria-label]="'Abrir la global de ' + r.nombre + ', ' + diasDeVenta(r.dia)">
                    <td role="cell" data-label="Factura"><span class="fg-mono fg-strong">{{ r.folios }}</span></td>
                    <td role="cell" data-label="Sucursal">{{ r.nombre }}</td>
                    <td role="cell" data-label="Día de venta"><div class="fg-celda"><span class="num">{{ diasDeVenta(r.dia) }}</span>@if (r.dia.semana) { <span class="fg-sub">Semanal</span> }</div></td>
                    <td role="cell" class="ta-r num" data-label="Tickets">@if (r.tickets) { {{ n(r.tickets) }} } @else { <span class="muted">Sin dato</span> }</td>
                    <td role="cell" class="ta-r num" data-label="Total con impuestos">@if (r.total !== null) { <span class="fg-strong">{{ money(r.total) }}</span> } @else { <span class="muted">Sin dato</span> }</td>
                    <td role="cell" class="fg-sep" data-label="Revisión"><div class="fg-tags">@if (r.etapa) { <p-tag [value]="enEtapa(r.etapa)" [severity]="r.etapa === 'por_confirmar' ? 'warn' : 'secondary'" /> } @if (r.dia.estado === 'cuadra') { <span>Cuadra</span> } @for (x of revision(r.dia); track x.texto) { <p-tag [value]="x.texto" [severity]="x.tono" /> }</div></td>
                    <td role="cell" class="num" data-label="Timbrada">{{ timbradaEl(r) }}</td>
                  </tr>
                </ng-template>
                <ng-template #footer><tr class="fg-total">
                  <td role="cell" colspan="3"><span class="fg-strong">Total</span></td>
                  <td role="cell" class="ta-r num" data-label="Tickets">{{ n(suma().tickets) }}</td>
                  <td role="cell" class="ta-r num" data-label="Total con impuestos">@if (suma().total !== null) { <span class="fg-strong">{{ money(suma().total) }}</span> } @else { <span class="muted">Sin dato</span> }</td>
                  <td role="cell" class="fg-sep" data-label="Revisión">{{ n(suma().de_mas) }} de más · {{ n(suma().de_menos) }} de menos</td>
                  <td role="cell"></td>
                </tr></ng-template>
              </p-table>
            }
            @if (visibles().length) {
              <!-- Apilada, dense-table.css esconde el pie: los mismos totales van en su tira (.dt-totales, sólo existe apilada). -->
              <div class="dt-totales" role="group" aria-label="Totales de lo que se ve"><p>Total</p><dl>
                @for (t of totalesLista(); track t.rotulo) { <div><dt>{{ t.rotulo }}</dt><dd>@if (t.fuerte) { <strong>{{ t.valor }}</strong> } @else { {{ t.valor }} }</dd></div> }
              </dl></div>
            }
            @if (vista() === 'pend' && nadaQueTimbrar()) {
              <p class="fg-hint fg-pad">{{ plural(nadaQueTimbrar(), 'más no tiene', 'más no tienen') }} nada que timbrar: todo su contado ya tiene factura.</p>
            }
            @if (vista() === 'pend' && faltaVenta().length) {
              <p class="fg-hint fg-pad"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> Sin venta de contado en la Suite: {{ enumera(faltaVenta()) }}. O no abrió, o su venta no ha llegado.</p>
            }
          </section>
        }
      </app-load-state>

      <app-side-peek [open]="!!abre()" (openChange)="$event ? null : cerrar()" [width]="720" [title]="tituloPanel()" [subtitle]="subtituloPanel()">
        <app-load-state [loading]="detLoading() && !det()" [error]="detErr()" [isEmpty]="!!det() && !det()!.dia" emptyTitle="Sin venta de contado ese día" (retry)="cargarDetalle()">
          @if (det(); as d) { @if (d.dia; as dia) {
            <div class="fg-dia dt-scope">
              <p class="fg-cifra"><span class="fg-grande">{{ granTotal() }}</span>
                <span>con impuestos{{ deCuantos(dia) }}</span>
                <span class="fg-hint">{{ lectura(dia) }}</span></p>

              @if (sigue(); as s) { <p class="fg-note" role="note"><i class="pi" [class.pi-clock]="dia.estado === 'falta_corte'" [class.pi-calendar]="dia.estado === 'semana_abierta'" [class.pi-exclamation-triangle]="dia.estado === 'difiere'" [class.pi-arrow-right]="dia.estado === 'por_timbrar'" aria-hidden="true"></i><span>{{ s }}</span></p> }

              @if (nota(); as s) { <p class="fg-note" role="status"><i class="pi" [class.pi-sync]="accion() === 'timbrando'" [class.pi-check]="accion() === 'recien'" [class.pi-exclamation-triangle]="accion() !== 'timbrando' && accion() !== 'recien'" aria-hidden="true"></i><span>{{ s }}</span></p> }
              @if (pedidosErr() && dia.estado === 'por_timbrar') { <p class="fg-note" role="alert"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i><span>No se pudo leer si se timbra desde aquí. <button type="button" class="fg-link" (click)="cargarPedidos()">Reintentar</button></span></p> }
              @if (accion() === 'recien') { @if (pedido(); as p) {
                <section class="fg-global" [attr.aria-label]="'Factura ' + p.folio">
                  <dl>
                    <dt>Factura</dt><dd class="fg-mono fg-strong">{{ p.folio }}</dd>
                    <dt>Total con impuestos</dt><dd class="fg-mono">{{ p.total === null ? 'Sin dato' : money(p.total) }}</dd>
                    <dt>Timbrada</dt><dd>{{ capturada(p) }}, desde aquí por {{ p.pidio ?? 'alguien' }}</dd>
                    <dt>Folio fiscal</dt><dd class="fg-mono fg-uuid">@if (p.uuid) { {{ p.uuid }} } @else { <span class="muted">Sin dato</span> }</dd>
                    @if (p.poliza) { <dt>Póliza de diario</dt><dd class="fg-mono">{{ p.poliza }}</dd> }
                  </dl>
                </section>
              } }

              @for (g of dia.globales; track g.folio) {
                <section class="fg-global" [attr.aria-label]="'Factura ' + g.folio">
                  <dl>
                    <dt>Factura</dt><dd class="fg-mono fg-strong">{{ g.folio }}</dd>
                    @if (dia.globales.length > 1) { <dt>Total con impuestos</dt><dd class="fg-mono">{{ g.total === null ? 'Sin dato' : money(g.total) }}</dd> }
                    @if (dia.estado === 'difiere' && g.total_cfdi !== null) { <dt>Total en el XML</dt><dd class="fg-mono">{{ money(g.total_cfdi) }}</dd> }
                    <dt>Timbrada</dt><dd>{{ cuando([g]) }}{{ g.usuario ? ', usuario ' + g.usuario + ' de Kepler' : '' }}</dd>
                    @if (pedidaPor(g.folio); as x) { <dt>Pedida desde aquí</dt><dd>{{ x }}</dd> }
                    <dt>Folio fiscal</dt><dd class="fg-mono fg-uuid">@if (g.uuid) { {{ g.uuid }} } @else { <span class="muted">Sin dato: su XML no ha llegado</span> }</dd>
                  </dl>
                  @if (g.uuid && g.con_xml) {
                    <div class="fg-acc">
                      <button pButton type="button" class="p-button-sm p-button-outlined fg-tap" [loading]="bajando() === g.uuid + '|pdf'" [disabled]="!!bajando()" (click)="bajar(g.uuid, 'pdf')"><span class="p-button-icon p-button-icon-left pi pi-file-pdf" aria-hidden="true"></span><span class="p-button-label">Descargar PDF</span></button>
                      <button pButton type="button" class="p-button-sm p-button-outlined fg-tap" [loading]="bajando() === g.uuid + '|xml'" [disabled]="!!bajando()" (click)="bajar(g.uuid, 'xml')"><span class="p-button-icon p-button-icon-left pi pi-download" aria-hidden="true"></span><span class="p-button-label">Descargar XML</span></button>
                      <button pButton type="button" class="p-button-sm p-button-outlined fg-tap" [attr.aria-expanded]="cfdi() === g.uuid" (click)="cfdi.set(cfdi() === g.uuid ? null : g.uuid)"><span class="p-button-icon p-button-icon-left pi pi-file" aria-hidden="true"></span><span class="p-button-label">{{ cfdi() === g.uuid ? 'Ocultar factura' : 'Ver factura' }}</span></button>
                    </div>
                    @if (cfdi() === g.uuid) { <app-cfdi-visor [uuid]="g.uuid" [xmlUrl]="urlXml(g.uuid)" [conDescarga]="false" avisoSinXml="Su XML no ha llegado. Imprímela desde Kepler." /> }
                  } @else if (g.uuid) {
                    <p class="fg-hint">Su XML no ha llegado. Imprímela desde Kepler.</p>
                  }
                </section>
              }

              <div class="fg-th"><app-segmented [options]="opcionesGrupo()" [value]="grupo()" (valueChange)="ponerGrupo($any($event))" ariaLabel="Qué tickets ver" />
                <button pButton type="button" class="p-button-sm p-button-outlined fg-tap" [loading]="exportando()" (click)="exportarDia()"><span class="p-button-icon p-button-icon-left pi pi-file-excel" aria-hidden="true"></span><span class="p-button-label">Excel</span></button></div>
              @if (grupo() === 'menos') {
                <p class="fg-hint">No están en ninguna factura. En Kepler caben en otra global; en <a class="fg-link" [routerLink]="['/finanzas/cortes-sucursales/tickets-sin-factura']" [queryParams]="{ sucursal: dia.sucursal, fecha: dia.fecha }">Tickets sin factura</a> se convierten en factura no fiscal, sin CFDI.</p>
              }
              @if (delGrupo().length > 10) {
                <div class="fg-field fg-buscar"><label for="fg-tq">Buscar ticket</label>
                  <p-iconfield>
                    <p-inputicon><i class="pi pi-search" aria-hidden="true"></i></p-inputicon>
                    <input pInputText id="fg-tq" type="search" class="fg-q" autocomplete="off" enterkeyhint="search" [ngModel]="tq()" (ngModelChange)="tq.set($event)" (keydown.escape)="limpiarTq($event)" placeholder="Folio, caja o factura" />
                  </p-iconfield>
                  <span class="fg-hint" aria-live="polite">{{ tq() ? n(ticketsVisibles().length) + ' de ' + plural(delGrupo().length, 'ticket', 'tickets') : '' }}</span></div>
              }
              @if (ticketsVisibles().length) {
                <p-table [value]="ticketsVisibles()" size="small" class="surf-table dt-stack" [paginator]="ticketsVisibles().length > 25" [rows]="25" [(first)]="primerTicket" [pageLinks]="3" [showCurrentPageReport]="true" currentPageReportTemplate="{first}–{last} de {totalRecords}">
                  <ng-template #header><tr class="fg-thr">
                    <th scope="col" pSortableColumn="documento">Ticket <p-sort-icon field="documento" /></th>
                    @if (semanal()) { <th scope="col" pSortableColumn="fecha">Día <p-sort-icon field="fecha" /></th> }
                    @if (conMotivo()) { <th scope="col" pSortableColumn="motivo">Motivo <p-sort-icon field="motivo" /></th> }
                    <th scope="col" class="ta-r comm-num" pSortableColumn="importe">Con impuestos <p-sort-icon field="importe" /></th>
                  </tr></ng-template>
                  <ng-template #body let-t><tr>
                    <td role="cell" data-label="Ticket"><div class="fg-celda"><span class="fg-mono">{{ t.documento }}</span><span class="fg-sub">Caja {{ t.caja }}</span>@if (!conMotivo() && t.motivo) { <span class="fg-sub">{{ t.motivo }}@if (t.papeles) {: <span class="fg-mono">{{ t.papeles }}</span>}</span> }</div></td>
                    @if (semanal()) { <td role="cell" data-label="Día"><div class="fg-celda"><span class="num">{{ t.fecha ? dmy(t.fecha) : '' }}</span>@if (t.fecha) { <span class="fg-sub">{{ nombreDelDia(t.fecha) }}</span> }</div></td> }
                    @if (conMotivo()) { <td role="cell" data-label="Motivo"><div class="fg-celda"><span>{{ t.motivo }}</span>@if (t.papeles) { <span class="fg-sub fg-mono">{{ t.papeles }}</span> }</div></td> }
                    <td role="cell" class="ta-r num" data-label="Con impuestos">{{ money(t.importe) }}</td>
                  </tr></ng-template>
                  <ng-template #footer><tr class="fg-total">
                    <td role="cell"><span class="fg-strong">Total</span> <span class="fg-sub">{{ plural(ticketsVisibles().length, 'ticket', 'tickets') }}</span></td>
                    @if (semanal()) { <td role="cell"></td> }
                    @if (conMotivo()) { <td role="cell"></td> }
                    <td role="cell" class="ta-r num" data-label="Con impuestos"><span class="fg-strong">{{ money(totalTickets()) }}</span></td>
                  </tr></ng-template>
                </p-table>
                <div class="dt-totales" role="group" aria-label="Total de los tickets"><p>Total</p><dl>
                  <div><dt>Tickets</dt><dd>{{ n(ticketsVisibles().length) }}</dd></div>
                  <div><dt>Con impuestos</dt><dd><strong>{{ money(totalTickets()) }}</strong></dd></div>
                </dl></div>
              } @else {
                <div class="fg-empty"><span>Ningún ticket con «{{ tq() }}».</span><button type="button" class="fg-link" (click)="tq.set('')">Ver todos</button></div>
              }

              @if (d.dias; as dias) {
                <h3 class="fg-h3">Por día</h3>
                <p-table [value]="dias" size="small" class="surf-table dt-stack">
                  <ng-template #header><tr class="fg-thr">
                    <th scope="col" pSortableColumn="fecha">Día <p-sort-icon field="fecha" /></th>
                    <th scope="col" pSortableColumn="cortes.cerrados">Cortes <p-sort-icon field="cortes.cerrados" /></th>
                    <th scope="col" class="ta-r comm-num" pSortableColumn="deben.tickets">Deben entrar <p-sort-icon field="deben.tickets" /></th>
                    <th scope="col" class="ta-r comm-num" pSortableColumn="deben.importe">Con impuestos <p-sort-icon field="deben.importe" /></th>
                  </tr></ng-template>
                  <ng-template #body let-x><tr>
                    <td role="cell" data-label="Día"><div class="fg-celda"><span class="num">{{ dmy(x.fecha) }}</span><span class="fg-sub">{{ nombreDelDia(x.fecha) }}</span></div></td>
                    <td role="cell" data-label="Cortes">@if (!x.cortes.total) { <span class="muted">Sin venta de contado</span> }
                      @else if (x.cortes.cerrados === x.cortes.total) { <span class="fg-ico"><i class="pi pi-check" aria-hidden="true"></i> {{ plural(x.cortes.total, 'corte cerrado', 'cortes cerrados') }}</span> }
                      @else { <div class="fg-celda"><span class="fg-ico"><i class="pi pi-clock" aria-hidden="true"></i> {{ x.cortes.cerrados }} de {{ x.cortes.total }} cerrados</span>@if (x.esperan.tickets) { <span class="fg-sub">{{ plural(x.esperan.tickets, 'ticket espera', 'tickets esperan') }}, {{ money(x.esperan.importe) }}</span> }</div> }</td>
                    <td role="cell" class="ta-r num" data-label="Deben entrar">{{ n(x.deben.tickets) }}</td>
                    <td role="cell" class="ta-r num" data-label="Con impuestos">{{ money(x.deben.importe) }}</td>
                  </tr></ng-template>
                  <ng-template #footer><tr class="fg-total">
                    <td role="cell" colspan="2"><span class="fg-strong">Total</span></td>
                    <td role="cell" class="ta-r num" data-label="Deben entrar">{{ n(dia.deben.tickets) }}</td>
                    <td role="cell" class="ta-r num" data-label="Con impuestos"><span class="fg-strong">{{ money(dia.deben.importe) }}</span></td>
                  </tr></ng-template>
                </p-table>
                <div class="dt-totales" role="group" aria-label="Total de los días"><p>Total</p><dl>
                  <div><dt>Deben entrar</dt><dd>{{ n(dia.deben.tickets) }}</dd></div>
                  <div><dt>Con impuestos</dt><dd><strong>{{ money(dia.deben.importe) }}</strong></dd></div>
                </dl></div>
              } @else {
              <h3 class="fg-h3">Por caja</h3>
              <p-table [value]="d.cajas" size="small" class="surf-table dt-stack">
                <ng-template #header><tr class="fg-thr">
                  <th scope="col" pSortableColumn="caja">Caja <p-sort-icon field="caja" /></th>
                  <th scope="col" pSortableColumn="cerrada">Corte <p-sort-icon field="cerrada" /></th>
                  <th scope="col" class="ta-r comm-num" pSortableColumn="deben.tickets">Deben entrar <p-sort-icon field="deben.tickets" /></th>
                  <th scope="col" class="ta-r comm-num" pSortableColumn="deben.importe">Con impuestos <p-sort-icon field="deben.importe" /></th>
                </tr></ng-template>
                <ng-template #body let-c><tr>
                  <td role="cell" data-label="Caja"><div class="fg-celda"><span>Caja {{ c.caja }}</span><span class="fg-sub">apertura {{ c.apertura || '—' }}</span></div></td>
                  <td role="cell" data-label="Corte">@if (c.cerrada) { <span class="fg-ico"><i class="pi pi-check" aria-hidden="true"></i> Cerrado</span> } @else { <div class="fg-celda"><span class="fg-ico"><i class="pi pi-clock" aria-hidden="true"></i> Sin cerrar</span>@if (c.esperan.tickets) { <span class="fg-sub">{{ plural(c.esperan.tickets, 'ticket espera', 'tickets esperan') }}, {{ money(c.esperan.importe) }}</span> }</div> }</td>
                  <td role="cell" class="ta-r num" data-label="Deben entrar">{{ c.cerrada || c.deben.tickets ? n(c.deben.tickets) : '—' }}</td>
                  <td role="cell" class="ta-r num" data-label="Con impuestos">{{ c.cerrada || c.deben.tickets ? money(c.deben.importe) : '—' }}</td>
                </tr></ng-template>
                <ng-template #footer><tr class="fg-total">
                  <td role="cell" colspan="2"><span class="fg-strong">Total</span></td>
                  <td role="cell" class="ta-r num" data-label="Deben entrar">{{ n(dia.deben.tickets) }}</td>
                  <td role="cell" class="ta-r num" data-label="Con impuestos"><span class="fg-strong">{{ money(dia.deben.importe) }}</span></td>
                </tr></ng-template>
              </p-table>
              <div class="dt-totales" role="group" aria-label="Total de las cajas"><p>Total</p><dl>
                <div><dt>Deben entrar</dt><dd>{{ n(dia.deben.tickets) }}</dd></div>
                <div><dt>Con impuestos</dt><dd><strong>{{ money(dia.deben.importe) }}</strong></dd></div>
              </dl></div>
              }

              @if (conPie()) {
                <app-factura-global-timbrar [dia]="dia" [pedido]="pedido() ?? null" [accion]="accion()" [ahora]="ahora()" [siguiente]="siguiente()" (cambio)="alCambiar($event)" (abrirSiguiente)="abrir(siguiente())" />
              }
            </div>
          } }
        </app-load-state>
      </app-side-peek>
    </div>
  `,
  styles: [`
    :host { display:block; }
    .surf-page-head { display:flex; justify-content:space-between; align-items:flex-start; gap:1rem; flex-wrap:wrap; }
    .surf-page-head-text { flex:1 1 18rem; min-width:0; }
    .fg-actions { display:flex; gap:.5rem; align-items:center; flex-wrap:wrap; }
    .fg-filters { display:flex; flex-wrap:wrap; gap:.8rem; align-items:flex-start; margin:.4rem 0 .6rem; }
    .fg-field { display:flex; flex-direction:column; gap:.25rem; min-width:0; }
    .fg-field label, .fg-lbl { font-size:var(--fs-micro); letter-spacing:.06em; text-transform:uppercase; color:var(--text-muted); }
    .fg-sel { min-width:12rem; }
    @media (max-width: 40rem) {
      .fg-filters { gap:.5rem; }
      .fg-lbl { display:none; }
      .fg-ver, .fg-buscar { flex:1 1 100%; max-width:none; }
      .fg-campo-suc { flex:1 1 8rem; }
      .fg-campo-rango { flex:1 1 12.5rem; }
      .fg-sel { min-width:0; width:100%; }
    }
    .fg-buscar { min-width:14rem; max-width:28rem; }
    .fg-buscar p-iconfield, .fg-q { width:100%; }
    .fg-mal { font-size:var(--fs-xs); color:var(--bad-soft-fg); }
    app-metric-strip { display:block; margin:.6rem 0 .8rem; }
    .fg-block { border:1px solid var(--border-color); border-radius:var(--r-md); background:var(--card-bg); min-width:0; margin-bottom:1rem; }
    .fg-bh { display:flex; flex-wrap:wrap; align-items:center; gap:.3rem .8rem; padding:.6rem .85rem; border-bottom:1px solid var(--border-color); }
    .fg-bh h2 { font-size:var(--fs-h3); font-weight:700; margin:0; }
    .fg-bh h2:focus-visible { outline:2px solid var(--focus-ring); outline-offset:2px; }
    .fg-bh .fg-hint { margin-inline-end:auto; }
    .fg-hint { font-size:var(--fs-xs); color:var(--text-muted); margin:0; }
    .fg-pad { padding:.5rem .85rem; }
    .fg-link { background:none; border:0; padding:0; color:var(--action); cursor:pointer; font:inherit; text-decoration:underline; }
    .fg-link:focus-visible { outline:2px solid var(--focus-ring); outline-offset:2px; }
    .fg-tap { min-height:var(--tap-min); }
    .fg-thr > th { font-size:var(--fs-xs); line-height:1.25; }
    .fg-sub { display:block; font-size:var(--fs-xs); color:var(--text-muted); overflow-wrap:anywhere; }
    .fg-celda { min-inline-size:0; }
    .fg-tags { display:flex; flex-wrap:wrap; gap:.25rem; }
    .fg-ico .pi { font-size:var(--fs-xs); color:var(--text-muted); margin-inline-end:.15rem; }
    .fg-block .ta-r, .fg-dia .ta-r { text-align:right; }
    .num, .fg-mono { font-family:var(--font-mono); font-variant-numeric:tabular-nums; white-space:nowrap; }
    .fg-sub.fg-mono { white-space:normal; }
    .fg-strong { font-weight:600; }
    @media (min-width: 48rem) { .fg-block .fg-sep { padding-inline-start:var(--sp-6); } }
    .muted { color:var(--text-muted); }
    .fg-empty { display:flex; flex-wrap:wrap; align-items:center; justify-content:center; gap:var(--sp-2); padding:var(--sp-6); color:var(--text-muted); font-size:var(--fs-sm); }
    .fg-dia { display:flex; flex-direction:column; gap:var(--sp-4); padding:0 .25rem var(--sp-4); }
    .fg-cifra { display:flex; flex-direction:column; gap:.2rem; margin:0; font-size:var(--fs-sm); }
    .fg-grande { font-family:var(--font-mono); font-variant-numeric:tabular-nums; font-size:var(--fs-h1); font-weight:600; line-height:1.1; }
    .fg-note { display:flex; gap:.5rem; align-items:flex-start; padding:.6rem .8rem; margin:0; border:1px solid var(--border-color); border-radius:var(--r-md); font-size:var(--fs-sm); line-height:1.45; }
    .fg-note .pi { color:var(--text-muted); margin-top:.15rem; }
    .fg-global { display:flex; flex-direction:column; align-items:flex-start; gap:.6rem; padding-top:var(--sp-3); border-top:1px solid var(--border-color); }
    .fg-global app-cfdi-visor { align-self:stretch; }
    .fg-acc { display:flex; flex-wrap:wrap; gap:.5rem; }
    .fg-global dl { display:grid; grid-template-columns:minmax(6rem, max-content) minmax(0, 1fr); gap:.3rem var(--sp-4); margin:0; font-size:var(--fs-sm); }
    .fg-global dt { color:var(--text-muted); }
    .fg-global dd { margin:0; min-width:0; }
    .fg-uuid { white-space:normal; overflow-wrap:anywhere; }
    .fg-th { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:.5rem; }
    .fg-h3 { font-size:var(--fs-sm); font-weight:700; margin:0; }
    .fg-block > .dt-totales:last-child { border-end-start-radius:var(--r-md); border-end-end-radius:var(--r-md); }
    .fg-total > td { border-top:2px solid var(--border-color); font-variant-numeric:tabular-nums; }
    @media (pointer: coarse) {
      .fg-link { display:inline-flex; align-items:center; min-height:var(--tap-min); }
      .fg-sel, .fg-q { min-height:var(--tap-min); }
      .fg-sel { align-items:center; }
      .fg-sel.fg-rango { align-items:stretch; }
      .fg-block, .fg-dia { --p-paginator-nav-button-width:var(--tap-min); --p-paginator-nav-button-height:var(--tap-min); }
    }
  `],
})
export class FinanzasFacturaGlobalComponent implements OnInit {
  readonly apartadoTabs = CORTES_ARQUEOS_TABS;
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly location = inject(Location, { optional: true });
  private readonly url = `${environment.apiUrl}/finance/cortes-sucursales/factura-global`;
  private readonly perms = inject(PermissionsService);
  private readonly toast = inject(MessageService);
  /** Sólo quien lleva la llave a su nombre o por su puesto (D4): el acceso total no basta. El servidor exige lo mismo. */
  readonly puedeTimbrar = computed(() => this.perms.hasExplicit(Permission.FINANCE_CORTES_TIMBRAR_GLOBAL));
  private sub: Subscription | null = null;
  private subDet: Subscription | null = null;
  private subPed: Subscription | null = null;

  readonly money = money;
  readonly dmy = dmy;
  readonly plural = plural;
  readonly lectura = lectura;
  readonly revision = revision;
  readonly enumera = enumera;
  readonly diasDeVenta = diasDeVenta;
  readonly nombreDelDia = nombreDelDia;
  readonly enEtapa = (e: Exclude<Etapa, null>): string => ETAPAS[e];
  readonly capturada = (p: PedidoFacturaGlobalDto): string => { const [f, h] = capturaDe(p).split(' '); return `${dmy(f)} ${h}`; };
  readonly hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
  /** La global se timbra al día siguiente (D3): el último día que se puede escoger es ayer. */
  readonly ayer = (() => { const d = fechaDeIso(this.hoy) as Date; d.setDate(d.getDate() - 1); return d; })();
  private readonly titulo = viewChild<ElementRef<HTMLElement>>('titulo');
  /** Al refrescar un día, su renglón es el mismo: si se volviera a crear, el foco no tendría a dónde regresar. */
  readonly porId = (_: number, r: Renglon): string => r.id;
  n(x: number): string { return x.toLocaleString('es-MX'); }
  espera(fecha: string): string { return atraso(fecha, this.hoy); }
  /** `[CSU.GL.6.3]` Bajo el día de venta: si es una semana, y cuánto lleva esperando. */
  subDelDia(r: Renglon): string { return [r.dia.semana ? 'Semanal' : '', this.espera(r.fecha)].filter(Boolean).join(', '); }
  /** Bajo el estado: cuántos cortes cerraron o, en una semana abierta, desde cuándo se timbra. */
  subDelEstado(r: Renglon): string {
    const s = r.dia.semana;
    return r.dia.estado === 'semana_abierta' && s ? `se timbra desde el ${dmy(seTimbraDesde(s))}` : `${r.dia.cortes.cerrados} de ${r.dia.cortes.total} cortes cerrados`;
  }

  readonly vista = signal<Vista>('pend');
  readonly filtro = signal<Filtro>('');
  readonly suc = signal('');
  readonly q = signal('');
  /** El rango que se pide; vacío = el del servidor (los 7 días que terminan ayer). */
  readonly rango = signal<{ from: string; to: string } | null>(null);
  readonly rangoSel = signal<Date[] | null>(null);
  readonly avisoRango = signal('');

  readonly data = signal<FacturaGlobalDto | null>(null);
  readonly loading = signal(false);
  readonly err = signal<string | null>(null);
  readonly leidoEn = signal<Date | null>(null);

  // ── Lo que se pidió desde aquí ────────────────────────────────────────────────────────────────────────────────
  readonly pedidos = signal<PedidosFacturaGlobalDto | null>(null);
  readonly pedidosErr = signal(false);
  /** La hora a la que se leyeron: decide si un pedido lleva mucho en espera o si su factura ya debió llegar. */
  readonly ahora = signal(Date.now());
  private readonly porDia = computed(() => new Map((this.pedidos()?.pedidos ?? []).map((p) => [idDe(p), p])));
  private readonly hayEnCurso = computed(() => (this.pedidos()?.pedidos ?? []).some(enCurso));
  readonly vigila = effect((alLimpiar) => {
    if (!this.hayEnCurso()) return;
    const s = timer(CADA_MS, CADA_MS).pipe(exhaustMap(() => this.pedirPedidos().pipe(catchError(() => EMPTY)))).subscribe((p) => this.alLeerPedidos(p));
    alLimpiar(() => s.unsubscribe());
  });

  private readonly deLaSucursal = computed(() => {
    const s = this.suc();
    return (this.data()?.dias ?? []).filter((d) => !s || d.sucursal === s);
  });
  private readonly pend = computed(() => porTimbrar(this.deLaSucursal(), this.porDia(), this.ahora()));
  private readonly hist = computed(() => timbradas(this.deLaSucursal(), this.porDia(), this.ahora()));
  private readonly todas = computed(() => (this.vista() === 'pend' ? this.pend() : this.hist()));
  readonly visibles = computed<Renglon[]>(() => {
    const f = this.filtro();
    const q = this.vista() === 'hist' ? this.q() : '';
    return filtrarPorBusqueda(this.todas().filter((r) => pasaFiltro(r, f)), q, (r) => [r.folios, r.nombre]);
  });
  readonly suma = computed(() => totales(this.visibles()));
  readonly hayEsperan = computed(() => this.suma().esperan > 0);
  /** `[CSU.GL.6.3]` Una semana abierta suma lo vendido hasta ayer: el total todavía crece. */
  readonly hastaAhora = computed(() => this.hayEsperan() || this.visibles().some((r) => r.dia.estado === 'semana_abierta'));
  /** Los del pie, para la tabla apilada, donde el pie no se ve. */
  readonly totalesLista = computed<{ rotulo: string; valor: string; fuerte?: boolean }[]>(() => {
    const s = this.suma();
    const total = s.total === null ? 'Sin dato' : money(s.total);
    if (this.vista() === 'pend') {
      const esperan = this.hayEsperan();
      return [
        { rotulo: 'Deben entrar', valor: this.n(s.tickets) },
        ...(esperan ? [{ rotulo: 'Esperan su corte', valor: this.n(s.esperan) }] : []),
        { rotulo: 'Ya con factura', valor: this.n(s.fuera) },
        { rotulo: this.hastaAhora() ? 'Total con impuestos, hasta ahora' : 'Total con impuestos', valor: total, fuerte: true },
      ];
    }
    return [
      { rotulo: 'Tickets', valor: this.n(s.tickets) },
      { rotulo: 'Total con impuestos', valor: total, fuerte: true },
      { rotulo: 'De más', valor: this.n(s.de_mas) },
      { rotulo: 'De menos', valor: this.n(s.de_menos) },
    ];
  });
  readonly nadaQueTimbrar = computed(() => sinNada(this.deLaSucursal(), this.porDia(), this.ahora()));
  readonly faltaVenta = computed(() => {
    const d = this.data();
    const s = this.suc();
    return d ? sinVenta(d.dias, this.misSucursales().map((x) => x.codigo).filter((c) => !s || c === s), d.periodo) : [];
  });
  /** La primera fila de la página: vuelve al inicio cuando cambia lo que se ve, no cuando se refresca un día. */
  readonly primera = linkedSignal<{ clave: string; n: number }, number>({
    source: () => ({ clave: [this.vista(), this.filtro(), this.suc(), this.q(), this.data()?.periodo.from, this.data()?.periodo.to].join('|'), n: this.visibles().length }),
    computation: mismaPagina,
  });
  readonly filtrado = computed(() => this.visibles().length !== this.todas().length);
  /** Va junto al título de la lista, que ya dice de qué: «Por timbrar, 2 de 9». */
  readonly cuenta = computed(() => {
    const [v, t] = [this.visibles().length, this.todas().length];
    return v === t ? this.n(t) : `${this.n(v)} de ${this.n(t)}`;
  });
  readonly periodoTexto = computed(() => {
    const p = this.data()?.periodo;
    return p ? (p.from === p.to ? `del ${dmy(p.from)}` : `del ${dmy(p.from)} al ${dmy(p.to)}`) : '';
  });

  readonly vistas = computed<SegOption[]>(() => [
    { label: this.data() ? `Por timbrar (${this.n(this.pend().length)})` : 'Por timbrar', value: 'pend' },
    { label: 'Timbradas', value: 'hist' },
  ]);
  /** Las del alcance que venden de contado (el CEDIS no). */
  private readonly misSucursales = computed(() => {
    const a = this.data()?.alcance;
    return !a ? [] : SUCURSALES_POS.filter((s) => a.todas || a.sucursales.some((x) => x.codigo === s.codigo));
  });
  readonly opcionesSucursal = computed<{ label: string; value: string }[]>(() => [{ label: 'Todas', value: '' }, ...this.misSucursales().map((s) => ({ label: s.nombre, value: s.codigo }))]);
  readonly vacio = computed<{ titulo: string; pista: string }>(() => {
    if (!this.data() || this.misSucursales().length) return { titulo: 'Sin venta de contado en estos días', pista: this.periodoTexto() };
    return this.data()?.alcance.sucursales.length ? { titulo: 'Tu sucursal no vende de contado', pista: 'La factura global es de las sucursales con caja.' }
      : { titulo: 'Tu ficha no tiene una sucursal asignada', pista: 'Pide que te la asignen en Administración › Personas.' };
  });

  readonly kpis = computed<MetricStripItem[]>(() => {
    const pend = this.pend();
    const hist = this.hist();
    const ver = (rotulo: string, valor: number, cuales: string) => `${rotulo}: ${this.n(valor)}. Ver ${cuales}`;
    if (this.vista() === 'pend') {
      const listas = pend.filter((r) => pasaFiltro(r, 'por_timbrar'));
      const esperan = pend.filter((r) => pasaFiltro(r, 'falta_corte'));
      const dudas = pend.filter((r) => pasaFiltro(r, 'por_confirmar'));
      const abiertas = pend.filter((r) => pasaFiltro(r, 'semana_abierta'));
      return [
        ...(dudas.length ? [{ label: 'Por confirmar', value: dudas.length, format: 'number' as const, tone: 'warn' as const, drill: 'por_confirmar', drillLabel: ver('Por confirmar', dudas.length, 'sólo ésas'), sub: [...new Set(dudas.map((r) => r.nombre))].join(', ') }] : []),
        { label: 'Listas para timbrar', value: listas.length, format: 'number', drill: 'por_timbrar', drillLabel: ver('Listas para timbrar', listas.length, 'sólo ésas'), sub: `${money(sumaImportes(listas, (r) => r.total))} con impuestos` },
        { label: 'Falta un corte', value: esperan.length, format: 'number', drill: 'falta_corte', drillLabel: ver('Falta un corte', esperan.length, 'sólo ésas'), sub: [...new Set(esperan.map((r) => r.nombre))].join(', ') || 'ninguna' },
        ...(abiertas.length ? [{ label: 'Semana abierta', value: abiertas.length, format: 'number' as const, drill: 'semana_abierta', drillLabel: ver('Semana abierta', abiertas.length, 'sólo ésas'), sub: [...new Set(abiertas.map((r) => r.nombre))].join(', ') }] : []),
      ];
    }
    const t = totales(hist);
    const cuadran = hist.filter((r) => pasaFiltro(r, 'cuadra')).length;
    const otras = hist.filter((r) => pasaFiltro(r, 'revisar')).length;
    return [
      { label: 'Cuadran', value: cuadran, format: 'number', drill: 'cuadra', drillLabel: ver('Cuadran', cuadran, 'sólo ésas'), sub: `de ${plural(hist.length, 'timbrada', 'timbradas')}` },
      { label: 'Tickets de más', value: t.de_mas, format: 'number', tone: t.de_mas ? 'bad' : 'default', drill: 'de_mas', drillLabel: ver('Tickets de más', t.de_mas, 'las facturas que los tienen'), sub: `${money(sumaImportes(hist, (r) => r.dia.de_mas.importe))} con impuestos, facturados dos veces` },
      { label: 'Tickets de menos', value: t.de_menos, format: 'number', tone: t.de_menos ? 'bad' : 'default', drill: 'de_menos', drillLabel: ver('Tickets de menos', t.de_menos, 'las facturas que los tienen'), sub: `${money(sumaImportes(hist, (r) => r.dia.de_menos.importe))} con impuestos, sin factura` },
      ...(otras ? [{ label: 'Otras por revisar', value: otras, format: 'number' as const, tone: 'warn' as const, drill: 'revisar', drillLabel: ver('Otras por revisar', otras, 'sólo ésas'), sub: 'no suman sus tickets, les falta un corte o están por confirmar' }] : []),
    ];
  });

  // ── El detalle de un día ──────────────────────────────────────────────────────────────────────────────────────
  readonly abre = signal<{ sucursal: string; fecha: string } | null>(null);
  readonly det = signal<DiaFacturaGlobalDetalleDto | null>(null);
  readonly detLoading = signal(false);
  readonly detErr = signal<string | null>(null);
  readonly grupo = signal<Grupo>('deben');
  readonly tq = signal('');
  readonly cfdi = signal<string | null>(null);
  readonly exportando = signal(false);
  /** `[CSU.GL.5]` `«uuid»|pdf` o `«uuid»|xml` mientras se baja: un segundo clic no pide otra. */
  readonly bajando = signal<string | null>(null);

  /** `[CSU.GL.5]` El XML de una global con la llave de la pestaña (D8), no con la del almacén de CFDI. */
  urlXml(uuid: string): string {
    return `${this.url}/${encodeURIComponent(uuid)}/xml`;
  }

  /** `[CSU.GL.5]` R5a — La factura impresa (el PDF se arma aquí, de su XML) o su XML, con el nombre de su serie y folio. */
  bajar(uuid: string, que: 'pdf' | 'xml'): void {
    if (this.bajando()) return;
    this.bajando.set(`${uuid}|${que}`);
    // Como archivo, no como texto: leído como texto, el navegador le quita la marca BOM y el XML bajado ya no sería el guardado.
    this.http.get(this.urlXml(uuid), { responseType: 'blob' }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: async (archivo) => {
        try {
          const xml = await textoDe(archivo);
          if (que === 'pdf') {
            const { pdfFacturaGlobal } = await import('../factura-global-pdf');
            if (!(await pdfFacturaGlobal(xml))) this.toast.add({ severity: 'error', summary: 'No se armó el PDF', detail: 'El XML guardado no es una factura timbrada.' });
          } else {
            const c = leerCfdiXml(xml);
            descargarArchivo(archivo, c?.serie && c.folio ? `${c.serie}-${c.folio}.xml` : `${uuid}.xml`);
          }
        } catch {
          this.toast.add({ severity: 'error', summary: que === 'pdf' ? 'No se armó el PDF' : 'No se bajó el XML', detail: 'Vuelve a intentarlo.' });
        } finally {
          this.bajando.set(null);
        }
      },
      error: async (e: HttpErrorResponse) => {
        this.bajando.set(null);
        // Pedido como archivo, el cuerpo del error llega como archivo: se lee su JSON para que hable el servidor.
        let error: unknown = e.error;
        if (error instanceof Blob) error = await textoDe(error).catch(() => null);
        if (typeof error === 'string') { try { error = JSON.parse(error); } catch { /* se queda como texto */ } }
        this.toast.add({ severity: 'error', summary: 'No se bajó la factura', detail: motivoHttp({ status: e.status, error: error as never }, 'bajar la factura') });
      },
    });
  }

  readonly abierto = computed(() => {
    const a = this.abre();
    return a ? this.visibles().find((r) => cubre(r.dia, a)) ?? null : null;
  });
  /** `[CSU.GL.6.3]` El renglón abierto: el leído, o el de la lista mientras llega. En una semana, su fecha es la de la lista, no la de la liga. */
  private readonly elDia = computed<DiaFacturaGlobalDto | null>(() => {
    const a = this.abre();
    return a ? this.det()?.dia ?? this.data()?.dias.find((d) => cubre(d, a)) ?? null : null;
  });
  readonly tituloPanel = computed(() => SUCURSALES_POS.find((s) => s.codigo === this.abre()?.sucursal)?.nombre ?? '');
  readonly subtituloPanel = computed(() => { const a = this.abre(); return a ? conMayuscula(ventaDe(this.elDia() ?? a)) : null; });
  readonly granTotal = computed(() => {
    const d = this.det()?.dia;
    if (!d) return '';
    const t = d.globales.length ? totalGlobales(d.globales) : d.deben.importe;
    return t === null ? 'Sin dato' : money(t);
  });
  readonly pedido = computed(() => { const a = this.elDia() ?? this.abre(); return a ? this.porDia().get(idDe(a)) : undefined; });
  readonly accion = computed(() => {
    const dia = this.det()?.dia;
    return dia ? accionDe({ dia, pedido: this.pedido(), pedidos: this.pedidos(), permiso: this.puedeTimbrar(), ahora: this.ahora() }) : null;
  });
  readonly sigue = computed(() => { const d = this.det(); return d ? queSigue(d, this.accion()) : null; });
  readonly nota = computed(() => notaDelPedido(this.pedido(), this.accion(), this.ahora()));
  pedidaPor(folio: string): string | null { return pedidaDesdeAqui(this.pedido(), folio); }
  readonly conPie = computed(() => this.puedeTimbrar() && ['timbrar', 'timbrando', 'por_confirmar', 'recien'].includes(this.accion() ?? ''));
  /** La siguiente que se puede timbrar desde aquí, en el orden de la lista. */
  readonly siguiente = computed<Renglon | null>(() => this.pend().find((r) => accionDe({
    dia: r.dia, pedido: this.porDia().get(r.id), pedidos: this.pedidos(), permiso: this.puedeTimbrar(), ahora: this.ahora(),
  }) === 'timbrar' && r.id !== idDe(this.elDia() ?? this.abre() ?? { sucursal: '', fecha: '' })) ?? null);
  readonly opcionesGrupo = computed<SegOption[]>(() => {
    const d = this.det();
    return d ? gruposDelDia(d).map((g) => ({ label: `${g.titulo} (${this.n(g.n)})`, value: g.grupo })) : [];
  });
  readonly delGrupo = computed<RenglonTicket[]>(() => ticketsDelGrupo(this.det()?.tickets ?? [], this.grupo()));
  readonly ticketsVisibles = computed(() => filtrarPorBusqueda(this.delGrupo(), this.tq(), camposDelTicket));
  readonly totalTickets = computed(() => sumaImportes(this.ticketsVisibles(), (t) => t.importe));
  /** Lo que debe entrar (o ya entró) no necesita motivo: la columna sólo va en los grupos que piden una explicación. */
  readonly conMotivo = computed(() => ['mas', 'menos', 'fuera'].includes(this.grupo()));
  /** `[CSU.GL.6.3]` El panel es de una semana: los tickets dicen su día. */
  readonly semanal = computed(() => !!this.det()?.dia?.semana);
  readonly primerTicket = linkedSignal<{ clave: string; n: number }, number>({
    source: () => ({ clave: [this.abre()?.sucursal, this.abre()?.fecha, this.grupo(), this.tq()].join('|'), n: this.ticketsVisibles().length }),
    computation: mismaPagina,
  });
  deCuantos(d: DiaFacturaGlobalDto): string {
    const cerrado = d.estado === 'falta_corte' || (d.estado === 'semana_abierta' && d.esperan.tickets > 0);
    if (!d.globales.length) return `, ${plural(d.deben.tickets, 'ticket', 'tickets')} de contado${cerrado ? ' con su corte cerrado' : ''}`;
    return d.tomados.tickets ? `, ${plural(d.tomados.tickets, 'ticket', 'tickets')} de contado de ${d.semana ? 'esta semana' : 'este día'}` : '';
  }

  /** La dirección sigue a la pantalla sólo después de leer la que llegó: se comparte y vuelve al mismo lugar (T.5). */
  private urlLista = false;
  readonly sincronizaUrl = effect(() => {
    const [vista, filtro, suc, q, rango, abre] = [this.vista(), this.filtro(), this.suc(), this.q(), this.rango(), this.abre()];
    if (!this.urlLista || !this.location) return;
    const p = new URLSearchParams();
    if (vista === 'hist') p.set('vista', 'hist');
    if (filtro) p.set('filtro', filtro);
    if (suc) p.set('sucursal', suc);
    if (q) p.set('q', q);
    if (rango) { p.set('desde', rango.from); p.set('hasta', rango.to); }
    if (abre) { p.set('abre', abre.sucursal); p.set('fecha', abre.fecha); }
    this.location.replaceState(this.location.path().split('?')[0], p.toString());
  });

  ngOnInit(): void {
    const qp = this.route?.snapshot.queryParamMap;
    const codigo = (k: string) => SUCURSALES_POS.find((s) => s.codigo === qp?.get(k))?.codigo ?? '';
    if (qp?.get('vista') === 'hist') this.vista.set('hist');
    const f = qp?.get('filtro') as Filtro | null;
    if (f && FILTROS[this.vista()].includes(f)) this.filtro.set(f);
    this.suc.set(codigo('sucursal'));
    this.q.set(qp?.get('q') ?? '');
    const [desde, hasta] = [fechaDeIso(qp?.get('desde') ?? null), fechaDeIso(qp?.get('hasta') ?? null)];
    if (desde && hasta && desde <= hasta && hasta <= this.ayer) this.rango.set({ from: isoDeFecha(desde), to: isoDeFecha(hasta) });
    this.cargar();
    const fecha = fechaDeIso(qp?.get('fecha') ?? null);
    if (codigo('abre') && fecha && fecha <= this.ayer) { this.abre.set({ sucursal: codigo('abre'), fecha: isoDeFecha(fecha) }); this.cargarDetalle(); }
    this.urlLista = true;
  }

  private params(): Record<string, string> { const r = this.rango(); return r ? { from: r.from, to: r.to } : {}; }

  private pedirPedidos() { return this.http.get<PedidosFacturaGlobalDto>(`${this.url}/pedidos`, { params: this.params() }); }
  cargarPedidos(): void {
    this.subPed?.unsubscribe();
    this.pedidosErr.set(false);
    this.subPed = this.pedirPedidos().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (p) => this.alLeerPedidos(p),
      // Sin saberlo no se ofrece nada: ni el botón ni «tímbrala en Kepler».
      error: () => { this.pedidos.set(null); this.pedidosErr.set(true); },
    });
  }
  /** Guarda lo leído y avisa de lo que terminó desde la última vez. */
  private alLeerPedidos(p: PedidosFacturaGlobalDto): void {
    const antes = this.porDia();
    this.ahora.set(Date.now());
    this.pedidos.set(p);
    const terminaron = p.pedidos.filter((x) => { const y = antes.get(idDe(x)); return !!y && y.id === x.id && enCurso(y) && !enCurso(x) && x.estado !== 'descartado'; });
    for (const x of terminaron) {
      const donde = `${SUCURSALES_POS.find((s) => s.codigo === x.sucursal)?.nombre ?? ''}, ${x.desde ? `semana del ${dmy(x.desde)} al ${dmy(x.fecha)}` : `venta del ${dmy(x.fecha)}`}`;
      if (x.estado === 'escrito') this.toast.add({ severity: 'success', summary: `Global ${x.folio} timbrada`, detail: donde, life: 9000 });
      else this.toast.add({ severity: 'warn', summary: x.estado === 'en_duda' ? 'Global por confirmar' : 'No se timbró la global', detail: `${donde}. ${x.nota ?? ''}`, life: 12_000 });
    }
    if (terminaron.length) { this.cargarLista(); if (this.abre()) this.cargarDetalle(); }
  }
  alCambiar(c: { dia: boolean }): void { this.cargarPedidos(); if (c.dia) { this.cargarLista(); this.cargarDetalle(); } }

  cargar(): void { this.cargarPedidos(); this.cargarLista(); }
  private cargarLista(): void {
    this.sub?.unsubscribe();
    this.loading.set(true);
    this.err.set(null);
    this.sub = this.http.get<FacturaGlobalDto>(this.url, { params: this.params() }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => {
        this.data.set(d); this.leidoEn.set(new Date()); this.loading.set(false);
        // Una dirección con una sucursal que no es de quien la abre: se ignora, o la lista saldría vacía sin decir por qué.
        if (!this.misSucursales().some((s) => s.codigo === this.suc())) this.suc.set('');
        this.rangoSel.set([fechaDeIso(d.periodo.from), fechaDeIso(d.periodo.to)].filter((x): x is Date => !!x));
      },
      error: (e) => { this.err.set(motivoHttp(e, 'leer las facturas globales')); this.loading.set(false); },
    });
  }
  recargar(): void { this.cargar(); if (this.abre()) this.cargarDetalle(); }

  /** Se pide al elegir el segundo día; con uno solo, al cerrar, es ese día. */
  cambiarRango(r: Date[] | null): void {
    this.avisoRango.set('');
    if (!r?.[0]) return;
    this.rangoSel.set(r);
    if (r[1]) this.pedirRango(r[0], r[1]);
  }
  alCerrarRango(): void { const r = this.rangoSel(); if (r?.[0] && !r[1]) this.pedirRango(r[0], r[0]); }
  private pedirRango(a: Date, b: Date): void {
    if (Math.round((b.getTime() - a.getTime()) / 86_400_000) >= DIAS_MAXIMOS) { this.avisoRango.set(`Escoge ${DIAS_MAXIMOS} días o menos.`); return; }
    const r = { from: isoDeFecha(a), to: isoDeFecha(b) };
    const p = this.data()?.periodo;
    if (p?.from === r.from && p.to === r.to) return;
    this.rango.set(r);
    this.data.set(null);
    this.pedidos.set(null);
    this.cargar();
  }

  ponerVista(v: Vista): void { this.vista.set(v); this.filtro.set(''); this.q.set(''); }
  drill(clave: string | null): void { const f = (clave ?? '') as Filtro; this.filtro.set(this.filtro() === f ? '' : f); }
  /** El botón desaparece al usarlo: el foco pasa al título de la lista. */
  verTodas(): void { this.filtro.set(''); this.q.set(''); this.titulo()?.nativeElement.focus(); }

  abrir(r: Renglon | null | undefined): void {
    if (!r) return;
    this.det.set(null);
    this.abre.set({ sucursal: r.sucursal, fecha: r.fecha });
    this.cargarDetalle();
  }
  cerrar(): void { this.subDet?.unsubscribe(); this.abre.set(null); this.det.set(null); this.detErr.set(null); }

  cargarDetalle(): void {
    const a = this.abre();
    if (!a) return;
    this.subDet?.unsubscribe();
    this.detLoading.set(true);
    this.detErr.set(null);
    this.subDet = this.http.get<DiaFacturaGlobalDetalleDto>(`${this.url}/dia`, { params: { ...a } }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => {
        // Al volver a leer el mismo día, se queda en el grupo que se estaba viendo si todavía tiene algo.
        const grupos = gruposDelDia(d).map((g) => g.grupo);
        if (!this.det() || !grupos.includes(this.grupo())) { this.grupo.set(grupos[0] ?? 'deben'); this.tq.set(''); this.cfdi.set(null); }
        this.det.set(d); this.detLoading.set(false);
        // Lo recién leído manda: si mientras tanto la timbraron, la lista lo dice igual que el panel.
        const dia = d.dia;
        if (dia) this.data.update((x) => (x ? { ...x, dias: x.dias.map((y) => (idDe(y) === idDe(dia) ? dia : y)) } : x));
      },
      error: (e) => { this.detErr.set(motivoHttp(e, 'leer el día')); this.detLoading.set(false); },
    });
  }
  ponerGrupo(g: Grupo): void { this.grupo.set(g); this.tq.set(''); }
  /** Esc con algo escrito borra la búsqueda y deja el panel abierto. */
  limpiarTq(e: Event): void { if (!this.tq()) return; e.stopPropagation(); e.preventDefault(); this.tq.set(''); }

  timbradaEl(r: Renglon): string { const p = r.etapa === 'recien' ? this.porDia().get(r.id) : undefined; return p ? this.capturada(p) : this.cuando(r.dia.globales); }
  cuando(gs: readonly GlobalKeplerDto[]): string {
    const g = [...gs].sort((a, b) => `${a.capturada} ${a.hora}`.localeCompare(`${b.capturada} ${b.hora}`)).at(-1);
    return g?.capturada ? `${dmy(g.capturada)}${g.hora ? ` ${g.hora}` : ''}` : 'Sin dato';
  }

  async exportarLista(): Promise<void> {
    const p = this.data()?.periodo;
    if (!p || this.exportando()) return;
    this.exportando.set(true);
    const pend = this.vista() === 'pend';
    // Una global que tomó tickets de dos días sale en dos renglones: sumarla aquí la contaría dos veces.
    const folios = this.visibles().flatMap((r) => r.dia.globales.map((g) => `${r.sucursal}|${g.folio}`));
    const sumaFacturas = new Set(folios).size === folios.length;
    try {
      await exportXlsx(`factura-global-${pend ? 'por-timbrar' : 'timbradas'}-${p.from}-${p.to}`, [{
        name: pend ? 'Por timbrar' : 'Timbradas',
        title: `Factura global de contado, ${pend ? 'por timbrar' : 'timbradas'} ${this.periodoTexto()} · ${universo({ suc: this.suc(), filtro: this.filtro(), q: pend ? '' : this.q(), visibles: this.visibles().length, todas: this.todas().length })}`,
        rows: this.visibles(),
        cols: [
          { header: 'Sucursal', get: (r: Renglon) => r.nombre },
          // `[CSU.GL.6.3]` Con una semana en la lista, cada renglón dice de qué día a qué día: el de un día, el mismo dos veces.
          ...(this.visibles().some((r) => r.dia.semana) ? [
            { header: 'Venta desde', get: (r: Renglon) => r.dia.semana?.desde ?? r.fecha, type: 'date' as const },
            { header: 'Venta hasta', get: (r: Renglon) => r.fecha, type: 'date' as const },
          ] : [{ header: 'Día de venta', get: (r: Renglon) => r.fecha, type: 'date' as const }]),
          { header: 'Estado', get: (r: Renglon) => estadoEnPalabras(r) },
          { header: 'Cortes cerrados', get: (r: Renglon) => `${r.dia.cortes.cerrados} de ${r.dia.cortes.total}` },
          { header: 'Factura', get: (r: Renglon) => r.folios },
          { header: 'Total de la factura con impuestos', get: (r: Renglon) => (r.folios ? r.total : null), type: 'money', total: sumaFacturas },
          { header: 'Vendido con impuestos', get: (r: Renglon) => r.dia.vendidos.importe, type: 'money', total: true },
          { header: 'Deben entrar (tickets)', get: (r: Renglon) => r.dia.deben.tickets, type: 'int', total: true },
          { header: 'Deben entrar con impuestos', get: (r: Renglon) => r.dia.deben.importe, type: 'money', total: true },
          { header: 'Esperan su corte (tickets)', get: (r: Renglon) => r.dia.esperan.tickets, type: 'int', total: true },
          { header: 'Esperan su corte con impuestos', get: (r: Renglon) => r.dia.esperan.importe, type: 'money', total: true },
          { header: 'Ya con factura (tickets)', get: (r: Renglon) => r.dia.fuera.tickets, type: 'int', total: true },
          { header: 'Ya con factura con impuestos', get: (r: Renglon) => r.dia.fuera.importe, type: 'money', total: true },
          { header: 'Entraron (tickets)', get: (r: Renglon) => r.dia.tomados.tickets, type: 'int', total: true },
          { header: 'Entraron con impuestos', get: (r: Renglon) => r.dia.tomados.importe, type: 'money', total: true },
          { header: 'De más (tickets)', get: (r: Renglon) => r.dia.de_mas.tickets, type: 'int', total: true },
          { header: 'De más con impuestos', get: (r: Renglon) => r.dia.de_mas.importe, type: 'money', total: true },
          { header: 'De menos (tickets)', get: (r: Renglon) => r.dia.de_menos.tickets, type: 'int', total: true },
          { header: 'De menos con impuestos', get: (r: Renglon) => r.dia.de_menos.importe, type: 'money', total: true },
          { header: 'La factura difiere de sus tickets', get: (r: Renglon) => r.dia.difiere, type: 'money' },
          { header: 'Timbrada', get: (r: Renglon) => (r.folios ? this.timbradaEl(r) : '') },
          { header: 'Folio fiscal', get: (r: Renglon) => (r.etapa === 'recien' ? this.porDia().get(r.id)?.uuid ?? 'Sin dato' : r.dia.globales.map((g) => g.uuid ?? 'Sin dato').join(', ')) },
        ],
      }]);
    } finally {
      this.exportando.set(false);
    }
  }

  async exportarDia(): Promise<void> {
    const a = this.abre();
    const d = this.det();
    if (!a || !d || this.exportando()) return;
    this.exportando.set(true);
    const s = d.dia?.semana;
    try {
      await exportXlsx(`factura-global-${this.tituloPanel()}-${s ? `${s.desde}-${s.hasta}` : a.fecha}`, gruposDelDia(d).map(({ grupo, titulo }) => ({
        name: titulo,
        title: `${titulo} · ${this.tituloPanel()}, ${s ? `semana del ${dmy(s.desde)} al ${dmy(s.hasta)}` : `venta del ${dmy(a.fecha)}`}`,
        rows: ticketsDelGrupo(d.tickets, grupo),
        cols: [
          { header: 'Ticket', get: (t: RenglonTicket) => t.documento },
          ...(s ? [{ header: 'Día de venta', get: (t: RenglonTicket) => t.fecha ?? '', type: 'date' as const }] : []),
          { header: 'Caja', get: (t: RenglonTicket) => t.caja, type: 'int' as const },
          { header: 'Motivo', get: (t: RenglonTicket) => t.motivo },
          { header: 'Documentos', get: (t: RenglonTicket) => t.papeles },
          { header: 'Global', get: (t: RenglonTicket) => t.globales },
          { header: 'Con impuestos', get: (t: RenglonTicket) => t.importe, type: 'money' as const, total: true },
        ],
      })));
    } finally {
      this.exportando.set(false);
    }
  }
}
