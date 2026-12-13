import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, HostListener, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import type { Subscription } from 'rxjs';
import { ConfirmationService, MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { SelectModule } from 'primeng/select';
import { TagModule } from 'primeng/tag';
import { ToastModule } from 'primeng/toast';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { InputTextModule } from 'primeng/inputtext';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { filtrarPorBusqueda } from '@megadulces/ui-web';
import { cuentaComoEscrita, type EnKeplerUd1201 } from '@megadulces/contracts';
import type {
  AsientoPolizaDto, ClaseTicketSinFactura, ConfirmarDiaSinFacturaBody, ConfirmarDiaSinFacturaDto, DiaTicketsSinFacturaDto, PolizaEscritaDto,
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
  CLASE, EN_KEPLER, ESTADO, avanceDelDia, camposBuscablesDeTicket, causaDeTicket, claveSeleccion, cuentasSoloConNombre, cumpleFiltro, desgloseRevisar, ordenarTickets,
  estadoDeLaEscritura, etiquetaDeConversion, lineaDeValidacion, mesLargo, notaDeLaConversion, ordenarDias, plural, puedeConvertirSeleccion, queEsLaCuenta, renglonDia,
  respuestaDelDia, resumenTickets, seleccionable, sumaTickets,
  textoDeConvertir, textoMarcarTodos, type FiltroDias, type RenglonDia, type Severidad, type ValidacionHecha,
} from './tickets-sin-factura.shared';

type Vista = 'dias' | 'polizas';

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
 */
@Component({
  selector: 'app-finanzas-tickets-sin-factura',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, ButtonModule, TableModule, SelectModule, TagModule, ToastModule, ConfirmDialogModule, InputTextModule, IconFieldModule,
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
          <p class="surf-page-sub">La venta de mostrador que ninguna factura cubrió, por día: qué se puede convertir en factura no fiscal y qué no, y por qué.</p>
        </div>
        <div class="ts-actions">
          <app-freshness-pill measures="fetch" [since]="vista() === 'dias' ? cargadoEn() : polCargadoEn()" />
          <app-context-help topic="tickets-sin-factura" />
          <button pButton type="button" class="p-button-sm p-button-outlined ts-tap" [loading]="loading() || polLoading()" (click)="recargar()"><span class="p-button-icon p-button-icon-left pi pi-refresh" aria-hidden="true"></span><span class="p-button-label">Actualizar</span></button>
        </div>
      </header>

      <app-page-tabs [tabs]="apartadoTabs" />

      <div class="ts-filters">
        @if (vista() === 'dias' && opcionesSucursal().length > 1) {
          <div class="ts-field"><label for="ts-suc">Sucursal</label>
            <p-select inputId="ts-suc" [options]="opcionesSucursal()" optionLabel="label" optionValue="value" [ngModel]="data()?.sucursal ?? null"
                      (onChange)="pickSucursal($event.value)" appendTo="body" class="ts-sel" /></div>
        }
        @if (vista() === 'polizas') {
          <div class="ts-field"><label for="ts-mes">Mes de la póliza</label>
            <p-select inputId="ts-mes" [options]="opcionesMes()" optionLabel="label" optionValue="value" [ngModel]="mes()"
                      (onChange)="pickMes($event.value)" appendTo="body" class="ts-sel" /></div>
        }
        <div class="ts-field ts-vista"><span class="ts-lbl" id="ts-vista-l">Ver</span>
          <app-segmented [options]="vistas()" [value]="vista()" (valueChange)="ponerVista($any($event))" ariaLabel="Qué ver" /></div>
      </div>

      @if (vista() === 'dias') {
        <app-load-state [loading]="loading() && !data()" [error]="err()" [isEmpty]="!!data() && !data()!.dias.length" emptyIcon="pi-check-circle"
                        emptyTitle="Ningún ticket sin factura en esta sucursal" [emptyHint]="vacioDias()" (retry)="cargar()">
          @if (data(); as d) {
            <app-metric-strip [items]="kpis()" [instant]="true" ariaLabel="Resumen de los tickets sin factura" [selected]="filtro() === 'todos' ? null : filtro()" (drill)="drill($event)" />
            @if (resumen().reciente.tickets) {
              <!-- [CSU.45] Sin espera de 3 días, lo único «reciente» es un ticket con fecha posterior a hoy. -->
              <p class="ts-resto">Además, {{ plural(resumen().reciente.tickets, 'ticket', 'tickets') }} con fecha posterior a hoy: su fecha se revisa en Kepler antes de convertir.</p>
            }
            @if (escritura(); as e) {
              <div class="ts-note" [class.ts-note-aviso]="e.tono === 'aviso'" role="note">
                <i class="pi" [class.pi-info-circle]="e.tono === 'info'" [class.pi-exclamation-circle]="e.tono === 'aviso'" aria-hidden="true"></i>
                <div><span>{{ e.texto }}</span>
                  @if (e.tecnico.length) { <span class="ts-tecnico">Para Sistemas: {{ e.tecnico.join(' · ') }}</span> }</div>
              </div>
            }

            <section class="ts-block dt-scope" aria-labelledby="ts-h-dias">
              <div class="ts-bh"><h2 id="ts-h-dias">Días de {{ d.nombre }}</h2>
                <span class="ts-hint" aria-live="polite">{{ plural(diasVisibles().length, 'día', 'días') }}@if (filtro() !== 'todos') { · {{ etiquetaFiltro() }} · <button type="button" class="ts-link" (click)="filtro.set('todos')">ver todos</button> } @else { · toca un día para ver sus tickets y lo que se escribiría }</span></div>
              @if (diasVisibles().length) {
                <p-table [value]="diasVisibles()" size="small" class="surf-table dt-stack" [rowHover]="true" dataKey="fecha" selectionMode="single"
                         [selection]="diaSeleccionado()" (selectionChange)="abrirDia($event?.fecha ?? null)">
                  <ng-template #header><tr class="ts-thr">
                    <th scope="col">Día del ticket</th>
                    <th scope="col" class="ta-r">Se pueden convertir <span class="ts-th-de">tickets · importe con impuestos</span></th>
                    <th scope="col">No se convierten</th>
                    <th scope="col">Conversión</th>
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
                </p-table>
              } @else {
                <div class="ts-empty"><i class="pi pi-filter-slash" aria-hidden="true"></i><span>Ningún día con este filtro.</span>
                  <button type="button" class="ts-link" (click)="filtro.set('todos')">Ver todos</button></div>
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
              <p-table [value]="p.polizas" size="small" class="surf-table dt-stack" [paginator]="p.polizas.length > 50" [rows]="50"
                       [showCurrentPageReport]="true" currentPageReportTemplate="{first}–{last} de {totalRecords}">
                <ng-template #header><tr class="ts-thr">
                  <th scope="col">Factura en Kepler</th><th scope="col">Ticket</th><th scope="col">Fecha</th><th scope="col">Póliza de diario</th>
                  <th scope="col" class="ta-r">Total con impuestos</th><th scope="col">Escrita</th></tr></ng-template>
                <ng-template #body let-x>
                  <tr>
                    <td role="cell" data-label="Factura en Kepler"><span class="ts-mono ts-strong">{{ x.documento }}</span>@if (fueraDeKepler(x)) { <p-tag [value]="keplerDe(x.en_kepler).label" [severity]="keplerDe(x.en_kepler).sev" /> }<span class="ts-sub">{{ x.sucursal | sucursal }}</span></td>
                    <td role="cell" class="ts-mono" data-label="Ticket">{{ x.ticket }}</td>
                    <td role="cell" class="num" data-label="Fecha">{{ dmy(x.fecha) }}</td>
                    <td role="cell" data-label="Póliza de diario">@if (x.poliza !== null) { <span class="ts-mono">{{ x.poliza }}</span> <span class="ts-sub">{{ x.en_kepler === 'de_baja' ? 'se borró con la baja' : x.tabla_poliza }}</span> } @else { <span class="muted">no se halló en Kepler</span> }</td>
                    <td role="cell" class="ta-r num" data-label="Total con impuestos">{{ money(x.total) }}</td>
                    <td role="cell" data-label="Escrita">{{ fechaHora(x.escrito_en) }}@if (x.mes_pasado) { <p-tag value="Mes pasado" severity="warn" /> }<span class="ts-sub">@if (x.confirmado_por) { confirmó {{ x.confirmado_por }} }</span></td>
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
                <h3 class="ts-h3">{{ pv.titulo }} <span class="ts-hint">en {{ d.tabla_poliza }}, sumada por cuenta</span></h3>
                <p-table [value]="pv.asientos" size="small" class="surf-table dt-stack">
                  <ng-template #header><tr class="ts-thr"><th scope="col">Cuenta</th><th scope="col">Qué es</th><th scope="col" class="ta-r">Cargo</th><th scope="col" class="ta-r">Abono</th></tr></ng-template>
                  <ng-template #body let-a>
                    <tr><td role="cell" class="ts-mono" data-label="Cuenta">{{ a.cuenta }}</td><td role="cell" data-label="Qué es">{{ queEsLaCuenta(a, cuentasConNombre()) }}</td>
                      <td role="cell" class="ta-r num" data-label="Cargo">@if (a.cargo_abono === 'C') { {{ money(a.importe) }} }</td>
                      <td role="cell" class="ta-r num" data-label="Abono">@if (a.cargo_abono === 'A') { {{ money(a.importe) }} }</td></tr>
                  </ng-template>
                </p-table>
              }

              <h3 class="ts-h3">{{ corteSel() ? 'Tickets del corte' : 'Tickets del día' }} <span class="ts-hint" aria-live="polite">{{ ticketsVisibles().length.toLocaleString('es-MX') }} de {{ ticketsDelGrupo().length.toLocaleString('es-MX') }}</span></h3>
              <div class="ts-field ts-buscar"><label for="ts-q">Buscar ticket <kbd class="ts-kbd" aria-hidden="true">/</kbd></label>
                <p-iconfield>
                  <p-inputicon><i class="pi pi-search" aria-hidden="true"></i></p-inputicon>
                  <input #buscador pInputText id="ts-q" type="search" class="ts-q" autocomplete="off" enterkeyhint="search" [ngModel]="q()" (ngModelChange)="q.set($event)"
                         (keydown.escape)="q.set('')" placeholder="Folio (20447), UD1001-0020447, cliente, monto…" />
                </p-iconfield>
              </div>
              @if (ticketsVisibles().length) {
                <!-- [CSU.43] dataKey: la marca sigue al ticket cuando el día se vuelve a leer; rowSelectable: «marcar todos» del
                     encabezado deja fuera lo que no se convertiría (el mismo criterio que la casilla). -->
                <p-table [value]="ticketsVisibles()" size="small" class="surf-table dt-stack" [paginator]="ticketsVisibles().length > 25" [rows]="25"
                         [showCurrentPageReport]="true" currentPageReportTemplate="{first}–{last} de {totalRecords}" dataKey="documento"
                         [selection]="seleccion()" (selectionChange)="ponerSeleccion($event)" [rowSelectable]="filaSeleccionable">
                  <ng-template #header><tr class="ts-thr">
                    @if (marca()) { <th scope="col" class="ts-chk"><p-table-header-checkbox ariaLabel="Marcar todos los que se pueden convertir (los que se ven)" /></th> }
                    <th scope="col">Ticket en Kepler</th><th scope="col" class="ta-r">Total con impuestos</th><th scope="col" class="ta-r">IVA · IEPS</th>
                    <th scope="col">Qué es</th><th scope="col">Conversión</th></tr></ng-template>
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
                </p-table>
              } @else {
                <div class="ts-empty"><span>Ningún ticket con «{{ q() }}».</span><button type="button" class="ts-link" (click)="q.set('')">Ver todos</button></div>
              }

              @if (d.ya_convertidos.length) {
                <!-- Revisión: no todos los escribió la Suite (uno pudo convertirlo una persona en Kepler): cada uno dice su estado. -->
                <h3 class="ts-h3">Ya facturados en Kepler <span class="ts-hint">la lista de Kepler ya no los ve sin factura; cada uno dice qué hizo la Suite</span></h3>
                <ul class="ts-lista">
                  @for (x of d.ya_convertidos; track x.documento) {
                    <li><span class="ts-mono">{{ x.documento }}</span>@if (x.cliente; as c) { · {{ c.nombre ?? 'clave ' + c.clave }} } → @if (x.conversion.folio) { <span class="ts-mono">UD1201-{{ x.conversion.folio }}</span> } · {{ money(x.total) }} con impuestos · <p-tag [value]="etiquetaDeConversion(x.conversion).label" [severity]="etiquetaDeConversion(x.conversion).sev" />@if (etiquetaDeConversion(x.conversion).nota; as n) { <span class="ts-sub">{{ n }}</span> }</li>
                  }
                </ul>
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
    .ts-buscar { margin:0 0 var(--sp-2); max-width:28rem; }
    .ts-buscar p-iconfield, .ts-q { width:100%; }
    .ts-kbd { font:inherit; font-family:var(--font-mono); font-size:var(--fs-micro); border:1px solid var(--border-color); border-radius:var(--r-sm); padding:0 var(--sp-1); margin-left:var(--sp-1); color:var(--text-muted); }
    app-metric-strip { display:block; margin:.6rem 0 .3rem; }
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
    .ts-lista { margin:0; padding-left:1.1rem; font-size:var(--fs-sm); line-height:1.7; }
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
  /** Dentro de p-table la fila no trae tipo: estos dos le ponen el tipo al índice (strict templates). */
  claseDe(c: ClaseTicketSinFactura) { return CLASE[c]; }
  causaDe(t: TicketSinFacturaDto) { return causaDeTicket(t); }
  keplerDe(e: EnKeplerUd1201) { return EN_KEPLER[e]; }
  readonly etiquetaDeConversion = etiquetaDeConversion;
  /** `[CSU.47]` Escrita, pero ya no cuenta: Kepler la dio de baja o su folio es de otro ticket. */
  fueraDeKepler(c: { en_kepler?: string } | null | undefined): boolean { return c?.en_kepler === 'de_baja' || c?.en_kepler === 'liga_rota'; }

  readonly vista = signal<Vista>('dias');
  readonly data = signal<TicketsSinFacturaDto | null>(null);
  readonly loading = signal(false);
  readonly err = signal<string | null>(null);
  readonly cargadoEn = signal<Date | null>(null);
  readonly filtro = signal<FiltroDias>('todos');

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

  readonly puedeConvertir = this.perms.has$(Permission.FINANCE_CORTES_CONVERTIR);

  readonly vistas = computed<SegOption[]>(() => [
    { label: 'Días por convertir', value: 'dias' },
    { label: 'Pólizas escritas', value: 'polizas', count: this.data() ? this.resumen().escritas : undefined },
  ]);

  readonly opcionesSucursal = computed<{ label: string; value: string }[]>(() => {
    const d = this.data();
    if (!d) return [];
    const lista = d.alcance.todas ? SUCURSALES_POS : d.alcance.sucursales;
    return lista.map((s) => ({ label: s.nombre, value: s.codigo }));
  });

  readonly resumen = computed(() => {
    const d = this.data();
    return resumenTickets(d ?? { por_clase: {}, dias: [] });
  });

  /** `[CSU.46]` De lo que se puede convertir, los tickets a nombre de un cliente. */
  readonly conNombre = computed(() => (this.data()?.dias ?? []).reduce((s, d) => s + (d.con_nombre?.tickets ?? 0), 0));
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

  readonly kpis = computed<MetricStripItem[]>(() => {
    if (!this.data()) return [];
    const r = this.resumen();
    return [
      {
        label: 'Por convertir', value: r.convertible.tickets, format: 'number', drill: 'convertible', drillLabel: 'Ver los días con tickets que se pueden convertir',
        // [CSU.46] Cuántos van a nombre de un cliente (sólo donde la sucursal los convierte).
        sub: `${money(r.convertible.importe)} con impuestos · ${plural(r.diasConvertibles, 'día', 'días')}${this.conNombre() ? ` · ${this.conNombre().toLocaleString('es-MX')} a nombre de un cliente` : ''}`,
      },
      {
        label: 'Ya facturados', value: r.yaFacturado.tickets, format: 'number', drill: 'ya_facturado', drillLabel: 'Ver los días con tickets ya facturados',
        sub: r.yaFacturado.tickets ? `${money(r.yaFacturado.importe)} con impuestos de saldo que Kepler sigue mostrando` : 'ninguno',
      },
      {
        label: 'Excluidos o por revisar', value: r.revisar.tickets, format: 'number', drill: 'revisar', drillLabel: 'Ver los días con tickets excluidos o por revisar',
        // [CSU.35c] Dice de qué se compone: ya no sólo «no cuadran» (también hay productos sin costo estándar).
        sub: r.revisar.tickets ? `${money(r.revisar.importe)} con impuestos · ${desgloseRevisar(this.data()?.por_clase ?? {})}` : 'ninguno',
      },
      {
        label: 'Escritas por la Suite', value: r.escritas, format: 'number', drill: 'escritas', drillLabel: 'Ver las pólizas que escribió la Suite',
        sub: [r.enCurso ? `${r.enCurso.toLocaleString('es-MX')} en cola` : '', r.noSeEscribieron ? plural(r.noSeEscribieron, 'no se escribió', 'no se escribieron') : '',
          r.deBaja ? plural(r.deBaja, 'dada de baja en Kepler', 'dadas de baja en Kepler') : '', r.ligaRota ? `${r.ligaRota.toLocaleString('es-MX')} por revisar en Kepler` : '']
          .filter(Boolean).join(' · ') || 'nada en cola',
      },
    ];
  });

  private readonly renglones = computed<RenglonDia[]>(() => ordenarDias((this.data()?.dias ?? []).map(renglonDia)));
  readonly diasVisibles = computed(() => this.renglones().filter((r) => cumpleFiltro(r, this.filtro())));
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
  readonly polizaVista = computed<{ titulo: string; asientos: AsientoPolizaDto[] } | null>(() => {
    const d = this.dia();
    if (!d) return null;
    const v = this.validacion()?.r;
    if (v && v.ok && this.validacionVigente() && v.listos.tickets) {
      return { titulo: `La póliza de ${plural(v.listos.tickets, 'ticket validado', 'tickets validados')}`, asientos: v.poliza };
    }
    if (this.corteSel() || !d.poliza_del_dia.length) return null;
    return { titulo: this.marca() ? 'La póliza de todo lo convertible del día' : 'La póliza que se escribiría', asientos: d.poliza_del_dia };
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

  readonly kpisPolizas = computed<MetricStripItem[]>(() => {
    const p = this.polizas();
    if (!p) return [];
    const cuentan = p.polizas.filter((x) => cuentaComoEscrita(x.en_kepler));
    const pasadas = cuentan.filter((x) => x.mes_pasado).length;
    const f = p.fuera;
    return [
      { label: 'Facturas escritas', value: cuentan.length, format: 'number', sub: `${money(p.total)} con impuestos · ${mesLargo(p.mes)}` },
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
    this.cargar(s && /^\d{2}$/.test(s) ? s : null);
    if (this.vista() === 'polizas') this.cargarPolizas();
    const f = qp?.get('fecha');
    if (f && /^\d{4}-\d{2}-\d{2}$/.test(f)) this.abrirDia(f);
  }

  /** `/` enfoca el buscador del día cuando está abierto (como en las demás pestañas). */
  @HostListener('document:keydown', ['$event'])
  onKey(e: KeyboardEvent): void {
    if (e.key !== '/' || !this.diaSel()) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    e.preventDefault();
    this.buscador()?.nativeElement.focus();
  }

  cargar(sucursal: string | null = this.data()?.sucursal ?? null): void {
    this.sub?.unsubscribe();
    this.loading.set(true);
    this.err.set(null);
    const qs = sucursal ? `?sucursal=${encodeURIComponent(sucursal)}` : '';
    this.sub = this.http.get<TicketsSinFacturaDto>(`${this.url}${qs}`).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => { this.data.set(d); this.cargadoEn.set(new Date()); this.loading.set(false); },
      error: (e) => { this.err.set(e?.error?.message || 'No se pudieron leer los tickets sin factura'); this.loading.set(false); },
    });
  }

  recargar(): void {
    if (this.vista() === 'polizas') this.cargarPolizas(); else this.cargar();
    if (this.diaSel()) this.cargarDia();
  }

  pickSucursal(s: string | null): void {
    if (!s || s === this.data()?.sucursal) return;
    this.cerrarDia();
    this.filtro.set('todos');
    this.cargar(s);
  }

  ponerVista(v: Vista): void {
    this.vista.set(v);
    if (v === 'polizas' && !this.polizas() && !this.polLoading()) this.cargarPolizas();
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
    const suc = this.data()?.sucursal ?? this.route?.snapshot.queryParamMap.get('sucursal');
    if (suc) p.set('sucursal', suc);
    this.subDia = this.http.get<DiaTicketsSinFacturaDto>(`${this.url}/dia?${p.toString()}`).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => {
        // [CSU.43] La marca sigue a los tickets que todavía se pueden convertir; lo que ya entró a la cola sale solo.
        const marcados = this.marcados();
        if (!this.dia() && this.puedeConvertir() && this.esV1()) this.corteSel.set(d.tickets.find((t) => t.corte && seleccionable(t))?.corte?.clave ?? '');
        else if (this.corteSel() && !d.tickets.some((t) => t.corte?.clave === this.corteSel())) this.cambiarCorte('');
        this.seleccion.set(d.tickets.filter((t) => marcados.has(t.documento) && this.sel(t)));
        this.dia.set(d); this.diaCargadoEn.set(new Date()); this.diaLoading.set(false);
      },
      error: (e) => { this.diaErr.set(e?.error?.message || 'No se pudo leer el día'); this.diaLoading.set(false); },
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
        this.toast.add({ severity: 'error', summary: 'No se pudo validar', detail: e?.error?.message || 'Inténtalo otra vez; nada se escribió.', life: 9000 });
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
        this.cargar();
      },
      error: (e) => {
        this.confirmando.set(false);
        this.toast.add({ severity: 'error', summary: 'No se pudo convertir', detail: e?.error?.message || 'Inténtalo otra vez; nada se puso en cola.', life: 9000 });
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
      error: (e) => { this.polErr.set(e?.error?.message || 'No se pudieron leer las pólizas'); this.polLoading.set(false); },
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
      const fuera = p.polizas.filter((x) => !cuentaComoEscrita(x.en_kepler));
      await exportXlsx(`polizas-suite-${p.mes}`, [
        {
          name: mesLargo(p.mes),
          title: `Facturas no fiscales que escribió la Suite en Kepler — pólizas de ${mesLargo(p.mes)}`,
          rows: p.polizas.filter((x) => cuentaComoEscrita(x.en_kepler)),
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
