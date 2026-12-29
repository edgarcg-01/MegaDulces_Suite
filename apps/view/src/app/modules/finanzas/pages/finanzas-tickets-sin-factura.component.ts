import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, HostListener, OnInit, computed, effect, inject, signal, viewChild } from '@angular/core';
import { Location } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpParams } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, concat, merge, of, tap, type Subscription } from 'rxjs';
import { ConfirmationService, MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { SelectModule } from 'primeng/select';
import { DatePickerModule } from 'primeng/datepicker';
import { TagModule } from 'primeng/tag';
import { ToastModule } from 'primeng/toast';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { InputTextModule } from 'primeng/inputtext';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { filtrarPorBusqueda } from '@megadulces/ui-web';
import { BLOQUES_TICKETS, bloqueDeFecha, cuentaComoEscrita, type EnKeplerUd1201 } from '@megadulces/contracts';
import type {
  AsientoPolizaDto, BloqueTickets, ClaseTicketSinFactura, ConfirmarDiaSinFacturaBody, ConfirmarDiaSinFacturaDto, DiasDeBloqueDto, DiaTicketsSinFacturaDto, PolizaEscritaDto,
  PolizasEscritasDto, TicketSinFacturaDto, TicketsSinFacturaDto, ValidacionSeleccionSinFacturaDto, ValidarSeleccionSinFacturaBody, VeredictoTicketDto,
} from '@megadulces/contracts';
import { environment } from '../../../../environments/environment';
import { Permission } from '../../../core/constants/permissions';
import { PermissionsService } from '../../../core/services/permissions.service';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { MetricStripComponent, MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { PageTabsComponent } from '../../../shared/components/page-tabs/page-tabs.component';
import { SegmentedComponent, SegOption } from '../../../shared/components/segmented/segmented.component';
import { ContextHelpComponent } from '../../../shared/context-help/context-help.component';
import { exportXlsx, type XlsxCol } from '../../../shared/export/xlsx-export';
import { CORTES_ARQUEOS_TABS } from '../cortes-arqueos-tabs';
import { money, dmy } from './finanzas-format';
import { SUCURSALES_POS } from './finanzas-facturas-contado.component';
import {
  CLASE, EN_KEPLER, ESTADO, SIN_RANGO, TODAS, avanceDelDia, avisoDeBloques, bloquesDelRango, conRango, fechaDeIso, isoDeFecha, juntarBloques, textoDeRango, sumaImportes, asientosEnColumnas, totalPoliza, type AsientoEnColumnas, totalDias, totalSucursales, enRango, type Rango, camposBuscablesYa, estadoDeYaFacturado, filaDeSucursal, ordenarSucursales, type FilaSucursal, camposBuscablesDeTicket, causaDeTicket, claveSeleccion, cuentasSoloConNombre, cumpleFiltro, desgloseRevisar, ordenarTickets,
  estadoDeLaEscritura, etiquetaDeConversion, lineaDeValidacion, mesLargo, notaDeLaConversion, ordenarDias, plural, puedeConvertirSeleccion, queEsLaCuenta, renglonDia,
  respuestaDelDia, resumenTickets, seleccionable, sumaTickets,
  textoDeConvertir, textoMarcarTodos, type FiltroDias, type RenglonDia, type Severidad, type ValidacionHecha,
} from './tickets-sin-factura.shared';

type Vista = 'dias' | 'polizas';

/** `[CSU.35b]` Los bloques que completan a una sucursal: `hoy` llega con su escritura. */
const RESTO: readonly BloqueTickets[] = BLOQUES_TICKETS.filter((b) => b !== 'hoy');
/** Lo cargado se reutiliza al cambiar de sucursal si tiene menos de un minuto. */
const VIGENCIA_MS = 60_000;
/** Lo que se dice donde iría un cero o un total mientras falten bloques. */
const FALTAN = 'faltan fechas';
const RENGLONES_DE_ESPERA: readonly number[] = Array.from({ length: 12 }, (_, i) => i);

/**
 * `[CSU.42]` — **Tickets sin factura** (`/finanzas/cortes-sucursales/tickets-sin-factura`), pestaña de Cortes y arqueos.
 *
 * Anexo TF §8b (los doce pasos). Contesta *¿qué día de esta sucursal convierto ahora?*: la respuesta arriba (por
 * convertir, ya facturados con saldo, para revisar, escritas por la Suite), la tabla de días y, al abrir un día, la
 * simulación de lo que se escribiría en Kepler (`UD1201` y su póliza). La lista de pólizas que escribió la Suite, para
 * Contabilidad, es otra pregunta y va en su propia vista.
 *
 * `[CSU.43]` (anexo TF §8c) En el día se **marcan** los tickets (casilla por ticket, y «marcar todos»), se **validan**
 * (`POST …/validar`: la misma regla que convertir, ahora, sin escribir) y se **convierten a factura contado no fiscal**:
 * sólo los que pasaron, y sólo con la validación de la selección actual. Los que no entran lo dicen en su renglón.
 *
 * ⛔ Convertir no escribe en Kepler: encola (CSU.41) y la pasada del worker escribe, con el interruptor de la sucursal.
 * Sin `FINANCE_CORTES_CONVERTIR` (D7) ni casillas ni botones: se dice qué falta.
 *
 * `[CSU.46]` (anexo TF §8f, rebanada C3) Donde la sucursal tiene el interruptor de tickets con nombre (D3: la 08), el
 * servidor trae también los tickets de un cliente con nombre: cada uno dice a nombre de quién va (su ficha en Kepler, RFC
 * y clave) y se marcan, validan y convierten igual que los de CONTADO. Donde no lo tiene, la pestaña queda como antes.
 *
 * `[CSU.35b]` Los días llegan por bloques (hoy, semana, mes y, al final, lo de más de un mes) y cada uno se pinta al llegar:
 * tope de 500 ms (Edgar, 2026-12-29). Los tres últimos traen todas las sucursales de una vez, y pasar de una a otra no los
 * vuelve a pedir. Mientras falte uno, las cifras dicen cuál.
 */
@Component({
  selector: 'app-finanzas-tickets-sin-factura',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, ButtonModule, TableModule, SelectModule, DatePickerModule, TagModule, ToastModule, ConfirmDialogModule, InputTextModule, IconFieldModule,
    InputIconModule, SucursalPipe, SidePeekComponent, MetricStripComponent, LoadStateComponent, FreshnessPillComponent, PageTabsComponent,
    SegmentedComponent, ContextHelpComponent],
  providers: [MessageService],
  template: `
    <p-toast />
    <p-confirmdialog key="tickets-sin-factura" [style]="{ width: 'min(36rem, 100vw)' }" />
    <div class="surf-page in">
      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <h1>Tickets sin factura</h1>
          <p class="surf-page-sub">La venta de mostrador sin factura, por día.</p>
        </div>
        <div class="ts-actions">
          <app-freshness-pill measures="fetch" [since]="vista() === 'polizas' ? polCargadoEn() : cargadoEn()" />
          <app-context-help topic="tickets-sin-factura" />
          <button pButton type="button" class="p-button-sm p-button-outlined ts-tap" [loading]="loading() || cargandoBloques() || polLoading()" (click)="recargar()"><span class="p-button-icon p-button-icon-left pi pi-refresh" aria-hidden="true"></span><span class="p-button-label">Actualizar</span></button>
        </div>
      </header>

      <app-page-tabs [tabs]="apartadoTabs" />

      <div class="ts-filters">
        @if (vista() === 'dias' && opcionesSucursal().length > 1) {
          <div class="ts-field"><label for="ts-suc">Sucursal</label>
            <p-select inputId="ts-suc" [options]="opcionesSucursal()" optionLabel="label" optionValue="value" [ngModel]="todas() ? TODAS : sucPedida()"
                      (onChange)="pickSucursal($event.value)" appendTo="body" class="ts-sel" /></div>
        }
        @if (vista() === 'polizas') {
          <div class="ts-field"><label for="ts-mes">Mes de la póliza</label>
            <p-select inputId="ts-mes" [options]="opcionesMes()" optionLabel="label" optionValue="value" [ngModel]="mes()"
                      (onChange)="pickMes($event.value)" appendTo="body" class="ts-sel" /></div>
          @if (opcionesSucPol().length > 2) {
            <div class="ts-field"><label for="ts-psuc">Sucursal</label>
              <p-select inputId="ts-psuc" [options]="opcionesSucPol()" optionLabel="label" optionValue="value" [ngModel]="polSuc()"
                        (onChange)="polSuc.set($event.value ?? '')" appendTo="body" class="ts-sel" /></div>
          }
          <div class="ts-field ts-buscar-pol"><label for="ts-pq">Buscar</label>
            <p-iconfield>
              <p-inputicon><i class="pi pi-search" aria-hidden="true"></i></p-inputicon>
              <input pInputText id="ts-pq" type="search" class="ts-q" autocomplete="off" enterkeyhint="search" [ngModel]="polQ()" (ngModelChange)="polQ.set($event)"
                     (keydown.escape)="polQ.set('')" placeholder="Factura, ticket o póliza" />
            </p-iconfield></div>
        }
        <!-- [CSU.48] El rango de la fecha del ticket: recorta la bandeja, los días (y su tira) y las pólizas. -->
        <div class="ts-field"><label for="ts-rango">Fecha del ticket</label>
          <p-datepicker inputId="ts-rango" selectionMode="range" [ngModel]="rangoSel()" (ngModelChange)="cambiarRango($event)" (onClose)="alCerrarRango()"
                        (onClear)="quitarRango()" dateFormat="dd/mm/yy" [readonlyInput]="true" [showIcon]="true" [showClear]="true"
                        appendTo="body" placeholder="Todas las fechas" class="ts-sel ts-rango" /></div>
        <div class="ts-field ts-vista"><span class="ts-lbl" id="ts-vista-l">Ver</span>
          <app-segmented [options]="vistas()" [value]="vista()" (valueChange)="ponerVista($any($event))" ariaLabel="Qué ver" /></div>
      </div>

      <!-- [CSU.35b] El lector de pantalla oye un solo aviso, al terminar o al fallar; no uno por bloque. -->
      <p class="sr-only" role="status">{{ anuncio() }}</p>

      @if (vista() === 'dias' && todas()) {
        <!-- [CSU.47] Todas las sucursales: dónde está el trabajo. La que más importe tiene por convertir, primero. -->
        <app-load-state [loading]="!filasTodas().length && (cargandoBloques() || !bloquesFallidos())" [error]="filasTodas().length ? null : 'Las sucursales no contestaron.'" [isEmpty]="false" (retry)="reintentar()">
          <section class="ts-block dt-scope" aria-labelledby="ts-h-todas">
            <div class="ts-bh"><h2 id="ts-h-todas">Por convertir, por sucursal</h2>
              <span class="ts-hint">{{ avisoCifras() }}@if (bloquesFallidos()) {&ngsp;<button type="button" class="ts-link" (click)="reintentar()">Reintentar</button> }</span></div>
            <p-table [value]="resumenTodas()" [rowTrackBy]="porCodigo" size="small" class="surf-table surf-table--sticky dt-stack" [rowHover]="true" dataKey="codigo" selectionMode="single"
                     (selectionChange)="abrirSucursal($event)">
              <ng-template #header><tr class="ts-thr">
                <th scope="col" pSortableColumn="nombre">Sucursal <p-sort-icon field="nombre" /></th>
                <th scope="col" class="ta-r comm-num" pSortableColumn="convertible.importe">Se pueden convertir <p-sort-icon field="convertible.importe" /> <span class="ts-th-de">tickets · importe con impuestos</span></th>
                <th scope="col" pSortableColumn="diaMayor.fecha">El día con más <p-sort-icon field="diaMayor.fecha" /></th>
                <th scope="col" pSortableColumn="noSeEscribieron">No se escribieron <p-sort-icon field="noSeEscribieron" /></th>
              </tr></ng-template>
              <ng-template #body let-r>
                <tr [pSelectableRow]="r" [attr.aria-label]="'Abrir ' + r.nombre">
                  <td role="cell" data-label="Sucursal"><span class="ts-strong">{{ r.nombre }}</span></td>
                  <td role="cell" class="ta-r num" data-label="Se pueden convertir">@switch (r.estado) {
                    @case ('leyendo') { <span class="muted">cargando…</span> }
                    @case ('error') { <span class="muted">no se pudo cargar</span> }
                    @default { @if (r.convertible.tickets) { <div class="ts-celda-detalle"><span class="ts-strong">{{ r.convertible.tickets.toLocaleString('es-MX') }}</span> · {{ money(r.convertible.importe) }}</div> } @else { <span class="muted">{{ cifrasCompletas() ? 'ninguno' : '—' }}</span> } }
                  }</td>
                  <td role="cell" data-label="El día con más">@if (r.diaMayor; as m) { {{ dmy(m.fecha) }} · {{ plural(m.tickets, 'ticket', 'tickets') }} } @else { <span class="muted">—</span> }</td>
                  <td role="cell" data-label="No se escribieron">@if (r.noSeEscribieron) { <p-tag value="Revisar" severity="danger" /> {{ r.noSeEscribieron.toLocaleString('es-MX') }} } @else { <span class="muted">—</span> }</td>
                </tr>
              </ng-template>
              <ng-template #footer>
                <tr class="ts-total">
                  <td role="cell"><span class="ts-strong">{{ rotuloTotal() }}</span> <span class="ts-sub">{{ cifrasCompletas() ? plural(totalTodas().sucursales, 'sucursal leída', 'sucursales leídas') : FALTAN }}</span></td>
                  <td role="cell" class="ta-r num" data-label="Se pueden convertir">@if (cifrasCompletas() || totalTodas().convertible.tickets) { <div class="ts-celda-detalle"><span class="ts-strong">{{ totalTodas().convertible.tickets.toLocaleString('es-MX') }}</span> · {{ money(totalTodas().convertible.importe) }}</div> } @else { <span class="muted">—</span> }</td>
                  <td role="cell" data-label="El día con más"><span class="muted">—</span></td>
                  <td role="cell" class="num" data-label="No se escribieron">{{ siSeSabe(totalTodas().noSeEscribieron, totalTodas().noSeEscribieron.toLocaleString('es-MX')) }}</td>
                </tr>
              </ng-template>
            </p-table>
          </section>
        </app-load-state>
      } @else if (vista() === 'dias') {
        <app-load-state [loading]="sinDiasTodavia()" [error]="errorDias()" [isEmpty]="!!data() && !data()!.dias.length" emptyIcon="pi-check-circle"
                        emptyTitle="Ningún ticket sin factura en esta sucursal" [emptyHint]="vacioDias()" (retry)="reintentar()">
          @if (data(); as d) {
            <app-metric-strip class="ts-cifras" [items]="kpis()" [instant]="true" ariaLabel="Resumen de los tickets sin factura"[selected]="filtro() === 'todos' ? null : filtro()" (drill)="drill($event)" />
            <!-- [CSU.35b] Siempre ocupa su renglón: dice qué fechas cuentan las cifras, y al llegar un bloque nada brinca. -->
            <p class="ts-resto">{{ avisoCifras() }}@if (bloquesFallidos()) { <button type="button" class="ts-link" (click)="reintentar()">Reintentar</button> }</p>
            @if (resumen().reciente.tickets) {
              <!-- [CSU.45] Sin espera de 3 días, lo único «reciente» es un ticket con fecha posterior a hoy. -->
              <p class="ts-resto">Además, {{ plural(resumen().reciente.tickets, 'ticket', 'tickets') }} con fecha posterior a hoy: su fecha se revisa en Kepler antes de convertir.</p>
            }
            @if (avisoEscritura(); as e) {
              <div class="ts-note" [class.ts-note-aviso]="e.tono === 'aviso'" role="note">
                <i class="pi" [class.pi-info-circle]="e.tono === 'info'" [class.pi-exclamation-circle]="e.tono === 'aviso'" aria-hidden="true"></i>
                <div><span>{{ e.texto }}</span>
                  @if (e.tecnico.length) { <span class="ts-tecnico">Para Sistemas: {{ e.tecnico.join(' · ') }}</span> }</div>
              </div>
            }

            <section class="ts-block dt-scope" aria-labelledby="ts-h-dias">
              <div class="ts-bh"><h2 id="ts-h-dias">Días de {{ d.nombre }}</h2>
                <span class="ts-hint">{{ plural(diasVisibles().length, 'día', 'días') }}@if (etiquetaRango()) { · {{ etiquetaRango() }} }@if (filtro() !== 'todos') { · {{ etiquetaFiltro() }} }@if (filtro() !== 'todos' || etiquetaRango()) { · <button type="button" class="ts-link" (click)="limpiarFiltros()">ver todos</button> } @else { · toca un día para ver sus tickets y lo que se escribiría }</span></div>
              @if (diasVisibles().length) {
                <p-table [value]="diasVisibles()" [rowTrackBy]="porFecha" size="small" class="surf-table dt-stack ts-dias" [rowHover]="true" dataKey="fecha" selectionMode="single"
                         [selection]="diaSeleccionado()" (selectionChange)="abrirDia($event?.fecha ?? null)">
                  <ng-template #header><tr class="ts-thr">
                    <th scope="col" pSortableColumn="fecha">Día del ticket <p-sort-icon field="fecha" /></th>
                    <th scope="col" class="ta-r comm-num" pSortableColumn="importe">Se pueden convertir <p-sort-icon field="importe" /> <span class="ts-th-de">tickets · importe con impuestos</span></th>
                    <th scope="col" pSortableColumn="noSeTickets">No se convierten <p-sort-icon field="noSeTickets" /></th>
                    <th scope="col" pSortableColumn="escritas">Conversión <p-sort-icon field="escritas" /></th>
                  </tr></ng-template>
                  <ng-template #body let-r>
                    <tr [pSelectableRow]="r" [attr.aria-label]="'Abrir el día ' + dmy(r.fecha)">
                      <td role="cell" class="num" data-label="Día del ticket">{{ dmy(r.fecha) }}</td>
                      <!-- [CSU.46] Un solo bloque de valor: apilada (390 px) la celda es flex, y la subcifra suelta salía en el
                           mismo renglón, cortada fuera de la pantalla (prueba visual de la revisión de C3). -->
                      <td role="cell" class="ta-r num" data-label="Se pueden convertir">@if (r.convertible; as c) { <div class="ts-celda-detalle"><span class="ts-strong">{{ c.tickets.toLocaleString('es-MX') }}</span> · {{ money(c.importe) }}@if (r.conNombre; as cn) { <span class="ts-sub">{{ cn.tickets.toLocaleString('es-MX') }} a nombre de un cliente</span> }</div> } @else { <span class="muted">ninguno</span> }</td>
                      <td role="cell" data-label="No se convierten">@if (r.noSe) { {{ r.noSe }} } @else { <span class="muted">—</span> }</td>
                      <td role="cell" data-label="Conversión">@if (r.conversion) { @if (r.conRechazo) { <p-tag value="Revisar" severity="danger" /> } {{ r.conversion }} } @else if (r.convertible) { <span class="muted">sin confirmar</span> } @else { <span class="muted">—</span> }</td>
                    </tr>
                  </ng-template>
                  <ng-template #footer>
                    <!-- [CSU.35b] El lugar de los días que faltan: sin él, el Total bajaba con cada bloque. -->
                    @for (i of diasPorLlegar(); track i) { <tr class="ts-espera" aria-hidden="true"><td colspan="4"><span></span></td></tr> }
                    <tr class="ts-total">
                      <td role="cell"><span class="ts-strong">{{ rotuloTotal() }}</span> <span class="ts-sub">{{ plural(totalDiasV().dias, 'día', 'días') }}{{ cifrasCompletas() ? '' : ' · ' + FALTAN }}</span></td>
                      <td role="cell" class="ta-r num" data-label="Se pueden convertir"><div class="ts-celda-detalle"><span class="ts-strong">{{ totalDiasV().tickets.toLocaleString('es-MX') }}</span> · {{ money(totalDiasV().importe) }}</div></td>
                      <td role="cell" data-label="No se convierten">{{ siSeSabe(totalDiasV().noSeTickets, plural(totalDiasV().noSeTickets, 'ticket', 'tickets')) }}</td>
                      <td role="cell" data-label="Conversión">{{ siSeSabe(totalDiasV().escritas, plural(totalDiasV().escritas, 'escrita', 'escritas')) }}</td>
                    </tr>
                  </ng-template>
                </p-table>
              } @else {
                <div class="ts-empty"><i class="pi pi-filter-slash" aria-hidden="true"></i><span>{{ cifrasCompletas() ? 'Ningún día con este filtro.' : 'Ningún día con este filtro entre los que ya cargaron.' }}</span>
                  <button type="button" class="ts-link" (click)="limpiarFiltros()">Ver todos</button></div>
              }
              <p class="ts-hint ts-pad">{{ universoDias() }} Los importes son los del ticket, con impuestos. Un ticket ya facturado no se vuelve a facturar aunque Kepler le siga mostrando saldo: lo cubre una factura viva.</p>
            </section>
          }
        </app-load-state>
      } @else {
        <app-load-state [loading]="polLoading() && !polizas()" [error]="polErr()" [isEmpty]="!!polizas() && !polizas()!.polizas.length" emptyIcon="pi-file"
                        [emptyTitle]="'La Suite no ha escrito facturas con fecha de ' + mesLargo(mes())" [emptyHint]="vacioPolizas()" (retry)="cargarPolizas()">
          @if (polizas(); as p) {
            <app-metric-strip [items]="kpisPolizas()" [instant]="true" ariaLabel="Resumen de las pólizas que escribió la Suite" />
            <section class="ts-block dt-scope" aria-labelledby="ts-h-pol">
              <div class="ts-bh"><h2 id="ts-h-pol">Pólizas de {{ mesLargo(p.mes) }}</h2>
                <button pButton type="button" class="p-button-sm p-button-outlined ts-tap" [loading]="exportando()" (click)="exportar()"><span class="p-button-icon p-button-icon-left pi pi-file-excel" aria-hidden="true"></span><span class="p-button-label">Excel</span></button></div>
              @if (!polizasVisibles().length) {
                <div class="ts-empty"><i class="pi pi-filter-slash" aria-hidden="true"></i><span>Ninguna factura con este filtro.</span>
                  <button type="button" class="ts-link" (click)="polQ.set(''); polSuc.set(''); quitarRango()">Ver todas</button></div>
              }
              <p-table [value]="polizasVisibles()" size="small" class="surf-table dt-stack" [paginator]="polizasVisibles().length > 50" [rows]="50"
                       [showCurrentPageReport]="true" currentPageReportTemplate="{first}–{last} de {totalRecords}">
                <ng-template #header><tr class="ts-thr">
                  <th scope="col" pSortableColumn="documento">Factura en Kepler <p-sort-icon field="documento" /></th><th scope="col" pSortableColumn="ticket">Ticket <p-sort-icon field="ticket" /></th>
                  <th scope="col" pSortableColumn="fecha">Fecha <p-sort-icon field="fecha" /></th><th scope="col" pSortableColumn="poliza">Póliza de diario <p-sort-icon field="poliza" /></th>
                  <th scope="col" class="ta-r comm-num" pSortableColumn="total">Total con impuestos <p-sort-icon field="total" /></th><th scope="col" pSortableColumn="escrito_en">Escrita <p-sort-icon field="escrito_en" /></th></tr></ng-template>
                <ng-template #body let-x>
                  <tr>
                    <td role="cell" data-label="Factura en Kepler"><span class="ts-mono ts-strong">{{ x.documento }}</span>@if (fueraDeKepler(x)) { <p-tag [value]="keplerDe(x.en_kepler).label" [severity]="keplerDe(x.en_kepler).sev" /> }<span class="ts-sub">{{ x.sucursal | sucursal }}</span></td>
                    <td role="cell" class="ts-mono" data-label="Ticket">{{ x.ticket }}</td>
                    <td role="cell" class="num" data-label="Fecha">{{ dmy(x.fecha) }}</td>
                    <td role="cell" data-label="Póliza de diario">@if (x.poliza !== null) { <span class="ts-mono">{{ x.poliza }}</span>@if (x.en_kepler === 'de_baja') { <span class="ts-sub">se borró con la baja</span> } } @else { <span class="muted">no se halló en Kepler</span> }</td>
                    <td role="cell" class="ta-r num" data-label="Total con impuestos">{{ money(x.total) }}</td>
                    <td role="cell" data-label="Escrita">{{ fechaHora(x.escrito_en) }}@if (x.mes_pasado) { <p-tag value="Mes pasado" severity="warn" /> }<span class="ts-sub">@if (x.confirmado_por) { confirmó {{ x.confirmado_por }} }</span></td>
                  </tr>
                </ng-template>
                <ng-template #footer>
                  <tr class="ts-total">
                    <td role="cell"><span class="ts-strong">Total</span> <span class="ts-sub">{{ plural(polizasVisibles().length, 'factura', 'facturas') }}</span></td>
                    <td role="cell" colspan="3"></td>
                    <td role="cell" class="ta-r num" data-label="Total con impuestos"><span class="ts-strong">{{ money(totalPolizas()) }}</span></td>
                    <td role="cell"></td>
                  </tr>
                </ng-template>
              </p-table>
              <p class="ts-hint ts-pad">«Mes pasado»: la Suite la escribió después de que terminó el mes de la póliza (la fecha es la del ticket). Contabilidad la lleva a ContPAQi con el resto del mes.</p>
            </section>
          }
        </app-load-state>
        @if (polizas()?.meses?.length) {
          <p class="ts-resto"><span>Meses con pólizas de la Suite:</span>@for (m of polizas()!.meses; track m.mes) {@if (!$first) {<span aria-hidden="true">·</span>}<button type="button" class="ts-link" [class.ts-link-on]="m.mes === mes()" [attr.aria-pressed]="m.mes === mes()" (click)="pickMes(m.mes)">{{ mesLargo(m.mes) }} ({{ m.polizas.toLocaleString('es-MX') }}@if (m.de_baja) { · {{ m.de_baja.toLocaleString('es-MX') }} de baja})</button>}</p>
        }
      }

      <!-- Un día: lo que se escribiría (simulación de CSU.41), confirmar, la póliza del día y sus tickets. -->
      <app-side-peek [open]="!!diaSel()" (openChange)="$event ? null : cerrarDia()" [width]="760"
                     [title]="diaSel() ? 'Día ' + dmy(diaSel()!) : 'Día'" [subtitle]="subtituloDia()">
        <app-load-state [loading]="diaLoading() && !dia()" [error]="diaErr()" [isEmpty]="false" (retry)="cargarDia()">
          @if (dia(); as d) {
            <!-- dt-scope: dt-stack apila midiendo ESTE contenedor (el panel), no la ventana. Sin él, a 390 px la póliza y los
                 tickets recortaban columnas (prueba visual). -->
            <div class="ts-dia dt-scope">
              <p class="ts-resp">{{ respuestaDia() }}</p>
              @if (avanceDia(); as a) {
                <p class="ts-avance"><span>{{ a }}</span><app-freshness-pill measures="fetch" [since]="diaCargadoEn()" />
                  <button type="button" class="ts-link" (click)="cargarDia()">Actualizar el avance</button></p>
              }

              @if (d.por_encolar.tickets) {
                @if (!esV1()) {
                  <p class="ts-hint">En {{ d.nombre }} todavía no se puede convertir (la v1 es sólo {{ nombreV1() }}).</p>
                } @else if (!puedeConvertir()) {
                  <p class="ts-hint ts-sin-permiso"><i class="pi pi-lock" aria-hidden="true"></i> Marcar y convertir pide el permiso «Convertir tickets sin factura», que tu puesto no tiene.</p>
                }
              }

              @if (opcionesCorte().length > 1) {
                <div class="ts-field">
                  <label for="ts-corte">Corte de caja</label>
                  <select id="ts-corte" class="p-inputtext ts-tap ts-corte" [ngModel]="corteSel()" (ngModelChange)="cambiarCorte($event)"
                          [disabled]="validando() || confirmando()">
                    @for (opcion of opcionesCorte(); track opcion.value) { <option [value]="opcion.value">{{ opcion.label }}</option> }
                  </select>
                </div>
              }

              @if (marca()) {
                <!-- [CSU.43] La barra de la selección: marcar, validar y convertir. Fija arriba del panel mientras se recorre la
                     lista (un día llega a 957 tickets). Convertir sólo se enciende con la validación de ESTA selección. -->
                <div class="ts-barra" role="group" aria-label="Convertir los tickets marcados">
                  <div class="ts-barra-sel">
                    <button type="button" class="ts-link" (click)="marcarTodos()">{{ textoMarcarTodos(seleccionables().length, todosMarcados()) }}</button>
                    <span class="ts-cuenta" aria-live="polite">{{ cuentaMarcados() }}</span>
                  </div>
                  <div class="ts-barra-acc">
                    <button pButton type="button" class="p-button-sm p-button-outlined ts-tap" [disabled]="!seleccion().length || validando() || confirmando()" [loading]="validando()" (click)="validar()">
                      <span class="p-button-icon p-button-icon-left pi pi-check-square" aria-hidden="true"></span><span class="p-button-label">Validar ({{ seleccion().length.toLocaleString('es-MX') }})</span></button>
                    <button pButton type="button" class="p-button-sm ts-tap" [disabled]="!listaParaConvertir() || validando() || confirmando()" [loading]="confirmando()" (click)="pedirConversion(d)">
                      <span class="p-button-icon p-button-icon-left pi pi-file-export" aria-hidden="true"></span><span class="p-button-label">Convertir a factura contado no fiscal ({{ listos().toLocaleString('es-MX') }})</span></button>
                  </div>
                  <p class="ts-val" [class.ts-val-ok]="linea().tono === 'ok'" [class.ts-val-aviso]="linea().tono === 'aviso'" aria-live="polite">{{ linea().texto }}</p>
                </div>
              }

              @if (polizaVista(); as pv) {
                <h3 class="ts-h3">{{ pv.titulo }} <span class="ts-hint">sumada por cuenta</span></h3>
                <p-table [value]="pv.asientos" size="small" class="surf-table dt-stack">
                  <ng-template #header><tr class="ts-thr"><th scope="col" pSortableColumn="cuenta">Cuenta <p-sort-icon field="cuenta" /></th><th scope="col">Qué es</th>
                    <th scope="col" class="ta-r comm-num" pSortableColumn="cargo">Cargo <p-sort-icon field="cargo" /></th><th scope="col" class="ta-r comm-num" pSortableColumn="abono">Abono <p-sort-icon field="abono" /></th></tr></ng-template>
                  <ng-template #body let-a>
                    <tr><td role="cell" class="ts-mono" data-label="Cuenta">{{ a.cuenta }}</td><td role="cell" data-label="Qué es">{{ queEsLaCuenta(a, cuentasConNombre()) }}</td>
                      <td role="cell" class="ta-r num" data-label="Cargo">@if (a.cargo !== null) { {{ money(a.cargo) }} }</td>
                      <td role="cell" class="ta-r num" data-label="Abono">@if (a.abono !== null) { {{ money(a.abono) }} }</td></tr>
                  </ng-template>
                  <ng-template #footer>
                    <tr class="ts-total">
                      <td role="cell" colspan="2"><span class="ts-strong">Total</span>
                        @if (pv.total.diferencia) { <span class="ts-sub ts-mal">cargos y abonos difieren por {{ money(pv.total.diferencia) }}</span> } @else { <span class="ts-sub">cuadra</span> }</td>
                      <td role="cell" class="ta-r num" data-label="Cargo"><span class="ts-strong">{{ money(pv.total.cargo) }}</span></td>
                      <td role="cell" class="ta-r num" data-label="Abono"><span class="ts-strong">{{ money(pv.total.abono) }}</span></td>
                    </tr>
                  </ng-template>
                </p-table>
              }

              @if (ticketsDelGrupo().length || d.ya_convertidos.length) {
                <div class="ts-field ts-buscar"><label for="ts-q">Buscar ticket <kbd class="ts-kbd" aria-hidden="true">/</kbd></label>
                  <p-iconfield>
                    <p-inputicon><i class="pi pi-search" aria-hidden="true"></i></p-inputicon>
                    <input #buscador pInputText id="ts-q" type="search" class="ts-q" autocomplete="off" enterkeyhint="search" [ngModel]="q()" (ngModelChange)="q.set($event)"
                           (keydown.escape)="limpiarBusqueda($event)" placeholder="Folio (20447), UD1001-0020447, cliente, monto…" />
                  </p-iconfield>
                </div>
              }
              @if (ticketsDelGrupo().length) {
              <h3 class="ts-h3">{{ corteSel() ? 'Tickets del corte' : 'Tickets del día' }} <span class="ts-hint">{{ ticketsVisibles().length.toLocaleString('es-MX') }} de {{ ticketsDelGrupo().length.toLocaleString('es-MX') }}</span></h3>
              @if (ticketsVisibles().length) {
                <!-- [CSU.43] dataKey: la marca sigue al ticket cuando el día se vuelve a leer; rowSelectable: «marcar todos» del
                     encabezado deja fuera lo que no se convertiría (el mismo criterio que la casilla). -->
                <p-table [value]="ticketsVisibles()" size="small" class="surf-table dt-stack" [paginator]="ticketsVisibles().length > 25" [rows]="25"
                         [showCurrentPageReport]="true" currentPageReportTemplate="{first}–{last} de {totalRecords}" dataKey="documento"
                         [selection]="seleccion()" (selectionChange)="ponerSeleccion($event)" [rowSelectable]="filaSeleccionable">
                  <ng-template #header><tr class="ts-thr">
                    @if (marca()) { <th scope="col" class="ts-chk"><p-table-header-checkbox ariaLabel="Marcar todos los que se pueden convertir (los que se ven)" /></th> }
                    <th scope="col" pSortableColumn="documento">Ticket en Kepler <p-sort-icon field="documento" /></th>
                    <th scope="col" class="ta-r comm-num" pSortableColumn="total">Total con impuestos <p-sort-icon field="total" /></th>
                    <th scope="col" class="ta-r comm-num" pSortableColumn="iva">IVA · IEPS <p-sort-icon field="iva" /></th>
                    <th scope="col" pSortableColumn="clase">Qué es <p-sort-icon field="clase" /></th>
                    <th scope="col" pSortableColumn="conversion.estado">Conversión <p-sort-icon field="conversion.estado" /></th></tr></ng-template>
                  <ng-template #body let-t>
                    <tr [class.ts-marcado]="marcado(t)">
                      @if (marca()) {
                        <td role="cell" class="ts-chk" data-label="Marcar">@if (sel(t)) { <p-table-checkbox [value]="t" [ariaLabel]="'Marcar ' + t.documento" /> } @else { <span class="muted" aria-hidden="true">—</span> }</td>
                      }
                      <td role="cell" data-label="Ticket en Kepler">
                        <div class="ts-celda-detalle">
                          <span class="ts-mono">{{ t.documento }}</span>
                          @if (t.cliente; as c) {
                            <!-- [CSU.46] A nombre de quién se factura: el nombre de su ficha en Kepler, su RFC y su clave. -->
                            <span class="ts-cliente">{{ c.nombre ?? 'Sin nombre en Kepler' }}</span>
                            <span class="ts-sub">RFC <span class="ts-mono">{{ c.rfc ?? '—' }}</span>@if (c.clave) { · clave {{ c.clave }} }</span>
                          }
                          <span class="ts-sub">{{ plural(t.renglones, 'renglón', 'renglones') }}</span>
                          @if (!corteSel() && t.corte) { <span class="ts-sub">{{ nombreCorte(t.corte) }}</span> }
                        </div>
                      </td>
                      <td role="cell" class="ta-r num" data-label="Total con impuestos">{{ money(t.total) }}</td>
                      <td role="cell" class="ta-r num" data-label="IVA · IEPS">{{ money(t.iva) }} · {{ money(t.ieps) }}</td>
                      <td role="cell" data-label="Qué es">
                        <div class="ts-celda-detalle">
                          @if (t.conversion?.estado === 'escrito') {
                            <span class="muted">{{ fueraDeKepler(t.conversion) ? 'convertido, sin factura en Kepler' : 'ya convertido' }}</span>
                          } @else { <p-tag [value]="claseDe(t.clase).label" [severity]="claseDe(t.clase).sev" /> }
                          <span class="ts-sub">@if (t.conversion?.en_kepler === 'de_baja') { Su UD1201-{{ t.conversion?.folio }} se dio de baja: se revisa con Contabilidad antes de volver a convertirlo } @else if (t.conversion?.en_kepler === 'liga_rota') { En Kepler, la UD1201-{{ t.conversion?.folio }} es de otro ticket } @else if (t.simulacion?.motivo) { No se escribiría: {{ t.simulacion.motivo }} } @else if (t.clase !== 'convertible') { {{ causaDe(t) }} }</span>
                        </div>
                      </td>
                      <td role="cell" data-label="Conversión">@if (veredictoDe(t); as v) {
                          <!-- [CSU.43] Lo que dijo la validación vigente (o lo que pasó al convertir) de este ticket marcado. -->
                          <p-tag [value]="v.etiqueta" [severity]="v.sev" />@if (v.motivo) { <span class="ts-sub">{{ v.motivo }}</span> }
                        }
                        @if (t.conversion; as c) {
                          @if (c.requiere_confirmar_corte) { <span class="ts-sub">Confirma de nuevo en su corte</span> }
                          <!-- [CSU.47] El estado es el de la bitácora o, si está escrita y se le preguntó a Kepler, el de su UD1201. -->
                          <p-tag [value]="etiquetaDeConversion(c).label" [severity]="etiquetaDeConversion(c).sev" />@if (c.folio) { <span class="ts-mono"> UD1201-{{ c.folio }}</span> }
                          @if (notaDeLaConversion(t, d) ?? etiquetaDeConversion(c).nota; as n) { <span class="ts-sub">{{ n }}</span> }
                        } @else if (!veredictoDe(t)) { <span class="muted">—</span> }</td>
                    </tr>
                  </ng-template>
                  <ng-template #footer>
                    <tr class="ts-total">
                      @if (marca()) { <td role="cell" aria-hidden="true"></td> }
                      <td role="cell"><span class="ts-strong">Total</span> <span class="ts-sub">{{ plural(ticketsVisibles().length, 'ticket', 'tickets') }}</span></td>
                      <td role="cell" class="ta-r num" data-label="Total con impuestos"><span class="ts-strong">{{ money(totalTickets().total) }}</span></td>
                      <td role="cell" class="ta-r num" data-label="IVA · IEPS">{{ money(totalTickets().iva) }} · {{ money(totalTickets().ieps) }}</td>
                      <td role="cell" colspan="2"></td>
                    </tr>
                  </ng-template>
                </p-table>
              } @else {
                <div class="ts-empty"><span>Ningún ticket con «{{ q() }}».</span><button type="button" class="ts-link" (click)="q.set('')">Ver todos</button></div>
              }
              }

              @if (d.ya_convertidos.length) {
                <!-- Revisión: no todos los escribió la Suite (uno pudo convertirlo una persona en Kepler): cada uno dice su estado.
                     [CSU.47] Tabla paginada y con la búsqueda del día (eran 546 renglones de lista sin paginar). -->
                <h3 class="ts-h3">Ya facturados en Kepler <span class="ts-hint">{{ yaVisibles().length.toLocaleString('es-MX') }} de {{ d.ya_convertidos.length.toLocaleString('es-MX') }}</span></h3>
                @if (yaVisibles().length) {
                  <p-table [value]="yaVisibles()" size="small" class="surf-table dt-stack" [paginator]="yaVisibles().length > 25" [rows]="25"
                           [showCurrentPageReport]="true" currentPageReportTemplate="{first}–{last} de {totalRecords}">
                    <ng-template #header><tr class="ts-thr">
                      <th scope="col" pSortableColumn="documento">Ticket en Kepler <p-sort-icon field="documento" /></th><th scope="col" pSortableColumn="conversion.folio">Factura <p-sort-icon field="conversion.folio" /></th>
                      <th scope="col" class="ta-r comm-num" pSortableColumn="total">Total con impuestos <p-sort-icon field="total" /></th><th scope="col" pSortableColumn="conversion.estado">Qué pasó <p-sort-icon field="conversion.estado" /></th></tr></ng-template>
                    <ng-template #body let-x>
                      <tr>
                        <td role="cell" data-label="Ticket en Kepler"><div class="ts-celda-detalle"><span class="ts-mono">{{ x.documento }}</span>@if (x.cliente; as c) { <span class="ts-sub">{{ c.nombre ?? 'clave ' + c.clave }}</span> }</div></td>
                        <td role="cell" data-label="Factura">@if (x.conversion.folio) { <span class="ts-mono">UD1201-{{ x.conversion.folio }}</span> } @else { <span class="muted">—</span> }</td>
                        <td role="cell" class="ta-r num" data-label="Total con impuestos">{{ money(x.total) }}</td>
                        <td role="cell" data-label="Qué pasó"><div class="ts-celda-detalle"><p-tag [value]="yaDe(x).label" [severity]="yaDe(x).sev" />@if (yaDe(x).motivo; as m) { <span class="ts-sub">{{ m }}</span> }</div></td>
                      </tr>
                    </ng-template>
                    <ng-template #footer>
                      <tr class="ts-total">
                        <td role="cell"><span class="ts-strong">Total</span> <span class="ts-sub">{{ plural(yaVisibles().length, 'ticket', 'tickets') }}</span></td>
                        <td role="cell"></td>
                        <td role="cell" class="ta-r num" data-label="Total con impuestos"><span class="ts-strong">{{ money(totalYa()) }}</span></td>
                        <td role="cell"></td>
                      </tr>
                    </ng-template>
                  </p-table>
                } @else {
                  <div class="ts-empty"><span>Ninguno con «{{ q() }}».</span><button type="button" class="ts-link" (click)="q.set('')">Ver todos</button></div>
                }
              }

              <p class="ts-hint ts-pie">El ticket es un documento de caja de Kepler sin archivo: se ubica por su folio en «Docto previo». Lo ya facturado se ve en
                <a class="ts-link" [routerLink]="['/finanzas/cortes-sucursales/facturas']" [queryParams]="{ month: d.fecha.slice(0, 7), sucursal: d.sucursal }">Facturas de contado de {{ mesLargo(d.fecha) }}</a>.
                Una factura escrita por la Suite se da de baja en Kepler.@if (d.configuracion_con_nombre?.habilitada) { Si el cliente de un ticket con nombre pide su factura con CFDI, primero se da de baja su UD1201: mientras esté viva, el ticket no aparece en «Docto previo». }</p>
            </div>
          }
        </app-load-state>
      </app-side-peek>
    </div>
  `,
  styles: [`
    :host { display:block; }
    .surf-page-head { display:flex; justify-content:space-between; align-items:flex-start; gap:1rem; flex-wrap:wrap; }
    .surf-page-head-text { flex:1 1 18rem; min-width:0; }
    .ts-actions { display:flex; gap:.5rem; align-items:center; flex-wrap:wrap; }
    .ts-filters { display:flex; flex-wrap:wrap; gap:.8rem; align-items:flex-end; margin:.4rem 0 .6rem; }
    .ts-field { display:flex; flex-direction:column; gap:.25rem; min-width:0; }
    .ts-field label, .ts-lbl { font-size:var(--fs-micro); letter-spacing:.06em; text-transform:uppercase; color:var(--text-muted); }
    .ts-sel { min-width:12rem; }
    .ts-corte { appearance:auto; }
    .ts-buscar { margin:var(--sp-4) 0 var(--sp-2); max-width:28rem; }
    .ts-buscar p-iconfield, .ts-q { width:100%; }
    .ts-buscar-pol { min-width:14rem; }
    /* [CSU.48] El renglón de total: separado por su borde, no por color. */
    :host ::ng-deep tr.ts-espera > td > span { display:block; height:.6rem; margin:.3rem 0; border-radius:var(--r-sm); background:var(--overlay-hover); }
    :host ::ng-deep tr.ts-total > td { border-top:2px solid var(--border-color); font-variant-numeric:tabular-nums; }
    /* [CSU.48] dense-table.css esconde el pie al apilar (34rem): aquí el total sí se ve, como una ficha más con sus rótulos. */
    @container densetable (max-width: 34rem) {
      :host ::ng-deep .dt-stack tfoot { display:block; }
      :host ::ng-deep .dt-stack tfoot > tr.ts-espera, :host ::ng-deep .dt-stack tfoot > tr.ts-espera > td { display:block; }
      :host ::ng-deep .dt-stack tfoot > tr.ts-total { display:flex; flex-direction:column; gap:.25rem; padding:.5rem 0; border-top:2px solid var(--border-color); }
      :host ::ng-deep .dt-stack tfoot > tr.ts-total > td { display:flex; justify-content:space-between; align-items:baseline; flex-wrap:wrap; gap:var(--sp-1) var(--sp-3); border:0; padding:0 .25rem; text-align:right; min-width:0; }
      :host ::ng-deep .dt-stack tfoot > tr.ts-total > td:empty { display:none; }
      :host ::ng-deep .dt-stack tfoot > tr.ts-total > td[data-label]::before { content:attr(data-label); flex:0 0 auto; max-width:45%; color:var(--text-muted); font-family:var(--font-body); font-size:var(--fs-xs); font-weight:500; line-height:1.3; text-align:left; }
    }
    .ts-kbd { font:inherit; font-family:var(--font-mono); font-size:var(--fs-micro); border:1px solid var(--border-color); border-radius:var(--r-sm); padding:0 var(--sp-1); margin-left:var(--sp-1); color:var(--text-muted); }
    app-metric-strip { display:block; margin:.6rem 0 .3rem; }
    /* [CSU.35b] Las cifras crecen al llegar cada bloque: con el ancho de su texto, la tira pasaba a dos renglones y empujaba la
       tabla 77 px. Columnas fijas (cada una cabe con su rótulo y «Parcial») y lugar para «Parcial» y dos renglones de nota: nada se mueve.
       Por lo mismo, las columnas de los días tienen ancho fijo.
       Se mide el ancho de la tira, no el de la ventana; en celular manda la rejilla de la pieza. */
    :host ::ng-deep .ts-cifras .ms-sub { min-height:2lh; }
    :host ::ng-deep .ts-cifras .ms-row { min-height:1.71rem; }
    :host ::ng-deep .ts-cifras .ms-l { flex-wrap:wrap; row-gap:0; min-height:1.25rem; }
    .ts-dias .ts-thr > th:nth-child(1) { width:15%; }
    .ts-dias .ts-thr > th:nth-child(2) { width:27%; }
    .ts-dias .ts-thr > th:nth-child(3) { width:34%; }
    .ts-dias .ts-thr > th:nth-child(4) { width:24%; }
    @container (min-width: 35.01rem) {
      :host ::ng-deep .ts-cifras .ms { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); row-gap:var(--sp-3); }
      :host ::ng-deep .ts-cifras .ms-item { justify-content:flex-start; }
    }
    @container (min-width: 64rem) { :host ::ng-deep .ts-cifras .ms { grid-template-columns:minmax(0, .75fr) minmax(0, .82fr) minmax(0, 1.07fr) minmax(0, 1fr); } }
    .ts-resto { display:flex; flex-wrap:wrap; align-items:baseline; gap:.15rem .4rem; margin:0 0 .8rem; font-size:var(--fs-sm); color:var(--text-main); }
    .ts-note { display:flex; gap:.5rem; align-items:flex-start; padding:.6rem .8rem; margin:.2rem 0 .8rem; border:1px solid var(--border-color); border-radius:var(--r-md); background:var(--card-bg); font-size:var(--fs-sm); line-height:1.45; }
    .ts-note .pi { color:var(--text-muted); margin-top:.15rem; }
    .ts-note-aviso { border-left:3px solid var(--warn-fg, var(--border-color)); }
    .ts-tecnico { display:block; margin-top:.25rem; font-size:var(--fs-xs); color:var(--text-muted); overflow-wrap:anywhere; }
    .ts-block { border:1px solid var(--border-color); border-radius:var(--r-md); background:var(--card-bg); min-width:0; margin-bottom:1rem; }
    .ts-bh { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:.5rem; padding:.6rem .85rem; border-bottom:1px solid var(--border-color); }
    .ts-bh h2 { font-size:var(--fs-h3); font-weight:700; margin:0; }
    .ts-hint { font-size:var(--fs-xs); color:var(--text-muted); margin:0; font-weight:400; }
    .ts-pad { padding:.5rem .85rem; }
    .ts-link { background:none; border:0; padding:0; color:var(--action); cursor:pointer; font:inherit; text-decoration:underline; }
    .ts-link-on { text-decoration-thickness:2px; background:var(--overlay-selected); border-radius:var(--r-sm); }
    .ts-link:focus-visible { outline:2px solid var(--focus-ring); outline-offset:2px; }
    .ts-tap { min-height:var(--tap-min); }
    @media (pointer: coarse) {
      .ts-link { display:inline-flex; align-items:center; justify-content:center; min-height:var(--tap-min); min-width:var(--tap-min); }
      /* Prueba visual (Fold 7 y celular): el selector medía 35 px y el buscador 38 con el dedo. */
      .ts-sel, .ts-q { min-height:var(--tap-min); }
      .ts-sel { align-items:center; }
      .ts-sel.ts-rango { align-items:stretch; }
      /* [CSU.43] La casilla: 44 px con el dedo. PrimeNG tiende su <input> invisible sobre todo .p-checkbox, así que crece el
         área que se toca y la caja sigue de 20 px, centrada. */
      :host ::ng-deep .ts-chk .p-checkbox { width:var(--tap-min); height:var(--tap-min); align-items:center; justify-content:center; }
    }
    .ts-thr > th { font-size:var(--fs-xs); line-height:1.25; }
    .ts-th-de { display:block; font-size:var(--fs-micro); font-weight:400; color:var(--text-faint); }
    .ts-sub { display:block; font-size:var(--fs-xs); color:var(--text-muted); }
    /* [CSU.46] «N a nombre de un cliente» es texto aunque viva en una celda de cifra: sin la monoespaciada. */
    .num .ts-sub { font-family:var(--font-body); }
    /* [CSU.46] El nombre del cliente se lee completo (regla 6): se parte en renglones, no se corta con «…». */
    .ts-cliente { display:block; font-size:var(--fs-sm); font-weight:var(--fw-medium); color:var(--text-main); overflow-wrap:anywhere; }
    .ts-celda-detalle { min-inline-size:0; }
    .ts-block .ta-r, .ts-dia .ta-r { text-align:right; }
    .num, .ts-mono { font-family:var(--font-mono); font-variant-numeric:tabular-nums; white-space:nowrap; }
    .ts-strong { font-weight:600; }
    .ts-sub.ts-mal { color:var(--bad-soft-fg); font-weight:600; }
    .muted { color:var(--text-muted); }
    .ts-empty { display:flex; flex-wrap:wrap; align-items:center; justify-content:center; gap:var(--sp-2); padding:var(--sp-6); color:var(--text-muted); font-size:var(--fs-sm); }
    /* El día: la respuesta primero (Q.1), luego el único botón, la póliza y los tickets. */
    .ts-dia { padding:0 .85rem var(--sp-4); }
    .ts-resp { margin:0; padding:.6rem 0 .3rem; font-size:var(--fs-body); line-height:1.5; color:var(--text-main); }
    .ts-avance { display:flex; flex-wrap:wrap; align-items:center; gap:.5rem; margin:0 0 .5rem; font-size:var(--fs-sm); }
    /* [CSU.43] La barra de la selección: fija arriba del panel (.sp-body es quien desplaza), con fondo para que la lista no
       se lea a través. Primero lo marcado, después las dos acciones, abajo lo que dijo la validación. top = -1.25rem, el
       relleno de .sp-body: con top:0 se pegaba 20 px abajo y la lista asomaba por esa franja (prueba visual, Fold 7). */
    .ts-barra { position:sticky; top:-1.25rem; z-index:2; display:flex; flex-direction:column; gap:.45rem; margin:.4rem 0 .8rem; padding:.6rem .7rem;
      border:1px solid var(--border-color); border-radius:var(--r-md); background:var(--card-bg); box-shadow:var(--shadow-light); }
    /* En el celular (menos de 37.5rem = 600 px) NO es fija: con los botones apilados mide ~250 px y taparía el 30 % de la
       pantalla mientras se recorre la lista (medido a 390 px). Se queda arriba de la lista. */
    @media (max-width: 37.5rem) { .ts-barra { position:static; box-shadow:none; } }
    .ts-barra-sel { display:flex; flex-wrap:wrap; align-items:baseline; gap:.25rem .8rem; font-size:var(--fs-sm); }
    .ts-cuenta { color:var(--text-main); font-variant-numeric:tabular-nums; }
    .ts-barra-acc { display:flex; flex-wrap:wrap; gap:.5rem; }
    .ts-val { margin:0; font-size:var(--fs-xs); line-height:1.45; color:var(--text-muted); }
    .ts-val-ok { color:var(--ok-soft-fg, var(--text-main)); }
    .ts-val-aviso { color:var(--warn-soft-fg, var(--text-main)); }
    .ts-chk { width:2.75rem; text-align:center; }
    .ts-marcado > td { background:var(--overlay-selected); }
    .ts-sin-permiso { display:flex; align-items:center; gap:.4rem; margin:.2rem 0 .8rem; }
    .ts-h3 { display:flex; flex-wrap:wrap; align-items:baseline; gap:.5rem; font-size:var(--fs-sm); font-weight:700; margin:1rem 0 .4rem; }
    .ts-pie { margin-top:1rem; line-height:1.5; }
  `],
})
export class FinanzasTicketsSinFacturaComponent implements OnInit {
  readonly apartadoTabs = CORTES_ARQUEOS_TABS;
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly toast = inject(MessageService);
  private readonly confirmar = inject(ConfirmationService);
  private readonly perms = inject(PermissionsService);
  private readonly url = `${environment.apiUrl}/finance/cortes-sucursales/tickets-sin-factura`;
  private readonly location = inject(Location, { optional: true });
  private sub: Subscription | null = null;
  private subDia: Subscription | null = null;
  private subPol: Subscription | null = null;
  private readonly buscador = viewChild<ElementRef<HTMLInputElement>>('buscador');

  readonly money = money;
  readonly dmy = dmy;
  readonly plural = plural;
  readonly mesLargo = mesLargo;
  readonly queEsLaCuenta = queEsLaCuenta;
  readonly ESTADO = ESTADO;
  readonly TODAS = TODAS;
  readonly FALTAN = FALTAN;
  readonly porFecha = (_: number, r: RenglonDia) => r.fecha;
  readonly porCodigo = (_: number, r: FilaSucursal) => r.codigo;
  /** Dentro de p-table la fila no trae tipo: estos dos le ponen el tipo al índice (strict templates). */
  claseDe(c: ClaseTicketSinFactura) { return CLASE[c]; }
  causaDe(t: TicketSinFacturaDto) { return causaDeTicket(t); }
  keplerDe(e: EnKeplerUd1201) { return EN_KEPLER[e]; }
  readonly etiquetaDeConversion = etiquetaDeConversion;
  /** `[CSU.47]` Escrita, pero ya no cuenta: Kepler la dio de baja o su folio es de otro ticket. */
  fueraDeKepler(c: { en_kepler?: string } | null | undefined): boolean { return c?.en_kepler === 'de_baja' || c?.en_kepler === 'liga_rota'; }

  readonly vista = signal<Vista>('dias');
  readonly loading = signal(false);
  readonly err = signal<string | null>(null);

  // ── [CSU.35b] Los días llegan por bloques ─────────────────────────────────────────────────────────────────────
  /** La sucursal elegida: su escritura y sus días de ayer y hoy (o todos sus días, si la respuesta no dice `bloque`). */
  private readonly base = signal<{ d: TicketsSinFacturaDto; en: Date } | null>(null);
  /**
   * La sucursal que se pidió. De ella hablan el selector, la dirección y Reintentar; la que contestó antes no se pinta bajo el
   * nombre de otra (auditoría del 2026-12-29: tras un fallo, el selector decía una y las cifras eran de la anterior).
   */
  readonly sucPedida = signal<string | null>(null);
  /** La respuesta de la sucursal pedida; `null` mientras se carga o si no se pudo. */
  private readonly vigente = computed(() => {
    const b = this.base();
    return b?.d.sucursal === this.sucPedida() ? b : null;
  });
  /** Lo que contestó cada bloque de todas las sucursales (`d: null` = no se pudo cargar). */
  private readonly bloques = signal<ReadonlyMap<BloqueTickets, { d: DiasDeBloqueDto | null; en: Date }>>(new Map());
  private readonly pidiendo = signal<ReadonlySet<BloqueTickets>>(new Set());
  private subBloques: Subscription | null = null;
  readonly cargandoBloques = computed(() => this.pidiendo().size > 0);

  private diasCargados(sucursal: string, bs: readonly BloqueTickets[]) {
    return bs.flatMap((b) => this.bloques().get(b)?.d?.sucursales.filter((x) => x.sucursal === sucursal) ?? []);
  }
  /** Los bloques que necesita la vista: todos, los que completan a la sucursal o ninguno si ya llegó completa. */
  private readonly bloquesDeLaVista = computed<readonly BloqueTickets[]>(() => {
    if (this.todas()) return BLOQUES_TICKETS;
    const b = this.vigente();
    return b && !b.d.bloque ? [] : RESTO;
  });
  /** La sucursal elegida con los bloques que ya llegaron. */
  readonly data = computed<TicketsSinFacturaDto | null>(() => {
    const b = this.vigente()?.d ?? null;
    return b?.bloque ? { ...b, ...juntarBloques([b, ...this.diasCargados(b.sucursal, RESTO)]) } : b;
  });
  /** La fecha contra la que se cortaron los bloques cargados (es una sola: `cuidarLaFecha`). */
  private readonly hoyDatos = computed(() => this.base()?.d.hoy ?? [...this.bloques().values()].find((x) => x.d)?.d?.hoy ?? null);
  /** Lo que todavía les falta a las cifras: sólo cuentan los bloques que tocan el rango elegido. */
  private readonly faltantes = computed<{ cargando: BloqueTickets[]; fallaron: BloqueTickets[] }>(() => {
    const hoy = this.hoyDatos();
    const tocan = hoy ? bloquesDelRango(hoy, this.rango()) : BLOQUES_TICKETS;
    const faltan = this.bloquesDeLaVista().filter((b) => tocan.includes(b) && !this.bloques().get(b)?.d);
    const fallo = (b: BloqueTickets) => this.bloques().has(b) && !this.pidiendo().has(b);
    return { cargando: faltan.filter((b) => !fallo(b)), fallaron: faltan.filter(fallo) };
  });
  readonly bloquesFallidos = computed(() => this.faltantes().fallaron.length > 0);
  /** Renglones de espera bajo los días ya cargados, los que llenan la pantalla; los de más de un mes llegan fuera de la vista. */
  readonly diasPorLlegar = computed<readonly number[]>(() => (this.faltantes().cargando.some((b) => b !== 'antes') ? RENGLONES_DE_ESPERA : []));
  readonly cifrasCompletas = computed(() => !this.faltantes().cargando.length && !this.bloquesFallidos());
  /** Un cero sólo se dice con todas las fechas cargadas; a medias es «—». */
  siSeSabe(n: number, texto: string): string { return n || this.cifrasCompletas() ? texto : '—'; }
  readonly rotuloTotal = computed(() => (this.cifrasCompletas() ? 'Total' : 'Total parcial'));
  readonly avisoCifras = computed(() => avisoDeBloques(this.hoyDatos(), this.faltantes().cargando, this.faltantes().fallaron, this.etiquetaRango()));
  /** Sin ningún día del rango que mostrar y algo por llegar: todavía no se sabe si está vacío, y no se pinta en ceros. */
  readonly sinDiasTodavia = computed(() => {
    const d = this.enElRango();
    return d ? !d.dias.length && this.faltantes().cargando.length > 0 : this.loading();
  });
  readonly errorDias = computed(() => this.err() ?? (!this.enElRango()?.dias.length && this.bloquesFallidos() ? this.avisoCifras() : null));
  /** Lo que oye el lector de pantalla: nada mientras llegan los bloques, y uno al terminar (el error lo dice su propio aviso). */
  readonly anuncio = computed(() => {
    if (this.vista() !== 'dias' || this.faltantes().cargando.length) return '';
    if (this.todas()) return this.filasTodas().length ? this.avisoCifras() : '';
    if (!this.data() || this.errorDias()) return '';
    return `${plural(this.diasVisibles().length, 'día', 'días')}${this.filtro() === 'todos' ? '' : ` ${this.etiquetaFiltro()}`}. ${this.avisoCifras()}`;
  });
  /** La edad de lo que se ve: la de su parte más vieja. */
  readonly cargadoEn = computed<Date | null>(() => {
    const partes = this.bloquesDeLaVista().map((b) => this.bloques().get(b)).filter((x) => !!x?.d).map((x) => x!.en);
    const b = this.vigente();
    if (!this.todas() && b) partes.push(b.en);
    return partes.length ? new Date(Math.min(...partes.map((x) => x.getTime()))) : null;
  });
  readonly filtro = signal<FiltroDias>('todos');

  // ── [CSU.47] Todas las sucursales ──────────────────────────────────────────────────────────────────────────────
  readonly todas = signal(false);
  /** `[CSU.35b]` Cada sucursal con los bloques que ya llegaron; con el rango (`[CSU.48]`), sólo sus días dentro de él. */
  readonly filasTodas = computed<FilaSucursal[]>(() => {
    const hoy = this.hoyDatos();
    const tocan = hoy ? bloquesDelRango(hoy, this.rango()) : BLOQUES_TICKETS;
    const completas = this.cifrasCompletas();
    return this.opcionesSucursal().filter((o) => SUCURSALES_POS.some((s) => s.codigo === o.value)).map((o) => {
      const base = { codigo: o.value, nombre: o.label };
      const partes = this.diasCargados(o.value, tocan);
      return !partes.length && this.faltantes().cargando.length
        ? { ...base, estado: 'leyendo' as const, convertible: { tickets: 0, importe: 0 }, diaMayor: null, noSeEscribieron: 0 }
        : { ...filaDeSucursal(base, partes.length ? juntarBloques(partes) : null, this.rango()), ...(completas ? {} : { diaMayor: null }) };
    });
  });
  /** La que más tiene, primero, cuando ya están todas las fechas; mientras tanto, en el orden del selector: nada cambia de lugar. */
  readonly resumenTodas = computed(() => (this.cifrasCompletas() ? ordenarSucursales(this.filasTodas()) : this.filasTodas()));
  readonly totalTodas = computed(() => totalSucursales(this.filasTodas()));

  // ── [CSU.48] El rango de la fecha del ticket ─────────────────────────────────────────────────────────────────
  readonly rango = signal<Rango>(SIN_RANGO);
  readonly rangoSel = signal<Date[] | null>(null);
  readonly etiquetaRango = computed(() => textoDeRango(this.rango()));
  /** Tras convertir, el panel pasa al siguiente corte que tenga algo que marcar (lo dice un aviso). */
  private avanzarCorte = false;
  /** La dirección sigue a la pantalla (sucursal, día, vista, mes y filtro) sólo después de leer la que llegó. */
  private urlLista = false;

  readonly diaSel = signal<string | null>(null);
  readonly dia = signal<DiaTicketsSinFacturaDto | null>(null);
  readonly diaLoading = signal(false);
  readonly diaErr = signal<string | null>(null);
  readonly diaCargadoEn = signal<Date | null>(null);
  readonly q = signal('');
  readonly corteSel = signal('');
  readonly confirmando = signal(false);

  // ── [CSU.43] Marcar, validar y convertir ──────────────────────────────────────────────────────────────────────
  /** Los tickets marcados del día abierto (sólo los que se pueden convertir). */
  readonly seleccion = signal<TicketSinFacturaDto[]>([]);
  /** La última validación y la selección para la que se pidió: vale sólo mientras la selección sea ésa. */
  readonly validacion = signal<{ clave: string; r: ValidacionSeleccionSinFacturaDto } | null>(null);
  readonly validando = signal(false);
  /** Lo que pasó con los marcados que NO entraron al convertir, por documento (se dice en su renglón). */
  readonly noEntraron = signal<ReadonlyMap<string, VeredictoTicketDto>>(new Map());

  readonly mes = signal(new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' }).slice(0, 7));
  readonly polizas = signal<PolizasEscritasDto | null>(null);
  readonly polLoading = signal(false);
  readonly polErr = signal<string | null>(null);
  readonly polCargadoEn = signal<Date | null>(null);
  readonly exportando = signal(false);
  /** `[CSU.47]` Pólizas: la sucursal (vacío = todas) y la búsqueda por factura, ticket o póliza. */
  readonly polSuc = signal('');
  readonly polQ = signal('');

  readonly puedeConvertir = this.perms.has$(Permission.FINANCE_CORTES_CONVERTIR);

  readonly vistas = computed<SegOption[]>(() => [
    { label: 'Días por convertir', value: 'dias' },
    // [CSU.47] Sin cifra: contaba las de la sucursal de siempre y la vista cuenta las del mes de todas (2,990 contra 1,987).
    { label: 'Pólizas escritas', value: 'polizas' },
  ]);

  readonly opcionesSucursal = computed<{ label: string; value: string }[]>(() => {
    const alcance = this.base()?.d.alcance;
    // [CSU.35b] La bandeja no espera a ninguna sucursal: cualquier bloque ya dice cuáles son.
    const lista = alcance
      ? (alcance.todas ? SUCURSALES_POS : alcance.sucursales).map((s) => ({ label: s.nombre, value: s.codigo }))
      : ([...this.bloques().values()].find((x) => x.d)?.d?.sucursales ?? []).map((s) => ({ label: s.nombre, value: s.sucursal }));
    // [CSU.47] Con más de una sucursal, la bandeja de todas va primero.
    return lista.length > 1 ? [{ label: 'Todas las sucursales', value: TODAS }, ...lista] : lista;
  });

  /** `[CSU.48]` La sucursal recortada al rango: la tira, la tabla de días y su total cuentan lo mismo. */
  private readonly enElRango = computed(() => {
    const d = this.data();
    return d ? conRango(d, this.rango()) : null;
  });

  readonly resumen = computed(() => resumenTickets(this.enElRango() ?? { por_clase: {}, dias: [] }));

  /** `[CSU.46]` De lo que se puede convertir, los tickets a nombre de un cliente. */
  readonly conNombre = computed(() => (this.enElRango()?.dias ?? []).reduce((s, d) => s + (d.con_nombre?.tickets ?? 0), 0));
  /**
   * `[CSU.46]` Qué tickets ve la lista (revisión de diseño de C3: los de un cliente con nombre se leen sólo donde la
   * sucursal tiene su interruptor, y eso no se decía).
   */
  readonly universoDias = computed(() => (this.data()?.configuracion_con_nombre?.habilitada
    ? 'Se ven los tickets de contado y los de un cliente con nombre.'
    : 'Se ven los tickets de contado; los de un cliente con nombre todavía no se ven en esta sucursal.'));
  readonly vacioDias = computed(() => (this.data()?.configuracion_con_nombre?.habilitada
    ? 'Todos sus tickets de contado y los de un cliente con nombre, los de hoy incluidos, tienen una factura viva.'
    : 'Todos sus tickets de contado, los de hoy incluidos, tienen una factura viva.'));
  /** `[CSU.46]` Las cuentas de venta que en el día abierto sólo usan los tickets con nombre (la de su grupo). */
  readonly cuentasConNombre = computed(() => cuentasSoloConNombre(this.dia()?.tickets ?? []));
  readonly notaDeLaConversion = notaDeLaConversion;

  readonly nombreV1 = computed(() => (this.data()?.configuracion.sucursales_v1 ?? [])
    .map((c) => SUCURSALES_POS.find((s) => s.codigo === c)?.nombre ?? c).join(', '));

  readonly esV1 = computed(() => {
    const d = this.dia() ?? this.data();
    return !!d && d.configuracion.sucursales_v1.includes(d.sucursal);
  });

  readonly escritura = computed(() => {
    const d = this.data();
    return d ? estadoDeLaEscritura(d.configuracion, d.sucursal, d.nombre, this.nombreV1(), d.configuracion_con_nombre ?? null) : null;
  });

  /**
   * `[CSU.47]` El aviso de la escritura sólo cuando pide algo: apagada, fuera de la v1 o con tope al día. «La Suite escribe
   * en Kepler…» sin tope no decide nada y ocupaba un renglón arriba del trabajo.
   */
  readonly avisoEscritura = computed(() => {
    const e = this.escritura();
    const d = this.data();
    return e && d && (e.tono === 'aviso' || d.configuracion.tope_dia !== null) ? e : null;
  });

  readonly kpis = computed<MetricStripItem[]>(() => {
    if (!this.data()) return [];
    const r = this.resumen();
    const completas = this.cifrasCompletas();
    const nada = (texto: string) => (completas ? texto : FALTAN);
    const items: MetricStripItem[] = [
      {
        label: 'Por convertir', value: r.convertible.tickets, format: 'number', drill: 'convertible', drillLabel: 'Ver los días con tickets que se pueden convertir',
        // [CSU.46] Cuántos van a nombre de un cliente (sólo donde la sucursal los convierte).
        sub: r.convertible.tickets || completas
          ? `${money(r.convertible.importe)} con impuestos · ${plural(r.diasConvertibles, 'día', 'días')}${this.conNombre() ? ` · ${this.conNombre().toLocaleString('es-MX')} a nombre de un cliente` : ''}` : FALTAN,
      },
      {
        label: 'Ya facturados', value: r.yaFacturado.tickets, format: 'number', drill: 'ya_facturado', drillLabel: 'Ver los días con tickets ya facturados',
        sub: r.yaFacturado.tickets ? `${money(r.yaFacturado.importe)} con impuestos de saldo que Kepler sigue mostrando` : nada('ninguno'),
      },
      {
        label: 'Excluidos o por revisar', value: r.revisar.tickets, format: 'number', drill: 'revisar', drillLabel: 'Ver los días con tickets excluidos o por revisar',
        // [CSU.35c] Dice de qué se compone: ya no sólo «no cuadran» (también hay productos sin costo estándar).
        sub: r.revisar.tickets ? `${money(r.revisar.importe)} con impuestos · ${desgloseRevisar(this.enElRango()?.por_clase ?? {})}` : nada('ninguno'),
      },
      {
        label: 'Escritas por la Suite', value: r.escritas, format: 'number', drill: 'escritas', drillLabel: 'Ver las pólizas que escribió la Suite',
        sub: [r.enCurso ? `${r.enCurso.toLocaleString('es-MX')} en cola` : '', r.noSeEscribieron ? plural(r.noSeEscribieron, 'no se escribió', 'no se escribieron') : '',
          r.deBaja ? plural(r.deBaja, 'dada de baja en Kepler', 'dadas de baja en Kepler') : '', r.ligaRota ? `${r.ligaRota.toLocaleString('es-MX')} por revisar en Kepler` : '']
          .filter(Boolean).join(' · ') || nada('nada en cola'),
      },
    ];
    // [CSU.35b] Mientras falte un bloque, ninguna cifra se lee como completa, y un cero no se afirma.
    return completas ? items : items.map((x) => ({ ...x, value: x.value || '—', state: 'parcial' as const, stateNote: this.avisoCifras() }));
  });

  /** Con este orden también mientras llegan los bloques: cada uno es más viejo, así que un día con algo que convertir no cambia de lugar. */
  private readonly renglones = computed<RenglonDia[]>(() => ordenarDias((this.enElRango()?.dias ?? []).map(renglonDia)));
  readonly diasVisibles = computed(() => this.renglones().filter((r) => cumpleFiltro(r, this.filtro())));
  readonly totalDiasV = computed(() => totalDias(this.diasVisibles()));
  readonly diaSeleccionado = computed(() => this.renglones().find((r) => r.fecha === this.diaSel()) ?? null);

  readonly etiquetaFiltro = computed(() => ({ todos: '', convertible: 'con tickets por convertir', ya_facturado: 'con tickets ya facturados', revisar: 'con tickets para revisar' })[this.filtro()]);

  readonly opcionesCorte = computed(() => {
    const grupos = new Map<string, { label: string; value: string }>();
    for (const { corte } of this.dia()?.tickets ?? []) {
      if (corte) grupos.set(corte.clave, { label: this.nombreCorte(corte), value: corte.clave });
    }
    return [{ label: 'Todos los tickets del día', value: '' }, ...grupos.values()];
  });
  nombreCorte(corte: NonNullable<TicketSinFacturaDto['corte']>): string {
    const identificador = corte.folio ? `UD2301-${corte.folio}` : 'Cierre histórico';
    return `Caja ${corte.caja} · Apertura ${corte.apertura} · ${identificador}`;
  }
  readonly ticketsDelGrupo = computed(() => {
    const corte = this.corteSel();
    const tickets = this.dia()?.tickets ?? [];
    return corte ? tickets.filter((t) => t.corte?.clave === corte) : tickets;
  });
  readonly ticketsVisibles = computed<TicketSinFacturaDto[]>(() => ordenarTickets(filtrarPorBusqueda(this.ticketsDelGrupo(), this.q(), camposBuscablesDeTicket)));
  /** `[CSU.47]` Los ya facturados con la búsqueda del día. */
  readonly yaVisibles = computed(() => filtrarPorBusqueda(this.dia()?.ya_convertidos ?? [], this.q(), camposBuscablesYa));
  /** `[CSU.48]` Los renglones de total: suman todo lo que deja ver la búsqueda (todas las páginas). */
  readonly totalYa = computed(() => sumaImportes(this.yaVisibles(), (x) => x.total));
  readonly totalTickets = computed(() => {
    const ts = this.ticketsVisibles();
    return { total: sumaImportes(ts, (t) => t.total), iva: sumaImportes(ts, (t) => t.iva), ieps: sumaImportes(ts, (t) => t.ieps) };
  });
  /**
   * `[CSU.47]` Lo que pasó con un ticket ya facturado: si la Suite escribió su UD1201 y Kepler ya dijo algo de ella,
   * manda lo que dice Kepler (dada de baja, por revisar); si no, lo que dice la bitácora.
   */
  yaDe(x: DiaTicketsSinFacturaDto['ya_convertidos'][number]): { label: string; sev: Severidad; motivo: string | null } {
    const c = x.conversion;
    if (c.estado !== 'escrito' || !c.en_kepler) return estadoDeYaFacturado(c);
    const e = etiquetaDeConversion(c);
    return { label: e.label, sev: e.sev, motivo: e.nota };
  }

  readonly subtituloDia = computed(() => {
    const d = this.dia();
    return d ? `${d.nombre} · póliza en ${mesLargo(d.mes_contable)}${d.mes_pasado ? ' (mes pasado)' : ''}` : null;
  });

  /** La respuesta del día (Q.1): cuánto se puede convertir y a dónde va su póliza, o por qué no queda nada. */
  readonly respuestaDia = computed(() => {
    const d = this.dia();
    if (!d) return '';
    return respuestaDelDia(d);
  });

  /** Lo que va de la conversión del día, si hay algo en la bitácora (`[CSU.46]` el porqué de la espera, por tipo de ticket). */
  readonly avanceDia = computed(() => {
    const d = this.dia();
    return d ? avanceDelDia(d) : null;
  });

  // ── [CSU.43] ────────────────────────────────────────────────────────────────────────────────────────────────────
  readonly sel = (t: TicketSinFacturaDto): boolean => !!this.corteSel() && t.corte?.clave === this.corteSel() && seleccionable(t);
  readonly textoMarcarTodos = textoMarcarTodos;
  /** Para el «marcar todos» del encabezado de PrimeNG: deja fuera lo que no lleva casilla. */
  readonly filaSeleccionable = (row: { data: TicketSinFacturaDto; index: number }): boolean => this.sel(row.data);
  readonly seleccionables = computed(() => this.ticketsDelGrupo().filter(this.sel));
  /** Se marca y se convierte sólo en la v1, con la clave, y si el día tiene algo que convertir. */
  readonly marca = computed(() => this.esV1() && this.puedeConvertir() && this.seleccionables().length > 0);
  private readonly marcados = computed(() => new Set(this.seleccion().map((t) => t.documento)));
  readonly todosMarcados = computed(() => this.seleccionables().length > 0 && this.seleccionables().every((t) => this.marcados().has(t.documento)));
  readonly validacionVigente = computed(() => {
    const v = this.validacion();
    return !!v && this.seleccion().length > 0 && v.clave === claveSeleccion(this.seleccion());
  });
  readonly linea = computed(() => lineaDeValidacion(this.seleccion().length, this.validacion()?.r ?? null, this.validacionVigente(), (iso) => this.horaMx(iso)));
  readonly listaParaConvertir = computed(() => puedeConvertirSeleccion(this.validacion()?.r ?? null, this.validacionVigente()));
  readonly listos = computed(() => {
    const v = this.validacion()?.r;
    return v && v.ok && this.validacionVigente() ? v.listos.tickets : 0;
  });

  /** «12 marcados · $2,140.50 con impuestos», y cuántos de ellos esconde la búsqueda (siguen marcados). */
  readonly cuentaMarcados = computed(() => {
    const s = sumaTickets(this.seleccion());
    if (!s.tickets) return 'Ninguno marcado';
    const visibles = new Set(this.ticketsVisibles().map((t) => t.documento));
    const ocultos = this.seleccion().filter((t) => !visibles.has(t.documento)).length;
    return `${plural(s.tickets, 'marcado', 'marcados')} · ${money(s.importe)} con impuestos${ocultos ? ` · ${plural(ocultos, 'no se ve', 'no se ven')} con esta búsqueda` : ''}`;
  });

  /** La póliza que se muestra: la de los validados si la validación es de esta selección; si no, la de todo lo convertible. */
  readonly polizaVista = computed<{ titulo: string; asientos: AsientoEnColumnas[]; total: ReturnType<typeof totalPoliza> } | null>(() => {
    const d = this.dia();
    if (!d) return null;
    const v = this.validacion()?.r;
    const con = (titulo: string, xs: AsientoPolizaDto[]) => { const asientos = asientosEnColumnas(xs); return { titulo, asientos, total: totalPoliza(asientos) }; };
    if (v && v.ok && this.validacionVigente() && v.listos.tickets) {
      return con(`La póliza de ${plural(v.listos.tickets, 'ticket validado', 'tickets validados')}`, v.poliza);
    }
    if (this.corteSel() || !d.poliza_del_dia.length) return null;
    return con(this.marca() ? 'La póliza de todo lo convertible del día' : 'La póliza que se escribiría', d.poliza_del_dia);
  });

  /** Lo que se dice de un ticket marcado en su renglón: lo que pasó al convertir, o lo que dijo la validación vigente. */
  private readonly veredictos = computed(() => {
    const m = new Map<string, { etiqueta: string; sev: Severidad; motivo: string | null }>();
    for (const [doc, v] of this.noEntraron()) m.set(doc, { etiqueta: 'No se mandó', sev: 'danger', motivo: v.motivo });
    const val = this.validacion()?.r;
    if (val && val.ok && this.validacionVigente()) {
      for (const v of val.tickets) {
        m.set(v.documento, v.listo
          ? { etiqueta: 'Validado', sev: 'success', motivo: v.reintento ? 'No se escribió antes: se vuelve a intentar' : null }
          : { etiqueta: 'No pasa', sev: 'danger', motivo: v.motivo });
      }
    }
    return m;
  });
  veredictoDe(t: TicketSinFacturaDto) { return this.veredictos().get(t.documento) ?? null; }
  marcado(t: TicketSinFacturaDto): boolean { return this.marcados().has(t.documento); }

  /** `[CSU.47]` Las sucursales que tienen pólizas este mes, por nombre; vacío = todas. */
  readonly opcionesSucPol = computed(() => {
    const cods = [...new Set((this.polizas()?.polizas ?? []).map((x) => x.sucursal))];
    const nombre = (c: string) => SUCURSALES_POS.find((s) => s.codigo === c)?.nombre ?? c;
    return [{ label: 'Todas', value: '' }, ...cods.map((c) => ({ label: nombre(c), value: c })).sort((a, b) => a.label.localeCompare(b.label, 'es'))];
  });
  readonly polizasVisibles = computed<PolizaEscritaDto[]>(() => {
    const suc = this.polSuc();
    const rango = this.rango();
    const ps = (this.polizas()?.polizas ?? []).filter((x) => (!suc || x.sucursal === suc) && enRango(x.fecha, rango));
    return filtrarPorBusqueda(ps, this.polQ(), (x) => [x.documento, x.ticket, x.poliza === null ? '' : String(x.poliza), money(x.total), String(x.total), x.confirmado_por ?? '']);
  });

  readonly totalPolizas = computed(() => sumaImportes(this.polizasVisibles(), (x) => x.total));

  /** `[CSU.47]` Las cifras cuentan lo que se ve con el filtro: la tabla tiene que poder llegar a ellas. */
  readonly kpisPolizas = computed<MetricStripItem[]>(() => {
    const p = this.polizas();
    if (!p) return [];
    // [CSU.47] Las cifras cuentan lo que se ve con el filtro Y cuenta como escrita: una dada de baja no suma en el mes.
    const visibles = this.polizasVisibles();
    const ps = visibles.filter((x) => cuentaComoEscrita(x.en_kepler));
    const total = ps.reduce((s, x) => s + Math.round(Number(x.total) * 100), 0) / 100;
    const pasadas = ps.filter((x) => x.mes_pasado).length;
    const filtro = visibles.length !== p.polizas.length ? ` · con el filtro (${p.polizas.length.toLocaleString('es-MX')} en el mes)` : '';
    const f = p.fuera;
    return [
      { label: 'Facturas escritas', value: ps.length, format: 'number', sub: `${money(total)} con impuestos · ${mesLargo(p.mes)}${filtro}` },
      { label: 'Escritas con el mes ya pasado', value: pasadas, format: 'number', sub: pasadas ? 'su póliza aparece en un mes que ya terminó' : 'ninguna' },
      ...(f?.de_baja ? [{ label: 'Dadas de baja en Kepler', value: f.de_baja, format: 'number' as const,
        sub: `${money(this.totalFuera('de_baja'))} con impuestos · fuera del total; su póliza se borró con la baja` }] : []),
      ...(f?.liga_rota ? [{ label: 'Por revisar en Kepler', value: f.liga_rota, format: 'number' as const,
        sub: `${money(this.totalFuera('liga_rota'))} con impuestos · en Kepler el folio es de otro ticket` }] : []),
    ];
  });

  readonly opcionesMes = computed<{ label: string; value: string }[]>(() => {
    const meses = new Set<string>([this.mes(), ...(this.polizas()?.meses ?? []).map((m) => m.mes)]);
    const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' }).slice(0, 7);
    meses.add(hoy);
    return [...meses].sort().reverse().map((m) => ({ label: mesLargo(m), value: m }));
  });

  readonly vacioPolizas = computed(() => {
    const otros = (this.polizas()?.meses ?? []).filter((m) => m.mes !== this.mes());
    return otros.length ? `Hay pólizas de la Suite en ${otros.map((m) => mesLargo(m.mes)).join(', ')}.` : 'La Suite todavía no ha escrito ninguna factura no fiscal en Kepler.';
  });

  ngOnInit(): void {
    const qp = this.route?.snapshot.queryParamMap;
    const v = qp?.get('vista');
    if (v === 'polizas') this.vista.set('polizas');
    const m = qp?.get('mes');
    if (m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m)) this.mes.set(m);
    const s = qp?.get('sucursal');
    const fl = qp?.get('filtro');
    if (fl === 'convertible' || fl === 'ya_facturado' || fl === 'revisar') this.filtro.set(fl);
    if (s === TODAS) this.todas.set(true);
    const desde = qp?.get('desde') ?? null;
    const hasta = qp?.get('hasta') ?? null;
    if (fechaDeIso(desde) || fechaDeIso(hasta)) {
      const r = { desde: fechaDeIso(desde) ? desde : null, hasta: fechaDeIso(hasta) ? hasta : null };
      this.rango.set(r);
      this.rangoSel.set([fechaDeIso(r.desde ?? r.hasta), fechaDeIso(r.hasta)].filter((x): x is Date => !!x));
    }
    if (!this.todas()) this.cargar(s && /^\d{2}$/.test(s) ? s : null);
    if (this.vista() === 'polizas') this.cargarPolizas(); else this.cargarBloques(this.bloquesDeLaVista());
    const f = qp?.get('fecha');
    if (f && /^\d{4}-\d{2}-\d{2}$/.test(f) && !this.todas()) this.abrirDia(f);
    this.urlLista = true;
  }

  /**
   * `[CSU.47]` La dirección dice lo que se ve (sucursal o todas, día, vista, mes y filtro): se comparte, se recarga y vuelve
   * al mismo lugar. Antes ningún filtro quedaba en la dirección.
   */
  readonly sincronizaUrl = effect(() => {
    const p = new URLSearchParams();
    const suc = this.todas() ? TODAS : this.sucPedida();
    const vista = this.vista();
    const fecha = this.diaSel();
    const filtro = this.filtro();
    const mes = this.mes();
    const rango = this.rango();
    if (!this.urlLista || !this.location) return;
    if (rango.desde) p.set('desde', rango.desde);
    if (rango.hasta) p.set('hasta', rango.hasta);
    if (suc) p.set('sucursal', suc);
    if (vista === 'polizas') { p.set('vista', 'polizas'); p.set('mes', mes); }
    if (fecha && vista === 'dias' && !this.todas()) p.set('fecha', fecha);
    if (filtro !== 'todos') p.set('filtro', filtro);
    this.location.replaceState(this.location.path().split('?')[0], p.toString());
  });

  /** `/` enfoca el buscador del día cuando está abierto (como en las demás pestañas). */
  @HostListener('document:keydown', ['$event'])
  onKey(e: KeyboardEvent): void {
    if (e.key !== '/' || !this.diaSel()) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    e.preventDefault();
    this.buscador()?.nativeElement.focus();
  }

  /** La sucursal: su escritura y sus días de ayer y hoy. Los demás días son de `cargarBloques`. */
  cargar(sucursal: string | null = this.sucPedida()): void {
    this.sub?.unsubscribe();
    this.sucPedida.set(sucursal);
    this.loading.set(true);
    this.err.set(null);
    let params = new HttpParams();
    if (sucursal) params = params.set('sucursal', sucursal);
    // Una que no es de mostrador (sólo se llega por la dirección) no viene en los bloques: se pide completa.
    if (!sucursal || SUCURSALES_POS.some((x) => x.codigo === sucursal)) params = params.set('bloque', 'hoy');
    this.sub = this.http.get<TicketsSinFacturaDto>(this.url, { params }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => {
        this.base.set({ d, en: new Date() }); this.sucPedida.set(d.sucursal); this.loading.set(false);
        if (d.bloque) { this.cuidarLaFecha(d.hoy); if (this.vista() === 'dias') this.completarBloques(Infinity); }
        else if (!this.todas()) { this.subBloques?.unsubscribe(); this.pidiendo.set(new Set()); }
      },
      // [CSU.47] El error del servidor no se pinta tal cual (regla 20).
      error: () => { this.err.set('No se pudieron cargar los tickets sin factura.'); this.loading.set(false); },
    });
  }

  /**
   * `[CSU.35b]` Pide unos bloques de todas las sucursales y cada uno se pinta al llegar. El de más de un mes va al final: es el
   * único que pasa de 500 ms y casi todo lo suyo ya está facturado. Uno que falla lo dice y se reintenta sin tirar los demás.
   */
  private cargarBloques(cuales: readonly BloqueTickets[]): void {
    if (!cuales.length) return;
    const pide = BLOQUES_TICKETS.filter((b) => cuales.includes(b) || this.pidiendo().has(b));
    this.subBloques?.unsubscribe();
    this.pidiendo.set(new Set(pide));
    const leer = (b: BloqueTickets) => this.http.get<DiasDeBloqueDto>(`${this.url}/dias`, { params: { bloque: b } }).pipe(
      catchError(() => of(null)),
      tap((d) => {
        this.pidiendo.update((s) => new Set([...s].filter((x) => x !== b)));
        this.bloques.update((m) => new Map(m).set(b, { d, en: new Date() }));
        if (d) this.cuidarLaFecha(d.hoy);
      }),
    );
    this.subBloques = concat(merge(...pide.filter((b) => b !== 'antes').map(leer)), ...pide.filter((b) => b === 'antes').map(leer))
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe();
  }

  /** De los que necesita la vista, los que faltan, fallaron o ya se pasaron de su vigencia. */
  private completarBloques(vigencia = VIGENCIA_MS): void {
    const vigente = Date.now() - vigencia;
    this.cargarBloques(this.bloquesDeLaVista().filter((b) => {
      const x = this.bloques().get(b);
      return !this.pidiendo().has(b) && (!x?.d || x.en.getTime() < vigente);
    }));
  }

  /** Dos bloques sólo se suman si se cortaron contra la misma fecha: si cambió el día, se vuelve a cargar todo. */
  private cuidarLaFecha(hoy: string): void {
    const b = this.base()?.d;
    const fechas = [b?.bloque ? b.hoy : hoy, ...[...this.bloques().values()].map((x) => x.d?.hoy ?? hoy)];
    if (fechas.every((x) => x === hoy)) return;
    this.base.set(null);
    this.bloques.set(new Map());
    if (!this.todas()) this.cargar();
    this.cargarBloques(this.bloquesDeLaVista());
  }

  /** Sólo lo que no se pudo cargar. */
  reintentar(): void {
    if (this.err()) this.cargar();
    this.cargarBloques(this.faltantes().fallaron);
  }

  recargar(): void {
    if (this.vista() === 'polizas') this.cargarPolizas();
    else {
      if (!this.todas()) this.cargar();
      this.cargarBloques(this.bloquesDeLaVista());
    }
    if (this.diaSel()) this.cargarDia();
  }

  /** Tras convertir: la sucursal y, de los demás días, sólo el bloque del que cambió. */
  private recargarDia(sucursal: string, fecha: string): void {
    const b = this.base()?.d;
    if (sucursal === this.sucPedida()) this.cargar();
    if (!b?.bloque) return;
    const bloque = bloqueDeFecha(fecha, b.hoy);
    if (bloque !== 'hoy' || this.bloques().has('hoy')) this.cargarBloques([bloque]);
  }

  pickSucursal(s: string | null): void {
    if (!s) return;
    if (s === TODAS) {
      this.cerrarDia();
      this.todas.set(true);
      this.completarBloques();
      return;
    }
    const deTodas = this.todas();
    this.todas.set(false);
    this.completarBloques();
    if (s === this.sucPedida() && !this.err() && (this.loading() || this.data())) return;
    if (!deTodas) this.cerrarDia();
    this.filtro.set('todos');
    this.cargar(s);
  }

  /** `[CSU.47]` Desde la bandeja: abre la sucursal y, si tiene algo por convertir, su día más grande. */
  abrirSucursal(r: FilaSucursal | null | undefined): void {
    if (!r || r.estado !== 'lista') return;
    this.cerrarDia();
    this.pickSucursal(r.codigo);
    if (r.diaMayor) this.abrirDiaDe(r.codigo, r.diaMayor.fecha);
  }

  /** Abre un día de una sucursal que todavía se está cargando: el día pide su sucursal por la dirección del panel. */
  private abrirDiaDe(sucursal: string, fecha: string): void {
    this.diaSuc = sucursal;
    this.abrirDia(fecha);
  }
  private diaSuc: string | null = null;

  /** `[CSU.48]` El selector de rango: se aplica al elegir el segundo día; con uno solo, al cerrar, es ese día. */
  cambiarRango(r: Date[] | null): void {
    if (!r || !r[0]) { this.quitarRango(); return; }
    this.rangoSel.set(r);
    if (r[1]) this.rango.set({ desde: isoDeFecha(r[0]), hasta: isoDeFecha(r[1]) });
  }
  alCerrarRango(): void {
    const r = this.rangoSel();
    if (r?.[0] && !r[1]) {
      this.rangoSel.set([r[0], r[0]]);
      this.rango.set({ desde: isoDeFecha(r[0]), hasta: isoDeFecha(r[0]) });
    }
  }
  quitarRango(): void {
    this.rangoSel.set(null);
    this.rango.set(SIN_RANGO);
  }
  /** «Ver todos» de la tabla de días: quita el filtro de las cifras y el rango. */
  limpiarFiltros(): void {
    this.filtro.set('todos');
    this.quitarRango();
  }

  /** `[CSU.47]` Esc en la búsqueda con algo escrito la borra y el panel sigue abierto (antes cerraba el día y perdía las marcas). */
  limpiarBusqueda(e: Event): void {
    if (!this.q()) return;
    e.stopPropagation();
    e.preventDefault();
    this.q.set('');
  }

  ponerVista(v: Vista): void {
    this.vista.set(v);
    if (v === 'polizas' && !this.polizas() && !this.polLoading()) this.cargarPolizas();
    if (v === 'dias') this.completarBloques();
  }

  drill(clave: string | null): void {
    if (clave === 'escritas') { this.ponerVista('polizas'); return; }
    const f = (clave ?? 'todos') as FiltroDias;
    this.filtro.set(this.filtro() === f ? 'todos' : f);
  }

  abrirDia(fecha: string | null): void {
    if (!fecha) return;
    this.q.set('');
    this.dia.set(null);
    this.corteSel.set('');
    this.limpiarSeleccion();
    this.diaSel.set(fecha);
    this.cargarDia();
  }

  cerrarDia(): void {
    this.subDia?.unsubscribe();
    this.diaSel.set(null);
    this.diaSuc = null;
    this.dia.set(null);
    this.diaErr.set(null);
    this.limpiarSeleccion();
  }

  private limpiarSeleccion(): void {
    this.seleccion.set([]);
    this.validacion.set(null);
    this.noEntraron.set(new Map());
  }

  cambiarCorte(corte: string): void {
    if (corte === this.corteSel()) return;
    this.corteSel.set(corte);
    this.limpiarSeleccion();
  }

  cargarDia(): void {
    const fecha = this.diaSel();
    if (!fecha) return;
    this.subDia?.unsubscribe();
    this.diaLoading.set(true);
    this.diaErr.set(null);
    const p = new URLSearchParams({ fecha });
    const suc = this.diaSuc ?? this.sucPedida();
    if (suc) p.set('sucursal', suc);
    this.subDia = this.http.get<DiaTicketsSinFacturaDto>(`${this.url}/dia?${p.toString()}`).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => {
        // [CSU.43] La marca sigue a los tickets que todavía se pueden convertir; lo que ya entró a la cola sale solo.
        const marcados = this.marcados();
        if (!this.dia() && this.puedeConvertir() && d.configuracion.sucursales_v1.includes(d.sucursal)) this.corteSel.set(d.tickets.find((t) => t.corte && seleccionable(t))?.corte?.clave ?? '');
        else if (this.corteSel() && !d.tickets.some((t) => t.corte?.clave === this.corteSel())) this.cambiarCorte('');
        else if (this.avanzarCorte && this.corteSel() && !this.noEntraron().size
          && !d.tickets.some((t) => t.corte?.clave === this.corteSel() && seleccionable(t))) {
          // [CSU.47] El corte ya no tiene qué marcar: pasa al siguiente que sí, y lo dice.
          const sig = d.tickets.find((t) => t.corte && seleccionable(t))?.corte;
          if (sig) {
            this.cambiarCorte(sig.clave);
            this.toast.add({ severity: 'info', summary: `Sigue el corte ${this.nombreCorte(sig)}`, life: 6000 });
          }
        }
        this.avanzarCorte = false;
        this.seleccion.set(d.tickets.filter((t) => marcados.has(t.documento) && this.sel(t)));
        this.dia.set(d); this.diaCargadoEn.set(new Date()); this.diaLoading.set(false);
      },
      error: () => { this.diaErr.set('No se pudo leer el día.'); this.diaLoading.set(false); },
    });
  }

  // ── [CSU.43] Marcar, validar y convertir ──────────────────────────────────────────────────────────────────────

  /** La casilla y el «marcar todos» del encabezado: sólo entra lo que se puede convertir. Cambiar la marca anula la validación. */
  ponerSeleccion(ts: TicketSinFacturaDto[] | null | undefined): void {
    this.seleccion.set((ts ?? []).filter(this.sel));
    this.noEntraron.set(new Map());
  }

  /** Marca los tickets seleccionables del corte activo o quita sus marcas. */
  marcarTodos(): void {
    this.ponerSeleccion(this.todosMarcados() ? [] : this.seleccionables());
  }

  /** Validar: la misma regla que convertir, ahora, sin escribir. La respuesta vale para la selección que se mandó. */
  validar(): void {
    const d = this.dia();
    const marcados = this.seleccion();
    if (!d || !marcados.length || this.validando()) return;
    const clave = claveSeleccion(marcados);
    const body: ValidarSeleccionSinFacturaBody = { sucursal: d.sucursal, fecha: d.fecha, corte: this.corteSel(), tickets: marcados.map((t) => ({ caja: t.caja, folio: t.folio })) };
    this.validando.set(true);
    this.noEntraron.set(new Map());
    this.http.post<ValidacionSeleccionSinFacturaDto>(`${this.url}/validar`, body).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        if (this.dia()?.sucursal === d.sucursal && this.diaSel() === d.fecha && this.corteSel() === body.corte) {
          this.validacion.set({ clave, r });
        }
        this.validando.set(false);
      },
      error: (e) => {
        this.validando.set(false);
        this.toast.add({ severity: 'error', summary: 'No se pudo validar', detail: e?.status === 403 ? 'Tu puesto no tiene el permiso para convertir.' : 'Inténtalo otra vez; nada se escribió.', life: 9000 });
      },
    });
  }

  /** Convertir: pregunta con todo lo que cambia (cuántos, cuánto, el mes de la póliza y lo que no se manda); el botón se apaga en el primer clic. */
  pedirConversion(d: DiaTicketsSinFacturaDto): void {
    const v = this.validacion()?.r ?? null;
    if (this.confirmando() || !puedeConvertirSeleccion(v, this.validacionVigente())) return;
    this.confirmar.confirm({
      key: 'tickets-sin-factura',
      header: `Convertir a factura contado no fiscal · ${dmy(d.fecha)} de ${d.nombre}`,
      message: textoDeConvertir(d, v, dmy),
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: `Sí, convertir ${plural(v.listos.tickets, 'ticket', 'tickets')}`, rejectLabel: 'Cancelar',
      defaultFocus: 'reject',
      acceptButtonStyleClass: 'p-button-sm', rejectButtonStyleClass: 'p-button-text p-button-sm',
      accept: () => this.convertir(d, v),
    });
  }

  /** Manda SÓLO los que pasaron la validación; el servidor vuelve a decidir cada uno y devuelve los que no entraron. */
  private convertir(d: DiaTicketsSinFacturaDto, v: ValidacionHecha): void {
    if (this.confirmando() || this.validacion()?.r !== v || !this.validacionVigente()) return;
    this.confirmando.set(true);
    const body: ConfirmarDiaSinFacturaBody = {
      sucursal: d.sucursal, fecha: d.fecha, corte: this.corteSel(), tickets: v.tickets.filter((t) => t.listo).map((t) => ({ caja: t.caja, folio: t.folio })),
    };
    this.http.post<ConfirmarDiaSinFacturaDto>(`${this.url}/confirmar`, body).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.confirmando.set(false);
        this.validacion.set(null);
        const no = r.no_encolados ?? [];
        this.noEntraron.set(new Map(no.map((x) => [x.documento, x])));
        this.avanzarCorte = true;
        const noTxt = no.length ? ` ${plural(no.length, 'marcado no entró', 'marcados no entraron')}: cada uno dice por qué en su renglón.` : '';
        if (r.ok) {
          this.toast.add({
            severity: no.length ? 'warn' : 'success', life: 9000,
            summary: `${plural(r.encolados, 'ticket', 'tickets')} en cola · ${money(r.importe)} con impuestos`, detail: `${r.aviso}.${noTxt}`,
          });
        } else {
          this.toast.add({ severity: 'warn', summary: 'No se puso nada en cola', detail: `${r.motivo}.`, life: 9000 });
        }
        this.cargarDia();
        this.recargarDia(d.sucursal, d.fecha);
      },
      error: (e) => {
        this.confirmando.set(false);
        this.toast.add({ severity: 'error', summary: 'No se pudo convertir', detail: e?.status === 403 ? 'Tu puesto no tiene el permiso para convertir.' : 'Inténtalo otra vez; nada se puso en cola.', life: 9000 });
      },
    });
  }

  /** «16:42», hora de México, de 24 horas (es-MX da «4:42 p.m.» por defecto y la frase lleva sus propios dos puntos). */
  horaMx(iso: string): string {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleTimeString('es-MX', { timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  }

  pickMes(m: string | null): void {
    if (!m || m === this.mes()) return;
    this.mes.set(m);
    this.cargarPolizas();
  }

  cargarPolizas(): void {
    this.subPol?.unsubscribe();
    this.polLoading.set(true);
    this.polErr.set(null);
    this.subPol = this.http.get<PolizasEscritasDto>(`${this.url}/polizas?mes=${encodeURIComponent(this.mes())}`).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (p) => { this.polizas.set(p); this.polCargadoEn.set(new Date()); this.polLoading.set(false); },
      error: () => { this.polErr.set('No se pudieron leer las pólizas.'); this.polLoading.set(false); },
    });
  }

  fechaHora(iso: string): string {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('es-MX', { timeZone: 'America/Mexico_City', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
  }

  /** `[CSU.47]` Lo que suman las de un estado de Kepler en el mes (con impuestos). */
  totalFuera(k: 'de_baja' | 'liga_rota'): number {
    return Math.round((this.polizas()?.polizas ?? []).filter((x) => x.en_kepler === k).reduce((s, x) => s + Math.round(x.total * 100), 0)) / 100;
  }

  async exportar(): Promise<void> {
    const p = this.polizas();
    if (!p || this.exportando()) return;
    this.exportando.set(true);
    try {
      const cols = (conKepler: boolean): XlsxCol<PolizaEscritaDto>[] => [
        { header: 'Sucursal', get: (x: PolizaEscritaDto) => SUCURSALES_POS.find((s) => s.codigo === x.sucursal)?.nombre ?? x.sucursal },
        { header: 'Factura en Kepler', get: (x: PolizaEscritaDto) => x.documento },
        { header: 'Ticket', get: (x: PolizaEscritaDto) => x.ticket },
        { header: 'Fecha', get: (x: PolizaEscritaDto) => x.fecha, type: 'date' },
        { header: 'Tabla de pólizas', get: (x: PolizaEscritaDto) => x.tabla_poliza ?? '' },
        { header: 'Póliza de diario', get: (x: PolizaEscritaDto) => x.poliza, type: 'int' },
        { header: 'Total con impuestos', get: (x: PolizaEscritaDto) => x.total, type: 'money', total: true },
        { header: 'Escrita', get: (x: PolizaEscritaDto) => this.fechaHora(x.escrito_en) },
        { header: 'Mes pasado', get: (x: PolizaEscritaDto) => (x.mes_pasado ? 'sí' : 'no') },
        { header: 'Confirmó', get: (x: PolizaEscritaDto) => x.confirmado_por ?? '' },
        ...(conKepler ? [{ header: 'En Kepler', get: (x: PolizaEscritaDto) => (x.en_kepler ? EN_KEPLER[x.en_kepler].label : '') }] : []),
      ];
      // [CSU.47] El Excel sale de lo que se ve con el filtro; las dadas de baja van a su propia hoja, fuera del total.
      const visibles = this.polizasVisibles();
      const fuera = visibles.filter((x) => !cuentaComoEscrita(x.en_kepler));
      await exportXlsx(`polizas-suite-${p.mes}`, [
        {
          name: mesLargo(p.mes),
          title: `Facturas no fiscales que escribió la Suite en Kepler — pólizas de ${mesLargo(p.mes)}`,
          rows: visibles.filter((x) => cuentaComoEscrita(x.en_kepler)),
          cols: cols(false),
        },
        ...(fuera.length ? [{
          name: 'Fuera del total',
          title: `Escritas por la Suite que no cuentan en ${mesLargo(p.mes)}: dadas de baja en Kepler o por revisar`,
          rows: fuera,
          cols: cols(true),
        }] : []),
      ]);
    } finally {
      this.exportando.set(false);
    }
  }
}
