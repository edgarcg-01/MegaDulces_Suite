import { ActivatedRoute, RouterLink } from '@angular/router';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TagModule } from 'primeng/tag';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { ToastModule } from 'primeng/toast';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { DialogModule } from 'primeng/dialog';
import { SelectModule } from 'primeng/select';
import { TextareaModule } from 'primeng/textarea';
import { MessageService, ConfirmationService } from 'primeng/api';
import { PageTabsComponent } from '../../../shared/components/page-tabs/page-tabs.component';
import { RUTA_DIRECTA_TABS } from '../ruta-directa-tabs';
import { tabsDeComisiones } from './comisiones-tabs';
import { ComisionesDefinicionesStore } from '../components/comisiones-reglas-faltantes.component';
import { CODIGO_VECINAL, MESES, dia, money, motivoComisiones, ordenarFilas, sumaEnCentavos } from './comisiones-comun';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { ContextHelpComponent } from '../../../shared/context-help/context-help.component';
import { ManualLinkComponent } from '../../../shared/components/manual-link/manual-link.component';
import { MetricStripComponent, MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { ComisionesDesgloseComponent } from './comisiones-desglose.component';
import {
  ComercialService, CommissionBoardRow, CommissionRunDetail, CommissionLine,
  CommissionGate, CommissionRecalcResult, CommissionContrast, CommissionContrastRow,
  CommissionHeadroom, CommissionHeadroomRow, CommissionRunPayload, RevisionDeCorridaRD,
} from '../comercial.service';
import {
  aPagar, aQuienSePaga, avisosDeRevision, contraLaAnterior, diaLargo, pasosDeLaCatorcena, quienCobra, rangoLargo, zonasDeChoferes,
  type AccionDeAviso, type RenglonDePago,
} from './comisiones-catorcena.logic';
import { solicitudesQueGeneraria } from './comisiones-solicitudes.logic';
import { estadoRevision, motivoValido, revisionDe, revisionesAnteriores, revisoYo } from './comisiones-revision.logic';
import { estadoGenerada, hayQueReintentar, resumenGeneracion, rotuloGrupo, type GeneracionRD } from './comisiones-generacion.logic';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { Permission } from '../../../core/constants/permissions';
import { nombrePropio } from '@megadulces/contracts/personas/nombre-propio';
import { PermissionsService } from '../../../core/services/permissions.service';
import { AuthService } from '../../../core/services/auth.service';

/**
 * RD.6 / RD.17-RD.21 — Comisiones de Ruta Directa. **Pantalla de verificacion, sin acciones.**
 *
 * ── Por que no tiene botones ─────────────────────────────────────────────────────────────
 * Medido contra prod el 2026-10-07, con el liston en 500 ms:
 *
 *     tablero del año (27 quincenas + su corrida) ....     2.7 ms
 *     detalle de una corrida .........................    23.8 ms
 *     calcular UNA quincena (lo que hacia el boton) .. 5,762.0 ms
 *
 * ⭐ **El unico camino lento del modulo eran las acciones.** `Vista previa` y `Crear corrida`
 * tocan `v_rd_route_daily`, que se materializa entera en cada consulta; leer una corrida ya
 * persistida es leer una tabla de 26 filas. Quitarlas no es una concesion: es lo que vuelve
 * rapida la pantalla — y de paso honesta, porque lo que se ve es lo que de verdad quedo
 * calculado, no un numero que aparecio porque alguien apreto algo.
 *
 * ⛔ **Y no hay cron detras.** Una quincena cerrada es un valor ESTATICO: se calcula una vez,
 * con el periodo ya cerrado, y no cambia. Lo escribe un acto deliberado -- recalcular desde una
 * quincena hacia adelante -- que es el mismo tramite cuando cierra un periodo y cuando cambia
 * la escala. La quincena que todavia corre **no se guarda**: guardarla obligaba a reescribirla
 * cada media hora, o sea una cifra de nomina moviendose sola.
 *
 * Esta pantalla **solo lee**. Lo que no esta calculado lo DECLARA (`sin_calcular`), que no es
 * lo mismo que `en_curso`: al primero le falta que alguien lo calcule, al segundo que termine
 * el periodo, y pintarlos igual hacia que una quincena olvidada se viera normal.
 *
 * ── Lo que esta pantalla no esconde ──────────────────────────────────────────────────────
 *  · El **neto**, no el bruto. La deduccion del supervisor es por persona y agregada sobre sus
 *    rutas, y el motor no la restaba en ningun lado.
 *  · Las **compuertas** con su motivo, y la distincion entre `en_curso` (le falta terminar) y
 *    `bloqueada` (le falla algo): son dos cosas que se arreglan distinto.
 *  · El **markup** con su nombre y la procedencia del costo que lo respalda — el bono del
 *    supervisor cuelga de ahi y antes no se veia.
 *  · Las rutas que **venden y no comisionan**, con su veredicto.
 *  · Hasta cuando llega el dato y cuando se calculo la corrida.
 *
 * ⚠️ Las fechas llegan del servidor como texto `YYYY-MM-DD` y se formatean CORTANDO LA CADENA,
 * nunca con `new Date(...)`: un `date` de pg llega a medianoche UTC y en hora de Mexico eso es
 * el dia ANTERIOR. Es el defecto que `[LC.16]` ya pago una vez.
 */
@Component({
  selector: 'app-comercial-comisiones',
  standalone: true,
  imports: [ButtonModule, PageTabsComponent, RouterLink, FormsModule, TagModule, LoadStateComponent, MetricStripComponent, FreshnessPillComponent, TableModule, ContextHelpComponent, ManualLinkComponent, ToastModule, ConfirmDialogModule, DialogModule, SelectModule, TextareaModule, SidePeekComponent, ComisionesDesgloseComponent, SucursalPipe],
  providers: [MessageService, ConfirmationService, ComisionesDefinicionesStore],
  template: `
    <div class="cm-page">
      <p-toast />
      <p-confirmdialog />
      <!-- [RD.C3.14] Devolver la corrida a quien la calcula, diciendo qué revisar. -->
      <p-dialog [visible]="!!devolviendo()" (visibleChange)="$event ? null : cerrarDevolver()" [modal]="true" [draggable]="false"
                [style]="{ width: '32rem' }" header="Devolver la catorcena">
        @if (devolviendo(); as d) {
          <form class="cm-form" (ngSubmit)="devolver()">
            <p class="cm-micro">
              Se devuelve {{ d.q }} por {{ money(d.monto) }} sin impuestos. Dirección no la puede autorizar
              hasta que vuelvas a darle tu visto bueno.
            </p>
            <label class="cm-campo">
              <span>Qué hay que revisar</span>
              <textarea pTextarea name="motivo" rows="3" maxlength="1000" required
                        [ngModel]="dMotivo()" (ngModelChange)="dMotivo.set($event)"></textarea>
            </label>
            @if (errRev(); as e) {
              <p class="cm-err" role="alert"><i class="pi pi-times-circle" aria-hidden="true"></i> {{ e }}</p>
            }
            <div class="cm-form-pie">
              <button type="button" pButton severity="secondary" [text]="true" size="small" (click)="cerrarDevolver()">Cancelar</button>
              <button type="submit" pButton size="small" [disabled]="!motivoOk() || guardandoRev()">
                {{ guardandoRev() ? 'Guardando…' : 'Devolver' }}
              </button>
            </div>
          </form>
        }
      </p-dialog>

      <app-page-tabs [tabs]="tabsRD" />
      <app-page-tabs [tabs]="tabsComisiones" variant="underline" ariaLabel="Secciones de comisiones" />

      <!-- [RD.C3.16] La catorcena como la maqueta que Edgar aprobó (2026-12-20), y [RD.C3.17] reducida a lo
           mínimo (2026-12-22): en qué paso va, cuánto y a cuántos, lo que necesita a una persona, un botón y
           una sola lista de a quién se le paga. Lo que el motor ya resolvió, el detalle por zona, lo que
           faltó y el libro contra el motor quedan cerrados, con su conteo. -->
      <header class="cm-head">
        <div>
          <p class="cm-eyebrow">Comisiones de ruta · {{ papel() }}</p>
          <h1>
            @if (sel(); as p) { Catorcena {{ p.period_no }} · {{ rangoLargo(p) }} }
            @else { Comisiones de ruta }
          </h1>
          @if (sel(); as p) {
            <p class="cm-sub">
              @if (p.pay_date && pagoVencido(p)) {
                <strong class="cm-neg">Debió pagarse el {{ diaLargo(p.pay_date) }}</strong> y sigue {{ etiquetaEstado(p) === 'borrador' ? 'en borrador' : etiquetaEstado(p) }}.
              } @else if (p.pay_date) {
                Se paga el {{ diaLargo(p.pay_date) }}.
              }
              @if (run(); as r) {
                @if (esProyeccion()) {
                  Sigue corriendo: esto es lo acumulado con la venta hasta el {{ diaLargo(r.data_as_of, false) }}, no lo que se va a pagar.
                } @else {
                  Calculada con la venta al cierre del {{ diaLargo(r.data_as_of, false) }}.
                }
              }
            </p>
          }
        </div>
        <div class="cm-head-der">
          <span class="cm-year"><span id="cm-cat">Catorcena</span>
            <p-select [options]="opCatorcena()" optionLabel="label" optionValue="value" [ngModel]="sel()?.period_id ?? null"
                      (ngModelChange)="elegirPorId($event)" [disabled]="cargando() || !board().length" ariaLabelledBy="cm-cat"
                      size="small" appendTo="body" />
          </span>
          <span class="cm-year"><span id="cm-anio">Año</span>
            <p-select [options]="opAnio" optionLabel="label" optionValue="value" [ngModel]="anio()"
                      (ngModelChange)="anio.set($event); cargar()" ariaLabelledBy="cm-anio" size="small" appendTo="body" />
          </span>
          <app-manual-link manual="comisiones" titulo="Pagar la catorcena" />
          <app-context-help topic="comisiones-rd" />
          @if (run(); as r) {
            <app-freshness-pill measures="data" [since]="r.data_as_of" label="Venta medida" [staleAfterSec]="172800" />
          }
        </div>
      </header>

      @if (err()) { <p class="cm-err" role="alert"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ err() }}</p> }

      <app-load-state
        [loading]="cargando()" [isEmpty]="!board().length" [skeletonRows]="3"
        emptyIcon="pi-calendar" emptyTitle="Sin catorcenas"
        [emptyHint]="'El calendario de ' + anio() + ' no tiene catorcenas cargadas.'">
        @if (sinCalcular().length && sel()?.run_id) {
          <p class="cm-micro cm-pendiente">
            {{ sinCalcular().length === 1 ? 'Una catorcena cerró' : sinCalcular().length + ' catorcenas cerraron' }} sin calcular:
            {{ listaSinCalcular() }}.
            <button type="button" pButton severity="secondary" [text]="true" size="small" class="cm-enlinea" (click)="elegirPorId(sinCalcular()[0].period_id)">Abrir la primera</button>
          </p>
        }

        <div class="cm-detail">
          @if (!sel()) {
            <p class="cm-empty">Elige una catorcena.</p>
          } @else if (run(); as r) {
            <!-- [RD.C3.17] Lo mínimo (Edgar, 2026-12-22: «interfaces más simples, que ocupen la menor cantidad
                 de interacción humana y que se entiendan de manera simple»). Arriba sólo: en qué paso va,
                 cuánto se paga y a cuántos, lo que necesita a una persona y un botón. Lo que el motor ya
                 resolvió solo queda cerrado, con su conteo. -->
            <p class="cm-paso-linea">
              @if (pasoActual(); as p) {
                <span class="cm-paso-n">Paso {{ p.n }} de 5</span> · <strong>{{ p.texto }}</strong>
                @if (p.siguiente) { <span class="cm-muted">&ngsp;· Después: {{ p.siguiente }}</span> }
              } @else {
                <strong>Pagada</strong><span class="cm-muted">&ngsp;· no le falta nada</span>
              }
            </p>

            @if (bloqueantesVisibles(r).length) {
              <div class="cm-gate bad" role="alert">
                <strong><i class="pi pi-ban" aria-hidden="true"></i>
                  {{ esProyeccion() ? 'Al cerrar, esto impediría autorizarla' : 'No se puede autorizar' }}</strong>
                <ul>@for (g of bloqueantesVisibles(r); track g.gate) { <li><b>{{ etiquetaGate(g.gate) }}</b>: {{ detalleGate(g.detalle) }}</li> }</ul>
              </div>
            }

            <app-metric-strip [items]="resumen()" ariaLabel="La catorcena en pocas cifras" />

            @if (porDecidir().length) {
              <section class="cm-sec" aria-labelledby="cm-decide-tit">
                <h2 class="cm-sec-tit" id="cm-decide-tit">
                  Falta decidir {{ porDecidir().length === 1 ? 'una cosa' : porDecidir().length + ' cosas' }}
                </h2>
                <ul class="cm-avisos">
                  @for (a of porDecidir(); track a.clave) {
                    <li class="cm-aviso">
                      <div class="cm-av-txt">
                        <p class="cm-aviso-tit">{{ a.titulo }}</p>
                        <p class="cm-aviso-dice">{{ a.explica }}</p>
                      </div>
                      @if (a.acciones.length) {
                        <div class="cm-aviso-btns">
                          @for (x of a.acciones; track x.texto) {
                            @if (x.ruta) {
                              <a pButton severity="secondary" [text]="true" size="small" [routerLink]="x.ruta" [queryParams]="x.query ?? null">{{ x.texto }}</a>
                            } @else {
                              <button type="button" pButton severity="secondary" [text]="true" size="small" (click)="accionDeAviso(x)">{{ x.texto }}</button>
                            }
                          }
                        </div>
                      }
                    </li>
                  }
                </ul>
              </section>
            } @else if (!esProyeccion() && r.status === 'borrador') {
              <p class="cm-nada">
                <i class="pi pi-check-circle" aria-hidden="true"></i>
                No hay nada que decidir: todas las rutas quedaron calculadas.
              </p>
            }

            <!-- [RD.83] [RD.101] [RD.C3.14] Un solo botón: el acto que toca y que esta persona puede hacer. -->
            @if (!esProyeccion()) {
              <section class="cm-acto" aria-label="Qué sigue con esta catorcena">
                @if (costoRancio(r) && r.status === 'borrador' && puedeGestionar() && sel(); as p) {
                  <button type="button" pButton class="cm-grande" [disabled]="recalculando()" (click)="recalcularDesde(p.period_id)">
                    {{ recalculando() ? 'Recalculando…' : 'Recalcular la catorcena ' + (r.period?.period_no ?? '') }}
                  </button>
                } @else if (actoPropio(r) === 'review') {
                  <button type="button" pButton class="cm-grande" [disabled]="guardandoRev()" (click)="confirmarVistoBueno(r)">
                    {{ guardandoRev() ? 'Guardando…' : 'Dar visto bueno y enviar a Dirección' }}
                  </button>
                } @else if (actoPropio(r) === 'approve') {
                  <button type="button" pButton class="cm-grande" [disabled]="actuando()" (click)="confirmarActo(r, 'approve')">
                    {{ actuando() ? 'Autorizando…' : (generacion()?.run_id === r.id && generacion()?.genera ? 'Autorizar y generar las solicitudes' : 'Autorizar') }}
                  </button>
                } @else if (actoPropio(r) === 'pay') {
                  <button type="button" pButton class="cm-grande" [disabled]="actuando()" (click)="confirmarActo(r, 'pay')">
                    {{ actuando() ? 'Marcando…' : 'Marcar pagada' }}
                  </button>
                }
                <div class="cm-acto-txt">
                  @if (selloRevision(r); as s) { <p class="cm-micro">{{ s }}</p> }
                  @if (selloAprobacion(r); as s) { <p class="cm-micro cm-muted">{{ s }}</p> }
                  @if (porQueNoActuo(r); as motivo) { <p class="cm-micro cm-muted">{{ motivo }}</p> }
                  @if (revisionFallo()) {
                    <p class="cm-micro cm-muted">No se pudo leer la revisión de Prevención. Vuelve a abrir la catorcena.</p>
                  }
                  @if (puedeDevolver(r)) {
                    <button type="button" pButton severity="secondary" [text]="true" size="small" class="cm-enlinea" [disabled]="guardandoRev()" (click)="abrirDevolver(r)">
                      ¿Algo está mal? Devolverla con un motivo
                    </button>
                  }
                </div>
              </section>
            }

            <!-- [RD.C3.19] La puerta a Solicitudes, que ya no tiene pestaña: va siempre, haya o no tecleadas. -->
            @if (sel()?.run_id && sel(); as p) {
              <p class="cm-nota-linea cm-sol">
                <strong>Solicitudes de gasto.</strong>
                @if (tecleadas(); as n) { Prevención ya tecleó {{ n }} de esta catorcena. }
                <a pButton severity="secondary" [text]="true" size="small" class="cm-enlinea" routerLink="/comercial/comisiones/solicitudes" [queryParams]="{ catorcena: p.period_id }">{{ tecleadas() ? 'Compararlas y decidir a dónde va cada una' : 'Ver cuáles pediría la Suite y a dónde va cada una' }}</a>
              </p>
            }

            <section class="cm-sec" id="cmx-a-quien" aria-labelledby="cm-aquien-tit" tabindex="-1">
              <h2 class="cm-sec-tit" id="cm-aquien-tit">A quién se le paga</h2>
              <div class="cm-table-wrap dt-scope">
                <p-table [value]="aQuien()" dataKey="clave" size="small" [rowHover]="true"
                         selectionMode="single" (onRowSelect)="abrirDePago($event.data)"
                         [customSort]="true" (sortFunction)="ordenar($event)"
                         class="dt-stack surf-table surf-table--plain surf-table--frozen-first">
                  <ng-template #header>
                    <tr>
                      <th scope="col" pSortableColumn="nombre">Quién cobra <p-sort-icon field="nombre" /></th>
                      <th scope="col" pSortableColumn="rutas">Ruta <p-sort-icon field="rutas" /></th>
                      <th scope="col" pSortableColumn="zona">Zona <p-sort-icon field="zona" /></th>
                      <th scope="col" class="comm-num" pSortableColumn="aPagar">A pagar <p-sort-icon field="aPagar" /></th>
                    </tr>
                  </ng-template>
                  <ng-template #body let-p>
                    <tr [pSelectableRow]="p">
                      <td role="cell" data-label="Quién cobra" class="cm-name">
                        <span>@if (p.nombre) { {{ p.nombre }} } @else { <span class="cm-neg">sin chofer</span> }
                        @if (p.esSupervisor) { <span class="cm-muted cm-micro">· supervisor</span> }</span>
                      </td>
                      <td role="cell" data-label="Ruta" class="cm-mono">{{ p.rutas }}</td>
                      <td role="cell" data-label="Zona">{{ p.zona }}</td>
                      <td role="cell" data-label="A pagar" class="comm-num is-strong">{{ money(p.aPagar) }}</td>
                    </tr>
                  </ng-template>
                  <ng-template #footer>
                    <tr class="cm-total">
                      <td colspan="3">Total · {{ aQuien().length }} {{ aQuien().length === 1 ? 'renglón' : 'renglones' }}</td>
                      <td class="comm-num is-strong" data-label="A pagar">{{ money(totalAQuien()) }}</td>
                    </tr>
                  </ng-template>
                </p-table>
              </div>
              <p class="cm-micro cm-muted">Toca a un chofer para ver por qué cobra lo que cobra, hasta el ticket.</p>
            </section>

            @if (resueltos().length) {
              <details class="cm-mas">
                <summary>{{ resueltos().length === 1 ? 'Un aviso que no pide' : resueltos().length + ' avisos que no piden' }} decidir nada</summary>
                <ul class="cm-avisos">
                  @for (a of resueltos(); track a.clave) {
                    <li class="cm-aviso">
                      <div class="cm-av-txt">
                        <p class="cm-aviso-tit">{{ a.titulo }}</p>
                        <p class="cm-aviso-dice">{{ a.explica }}</p>
                      </div>
                      @if (a.acciones.length) {
                        <div class="cm-aviso-btns">
                          @for (x of a.acciones; track x.texto) {
                            @if (x.ruta) {
                              <a pButton severity="secondary" [text]="true" size="small" [routerLink]="x.ruta" [queryParams]="x.query ?? null">{{ x.texto }}</a>
                            } @else {
                              <button type="button" pButton severity="secondary" [text]="true" size="small" (click)="accionDeAviso(x)">{{ x.texto }}</button>
                            }
                          }
                        </div>
                      }
                    </li>
                  }
                </ul>
              </details>
            }

            @if (fuera().length) {
              <details class="cm-mas">
                <summary>{{ fuera().length }} {{ fuera().length === 1 ? 'ruta vende y no entra' : 'rutas venden y no entran' }} al cálculo</summary>
                <div class="cm-table-wrap dt-scope">
                  <p-table [value]="fuera()" dataKey="route_code" size="small" [customSort]="true" (sortFunction)="ordenar($event)"
                           class="dt-stack surf-table surf-table--plain">
                    <ng-template #header>
                      <tr>
                        <th scope="col" pSortableColumn="route_code">Ruta <p-sort-icon field="route_code" /></th>
                        <th scope="col" pSortableColumn="motivo_no_pago">Por qué no comisiona <p-sort-icon field="motivo_no_pago" /></th>
                        <th scope="col" class="comm-num" pSortableColumn="subtotal">Subtotal sin impuestos <p-sort-icon field="subtotal" /></th>
                      </tr>
                    </ng-template>
                    <ng-template #body let-l>
                      <tr>
                        <td role="cell" data-label="Ruta">{{ l.route_code }}</td>
                        <td role="cell" data-label="Por qué no comisiona">
                          @if (vecinalSinAlta(l)) {
                            vecinal: falta darla de alta
                            @if (puedeGestionar()) {
                              · <a pButton severity="secondary" [text]="true" size="small" class="cm-enlinea" routerLink="/comercial/comisiones/quien-cobra" [queryParams]="{ alta: l.route_code }">Darla de alta</a>
                            }
                          } @else { {{ etiquetaVeredicto(l.motivo_no_pago) }} }
                        </td>
                        <td role="cell" data-label="Subtotal sin impuestos" class="comm-num">{{ l.subtotal != null ? money(l.subtotal) : '—' }}</td>
                      </tr>
                    </ng-template>
                    <ng-template #footer>
                      <tr class="cm-total">
                        <td colspan="2">Total · {{ fuera().length }} {{ fuera().length === 1 ? 'ruta' : 'rutas' }}</td>
                        <td class="comm-num" data-label="Subtotal sin impuestos">{{ money(sumar(fuera(), 'subtotal')) }}</td>
                      </tr>
                    </ng-template>
                  </p-table>
                </div>
              </details>
            }

            <details class="cm-mas">
              <summary>Detalle por zona</summary>
              @for (z of zonas(); track z.clave) {
                <h3 class="cm-sub-tit">{{ z.titulo }}</h3>
                <div class="cm-table-wrap dt-scope">
                  <p-table [value]="z.lineas" dataKey="route_code" size="small" [rowHover]="true"
                           selectionMode="single" (onRowSelect)="abrirDesglose($event.data)"
                           [customSort]="true" (sortFunction)="ordenar($event)"
                           class="dt-stack surf-table surf-table--plain surf-table--frozen-first">
                    <ng-template #header>
                      <tr>
                        <th scope="col" pSortableColumn="route_code">Ruta <p-sort-icon field="route_code" /></th>
                        <th scope="col" pSortableColumn="beneficiario_nombre">Quién cobra <p-sort-icon field="beneficiario_nombre" /></th>
                        <th scope="col" class="comm-num" pSortableColumn="subtotal">Subtotal sin impuestos <p-sort-icon field="subtotal" /></th>
                        <th scope="col" class="comm-num" pSortableColumn="comision">Comisión y bonos <p-sort-icon field="comision" /></th>
                        <th scope="col" class="comm-num">Menos lo cobrado en nómina</th>
                        <th scope="col" class="comm-num" pSortableColumn="a_pagar">A pagar <p-sort-icon field="a_pagar" /></th>
                        <th scope="col" class="comm-num" pSortableColumn="dias_con_venta">Días con venta <p-sort-icon field="dias_con_venta" /></th>
                      </tr>
                    </ng-template>
                    <ng-template #body let-l>
                      <tr [pSelectableRow]="l" [class.muted]="!!l.motivo_no_pago">
                        <td role="cell" data-label="Ruta">{{ l.route_code }}</td>
                        <td role="cell" data-label="Quién cobra" class="cm-name">
                          @if (l.beneficiario_nombre) { {{ l.beneficiario_nombre }} } @else { <span class="cm-neg">sin chofer</span> }
                        </td>
                        <td role="cell" data-label="Subtotal sin impuestos" class="comm-num">{{ l.subtotal != null ? money(l.subtotal) : '—' }}</td>
                        <td role="cell" data-label="Comisión y bonos" class="comm-num">{{ money(comisionYBonos(l)) }}</td>
                        <td role="cell" data-label="Menos lo cobrado en nómina" class="comm-num cm-muted">
                          {{ !l.motivo_no_pago && nominaAplicada(l) ? ('−' + money(nominaAplicada(l))) : '—' }}
                        </td>
                        <td role="cell" data-label="A pagar" class="comm-num is-strong">{{ money(l.motivo_no_pago ? 0 : l.a_pagar) }}</td>
                        <td role="cell" data-label="Días con venta" class="comm-num" [class.cm-corta]="diasCortos(l)">
                          {{ diasTxt(l) }}
                        </td>
                      </tr>
                    </ng-template>
                    <ng-template #footer>
                      <tr class="cm-total">
                        <td colspan="2">Total · {{ z.lineas.length }} {{ z.lineas.length === 1 ? 'ruta' : 'rutas' }}</td>
                        <td class="comm-num" data-label="Subtotal sin impuestos">{{ money(z.subtotal) }}</td>
                        <td class="comm-num" data-label="Comisión y bonos">{{ money(z.comisionYBonos) }}</td>
                        <td class="comm-num cm-muted" data-label="Menos lo cobrado en nómina">{{ z.nomina ? '−' + money(z.nomina) : '—' }}</td>
                        <td class="comm-num is-strong" data-label="A pagar">{{ money(z.aPagar) }}</td>
                        <td></td>
                      </tr>
                    </ng-template>
                  </p-table>
                </div>
              }
            </details>

              <!-- [RD.C3.15] Lo que generó la autorización: una solicitud de gasto por zona y tipo. -->
              @if (generacion(); as g) {
                @if (g.run_id === r.id && g.solicitudes.length) {
                  <section class="cm-sec cm-gen" aria-labelledby="cm-gen-tit">
                    <div class="cm-sec-cab">
                      <div>
                        <h2 class="cm-sec-tit" id="cm-gen-tit">Solicitudes de gasto que generó la autorización</h2>
                        <p class="cm-actos-dice">{{ resumenGeneracion(g) }}. Lo que no se generó lo teclea Prevención en Kepler, como antes.</p>
                      </div>
                      <div class="cm-actos-btns">
                        <button type="button" pButton severity="secondary" [text]="true" size="small" [disabled]="cargandoGen()"
                                (click)="cargarGeneracion(g.run_id)">{{ cargandoGen() ? 'Leyendo…' : 'Actualizar' }}</button>
                        @if (hayQueReintentar(g) && puedeAprobar()) {
                          <button type="button" pButton size="small" [disabled]="reintentando()"
                                  (click)="reintentarGeneracion(g.run_id)">{{ reintentando() ? 'Pidiendo…' : 'Reintentar las que fallaron' }}</button>
                        }
                      </div>
                    </div>
                    <p-table [value]="g.solicitudes" dataKey="id" size="small"
                             [customSort]="true" (sortFunction)="ordenar($event)"
                             class="dt-stack surf-table surf-table--plain">
                      <ng-template #header>
                        <tr>
                          <th scope="col" pSortableColumn="group_key">Zona y tipo <p-sort-icon field="group_key" /></th>
                          <th scope="col" pSortableColumn="sucursal">Sucursal <p-sort-icon field="sucursal" /></th>
                          <th scope="col" pSortableColumn="renglones" class="comm-num">Renglones <p-sort-icon field="renglones" /></th>
                          <th scope="col" pSortableColumn="total" class="comm-num">Total sin impuestos <p-sort-icon field="total" /></th>
                          <th scope="col">Qué pasó</th>
                        </tr>
                      </ng-template>
                      <ng-template #body let-s>
                        <tr>
                          <td role="cell" data-label="Zona y tipo">{{ rotuloGrupo(s.group_key) }}</td>
                          <td role="cell" data-label="Sucursal">{{ s.sucursal ? (s.sucursal | sucursal) : '—' }}</td>
                          <td role="cell" data-label="Renglones" class="comm-num">{{ s.renglones }}</td>
                          <td role="cell" data-label="Total sin impuestos" class="comm-num">{{ money(s.total) }}</td>
                          <td role="cell" data-label="Qué pasó" class="cm-nota">
                            <p-tag [value]="estadoGenerada(s).texto" [severity]="estadoGenerada(s).tono" />
                            @if (s.motivo) { <p class="cm-micro cm-muted">{{ s.motivo }}</p> }
                          </td>
                        </tr>
                      </ng-template>
                      <ng-template #footer>
                        <tr class="cm-total">
                          <td colspan="3">Total de las {{ g.solicitudes.length }} zonas y tipos</td>
                          <td class="comm-num is-strong" data-label="Total sin impuestos">{{ money(totalGeneracion(g)) }}</td>
                          <td></td>
                        </tr>
                      </ng-template>
                    </p-table>
                  </section>
                }
              } @else if (generacionFallo()) {
                <p class="cm-micro cm-muted">No se pudieron leer las solicitudes que generó la autorización. Vuelve a abrir la catorcena.</p>
              }

            <!-- Lo que no decide el pago de esta catorcena: a un clic, cerrado. -->
            @if (faltoDelPeriodo().length || resumenContraste().length) {
              <details class="cm-mas">
                <summary>Quién estuvo cerca de cobrar más, y comparación con el Excel</summary>
                @if (faltoDelPeriodo().length) {
                  <h3 class="cm-sub-tit">Quién estuvo cerca del siguiente escalón</h3>
                  <div class="cm-table-wrap dt-scope">
                    <p-table [value]="faltoDelPeriodo()" dataKey="route_code" size="small" [customSort]="true" (sortFunction)="ordenar($event)"
                             class="dt-stack surf-table surf-table--plain">
                      <ng-template #header>
                        <tr>
                          <th scope="col" pSortableColumn="route_code">Ruta <p-sort-icon field="route_code" /></th>
                          <th scope="col" pSortableColumn="beneficiario_nombre">Chofer <p-sort-icon field="beneficiario_nombre" /></th>
                          <th scope="col" class="comm-num" pSortableColumn="venta">Vendió con impuestos <p-sort-icon field="venta" /></th>
                          <th scope="col" class="comm-num" pSortableColumn="escalon_falta">Le faltó vender <p-sort-icon field="escalon_falta" /></th>
                          <th scope="col" class="comm-num" pSortableColumn="escalon_ganancia">Habría ganado <p-sort-icon field="escalon_ganancia" /></th>
                        </tr>
                      </ng-template>
                      <ng-template #body let-f>
                        <tr>
                          <td role="cell" data-label="Ruta">{{ f.route_code }}</td>
                          <td role="cell" data-label="Chofer" class="cm-name">{{ nombrePropio(f.beneficiario_nombre) || '—' }}</td>
                          <td role="cell" data-label="Vendió con impuestos" class="comm-num">{{ money(f.venta) }}</td>
                          <td role="cell" data-label="Le faltó vender" class="comm-num">{{ money(f.escalon_falta) }}</td>
                          <td role="cell" data-label="Habría ganado" class="comm-num">{{ money(f.escalon_ganancia) }}</td>
                        </tr>
                      </ng-template>
                      <ng-template #footer>
                        <tr class="cm-total">
                          <td colspan="2">Total · {{ faltoDelPeriodo().length }} {{ faltoDelPeriodo().length === 1 ? 'ruta' : 'rutas' }}</td>
                          <td class="comm-num" data-label="Vendió con impuestos">{{ money(sumar(faltoDelPeriodo(), 'venta')) }}</td>
                          <td class="comm-num" data-label="Le faltó vender">{{ money(sumar(faltoDelPeriodo(), 'escalon_falta')) }}</td>
                          <td class="comm-num" data-label="Habría ganado">{{ money(sumar(faltoDelPeriodo(), 'escalon_ganancia')) }}</td>
                        </tr>
                      </ng-template>
                    </p-table>
                  </div>
                  <p class="cm-micro cm-muted">«Habría ganado» es lo mínimo: sólo cambia el porcentaje, con la misma venta.</p>
                }
                @if (resumenContraste().length) {
                  <h3 class="cm-sub-tit">Lo pagado con el Excel contra lo que calcula la Suite · {{ anio() }}</h3>
                  <p class="cm-micro cm-muted">Es una comparación: no cambia ningún pago.</p>
                  <div class="cm-contraste-chips">
                    @for (c of resumenContraste(); track c.veredicto) {
                      <p-tag [severity]="sevContraste(c.veredicto)" [value]="c.n + ' · ' + etiquetaVeredictoContraste(c.veredicto) + (c.delta ? ' · ' + money(c.delta) : '')" />
                    }
                  </div>
                  @if (contrasteDelPeriodo().length) {
                    <div class="cm-table-wrap dt-scope">
                      <p-table [value]="contrasteDelPeriodo()" dataKey="route_code" size="small" [customSort]="true" (sortFunction)="ordenar($event)"
                               class="dt-stack surf-table surf-table--plain">
                        <ng-template #header>
                          <tr>
                            <th scope="col" pSortableColumn="route_code">Ruta <p-sort-icon field="route_code" /></th>
                            <th scope="col" pSortableColumn="beneficiario_nombre">Chofer <p-sort-icon field="beneficiario_nombre" /></th>
                            <th scope="col" class="comm-num" pSortableColumn="libro_a_pagar">Pagó el Excel <p-sort-icon field="libro_a_pagar" /></th>
                            <th scope="col" class="comm-num" pSortableColumn="motor_a_pagar">Pagaría la Suite <p-sort-icon field="motor_a_pagar" /></th>
                            <th scope="col" class="comm-num" pSortableColumn="delta_a_pagar">Diferencia <p-sort-icon field="delta_a_pagar" /></th>
                            <th scope="col" pSortableColumn="veredicto">Lectura <p-sort-icon field="veredicto" /></th>
                          </tr>
                        </ng-template>
                        <ng-template #body let-c>
                          <tr>
                            <td role="cell" data-label="Ruta">{{ c.route_code }}</td>
                            <td role="cell" data-label="Chofer" class="cm-name">{{ nombrePropio(c.beneficiario_nombre) || '—' }}</td>
                            <td role="cell" data-label="Pagó el Excel" class="comm-num">{{ money(c.libro_a_pagar) }}</td>
                            <td role="cell" data-label="Pagaría la Suite" class="comm-num">{{ money(c.motor_a_pagar) }}</td>
                            <td role="cell" data-label="Diferencia" class="comm-num">{{ money(c.delta_a_pagar) }}</td>
                            <td role="cell" data-label="Lectura">{{ etiquetaVeredictoContraste(c.veredicto) }}</td>
                          </tr>
                        </ng-template>
                        <ng-template #footer>
                          <tr class="cm-total">
                            <td colspan="2">Total · {{ contrasteDelPeriodo().length }} rutas</td>
                            <td class="comm-num" data-label="Pagó el Excel">{{ money(sumar(contrasteDelPeriodo(), 'libro_a_pagar')) }}</td>
                            <td class="comm-num" data-label="Pagaría la Suite">{{ money(sumar(contrasteDelPeriodo(), 'motor_a_pagar')) }}</td>
                            <td class="comm-num" data-label="Diferencia">{{ money(sumar(contrasteDelPeriodo(), 'delta_a_pagar')) }}</td>
                            <td></td>
                          </tr>
                        </ng-template>
                      </p-table>
                    </div>
                  }
                  @if (puedeGestionar()) {
                    <button type="button" pButton severity="secondary" [text]="true" size="small" [disabled]="contrastando()" (click)="correrContraste()">
                      @if (contrasteAvance(); as a) { Comparando la catorcena {{ a.actual }} · {{ a.hechas }} de {{ a.total }} }
                      @else { Volver a comparar }
                    </button>
                  }
                  @if (contrasteFallas().length) {
                    <p class="cm-micro" role="alert">No se pudieron comparar {{ contrasteFallas().length }}: {{ contrasteFallas().join(' · ') }}</p>
                  }
                }
              </details>
            }

            <!-- Anular es raro y destructivo: va al final, lejos del botón del paso, y pide confirmación. -->
            @if (!esProyeccion() && sePuedeAnularYo(r)) {
              <p class="cm-anular">
                <button type="button" pButton severity="danger" [text]="true" size="small" [disabled]="actuando()"
                        (click)="confirmarActo(r, 'void')">Anular el cálculo</button>
                <span class="cm-micro cm-muted">La catorcena queda sin calcular hasta que se calcule otra vez.</span>
              </p>
            }

            <!-- [RD.111] Clic (o Enter) en una ruta: por qué cobra lo que cobra, del total al ticket. -->
            <app-side-peek [(open)]="desgloseAbierto" mode="window"
                           [title]="desgloseTitulo()" [subtitle]="sel() ? ('Catorcena ' + sel()!.period_no + ' · ' + rango(sel()!)) : null">
              @if (desgloseAbierto() && desgloseLinea() && sel()) {
                <app-comisiones-desglose [linea]="desgloseLinea()!" [periodId]="sel()!.period_id"
                                         [motivoTexto]="desgloseLinea()!.motivo_no_pago ? etiquetaVeredicto(desgloseLinea()!.motivo_no_pago) : ''"
                                         [ventaMedida]="run()?.data_as_of ?? null" />
              }
            </app-side-peek>
          } @else if (!sel()!.run_id) {
            <section class="cm-sec" aria-label="Esta catorcena no tiene cálculo">
              @switch (sel()!.estado_calculo) {
                @case ('futura') { <p>Empieza el {{ dia(sel()!.date_from) }}.</p> }
                @case ('en_curso') {
                  <p>Está corriendo: cierra el {{ dia(sel()!.date_to) }} y la Suite la calcula a la mañana siguiente.</p>
                  @if (proyectando()) { <p class="cm-muted" role="status">Calculando cómo va…</p> }
                  @else if (proyeccionFallo()) {
                    <p class="cm-err" role="alert"><i class="pi pi-times-circle" aria-hidden="true"></i> No se pudo calcular cómo va.
                      <button type="button" pButton severity="secondary" [text]="true" size="small" class="cm-enlinea" (click)="elegir(sel()!)">Reintentar</button></p>
                  }
                }
                @default { <p>Cerró el {{ dia(sel()!.date_to) }} y <strong>no tiene cálculo</strong>. La Suite lo hace sola cada mañana; si urge, se calcula aquí.</p> }
              }
              @if (sinCalcular().length && puedeGestionar()) {
                <div class="cm-acto">
                  <button type="button" pButton class="cm-grande" [disabled]="recalculando()" (click)="recalcularDesde(sinCalcular()[0].period_id)">
                    {{ recalculando() ? 'Calculando…' : sinCalcular().length === 1 ? 'Calcular la catorcena ' + sinCalcular()[0].period_no : 'Calcular ' + sinCalcular().length + ' catorcenas, desde la ' + sinCalcular()[0].period_no }}
                  </button>
                  <p class="cm-acto-txt cm-micro cm-muted">Queda en borrador. Lo ya pagado no se toca.</p>
                </div>
                @if (recalc(); as rr) {
                  <div class="cm-recalc" role="status">
                    <p>{{ rr.calculadas.length }} {{ rr.calculadas.length === 1 ? 'calculada' : 'calculadas' }}@if (rr.fallas.length) {, <strong class="cm-neg">{{ rr.fallas.length }} con falla</strong>}</p>
                    @for (s of rr.saltadas; track s.period_no) { <p class="cm-micro cm-muted">La catorcena {{ s.period_no }} no se tocó: {{ s.motivo }}</p> }
                    @for (f of rr.fallas; track f) { <p class="cm-micro cm-neg">{{ f }}</p> }
                  </div>
                }
              }
            </section>
          } @else {
            <p class="cm-empty">Cargando la catorcena…</p>
          }
        </div>
      </app-load-state>

    </div>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './comisiones.css',
})
export class ComercialComisionesComponent {
  /** Un solo modo de escribir el nombre: el padrón trae a unos en mayúsculas y a otros no. */
  readonly nombrePropio = nombrePropio;
  private readonly api = inject(ComercialService);
  private readonly perms = inject(PermissionsService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(MessageService);
  private readonly confirm = inject(ConfirmationService);

  /**
   * ⭐ El ÚNICO control de esta pantalla, y aparece sólo cuando hay un hueco que llenar.
   *
   * No contradice el "sin botones": lo que no debe depender de que alguien apriete algo es
   * **leer**, y leer sigue costando 2.7 ms sin tocar nada. Esto es el trámite manual que se
   * pidió explícitamente — producir el número de una quincena cerrada, y reconvertir desde el
   * periodo en que aplica una escala nueva. Es el mismo acto las dos veces.
   */
  readonly puedeGestionar = computed(() => this.perms.has(Permission.COMMERCIAL_COMMISSIONS_GESTIONAR));

  // `[DP.3.2]` Las reglas que faltan definir las lee y las pinta `app-comisiones-reglas-faltantes`
  // (`[RD.C3.1]`): cada pantalla de comisiones con su vista.
  readonly recalculando = signal(false);
  readonly recalc = signal<CommissionRecalcResult | null>(null);

  readonly opAnio = [2026, 2027].map((y) => ({ value: y, label: String(y) }));
  readonly opCatorcena = computed(() => this.board().map((p) => ({ value: p.period_id, label: this.opcionCatorcena(p) })));
  /** Cuántas solicitudes de esta catorcena ya tecleó Prevención. Cero o sin leer no se pinta. */
  readonly tecleadas = signal(0);
  sumar<T extends object>(filas: readonly T[], campo: keyof T): number {
    return sumaEnCentavos(filas, (f) => f[campo] as number | string | null);
  }
  /** «12 de 12»; si vendió en más días que los de su plaza, se dice con palabras: «13 de 12» no se entiende. */
  diasTxt(l: CommissionLine): string {
    if (l.dias_con_venta == null) return '—';
    if (l.dias_esperados == null) return String(l.dias_con_venta);
    const mas = l.dias_con_venta - l.dias_esperados;
    return mas > 0 ? `${l.dias_con_venta}, ${mas} más que su plaza` : `${l.dias_con_venta} de ${l.dias_esperados}`;
  }
  readonly anio = signal(new Date().getFullYear() >= 2027 ? 2027 : 2026);
  readonly board = signal<CommissionBoardRow[]>([]);
  /**
   * ⭐ Las quincenas que YA CERRARON y no tienen número, resueltas en el servidor con su
   * `current_date` — no con el reloj del navegador, que es de quien mira y no del negocio.
   * Es el único hueco que hay que ver al abrir: vacío significa que no falta nada.
   */
  readonly sinCalcular = signal<{ period_id: string; period_no: number; date_to: string }[]>([]);
  readonly sel = signal<CommissionBoardRow | null>(null);
  readonly run = signal<CommissionRunDetail | null>(null);
  /** `[RD.65]` La proyeccion esta en vuelo: su hueco muestra esqueleto, no un guion. */
  readonly proyectando = signal(false);
  /** `[RD.65]` La proyeccion fallo. Se DECLARA en su sitio; el resto de la pantalla sigue viva. */
  readonly proyeccionFallo = signal(false);
  /** `[RD.65]` Lo que se ve NO es una corrida: es el motor mirando un periodo que aun corre. */
  readonly esProyeccion = computed(() => !!this.run() && !this.sel()?.run_id);
  /** `[RD.111]` El chofer cuyo desglose está abierto. */
  readonly desgloseLinea = signal<CommissionLine | null>(null);
  readonly desgloseAbierto = signal(false);
  readonly desgloseTitulo = computed(() => {
    const l = this.desgloseLinea();
    return l ? `Ruta ${l.route_code} · ${l.beneficiario_nombre || 'sin chofer en «Quién cobra»'}` : '';
  });
  /** PrimeNG tipa `data` como fila o lista (por el modo múltiple); acá es selección simple. */
  abrirDesglose(l: CommissionLine | CommissionLine[] | null | undefined): void {
    if (!l || Array.isArray(l)) return;
    this.desgloseLinea.set(l);
    this.desgloseAbierto.set(true);
  }
  /** Un supervisor suma varias rutas y no tiene un desglose propio: sólo se abre el de un chofer. */
  abrirDePago(p: RenglonDePago | RenglonDePago[] | null | undefined): void {
    if (p && !Array.isArray(p)) this.abrirDesglose(p.linea);
  }
  /** La tira del sub-módulo: sin ella la pantalla es un callejón sin salida. */
  readonly tabsRD = RUTA_DIRECTA_TABS;
  readonly tabsComisiones = tabsDeComisiones('/comercial/comisiones');
  readonly cargando = signal(false);
  readonly err = signal<string | null>(null);

  /** Hoy en texto `YYYY-MM-DD`, para comparar con las fechas del servidor SIN construir `Date`. */
  private readonly hoy = (() => {
    const d = new Date();
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  })();

  /** La quincena que corre hoy. Existe aunque nadie la haya calculado todavia. */
  readonly enCurso = computed<CommissionBoardRow | null>(() =>
    this.board().find((p) => p.date_from <= this.hoy && this.hoy <= p.date_to) ?? null);

  /**
   * La quincena que importa. ⚠️ El ultimo recurso es **la que corre hoy, tenga corrida o no**:
   * la primera version caia a `null` cuando no habia ninguna corrida, y entonces la pantalla
   * abria sin nada que mirar y sin nada que elegir. Un tablero vacio tiene que seguir diciendo
   * en que dia vive.
   */
  readonly destacada = computed<CommissionBoardRow | null>(() => {
    const b = this.board();
    return this.porPagar(b) ?? b.find((r) => r.status === 'en_curso') ?? this.enCurso() ?? null;
  });

  /** "Q18, Q19 y Q20" — la lista que la pantalla nombra, sin obligar a contarlas en el rail. */
  readonly listaSinCalcular = computed(() => {
    const q = this.sinCalcular().map((p) => String(p.period_no));
    if (q.length <= 1) return q[0] ?? '';
    return `${q.slice(0, -1).join(', ')} y ${q[q.length - 1]}`;
  });

  /** `[RD.C3.1]` El orden de la tabla: la ruta como número y lo vacío al final. */
  readonly ordenar = ordenarFilas;

  // ── [RD.C3.16] La catorcena como la maqueta ─────────────────────────────────────────────
  readonly diaLargo = diaLargo;
  readonly rangoLargo = rangoLargo;

  /** Los cinco pasos, con el que toca marcado. */
  readonly pasos = computed(() => {
    const r = this.run();
    const g = this.generacion();
    const generadas = !r || g?.run_id !== r.id ? null
      : g.solicitudes.length > 0 && g.solicitudes.every((s) => s.status === 'creada');
    return pasosDeLaCatorcena(r?.status ?? null, estadoRevision(this.revision(), r?.id ?? ''), generadas, this.esProyeccion());
  });

  /** Para quién es la pantalla en este momento: el paso que toca. */
  readonly papel = computed(() => {
    if (!this.run()) return 'la catorcena';
    if (this.esProyeccion()) return 'catorcena en curso';
    const aqui = this.pasos().find((p) => p.estado === 'aqui')?.n ?? 6;
    return ['Cálculo', 'Revisión de Prevención', 'Autorización de Dirección', 'Solicitudes de gasto', 'Pago'][aqui - 1] ?? 'Pagada';
  });

  readonly avisosRev = computed(() => {
    const r = this.run();
    // A media catorcena casi toda ruta sigue bajo el primer escalón: avisar de cada una sería ruido.
    // Lo que hay que revisar se revisa cuando cierra.
    if (!r || this.esProyeccion()) return [];
    return avisosDeRevision(r.lines, r.gates, (n) => this.money(n), (d) => this.detalleGate(d));
  });

  /** `[RD.C3.17]` Lo que necesita a una persona; lo demás, el motor ya lo resolvió y se informa cerrado. */
  readonly porDecidir = computed(() => this.avisosRev().filter((a) => a.decide));
  readonly resueltos = computed(() => this.avisosRev().filter((a) => !a.decide));

  /** El paso que toca, en una línea, y el que sigue. Nulo si ya está pagada. */
  readonly pasoActual = computed(() => {
    const ps = this.pasos();
    const i = ps.findIndex((p) => p.estado === 'aqui');
    if (i < 0) return null;
    return { n: ps[i].n, texto: ps[i].texto, siguiente: ps[i + 1]?.texto ?? null };
  });

  readonly aQuien = computed(() => aQuienSePaga(this.run()?.lines ?? []));
  readonly totalAQuien = computed(() => this.aQuien().reduce((s, x) => s + Math.round(x.aPagar * 100), 0) / 100);

  readonly zonas = computed(() => zonasDeChoferes(this.run()?.lines ?? []));

  /** Las cuatro cifras de la maqueta: cuánto, a quién, cuántos avisos y contra la anterior. */
  readonly resumen = computed<MetricStripItem[]>(() => {
    const r = this.run();
    if (!r) return [];
    const q = quienCobra(r.lines);
    const avisos = this.porDecidir().length;
    const contra = this.sel() ? contraLaAnterior(this.board(), this.sel()!.period_id) : null;
    const items: MetricStripItem[] = [
      { label: this.esProyeccion() ? 'Acumulado, sin impuestos' : 'A pagar, sin impuestos', value: this.money(aPagar(r.lines)),
        ...(this.esProyeccion() ? {} : { sub: this.cuantoTieneSolicitud(r.lines) }) },
      { label: 'Quién cobra', value: `${q.personas} ${q.personas === 1 ? 'persona' : 'personas'}`,
        sub: `${q.choferes} ${q.choferes === 1 ? 'chofer' : 'choferes'} y ${q.supervisores} ${q.supervisores === 1 ? 'supervisor' : 'supervisores'}, en ${q.rutas} ${q.rutas === 1 ? 'ruta' : 'rutas'}`
          + (q.sinNombre ? ` · ${q.sinNombre === 1 ? 'una ruta sin chofer' : q.sinNombre + ' rutas sin chofer'}` : '') },
      this.esProyeccion()
        ? { label: 'Por decidir', value: '—', sub: 'se revisa cuando cierre la catorcena' }
        : { label: 'Por decidir', value: avisos ? `${avisos} ${avisos === 1 ? 'cosa' : 'cosas'}` : 'nada',
          ...(avisos ? { tone: 'warn' as const } : {}), sub: avisos ? 'abajo, cada una con su botón' : 'todas las rutas quedaron calculadas' },
    ];
    if (this.pasoActual()?.n !== 3) return items;
    if (contra) {
      const signo = contra.delta > 0 ? '+' : contra.delta < 0 ? '−' : '';
      items.push({
        label: `Contra la catorcena ${contra.periodo}`,
        value: `${signo}${this.money(Math.abs(contra.delta))}${contra.pct != null ? ` · ${signo}${Math.abs(Math.round(contra.pct))} %` : ''}`,
        sub: contra.subtotalPct != null
          ? `la venta sin impuestos ${contra.subtotalPct >= 0 ? 'subió' : 'bajó'} ${Math.abs(Math.round(contra.subtotalPct))} %`
          : 'sin la venta de la anterior',
      });
    } else {
      items.push({ label: 'Contra la anterior', value: '—', sub: 'no hay una catorcena anterior calculada' });
    }
    return items;
  });

  /** Lo que sale en solicitudes de gasto contra lo que no: los supervisores y las rutas sin chofer quedan fuera. */
  private cuantoTieneSolicitud(lines: readonly CommissionLine[]): string {
    const enSolicitud = solicitudesQueGeneraria(lines).solicitudes.reduce((s, x) => s + Math.round(x.total * 100), 0) / 100;
    const resto = Math.round((aPagar(lines) - enSolicitud) * 100) / 100;
    return resto > 0 ? `${this.money(enSolicitud)} en solicitudes de gasto; ${this.money(resto)} sin solicitud` : 'todo en solicitudes de gasto';
  }

  comisionYBonos(l: CommissionLine): number {
    return (Math.round((Number(l.comision) || 0) * 100) + Math.round((Number(l.bonos) || 0) * 100)) / 100;
  }

  opcionCatorcena(p: CommissionBoardRow): string {
    return `${p.period_no} · ${this.rango(p)} · ${this.etiquetaEstado(p)}`;
  }

  elegirPorId(id: string): void {
    const p = this.board().find((x) => x.period_id === id);
    if (p) this.elegir(p);
  }

  /** El botón de un aviso: abre el desglose de la ruta o baja a su sección. */
  accionDeAviso(x: AccionDeAviso): void {
    if (x.desglose) {
      const l = this.run()?.lines.find((y) => y.beneficiario === 'chofer' && y.route_code === x.desglose);
      if (l) this.abrirDesglose(l);
      return;
    }
    if (x.ancla) {
      const el = document.getElementById(x.ancla);
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      el?.focus({ preventScroll: true });
    }
  }

  readonly choferes = computed(() =>
    (this.run()?.lines ?? []).filter((l) => l.beneficiario === 'chofer' && !this.esFuera(l)));

  readonly fuera = computed(() =>
    (this.run()?.lines ?? []).filter((l) => l.beneficiario === 'chofer' && this.esFuera(l)));

  constructor() {
    // [RD.C3.19] Solicitudes regresa a SU catorcena: el año y la catorcena vienen en la dirección.
    const q = inject(ActivatedRoute).snapshot.queryParamMap;
    const anio = Number(q.get('anio'));
    const pedido = this.opAnio.some((o) => o.value === anio);
    if (pedido) this.anio.set(anio);
    this.cargar(q.get('catorcena'), !pedido);
  }

  /** La última que todavía se paga: en borrador o autorizada. */
  private porPagar(b: readonly CommissionBoardRow[]): CommissionBoardRow | undefined {
    return [...b].reverse().find((r) => r.status === 'borrador' || r.status === 'aprobado');
  }

  /**
   * `alEntrar`: nadie escogió año. La catorcena 26 termina el 30 de diciembre y se paga el 2 de enero: si
   * en el año nuevo no hay nada por pagar y en el anterior sí, se abre el anterior. Al escoger el año a
   * mano se respeta lo escogido.
   */
  cargar(pedida: string | null = null, alEntrar = false) {
    this.cargando.set(true);
    this.err.set(null);
    // `[RD.52]` El contraste va en su propia llamada y NO bloquea el tablero: lee tabla (11 ms
    // medidos) y si falla, la pestaña no aparece y la pantalla sigue sirviendo igual.
    this.contraste.set(null);
    this.cargarContraste();
    this.falto.set(null);
    this.cargarFalto();
    // `[RD.C3.1]` El universo, el padrón, los bonos y el tabulador ya no se piden aquí: cada uno
    // lo pide su pantalla al abrirse (RD.UI.19 contaba 16 peticiones al abrir ésta).
    this.api.commissionBoard(this.anio()).subscribe({
      next: (b) => {
        this.board.set(b.periodos);
        this.sinCalcular.set(b.sin_calcular ?? []);
        const suya = pedida ? b.periodos.find((p) => p.period_id === pedida) : undefined;
        if (alEntrar && !suya && !this.porPagar(b.periodos) && this.opAnio.some((o) => o.value === this.anio() - 1)) {
          this.siQuedoUnaDelAnterior();
        }
        this.cargando.set(false);
        const d = suya ?? this.destacada();
        if (d) this.elegir(d);
        else { this.sel.set(null); this.run.set(null); }
      },
      error: (e) => { this.cargando.set(false); this.err.set(motivoComisiones(e, 'leer las catorcenas')); },
    });
  }

  private siQuedoUnaDelAnterior(): void {
    const anterior = this.anio() - 1;
    this.api.commissionBoard(anterior).subscribe({
      next: (b) => {
        // Si mientras tanto la persona ya escogió otro año, manda lo que escogió.
        if (this.anio() !== anterior + 1 || !this.porPagar(b.periodos)) return;
        this.anio.set(anterior);
        this.cargar();
      },
      // Sin respuesta se queda el año en curso, que ya está pintado.
      error: () => undefined,
    });
  }

  /**
   * `[RD.65]` La proyeccion con la forma que la pantalla sabe pintar.
   *
   * ⛔ Aqui habia un `d as CommissionRunDetail` y TypeScript lo rechazo con razon: al payload
   * del preview le faltan `id`, `origen`, `updated_at` y `notes`, y sus lineas no traen `id`.
   * Un `as` no convierte nada -- AFIRMA, y es el mismo defecto que `[RD.60.3]`, donde un
   * `{ rn: number }` sobre una fila de `raw()` dejo una pantalla en cero durante meses.
   *
   * Los cuatro campos se llenan con lo que de verdad son, no con relleno:
   *  · `id`: cadena vacia. NO hay corrida -- es justo lo que la distingue, y `esProyeccion()`
   *    se apoya en `sel().run_id`, no en esto.
   *  · `origen`: `proyeccion`, que es el origen real de estas cifras.
   *  · `updated_at`: AHORA, y aqui si es cierto: mide cuando se CALCULO la proyeccion, que
   *    acaba de ocurrir. No se confunde con la edad del DATO, que viaja en `data_as_of` y
   *    sale del servidor.
   *  · el `id` de cada linea: su `route_code`, que es su llave natural en este payload.
   */
  private conNombres(d: CommissionRunDetail): CommissionRunDetail {
    return { ...d, lines: (d.lines ?? []).map((l) => ({ ...l, beneficiario_nombre: nombrePropio(l.beneficiario_nombre) || null })) };
  }

  private comoCorrida(d: CommissionRunPayload): CommissionRunDetail {
    return {
      ...d,
      id: '',
      origen: 'proyeccion',
      updated_at: new Date().toISOString(),
      notes: null,
      // `[RD.97]` La tabla lee `beneficiario_nombre`, que es el nombre CONGELADO en la línea de
      // una corrida guardada. La vista previa no guarda nada y lo trae como `chofer_nombre` /
      // `supervisor_nombre`: sin esto la columna Chofer salía «—» en las 11 rutas.
      lines: d.lines.map((l) => ({
        ...l,
        id: l.route_code,
        beneficiario_nombre: nombrePropio(l.beneficiario_nombre
          ?? (l.beneficiario === 'chofer' ? l.chofer_nombre : l.supervisor_nombre)) || null,
      })),
    };
  }

  /**
   * `[RD.65]` Abre un periodo. Si NO tiene corrida y todavia corre, se pide la PROYECCION.
   *
   * ⛔ Antes esta funcion hacia `if (!p.run_id) return;` y se iba: la quincena en curso
   * quedaba en blanco los 14 dias, y lo unico que la pantalla decia era «todavia corre: no se
   * calcula hasta que cierre». Cierto, pero inutil -- el usuario pasa media quincena sin saber
   * como va, y la cifra SI se puede calcular: `POST /commissions/preview` existe desde
   * `[RD.22]`, corre el mismo motor con `dryRun` y no deja fila. El freno de periodo abierto
   * lo deja pasar a proposito. Nadie la llamaba.
   *
   * ⚠️ Va APARTE y no bloquea: medido contra prod, su consulta mas lenta (`SQL_COSTO_DIA`)
   * tarda 874 ms, y el tablero entero carga en 33. Pedirla en serie pondria la pantalla al
   * filo del segundo por una cifra que es secundaria. Se pide sola y llega cuando llega.
   */
  elegir(p: CommissionBoardRow) {
    this.sel.set(p);
    this.run.set(null);
    this.revision.set(null);
    this.revisionFallo.set(false);
    this.tecleadas.set(0);
    this.proyectando.set(false);
    this.proyeccionFallo.set(false);
    // ⛔ `[RD.92]` Una respuesta que llega cuando ya se eligió OTRA quincena se tira. Con la
    //    proyección por fin dibujada, la corrida de Q21 llegando tarde se habría pintado como
    //    «proyección» de Q22 (la plantilla decide por `sel().run_id`).
    const sigue = () => this.sel()?.period_id === p.period_id;
    if (p.run_id) {
      if (p.status === 'borrador') {
        // Si no se puede leer, no se afirma nada: la frase sólo sale con un número leído.
        this.api.commissionSolicitudesTecleadas(p.period_id).subscribe({
          next: (ts) => { if (sigue()) this.tecleadas.set((ts ?? []).filter((x) => x.status !== 'rechazada').length); },
          error: () => { if (sigue()) this.tecleadas.set(0); },
        });
      }
      this.api.commissionRun(p.run_id).subscribe({
        next: (d) => { if (sigue()) { this.run.set(this.conNombres(d)); this.cargarRevision(d.id); this.cargarGeneracion(d.id); } },
        error: (e) => { if (sigue()) this.err.set(motivoComisiones(e, 'leer la catorcena')); },
      });
      return;
    }
    if (p.estado_calculo !== 'en_curso') return;
    this.proyectando.set(true);
    this.api.commissionPreview(p.period_id).subscribe({
      next: (d) => { if (!sigue()) return; this.run.set(this.comoCorrida(d)); this.proyectando.set(false); },
      // ⛔ Un fallo de la proyeccion NO es un fallo de la pantalla: el tablero, el contraste y
      //    el historial siguen sirviendo. Se declara en su sitio, no en el banner de error.
      error: () => { if (!sigue()) return; this.proyectando.set(false); this.proyeccionFallo.set(true); },
    });
  }

  /** `[RD.92]` La fecha de pago ya pasó y la quincena no está pagada. */
  pagoVencido(p: CommissionBoardRow): boolean {
    return !!p.pay_date && p.pay_date < this.hoy && p.status !== 'pagado';
  }

  // ── Lectura ────────────────────────────────────────────────────────────────────────────

  private esFuera(l: CommissionLine): boolean {
    // [RD.103.2] bajo_piso / sin_costo / sin_tabulador son rutas que COMISIONAN y esta quincena
    // no cobran: están dentro del universo, no fuera. Contarlas fuera escondía a quién se le debe.
    const DENTRO = new Set(['sin_dato_en_la_fuente', 'bajo_umbral', 'bajo_piso', 'sin_costo', 'sin_tabulador']);
    return !!l.motivo_no_pago && !DENTRO.has(l.motivo_no_pago);
  }

  pagan(): number { return this.choferes().filter((l) => !l.motivo_no_pago).length; }

  /**
   * `[RD.C1.0b]` **Lo que de verdad se descontó**, que no siempre es la nómina entera.
   *
   * Cuando el pago toca el piso de cero (`deduccion_status = 'tope_piso'`), la nómina mandaba
   * descontar más de lo que el chofer ganó: sólo se descontó lo ganado. ⛔ Pintar «−$5,000»
   * junto a «A pagar $0» haría creer que se cobraron $5,000 — y se cobraron $1,200.
   */
  nominaAplicada(l: CommissionLine): number {
    const mandada = Number(l.nomina_banco) || 0;
    if (l.deduccion_status !== 'tope_piso') return mandada;
    return Math.min(mandada, Math.max(0, (Number(l.comision) || 0) + (Number(l.bonos) || 0)));
  }

  bloqueantes(r: CommissionRunDetail): CommissionGate[] {
    return (r.gates ?? []).filter((g) => g.estado === 'bloquea');
  }

  /**
   * `[RD.97]` Lo que se pinta en rojo. En lo acumulado de una quincena en curso, `periodo_cerrado`
   * y `frescura` bloquean SIEMPRE — es la definición de «en curso» — y no se muestran como
   * problema. ⚠️ `proximoActo()` sigue leyendo `bloqueantes()` completo: esto es sólo la pintura.
   */
  bloqueantesVisibles(r: CommissionRunDetail): CommissionGate[] {
    const todas = this.bloqueantes(r);
    if (!this.esProyeccion()) return todas;
    return todas.filter((g) => g.gate !== 'periodo_cerrado' && g.gate !== 'frescura');
  }

  /**
   * `[AUD-CM.13]` Renglones con veredicto `sin_costo` que SÍ traen costo. Es la huella del defecto
   * que arregló `[RD.96]` (2026-10-28): el acumulador arrancaba en el peor veredicto y no salía.
   * Una corrida guardada antes conserva el veredicto viejo. Q21 (calculada el 23-oct) lo tenía en
   * 22 de 22 renglones con markup medido. Mientras quede uno, Aprobar no se ofrece.
   * ⚠️ Sólo la pantalla lo frena: `setStatus` del servidor no lo revisa (deuda nombrada).
   */
  costoRancio(r: CommissionRunDetail): number {
    return (r.lines ?? []).filter((l) => l.costo_veredicto === 'sin_costo'
      && (l.costo != null || l.cogs_ruta != null || l.cogs_erp != null)).length;
  }

  /** `[AUD-CM.14]` El detalle de una compuerta llega del motor con sus códigos (`fuente_unica`). */
  detalleGate(d: string | null | undefined): string {
    const M: Record<string, string> = {
      fuente_unica: 'una sola fuente de costo',
      fuente_parcial: 'costo parcial',
      fuente_inestable: 'costo inestable (Wincaja)',
      sin_metrica_no_paga: 'sin métrica',
    };
    // El motor escribe «N bono(s) sobre costo a/b»: se traduce la lista entera, con su «costo».
    return (d ?? '').replace(/costo ((?:fuente_[a-z]+|sin_metrica_no_paga)(?:\/(?:fuente_[a-z]+|sin_metrica_no_paga))*)/g,
      (_m, lista: string) => lista.split('/').map((c) => M[c] ?? c).join(' o '));
  }

  // ── `[RD.52]` El contraste ────────────────────────────────────────────────────────────────

  readonly contraste = signal<CommissionContrast | null>(null);
  readonly contrastando = signal(false);
  /** `[RD.98]` Por qué quincena va el contraste: se corre de a una y se ve avanzar. */
  readonly contrasteAvance = signal<{ actual: number; hechas: number; total: number } | null>(null);
  /** Las quincenas que no se pudieron contrastar, con el motivo del servidor. No se tragan. */
  readonly contrasteFallas = signal<string[]>([]);

  // ── `[RD.56]` Lo que faltó ────────────────────────────────────────────────────────────────

  readonly falto = signal<CommissionHeadroom | null>(null);

  /** Las filas de la quincena elegida que tienen algo que perseguir, lo más cerca primero. */
  readonly faltoDelPeriodo = computed<CommissionHeadroomRow[]>(() => {
    const f = this.falto(); const p = this.sel();
    if (!f || !p) return [];
    // [AUD-CM.1] Solo las rutas que comisionan en esta corrida: «Lo que faltó» le decía a 1V001
    // («no es ruta de camión») cuánto le faltó para un escalón que no le aplica (7 de 12 renglones).
    const comisionan = new Set(this.choferes().map((l) => l.route_code));
    return f.filas
      .filter((x) => x.period_no === p.period_no && x.cercania !== 'en_el_tope' && comisionan.has(x.route_code))
      .sort((a, b) => (a.escalon_falta ?? 9e9) - (b.escalon_falta ?? 9e9));
  });

  cargarFalto(): void {
    this.api.commissionHeadroom(this.anio()).subscribe({
      next: (f) => this.falto.set(f),
      error: () => this.falto.set(null),
    });
  }

  /** Las filas del contraste de la quincena que esté seleccionada. */
  readonly contrasteDelPeriodo = computed<CommissionContrastRow[]>(() => {
    const c = this.contraste(); const p = this.sel();
    if (!c || !p) return [];
    return c.filas.filter((f) => f.period_no === p.period_no);
  });

  /**
   * ⭐ El resumen NO se recalcula en el navegador: viene del servidor, que es donde vive el
   * veredicto. Acá sólo se ordena para que lo que no se puede juzgar quede arriba, no al final
   * donde nadie llega — mismo criterio que `ORDEN_KPI_ESTADO` de `[CDRP.2]`.
   */
  private readonly ORDEN_VEREDICTO: Record<string, number> = {
    sin_corrida_del_motor: 0, el_motor_no_paga: 1, solo_el_motor_paga: 2,
    difiere: 3, difiere_poco: 4, ninguno_paga: 5, cuadra: 6,
  };
  readonly resumenContraste = computed(() => {
    const c = this.contraste();
    if (!c) return [];
    return [...c.resumen].sort((a, b) =>
      (this.ORDEN_VEREDICTO[a.veredicto] ?? 9) - (this.ORDEN_VEREDICTO[b.veredicto] ?? 9));
  });

  etiquetaVeredictoContraste(v: string): string {
    const M: Record<string, string> = {
      cuadra: 'Cuadra', difiere_poco: 'Difiere poco', difiere: 'Difiere',
      el_motor_no_paga: 'La Suite no lo paga', solo_el_motor_paga: 'Sólo lo paga la Suite',
      ninguno_paga: 'Ninguno paga', sin_corrida_del_motor: 'Sin comparar',
      solo_el_motor: 'Sólo en la Suite',
    };
    return M[v] ?? v;
  }

  sevContraste(v: string): 'success' | 'warn' | 'danger' | 'secondary' {
    if (v === 'cuadra') return 'success';
    if (v === 'difiere_poco' || v === 'ninguno_paga') return 'secondary';
    if (v === 'sin_corrida_del_motor') return 'warn';
    return 'danger';
  }

  cargarContraste(): void {
    this.api.commissionContrast(this.anio()).subscribe({
      next: (c) => this.contraste.set(c),
      // Sin contraste la pantalla sigue sirviendo: la pestaña simplemente no aparece.
      error: () => this.contraste.set(null),
    });
  }

  /**
   * `[RD.98]` Contrasta las quincenas con LIBRO, de a una. Antes era una sola petición por el año
   * (~12 s × 20 quincenas): detrás del túnel no podía terminar, y las fallas por quincena que el
   * servidor sí devolvía se tiraban sin mostrarse. Sólo las de libro: la de Q21 es del motor, y
   * contrastarla contra el motor siempre cuadraría.
   */
  correrContraste(): void {
    if (this.contrastando()) return;
    const cola = this.board()
      .filter((p) => p.origen === 'libro' && p.run_id && p.date_to < this.hoy)
      .sort((a, b) => a.period_no - b.period_no);
    this.contrasteFallas.set([]);
    if (!cola.length) {
      this.err.set('Este año no hay catorcenas pagadas con el Excel para comparar.');
      return;
    }
    this.contrastando.set(true);
    const paso = (i: number): void => {
      if (i >= cola.length) {
        this.contrastando.set(false);
        this.contrasteAvance.set(null);
        this.cargarContraste();
        return;
      }
      const p = cola[i];
      this.contrasteAvance.set({ actual: p.period_no, hechas: i, total: cola.length });
      this.api.commissionContrastRunPeriod(p.period_id).subscribe({
        next: () => paso(i + 1),
        error: (e) => {
          this.contrasteFallas.update((f) => [...f,
            `catorcena ${p.period_no}: ${motivoComisiones(e, 'compararla')}`]);
          paso(i + 1);
        },
      });
    };
    paso(0);
  }

  // ── Formato ────────────────────────────────────────────────────────────────────────────

  // `[RD.C3.1]` El formato vive en `comisiones-comun.ts`: una copia para las cuatro pantallas.
  private readonly MESES = MESES;
  readonly dia = dia;
  readonly money = money;

  rango(p: { date_from: string; date_to: string }): string {
    const mf = Number(p.date_from.slice(5, 7));
    const mt = Number(p.date_to.slice(5, 7));
    const df = Number(p.date_from.slice(8, 10));
    return mf === mt ? `${df} – ${this.dia(p.date_to)}`
      : `${df} ${this.MESES[mf - 1]} – ${this.dia(p.date_to)}`;
  }

  /** Para un timestamp si vale `Date`: es un instante, no una fecha de negocio. */
  cuando(ts: string | null): string {
    if (!ts) return 'sin fecha';
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return 'sin fecha';
    const min = Math.round((Date.now() - d.getTime()) / 60000);
    if (min < 1) return 'hace un momento';
    if (min < 60) return `hace ${min} min`;
    if (min < 1440) return `hace ${Math.round(min / 60)} h`;
    return `hace ${Math.round(min / 1440)} d`;
  }

  /**
   * ⛔ Antes todo lo que no tenía corrida decía **"sin corrida"**, y eso tapaba la distinción
   * que más importa: la quincena que está corriendo todavía no puede tener número, y la que
   * cerró hace diez días y no lo tiene es trabajo pendiente. El mismo chip gris para las dos
   * hacía que una quincena olvidada se viera normal.
   */
  /**
   * ⭐ La ruta tiene menos días con venta que sus hermanas de plaza. Medido contra el libro
   * (Q10–Q20): de 22 marcadas, **14 descuadran de verdad y 8 no** — ésas cuadran al 0.0% porque
   * el camión en serio no salió. Por eso se señala y no se tacha nada.
   */
  /**
   * ⚠️ `fallas` y `saltadas` NO se tragan ni se resumen en "listo": una quincena que el motor se
   * negó a tocar es trabajo que sigue pendiente, y esconderla haría leer como terminado lo que
   * no lo está. Se recarga el tablero igual, porque lo que SÍ se calculó ya está escrito.
   */
  recalcularDesde(periodId: string): void {
    if (this.recalculando()) return;
    this.recalculando.set(true);
    this.recalc.set(null);
    this.err.set(null);
    this.api.commissionRecalculateFrom(periodId).subscribe({
      next: (r) => {
        this.recalc.set(r);
        this.recalculando.set(false);
        this.cargar();
      },
      error: (e) => {
        this.recalculando.set(false);
        this.err.set(motivoComisiones(e, 'calcular la catorcena'));
      },
    });
  }

  // ── [RD.83] Los actos ──────────────────────────────────────────────────────────────────
  //
  // ⭐ **Por qué esto no contradice el "sin botones" de la cabecera.** Lo que se quitó en
  // `[RD.22]` fue *calcular* desde el hilo de la petición: costaba 5,762 ms y hacía lenta la
  // lectura. Aprobar, pagar y anular son `UPDATE` de una fila — ni leen venta ni materializan
  // nada. El argumento de rendimiento no los alcanza, y sin ellos el ciclo de cuatro pasos que
  // la pantalla dibuja no se puede recorrer en ningún lado.
  //
  // ⛔ **La máquina de estados NO se reimplementa acá.** El servidor ya la tiene en `setStatus`
  // y es la que manda; esto sólo decide qué ofrecer. Si las dos discrepan, gana el 409 del
  // servidor y se muestra su mensaje tal cual — una copia de la regla en el front se
  // desincroniza y termina ofreciendo un botón que siempre falla.

  /** El acto que toca, o `null` si no hay nada que hacer con esta corrida. */
  proximoActo(r: CommissionRunDetail): 'review' | 'approve' | 'pay' | null {
    // ⛔ Una corrida con compuertas que bloquean NO se aprueba. La compuerta ya se pinta arriba
    // con su motivo; ofrecer el botón igual la volvería decorativa.
    // `[RD.C3.14]` Y antes de aprobar, Prevención la revisa: sin su visto bueno lo que toca es eso.
    if (r.status === 'borrador' && !this.bloqueantes(r).length && !this.costoRancio(r)) {
      return estadoRevision(this.revision(), r.id) === 'visto_bueno' ? 'approve' : 'review';
    }
    if (r.status === 'aprobado') return 'pay';
    return null;
  }

  /** Anular existe mientras el dinero no se haya ido. Lo pagado no se revive ni se deshace. */
  sePuedeAnular(r: CommissionRunDetail): boolean {
    return r.status === 'borrador' || r.status === 'bloqueada' || r.status === 'aprobado';
  }

  // ── [RD.101] (D6) Quién hace cada acto ─────────────────────────────────────────────────
  // ⛔ Esto sólo decide qué OFRECER: el servidor exige la llave y rechaza que apruebe quien
  // calculó. Sin la copia de la regla acá, el que calculó vería «Aprobar» y se comería un 403.

  readonly puedeAprobar = computed(() => this.perms.has(Permission.COMMERCIAL_COMMISSIONS_APROBAR));
  readonly puedePagar = computed(() => this.perms.has(Permission.COMMERCIAL_COMMISSIONS_PAGAR));
  private readonly yo = computed(() => this.auth.user()?.sub ?? null);

  /** ¿Esta persona calculó la corrida? El cron no cuenta como persona (`created_by` nulo). */
  calculeYo(r: CommissionRunDetail): boolean {
    const yo = this.yo();
    return !!yo && !!r.created_by && r.created_by === yo;
  }

  /** El acto que toca Y que esta persona puede hacer. */
  actoPropio(r: CommissionRunDetail): 'review' | 'approve' | 'pay' | null {
    const acto = this.proximoActo(r);
    // Sin leer la revisión no se ofrece revisar: se podría estar revisando algo ya revisado.
    if (acto === 'review') {
      const e = estadoRevision(this.revision(), r.id);
      return this.puedeRevisar() && (e === 'sin_revisar' || e === 'devuelta') ? 'review' : null;
    }
    if (acto === 'approve') {
      return this.puedeAprobar() && !this.calculeYo(r) && !revisoYo(this.revision(), r.id, this.yo()) ? 'approve' : null;
    }
    if (acto === 'pay') return this.puedePagar() ? 'pay' : null;
    return null;
  }

  /** Un borrador lo anula quien calcula; una aprobada, quien aprueba (deshace la aprobación). */
  sePuedeAnularYo(r: CommissionRunDetail): boolean {
    if (!this.sePuedeAnular(r)) return false;
    return r.status === 'aprobado' ? this.puedeAprobar() : (this.puedeGestionar() || this.puedeAprobar());
  }

  /** Por qué no se ofrece el acto que toca, dicho en llano. Nulo si se ofrece o no hay acto. */
  porQueNoActuo(r: CommissionRunDetail): string | null {
    const acto = this.proximoActo(r);
    if (!acto || this.actoPropio(r)) return null;
    if (acto === 'approve' && this.puedeAprobar() && this.calculeYo(r))
      return 'Tú la calculaste: la autoriza otra persona de Dirección.';
    if (acto === 'approve' && this.puedeAprobar() && revisoYo(this.revision(), r.id, this.yo()))
      return 'Tú diste el visto bueno: la autoriza otra persona de Dirección.';
    if (acto === 'review') {
      const e = estadoRevision(this.revision(), r.id);
      if (e === 'sin_leer') return null;
      if (e === 'devuelta') return this.puedeRevisar()
        ? 'Cuando esté corregida, vuelve a darle tu visto bueno.'
        : 'Se corrige y Prevención vuelve a revisarla.';
      return 'La revisa Prevención (permiso «Revisar la catorcena de comisiones de ruta»).';
    }
    return acto === 'approve'
      ? 'La autoriza Dirección (permiso «Aprobar comisiones de ruta»).'
      : 'La marca pagada Finanzas (permiso «Marcar pagadas las comisiones de ruta»).';
  }

  /**
   * ⚠️ Se DECLARA quién y cuándo, no se dibuja un hueco. Medido el 2026-10-20: las 20 corridas
   * de prod tienen `approved_at` en NULL — entraron como espejo del libro, sin pasar por el
   * trámite. Una corrida pagada sin sello de aprobación no es un error de pintura: es historia
   * que no tuvo ese paso, y decirlo es distinto de callarlo.
   */
  selloAprobacion(r: CommissionRunDetail): string | null {
    if (r.status !== 'aprobado' && r.status !== 'pagado') return null;
    const partes: string[] = [];
    if (r.approved_at) partes.push(`Autorizada ${this.cuando(r.approved_at)}`);
    if (r.paid_at) partes.push(`pagada ${this.cuando(r.paid_at)}`);
    if (!partes.length) return 'Se pagó con el Excel, antes de usar esta pantalla';
    return partes.join(' · ');
  }

  // ── [RD.C3.14] La revisión de Prevención ─────────────────────────────────────────────────
  // ⛔ El candado lo pone la base: sin visto bueno de ESTA corrida, aprobar da 409. Esto sólo
  // decide qué ofrecer y dice quién revisó.
  readonly puedeRevisar = computed(() => this.perms.has(Permission.COMMERCIAL_COMMISSIONS_REVISAR));
  readonly revision = signal<RevisionDeCorridaRD | null>(null);
  readonly revisionFallo = signal(false);
  readonly guardandoRev = signal(false);
  readonly errRev = signal<string | null>(null);
  readonly devolviendo = signal<{ runId: string; q: string; monto: number } | null>(null);
  readonly dMotivo = signal('');
  readonly motivoOk = computed(() => motivoValido(this.dMotivo()));

  // ── [RD.C3.15] Las solicitudes que generó la autorización ──────────────────────────────
  readonly generacion = signal<GeneracionRD | null>(null);
  readonly generacionFallo = signal(false);
  readonly cargandoGen = signal(false);
  readonly reintentando = signal(false);
  readonly rotuloGrupo = rotuloGrupo;
  readonly estadoGenerada = estadoGenerada;
  readonly hayQueReintentar = hayQueReintentar;
  readonly resumenGeneracion = resumenGeneracion;

  totalGeneracion(g: GeneracionRD): number {
    return g.solicitudes.reduce((c, s) => c + Math.round(Number(s.total) * 100), 0) / 100;
  }

  cargarGeneracion(runId: string): void {
    this.generacionFallo.set(false);
    this.cargandoGen.set(true);
    if (this.generacion()?.run_id !== runId) this.generacion.set(null);
    this.api.commissionSolicitudesGeneradas(runId).subscribe({
      next: (g) => { this.cargandoGen.set(false); if (this.run()?.id === runId) this.generacion.set(g); },
      error: () => { this.cargandoGen.set(false); if (this.run()?.id === runId) this.generacionFallo.set(true); },
    });
  }

  reintentarGeneracion(runId: string): void {
    if (this.reintentando()) return;
    this.reintentando.set(true);
    this.api.commissionReintentarSolicitudes(runId).subscribe({
      next: (g) => {
        this.reintentando.set(false);
        if (this.run()?.id === runId) this.generacion.set(g);
        const quedan = g.solicitudes.filter((s) => s.status === 'fallo').length;
        this.toast.add(quedan
          ? { severity: 'warn', summary: 'Siguen fallando', detail: `${quedan} solicitud(es) volvieron a fallar: su motivo está en la tabla.`, life: 8000 }
          : { severity: 'success', summary: 'Pedidas', detail: 'Las solicitudes que faltaban ya se pidieron y firmaron.' });
      },
      error: (e) => {
        this.reintentando.set(false);
        this.toast.add({ severity: 'error', summary: 'No se reintentó', detail: motivoComisiones(e, 'volver a pedir las solicitudes'), life: 8000 });
      },
    });
  }

  private cargarRevision(runId: string): void {
    this.revisionFallo.set(false);
    this.api.commissionRevision(runId).subscribe({
      next: (rv) => { if (this.run()?.id === runId) this.revision.set(rv); },
      error: () => { if (this.run()?.id === runId) this.revisionFallo.set(true); },
    });
  }

  /** Quien revisa puede devolver mientras la corrida siga en borrador, aunque ya le haya dado su visto bueno. */
  puedeDevolver(r: CommissionRunDetail): boolean {
    if (!this.puedeRevisar() || r.status !== 'borrador' || this.costoRancio(r) || this.bloqueantes(r).length) return false;
    const e = estadoRevision(this.revision(), r.id);
    return e === 'sin_revisar' || e === 'visto_bueno';
  }

  selloRevision(r: CommissionRunDetail): string | null {
    if (r.status !== 'borrador' && r.status !== 'aprobado' && r.status !== 'pagado') return null;
    const v = revisionDe(this.revision(), r.id);
    const antes = revisionesAnteriores(this.revision(), r.id);
    const nota = antes ? ` Se volvió a calcular después de ${antes} revisión(es) anterior(es), que ya no valen.` : '';
    if (!v) return nota ? nota.trim() : null;
    const quien = v.created_by_name ?? 'Prevención';
    const monto = v.total_a_pagar == null ? '' : ` por ${this.money(v.total_a_pagar)} sin impuestos`;
    return (v.verdict === 'visto_bueno'
      ? `Visto bueno de ${quien} ${this.cuando(v.created_at)}${monto}.`
      : `Devuelta por ${quien} ${this.cuando(v.created_at)}.`) + nota;
  }

  confirmarVistoBueno(r: CommissionRunDetail): void {
    const q = r.period ? `la catorcena ${r.period.period_no}` : 'esta catorcena';
    this.confirm.confirm({
      header: `Visto bueno a ${q}`,
      message: `Das tu visto bueno a ${q} por ${this.money(r.total_a_pagar)} sin impuestos. Después la autoriza Dirección. `
        + 'Queda con tu nombre y la hora.',
      acceptLabel: 'Dar visto bueno', rejectLabel: 'Cancelar',
      accept: () => this.revisar(r.id, 'visto_bueno', null),
    });
  }

  abrirDevolver(r: CommissionRunDetail): void {
    this.errRev.set(null);
    this.dMotivo.set('');
    this.devolviendo.set({ runId: r.id, q: r.period ? `la catorcena ${r.period.period_no}` : 'esta catorcena', monto: Number(r.total_a_pagar) });
  }

  cerrarDevolver(): void {
    if (this.guardandoRev()) return;
    this.devolviendo.set(null);
  }

  devolver(): void {
    const d = this.devolviendo();
    if (!d || !this.motivoOk()) return;
    this.revisar(d.runId, 'devuelta', this.dMotivo().trim());
  }

  private revisar(runId: string, verdict: 'visto_bueno' | 'devuelta', note: string | null): void {
    if (this.guardandoRev()) return;
    this.guardandoRev.set(true);
    this.errRev.set(null);
    this.api.commissionRevisar(runId, { verdict, note, idempotency_key: crypto.randomUUID() }).subscribe({
      next: (rv) => {
        this.guardandoRev.set(false);
        if (this.run()?.id === runId) this.revision.set(rv);
        this.devolviendo.set(null);
        this.toast.add({
          severity: 'success',
          summary: verdict === 'visto_bueno' ? 'Visto bueno guardado' : 'Catorcena devuelta',
          detail: verdict === 'visto_bueno' ? 'Ya la puede autorizar Dirección.' : 'Dirección no la autoriza hasta tu visto bueno.',
        });
      },
      error: (e) => {
        this.guardandoRev.set(false);
        const msg = motivoComisiones(e, verdict === 'visto_bueno' ? 'guardar el visto bueno' : 'devolver la catorcena');
        if (this.devolviendo()) this.errRev.set(msg);
        else this.toast.add({ severity: 'error', summary: 'No se guardó', detail: msg, life: 8000 });
      },
    });
  }

  readonly actuando = signal(false);

  confirmarActo(r: CommissionRunDetail, accion: 'approve' | 'pay' | 'void'): void {
    const q = r.period ? `la catorcena ${r.period.period_no}` : 'esta catorcena';
    // [RD.92] Sin neto, el diálogo decía «por $X» con el monto tras nómina como si fuera lo que
    // sale del banco. Se aprueba igual —la compuerta avisa, no bloquea (ADR-016)—, pero sabiendo.
    const monto = r.total_neto != null
      ? this.money(r.total_neto)
      : `${this.money(r.total_a_pagar)} (falta capturar la nómina de algún supervisor: lo que recibe puede ser menos)`;
    const textos: Record<typeof accion, { header: string; message: string; accept: string }> = {
      approve: {
        header: `Autorizar ${q}`,
        message: `Se autoriza ${q} por ${monto}, sin impuestos, para ${this.pagan()} ${this.pagan() === 1 ? 'chofer' : 'choferes'} y sus supervisores. `
          + (this.generacion()?.run_id === r.id && this.generacion()?.genera
            ? 'Al autorizar, la Suite pide una solicitud de gasto por zona y tipo y la firma a tu nombre: se escriben en '
              + 'Kepler y Prevención ya no las teclea. Lo que no se pueda pedir queda dicho, con su motivo. '
            : 'Autorizar no paga: habilita el paso de pago. ')
          + 'Queda registrado con tu nombre y la hora.',
        accept: 'Autorizar',
      },
      pay: {
        header: `Marcar ${q} como pagada`,
        message: `Se marca ${q} por ${monto} como PAGADA y queda congelada: no se recalcula, `
          + 'ni cuando cambie el tabulador ni cuando llegue dato nuevo. Esto no mueve dinero — '
          + 'registra que ya se pagó.',
        accept: 'Marcar pagada',
      },
      void: {
        header: `Anular ${q}`,
        message: `Se anula el cálculo de ${q} por ${monto}. La catorcena queda sin cálculo `
          + 'hasta que se vuelva a calcular.',
        accept: 'Anular',
      },
    };
    const t = textos[accion];
    this.confirm.confirm({
      header: t.header, message: t.message,
      acceptLabel: t.accept, rejectLabel: 'Cancelar',
      accept: () => this.actuar(r.id, accion),
    });
  }

  private actuar(runId: string, accion: 'approve' | 'pay' | 'void'): void {
    if (this.actuando()) return;
    this.actuando.set(true);
    this.err.set(null);
    this.api.commissionSetStatus(runId, accion).subscribe({
      next: (detalle) => {
        this.actuando.set(false);
        this.run.set(this.conNombres(detalle));
        this.cargarRevision(detalle.id);
        this.cargarGeneracion(detalle.id);
        this.toast.add({
          severity: 'success',
          summary: accion === 'approve' ? 'Autorizada' : accion === 'pay' ? 'Marcada pagada' : 'Anulada',
          detail: accion === 'approve' ? 'Sigue marcarla pagada cuando se pague.' : accion === 'pay' ? 'Ya no se recalcula.' : 'Ya se puede volver a calcular.',
        });
        // El tablero trae el estado y el monto de cada quincena: si no se recarga, la tira de
        // arriba sigue diciendo lo de antes del acto.
        this.cargar();
      },
      error: (e) => {
        this.actuando.set(false);
        // ⭐ El 409 del servidor trae la razón exacta (qué transición no se permite, y qué
        // compuertas bloquean). Se muestra tal cual: un "no se pudo" propio la borraría.
        const msg = motivoComisiones(e, accion === 'approve' ? 'autorizar la catorcena' : accion === 'pay' ? 'marcarla pagada' : 'anular el cálculo');
        this.err.set(msg);
        this.toast.add({ severity: 'error', summary: 'No se completó', detail: msg, life: 8000 });
      },
    });
  }

  /** `[RD.103.5]` Una vecinal que quedó fuera porque nadie la dio de alta (no porque no comisione). */
  vecinalSinAlta(l: CommissionLine): boolean {
    return l.motivo_no_pago === 'fuera_no_es_camion' && CODIGO_VECINAL.test(l.route_code);
  }

  /** `[RD.C3.1]` El alta vive en Quién cobra: el botón lleva allá la ruta y la familia puestas. */

  diasCortos(l: CommissionLine): boolean {
    return l.dias_con_venta != null && l.dias_esperados != null && l.dias_con_venta < l.dias_esperados;
  }

  etiquetaEstado(p: CommissionBoardRow): string {
    if (p.estado_calculo === 'futura') return 'no empieza';
    if (p.estado_calculo === 'en_curso') return 'en curso';
    if (p.estado_calculo === 'sin_calcular') return 'sin calcular';
    const M: Record<string, string> = {
      en_curso: 'en curso', borrador: 'borrador', bloqueada: 'bloqueada',
      aprobado: 'autorizada', pagado: 'pagada',
    };
    return p.status ? (M[p.status] ?? p.status) : 'sin calcular';
  }

  etiquetaGate(g: string): string {
    const M: Record<string, string> = {
      periodo_cerrado: 'La catorcena no cerró',
      corte_de_sistema: 'Cruza un cambio de sistema',
      cobertura: 'Cobertura',
      frescura: 'El dato no llegó completo',
      bono_arbitrado: 'Bono sobre un costo por confirmar',
      // [RD.92] Faltaba: Q21 pintaba «cobertura_dias», el nombre de la compuerta en la base.
      cobertura_dias: 'Menos días que su plaza',
      deduccion_configurada: 'Falta la nómina de un supervisor',
    };
    return M[g] ?? g;
  }

  etiquetaVeredicto(v: string | null): string {
    const M: Record<string, string> = {
      bajo_umbral: 'bajo umbral',
      sin_dato_en_la_fuente: 'no llegó su venta',
      // [RD.103.2] Los motivos del tabulador vecinal.
      bajo_piso: 'bajo el piso del chofer',
      sin_costo: 'sin costo: no hay markup',
      sin_tabulador: 'su familia no tiene tabulador',
      fuera_no_es_camion: 'no es ruta de camión',
      camion_sin_config: 'camión sin configurar',
      camion_sin_identidad: 'sin embarque documentado',
      config_inactiva: 'configuración inactiva',
      tipo_sin_declarar: 'tipo de ruta sin declarar',
    };
    return v ? (M[v] ?? v) : '';
  }

}
