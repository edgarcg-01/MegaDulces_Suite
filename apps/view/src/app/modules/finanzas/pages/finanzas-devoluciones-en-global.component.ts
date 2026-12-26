import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, OnInit, afterNextRender, computed, effect, inject, signal, viewChild } from '@angular/core';
import { Location, NgTemplateOutlet } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import type { Subscription } from 'rxjs';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { Table, TableModule } from 'primeng/table';
import { SelectModule } from 'primeng/select';
import { DatePickerModule } from 'primeng/datepicker';
import { TagModule } from 'primeng/tag';
import { InputTextModule } from 'primeng/inputtext';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { ToastModule } from 'primeng/toast';
import { filtrarPorBusqueda } from '@megadulces/ui-web';
import { warehouseName, type EstadoGlobalDeMas, type Freshness, type GlobalDeMasListaDto, type GrupoDeNotasDto, type TasaDeMasDto, type TicketDeMasDto } from '@megadulces/contracts';
import { environment } from '../../../../environments/environment';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { MetricStripComponent, MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { PageTabsComponent } from '../../../shared/components/page-tabs/page-tabs.component';
import { SegmentedComponent, SegOption } from '../../../shared/components/segmented/segmented.component';
import { ContextHelpComponent } from '../../../shared/context-help/context-help.component';
import { exportXlsx } from '../../../shared/export/xlsx-export';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { CORTES_ARQUEOS_TABS } from '../cortes-arqueos-tabs';
import { money, dmy } from './finanzas-format';
import { fechaDeIso, isoDeFecha, mesLargo, plural, sumaImportes } from './tickets-sin-factura.shared';
import {
  ESTADO_DE_LA_VISTA, FILTROS, VISTAS, cifras, documentoLegible, faltaDeLasNotas, foliosFiscales, globalesDe, globalesDelMes, idGlobal, ligaFacturaGlobal, mesesDe, pasaFiltro,
  siguienteDe, sumaTasas, tasaEnPalabras, ticketsDe, ticketsDistintos, type Filtro, type RenglonGlobal, type RenglonMes, type Vista,
} from './devoluciones-en-global.shared';

/** El periodo más largo que acepta el servidor (`DIAS_MAXIMOS_DE_MAS`). */
const DIAS_MAXIMOS = 92;
/** Los comprobantes emitidos llegan a la Suite con un día de atraso: después de dos, la pastilla avisa. */
const COMPROBANTES_ATRASADOS_SEG = 2 * 86_400;
const SIN_MEDIR: Freshness = { data_as_of: null, status: 'unknown', stale: true, age_human: null, inputs: [] };

/** Lo que está abierto en el panel: un mes (sucursal y mes) o una global (sucursal y folio). */
type Abierto = { tipo: 'mes'; sucursal: string; mes: string } | { tipo: 'global'; sucursal: string; folio: string };

/**
 * Compensada no pide nada: va en neutro, con su icono, para que el color no sea el único que lo diga. Las dos que piden revisar
 * van en ámbar, y el CFDI cancelado lleva además su icono para no confundirse con la nota que no alcanza.
 */
const ESTADO: Record<EstadoGlobalDeMas, { texto: string; tono: 'danger' | 'warn' | 'secondary'; icono?: string }> = {
  falta: { texto: 'Falta compensar', tono: 'danger' },
  no_alcanza: { texto: 'La nota no alcanza', tono: 'warn' },
  cfdi_cancelado: { texto: 'CFDI cancelado', tono: 'warn', icono: 'pi pi-ban' },
  compensada: { texto: 'Compensada', tono: 'secondary', icono: 'pi pi-check' },
};
/** Lo que dice cada estado de su lista por mes y de su mes abierto. */
const DEL_ESTADO: Record<EstadoGlobalDeMas, { hint: string; vacio: string; panel: string; subtitulo: string }> = {
  falta: {
    hint: 'Lo que lleva una nota por mes, por sucursal', vacio: 'Nada por compensar en estos días',
    panel: 'Lo que lleva la nota si se hace una por el mes.', subtitulo: 'Globales por compensar',
  },
  no_alcanza: {
    hint: 'Lo que citan notas que no alcanzan, por sucursal', vacio: 'Ninguna global de estos días la citan notas que no alcanzan',
    panel: 'Ya las citan notas que no alcanzan: no van en una nota nueva por todo su importe. Completa o rehaz esas notas en Kepler.',
    subtitulo: 'Globales con notas que no alcanzan',
  },
  cfdi_cancelado: {
    hint: 'Globales con el CFDI cancelado en el SAT, por sucursal', vacio: 'Ninguna global de estos días tiene el CFDI cancelado',
    panel: 'Su CFDI está cancelado en el SAT: una nota no puede citarlas, y no van en la nota del mes. Revísalas en Factura global.',
    subtitulo: 'Globales con el CFDI cancelado',
  },
  compensada: {
    hint: 'Lo que ya compensan sus notas, por sucursal', vacio: 'Ninguna global de estos días está compensada',
    panel: 'Ya las compensan sus notas de crédito.', subtitulo: 'Globales compensadas',
  },
};
const FILTRO_TEXTO: Record<Exclude<Filtro, ''>, string> = {
  repetidos: 'Sólo las que además repitieron tickets',
  sin_uuid: 'Sólo las que no tienen folio fiscal en la Suite',
};
/** Cómo se ordena cada tabla cuando se apila y pierde su encabezado (`.dt-orden`). */
type Orden = { campo: string; texto: string };
const ORDEN_MESES: readonly Orden[] = [
  { campo: 'mes', texto: 'Mes' }, { campo: 'nombre', texto: 'Sucursal' }, { campo: 'globales', texto: 'Globales' }, { campo: 'tickets', texto: 'Tickets' },
  { campo: 'importe', texto: 'Con impuestos' },
];
const ORDEN_GLOBALES: readonly Orden[] = [
  { campo: 'fecha', texto: 'Día' }, { campo: 'folio', texto: 'Global' }, { campo: 'nombre', texto: 'Sucursal' }, { campo: 'tickets', texto: 'Tickets' },
  { campo: 'importe', texto: 'Con impuestos' },
];
const ORDEN_DEL_MES: readonly Orden[] = [{ campo: 'fecha', texto: 'Día' }, { campo: 'folio', texto: 'Global' }, { campo: 'importe', texto: 'Con impuestos' }];
const ORDEN_TICKETS: readonly Orden[] = [{ campo: 'fecha', texto: 'Vendido' }, { campo: 'folio', texto: 'Ticket' }, { campo: 'importe', texto: 'Con impuestos' }];
const ORDEN_TASAS: readonly Orden[] = [
  { campo: 'base', texto: 'Base' }, { campo: 'impuesto_ieps', texto: 'IEPS' }, { campo: 'impuesto_iva', texto: 'IVA' }, { campo: 'total', texto: 'Total' },
];

/**
 * `[NCC.R1]` — **Devoluciones en la global** (`/finanzas/cortes-sucursales/devoluciones-en-global`), pestaña de Cortes y arqueos.
 *
 * Plan: `docs/IMPLEMENTACION/FASES/FASE_NCC_NOTAS_CREDITO_CLIENTES.md` §3 (R1) y D3, firmadas por Edgar el 2026-12-17. Contesta
 * *¿qué global de contado me falta compensar con una nota de crédito, y por cuánto?*: la caja devolvió piezas de un ticket que
 * se había convertido en factura, y esa noche la global volvió a facturarlas. Contabilidad hace la nota en Kepler (una por mes
 * o una por global: lo decide el contador) y la nota cita el folio fiscal de la global; cuando su CFDI llega a la Suite y sus
 * notas alcanzan (las que se citan entre sí se suman), la global pasa sola a «Compensadas»; si no alcanzan, va aparte («La nota
 * no alcanza»), con lo que les falta, y no entra en «Falta compensar» (se compensaría dos veces). La de CFDI cancelado tampoco:
 * ninguna nota puede citarla. Lo que la global además repitió no es devolución: se dice aparte y no entra en el importe. Sólo lee.
 */
@Component({
  selector: 'app-finanzas-devoluciones-en-global',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, NgTemplateOutlet, RouterLink, ButtonModule, TableModule, SelectModule, DatePickerModule, TagModule, InputTextModule, IconFieldModule, InputIconModule,
    SidePeekComponent, MetricStripComponent, LoadStateComponent, FreshnessPillComponent, PageTabsComponent, SegmentedComponent, ContextHelpComponent, ToastModule],
  providers: [MessageService],
  template: `
    <p-toast />
    <div class="surf-page in">
      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <h1>Devoluciones en la global</h1>
          <p class="surf-page-sub">Piezas devueltas que la global de contado volvió a facturar.</p>
        </div>
        <div class="dg-actions">
          @if (data()) { <app-freshness-pill measures="data" label="comprobantes" [since]="data()!.comprobantes_al" [freshness]="data()!.comprobantes_al ? null : sinMedir" [staleAfterSec]="comprobantesAtrasados" /> }
          <app-context-help topic="devoluciones-en-global" />
          <button pButton type="button" class="p-button-sm p-button-outlined dg-tap" [loading]="loading()" (click)="cargar()"><span class="p-button-icon p-button-icon-left pi pi-refresh" aria-hidden="true"></span><span class="p-button-label">Actualizar</span></button>
        </div>
      </header>

      <app-page-tabs [tabs]="apartadoTabs" />

      <div class="dg-filters">
        <div class="dg-field dg-ver"><span class="dg-lbl">Ver</span>
          <app-segmented [options]="vistas()" [value]="vista()" (valueChange)="ponerVista($any($event))" ariaLabel="Qué globales ver" /></div>
        @if (opcionesSucursal().length > 2) {
          <div class="dg-field dg-campo-suc"><label for="dg-suc">Sucursal</label>
            <p-select inputId="dg-suc" [options]="opcionesSucursal()" optionLabel="label" optionValue="value" [ngModel]="suc()" (onChange)="suc.set($event.value ?? '')" appendTo="body" class="dg-sel" /></div>
        }
        <div class="dg-field dg-campo-rango"><label for="dg-rango">Día de la global</label>
          <p-datepicker inputId="dg-rango" selectionMode="range" [ngModel]="rangoSel()" (ngModelChange)="cambiarRango($event)" (onClose)="alCerrarRango()" [maxDate]="hoyFecha"
                        dateFormat="dd/mm/y" [readonlyInput]="true" [showIcon]="true" appendTo="body" class="dg-sel dg-rango" [attr.aria-describedby]="avisoRango() ? 'dg-rango-av' : null" />
          @if (avisoRango()) { <span id="dg-rango-av" class="dg-mal" role="alert">{{ avisoRango() }}</span> }</div>
      </div>

      <app-load-state [loading]="loading() && !data()" [error]="err()" [isEmpty]="!!data() && !data()!.globales.length" emptyIcon="pi-check-circle"
                      [emptyTitle]="vacio().titulo" [emptyHint]="vacio().pista" (retry)="cargar()">
        @if (data()) {
          <app-metric-strip [items]="kpis()" [instant]="true" ariaLabel="Resumen de las devoluciones en la global" [selected]="filtro() || (vista() === 'corta' || vista() === 'canc' ? vista() : null)" (drill)="drill($event)" />

          <section class="dg-block dt-scope" aria-labelledby="dg-hm">
            <div class="dg-bh"><h2 id="dg-hm">Por mes</h2>
              <span class="dg-hint">{{ delEstado().hint }} · {{ periodoTexto() }}</span></div>
            @if (!meses().length) {
              <div class="dg-empty">@if (vacioMes().visto) { <i class="pi pi-check-circle" aria-hidden="true"></i> }<span>{{ vacioMes().texto }}</span></div>
            } @else {
              <ng-container *ngTemplateOutlet="barraOrden; context: { $implicit: tablaMeses, ops: ordenMeses, que: 'los meses' }" />
              <p-table #tablaMeses [value]="meses()" size="small" class="surf-table surf-table--sticky dt-stack" [rowHover]="true" dataKey="id" selectionMode="single" [selection]="mesAbierto()" (selectionChange)="abrirMes($event)">
                <ng-template #header><tr class="dg-thr">
                  <th scope="col" pSortableColumn="mes">Mes de la global <p-sort-icon field="mes" /></th>
                  <th scope="col" pSortableColumn="nombre">Sucursal <p-sort-icon field="nombre" /></th>
                  <th scope="col" class="ta-r comm-num" pSortableColumn="globales">Globales <p-sort-icon field="globales" /></th>
                  <th scope="col" class="ta-r comm-num" pSortableColumn="tickets">Tickets <p-sort-icon field="tickets" /></th>
                  <th scope="col" class="ta-r comm-num" pSortableColumn="importe">Con impuestos <p-sort-icon field="importe" /></th>
                </tr></ng-template>
                <ng-template #body let-m>
                  <tr [pSelectableRow]="m" [attr.aria-label]="'Abrir ' + m.nombre + ', ' + m.mes_largo">
                    <td role="cell" data-label="Mes de la global"><span class="dg-strong">{{ m.mes_largo }}</span></td>
                    <td role="cell" data-label="Sucursal">{{ m.nombre }}</td>
                    <td role="cell" class="ta-r num" data-label="Globales">{{ n(m.globales) }}</td>
                    <td role="cell" class="ta-r num" data-label="Tickets">{{ n(m.tickets) }}</td>
                    <td role="cell" class="ta-r num" data-label="Con impuestos"><span class="dg-strong">{{ money(m.importe) }}</span></td>
                  </tr>
                </ng-template>
                <ng-template #footer><tr class="dg-total">
                  <td role="cell" colspan="2"><span class="dg-strong">Total</span></td>
                  <td role="cell" class="ta-r num" data-label="Globales">{{ n(sumaMeses().globales) }}</td>
                  <td role="cell" class="ta-r num" data-label="Tickets">{{ n(sumaMeses().tickets) }}</td>
                  <td role="cell" class="ta-r num" data-label="Con impuestos"><span class="dg-strong">{{ money(sumaMeses().importe) }}</span></td>
                </tr></ng-template>
              </p-table>
              <!-- Apilada, dense-table.css esconde el pie: los mismos totales van en su tira (.dt-totales, sólo existe apilada). -->
              <div class="dt-totales" role="group" aria-label="Totales por mes"><p>Total</p><dl>
                <div><dt>Globales</dt><dd>{{ n(sumaMeses().globales) }}</dd></div>
                <div><dt>Tickets</dt><dd>{{ n(sumaMeses().tickets) }}</dd></div>
                <div><dt>Con impuestos</dt><dd><strong>{{ money(sumaMeses().importe) }}</strong></dd></div>
              </dl></div>
            }
          </section>

          <section class="dg-block dt-scope" aria-labelledby="dg-hg">
            <div class="dg-bh"><h2 id="dg-hg" #titulo tabindex="-1">Globales</h2>
              <span class="dg-hint">{{ cuenta() }}@if (filtro()) { · {{ filtroTexto() }} }@if (q() || filtro()) { · <button type="button" class="dg-link" (click)="verTodas()">Ver todas</button> }</span>
              <span class="sr-only" aria-live="polite">{{ anuncio() }}</span>
              <p-iconfield class="dg-buscar">
                <p-inputicon><i class="pi pi-search" aria-hidden="true"></i></p-inputicon>
                <input pInputText id="dg-q" type="search" class="dg-q" autocomplete="off" enterkeyhint="search" [ngModel]="q()" (ngModelChange)="q.set($event)" (keydown.escape)="q.set('')"
                       placeholder="Global, ticket, factura, nota o folio fiscal" aria-label="Buscar una global por su folio, el de un ticket, su factura o su devolución, el de una nota o su folio fiscal" />
              </p-iconfield>
              @if (globales().length) {
                <button pButton type="button" class="p-button-sm p-button-outlined dg-tap" [loading]="exportando()" (click)="exportar()"><span class="p-button-icon p-button-icon-left pi pi-file-excel" aria-hidden="true"></span><span class="p-button-label">Descargar Excel</span></button>
              }</div>
            @if (!visibles().length) {
              <div class="dg-empty">@if (q() || filtro()) { <i class="pi pi-filter-slash" aria-hidden="true"></i><span>Ninguna con {{ q() ? '«' + q() + '»' : 'ese filtro' }}.</span> } @else { <span>Ninguna en estos días</span> }</div>
            } @else {
              <!-- Sin orden escogido, la lista viene como la manda el servidor: sucursal, día y folio. -->
              <ng-container *ngTemplateOutlet="barraOrden; context: { $implicit: tablaGlobales, ops: ordenGlobales, que: 'las globales' }" />
              <p-table #tablaGlobales [value]="visibles()" size="small" class="surf-table surf-table--sticky dt-stack" [rowHover]="true" dataKey="id" selectionMode="single" [selection]="globalAbierta()" (selectionChange)="abrirGlobal($event)"
                       [paginator]="visibles().length > 50" [rows]="50" [pageLinks]="3" [showCurrentPageReport]="true" currentPageReportTemplate="{first}–{last} de {totalRecords}">
                <ng-template #header><tr class="dg-thr">
                  <th scope="col" pSortableColumn="folio">Global <p-sort-icon field="folio" /></th>
                  <th scope="col" pSortableColumn="nombre">Sucursal <p-sort-icon field="nombre" /></th>
                  <th scope="col" pSortableColumn="fecha">Día de la global <p-sort-icon field="fecha" /></th>
                  <th scope="col" class="ta-r comm-num" pSortableColumn="tickets">Tickets <p-sort-icon field="tickets" /></th>
                  <th scope="col" class="ta-r comm-num" pSortableColumn="importe">Con impuestos <p-sort-icon field="importe" /></th>
                  @if (conNotas()) { <th scope="col" class="dg-sep">Notas que la citan</th> }
                </tr></ng-template>
                <ng-template #body let-g>
                  <tr [pSelectableRow]="g" [attr.aria-label]="'Abrir la global ' + g.folio + ' de ' + g.nombre">
                    <td role="cell" data-label="Global"><div class="dg-celda"><span class="dg-mono dg-strong">{{ g.folio }}</span>
                      @if (!g.uuid) { <span class="dg-sub">{{ sinFolio(g) }}</span> }
                      @if (g.con_repetido) { <span class="dg-sub">Además repitió {{ money(g.repetido) }}: va aparte</span> }</div></td>
                    <td role="cell" data-label="Sucursal">{{ g.nombre }}</td>
                    <td role="cell" class="num" data-label="Día de la global">{{ dmy(g.fecha) }}</td>
                    <td role="cell" class="ta-r num" data-label="Tickets">{{ n(g.tickets) }}</td>
                    <td role="cell" class="ta-r num" data-label="Con impuestos"><span class="dg-strong">{{ money(g.importe) }}</span></td>
                    @if (conNotas()) {
                      <td role="cell" class="dg-sep" data-label="Notas que la citan"><div class="dg-celda">@for (x of g.notas; track x.uuid) { <span class="dg-mono">{{ x.serie }}-{{ x.folio }}</span> }
                        @if (g.grupo?.falta) { <span class="dg-sub">{{ faltaDelGrupo(g.grupo) }}</span> }</div></td>
                    }
                  </tr>
                </ng-template>
                <ng-template #footer><tr class="dg-total">
                  <td role="cell" colspan="3"><span class="dg-strong">Total</span> <span class="dg-sub">{{ plural(visibles().length, 'global', 'globales') }}</span></td>
                  <td role="cell" class="ta-r num" data-label="Tickets">{{ n(sumaGlobales().tickets) }}</td>
                  <td role="cell" class="ta-r num" data-label="Con impuestos"><span class="dg-strong">{{ money(sumaGlobales().importe) }}</span>
                    @if (sumaGlobales().repetido) { <span class="dg-sub">además repitieron {{ money(sumaGlobales().repetido) }}, aparte</span> }</td>
                  @if (conNotas()) { <td role="cell" class="dg-sep" data-label="Notas que la citan">@if (sumaGlobales().falta.importe) { <span class="dg-strong">{{ faltaDeLaLista() }}</span> }</td> }
                </tr></ng-template>
              </p-table>
              <div class="dt-totales" role="group" aria-label="Totales de las globales que se ven"><p>Total</p><dl>
                <div><dt>Globales</dt><dd>{{ n(visibles().length) }}</dd></div>
                <div><dt>Tickets</dt><dd>{{ n(sumaGlobales().tickets) }}</dd></div>
                <div><dt>Con impuestos</dt><dd><strong>{{ money(sumaGlobales().importe) }}</strong></dd></div>
                @if (sumaGlobales().repetido) { <div><dt>Además repitieron, aparte</dt><dd>{{ money(sumaGlobales().repetido) }}</dd></div> }
                @if (sumaGlobales().falta.importe) { <div><dt>Les falta a sus notas</dt><dd><strong>{{ money(sumaGlobales().falta.importe) }}</strong></dd></div> }
              </dl></div>
            }
          </section>
        }
      </app-load-state>

      <app-side-peek [open]="!!abierto()" (openChange)="$event ? null : cerrar()" [width]="720" [title]="tituloPanel()" [subtitle]="subtituloPanel()">
        @if (mesAbierto(); as m) {
          <div class="dg-panel dt-scope">
            <p class="dg-cifra" #cifra tabindex="-1"><span class="dg-grande">{{ money(m.importe) }}</span>
              <span>con impuestos, {{ plural(m.globales, 'global', 'globales') }} y {{ plural(m.tickets, 'ticket', 'tickets') }}</span>
              <span class="dg-hint">{{ delEstadoDe(m.estado).panel }}</span></p>
            @if (m.estado === 'falta' || m.estado === 'no_alcanza') {
              @if (foliosDelMes(); as f) {
                <div class="dg-folios">
                  @if (f.n) {
                    <button pButton type="button" class="p-button-sm p-button-outlined dg-tap" (click)="copiarFolios(f.texto, f.n)"><span class="p-button-icon p-button-icon-left pi pi-copy" aria-hidden="true"></span><span class="p-button-label">Copiar folios fiscales ({{ n(f.n) }})</span></button>
                  }
                  @if (f.sinLlegar) { <span class="dg-hint">{{ plural(f.sinLlegar, 'global no tiene', 'globales no tienen') }} su folio fiscal en la Suite: tómalo de Kepler.</span> }
                </div>
              }
            }
            <h3 class="dg-h3">Por tasa</h3>
            <ng-container *ngTemplateOutlet="tasas; context: { $implicit: m.por_tasa, importe: m.importe, estado: m.estado }" />
            <h3 class="dg-h3">Sus globales</h3>
            <ng-container *ngTemplateOutlet="barraOrden; context: { $implicit: tablaDelMes, ops: ordenDelMes, que: 'sus globales' }" />
            <p-table #tablaDelMes [value]="globalesDelMesAbierto()" size="small" class="surf-table dt-stack" [rowHover]="true" dataKey="id" selectionMode="single" (selectionChange)="abrirGlobal($event, m)">
              <ng-template #header><tr class="dg-thr">
                <th scope="col" pSortableColumn="folio">Global <p-sort-icon field="folio" /></th>
                <th scope="col" pSortableColumn="fecha">Día <p-sort-icon field="fecha" /></th>
                <th scope="col">Folio fiscal</th>
                <th scope="col" class="ta-r comm-num" pSortableColumn="importe">Con impuestos <p-sort-icon field="importe" /></th>
              </tr></ng-template>
              <ng-template #body let-g><tr [pSelectableRow]="g" [attr.aria-label]="'Abrir la global ' + g.folio">
                <td role="cell" data-label="Global"><span class="dg-mono dg-strong">{{ g.folio }}</span></td>
                <td role="cell" class="num" data-label="Día">{{ dmy(g.fecha) }}</td>
                <td role="cell" data-label="Folio fiscal">@if (g.uuid) { <span class="dg-mono dg-uuid">{{ g.uuid }}</span> } @else { <span class="muted">{{ sinFolio(g) }}</span> }</td>
                <td role="cell" class="ta-r num" data-label="Con impuestos">{{ money(g.importe) }}</td>
              </tr></ng-template>
              <ng-template #footer><tr class="dg-total">
                <td role="cell" colspan="3"><span class="dg-strong">Total</span></td>
                <td role="cell" class="ta-r num" data-label="Con impuestos"><span class="dg-strong">{{ money(m.importe) }}</span></td>
              </tr></ng-template>
            </p-table>
            <div class="dt-totales" role="group" aria-label="Total de sus globales"><p>Total</p><dl>
              <div><dt>Con impuestos</dt><dd><strong>{{ money(m.importe) }}</strong></dd></div>
            </dl></div>
          </div>
        } @else if (globalAbierta(); as g) {
          <div class="dg-panel dt-scope">
            @if (desdeMes(); as dm) { <button type="button" class="dg-link dg-volver" (click)="volverAlMes(dm)"><i class="pi pi-arrow-left" aria-hidden="true"></i> {{ mesLargo(dm.mes) }}</button> }
            <p class="dg-cifra" #cifra tabindex="-1"><span class="dg-grande">{{ money(g.importe) }}</span>
              <span>con impuestos, de {{ plural(g.tickets, 'ticket devuelto', 'tickets devueltos') }}</span>
              <span><p-tag [value]="estado(g).texto" [severity]="estado(g).tono" [icon]="estado(g).icono ?? ''" /></span></p>
            <dl class="dg-dl">
              <dt>Global</dt><dd class="dg-mono dg-strong">{{ g.folio }}</dd>
              <dt>Día de la global</dt><dd>{{ dmy(g.fecha) }}</dd>
              <dt>Folio fiscal</dt>
              <dd>@if (g.uuid) { <span class="dg-mono dg-uuid">{{ g.uuid }}</span>
                    <button pButton type="button" class="p-button-sm p-button-text dg-tap" (click)="copiarFolios(g.uuid, 1)"><span class="p-button-icon p-button-icon-left pi pi-copy" aria-hidden="true"></span><span class="p-button-label">Copiar folio fiscal</span></button> }
                  @else if (g.cfdi_cancelado) { <span class="muted">Su CFDI está cancelado en el SAT: la nota no puede citarlo. Revísala en Factura global.</span> }
                  @else { <span class="muted">Sin folio fiscal en la Suite: su CFDI no ha llegado. Tómalo de Kepler.</span> }</dd>
              <dt>Notas que la citan</dt>
              <dd>@for (x of g.notas; track x.uuid) {
                    <span class="dg-celda"><span class="dg-mono">{{ x.serie }}-{{ x.folio }}</span>
                      <span class="dg-sub">{{ dmy(x.fecha) }} · {{ money(x.total) }} el CFDI completo</span>
                      @if (x.cita_fuera) { <span class="dg-sub">Cita además {{ plural(x.cita_fuera, 'comprobante', 'comprobantes') }} que no están en esta lista (otros días u otras facturas): su total puede ir repartido. Amplía el rango para verlos.</span> }</span>
                  } @empty {
                    @if (g.uuid) { <span>Ninguna todavía</span> }
                    @else if (g.cfdi_cancelado) { <span class="muted">No se buscan: su CFDI está cancelado.</span> }
                    @else { <span class="muted">Sin dato: sin su folio fiscal no se sabe si una nota la cita.</span> }
                  }
                  @if (g.grupo; as gr) {
                    <span class="dg-celda"><span class="dg-sub">{{ sumaDelGrupo(gr) }}</span>
                      @if (gr.falta) { <p-tag [value]="(gr.notas === 1 ? 'No alcanza: le faltan ' : 'No alcanzan: les faltan ') + money(gr.falta)" severity="warn" /> }</span>
                  }</dd>
            </dl>
            @if (repetidoAbierto()) {
              <p class="dg-hint">Además repitió {{ money(repetidoAbierto()) }} de tickets que ya había facturado: no es devolución y no va en esta nota. Revísalo con Kepler.</p>
            }
            <a class="dg-link" [routerLink]="['/finanzas/cortes-sucursales/factura-global']" [queryParams]="ligaGlobalAbierta()">Ver la global en Factura global <i class="pi pi-arrow-right" aria-hidden="true"></i></a>
            <h3 class="dg-h3">Por tasa</h3>
            <ng-container *ngTemplateOutlet="tasas; context: { $implicit: g.por_tasa, importe: g.importe, estado: g.estado }" />
            <h3 class="dg-h3">Sus tickets</h3>
            <ng-container *ngTemplateOutlet="barraOrden; context: { $implicit: tablaTickets, ops: ordenTickets, que: 'sus tickets' }" />
            <p-table #tablaTickets [value]="ticketsAbiertos()" size="small" class="surf-table dt-stack">
              <ng-template #header><tr class="dg-thr">
                <th scope="col" pSortableColumn="folio">Ticket <p-sort-icon field="folio" /></th>
                <th scope="col" pSortableColumn="fecha">Vendido <p-sort-icon field="fecha" /></th>
                <th scope="col">Factura y devolución</th>
                <th scope="col" class="ta-r comm-num" pSortableColumn="importe">Con impuestos <p-sort-icon field="importe" /></th>
              </tr></ng-template>
              <ng-template #body let-t><tr>
                <td role="cell" data-label="Ticket"><div class="dg-celda"><span class="dg-mono">{{ t.folio }}</span><span class="dg-sub">Caja {{ t.caja }}</span></div></td>
                <td role="cell" class="num" data-label="Vendido">{{ dmy(t.fecha) }}</td>
                <td role="cell" data-label="Factura y devolución"><div class="dg-celda">
                  @for (d of t.facturas; track d) { <span class="dg-mono">{{ documentoLegible(d) }}</span> } @empty { <span class="muted">Sin factura</span> }
                  @for (d of t.notas; track d) { <span class="dg-sub dg-mono">{{ documentoLegible(d) }}</span> }
                  @if (t.repetido) { <span class="dg-sub">Llevó más de lo vendido</span> }</div></td>
                <td role="cell" class="ta-r num" data-label="Con impuestos">{{ money(t.importe) }}@if (t.importe_repetido) { <span class="dg-sub">más {{ money(t.importe_repetido) }} repetido, aparte</span> }</td>
              </tr></ng-template>
              <ng-template #footer><tr class="dg-total">
                <td role="cell" colspan="3"><span class="dg-strong">Total</span></td>
                <td role="cell" class="ta-r num" data-label="Con impuestos"><span class="dg-strong">{{ money(totalTickets()) }}</span></td>
              </tr></ng-template>
            </p-table>
            <div class="dt-totales" role="group" aria-label="Total de sus tickets"><p>Total</p><dl>
              <div><dt>Con impuestos</dt><dd><strong>{{ money(totalTickets()) }}</strong></dd></div>
            </dl></div>
            @if (siguiente(); as s) {
              <button pButton type="button" class="p-button-sm p-button-outlined dg-tap dg-sig" (click)="irA(s)"><span class="p-button-label">Siguiente global: {{ s.folio }}</span><span class="p-button-icon p-button-icon-right pi pi-arrow-right" aria-hidden="true"></span></button>
            }
          </div>
        }
      </app-side-peek>
    </div>

    <ng-template #tasas let-xs let-importe="importe" let-estado="estado">
      <div class="dt-scope">
        <ng-container *ngTemplateOutlet="barraOrden; context: { $implicit: tablaTasas, ops: ordenTasas, que: 'las tasas' }" />
        <p-table #tablaTasas [value]="xs" size="small" class="surf-table dt-stack">
          <ng-template #header><tr class="dg-thr">
            <th scope="col">Tasa</th>
            <th scope="col" class="ta-r comm-num" pSortableColumn="base">Base <p-sort-icon field="base" /></th>
            <th scope="col" class="ta-r comm-num" pSortableColumn="impuesto_ieps">IEPS <p-sort-icon field="impuesto_ieps" /></th>
            <th scope="col" class="ta-r comm-num" pSortableColumn="impuesto_iva">IVA <p-sort-icon field="impuesto_iva" /></th>
            <th scope="col" class="ta-r comm-num" pSortableColumn="total">Total con impuestos <p-sort-icon field="total" /></th>
          </tr></ng-template>
          <ng-template #body let-t><tr>
            <td role="cell" data-label="Tasa">{{ tasaEnPalabras(t) }}</td>
            <td role="cell" class="ta-r num" data-label="Base">{{ talVez(t.base) }}</td>
            <td role="cell" class="ta-r num" data-label="IEPS">{{ talVez(t.impuesto_ieps) }}</td>
            <td role="cell" class="ta-r num" data-label="IVA">{{ talVez(t.impuesto_iva) }}</td>
            <td role="cell" class="ta-r num" data-label="Total con impuestos"><span class="dg-strong">{{ money(t.total) }}</span></td>
          </tr></ng-template>
          <ng-template #footer><tr class="dg-total">
            <td role="cell"><span class="dg-strong">Total</span></td>
            <td role="cell" class="ta-r num" data-label="Base">{{ talVez(sumaTasas(xs).base) }}</td>
            <td role="cell" class="ta-r num" data-label="IEPS">{{ talVez(sumaTasas(xs).impuesto_ieps) }}</td>
            <td role="cell" class="ta-r num" data-label="IVA">{{ talVez(sumaTasas(xs).impuesto_iva) }}</td>
            <td role="cell" class="ta-r num" data-label="Total con impuestos"><span class="dg-strong">{{ money(sumaTasas(xs).total) }}</span></td>
          </tr></ng-template>
        </p-table>
        <div class="dt-totales" role="group" aria-label="Total por tasa"><p>Total</p><dl>
          <div><dt>Base</dt><dd>{{ talVez(sumaTasas(xs).base) }}</dd></div>
          <div><dt>IEPS</dt><dd>{{ talVez(sumaTasas(xs).impuesto_ieps) }}</dd></div>
          <div><dt>IVA</dt><dd>{{ talVez(sumaTasas(xs).impuesto_iva) }}</dd></div>
          <div><dt>Total con impuestos</dt><dd><strong>{{ money(sumaTasas(xs).total) }}</strong></dd></div>
        </dl></div>
      </div>
      @if (diferencia(xs, importe, estado); as d) { <p class="dg-hint">{{ d }}</p> }
    </ng-template>

    <!-- Apilada, la tabla pierde su encabezado y con él ordenar: esta barra llama al mismo sort() de la tabla que recibe
         (.dt-orden sólo existe apilada, dentro de su .dt-scope). -->
    <ng-template #barraOrden let-t let-ops="ops" let-que="que">
      <div class="dt-orden" role="group" [attr.aria-label]="'Ordenar ' + que">
        <span>Ordenar</span>
        @for (o of ops; track o.campo) {
          <button type="button" class="surf-sort" (click)="ordenar(t, o.campo, $event)" [attr.aria-pressed]="t?.sortField === o.campo" [attr.aria-label]="o.texto + ', ' + ordenTexto(t, o.campo)">
            {{ o.texto }} <i [class]="ordenIcono(t, o.campo)" aria-hidden="true"></i>
          </button>
        }
      </div>
    </ng-template>
  `,
  styles: [`
    :host { display:block; }
    .surf-page-head { display:flex; justify-content:space-between; align-items:flex-start; gap:1rem; flex-wrap:wrap; }
    .surf-page-head-text { flex:1 1 18rem; min-width:0; }
    .dg-actions { display:flex; gap:.5rem; align-items:center; flex-wrap:wrap; }
    .dg-filters { display:flex; flex-wrap:wrap; gap:.8rem; align-items:flex-start; margin:.4rem 0 .6rem; }
    .dg-field { display:flex; flex-direction:column; gap:.25rem; min-width:0; }
    .dg-field label, .dg-lbl { font-size:var(--fs-micro); letter-spacing:.06em; text-transform:uppercase; color:var(--text-muted); }
    .dg-sel { min-width:12rem; }
    .dg-buscar { min-width:12rem; max-width:22rem; flex:1 1 14rem; }
    .dg-q { width:100%; }
    @media (max-width: 40rem) {
      .dg-filters { gap:.5rem; }
      .dg-lbl { display:none; }
      .dg-ver, .dg-buscar { flex:1 1 100%; max-width:none; }
      .dg-campo-suc { flex:1 1 8rem; }
      .dg-campo-rango { flex:1 1 12.5rem; }
      .dg-sel { min-width:0; width:100%; }
    }
    .dg-mal { font-size:var(--fs-xs); color:var(--bad-soft-fg); }
    app-metric-strip { display:block; margin:.6rem 0 .8rem; }
    .dg-block { border:1px solid var(--border-color); border-radius:var(--r-md); background:var(--card-bg); min-width:0; margin-bottom:1rem; }
    .dg-bh { display:flex; flex-wrap:wrap; align-items:center; gap:.3rem .8rem; padding:.6rem .85rem; border-bottom:1px solid var(--border-color); }
    .dg-bh h2 { font-size:var(--fs-h3); font-weight:700; margin:0; }
    .dg-bh h2:focus-visible { outline:2px solid var(--focus-ring); outline-offset:2px; }
    .dg-bh .dg-hint { margin-inline-end:auto; }
    .dg-hint { font-size:var(--fs-xs); color:var(--text-muted); margin:0; }
    .dg-link { background:none; border:0; padding:0; color:var(--action); cursor:pointer; font:inherit; text-decoration:underline; }
    .dg-link:focus-visible { outline:2px solid var(--focus-ring); outline-offset:2px; }
    .dg-volver { align-self:flex-start; display:inline-flex; gap:.3rem; align-items:center; text-decoration:none; }
    .dg-tap { min-height:var(--tap-min); }
    .dg-sig { align-self:flex-end; }
    .dg-folios { display:flex; flex-wrap:wrap; align-items:center; gap:.4rem .8rem; }
    .dg-thr > th { font-size:var(--fs-xs); line-height:1.25; }
    .dg-sub { display:block; font-size:var(--fs-xs); color:var(--text-muted); overflow-wrap:anywhere; }
    .dg-celda { display:flex; flex-direction:column; align-items:flex-start; gap:.15rem; min-inline-size:0; }
    .dg-block .ta-r, .dg-panel .ta-r { text-align:right; }
    .num, .dg-mono { font-family:var(--font-mono); font-variant-numeric:tabular-nums; white-space:nowrap; }
    .dg-sub.dg-mono { white-space:normal; }
    .dg-strong { font-weight:600; }
    @media (min-width: 48rem) { .dg-block .dg-sep { padding-inline-start:var(--sp-6); } }
    .muted { color:var(--text-muted); }
    .dg-empty { display:flex; flex-wrap:wrap; align-items:center; justify-content:center; gap:var(--sp-2); padding:var(--sp-6); color:var(--text-muted); font-size:var(--fs-sm); }
    .dg-panel { display:flex; flex-direction:column; gap:var(--sp-4); padding:0 .25rem var(--sp-4); }
    .dg-cifra { display:flex; flex-direction:column; align-items:flex-start; gap:.2rem; margin:0; font-size:var(--fs-sm); }
    .dg-grande { font-family:var(--font-mono); font-variant-numeric:tabular-nums; font-size:var(--fs-h1); font-weight:600; line-height:1.1; }
    .dg-dl { display:grid; grid-template-columns:minmax(6rem, max-content) minmax(0, 1fr); gap:.4rem var(--sp-4); margin:0; font-size:var(--fs-sm); align-items:baseline; }
    .dg-dl dt { color:var(--text-muted); }
    .dg-dl dd { margin:0; min-width:0; display:flex; flex-wrap:wrap; align-items:center; gap:.3rem .6rem; }
    .dg-uuid { white-space:normal; overflow-wrap:anywhere; }
    .dg-h3 { font-size:var(--fs-sm); font-weight:700; margin:0; }
    .dg-block > .dt-totales:last-child { border-end-start-radius:var(--r-md); border-end-end-radius:var(--r-md); }
    .dg-total > td { border-top:2px solid var(--border-color); font-variant-numeric:tabular-nums; }
    @media (pointer: coarse) {
      .dg-link { display:inline-flex; align-items:center; min-height:var(--tap-min); }
      .dg-sel, .dg-q { min-height:var(--tap-min); }
      .dg-sel { align-items:center; }
      .dg-sel.dg-rango { align-items:stretch; }
      .dg-block { --p-paginator-nav-button-width:var(--tap-min); --p-paginator-nav-button-height:var(--tap-min); }
    }
  `],
})
export class FinanzasDevolucionesEnGlobalComponent implements OnInit {
  readonly apartadoTabs = CORTES_ARQUEOS_TABS;
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly location = inject(Location, { optional: true });
  private readonly toast = inject(MessageService);
  private readonly url = `${environment.apiUrl}/finance/cortes-sucursales/global-de-mas`;
  private sub: Subscription | null = null;
  private readonly injector = inject(Injector);
  private readonly titulo = viewChild<ElementRef<HTMLElement>>('titulo');
  private readonly cifra = viewChild<ElementRef<HTMLElement>>('cifra');
  readonly tablaG = viewChild<Table>('tablaGlobales');

  readonly money = money;
  readonly dmy = dmy;
  readonly plural = plural;
  readonly mesLargo = mesLargo;
  readonly tasaEnPalabras = tasaEnPalabras;
  readonly sumaTasas = sumaTasas;
  readonly documentoLegible = documentoLegible;
  readonly sinMedir = SIN_MEDIR;
  readonly comprobantesAtrasados = COMPROBANTES_ATRASADOS_SEG;
  readonly hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
  readonly hoyFecha = fechaDeIso(this.hoy) as Date;
  n(x: number): string { return x.toLocaleString('es-MX'); }
  talVez(x: number | null): string { return x === null ? 'Sin dato' : money(x); }
  estado(g: RenglonGlobal): (typeof ESTADO)[EstadoGlobalDeMas] { return ESTADO[g.estado]; }
  delEstadoDe(e: EstadoGlobalDeMas): (typeof DEL_ESTADO)[EstadoGlobalDeMas] { return DEL_ESTADO[e]; }
  /** Lo que les falta a las notas de un grupo, que se comparte entre sus globales: se dice para cuántas. */
  faltaDelGrupo(gr: GrupoDeNotasDto): string {
    return `${gr.notas === 1 ? 'le faltan' : 'les faltan'} ${money(gr.falta)}${gr.globales > 1 ? ` para ${plural(gr.globales, 'global', 'globales')}` : ''}`;
  }
  /** Lo que suman las notas del grupo contra lo de más de las globales de esta lista que citan. */
  sumaDelGrupo(gr: GrupoDeNotasDto): string {
    const globales = plural(gr.globales, 'global', 'globales');
    return gr.notas === 1
      ? `La nota lleva ${money(gr.total)} contra ${money(gr.importe)} de lo de más de ${globales} de esta lista que cita.`
      : `Las ${this.n(gr.notas)} notas suman ${money(gr.total)} contra ${money(gr.importe)} de lo de más de ${globales} de esta lista que citan.`;
  }
  sinFolio(g: RenglonGlobal): string { return g.cfdi_cancelado ? 'CFDI cancelado en el SAT' : 'Sin folio fiscal en la Suite'; }
  /** Lo que el desglose por tasa se separa de la suma de los tickets, dicho sólo cuando se separa; si va en la nota, con lo que lleva. */
  diferencia(xs: TasaDeMasDto[], importe: number, estado: EstadoGlobalDeMas): string {
    const total = sumaTasas(xs).total;
    const c = Math.round(total * 100) - Math.round(importe * 100);
    if (!c) return '';
    const dice = `El desglose da ${money(Math.abs(c) / 100)} ${c > 0 ? 'más' : 'menos'} que la suma de los tickets.`;
    return estado === 'falta' ? `${dice} Capturada por tasa, la nota lleva ${money(total)}.` : dice;
  }

  readonly vista = signal<Vista>('pend');
  readonly filtro = signal<Filtro>('');
  readonly suc = signal('');
  readonly q = signal('');
  /** El rango que se pide; vacío = el del servidor (los tres meses de calendario hasta hoy). */
  readonly rango = signal<{ from: string; to: string } | null>(null);
  readonly rangoSel = signal<Date[] | null>(null);
  readonly avisoRango = signal('');

  readonly data = signal<GlobalDeMasListaDto | null>(null);
  readonly loading = signal(false);
  readonly err = signal<string | null>(null);
  readonly exportando = signal(false);

  readonly meses = computed<RenglonMes[]>(() => mesesDe(this.data(), this.vista(), this.suc()));
  readonly globales = computed<RenglonGlobal[]>(() => globalesDe(this.data(), this.vista(), this.suc()));
  readonly visibles = computed<RenglonGlobal[]>(() => {
    const f = this.filtro();
    return filtrarPorBusqueda(this.globales().filter((g) => pasaFiltro(g, f)), this.q(),
      (g) => [g.folio, g.uuid, g.nombre, g.buscable_tickets, ...g.notas.map((x) => `${x.serie}-${x.folio}`)]);
  });
  /** Un ticket repartido entre dos globales (o dos meses) cuenta una vez. */
  readonly sumaMeses = computed(() => ({
    globales: this.meses().reduce((a, m) => a + m.globales, 0),
    tickets: ticketsDistintos(this.data()?.tickets ?? [], this.globales()),
    importe: sumaImportes(this.meses(), (m) => m.importe),
  }));
  /** Un ticket repartido entre dos globales cuenta una vez, como en «Por mes»; lo que les falta a las notas, una vez por grupo. */
  readonly sumaGlobales = computed(() => ({
    tickets: ticketsDistintos(this.data()?.tickets ?? [], this.visibles()), importe: sumaImportes(this.visibles(), (g) => g.importe),
    repetido: sumaImportes(this.visibles(), (g) => g.repetido), falta: faltaDeLasNotas(this.visibles()),
  }));
  /** Las vistas cuyas globales ya citan notas llevan su columna. */
  readonly conNotas = computed(() => this.vista() === 'corta' || this.vista() === 'comp');
  readonly faltaDeLaLista = computed(() => {
    const f = this.sumaGlobales().falta;
    return `${f.notas === 1 ? 'Le faltan' : 'Les faltan'} ${money(f.importe)}`;
  });
  readonly cuenta = computed(() => {
    const [v, t] = [this.visibles().length, this.globales().length];
    return v === t ? plural(t, 'global', 'globales') : `${this.n(v)} de ${plural(t, 'global', 'globales')}`;
  });
  readonly filtroTexto = computed(() => { const f = this.filtro(); return f ? FILTRO_TEXTO[f] : ''; });
  readonly delEstado = computed(() => DEL_ESTADO[ESTADO_DE_LA_VISTA[this.vista()]]);
  /**
   * El vacío de «Por mes». En «Falta compensar», el visto sólo sale si de veras no falta nada: si hay notas que no alcanzan o
   * CFDI cancelados, lo que no hay es globales sin nota.
   */
  readonly vacioMes = computed<{ texto: string; visto: boolean }>(() => {
    const c = this.cuantas();
    if (this.vista() !== 'pend') return { texto: this.delEstado().vacio, visto: false };
    return c.corta.globales || c.canceladas.globales
      ? { texto: 'Ninguna global sin nota en estos días', visto: false }
      : { texto: this.delEstado().vacio, visto: true };
  });
  /**
   * Lo que oye el lector de pantalla al buscar o filtrar: la cuenta, una vez que se dejó de teclear (no con cada tecla), y no al
   * cargar. Vive aparte del encabezado, que tiene un botón.
   */
  readonly anuncio = signal('');
  private anunciado: string | null = null;
  readonly anunciaCuenta = effect((onCleanup) => {
    const texto = `${this.cuenta()}${this.filtro() ? ` · ${this.filtroTexto()}` : ''}`;
    if (!this.data()) return;
    if (this.anunciado === null) { this.anunciado = texto; return; }
    if (texto === this.anunciado) return;
    const t = setTimeout(() => { this.anunciado = texto; this.anuncio.set(texto); }, 700);
    onCleanup(() => clearTimeout(t));
  });
  readonly periodoTexto = computed(() => {
    const p = this.data()?.periodo;
    return p ? (p.from === p.to ? `globales del ${dmy(p.from)}` : `globales del ${dmy(p.from)} al ${dmy(p.to)}`) : '';
  });
  /** Sin sucursales no se leyó nada: no es «todo en orden», y se dice por qué, como en Factura global. */
  readonly vacio = computed<{ titulo: string; pista: string }>(() => {
    const d = this.data();
    if (!d || d.sucursales.length) return { titulo: 'Ninguna global facturó piezas devueltas', pista: this.periodoTexto() };
    return d.alcance.todas || d.alcance.sucursales.length
      ? { titulo: 'Tu sucursal no vende de contado', pista: 'No se leyó ninguna global: son de las sucursales con caja.' }
      : { titulo: 'Tu ficha no tiene una sucursal asignada', pista: 'No se leyó ninguna global. Pide que te la asignen en Administración › Personas.' };
  });
  private readonly cuantas = computed(() => cifras(this.data(), this.suc()));
  /** «La nota no alcanza» y «CFDI cancelado» sólo aparecen si hay alguna (o si se está en ella). */
  readonly vistas = computed<SegOption[]>(() => {
    const c = this.data() ? this.cuantas() : null;
    const con = (texto: string, n: number | undefined): string => (n === undefined ? texto : `${texto} (${this.n(n)})`);
    return [
      { label: con('Falta compensar', c?.falta.globales), value: 'pend' },
      ...(c?.corta.globales || this.vista() === 'corta' ? [{ label: con('La nota no alcanza', c?.corta.globales), value: 'corta' }] : []),
      ...(c?.canceladas.globales || this.vista() === 'canc' ? [{ label: con('CFDI cancelado', c?.canceladas.globales), value: 'canc' }] : []),
      { label: con('Compensadas', c?.compensadas.globales), value: 'comp' },
    ];
  });
  readonly opcionesSucursal = computed<{ label: string; value: string }[]>(() => {
    const d = this.data();
    const codigos = [...new Set([...(d?.sucursales ?? []), ...(d?.globales ?? []).map((g) => g.sucursal)])];
    return [{ label: 'Todas', value: '' }, ...codigos.sort().map((c) => ({ label: warehouseName(c), value: c }))];
  });

  /**
   * Primero lo que va en una nota nueva, con los días que cuenta. Las demás tarjetas salen sólo si hay algo: lo que les falta a
   * las notas que no alcanzan y lo de CFDI cancelado (abren su vista), lo que además se repitió y las globales sin folio fiscal
   * (abren su filtro sobre «Falta compensar»). Las compensadas no piden nada: se cuentan en el control de arriba.
   */
  readonly kpis = computed<MetricStripItem[]>(() => {
    const { falta, corta, canceladas } = this.cuantas();
    const p = this.data()?.periodo;
    const dias = !p ? '' : p.from === p.to ? ` · el ${dmy(p.from)}` : ` · del ${dmy(p.from)} al ${dmy(p.to)}`;
    const ver = (label: string, valor: string, sub: string, que: string): string => `${label}: ${valor}, ${sub}. ${que}`;
    const subCorta = `con impuestos: lo que ${corta.notas === 1 ? 'le falta a 1 nota' : `les falta a ${this.n(corta.notas)} notas`} para ${plural(corta.globales, 'global', 'globales')}`;
    const subCanc = `con impuestos, en ${plural(canceladas.globales, 'global', 'globales')}: ninguna nota puede citarlas`;
    const subRep = `con impuestos, en ${plural(falta.repetidos, 'global', 'globales')} por compensar · no es devolución: va aparte`;
    const subSin = 'globales: su CFDI no ha llegado a la Suite';
    return [
      { label: 'Falta compensar, con impuestos', value: falta.importe, format: 'currency2', tone: falta.globales ? 'bad' : 'default',
        sub: `${plural(falta.globales, 'global', 'globales')} · ${plural(falta.meses, 'nota', 'notas')} si es una por mes${dias}` },
      ...(corta.globales ? [{
        label: 'La nota no alcanza', value: corta.importe, format: 'currency2' as const, tone: 'warn' as const, drill: 'corta', sub: subCorta,
        drillLabel: ver('La nota no alcanza', money(corta.importe), subCorta, 'Ver las globales que citan notas que no alcanzan'),
      }] : []),
      ...(canceladas.globales ? [{
        label: 'CFDI cancelado', value: canceladas.importe, format: 'currency2' as const, tone: 'warn' as const, drill: 'canc', sub: subCanc,
        drillLabel: ver('CFDI cancelado', money(canceladas.importe), subCanc, 'Ver las globales con el CFDI cancelado'),
      }] : []),
      ...(falta.repetidos ? [{
        label: 'Además repitieron', value: falta.repetido, format: 'currency2' as const, drill: 'repetidos', sub: subRep,
        drillLabel: ver('Además repitieron', money(falta.repetido), subRep, FILTRO_TEXTO.repetidos),
      }] : []),
      ...(falta.sinFolioFiscal ? [{
        label: 'Sin folio fiscal', value: falta.sinFolioFiscal, format: 'number' as const, tone: 'warn' as const, drill: 'sin_uuid', sub: subSin,
        drillLabel: ver('Sin folio fiscal', this.n(falta.sinFolioFiscal), subSin, FILTRO_TEXTO.sin_uuid),
      }] : []),
    ];
  });

  // ── El panel ──────────────────────────────────────────────────────────────────────────────────────────────────
  readonly abierto = signal<Abierto | null>(null);
  /** El mes desde el que se abrió una global: el panel ofrece volver a él, y «Siguiente» recorre sus globales. */
  readonly desdeMes = signal<{ sucursal: string; mes: string } | null>(null);
  readonly mesAbierto = computed<RenglonMes | null>(() => {
    const a = this.abierto();
    return a?.tipo === 'mes' ? this.meses().find((m) => m.sucursal === a.sucursal && m.mes === a.mes) ?? null : null;
  });
  readonly globalAbierta = computed<RenglonGlobal | null>(() => {
    const a = this.abierto();
    return a?.tipo === 'global' ? this.globalesTodas().find((g) => g.sucursal === a.sucursal && g.folio === a.folio) ?? null : null;
  });
  /** Una global se abre aunque esté en otra vista (la liga compartida no sabe en cuál cayó). */
  private readonly globalesTodas = computed(() => VISTAS.flatMap((v) => globalesDe(this.data(), v, '')));
  readonly globalesDelMesAbierto = computed(() => { const m = this.mesAbierto(); return m ? globalesDelMes(this.globales(), m) : []; });
  readonly foliosDelMes = computed(() => foliosFiscales(this.globalesDelMesAbierto()));
  readonly ticketsAbiertos = computed<TicketDeMasDto[]>(() => { const g = this.globalAbierta(); return g ? ticketsDe(this.data()?.tickets ?? [], g) : []; });
  readonly totalTickets = computed(() => sumaImportes(this.ticketsAbiertos(), (t) => t.importe));
  readonly repetidoAbierto = computed(() => sumaImportes(this.ticketsAbiertos(), (t) => t.importe_repetido));
  /** Factura global cuenta por día de venta: la liga parte del día en que se vendió su ticket más viejo. */
  readonly ligaGlobalAbierta = computed<Record<string, string>>(() => {
    const g = this.globalAbierta();
    if (!g) return {};
    const viejo = this.ticketsAbiertos().reduce<string | undefined>((a, t) => (!a || t.fecha < a ? t.fecha : a), undefined);
    return ligaFacturaGlobal(g, this.hoy, viejo);
  });
  readonly tituloPanel = computed(() => {
    const a = this.abierto();
    return !a ? '' : a.tipo === 'mes' ? `${warehouseName(a.sucursal)}, ${mesLargo(a.mes)}` : `Global ${a.folio}`;
  });
  readonly subtituloPanel = computed(() => {
    const a = this.abierto();
    if (!a) return null;
    if (a.tipo === 'mes') return this.delEstado().subtitulo;
    return warehouseName(a.sucursal);
  });

  // ── Orden de las tablas apiladas ──────────────────────────────────────────────────────────────────────────────
  readonly ordenMeses = ORDEN_MESES;
  readonly ordenGlobales = ORDEN_GLOBALES;
  readonly ordenDelMes = ORDEN_DEL_MES;
  readonly ordenTickets = ORDEN_TICKETS;
  readonly ordenTasas = ORDEN_TASAS;
  ordenar(t: Table | null | undefined, campo: string, ev: Event): void { t?.sort({ originalEvent: ev, field: campo }); }
  ordenTexto(t: Table | null | undefined, campo: string): string {
    if (!t || t.sortField !== campo) return 'sin ordenar';
    return t.sortOrder === 1 ? 'de menor a mayor' : 'de mayor a menor';
  }
  ordenIcono(t: Table | null | undefined, campo: string): string {
    if (!t || t.sortField !== campo) return 'pi pi-sort-alt';
    return t.sortOrder === 1 ? 'pi pi-sort-amount-up-alt' : 'pi pi-sort-amount-down';
  }
  /** Las globales en el orden en que se ven (la tabla guarda su copia ordenada; sin tabla, el orden del servidor). */
  private enOrden(): RenglonGlobal[] { return (this.tablaG()?.value as RenglonGlobal[] | undefined) ?? this.visibles(); }
  /** La siguiente global: la de la lista que se ve o, si se abrió desde un mes, la de ese mes. */
  siguiente(): RenglonGlobal | null {
    const g = this.globalAbierta();
    if (!g) return null;
    const dm = this.desdeMes();
    return siguienteDe(dm ? globalesDelMes(this.globales(), { ...dm, estado: ESTADO_DE_LA_VISTA[this.vista()] }) : this.enOrden(), g.id);
  }
  irA(g: RenglonGlobal): void { this.abierto.set({ tipo: 'global', sucursal: g.sucursal, folio: g.folio }); this.enfocarPanel(); }
  /** Al cambiar lo que muestra el panel abierto, el botón que se usó desaparece: el foco pasa a su cifra. */
  private enfocarPanel(): void { afterNextRender(() => this.cifra()?.nativeElement.focus(), { injector: this.injector }); }

  /** La dirección sigue a la pantalla sólo después de leer la que llegó: se comparte y vuelve al mismo lugar (T.5). */
  private urlLista = false;
  readonly sincronizaUrl = effect(() => {
    const [vista, filtro, suc, q, rango, a] = [this.vista(), this.filtro(), this.suc(), this.q(), this.rango(), this.abierto()];
    if (!this.urlLista || !this.location) return;
    const p = new URLSearchParams();
    if (vista !== 'pend') p.set('vista', vista);
    if (filtro) p.set('filtro', filtro);
    if (suc) p.set('sucursal', suc);
    if (q) p.set('q', q);
    if (rango) { p.set('desde', rango.from); p.set('hasta', rango.to); }
    if (a?.tipo === 'mes') { p.set('abre', a.sucursal); p.set('mes', a.mes); }
    if (a?.tipo === 'global') { p.set('abre', a.sucursal); p.set('global', a.folio); }
    this.location.replaceState(this.location.path().split('?')[0], p.toString());
  });

  ngOnInit(): void {
    const qp = this.route?.snapshot.queryParamMap;
    const v = (qp?.get('vista') ?? '') as Vista;
    if (VISTAS.includes(v)) this.vista.set(v);
    const f = (qp?.get('filtro') ?? '') as Filtro;
    if (FILTROS.includes(f) && this.vista() === 'pend') this.filtro.set(f);
    const codigo = (k: string): string => (/^\d{2}$/.test(qp?.get(k) ?? '') ? (qp?.get(k) as string) : '');
    this.suc.set(codigo('sucursal'));
    this.q.set(qp?.get('q') ?? '');
    const [desde, hasta] = [fechaDeIso(qp?.get('desde') ?? null), fechaDeIso(qp?.get('hasta') ?? null)];
    if (desde && hasta && desde <= hasta && hasta <= this.hoyFecha) this.rango.set({ from: isoDeFecha(desde), to: isoDeFecha(hasta) });
    const abre = codigo('abre');
    const mes = qp?.get('mes') ?? '';
    const folio = qp?.get('global') ?? '';
    if (abre && /^\d{4}-\d{2}$/.test(mes)) this.abierto.set({ tipo: 'mes', sucursal: abre, mes });
    else if (abre && /^\d{1,10}$/.test(folio)) this.abierto.set({ tipo: 'global', sucursal: abre, folio });
    this.cargar();
    this.urlLista = true;
  }

  cargar(): void {
    this.sub?.unsubscribe();
    this.loading.set(true);
    this.err.set(null);
    const r = this.rango();
    this.sub = this.http.get<GlobalDeMasListaDto>(this.url, { params: r ? { from: r.from, to: r.to } : {} }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => {
        this.data.set(d); this.loading.set(false);
        // Una dirección con una sucursal que no es de quien la abre: se ignora, o la lista saldría vacía sin decir por qué.
        if (!this.opcionesSucursal().some((s) => s.value === this.suc())) this.suc.set('');
        this.rangoSel.set([fechaDeIso(d.periodo.from), fechaDeIso(d.periodo.to)].filter((x): x is Date => !!x));
        if (this.abierto() && !this.mesAbierto() && !this.globalAbierta()) this.abierto.set(null);
      },
      error: (e) => { this.err.set(motivoHttp(e, 'leer las devoluciones en la global')); this.loading.set(false); },
    });
  }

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
    this.cargar();
  }

  /** Los filtros son de «Falta compensar»: al pasar a otra vista se quitan. */
  ponerVista(v: Vista): void { this.vista.set(v); if (v !== 'pend') this.filtro.set(''); this.cerrar(); }
  /**
   * «La nota no alcanza» y «CFDI cancelado» abren su vista (otra vez, vuelven a «Falta compensar»); las demás tarjetas abren su
   * filtro en «Falta compensar» (otra vez, lo quitan). La búsqueda se quita: lo que se abre cuenta lo mismo que la tarjeta.
   */
  drill(clave: string | null): void {
    this.q.set('');
    if (clave === 'corta' || clave === 'canc') {
      this.ponerVista(this.vista() === clave ? 'pend' : clave);
    } else {
      const f = (clave ?? '') as Filtro;
      if (!FILTROS.includes(f)) return;
      this.vista.set('pend');
      this.filtro.set(this.filtro() === f ? '' : f);
      this.cerrar();
    }
    this.titulo()?.nativeElement.focus();
  }
  /** El botón desaparece al usarlo: el foco pasa al título de la lista. */
  verTodas(): void { this.q.set(''); this.filtro.set(''); this.titulo()?.nativeElement.focus(); }
  abrirMes(m: RenglonMes | null | undefined): void {
    if (!m) return;
    this.desdeMes.set(null);
    this.abierto.set({ tipo: 'mes', sucursal: m.sucursal, mes: m.mes });
  }
  abrirGlobal(g: RenglonGlobal | null | undefined, desde?: RenglonMes): void {
    if (!g) return;
    this.desdeMes.set(desde ? { sucursal: desde.sucursal, mes: desde.mes } : null);
    this.abierto.set({ tipo: 'global', sucursal: g.sucursal, folio: g.folio });
    if (desde) this.enfocarPanel();
  }
  volverAlMes(m: { sucursal: string; mes: string }): void { this.desdeMes.set(null); this.abierto.set({ tipo: 'mes', ...m }); this.enfocarPanel(); }
  cerrar(): void { this.abierto.set(null); this.desdeMes.set(null); }

  /** Uno o varios folios fiscales, uno por renglón: así se pegan en la nota de Kepler. */
  async copiarFolios(texto: string, n: number): Promise<void> {
    try {
      await navigator.clipboard.writeText(texto);
      this.toast.add({ severity: 'success', summary: n === 1 ? 'Folio fiscal copiado' : `${this.n(n)} folios fiscales copiados`, detail: n === 1 ? texto : 'Uno por renglón.', life: 4000 });
    } catch {
      this.toast.add({ severity: 'warn', summary: 'No se pudo copiar', detail: 'Selecciónalo y cópialo a mano.' });
    }
  }

  /** Lo visible, en cuatro hojas: por mes y tasa, por global y tasa, por global y por ticket. */
  async exportar(): Promise<void> {
    const p = this.data()?.periodo;
    if (!p || this.exportando()) return;
    this.exportando.set(true);
    const que = { pend: 'falta-compensar', corta: 'la-nota-no-alcanza', canc: 'cfdi-cancelado', comp: 'compensadas' }[this.vista()];
    const base = `${ESTADO[ESTADO_DE_LA_VISTA[this.vista()]].texto} · ${this.periodoTexto()}${this.suc() ? ` · ${warehouseName(this.suc())}` : ''}`;
    const deLaLista = `${base}${this.filtro() ? ` · ${this.filtroTexto()}` : ''}${this.q() ? ` · busca «${this.q()}»` : ''}`;
    const gs = this.enOrden();
    const llaves = new Set(gs.map((g) => idGlobal(g)));
    type MesTasa = { m: RenglonMes; t: TasaDeMasDto };
    type GlobalTasa = { g: RenglonGlobal; t: TasaDeMasDto };
    try {
      await exportXlsx(`devoluciones-en-global-${que}-${p.from}-${p.to}`, [
        {
          name: 'Por mes', title: 'Devoluciones en la global, por mes y tasa', subtitle: base, rows: this.meses().flatMap((m) => m.por_tasa.map((t) => ({ m, t }))),
          cols: [
            { header: 'Sucursal', get: (x: MesTasa) => x.m.nombre },
            { header: 'Mes de la global', get: (x: MesTasa) => x.m.mes_largo },
            { header: 'Tasa', get: (x: MesTasa) => tasaEnPalabras(x.t) },
            { header: 'Base', get: (x: MesTasa) => x.t.base, type: 'money', total: true },
            { header: 'IEPS', get: (x: MesTasa) => x.t.impuesto_ieps, type: 'money', total: true },
            { header: 'IVA', get: (x: MesTasa) => x.t.impuesto_iva, type: 'money', total: true },
            { header: 'Total con impuestos', get: (x: MesTasa) => x.t.total, type: 'money', total: true },
          ],
        },
        {
          name: 'Por global y tasa', title: 'Devoluciones en la global, por global y tasa', subtitle: deLaLista, rows: gs.flatMap((g) => g.por_tasa.map((t) => ({ g, t }))),
          cols: [
            { header: 'Sucursal', get: (x: GlobalTasa) => x.g.nombre },
            { header: 'Global', get: (x: GlobalTasa) => x.g.folio },
            { header: 'Día de la global', get: (x: GlobalTasa) => x.g.fecha, type: 'date' },
            { header: 'Folio fiscal', get: (x: GlobalTasa) => x.g.uuid ?? this.sinFolio(x.g) },
            { header: 'Tasa', get: (x: GlobalTasa) => tasaEnPalabras(x.t) },
            { header: 'Base', get: (x: GlobalTasa) => x.t.base, type: 'money', total: true },
            { header: 'IEPS', get: (x: GlobalTasa) => x.t.impuesto_ieps, type: 'money', total: true },
            { header: 'IVA', get: (x: GlobalTasa) => x.t.impuesto_iva, type: 'money', total: true },
            { header: 'Total con impuestos', get: (x: GlobalTasa) => x.t.total, type: 'money', total: true },
          ],
        },
        {
          name: 'Globales', title: 'Globales con piezas devueltas', subtitle: deLaLista, rows: gs,
          cols: [
            { header: 'Sucursal', get: (g: RenglonGlobal) => g.nombre },
            { header: 'Global', get: (g: RenglonGlobal) => g.folio },
            { header: 'Día de la global', get: (g: RenglonGlobal) => g.fecha, type: 'date' },
            { header: 'Folio fiscal', get: (g: RenglonGlobal) => g.uuid ?? this.sinFolio(g) },
            { header: 'Estado', get: (g: RenglonGlobal) => ESTADO[g.estado].texto },
            { header: 'Tickets', get: (g: RenglonGlobal) => g.tickets, type: 'int' },
            { header: 'Con impuestos', get: (g: RenglonGlobal) => g.importe, type: 'money', total: true },
            { header: 'Notas que la citan', get: (g: RenglonGlobal) => `${g.notas.map((x) => `${x.serie}-${x.folio}`).join(', ')}${g.grupo?.falta ? ` (${this.faltaDelGrupo(g.grupo)})` : ''}` },
            { header: 'Repetido, aparte', get: (g: RenglonGlobal) => g.repetido, type: 'money', total: true },
          ],
        },
        {
          name: 'Tickets', title: 'Tickets devueltos que la global volvió a facturar', subtitle: deLaLista,
          rows: (this.data()?.tickets ?? []).filter((t) => llaves.has(idGlobal({ sucursal: t.sucursal, folio: t.global }))),
          cols: [
            { header: 'Sucursal', get: (t: TicketDeMasDto) => warehouseName(t.sucursal) },
            { header: 'Ticket', get: (t: TicketDeMasDto) => t.folio },
            { header: 'Caja', get: (t: TicketDeMasDto) => t.caja, type: 'int' },
            { header: 'Vendido', get: (t: TicketDeMasDto) => t.fecha, type: 'date' },
            { header: 'Factura', get: (t: TicketDeMasDto) => t.facturas.map(documentoLegible).join(', ') || 'Sin factura' },
            { header: 'Devolución', get: (t: TicketDeMasDto) => t.notas.map(documentoLegible).join(', ') },
            { header: 'Global', get: (t: TicketDeMasDto) => t.global },
            { header: 'Con impuestos', get: (t: TicketDeMasDto) => t.importe, type: 'money', total: true },
            { header: 'Repetido, aparte', get: (t: TicketDeMasDto) => t.importe_repetido, type: 'money', total: true },
          ],
        },
      ]);
    } catch {
      this.toast.add({ severity: 'error', summary: 'No se pudo descargar el Excel', detail: 'Vuelve a intentarlo; si sigue, avisa a Sistemas.' });
    } finally {
      this.exportando.set(false);
    }
  }
}
