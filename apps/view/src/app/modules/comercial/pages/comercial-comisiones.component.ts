import { RouterLink } from '@angular/router';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TagModule } from 'primeng/tag';
import { TableModule } from 'primeng/table';
import { ToastModule } from 'primeng/toast';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { DialogModule } from 'primeng/dialog';
import { MessageService, ConfirmationService } from 'primeng/api';
import { PageTabsComponent } from '../../../shared/components/page-tabs/page-tabs.component';
import { RUTA_DIRECTA_TABS } from '../ruta-directa-tabs';
import { COMISIONES_TABS } from './comisiones-tabs';
import { ComisionesDefinicionesStore } from '../components/comisiones-reglas-faltantes.component';
import { CODIGO_VECINAL, MESES, dia, money, motivoComisiones, ordenarFilas, pct } from './comisiones-comun';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { ContextHelpComponent } from '../../../shared/context-help/context-help.component';
import { MetricStripComponent, MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { ComisionesDesgloseComponent } from './comisiones-desglose.component';
import {
  ComercialService, CommissionBoardRow, CommissionRunDetail, CommissionLine,
  CommissionGate, CommissionRecalcResult, CommissionContrast, CommissionContrastRow,
  CommissionHeadroom, CommissionHeadroomRow, CommissionRunPayload, RevisionDeCorridaRD,
} from '../comercial.service';
import {
  aPagar, avisosDeRevision, contraLaAnterior, diaLargo, pasosDeLaCatorcena, quienCobra, rangoLargo, zonasDeChoferes,
  type AccionDeAviso,
} from './comisiones-catorcena.logic';
import { estadoRevision, motivoValido, revisionDe, revisionesAnteriores, revisoYo } from './comisiones-revision.logic';
import { estadoGenerada, hayQueReintentar, resumenGeneracion, rotuloGrupo, type GeneracionRD } from './comisiones-generacion.logic';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { Permission } from '../../../core/constants/permissions';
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
  imports: [PageTabsComponent, RouterLink, FormsModule, TagModule, LoadStateComponent, MetricStripComponent, FreshnessPillComponent, TableModule, ContextHelpComponent, ToastModule, ConfirmDialogModule, DialogModule, SidePeekComponent, ComisionesDesgloseComponent, SucursalPipe],
  providers: [MessageService, ConfirmationService, ComisionesDefinicionesStore],
  template: `
    <div class="cm-page">
      <p-toast />
      <p-confirmdialog />
      <!-- [RD.C3.14] Devolver la corrida a quien la calcula, diciendo qué revisar. -->
      <p-dialog [visible]="!!devolviendo()" (visibleChange)="$event ? null : cerrarDevolver()" [modal]="true" [draggable]="false"
                [style]="{ width: '32rem' }" header="Devolver la corrida">
        @if (devolviendo(); as d) {
          <form class="cm-form" (ngSubmit)="devolver()">
            <p class="cm-micro">
              Se devuelve {{ d.q }} por {{ money(d.monto) }} sin impuestos. Dirección no la puede aprobar
              hasta que vuelvas a darle tu visto bueno.
            </p>
            <label class="cm-campo">
              <span>Qué hay que revisar</span>
              <textarea name="motivo" rows="3" maxlength="1000" required
                        [ngModel]="dMotivo()" (ngModelChange)="dMotivo.set($event)"></textarea>
            </label>
            @if (errRev(); as e) {
              <p class="cm-err" role="alert"><i class="pi pi-times-circle" aria-hidden="true"></i> {{ e }}</p>
            }
            <div class="cm-form-pie">
              <button type="button" class="cm-btn-sec" (click)="cerrarDevolver()">Cancelar</button>
              <button type="submit" class="cm-btn" [disabled]="!motivoOk() || guardandoRev()">
                {{ guardandoRev() ? 'Guardando…' : 'Devolver' }}
              </button>
            </div>
          </form>
        }
      </p-dialog>

      <app-page-tabs [tabs]="tabsRD" />
      <app-page-tabs [tabs]="tabsComisiones" variant="underline" ariaLabel="Secciones de comisiones" />

      <!-- [RD.C3.16] La catorcena como la maqueta que Edgar aprobó (2026-12-20): una catorcena, los cinco
           pasos, cuatro cifras, lo que espera revisión con su botón, una tabla por zona, los supervisores
           aparte y un solo botón al final. Lo que no decide el pago (lo que faltó, el libro contra el
           motor) baja a «Más sobre esta catorcena». -->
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
                <strong class="cm-neg">Debió pagarse el {{ diaLargo(p.pay_date) }}</strong> y sigue {{ etiquetaEstado(p) }}.
              } @else if (p.pay_date) {
                Se paga el {{ diaLargo(p.pay_date) }}.
              }
              @if (run(); as r) {
                @if (esProyeccion()) {
                  Sigue corriendo: esto es lo acumulado con la venta hasta el {{ diaLargo(r.data_as_of, false) }}, no lo que se va a pagar.
                } @else {
                  El motor la calculó con la venta al cierre del {{ diaLargo(r.data_as_of, false) }}.
                }
              }
            </p>
          }
        </div>
        <div class="cm-head-der">
          <label class="cm-year">Catorcena
            <select [ngModel]="sel()?.period_id ?? ''" (ngModelChange)="elegirPorId($event)" [disabled]="cargando() || !board().length">
              @for (p of board(); track p.period_id) {
                <option [value]="p.period_id">{{ opcionCatorcena(p) }}</option>
              }
            </select>
          </label>
          <label class="cm-year">Año
            <select [ngModel]="anio()" (ngModelChange)="anio.set(+$event); cargar()">
              @for (y of anios; track y) { <option [value]="y">{{ y }}</option> }
            </select>
          </label>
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
            <button type="button" class="cm-link" (click)="elegirPorId(sinCalcular()[0].period_id)">Abrir la primera</button>
          </p>
        }

        <div class="cm-detail">
          @if (!sel()) {
            <p class="cm-empty">Elige una catorcena.</p>
          } @else if (run(); as r) {
            <ol class="cm-pasos" aria-label="En qué paso va la catorcena">
              @for (s of pasos(); track s.n) {
                <li [attr.data-estado]="s.estado" [attr.aria-current]="s.estado === 'aqui' ? 'step' : null">
                  <span class="cm-paso">
                    @if (s.estado === 'hecho') { <i class="pi pi-check" aria-hidden="true"></i> } @else { {{ s.n }} }
                  </span>
                  <span class="cm-paso-txt">{{ s.texto }}@if (s.nota) { <span class="cm-paso-nota">· {{ s.nota }}</span> }</span>
                </li>
              }
            </ol>

            @if (bloqueantesVisibles(r).length) {
              <div class="cm-gate bad" role="alert">
                <strong><i class="pi pi-ban" aria-hidden="true"></i>
                  {{ esProyeccion() ? 'Al cerrar, esto impediría autorizarla' : 'No se puede autorizar' }}</strong>
                <ul>@for (g of bloqueantesVisibles(r); track g.gate) { <li><b>{{ etiquetaGate(g.gate) }}</b>: {{ detalleGate(g.detalle) }}</li> }</ul>
              </div>
            }

            <app-metric-strip [items]="resumen()" ariaLabel="La catorcena en cuatro cifras" />

            @if (avisosRev().length) {
              <section class="cm-sec" aria-labelledby="cm-avisos-tit">
                <h2 class="cm-sec-tit" id="cm-avisos-tit">Lo que espera tu revisión</h2>
                <ul class="cm-avisos">
                  @for (a of avisosRev(); track a.clave) {
                    <li class="cm-aviso">
                      <div class="cm-av-txt">
                        <p class="cm-aviso-tit">{{ a.titulo }}</p>
                        <p class="cm-aviso-dice">{{ a.explica }}</p>
                      </div>
                      @if (a.acciones.length) {
                        <div class="cm-aviso-btns">
                          @for (x of a.acciones; track x.texto) {
                            @if (x.ruta) {
                              <a class="cm-btn-sec" [routerLink]="x.ruta" [queryParams]="x.query ?? null">{{ x.texto }}</a>
                            } @else {
                              <button type="button" class="cm-btn-sec" (click)="accionDeAviso(x)">{{ x.texto }}</button>
                            }
                          }
                        </div>
                      }
                    </li>
                  }
                </ul>
              </section>
            }

            @if (fuera().length) {
              <details class="cm-mas">
                <summary>{{ fuera().length }} {{ fuera().length === 1 ? 'ruta más vende y no entra' : 'rutas más venden y no entran' }} al cálculo — ver cuáles y por qué</summary>
                <div class="cm-table-wrap">
                  <table class="surf-table surf-table--plain">
                    <thead><tr><th scope="col">Ruta</th><th scope="col">Por qué no comisiona</th><th scope="col" class="comm-num">Subtotal sin impuestos</th></tr></thead>
                    <tbody>
                      @for (l of fuera(); track l.route_code) {
                        <tr>
                          <td class="comm-num">{{ l.route_code }}</td>
                          <td>
                            <!-- [RD.103.5] Una vecinal fuera del universo comisiona con su tabulador: le falta el alta. -->
                            @if (vecinalSinAlta(l)) {
                              vecinal: falta darla de alta
                              @if (puedeGestionar()) {
                                · <a class="cm-link" routerLink="/comercial/comisiones/quien-cobra" [queryParams]="{ alta: l.route_code }">Darla de alta</a>
                              }
                            } @else {
                              {{ etiquetaVeredicto(l.motivo_no_pago) }}
                            }
                          </td>
                          <td class="comm-num">{{ l.subtotal != null ? money(l.subtotal) : '—' }}</td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              </details>
            }

            @for (z of zonas(); track z.clave) {
              <section class="cm-sec" [attr.aria-labelledby]="'cm-z-' + $index">
                <h2 class="cm-sec-tit" [id]="'cm-z-' + $index">{{ z.titulo }}</h2>
                <div class="cm-table-wrap dt-scope">
                  <p-table [value]="z.lineas" dataKey="route_code" size="small" [rowHover]="true"
                           selectionMode="single" [(selection)]="filaSel" (onRowSelect)="abrirDesglose($event.data)"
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
                        <th scope="col">Revisión</th>
                      </tr>
                    </ng-template>
                    <ng-template #body let-l>
                      <tr [pSelectableRow]="l" [class.muted]="!!l.motivo_no_pago">
                        <td role="cell" data-label="Ruta" class="comm-num">{{ l.route_code }}</td>
                        <td role="cell" data-label="Quién cobra" class="cm-name">
                          @if (l.beneficiario_nombre) { {{ l.beneficiario_nombre }} }
                          @else { <span class="cm-neg">sin chofer</span> }
                        </td>
                        <td role="cell" data-label="Subtotal sin impuestos" class="comm-num">{{ l.subtotal != null ? money(l.subtotal) : '—' }}</td>
                        <td role="cell" data-label="Comisión y bonos" class="comm-num">{{ money(comisionYBonos(l)) }}</td>
                        <td role="cell" data-label="Menos lo cobrado en nómina" class="comm-num cm-muted">
                          {{ !l.motivo_no_pago && nominaAplicada(l) ? ('−' + money(nominaAplicada(l))) : '—' }}
                        </td>
                        <td role="cell" data-label="A pagar" class="comm-num is-strong">{{ money(l.motivo_no_pago ? 0 : l.a_pagar) }}</td>
                        <td role="cell" data-label="Días con venta" class="comm-num" [class.cm-corta]="diasCortos(l)">
                          {{ l.dias_con_venta != null ? (l.dias_con_venta + ' de ' + (l.dias_esperados ?? '?')) : '—' }}
                        </td>
                        <td role="cell" data-label="Revisión">
                          @if (rutasConAviso().has(l.route_code)) { <p-tag severity="warn" value="Revisar" /> }
                          @else { <span class="cm-muted">Sin aviso</span> }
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
                        <td></td><td></td>
                      </tr>
                    </ng-template>
                  </p-table>
                </div>
                <p class="cm-zona-pie cm-micro cm-muted">{{ z.titulo.replace('Choferes de ', '') }}: {{ money(z.aPagar) }} a pagar.</p>
              </section>
            }

            @if (supervisores().length) {
              <section class="cm-sec" id="cmx-supervisores" aria-labelledby="cm-sup-tit" tabindex="-1">
                <h2 class="cm-sec-tit" id="cm-sup-tit">Supervisores</h2>
                <div class="cm-table-wrap dt-scope">
                  <p-table [value]="supervisores()" dataKey="clave" size="small"
                           [customSort]="true" (sortFunction)="ordenar($event)"
                           class="dt-stack surf-table surf-table--plain surf-table--frozen-first">
                    <ng-template #header>
                      <tr>
                        <th scope="col" pSortableColumn="nombre">Quién cobra <p-sort-icon field="nombre" /></th>
                        <th scope="col">Rutas que supervisa</th>
                        <th scope="col" class="comm-num" pSortableColumn="trasNomina">A pagar <p-sort-icon field="trasNomina" /></th>
                      </tr>
                    </ng-template>
                    <ng-template #body let-s>
                      <tr>
                        <td role="cell" data-label="Quién cobra" class="cm-name">{{ s.nombre }}</td>
                        <td role="cell" data-label="Rutas que supervisa" class="cm-mono">{{ s.rutas.join(' · ') }}</td>
                        <td role="cell" data-label="A pagar" class="comm-num is-strong">{{ money(s.trasNomina) }}</td>
                      </tr>
                    </ng-template>
                    <ng-template #footer>
                      <tr class="cm-total">
                        <td colspan="2">Total · {{ supervisores().length }} {{ supervisores().length === 1 ? 'persona' : 'personas' }}</td>
                        <td class="comm-num is-strong" data-label="A pagar">{{ money(totalSupervisores()) }}</td>
                      </tr>
                    </ng-template>
                  </p-table>
                </div>
              </section>
            }

            <!-- [RD.83] [RD.101] [RD.C3.14] Un solo botón: el acto que toca y que esta persona puede hacer.
                 El servidor vuelve a decidir; la destructiva va aparte y en rojo. -->
            @if (!esProyeccion()) {
              <section class="cm-actos cm-actos--pie" aria-label="Qué sigue con esta catorcena">
                <div class="cm-actos-txt">
                  <p class="cm-actos-tit">{{ tituloActo(r) }}</p>
                  <p class="cm-actos-dice">{{ explicaActo(r) }}</p>
                  @if (selloRevision(r); as s) { <p class="cm-micro">{{ s }}</p> }
                  @if (selloAprobacion(r); as s) { <p class="cm-micro cm-muted">{{ s }}</p> }
                  @if (revisionFallo()) {
                    <p class="cm-micro cm-muted">No se pudo leer la revisión de Prevención. Vuelve a abrir la catorcena.</p>
                  }
                  @if (porQueNoActuo(r); as motivo) { <p class="cm-micro cm-muted">{{ motivo }}</p> }
                </div>
                @if (costoRancio(r) && r.status === 'borrador' && puedeGestionar() && sel(); as p) {
                  <div class="cm-actos-btns">
                    <button type="button" class="cm-btn" [disabled]="recalculando()" (click)="recalcularDesde(p.period_id)">
                      {{ recalculando() ? 'Recalculando…' : 'Recalcular la catorcena ' + (r.period?.period_no ?? '') }}
                    </button>
                  </div>
                } @else if (actoPropio(r) || sePuedeAnularYo(r) || puedeDevolver(r)) {
                  <div class="cm-actos-btns">
                    @if (sePuedeAnularYo(r)) {
                      <button type="button" class="cm-btn cm-btn--ghost cm-btn--anular" [disabled]="actuando()"
                              (click)="confirmarActo(r, 'void')">Anular</button>
                    }
                    @if (puedeDevolver(r)) {
                      <button type="button" class="cm-btn cm-btn--ghost" [disabled]="guardandoRev()"
                              (click)="abrirDevolver(r)">Devolver con un motivo</button>
                    }
                    @if (actoPropio(r) === 'review') {
                      <button type="button" class="cm-btn" [disabled]="guardandoRev()" (click)="confirmarVistoBueno(r)">
                        {{ guardandoRev() ? 'Guardando…' : 'Dar visto bueno y enviar a Dirección' }}
                      </button>
                    }
                    @if (actoPropio(r) === 'approve') {
                      <button type="button" class="cm-btn" [disabled]="actuando()" (click)="confirmarActo(r, 'approve')">
                        {{ actuando() ? 'Autorizando…' : (generacion()?.run_id === r.id && generacion()?.genera ? 'Autorizar y generar las solicitudes' : 'Autorizar') }}
                      </button>
                    }
                    @if (actoPropio(r) === 'pay') {
                      <button type="button" class="cm-btn" [disabled]="actuando()" (click)="confirmarActo(r, 'pay')">
                        {{ actuando() ? 'Marcando…' : 'Marcar pagada' }}
                      </button>
                    }
                  </div>
                }
              </section>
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
                        <button type="button" class="cm-btn cm-btn--ghost" [disabled]="cargandoGen()"
                                (click)="cargarGeneracion(g.run_id)">{{ cargandoGen() ? 'Leyendo…' : 'Actualizar' }}</button>
                        @if (hayQueReintentar(g) && puedeAprobar()) {
                          <button type="button" class="cm-btn" [disabled]="reintentando()"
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
            }

            <!-- Lo que no decide el pago de esta catorcena: a un clic, cerrado. -->
            @if (faltoDelPeriodo().length || resumenContraste().length) {
              <details class="cm-mas">
                <summary>Más sobre esta catorcena: quién estuvo cerca de cobrar más, y el libro contra el motor</summary>
                @if (faltoDelPeriodo().length) {
                  <h3 class="cm-sub-tit">Quién estuvo cerca del siguiente escalón</h3>
                  <div class="cm-table-wrap">
                    <table class="surf-table surf-table--plain">
                      <thead><tr>
                        <th scope="col">Ruta</th><th scope="col">Chofer</th>
                        <th scope="col" class="comm-num">Vendió con impuestos</th>
                        <th scope="col" class="comm-num">Le faltó</th>
                        <th scope="col" class="comm-num">Habría ganado</th>
                      </tr></thead>
                      <tbody>
                        @for (f of faltoDelPeriodo(); track f.route_code) {
                          <tr>
                            <td class="comm-num">{{ f.route_code }}</td>
                            <td class="cm-name">{{ f.beneficiario_nombre || '—' }}</td>
                            <td class="comm-num">{{ money(f.venta) }}</td>
                            <td class="comm-num">{{ money(f.escalon_falta) }}</td>
                            <td class="comm-num">{{ money(f.escalon_ganancia) }}</td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                  <p class="cm-micro cm-muted">«Habría ganado» deja fijo el subtotal y sólo mueve el porcentaje: es lo mínimo que habría ganado, no una proyección.</p>
                }
                @if (resumenContraste().length) {
                  <h3 class="cm-sub-tit">El libro contra el motor · {{ anio() }}</h3>
                  <p class="cm-micro cm-muted">Lo que se pagó con el Excel contra lo que pagaría el motor. Es una simulación, no nómina.</p>
                  <div class="cm-contraste-chips">
                    @for (c of resumenContraste(); track c.veredicto) {
                      <span class="cm-chip" [attr.data-sev]="sevContraste(c.veredicto)">
                        <strong>{{ c.n }}</strong> {{ etiquetaVeredictoContraste(c.veredicto) }}
                        @if (c.delta) { <span class="cm-mono">{{ money(c.delta) }}</span> }
                      </span>
                    }
                  </div>
                  @if (contrasteDelPeriodo().length) {
                    <div class="cm-table-wrap">
                      <table class="surf-table surf-table--plain">
                        <thead><tr>
                          <th scope="col">Ruta</th><th scope="col">Chofer</th>
                          <th scope="col" class="comm-num">Pagó el libro</th><th scope="col" class="comm-num">Pagaría el motor</th>
                          <th scope="col" class="comm-num">Diferencia</th><th scope="col">Veredicto</th>
                        </tr></thead>
                        <tbody>
                          @for (c of contrasteDelPeriodo(); track c.route_code) {
                            <tr>
                              <td class="comm-num">{{ c.route_code }}</td>
                              <td class="cm-name">{{ c.beneficiario_nombre || '—' }}</td>
                              <td class="comm-num">{{ money(c.libro_a_pagar) }}</td>
                              <td class="comm-num">{{ money(c.motor_a_pagar) }}</td>
                              <td class="comm-num">{{ c.delta_a_pagar !== null ? money(c.delta_a_pagar) : '—' }}</td>
                              <td>{{ etiquetaVeredictoContraste(c.veredicto) }}</td>
                            </tr>
                          }
                        </tbody>
                      </table>
                    </div>
                  }
                  @if (puedeGestionar()) {
                    <button type="button" class="cm-btn-sec" [disabled]="contrastando()" (click)="correrContraste()">
                      @if (contrasteAvance(); as a) { Contrastando la catorcena {{ a.actual }} · {{ a.hechas }} de {{ a.total }} }
                      @else { Volver a contrastar }
                    </button>
                  }
                  @if (contrasteFallas().length) {
                    <p class="cm-micro" role="alert">No se pudieron contrastar {{ contrasteFallas().length }}: {{ contrasteFallas().join(' · ') }}</p>
                  }
                }
              </details>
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
            <div class="cm-card">
              <h2>Catorcena {{ sel()!.period_no }} · {{ rango(sel()!) }}</h2>
              <p class="cm-muted cm-card-pie">
                @switch (sel()!.estado_calculo) {
                  @case ('futura') { Empieza el {{ dia(sel()!.date_from) }}: todavía no existe. }
                  @case ('en_curso') {
                    <!-- [RD.92] Esta tarjeta solo se ve mientras la proyeccion no llega o si
                         fallo: cuando llega, la pinta la rama de arriba (run()). Antes esta rama
                         iba PRIMERO y la proyeccion se pedia y nunca se dibujaba. -->
                    Está corriendo: cierra el {{ dia(sel()!.date_to) }}.
                    @if (proyectando()) {
                      Calculando cómo va…
                    } @else if (proyeccionFallo()) {
                      <span class="cm-neg">No se pudo proyectar lo que va vendido.</span>
                    }
                    No se guarda como corrida hasta que cierre — una quincena a medias no se paga.
                  }
                  @default {
                    Cerró el {{ dia(sel()!.date_to) }} y <strong>todavía no se ha calculado</strong>.
                  }
                }
              </p>

              <ol class="cm-ciclo">
                <li [class.act]="sel()!.estado_calculo === 'sin_calcular'">
                  <span class="cm-paso">1</span> Calcular
                  <span>Se hace una vez, con el periodo ya cerrado. Nace en borrador.</span>
                </li>
                <li>
                  <span class="cm-paso">2</span> Revisar
                  <span>Compuertas, cobertura y la procedencia de cada cifra.</span>
                </li>
                <li>
                  <span class="cm-paso">3</span> Aprobar
                  <span>Lo hace una persona. El motor nunca aprueba solo.</span>
                </li>
                <li>
                  <span class="cm-paso">4</span> Pagar
                  <span>Se marca pagada y queda congelada: lo pagado no se recalcula.</span>
                </li>
              </ol>

              @if (sinCalcular().length) {
                <p class="cm-warn bad">
                  <i class="pi pi-exclamation-circle" aria-hidden="true"></i>
                  <span>
                    <strong>
                      {{ sinCalcular().length === 1 ? 'Una quincena ya cerró' : sinCalcular().length + ' quincenas ya cerraron' }}
                      y no {{ sinCalcular().length === 1 ? 'tiene' : 'tienen' }} número:
                    </strong>
                    {{ listaSinCalcular() }}.
                    Se producen recalculando desde la primera — el mismo trámite que cuando
                    cambia el tabulador. No hay nada que esperar: no corre solo a propósito.
                  </span>
                </p>

                @if (puedeGestionar()) {
                  <div class="cm-tramite">
                    <p class="cm-tramite-txt">
                      Calcular desde <strong>Q{{ sinCalcular()[0].period_no }}</strong> produce ésa y
                      las {{ sinCalcular().length - 1 }} que le siguen.
                      <span class="cm-muted">
                        Nace en borrador: no aprueba ni paga. Lo ya pagado se salta.
                      </span>
                    </p>
                    <button type="button" class="cm-btn" [disabled]="recalculando()"
                            (click)="recalcularDesde(sinCalcular()[0].period_id)">
                      {{ recalculando() ? 'Calculando…' : 'Calcular desde Q' + sinCalcular()[0].period_no }}
                    </button>
                  </div>
                  @if (recalculando()) {
                    <p class="cm-muted cm-micro">
                      Cada quincena cuesta unos segundos — se leen tres fuentes de venta día por día.
                    </p>
                  }
                  @if (recalc(); as rr) {
                    <div class="cm-recalc">
                      <p><strong>{{ rr.calculadas.length }}</strong> calculada(s)
                        @if (rr.saltadas.length) { · <strong>{{ rr.saltadas.length }}</strong> saltada(s) }
                        @if (rr.fallas.length) { · <strong class="cm-neg">{{ rr.fallas.length }}</strong> con falla }
                      </p>
                      @for (s of rr.saltadas; track s.period_no) {
                        <p class="cm-micro cm-muted">Q{{ s.period_no }} no se tocó — {{ s.motivo }}</p>
                      }
                      @for (f of rr.fallas; track f) {
                        <p class="cm-micro cm-neg">{{ f }}</p>
                      }
                    </div>
                  }
                }
              }
            </div>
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

  readonly anios = [2026, 2027];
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
  /**
   * `[RD.UI.2]` D.7 -- PrimeNG como DISPOSITIVO DE ENTRADA del teclado, no como dueno del
   * estado: la seleccion marca donde esta el cursor en la nomina. `pSelectableRow` la exige
   * para dar flechas, Home/End y roving tabindex.
   */
  filaSel: CommissionLine | null = null;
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
  /** La tira del sub-módulo: sin ella la pantalla es un callejón sin salida. */
  readonly tabsRD = RUTA_DIRECTA_TABS;
  readonly tabsComisiones = COMISIONES_TABS;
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
    const pagable = [...b].reverse().find((r) => r.status === 'borrador' || r.status === 'aprobado');
    return pagable ?? b.find((r) => r.status === 'en_curso') ?? this.enCurso() ?? null;
  });

  readonly sinCorrida = computed(() => this.board().filter((r) => r.estado_calculo === 'sin_calcular'));

  /** "Q18, Q19 y Q20" — la lista que la pantalla nombra, sin obligar a contarlas en el rail. */
  readonly listaSinCalcular = computed(() => {
    const q = this.sinCalcular().map((p) => `Q${p.period_no}`);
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

  readonly rutasConAviso = computed(() => new Set(this.avisosRev().flatMap((a) => a.rutas)));

  readonly zonas = computed(() => zonasDeChoferes(this.run()?.lines ?? []));

  readonly totalSupervisores = computed(() =>
    this.supervisores().reduce((s, x) => s + Math.round(x.trasNomina * 100), 0) / 100);

  /** Las cuatro cifras de la maqueta: cuánto, a quién, cuántos avisos y contra la anterior. */
  readonly resumen = computed<MetricStripItem[]>(() => {
    const r = this.run();
    if (!r) return [];
    const q = quienCobra(r.lines);
    const avisos = this.avisosRev().length;
    const contra = this.sel() ? contraLaAnterior(this.board(), this.sel()!.period_id) : null;
    const items: MetricStripItem[] = [
      { label: this.esProyeccion() ? 'Acumulado, según el motor' : 'A pagar, según el motor', value: this.money(aPagar(r.lines)),
        sub: 'comisión: no lleva IVA' },
      { label: 'Quién cobra', value: `${q.personas} ${q.personas === 1 ? 'persona' : 'personas'}`,
        sub: `${q.choferes} ${q.choferes === 1 ? 'chofer' : 'choferes'} y ${q.supervisores} ${q.supervisores === 1 ? 'supervisor' : 'supervisores'}, en ${q.rutas} ${q.rutas === 1 ? 'ruta' : 'rutas'}`
          + (q.sinNombre ? ` · ${q.sinNombre === 1 ? 'una ruta sin chofer' : q.sinNombre + ' rutas sin chofer'}` : '') },
      this.esProyeccion()
        ? { label: 'Espera revisión', value: '—', sub: 'se revisa cuando cierre la catorcena' }
        : { label: 'Espera revisión', value: `${avisos} ${avisos === 1 ? 'aviso' : 'avisos'}`,
          ...(avisos ? { tone: 'warn' as const } : {}), sub: avisos ? 'abajo, cada uno con su botón' : 'nada que revisar' },
    ];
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

  readonly supervisores = computed(() => {
    const acc = new Map<string, {
      clave: string; nombre: string; zona: string | null; rutas: string[];
      comision: number; bonos: number; trasNomina: number;
    }>();
    for (const l of this.run()?.lines ?? []) {
      if (l.beneficiario !== 'supervisor' || l.motivo_no_pago) continue;
      const nombre = l.beneficiario_nombre || '—';
      const cur = acc.get(nombre) ?? {
        clave: nombre, nombre, zona: l.zona ?? null, rutas: [], comision: 0, bonos: 0, trasNomina: 0,
      };
      cur.rutas.push(l.route_code);
      cur.comision += Number(l.comision) || 0;
      cur.bonos += Number(l.bonos) || 0;
      // `[RD.64]` Se llamaba `bruto` y acumula `a_pagar`, que YA trae la nomina restada.
      // Es la misma confusion que publicaba un BRUTO menor que la COMISION en la tira de
      // arriba. El nombre ahora dice lo que el numero es.
      cur.trasNomina += Number(l.a_pagar) || 0;
      acc.set(nombre, cur);
    }
    return [...acc.values()].sort((a, b) => a.nombre.localeCompare(b.nombre));
  });

  constructor() { this.cargar(); }

  cargar() {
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
        this.cargando.set(false);
        const d = this.destacada();
        if (d) this.elegir(d);
        else { this.sel.set(null); this.run.set(null); }
      },
      error: () => { this.cargando.set(false); this.err.set('No se pudo cargar el tablero.'); },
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
        beneficiario_nombre: l.beneficiario_nombre
          ?? (l.beneficiario === 'chofer' ? l.chofer_nombre : l.supervisor_nombre) ?? null,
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
    this.proyectando.set(false);
    this.proyeccionFallo.set(false);
    // ⛔ `[RD.92]` Una respuesta que llega cuando ya se eligió OTRA quincena se tira. Con la
    //    proyección por fin dibujada, la corrida de Q21 llegando tarde se habría pintado como
    //    «proyección» de Q22 (la plantilla decide por `sel().run_id`).
    const sigue = () => this.sel()?.period_id === p.period_id;
    if (p.run_id) {
      this.api.commissionRun(p.run_id).subscribe({
        next: (d) => { if (sigue()) { this.run.set(d); this.cargarRevision(d.id); this.cargarGeneracion(d.id); } },
        error: () => { if (sigue()) this.err.set('No se pudo cargar la corrida.'); },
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
      el_motor_no_paga: 'El motor NO paga', solo_el_motor_paga: 'Sólo el motor paga',
      ninguno_paga: 'Ninguno paga', sin_corrida_del_motor: 'Sin medir',
      solo_el_motor: 'Sólo en el motor',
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
      this.err.set('No hay quincenas con libro cargado que contrastar este año.');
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
            `Q${p.period_no}: ${e?.error?.message ?? 'no respondió el servidor'}`]);
          paso(i + 1);
        },
      });
    };
    paso(0);
  }

  /**
   * ⛔ `libro` existía en la DB y no acá: el mapa decía `cron ? 'automático' : 'manual'`, así que
   * las 20 quincenas espejadas del workbook se publicaban como **«origen manual»** — o sea,
   * afirmando que alguien las calculó con el motor. Es lo contrario de lo que pasó.
   */
  etiquetaOrigen(o: string): string {
    if (o === 'cron') return 'automático';
    if (o === 'libro') return 'el libro (espejo)';
    // [RD.97] Lo acumulado de la quincena en curso salía «manual»: ni es corrida ni la hizo nadie.
    if (o === 'proyeccion') return 'acumulado en curso';
    return 'manual';
  }

  // ── Formato ────────────────────────────────────────────────────────────────────────────

  // `[RD.C3.1]` El formato vive en `comisiones-comun.ts`: una copia para las cuatro pantallas.
  private readonly MESES = MESES;
  readonly dia = dia;
  readonly money = money;
  readonly pct = pct;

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
        this.err.set(e?.error?.message ?? 'No se pudo calcular.');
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
      return 'Tú calculaste esta corrida: la aprueba otra persona de Dirección.';
    if (acto === 'approve' && this.puedeAprobar() && revisoYo(this.revision(), r.id, this.yo()))
      return 'Tú diste el visto bueno: la aprueba otra persona de Dirección.';
    if (acto === 'review') {
      const e = estadoRevision(this.revision(), r.id);
      if (e === 'sin_leer') return null;
      if (e === 'devuelta') return this.puedeRevisar()
        ? 'Cuando esté corregida, vuelve a darle tu visto bueno.'
        : 'Se corrige y Prevención vuelve a revisarla.';
      return 'La revisa Prevención (permiso «Revisar la catorcena de comisiones de ruta»).';
    }
    return acto === 'approve'
      ? 'La aprueba Dirección (permiso «Aprobar comisiones de ruta»).'
      : 'La marca pagada Finanzas (permiso «Marcar pagadas las comisiones de ruta»).';
  }

  tituloActo(r: CommissionRunDetail): string {
    switch (this.proximoActo(r)) {
      case 'review':
        return estadoRevision(this.revision(), r.id) === 'devuelta' ? 'Devuelta por Prevención' : 'Falta la revisión de Prevención';
      case 'approve': return 'Falta aprobarla';
      case 'pay': return 'Falta marcarla pagada';
      default:
        if (r.status === 'borrador' && this.costoRancio(r)) return 'Falta recalcularla';
        if (r.status === 'pagado') return 'Pagada y congelada';
        if (r.status === 'bloqueada') return 'Bloqueada';
        if (r.status === 'anulado') return 'Anulada';
        return 'Sin acto pendiente';
    }
  }

  explicaActo(r: CommissionRunDetail): string {
    switch (this.proximoActo(r)) {
      case 'review': {
        const v = revisionDe(this.revision(), r.id);
        if (v?.verdict === 'devuelta') return `Motivo: «${v.note ?? ''}».`;
        return 'Prevención revisa que cada ruta tenga quién cobre y que los montos tengan sentido. '
          + 'Después la aprueba Dirección.';
      }
      case 'approve':
        return 'Prevención ya le dio su visto bueno. Aprobar es un acto humano: el motor nunca aprueba solo.';
      case 'pay':
        return 'Aprobada. Al marcarla pagada queda congelada — lo pagado no se recalcula.';
      default:
        if (r.status === 'borrador' && this.costoRancio(r))
          return `Se calculó antes del arreglo [RD.96] y ${this.costoRancio(r)} renglones dicen «sin costo» `
            + 'aunque traen su costo: la procedencia que vería Dirección al aprobar es falsa. '
            + 'Recalcularla la deja en borrador; la aprueba otra persona, no quien recalcula.';
        if (r.status === 'pagado') return 'No se recalcula. Para corregirla hay que anularla y volver a calcular.';
        if (r.status === 'bloqueada')
          return 'No se aprueba con compuertas abiertas: se anula, se resuelve el motivo y se vuelve a calcular.';
        if (r.status === 'anulado') return 'Quedó fuera del libro. Volver a calcular la quincena produce una nueva.';
        return 'Esta quincena todavía corre: no se aprueba ni se paga media quincena.';
    }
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
    if (r.approved_at) partes.push(`aprobada ${this.cuando(r.approved_at)}`);
    if (r.paid_at) partes.push(`pagada ${this.cuando(r.paid_at)}`);
    if (!partes.length) return 'sin sello de aprobación — entró como espejo del libro';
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
        this.toast.add({ severity: 'error', summary: 'No se reintentó', detail: e?.error?.message ?? 'No se pudo volver a pedir. Inténtalo de nuevo.', life: 8000 });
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
    const q = r.period ? `Q${r.period.period_no}` : 'esta catorcena';
    this.confirm.confirm({
      header: `Visto bueno a ${q}`,
      message: `Das tu visto bueno a ${q} por ${this.money(r.total_a_pagar)} sin impuestos. Después la aprueba Dirección. `
        + 'Queda con tu nombre y la hora.',
      acceptLabel: 'Dar visto bueno', rejectLabel: 'Cancelar',
      accept: () => this.revisar(r.id, 'visto_bueno', null),
    });
  }

  abrirDevolver(r: CommissionRunDetail): void {
    this.errRev.set(null);
    this.dMotivo.set('');
    this.devolviendo.set({ runId: r.id, q: r.period ? `Q${r.period.period_no}` : 'esta catorcena', monto: Number(r.total_a_pagar) });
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
          summary: verdict === 'visto_bueno' ? 'Visto bueno guardado' : 'Corrida devuelta',
          detail: verdict === 'visto_bueno' ? 'Ya la puede aprobar Dirección.' : 'Dirección no la aprueba hasta tu visto bueno.',
        });
      },
      error: (e) => {
        this.guardandoRev.set(false);
        const msg = motivoComisiones(e, verdict === 'visto_bueno' ? 'guardar el visto bueno' : 'devolver la corrida');
        if (this.devolviendo()) this.errRev.set(msg);
        else this.toast.add({ severity: 'error', summary: 'No se guardó', detail: msg, life: 8000 });
      },
    });
  }

  readonly actuando = signal(false);

  confirmarActo(r: CommissionRunDetail, accion: 'approve' | 'pay' | 'void'): void {
    const q = r.period ? `Q${r.period.period_no}` : 'esta quincena';
    // [RD.92] Sin neto, el diálogo decía «por $X» con el monto tras nómina como si fuera lo que
    // sale del banco. Se aprueba igual —la compuerta avisa, no bloquea (ADR-016)—, pero sabiendo.
    const monto = r.total_neto != null
      ? this.money(r.total_neto)
      : `${this.money(r.total_a_pagar)} tras nómina (el neto no está medido: falta la deducción del supervisor)`;
    const textos: Record<typeof accion, { header: string; message: string; accept: string }> = {
      approve: {
        header: `Aprobar ${q}`,
        message: `Se aprueba ${q} por ${monto} (${this.pagan()} chofer(es) que cobran). `
          + (this.generacion()?.run_id === r.id && this.generacion()?.genera
            ? 'Al aprobar, la Suite pide una solicitud de gasto por zona y tipo y la firma a tu nombre: se escriben en '
              + 'Kepler y Prevención ya no las teclea. Lo que no se pueda pedir queda dicho, con su motivo. '
            : 'Aprobar no paga: habilita el paso de pago. ')
          + 'Queda registrado con tu nombre y la hora.',
        accept: 'Aprobar',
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
        message: `Se anula la corrida de ${q} por ${monto}. Sale del libro y la quincena vuelve a `
          + 'quedar sin número, para volver a calcularla con el motivo resuelto.',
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
        this.run.set(detalle);
        this.cargarRevision(detalle.id);
        this.cargarGeneracion(detalle.id);
        this.toast.add({
          severity: 'success',
          summary: accion === 'approve' ? 'Aprobada' : accion === 'pay' ? 'Marcada pagada' : 'Anulada',
          detail: `Queda en estado "${detalle.status}".`,
        });
        // El tablero trae el estado y el monto de cada quincena: si no se recarga, la tira de
        // arriba sigue diciendo lo de antes del acto.
        this.cargar();
      },
      error: (e) => {
        this.actuando.set(false);
        // ⭐ El 409 del servidor trae la razón exacta (qué transición no se permite, y qué
        // compuertas bloquean). Se muestra tal cual: un "no se pudo" propio la borraría.
        const msg = e?.error?.message ?? 'No se pudo completar el trámite.';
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
      aprobado: 'aprobada', pagado: 'pagada',
    };
    return p.status ? (M[p.status] ?? p.status) : 'sin corrida';
  }

  etiquetaGate(g: string): string {
    const M: Record<string, string> = {
      periodo_cerrado: 'La quincena no cerró',
      corte_de_sistema: 'Cruza un cambio de sistema',
      cobertura: 'Cobertura',
      frescura: 'El dato no llegó completo',
      bono_arbitrado: 'Bono sobre costo no arbitrado',
      // [RD.92] Faltaba: Q21 pintaba «cobertura_dias», el nombre de la compuerta en la base.
      cobertura_dias: 'Menos días que su plaza',
      deduccion_configurada: 'Deducción sin cargar',
    };
    return M[g] ?? g;
  }

  etiquetaVeredicto(v: string | null): string {
    const M: Record<string, string> = {
      bajo_umbral: 'bajo umbral',
      sin_dato_en_la_fuente: 'sin dato en la fuente',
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
