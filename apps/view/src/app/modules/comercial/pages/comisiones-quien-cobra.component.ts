import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { Location } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TagModule } from 'primeng/tag';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { ToastModule } from 'primeng/toast';
import { DialogModule } from 'primeng/dialog';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { TextareaModule } from 'primeng/textarea';
import { SelectModule } from 'primeng/select';
import { DatePickerModule } from 'primeng/datepicker';
import { CheckboxModule } from 'primeng/checkbox';
import { MessageService } from 'primeng/api';
import { PageTabsComponent } from '../../../shared/components/page-tabs/page-tabs.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { ContextHelpComponent } from '../../../shared/context-help/context-help.component';
import { ManualLinkComponent } from '../../../shared/components/manual-link/manual-link.component';
import { SegmentedComponent, SegOption } from '../../../shared/components/segmented/segmented.component';
import { RUTA_DIRECTA_TABS } from '../ruta-directa-tabs';
import { COMISIONES_REGLAS, tabsDeComisiones } from './comisiones-tabs';
import { ComisionesDefinicionesStore, ComisionesReglasFaltantesComponent } from '../components/comisiones-reglas-faltantes.component';
import {
  aIso, CODIGO_VECINAL, compararParaOrden, dia, money, motivoComisiones, ordenarFilas, pct, pctSupervisorVigente, sumaEnCentavos,
  zonaCorta,
} from './comisiones-comun';
import { filtrarPorBusqueda } from '@megadulces/ui-web';
import { parseLocalDate } from '../../../core/utils/mx-date';
import {
  ComercialService, CommissionUniverseRow, EscalasRD, FamiliaTabulador, PadronAvisoPagadas, PadronRuta,
  SupervisorNomina,
} from '../comercial.service';
import { Permission } from '../../../core/constants/permissions';
import { nombrePropio } from '@megadulces/contracts/personas/nombre-propio';
import { PermissionsService } from '../../../core/services/permissions.service';

/**
 * `[RD.C3.1]` Quién cobra comisión de Ruta Directa: el padrón editable, la nómina de banco de los
 * supervisores y las rutas que lo contradicen. Salió de `comercial-comisiones.component.ts`, donde
 * era una vista del conmutador: es un catálogo, con su propia vigencia, y no depende de la quincena.
 *
 * ⭐ `?alta=<ruta>` abre el alta con la ruta y la familia vecinal puestas: es como llega aquí el
 * botón «Darla de alta» de la quincena.
 */
@Component({
  selector: 'app-comisiones-quien-cobra',
  standalone: true,
  imports: [ButtonModule, InputTextModule, TextareaModule, SelectModule, DatePickerModule, CheckboxModule, PageTabsComponent, ContextHelpComponent, ManualLinkComponent, SegmentedComponent, FormsModule, TagModule, TableModule, LoadStateComponent, ToastModule, DialogModule, InputNumberModule, ComisionesReglasFaltantesComponent],
  providers: [MessageService, ComisionesDefinicionesStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './comisiones.css',
  template: `
    <div class="cm-page">
      <p-toast />

      <!-- [RD.84] Alta y edicion del padron. Un solo dialogo para los dos actos: dar de baja es
           editar con fecha y motivo, no un boton aparte — tenerlo aparte invitaba a la baja sin
           motivo, que es la que se traga la historia entera ([RD.84.0], $19,096.84).

           Poka-yoke (§10): el envio esta deshabilitado mientras falte algo, en vez de dejar
           cometer el error y reportarlo. Von Restorff: la baja NO comparte color con guardar. -->
      <p-dialog [(visible)]="padronAbierto" [modal]="true" [draggable]="false"
                [style]="{ width: '34rem' }"
                [header]="padronEditando() ? ('Ruta ' + padronEditando()!.route_code) : 'Dar de alta una ruta'">
        <form class="cm-form" (ngSubmit)="guardarPadron()">
          @if (!padronEditando()) {
            <div class="cm-campo">
              <span id="q-ruta">Ruta</span>
              <p-select name="route_code" [options]="opRuta()" optionLabel="label" optionValue="value"
                        [ngModel]="fRuta() || null" (ngModelChange)="fRuta.set($event ?? '')"
                        [editable]="true" placeholder="Elige o escribe el código"
                        ariaLabelledBy="q-ruta" size="small" appendTo="body" />
            </div>
            <!-- [RD.103.2] La familia decide con qué tabulador cobra. Un código vecinal no la deduce (2V001 cobra
                 con el de Ruta Directa), así que se pide; para los demás, Ruta Directa es lo que ya había. -->
            <div class="cm-campo">
              <span>Cobra con el tabulador de</span>
              <app-segmented [options]="familiasPadron" [value]="fFamilia() ?? ''"
                             (valueChange)="elegirFamiliaAlta($event)"
                             ariaLabel="Con qué tabulador cobra" />
              @if (familiaFaltante()) {
                <small class="cm-muted">La {{ fRuta().trim() }} es vecinal: di con cuál tabulador cobra.</small>
              }
            </div>
          }

          <p class="cm-form-sep">Quién</p>
          <label class="cm-campo"><span>Chofer</span>
            <input pInputText pSize="small" type="text" name="chofer" autocomplete="off" [(ngModel)]="fChofer" /></label>
          <div class="cm-campo"><span id="q-sup">Supervisor</span>
            <p-select name="supervisor" [options]="opSupervisor()" [(ngModel)]="fSupervisor" [editable]="true"
                      placeholder="Elige o escribe el nombre" ariaLabelledBy="q-sup" size="small" appendTo="body" /></div>
          <div class="cm-campo"><span id="q-zona">Zona</span>
            <p-select name="zona" [options]="opZona()" [(ngModel)]="fZona" [editable]="true"
                      placeholder="Elige o escribe la zona" ariaLabelledBy="q-zona" size="small" appendTo="body" /></div>

          <p class="cm-form-sep">Cuánto se le descuenta</p>
          <label class="cm-campo">
            <span>Nómina de banco por catorcena</span>
            <p-inputnumber name="nomina" mode="decimal" prefix="$" locale="es-MX" [min]="0"
                           [minFractionDigits]="2" [maxFractionDigits]="2" size="small" [(ngModel)]="fNomina" />
            <small class="cm-muted">Se resta de su comisión.</small>
          </label>

          <p class="cm-form-sep">Desde cuándo y hasta cuándo</p>
          <label class="cm-campo" for="q-desde">
            <span>Empieza a cobrar</span>
            <p-datepicker inputId="q-desde" name="desde" [ngModel]="fDesdeFecha()" (ngModelChange)="fDesde.set(aIso($event))"
                          dateFormat="dd/mm/yy" [showIcon]="true" [showClear]="!!padronEditando()" size="small" appendTo="body" [fluid]="true" />
            @if (padronEditando()) { <small class="cm-muted">Vacío: desde siempre.</small> }
          </label>
          @if (padronEditando()) {
            <div class="cm-campo cm-campo--check">
              <p-checkbox inputId="q-activo" name="activo" [binary]="true" [(ngModel)]="fActivo" />
              <label for="q-activo">Sigue activa</label>
            </div>
            @if (esBaja() || fHasta()) {
              <label class="cm-campo" for="q-hasta">
                <span>Último día en que cobra</span>
                <p-datepicker inputId="q-hasta" name="hasta" [ngModel]="fHastaFecha()" (ngModelChange)="fHasta.set(aIso($event))"
                              dateFormat="dd/mm/yy" [showIcon]="true" [showClear]="true" size="small" appendTo="body" [fluid]="true" />
                <small class="cm-muted">Si cae a media catorcena, esa catorcena se paga entera.</small>
              </label>
            }
          }

          <label class="cm-campo">
            <span>Motivo {{ esBaja() ? 'de la baja' : '(opcional)' }}</span>
            <textarea pTextarea name="notes" rows="2" [(ngModel)]="fNotas"></textarea>
          </label>

          @if (padronAviso(); as a) {
            <div class="cm-gate bad" role="alert">
              <strong><i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
                Toca {{ a.quincenas }} {{ a.quincenas === 1 ? 'catorcena ya pagada' : 'catorcenas ya pagadas' }}</strong>
              <p class="cm-micro">{{ a.detalle }}: <strong>{{ a.pagado }}</strong>. Lo pagado no cambia, pero si se vuelven a calcular saldrían distintas.</p>
              <div class="cm-campo cm-campo--check">
                <p-checkbox inputId="q-confirmar" name="confirmar" [binary]="true" [(ngModel)]="fConfirmar" />
                <label for="q-confirmar">Sí, es lo que estoy corrigiendo</label>
              </div>
            </div>
          }

          @if (padronErr(); as e) {
            <p class="cm-err" role="alert"><i class="pi pi-times-circle" aria-hidden="true"></i> {{ e }}</p>
          }

          <div class="cm-form-pie">
            <button type="button" pButton severity="secondary" [text]="true" size="small" (click)="padronAbierto.set(false)">Cancelar</button>
            <button type="submit" pButton size="small" [severity]="esBaja() ? 'danger' : 'primary'" [disabled]="!formOk() || padronGuardando()">
              {{ padronGuardando() ? 'Guardando…' : (esBaja() ? 'Dar de baja' : 'Guardar ruta') }}
            </button>
          </div>
        </form>
      </p-dialog>
      <app-page-tabs [tabs]="tabsRD" />
      <app-page-tabs [tabs]="tabsComisiones" variant="underline" ariaLabel="Secciones de comisiones" />
      <app-page-tabs class="cm-reglas" [tabs]="tabsReglas" ariaLabel="Reglas de comisiones" />
      <header class="cm-head">
        <div>
          <h1>Quién cobra comisión</h1>
          <p class="cm-sub">Las rutas que cobran, su chofer, su supervisor y lo que se les descuenta por nómina.</p>
        </div>
        <div class="cm-head-der">
          <app-manual-link manual="comisiones" titulo="Quién cobra comisión" ancla="paso-2" />
          <app-context-help topic="comisiones-rd" />
        </div>
        @if (puedeGestionar()) {
          <button type="button" pButton size="small" (click)="abrirAlta()">
            <i class="pi pi-plus" aria-hidden="true"></i> Dar de alta una ruta
          </button>
        }
      </header>

      <!-- Lo que frena la catorcena va primero: sin esta nómina el servidor no deja autorizar. -->
      <section class="cm-sec cm-sec--primera" aria-labelledby="q-sup-tit">
        <h2 class="cm-sec-tit" id="q-sup-tit">Nómina de banco de los supervisores</h2>
        <p class="cm-sub">
          @if (supSinNomina(); as n) {
            <strong class="cm-neg">{{ n === 1 ? 'Falta una' : 'Faltan ' + n }}.</strong> Sin ella no se puede autorizar la catorcena.
          } @else { Se le resta a cada supervisor de su {{ pctSupervisor() }} de las comisiones de sus rutas. }
        </p>
        <app-load-state [loading]="cargandoSup()" [error]="supErrCarga()" (retry)="cargarSupervisores()"
                        errorTitle="No se pudo leer la nómina de los supervisores" [skeletonRows]="3"
                        [isEmpty]="!nominasSup().length" emptyIcon="pi-users" emptyTitle="Ninguna ruta tiene supervisor"
                        emptyHint="Asígnalo al editar la ruta.">
          <div class="cm-table-wrap dt-scope">
            <p-table [value]="nominasSup()" dataKey="nombre" size="small" [rowHover]="true"
                     selectionMode="single" [(selection)]="filaSupSel" [customSort]="true" (sortFunction)="ordenar($event)"
                     class="surf-table surf-table--plain dt-stack">
              <ng-template #header>
                <tr>
                  <th scope="col" pSortableColumn="nombre">Supervisor <p-sort-icon field="nombre" /></th>
                  <th scope="col">Rutas</th>
                  <th scope="col" class="comm-num" pSortableColumn="nomina_banco">Nómina por catorcena <p-sort-icon field="nomina_banco" /></th>
                  <th scope="col" pSortableColumn="valid_from">Desde <p-sort-icon field="valid_from" /></th>
                  <th scope="col"><span class="sr-only">Acciones</span></th>
                </tr>
              </ng-template>
              <ng-template #body let-s>
                <tr [pSelectableRow]="s" [class.cm-fila-baja]="!s.activo">
                  <td role="cell" data-label="Supervisor">{{ nombrePropio(s.nombre) }}</td>
                  <td role="cell" data-label="Rutas" class="cm-muted cm-mono">{{ s.rutas.join(', ') }}</td>
                  <td role="cell" data-label="Nómina por catorcena" class="comm-num">
                    @if (s.nomina_banco !== null) { {{ money(s.nomina_banco) }} }
                    @else if (s.activo) { <strong class="cm-neg">Falta</strong> }
                    @else { <span class="cm-muted">No hace falta</span> }
                  </td>
                  <td role="cell" data-label="Desde">{{ s.valid_from ? dia(s.valid_from) : '—' }}</td>
                  <td role="cell" data-label="Acciones">
                    @if (puedeGestionar() && s.activo) {
                      <button type="button" pButton severity="secondary" [text]="true" size="small" (click)="abrirNomina(s)"
                              [attr.aria-label]="(s.nomina_banco === null ? 'Capturar' : 'Cambiar') + ' la nómina de ' + nombrePropio(s.nombre)">
                        {{ s.nomina_banco === null ? 'Capturar' : 'Cambiar' }}
                      </button>
                    }
                  </td>
                </tr>
              </ng-template>
              <ng-template #footer>
                <tr class="cm-total">
                  <td colspan="2">Total · {{ nominasCapturadas() }} de {{ supActivos() }} capturadas</td>
                  <td class="comm-num" data-label="Nómina por catorcena">{{ nominasCapturadas() ? money(totalNomina()) : '—' }}</td>
                  <td colspan="2"></td>
                </tr>
              </ng-template>
            </p-table>
          </div>
        </app-load-state>
      </section>

      <section class="cm-sec" aria-labelledby="q-padron-tit">
        <div class="cm-sec-cab">
          <h2 class="cm-sec-tit" id="q-padron-tit">Rutas con comisión
            <span class="cm-muted cm-micro">{{ cuantasCobran() }}</span></h2>
          <input pInputText pSize="small" type="search" class="cm-buscar" enterkeyhint="search" autocomplete="off"
                 placeholder="Buscar ruta, chofer, supervisor o zona" aria-label="Buscar en las rutas con comisión"
                 [ngModel]="busqueda()" (ngModelChange)="busqueda.set($event)" />
        </div>
        <app-load-state [loading]="cargandoPadron()" [error]="padronErrCarga()" (retry)="cargarPadron()"
                        errorTitle="No se pudieron leer las rutas" [isEmpty]="!padronFilas().length"
                        emptyIcon="pi-users" emptyTitle="Ninguna ruta cobra comisión"
                        emptyHint="Agrega la primera con «Dar de alta una ruta».">
          <div class="cm-table-wrap dt-scope">
            <p-table [value]="padronVisible()" dataKey="id" size="small" [rowHover]="true"
                     selectionMode="single" [(selection)]="filaSel" [customSort]="true" (sortFunction)="ordenar($event)"
                     class="surf-table surf-table--plain surf-table--sticky surf-table--frozen-first dt-stack">
              <ng-template #header>
                <tr>
                  <th scope="col" pSortableColumn="route_code">Ruta <p-sort-icon field="route_code" /></th>
                  <th scope="col" pSortableColumn="chofer_nombre">Chofer <p-sort-icon field="chofer_nombre" /></th>
                  <th scope="col" pSortableColumn="supervisor_nombre">Supervisor <p-sort-icon field="supervisor_nombre" /></th>
                  <th scope="col" pSortableColumn="zonaVista">Zona <p-sort-icon field="zonaVista" /></th>
                  <th scope="col" class="comm-num" pSortableColumn="nomina_banco">Nómina de banco <p-sort-icon field="nomina_banco" /></th>
                  <th scope="col" pSortableColumn="activo_desde">Cobra <p-sort-icon field="activo_desde" /></th>
                  <th scope="col" class="comm-num" pSortableColumn="pagado_historico">Ya pagado <p-sort-icon field="pagado_historico" /></th>
                  <th scope="col"><span class="sr-only">Acciones</span></th>
                </tr>
              </ng-template>
              <ng-template #body let-p>
                <tr [pSelectableRow]="p" [class.cm-fila-baja]="!p.activo">
                  <td role="cell" data-label="Ruta" class="cm-mono">{{ p.route_code }}</td>
                  <td role="cell" data-label="Chofer">@if (p.chofer_nombre) { {{ nombrePropio(p.chofer_nombre) }} } @else { <span class="cm-neg">sin chofer</span> }</td>
                  <td role="cell" data-label="Supervisor">{{ nombrePropio(p.supervisor_nombre) || '—' }}</td>
                  <td role="cell" data-label="Zona">{{ p.zonaVista }}</td>
                  <td role="cell" data-label="Nómina de banco" class="comm-num">{{ money(p.nomina_banco) }}</td>
                  <td role="cell" data-label="Cobra">{{ vigencia(p) }}</td>
                  <td role="cell" data-label="Ya pagado" class="comm-num">{{ p.quincenas_pagadas ? money(p.pagado_historico) : '—' }}</td>
                  <td role="cell" data-label="Acciones">
                    @if (puedeGestionar()) {
                      <button type="button" pButton severity="secondary" [text]="true" size="small" (click)="abrirEdicion(p)"
                              [attr.aria-label]="'Editar la ruta ' + p.route_code">Editar</button>
                    }
                  </td>
                </tr>
              </ng-template>
              <ng-template #emptymessage>
                <tr><td colspan="8" class="cm-empty">Ninguna ruta coincide con «{{ busqueda() }}».
                  <button type="button" pButton severity="secondary" [text]="true" size="small" (click)="busqueda.set('')">Quitar la búsqueda</button></td></tr>
              </ng-template>
              <!-- La nómina no se suma: mezclaría rutas activas con bajas. -->
              <ng-template #footer>
                <tr class="cm-total">
                  <td colspan="6">Total · {{ padronVisible().length }} {{ padronVisible().length === 1 ? 'ruta' : 'rutas' }}</td>
                  <td class="comm-num" data-label="Ya pagado">{{ money(totalPagado()) }}</td>
                  <td></td>
                </tr>
              </ng-template>
            </p-table>
          </div>
        </app-load-state>
      </section>

      <!-- [RD.80] Mira la venta de cada ruta de los últimos 30 días, no la catorcena. -->
      <section class="cm-sec" aria-labelledby="q-raro-tit">
        <h2 class="cm-sec-tit" id="q-raro-tit">Rutas por revisar
          @if (padronHallazgos().length) { <span class="cm-muted cm-micro">{{ padronHallazgos().length }}</span> }</h2>
        <p class="cm-sub">Cobran y no han vendido, o venden y no cobran. Venta de los últimos 30 días.</p>
        <app-load-state [loading]="cargandoUniverso()" [error]="universoErr()" (retry)="cargarUniverso()"
                        errorTitle="No se pudieron comparar las rutas con su venta" [skeletonRows]="3"
                        [isEmpty]="!padronHallazgos().length" emptyIcon="pi-check"
                        emptyTitle="Nada por revisar"
                        emptyHint="Toda ruta que cobra tiene venta reciente, y toda ruta que vende cobra.">
          <div class="cm-table-wrap dt-scope">
            <p-table [value]="padronHallazgos()" dataKey="route_code" size="small" [rowHover]="true"
                     selectionMode="single" [(selection)]="filaRaraSel" [customSort]="true" (sortFunction)="ordenar($event)"
                     class="surf-table surf-table--plain surf-table--frozen-first dt-stack">
              <ng-template #header>
                <tr>
                  <th scope="col" pSortableColumn="route_code">Ruta <p-sort-icon field="route_code" /></th>
                  <th scope="col" pSortableColumn="chofer_nombre">Chofer <p-sort-icon field="chofer_nombre" /></th>
                  <th scope="col" pSortableColumn="problema">Qué pasa <p-sort-icon field="problema" /></th>
                  <th scope="col" pSortableColumn="ultimo_dia_con_dato">Última venta <p-sort-icon field="ultimo_dia_con_dato" /></th>
                  <th scope="col" class="comm-num" pSortableColumn="subtotal_30d">Subtotal sin impuestos <p-sort-icon field="subtotal_30d" /></th>
                </tr>
              </ng-template>
              <ng-template #body let-r>
                <tr [pSelectableRow]="r">
                  <td role="cell" data-label="Ruta" class="cm-mono">{{ r.route_code }}</td>
                  <td role="cell" data-label="Chofer">{{ nombrePropio(r.chofer_nombre) || '—' }}</td>
                  <td role="cell" data-label="Qué pasa"><p-tag [severity]="sevProblema(r.problema)" [value]="etiquetaProblema(r.problema)" /></td>
                  <td role="cell" data-label="Última venta">{{ r.ultimo_dia_con_dato ? dia(r.ultimo_dia_con_dato) + ' · ' + etiquetaFuente(r) : 'Sin ventas' }}</td>
                  <td role="cell" data-label="Subtotal sin impuestos" class="comm-num">{{ money(r.subtotal_30d) }}</td>
                </tr>
              </ng-template>
              <ng-template #footer>
                <tr class="cm-total">
                  <td colspan="4">Total · {{ padronHallazgos().length }} {{ padronHallazgos().length === 1 ? 'ruta' : 'rutas' }}</td>
                  <td class="comm-num" data-label="Subtotal sin impuestos">{{ money(totalPorRevisar()) }}</td>
                </tr>
              </ng-template>
            </p-table>
          </div>
        </app-load-state>
      </section>

      <app-comisiones-reglas-faltantes vista="padron" />

      <p-dialog [visible]="!!nominaDe()" (visibleChange)="$event ? null : cerrarNomina()" [modal]="true" [draggable]="false"
                [style]="{ width: '28rem' }" [header]="'Nómina de banco · ' + nombrePropio(nominaDe()?.nombre)">
        @if (nominaDe(); as s) {
          <form class="cm-form" (ngSubmit)="guardarNomina(s)">
            <label class="cm-campo"><span>Nómina por catorcena</span>
              <p-inputnumber name="nmonto" mode="decimal" prefix="$" locale="es-MX" [min]="0" [minFractionDigits]="2" [maxFractionDigits]="2"
                             size="small" [ngModel]="nMonto()" (ngModelChange)="nMonto.set($event)" /></label>
            <label class="cm-campo" for="n-desde"><span>Aplica desde</span>
              <p-datepicker inputId="n-desde" name="ndesde" [ngModel]="nDesdeFecha()" (ngModelChange)="nDesde.set(aIso($event))"
                            dateFormat="dd/mm/yy" [showIcon]="true" size="small" appendTo="body" [fluid]="true" />
              <small class="cm-muted">El primer día de la catorcena en que empieza a descontarse.</small></label>
            @if (supervisoresErr(); as e) {
              <p class="cm-err" role="alert"><i class="pi pi-times-circle" aria-hidden="true"></i> {{ e }}</p>
            }
            <div class="cm-form-pie">
              <button type="button" pButton severity="secondary" [text]="true" size="small" (click)="cerrarNomina()">Cancelar</button>
              <button type="submit" pButton size="small" [disabled]="nMonto() === null || !nDesde() || !!guardandoNomina()">
                {{ guardandoNomina() ? 'Guardando…' : 'Guardar nómina' }}
              </button>
            </div>
          </form>
        }
      </p-dialog>
    </div>
  `,
})
export class ComisionesQuienCobraComponent {
  readonly nombrePropio = nombrePropio;
  private readonly api = inject(ComercialService);
  private readonly perms = inject(PermissionsService);
  private readonly toast = inject(MessageService);

  readonly tabsRD = RUTA_DIRECTA_TABS;
  readonly tabsComisiones = tabsDeComisiones('/comercial/comisiones/quien-cobra');
  readonly tabsReglas = COMISIONES_REGLAS;
  readonly puedeGestionar = computed(() => this.perms.has(Permission.COMMERCIAL_COMMISSIONS_GESTIONAR));
  readonly money = money;
  readonly dia = dia;
  readonly pct = pct;

  /** El % del supervisor lo dice el tabulador vigente de Ruta Directa. */
  private readonly escalas = signal<EscalasRD | null>(null);
  readonly pctSupVigente = computed(() => pctSupervisorVigente(this.escalas()));

  constructor() {
    this.cargarUniverso();
    this.cargarPadron();
    this.api.commissionScales().subscribe({ next: (e) => this.escalas.set(e), error: () => this.escalas.set(null) });
    const alta = inject(ActivatedRoute).snapshot.queryParamMap.get('alta');
    if (alta) {
      // Se quita de la dirección en cuanto se lee: si se quedaba, recargar o volver con «Atrás»
      // reabría el alta de una ruta ya dada de alta, y el servidor contestaba que ya existe.
      inject(Location).replaceState('/comercial/comisiones/quien-cobra');
      if (this.puedeGestionar()) this.pedidaPorEnlace = alta;
    }
  }

  /**
   * `[RD.80]` El problema en palabras de quien paga, no en las de la vista.
   *
   * ⛔ Sin esto la pantalla publicaría `cobra_sin_fuente`, que es vocabulario de la base. El
   * usuario de esta pantalla autoriza una nómina: tiene que leer qué está mal, no cómo se llama
   * la columna.
   */
  etiquetaProblema(p: string | null): string {
    switch (p) {
      case 'cobra_sin_fuente':  return 'Cobra y no tiene venta reciente';
      case 'fuente_rezagada':   return 'Le faltan días de venta';
      case 'vende_sin_cobrar':  return 'Vende y no cobra';
      case 'vecinal_sin_tabulador': return 'Vecinal que vende y no cobra';
      case 'dato_imposible':    return 'Trae venta con fecha futura';
      default:                  return '—';
    }
  }

  sevProblema(p: string | null): 'danger' | 'warn' | 'info' | 'secondary' {
    if (p === 'cobra_sin_fuente') return 'danger';
    if (p === 'fuente_rezagada' || p === 'dato_imposible') return 'warn';
    if (p === 'vende_sin_cobrar') return 'secondary';
    return 'secondary';
  }

  /**
   * ⛔ `sin_fuente` NO se pinta como «hace mucho»: son dos cosas distintas. Una ruta sin ninguna
   * fila nunca reportó, y `dias_sin_dato` viene NULL justamente para no dibujar un cero que se
   * leería como «reportó hoy» (ADR-056).
   */
  etiquetaFuente(r: CommissionUniverseRow): string {
    if (r.fuente_estado === 'sin_fuente') return 'sin fuente';
    if (r.dias_sin_dato == null) return 'sin dato';
    if (r.dias_sin_dato === 0) return 'hoy';
    return r.dias_sin_dato === 1 ? 'hace 1 día' : `hace ${r.dias_sin_dato} días`;
  }

  // ── `[RD.71/RD.80]` El padrón — quién cobra y si su fuente sigue viva ─────────────────────
  //
  // ⛔ **`GET /commissions/universe` existía desde `[RD.17]` y NO tenía un solo consumidor en el
  // frontend.** El universo se derivaba, se publicaba y la pantalla nunca lo mostraba — por eso
  // la 321 pudo pasar **139 días** cobrando sin vender y nadie lo vio. La pestaña «No comisionan»
  // no servía: sale de las LÍNEAS DE LA CORRIDA, o sea del espejo del libro, y el libro no tiene
  // filas para las rutas nuevas (2V001, 2V003) ni para una ruta que dejó de aparecer.
  //
  // Esta pestaña no mira la corrida: mira el padrón entero, exista o no la quincena.

  readonly padron = signal<CommissionUniverseRow[]>([]);

  /**
   * ⛔ `[RD.84]` **Se llamaba `cargarPadron()` y carga el UNIVERSO**, que es otra cosa: todas las
   * rutas que existen según el ERP, comisionen o no. El padrón editable —las filas de
   * `commission_route_config`— lo carga `cargarPadron()` de verdad, que ahora existe. Dos
   * métodos con el mismo nombre en una clase de 2,000 líneas **no dan error: gana el último**,
   * y la pestaña habría quedado leyendo la lista equivocada en silencio.
   */
  readonly cargandoUniverso = signal(true);
  readonly universoErr = signal<string | null>(null);

  cargarUniverso(): void {
    this.cargandoUniverso.set(true);
    this.universoErr.set(null);
    this.api.commissionUniverse().subscribe({
      next: (u) => { this.padron.set(u ?? []); this.cargandoUniverso.set(false); },
      // ⛔ `[RD.C3.1]` Ya no se traga: en la quincena el error escondía una pestaña; en su pantalla
      // propia dejaría una lista vacía que se lee como «todo cuadra» (ADR-056).
      error: (e) => { this.padron.set([]); this.universoErr.set(motivoComisiones(e, 'comparar las rutas con su venta')); this.cargandoUniverso.set(false); },
    });
  }

  /**
   * ⭐ Las filas que contradicen al padrón, y nada más. Dos hechos distintos, y por eso van con
   * `problema` explícito en vez de mezclarse en una lista de «rutas raras»:
   *
   *  · `cobra_sin_fuente` — comisiona y su fuente no da señal. Es dinero que se va a calcular
   *    sobre nada: el tabulador es un acantilado, así que «sin días» no paga «un poco menos»,
   *    paga CERO.
   *  · `vecinal_sin_tabulador` — `[RD.107]` vecinal que vende. Las vecinales SÍ comisionan (Edgar,
   *    2026-11-04) y el libro no les pagó ninguna quincena: el cálculo no tiene su regla.
   *  · `vende_sin_cobrar` — cualquier otra que no comisiona y sí vende. Con el monto al lado la
   *    exclusión se puede revisar; sin él es una lista de códigos raros que nadie mira.
   *  · `dato_imposible` — trae venta con fecha futura.
   */
  readonly padronHallazgos = computed(() => this.padron()
    .map((r) => ({
      ...r,
      subtotal_30d: Number(r.subtotal_30d),
      problema: r.comisiona && (r.fuente_estado === 'muerta' || r.fuente_estado === 'sin_fuente')
        ? 'cobra_sin_fuente'
        : r.tiene_dato_futuro ? 'dato_imposible'
          // [RD.107] Las vecinales SÍ comisionan (Edgar, 2026-11-04): no es una exclusión
          // correcta, es una regla que el cálculo no tiene. Se dicen aparte de lo demás.
          : !r.comisiona && Number(r.subtotal_30d) > 0
            ? (r.route_kind === 'vecinal' ? 'vecinal_sin_tabulador' : 'vende_sin_cobrar')
            : r.comisiona && r.fuente_estado === 'rezagada' ? 'fuente_rezagada' : null,
    }))
    .filter((r) => r.problema !== null)
    // Lo que cobra sin fuente primero: es lo único de esta lista que mueve un depósito.
    .sort((a, b) => {
      const peso = (p: string | null) =>
        p === 'cobra_sin_fuente' ? 0 : p === 'fuente_rezagada' ? 1 : p === 'dato_imposible' ? 2 : 3;
      const d = peso(a.problema) - peso(b.problema);
      return d !== 0 ? d : Number(b.subtotal_30d) - Number(a.subtotal_30d);
    }));

  readonly totalPorRevisar = computed(() => sumaEnCentavos(this.padronHallazgos(), (r) => r.subtotal_30d));
  filaRaraSel: unknown = null;

  // ── [RD.84] El padrón se administra acá ────────────────────────────────────────────────
  //
  // ⛔ **Lo que esto cierra.** Medido el 2026-10-20: el módulo sólo podía `INSERT` en cinco
  // tablas y `commission_route_config` no era una de ellas. Cada cambio de padrón —una ruta que
  // entra, un chofer que cambia, una nómina que sube— exigía escribir una migración, empujarla
  // y aplicarla a prod a mano. Mover las rutas 321 y 322 a Vecinal costó exactamente eso.
  //
  // ⚠️ Las reglas duras las hace cumplir el SERVIDOR (`CommissionPadronService`), no esta
  // pantalla. Acá se previene —el botón no se habilita hasta que el formulario está completo,
  // que es poka-yoke— pero la verdad vive del otro lado: una validación que sólo existe en el
  // front es una sugerencia.

  readonly padronFilas = signal<PadronRuta[]>([]);
  readonly padronAbierto = signal(false);
  readonly padronEditando = signal<PadronRuta | null>(null);
  readonly padronGuardando = signal(false);
  readonly padronErr = signal<string | null>(null);
  readonly padronAviso = signal<PadronAvisoPagadas | null>(null);

  readonly fRuta = signal('');
  readonly fChofer = signal<string | null>(null);
  readonly fSupervisor = signal<string | null>(null);
  readonly fZona = signal<string | null>(null);
  readonly fNomina = signal<number | null>(null);
  readonly fDesde = signal<string | null>(null);
  readonly fHasta = signal<string | null>(null);
  readonly fActivo = signal(true);
  readonly fNotas = signal<string | null>(null);
  readonly fConfirmar = signal(false);
  /** `[RD.103.2]` `null` = sin elegir: el servidor pone Ruta Directa, salvo a un código vecinal. */
  readonly fFamilia = signal<FamiliaTabulador | null>(null);
  readonly familiasPadron: SegOption[] = [
    { label: 'Ruta Directa', value: 'ruta_directa' },
    { label: 'Vecinal', value: 'vecinal' },
  ];
  /** Poka-yoke: el servidor rechaza un código vecinal sin familia; aquí no se deja enviar. */
  readonly familiaFaltante = computed(() =>
    CODIGO_VECINAL.test(this.fRuta().trim()) && this.fFamilia() === null);

  elegirFamiliaAlta(v: string): void {
    this.fFamilia.set(v === 'vecinal' ? 'vecinal' : v === 'ruta_directa' ? 'ruta_directa' : null);
  }

  /** Esta edición ES una baja: cambia el color del botón y vuelve obligatorio el motivo. */
  readonly esBaja = computed(() => !!this.padronEditando() && !this.fActivo());

  /**
   * ⭐ Poka-yoke, no validación tardía: el envío está deshabilitado **mientras falte algo**, en
   * vez de dejar cometer el error y reportarlo. Las tres condiciones de la baja —apagada, con
   * fecha y con motivo— se exigen **juntas**, que es como el servidor las exige.
   */
  readonly formOk = computed(() => {
    const nom = this.fNomina();
    if (nom == null || Number(nom) < 0) return false;
    if (!this.padronEditando()) {
      // Alta: código y fecha de inicio. Sin `activo_desde` la ruta cobraría la quincena 1.
      return !!this.fRuta().trim() && !!this.fDesde() && !this.familiaFaltante();
    }
    if (this.esBaja() && (!this.fHasta() || !String(this.fNotas() ?? '').trim())) return false;
    // Si el servidor ya avisó que toca quincenas pagadas, hay que confirmarlo a propósito.
    return !this.padronAviso() || this.fConfirmar();
  });

  /** `[RD.C3.1]` La lectura del padrón, aparte del error del diálogo: uno no debe tapar al otro. */
  readonly cargandoPadron = signal(true);
  readonly padronErrCarga = signal<string | null>(null);
  /** La fila con el cursor del teclado (`pSelectableRow`); el estado vive en el padrón. */
  filaSel: PadronRuta | null = null;
  /** Lo ya pagado a todas las rutas del padrón, en centavos para no arrastrar el error de coma flotante. */
  readonly totalPagado = computed(() =>
    sumaEnCentavos(this.padronVisible(), (p) => p.pagado_historico));

  /** Búsqueda sin acentos y por varias palabras (D.8), sobre todo lo que se ve en el renglón. */
  readonly busqueda = signal('');
  readonly padronVisible = computed(() => {
    // La misma zona que usa el cálculo (la sucursal de la ruta) y, si no tiene, la capturada: Catorcena
    // decía «Canindo» y aquí la misma ruta decía «Zamora».
    const delCalculo = new Map(this.padron().map((u) => [u.route_code, u.plaza_o_zona]));
    const filas = this.padronFilas().map((p) => ({ ...p, zonaVista: zonaCorta(delCalculo.get(p.route_code) ?? p.zona) }));
    return filtrarPorBusqueda(filas, this.busqueda(),
      (p) => [p.route_code, p.chofer_nombre, p.supervisor_nombre, p.zonaVista, p.zona]);
  });
  /** «14 cobran, 2 ya no»; con búsqueda, cuántas se están viendo. */
  readonly cuantasCobran = computed(() => {
    const todas = this.padronFilas();
    const vistas = this.padronVisible().length;
    if (vistas !== todas.length) return `${vistas} de ${todas.length}`;
    const si = todas.filter((p) => p.activo).length;
    return `${si} ${si === 1 ? 'cobra' : 'cobran'}${todas.length > si ? `, ${todas.length - si} ya no` : ''}`;
  });
  readonly ordenar = ordenarFilas;
  readonly aIso = aIso;
  readonly fDesdeFecha = computed(() => parseLocalDate(this.fDesde()));
  readonly fHastaFecha = computed(() => parseLocalDate(this.fHasta()));

  /** Lo que el sistema ya sabe se elige; lo nuevo se puede escribir (regla 13). */
  readonly opSupervisor = computed(() => this.distintos((p) => p.supervisor_nombre));
  readonly opZona = computed(() => this.distintos((p) => p.zona));
  readonly opRuta = computed(() => {
    const ya = new Set(this.padronFilas().map((p) => p.route_code));
    return this.padron().filter((r) => !ya.has(r.route_code) && Number(r.subtotal_30d) > 0)
      .map((r) => ({ label: r.route_code, value: r.route_code }));
  });
  private distintos(campo: (p: PadronRuta) => string | null): string[] {
    return [...new Set(this.padronFilas().map((p) => (campo(p) ?? '').trim()).filter(Boolean))].sort(compararParaOrden);
  }

  cargarPadron(): void {
    this.cargandoPadron.set(true);
    this.padronErrCarga.set(null);
    this.api.commissionPadron().subscribe({
      // ⚠️ `[RD.C3.1]` Postgres manda `numeric` y `count()` como TEXTO: sin pasarlos a número la
      // tabla ordena «10000.00» antes que «9000.00», y `quincenas_pagadas: "0"` es verdadero y
      // pintaba «$0.00 · 0 q» en rutas que nunca cobraron. Se convierten una vez, al llegar.
      next: (f) => {
        this.padronFilas.set((f ?? []).map((p) => ({
          ...p,
          nomina_banco: Number(p.nomina_banco),
          pagado_historico: Number(p.pagado_historico ?? 0),
          quincenas_pagadas: Number(p.quincenas_pagadas ?? 0),
        })));
        this.cargandoPadron.set(false);
        this.abrirPedida();
      },
      // ⛔ Error NO es vacío: un padrón vacío significa «nadie cobra», que es una afirmación
      // muy distinta de «no se pudo leer». Se DECLARA (ADR-056).
      error: (e) => { this.padronErrCarga.set(motivoComisiones(e, 'leer las rutas')); this.cargandoPadron.set(false); },
    });
    this.cargarSupervisores();
  }

  // ── `[RD.100]` La nómina de banco de los supervisores ────────────────────────────────────

  readonly nominasSup = signal<SupervisorNomina[]>([]);
  readonly supervisoresErr = signal<string | null>(null);
  /** El supervisor cuya nómina se captura: un diálogo con un solo «Guardar», no un botón por renglón. */
  readonly nominaDe = signal<SupervisorNomina | null>(null);
  readonly nMonto = signal<number | null>(null);
  readonly nDesde = signal<string | null>(null);
  /** `computed`, no una función en la plantilla: un `Date` nuevo en cada revisión haría escribir sin fin al calendario. */
  readonly nDesdeFecha = computed(() => parseLocalDate(this.nDesde()));
  filaSupSel: SupervisorNomina | null = null;
  readonly supSinNomina = computed(() => this.nominasSup().filter((s) => s.activo && s.nomina_banco === null).length);
  readonly totalNomina = computed(() => sumaEnCentavos(this.nominasSup().filter((s) => s.activo), (s) => s.nomina_banco));
  readonly supActivos = computed(() => this.nominasSup().filter((s) => s.activo).length);
  readonly nominasCapturadas = computed(() => this.nominasSup().filter((s) => s.activo && s.nomina_banco !== null).length);
  readonly guardandoNomina = signal<string | null>(null);

  /** El % del supervisor sale del tabulador vigente, no de un literal en la pantalla. */
  readonly pctSupervisor = computed(() => {
    const p = this.pctSupVigente();
    return p !== null ? `${p} %` : 'porcentaje';
  });

  /** `[RD.C3.1]` La lectura, aparte de `supervisoresErr` (guardar): uno no debe tapar al otro. */
  readonly cargandoSup = signal(true);
  readonly supErrCarga = signal<string | null>(null);

  cargarSupervisores(): void {
    this.cargandoSup.set(true);
    this.supErrCarga.set(null);
    this.api.commissionSupervisores().subscribe({
      next: (s) => { this.nominasSup.set(s ?? []); this.supervisoresErr.set(null); this.cargandoSup.set(false); },
      error: (e) => { this.supErrCarga.set(motivoComisiones(e, 'leer la nómina de los supervisores')); this.cargandoSup.set(false); },
    });
  }

  abrirNomina(s: SupervisorNomina): void {
    this.supervisoresErr.set(null);
    this.nMonto.set(s.nomina_banco === null ? null : Number(s.nomina_banco));
    this.nDesde.set(s.valid_from);
    this.nominaDe.set(s);
  }
  cerrarNomina(): void { if (!this.guardandoNomina()) this.nominaDe.set(null); }

  guardarNomina(s: SupervisorNomina): void {
    const monto = this.nMonto();
    const desde = this.nDesde();
    if (this.guardandoNomina() || monto === null || !desde) return;
    this.guardandoNomina.set(s.nombre);
    this.supervisoresErr.set(null);
    this.api.commissionFijarNominaSupervisor({ nombre: s.nombre, nomina_banco: Number(monto), valid_from: desde })
      .subscribe({
        next: (lista) => {
          this.nominasSup.set(lista ?? []);
          this.guardandoNomina.set(null);
          this.nominaDe.set(null);
          this.toast.add({ severity: 'success', summary: 'Nómina guardada',
            detail: `${nombrePropio(s.nombre)}: ${this.money(monto)} desde el ${this.dia(desde)}. Una catorcena ya calculada la toma al volver a calcularse.` });
        },
        error: (e) => {
          this.guardandoNomina.set(null);
          this.supervisoresErr.set(motivoComisiones(e, 'guardar la nómina de los supervisores'));
        },
      });
  }

  /** `YYYY-MM-DD` → `DD/MM`, cortando la cadena. Ver la nota de fechas de la cabecera. */
  vigencia(p: PadronRuta): string {
    const d = p.activo_desde ? this.dia(p.activo_desde) : null;
    const h = p.activo_hasta ? this.dia(p.activo_hasta) : null;
    if (p.activo) return d ? `desde ${d}` : 'siempre';
    if (h) return `hasta ${h}`;
    // ⚠️ Baja SIN fecha: no comisiona en NINGÚN periodo, ni en los que sí trabajó. Se dice.
    return 'de baja, sin fecha';
  }

  /**
   * `?alta=<ruta>`: la ruta que otra pantalla pidió abrir. Espera al padrón, porque una ruta que ya está dada
   * de alta (la 505, sin chofer) se EDITA: abrirle un alta terminaba en un rechazo del servidor.
   */
  private pedidaPorEnlace: string | null = null;
  private abrirPedida(): void {
    const ruta = this.pedidaPorEnlace;
    if (!ruta) return;
    this.pedidaPorEnlace = null;
    const ya = this.padronFilas().find((p) => p.route_code === ruta && p.activo) ?? this.padronFilas().find((p) => p.route_code === ruta);
    if (ya) { this.abrirEdicion(ya); return; }
    this.abrirAlta();
    this.fRuta.set(ruta);
    if (CODIGO_VECINAL.test(ruta)) this.fFamilia.set('vecinal');
  }

  abrirAlta(): void {
    this.padronEditando.set(null);
    this.padronAviso.set(null); this.padronErr.set(null); this.fConfirmar.set(false);
    this.fRuta.set(''); this.fChofer.set(null); this.fSupervisor.set(null);
    this.fZona.set(null); this.fNomina.set(null); this.fDesde.set(null);
    this.fHasta.set(null); this.fActivo.set(true); this.fNotas.set(null);
    this.fFamilia.set(null);
    this.padronAbierto.set(true);
  }

  abrirEdicion(p: PadronRuta): void {
    this.padronEditando.set(p);
    this.padronAviso.set(null); this.padronErr.set(null); this.fConfirmar.set(false);
    this.fRuta.set(p.route_code);
    this.fChofer.set(p.chofer_nombre); this.fSupervisor.set(p.supervisor_nombre);
    this.fZona.set(p.zona); this.fNomina.set(Number(p.nomina_banco));
    this.fDesde.set(p.activo_desde); this.fHasta.set(p.activo_hasta);
    this.fActivo.set(p.activo); this.fNotas.set(p.notes);
    this.padronAbierto.set(true);
  }

  guardarPadron(): void {
    // ⚠️ Idempotencia visual (§10): se bloquea en el PRIMER clic, antes de esperar respuesta.
    // Sin esto el doble clic del pánico manda dos altas y el UNIQUE devuelve un 409 confuso.
    if (this.padronGuardando() || !this.formOk()) return;
    this.padronGuardando.set(true);
    this.padronErr.set(null);

    const listo = (resumen: string) => {
      this.padronGuardando.set(false);
      this.padronAbierto.set(false);
      this.toast.add({ severity: 'success', summary: 'Ruta guardada', detail: resumen });
      this.cargarPadron();
      // El universo derivado lee la config: si no se recarga, los hallazgos de arriba siguen
      // describiendo el padrón anterior.
      this.cargarUniverso();
    };
    const falla = (e: any) => {
      this.padronGuardando.set(false);
      const msg = motivoComisiones(e, 'guardar la ruta');
      this.padronErr.set(msg);
      // ⭐ El 409 de quincenas pagadas no es un error: es una pregunta. Se convierte en el
      // bloque de confirmación en vez de un mensaje rojo que no ofrece salida.
      const m = /cambia (\d+) quincena\(s\) YA PAGADA\(S\) por \$([\d.,]+) \(([^)]+)\)/.exec(msg);
      if (m) this.padronAviso.set({ quincenas: Number(m[1]), pagado: `$${m[2]}`, detalle: m[3] });
    };

    const edit = this.padronEditando();
    if (!edit) {
      this.api.commissionPadronAlta({
        route_code: this.fRuta().trim(),
        nomina_banco: Number(this.fNomina()),
        activo_desde: String(this.fDesde()),
        zona: this.fZona(), chofer_nombre: this.fChofer(),
        supervisor_nombre: this.fSupervisor(), notes: this.fNotas(),
        ...(this.fFamilia() ? { familia: this.fFamilia() as FamiliaTabulador } : {}),
      }).subscribe({ next: (f) => listo(`Ruta ${f.route_code} dada de alta.`), error: falla });
      return;
    }
    this.api.commissionPadronEditar(edit.id, {
      zona: this.fZona(), chofer_nombre: this.fChofer(),
      supervisor_nombre: this.fSupervisor(), nomina_banco: Number(this.fNomina()),
      activo: this.fActivo(), activo_desde: this.fDesde(), activo_hasta: this.fHasta(),
      notes: this.fNotas(), confirmar: this.fConfirmar(),
    }).subscribe({
      next: (r) => listo(this.fActivo()
        ? `Ruta ${r.fila.route_code} actualizada.`
        : `Ruta ${r.fila.route_code} de baja desde el ${this.dia(String(this.fHasta()))}.`),
      error: falla,
    });
  }

}
