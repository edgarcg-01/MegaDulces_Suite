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
import { ComisionesDefinicionesStore, ComisionesReglasFaltantesComponent } from '../components/comisiones-reglas-faltantes.component';
import { CODIGO_VECINAL, MESES, dia, money, motivoComisiones, ordenarFilas, pct } from './comisiones-comun';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { ContextHelpComponent } from '../../../shared/context-help/context-help.component';
import { MetricStripComponent, MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { SegmentedComponent, SegOption } from '../../../shared/components/segmented/segmented.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { ComisionesDesgloseComponent } from './comisiones-desglose.component';
import {
  ComercialService, CommissionBoardRow, CommissionRunDetail, CommissionLine,
  CommissionGate, CommissionRecalcResult, CommissionContrast, CommissionContrastRow,
  CommissionHeadroom, CommissionHeadroomRow, CommissionRunPayload, RevisionDeCorridaRD,
} from '../comercial.service';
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
  imports: [PageTabsComponent, RouterLink, FormsModule, TagModule, LoadStateComponent, MetricStripComponent, SegmentedComponent, FreshnessPillComponent, TableModule, ContextHelpComponent, ComisionesReglasFaltantesComponent, ToastModule, ConfirmDialogModule, DialogModule, SidePeekComponent, ComisionesDesgloseComponent, SucursalPipe],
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
      <header class="cm-head">
        <div>
          <h1>Comisiones de Ruta Directa</h1>
          <p class="cm-sub">
            Quincena de 14 días · la comisión va sobre el <strong>subtotal</strong>
            y la compuerta la abre la <strong>venta total</strong>
          </p>
        </div>
        <label class="cm-year">Año
          <select [ngModel]="anio()" (ngModelChange)="anio.set(+$event); cargar()">
            @for (y of anios; track y) { <option [value]="y">{{ y }}</option> }
          </select>
        </label>
        <!-- [AUD.1] Regla P: la jerga de esta pantalla (umbral, markup sobre costo, los siete
             motivos de no pago, los tres veredictos de costo) vive en el diccionario versionado.
             Antes vivia en SIETE atributos title, o sea solo para quien tiene mouse. -->
        <app-context-help topic="comisiones-rd" />
        <!-- [AUD-CM.7] La edad de la venta de LA CORRIDA: solo en la nómina. En Bono por objetivo convivía
             con la píldora de su propio mes y la pantalla decía «hace 6 d» y «ahora» a la vez. -->
        @if (run(); as r) {
          <app-freshness-pill measures="data" [since]="r.data_as_of" label="Venta medida"
                              [staleAfterSec]="172800" />
        }
      </header>


      @if (destacada(); as d) {
        <section class="cm-answer" [class.abierta]="d.estado_calculo === 'en_curso'">
          <div class="cm-answer-que">
            <!-- ⛔ Miraba status, que viene NULL cuando el periodo no tiene corrida, asi que
                 la quincena ABIERTA se anunciaba como "Lo que toca pagar". El estado del
                 periodo lo dice estado_calculo, que para eso distingue los cuatro casos.
                 (sin acentos graves: esto vive dentro de un template literal de JS) -->
            <p class="cm-eyebrow">{{ d.estado_calculo === 'en_curso' ? 'Quincena en curso' : 'Lo que toca pagar' }}</p>
            <p class="cm-answer-q">
              Quincena {{ d.period_no }} <span class="cm-muted">· {{ rango(d) }}</span>
            </p>
            <p class="cm-answer-pie">
              <!-- [RD.92] Una fecha de pago que ya paso no se anuncia en futuro: Q21 decia
                   "Se paga el 24 oct" el 28, todavia en borrador. -->
              @if (d.pay_date && pagoVencido(d)) {
                <strong class="cm-neg">Debió pagarse el <span class="cm-mono">{{ dia(d.pay_date) }}</span></strong>
                y sigue {{ etiquetaEstado(d) }} ·
              } @else if (d.pay_date) { Se paga el <span class="cm-mono">{{ dia(d.pay_date) }}</span> · }
              <!-- Sin corrida no hay nada "calculado": decia "calculada sin fecha", que afirma
                   un calculo que no ocurrio. Los cuatro estados ya distinguen el caso. -->
              @if (d.run_id) {
                calculada {{ cuando(d.updated_at) }}
                @if (d.origen) { <span class="cm-muted">· {{ etiquetaOrigen(d.origen) }}</span> }
              } @else if (d.estado_calculo === 'en_curso') {
                @if (proyectando()) {
                  calculando cómo va…
                } @else if (proyeccionFallo()) {
                  <span class="cm-neg">no se pudo proyectar</span> · el periodo sigue abierto
                } @else if (esProyeccion()) {
                  <strong>acumulado</strong> de lo que va corrido · no es una corrida: cambia cada día
                } @else {
                  todavía corre
                }
              } @else {
                <span class="cm-neg">sin calcular</span>
              }
            </p>
          </div>
          <div>
            <!-- [RD.92] Las cifras salen de cifrasDestacada(): en la quincena en curso son las de
                 la proyeccion, que la fila del tablero no trae. Y un neto sin deduccion cargada
                 se DECLARA: antes se leia "deducciones $0.00" como si alguien la hubiera puesto. -->
            @if (cifrasDestacada(); as c) {
              <p class="cm-eyebrow">{{ d.estado_calculo === 'en_curso' ? 'Neto acumulado' : 'Neto a pagar' }}</p>
              <p class="cm-answer-monto">{{ money(c.neto) }}</p>
              <!-- [AUD-CM.15] Con deducción medida en cero, «tras nómina $X − deducciones $0.00»
                   repetía el neto de arriba con otro nombre. Se dice que no hubo deducción. -->
              <p class="cm-answer-pie">
                @if (c.neto == null && c.tras != null) {
                  tras nómina {{ money(c.tras) }} ·
                  <span class="cm-neg">neto sin medir: falta la deducción del supervisor</span>
                } @else if (c.ded === 0) {
                  ya con la nómina restada · sin deducciones del supervisor
                } @else {
                  tras nómina {{ money(c.tras) }} − deducciones {{ money(c.ded) }}
                }
              </p>
            }
          </div>
          <p-tag [severity]="sev(d)" [value]="etiquetaEstado(d)" />
        </section>
      }

      @if (err()) { <p class="cm-err"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ err() }}</p> }

      <!-- [AUD-A3] LA TIRA DEL ANO, que reemplaza al riel de 240-300 px de ancho.
           Medido en prod el 2026-10-20: el riel mostraba 599 px de 1,757 -- el 34% -- y la
           pantalla NUNCA decia cuantas quincenas habia, asi que nadie sabia que le faltaban 23.
           Y los 240 px que se llevaba eran justo los que le faltaban a la tabla densa para
           caber a 1366: "Nomina" quedaba cortada contra el borde.
           La tira muestra las 27 de un golpe en 53 px de alto. El monto va como ALTURA DE
           BARRA y no como texto: el numero exacto vive en el detalle, y lo que una tira tiene
           que dar es el patron del ano. Con texto medimos 77 px y seguia scrolleando. -->
      <div class="cm-tira" role="radiogroup" aria-label="Quincena">
        <app-load-state
          [loading]="cargando()" [isEmpty]="!board().length" [skeletonRows]="1"
          emptyIcon="pi-calendar" emptyTitle="Sin quincenas"
          [emptyHint]="'El calendario de ' + anio() + ' no tiene periodos cargados.'">
          <div class="cm-tira-celdas">
            @for (p of board(); track p.period_id) {
              <button type="button" role="radio" class="cm-q"
                      [class.sel]="sel()?.period_id === p.period_id"
                      [class.hoy]="esHoy(p)" [class.fut]="esFutura(p)"
                      [attr.aria-checked]="sel()?.period_id === p.period_id"
                      [attr.tabindex]="sel()?.period_id === p.period_id ? 0 : -1"
                      [title]="tituloQuincena(p)" (click)="elegir(p)">
                <span class="cm-q-n">Q{{ p.period_no }}</span>
                <!-- La barra es decoracion del dato, no el dato: el lector de pantalla recibe
                     el monto por el title de arriba, que es texto de verdad. -->
                <span class="cm-q-bar" aria-hidden="true"
                      [style.height.px]="alturaBarra().get(p.period_id) ?? 1"></span>
              </button>
            }
          </div>
          <p class="cm-tira-pie">
            {{ board().length }} quincenas ·
            <b>{{ pagadas() }} pagadas</b> ·
            {{ futuras().length }} por venir
            @if (sinCalcular().length) { · <b class="cm-neg">{{ sinCalcular().length }} cerradas sin calcular</b> }
          </p>
        </app-load-state>
      </div>

      <div class="cm-split">
        <section class="cm-detail">
          @if (!sel()) {
            <p class="cm-empty">Elige una quincena.</p>
          } @else if (run(); as r) {
            <!-- [RD.97] En lo acumulado de una quincena en curso, «no cerró» y «el dato no llegó
                 completo» no son problemas: son lo que significa «en curso». Pintarlos en rojo
                 como «No se puede aprobar» gritaba por el estado normal. Sólo queda lo que
                 IMPEDIRÍA aprobarla al cerrar. -->
            @if (bloqueantesVisibles(r).length) {
              <div class="cm-gate bad">
                <strong><i class="pi pi-ban" aria-hidden="true"></i>
                  {{ esProyeccion() ? 'Al cerrar, esto impediría aprobarla' : 'No se puede aprobar' }}</strong>
                <ul>@for (g of bloqueantesVisibles(r); track g.gate) { <li><b>{{ etiquetaGate(g.gate) }}</b>: {{ detalleGate(g.detalle) }}</li> }</ul>
              </div>
            }
            @if (avisos(r).length) {
              <div class="cm-gate warn">
                <strong><i class="pi pi-exclamation-circle" aria-hidden="true"></i> Pasa, con reservas</strong>
                <ul>@for (g of avisos(r); track g.gate) { <li><b>{{ etiquetaGate(g.gate) }}</b>: {{ detalleGate(g.detalle) }}</li> }</ul>
              </div>
            }

            @if (esProyeccion()) {
              <!-- [RD.65] El motor corrio sobre un periodo ABIERTO. La cifra es buena pero no
                   es definitiva, y la pantalla lo dice ANTES de los numeros, no al pie.
                   [RD.97] Decia «Proyeccion» y no lo es: es lo ACUMULADO, sin extrapolar. Con un
                   tabulador escalonado eso importa: a media quincena casi toda ruta sigue bajo el
                   primer escalon y sale en $0, y leido como proyeccion dice «nadie va a cobrar». -->
              <p class="cm-proy">
                <i class="pi pi-hourglass" aria-hidden="true"></i>
                <span>
                  <strong>Lo acumulado de la quincena en curso</strong>, con el dato hasta el
                  {{ r.data_as_of ? dia(r.data_as_of) : '(sin medir)' }} — no es una proyección.
                  El tabulador es escalonado: a media quincena casi toda ruta sigue debajo del
                  primer escalón y sale en $0. Eso dice dónde va, no cuánto va a cobrar.
                  Al cerrar, se calcula una sola vez como corrida.
                </span>
              </p>
            }
            <app-metric-strip [items]="kpis(r)" ariaLabel="Totales de la quincena" />

            <!-- [AUD-CM.10] «corrida hace N · origen» ya lo dice la tarjeta de arriba cuando es la misma quincena. -->
            <p class="cm-proc">
              dato hasta <b>{{ r.data_as_of ? dia(r.data_as_of) : 'sin medir' }}</b>
              @if (esProyeccion()) {
                · calculado {{ cuando(r.updated_at) }} · no es una corrida
              } @else if (!netoYaArriba()) {
                · corrida {{ cuando(r.updated_at) }}
                @if (r.origen) { · origen {{ etiquetaOrigen(r.origen) }} }
              }
            </p>
            <app-comisiones-reglas-faltantes vista="quincena" />

            <!-- [RD.83] El ciclo deja de ser un dibujo. Los cuatro pasos estaban pintados como
                 una lista explicativa y sólo el primero tenía botón: la pantalla CONTABA el
                 trámite en vez de hacerlo. Medido contra prod el 2026-10-20: de 20 corridas,
                 **0 tienen approved_at** — el paso de aprobar no se ha ejercido NUNCA, porque no
                 había dónde apretarlo.

                 ⛔ El acto se ofrece sólo cuando la máquina de estados del servidor lo permite
                 (setStatus ya lo valida), y 'Aprobar' desaparece si hay compuertas que
                 bloquean: una compuerta que se puede saltar es decorativa. -->
            @if (!esProyeccion()) {
              <section class="cm-actos" aria-label="Qué sigue con esta corrida">
                <div class="cm-actos-txt">
                  <p class="cm-eyebrow">{{ tituloActo(r) }}</p>
                  <p class="cm-actos-dice">{{ explicaActo(r) }}</p>
                  @if (selloAprobacion(r); as s) { <p class="cm-micro cm-muted">{{ s }}</p> }
                  <!-- [RD.C3.14] Quién revisó, cuándo y qué monto. Una devuelta dice su motivo entero. -->
                  @if (selloRevision(r); as s) { <p class="cm-micro">{{ s }}</p> }
                  @if (revisionFallo()) {
                    <p class="cm-micro cm-muted">No se pudo leer la revisión de Prevención. Vuelve a abrir la quincena.</p>
                  }
                </div>
                <!-- [RD.101] (D6) Tres llaves: calcula Comercial, aprueba Dirección, paga Finanzas.
                     Cada botón se ofrece a quien tiene SU llave; el servidor vuelve a decidir. -->
                <!-- [AUD-CM.13] Corrida con veredicto de costo de antes de [RD.96]: no se ofrece
                     Aprobar (proximoActo) y el acto que toca es recalcularla. -->
                @if (costoRancio(r) && r.status === 'borrador' && puedeGestionar() && sel(); as p) {
                  <div class="cm-actos-btns">
                    <button type="button" class="cm-btn" [disabled]="recalculando()"
                            (click)="recalcularDesde(p.period_id)">
                      {{ recalculando() ? 'Recalculando…' : 'Recalcular Q' + (r.period?.period_no ?? '') }}
                    </button>
                  </div>
                } @else if (actoPropio(r) || sePuedeAnularYo(r) || puedeDevolver(r)) {
                  <div class="cm-actos-btns">
                    @if (actoPropio(r) === 'review') {
                      <button type="button" class="cm-btn" [disabled]="guardandoRev()"
                              (click)="confirmarVistoBueno(r)">
                        {{ guardandoRev() ? 'Guardando…' : 'Dar visto bueno' }}
                      </button>
                    }
                    @if (puedeDevolver(r)) {
                      <button type="button" class="cm-btn cm-btn--ghost" [disabled]="guardandoRev()"
                              (click)="abrirDevolver(r)">Devolver</button>
                    }
                    @if (actoPropio(r) === 'approve') {
                      <button type="button" class="cm-btn" [disabled]="actuando()"
                              (click)="confirmarActo(r, 'approve')">
                        {{ actuando() ? 'Aprobando…' : 'Aprobar' }}
                      </button>
                    }
                    @if (actoPropio(r) === 'pay') {
                      <button type="button" class="cm-btn" [disabled]="actuando()"
                              (click)="confirmarActo(r, 'pay')">
                        {{ actuando() ? 'Marcando…' : 'Marcar pagada' }}
                      </button>
                    }
                    @if (sePuedeAnularYo(r)) {
                      <!-- [AUD-CM.17] Von Restorff: la destructiva va en rojo y apartada de la principal. -->
                      <button type="button" class="cm-btn cm-btn--ghost cm-btn--anular" [disabled]="actuando()"
                              (click)="confirmarActo(r, 'void')">Anular</button>
                    }
                  </div>
                }
                @if (porQueNoActuo(r); as motivo) {
                  <p class="cm-micro cm-muted">{{ motivo }}</p>
                }
              </section>
              <!-- [RD.C3.15] Lo que generó la autorización: una solicitud de gasto por zona y tipo, pedida y
                   firmada por la Suite, o sin generar con su motivo (ésa la teclea Prevención). -->
              @if (generacion(); as g) {
                @if (g.run_id === r.id && g.solicitudes.length) {
                  <section class="cm-gen" aria-labelledby="cm-gen-tit">
                    <div class="cm-actos">
                      <div class="cm-actos-txt">
                        <p class="cm-eyebrow" id="cm-gen-tit">Solicitudes de gasto que generó la autorización</p>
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
                        <tr>
                          <td colspan="3">Total de las {{ g.solicitudes.length }} zonas y tipos</td>
                          <td class="comm-num is-strong">{{ money(totalGeneracion(g)) }}</td>
                          <td></td>
                        </tr>
                      </ng-template>
                    </p-table>
                  </section>
                }
              } @else if (generacionFallo()) {
                <p class="cm-micro cm-muted">No se pudieron leer las solicitudes que generó la autorización. Usa «Actualizar» de la quincena o vuelve a abrirla.</p>
              }
            }

            @if (faltoDelPeriodo().length) {
              <section class="cm-falto">
                <div class="cm-falto-tit">
                  <p class="cm-eyebrow">Lo que faltó</p>
                  @if (acantilado(); as a) {
                    <p class="cm-falto-grito">
                      <strong>{{ a.beneficiario_nombre || ('Ruta ' + a.route_code) }}</strong>
                      vendió <span class="cm-mono">{{ money(a.venta) }}</span> —
                      le faltaron <strong class="cm-neg cm-mono">{{ money(a.escalon_falta) }}</strong>
                      y cobró <strong class="cm-neg">$0</strong> en vez de
                      <span class="cm-mono">{{ money(a.escalon_ganancia) }}</span>.
                    </p>
                  } @else {
                    <!-- [AUD-CM.10] El total abre su desglose: era una caja y, aparte, una pestaña con lo mismo. -->
                    <p class="cm-falto-grito">
                      <button type="button" class="cm-link" (click)="tab.set('falto')">
                        <strong>{{ faltoDelPeriodo().length }}</strong> ruta(s) con margen para subir de escalón
                      </button>
                    </p>
                  }
                  <p class="cm-muted cm-micro">
                    El tabulador es <strong>escalonado</strong>: quedarse corto no paga «un poco
                    menos», paga el escalón de abajo o <strong>cero</strong>.
                    @if (enElTopeDelPeriodo()) {
                      · {{ enElTopeDelPeriodo() }} ruta(s) ya están en el tope — ahí no hay nada que perseguir.
                    }
                  </p>
                </div>
                @if (oportunidadDelPeriodo()) {
                  <div class="cm-falto-monto">
                    <p class="cm-eyebrow">Estuvo al alcance</p>
                    <p class="cm-answer-monto">{{ money(oportunidadDelPeriodo()) }}</p>
                    <p class="cm-answer-pie">con menos de $5,000 más de venta</p>
                  </div>
                }
              </section>
            }

            <app-segmented [options]="pestanas()" [value]="tab()" (valueChange)="tab.set($event)"
                           ariaLabel="Qué se está viendo" />

            @if (tab() === 'falto') {
              <div class="cm-table-wrap">
                <table class="surf-table surf-table--plain surf-table--sticky">
                  <thead><tr>
                    <th>Ruta</th><th>Chofer</th>
                    <th class="comm-num">Vendió con impuestos</th><th class="comm-num">% tabulador</th>
                    <th class="comm-num">Siguiente escalón</th><th class="comm-num">Le faltó</th>
                    <th class="comm-num">Habría ganado</th>
                    <th>Bono al alcance</th><th></th>
                  </tr></thead>
                  <tbody>
                    @for (f of faltoDelPeriodo(); track f.route_code) {
                      <tr [class.cm-fila-grito]="f.cercania === 'sin_cobrar_por_poco'">
                        <td class="comm-num">{{ f.route_code }}</td>
                        <td class="cm-name">{{ f.beneficiario_nombre || '—' }}</td>
                        <td class="comm-num cm-mono">{{ money(f.venta) }}</td>
                        <td class="comm-num">{{ f.pct_aplicado != null ? (pct(f.pct_aplicado) + '%') : '—' }}</td>
                        <td class="comm-num cm-muted">
                          {{ money(f.escalon_umbral) }}
                          @if (f.escalon_pct != null) { <span class="cm-micro">· {{ pct(f.escalon_pct) }}%</span> }
                        </td>
                        <td class="comm-num is-strong cm-neg">{{ money(f.escalon_falta) }}</td>
                        <td class="comm-num is-strong">{{ money(f.escalon_ganancia) }}</td>
                        <td class="cm-micro cm-muted">
                          @if (f.bono_nombre) {
                            {{ f.bono_nombre }} {{ money(f.bono_monto) }}
                            <span class="cm-neg">(faltan {{ money(f.bono_falta) }})</span>
                          } @else { — }
                        </td>
                        <td><p-tag [severity]="sevCercania(f.cercania)" [value]="etiquetaCercania(f.cercania)" /></td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
              <p class="cm-warn">
                <i class="pi pi-info-circle" aria-hidden="true"></i>
                <span>
                  <strong>«Habría ganado» mantiene el subtotal fijo</strong> y sólo mueve el
                  porcentaje: es el <em>piso</em> de lo que se habría ganado, no una proyección —
                  vender más también subiría el subtotal. Se queda corto a propósito: una pantalla
                  que promete de más sobre el sueldo de alguien se deja de leer a la segunda vez.
                </span>
              </p>
            } @else if (tab() === 'contraste') {
              <div class="cm-table-wrap">
                <table class="surf-table surf-table--plain surf-table--sticky">
                  <thead><tr>
                    <th>Ruta</th><th>Chofer</th>
                    <th class="comm-num">Venta libro</th><th class="comm-num">Venta motor</th>
                    <th class="comm-num">Días</th>
                    <th class="comm-num">Pagó el libro</th><th class="comm-num">Pagaría el motor</th>
                    <th class="comm-num">Δ</th><th>Veredicto</th>
                  </tr></thead>
                  <tbody>
                    @for (c of contrasteDelPeriodo(); track c.route_code) {
                      <tr>
                        <td class="comm-num">{{ c.route_code }}</td>
                        <td class="cm-name">{{ c.beneficiario_nombre || '—' }}</td>
                        <td class="comm-num cm-muted">{{ money(c.libro_venta) }}</td>
                        <td class="comm-num cm-muted">{{ money(c.motor_venta) }}</td>
                        <td class="comm-num" [class.cm-corta]="c.dias_esperados !== null && c.dias_con_venta !== null && c.dias_con_venta < c.dias_esperados">
                          {{ c.dias_con_venta !== null ? (c.dias_con_venta + ' / ' + (c.dias_esperados ?? '?')) : '—' }}
                        </td>
                        <td class="comm-num">{{ money(c.libro_a_pagar) }}</td>
                        <td class="comm-num">{{ money(c.motor_a_pagar) }}</td>
                        <td class="comm-num is-strong" [class.cm-neg]="(c.delta_a_pagar ?? 0) < 0">
                          {{ c.delta_a_pagar !== null ? money(c.delta_a_pagar) : '—' }}
                        </td>
                        <td class="cm-nota">
                          <p-tag [severity]="sevContraste(c.veredicto)" [value]="etiquetaVeredictoContraste(c.veredicto)" />
                          @if (c.causa && c.causa !== 'sin_explicar') {
                            <span class="cm-muted cm-micro"> · {{ etiquetaCausa(c.causa) }}</span>
                          }
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
              <p class="cm-warn">
                <i class="pi pi-info-circle" aria-hidden="true"></i>
                <span>
                  <strong>Esto no es nómina: es una simulación.</strong> El motor corre en modo vista
                  previa sobre la misma quincena y no deja corrida. Lo que se pagó es la pestaña
                  <em>Choferes</em>; esto dice qué habría pasado si hubiera pagado el motor.
                  <strong>El veredicto lo emite el servidor</strong>, no esta pantalla.
                </span>
              </p>
            } @else if (tab() === 'supervisor') {
              <div class="cm-table-wrap">
                <table class="surf-table surf-table--plain surf-table--sticky">
                  <thead><tr>
                    <th>Supervisor</th><th>Zona</th><th>Rutas</th>
                    <th class="comm-num">Comisión</th><th class="comm-num">Bonos</th><th class="comm-num">Tras nómina</th>
                  </tr></thead>
                  <tbody>
                    @for (s of supervisores(); track s.clave) {
                      <tr>
                        <td class="cm-name">{{ s.nombre }}</td>
                        <td class="cm-muted">{{ s.zona || '—' }}</td>
                        <td class="cm-mono cm-micro">{{ s.rutas.join(' · ') }}</td>
                        <td class="comm-num">{{ money(s.comision) }}</td>
                        <td class="comm-num">{{ s.bonos ? money(s.bonos) : '—' }}</td>
                        <td class="comm-num is-strong">{{ money(s.trasNomina) }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
              <!-- [AUD-A] El span NO es decorativo. La clase cm-warn es display:flex en fila con
                   flex-wrap:nowrap, asi que CADA nodo de texto y CADA strong o em suelto se
                   vuelve un item flex propio. Sin el span, esta nota se pintaba como CINCO
                   columnas con la frase entrelazada entre ellas, ilegible. Medido en prod el
                   2026-10-20: los hijos quedaban en x=577 (persona) y x=909 (contribucion)
                   sobre un ancho de 926 px. Las otras cuatro notas de esta pantalla si traian
                   su span; esta era la unica sin el, y por eso era la unica rota. -->
              <p class="cm-warn">
                <i class="pi pi-info-circle" aria-hidden="true"></i>
                <span>
                  La deducción del supervisor es por <strong>persona</strong> y agregada sobre sus rutas, no por
                  ruta: por eso estas filas traen lo suyo <em>tras nómina</em> y el neto del periodo ya la resta
                  arriba. El total descontado de la quincena es {{ money(run()?.total_deduccion) }}.
                </span>
              </p>
            } @else if (tab() === 'fuera') {
              <div class="cm-table-wrap">
                <table class="surf-table surf-table--plain surf-table--sticky">
                  <thead><tr><th>Ruta</th><th>Por qué no comisiona</th><th class="comm-num">Subtotal</th></tr></thead>
                  <tbody>
                    @for (l of fuera(); track l.route_code) {
                      <tr>
                        <td class="comm-num">{{ l.route_code }}</td>
                        <td>
                          <!-- [RD.103.5] Una vecinal fuera del universo NO «no es ruta de camión»: comisiona
                               con su tabulador y le falta el alta. La etiqueta vieja afirmaba una exclusión
                               que ya no existe (Edgar, 2026-11-04, captura de Q22). -->
                          @if (vecinalSinAlta(l)) {
                            <p-tag severity="warn" value="vecinal: falta darla de alta" />
                            @if (puedeGestionar()) {
                              <a class="cm-link cm-micro" routerLink="/comercial/comisiones/quien-cobra" [queryParams]="{ alta: l.route_code }">Darla de alta</a>
                            }
                          } @else {
                            <p-tag severity="secondary" [value]="etiquetaVeredicto(l.motivo_no_pago)" />
                          }
                        </td>
                        <td class="comm-num">{{ l.subtotal != null ? money(l.subtotal) : '—' }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
              <p class="cm-warn">
                <i class="pi pi-info-circle" aria-hidden="true"></i>
                Estas rutas <strong>venden y no cobraron en esta corrida</strong>. Salen con su motivo
                para que la ausencia sea una decisión y no un descuido.
                @if (vecinalesSinAlta() > 0) {
                  Las <strong>vecinales sí comisionan</strong>, con el tabulador vecinal: cobran cuando la
                  ruta está en <em>Quién cobra</em> con su chofer, supervisor y nómina, y hay un tabulador
                  vecinal vigente. Esta corrida ya está calculada: el alta cuenta en la siguiente que se
                  calcule, y entra en ella si su «activo desde» cae dentro del periodo.
                }
              </p>
            } @else {
              <!-- [AUD-CM.13] Con el veredicto rancio la leyenda afirmaba «no hay costo» al lado
                   de una columna Markup llena: se calla y lo dice el bloque de actos. -->
              @if (run() && costoRancio(run()!)) {
                <p class="cm-muted cm-micro cm-comun">
                  Procedencia del costo <strong>sin medir</strong> en esta corrida: se calculó con un
                  motor que la marcaba «sin costo» aunque el costo sí estaba. Recalcúlala para verla.
                </p>
              } @else if (costoComun(); as cc) {
                @if (cc !== 'dos_fuentes') {
                  <p class="cm-muted cm-micro cm-comun">
                    Las {{ choferes().length }} rutas: <strong>{{ etiquetaCosto(cc) }}</strong> — {{ tipCosto(cc) }}
                  </p>
                }
              }
              <div class="cm-table-wrap dt-scope">
                <!--
                  [RD.UI.2] DESIGN O.4 -- la nomina de la quincena: 12 columnas por ruta. Era
                  una <table> cruda, asi que el sticky y la columna congelada ya los daba el
                  CSS de surf-table, pero el TECLADO no: sin p-table no hay pSelectableRow, y
                  esta es justo la tabla que alguien recorre renglon por renglon para verificar
                  a quien se le paga. Ahora da flechas, Home/End y roving tabindex.
                  min-width declarado: la compuerta de tablas densas la tenia marcada como la
                  peor del repo (12 columnas sin decir que hace en un telefono).
                -->
                <p-table [value]="choferes()" dataKey="route_code" size="small" [rowHover]="true"
                         selectionMode="single" [(selection)]="filaSel" (onRowSelect)="abrirDesglose($event.data)"
                         [customSort]="true" (sortFunction)="ordenar($event)"
                         class="dt-stack surf-table surf-table--plain surf-table--sticky surf-table--frozen-first"
                         [tableStyle]="{ 'min-width': '78rem' }">
                  <ng-template #header>
                    <tr>
                      <!-- [RD.C3.1] Contrato de tabla T.1: cada columna con valor se ordena; la ruta, como número. -->
                      <th scope="col" pSortableColumn="route_code">Ruta <p-sort-icon field="route_code" /></th><th scope="col" pSortableColumn="beneficiario_nombre">Chofer <p-sort-icon field="beneficiario_nombre" /></th><th scope="col" class="comm-num" pSortableColumn="dias_con_venta">Días <p-sort-icon field="dias_con_venta" /></th>
                      <th scope="col" class="comm-num" pSortableColumn="subtotal">Subtotal sin impuestos <p-sort-icon field="subtotal" /></th><th scope="col" class="comm-num" pSortableColumn="venta">Venta con impuestos <p-sort-icon field="venta" /></th><th scope="col" class="comm-num">% chofer</th>
                      <th scope="col" class="comm-num" pSortableColumn="markup_sobre_costo_pct">Markup <p-sort-icon field="markup_sobre_costo_pct" /></th><th scope="col" class="comm-num" pSortableColumn="comision">Comisión <p-sort-icon field="comision" /></th><th scope="col" class="comm-num" pSortableColumn="bonos">Bonos <p-sort-icon field="bonos" /></th>
                      <th scope="col" class="comm-num">Nómina</th><th scope="col" class="comm-num" pSortableColumn="a_pagar">A pagar <p-sort-icon field="a_pagar" /></th><th scope="col">Procedencia</th>
                    </tr>
                  </ng-template>
                  <ng-template #body let-l>
                    <tr [pSelectableRow]="l" [class.muted]="!!l.motivo_no_pago">
                      <td role="cell" data-label="Ruta" class="comm-num">{{ l.route_code }}</td>
                      <td role="cell" data-label="Chofer" class="cm-name">
                        @if (l.beneficiario_nombre) { {{ l.beneficiario_nombre }} }
                        @else { <span class="cm-muted">sin chofer en «Quién cobra»</span> }
                      </td>
                      <td role="cell" data-label="Días" class="comm-num" [class.cm-corta]="diasCortos(l)" [title]="tipDias(l)">
                        {{ l.dias_con_venta != null ? (l.dias_con_venta + ' / ' + (l.dias_esperados ?? '?')) : '—' }}
                      </td>
                      <td role="cell" data-label="Subtotal sin impuestos" class="comm-num">{{ l.subtotal != null ? money(l.subtotal) : '—' }}</td>
                      <td role="cell" data-label="Venta con impuestos" class="comm-num cm-muted">{{ l.venta != null ? money(l.venta) : '—' }}</td>
                      <!-- [AUD-CM.12] Era el % del TABULADOR (5) en la fila del chofer, que cobra 4:
                           el otro 1 es del supervisor. Ahora la celda dice lo que cobra el chofer. -->
                      <td role="cell" data-label="% chofer" class="comm-num" [title]="tipPctChofer(l)">{{ pctChofer(l) != null ? (pct(pctChofer(l)) + '%') : '—' }}</td>
                      <td role="cell" data-label="Markup" class="comm-num cm-muted" [title]="tipMarkup(l)">
                        {{ l.markup_sobre_costo_pct != null ? (pct(l.markup_sobre_costo_pct) + '%') : '—' }}
                      </td>
                      <td role="cell" data-label="Comisión" class="comm-num">{{ money(l.comision) }}</td>
                      <td role="cell" data-label="Bonos" class="comm-num" [title]="bonosTip(l)">{{ l.bonos ? money(l.bonos) : '—' }}</td>
                      <!-- [AUD-CM.11] La nómina es un descuento normal, no un error: sin rojo. -->
                      <td role="cell" data-label="Nómina" class="comm-num cm-muted"
                          [title]="l.deduccion_status === 'tope_piso' ? ('La nómina mandaba descontar ' + money(l.nomina_banco) + ' y sólo alcanzó ' + money(nominaAplicada(l)) + ': el pago llegó a cero.') : ''">
                        {{ nominaAplicada(l) ? ('−' + money(nominaAplicada(l))) : '—' }}
                      </td>
                      <td role="cell" data-label="A pagar" class="comm-num is-strong">{{ l.motivo_no_pago ? '—' : money(l.a_pagar) }}</td>
                      <td role="cell" data-label="Procedencia" class="cm-nota">
                        @if (l.motivo_no_pago) { <p-tag severity="warn" [value]="etiquetaVeredicto(l.motivo_no_pago)" /> }
                        <!-- [RD.C1.0b] El title no alcanza: sin mouse no existe. La etiqueta dice
                             cuánta nómina quedó sin descontar, con su monto. -->
                        @if (l.deduccion_status === 'tope_piso') {
                          <p-tag severity="warn" [value]="'nómina sin descontar ' + money(nominaSinAplicar(l))" />
                        }
                        @if (l.dias_multifuente) {
                          <!-- [AUD.1] El span existia SOLO para colgar un title con la
                               definicion de «corte». Esa definicion ya vive en el diccionario
                               (topico comisiones-rd), que si se alcanza sin mouse. -->
                          <p-tag severity="secondary" value="corte" />
                        }
                        @if (l.costo_veredicto && l.costo_veredicto !== 'dos_fuentes' && l.costo_veredicto !== costoComun()) {
                          <span [title]="tipCosto(l.costo_veredicto)">
                            <p-tag [severity]="l.costo_veredicto === 'sin_costo' ? 'warn' : 'secondary'"
                                   [value]="etiquetaCosto(l.costo_veredicto)" />
                          </span>
                        }
                      </td>
                    </tr>
                  </ng-template>
                  <ng-template #footer>
                    <tr class="cm-total">
                      <td colspan="3">{{ pagan() }} de {{ choferes().length }} pagan</td>
                      <td class="comm-num" data-label="Subtotal sin impuestos">{{ money(sumCh('subtotal')) }}</td>
                      <td class="comm-num" data-label="Venta con impuestos">{{ money(sumCh('venta')) }}</td>
                      <td></td><td></td>
                      <td class="comm-num" data-label="Comisión">{{ money(sumCh('comision')) }}</td>
                      <td class="comm-num" data-label="Bonos">{{ money(sumCh('bonos')) }}</td>
                      <td class="comm-num cm-muted" data-label="Nómina">−{{ money(sumChNominaAplicada()) }}</td>
                      <td class="comm-num is-strong" data-label="A pagar">{{ money(sumCh('a_pagar')) }}</td>
                      <td></td>
                    </tr>
                  </ng-template>
                </p-table>
              </div>
            }
            <!-- [RD.111] Clic (o Enter) en un chofer: por qué cobra lo que cobra, del total al
                 renglón del ticket. Ventana y no cajón: adentro van tres tablas anidadas. -->
            <app-side-peek [(open)]="desgloseAbierto" mode="window"
                           [title]="desgloseTitulo()" [subtitle]="sel() ? ('Quincena ' + sel()!.period_no + ' · ' + rango(sel()!)) : null">
              @if (desgloseAbierto() && desgloseLinea() && sel()) {
                <app-comisiones-desglose [linea]="desgloseLinea()!" [periodId]="sel()!.period_id"
                                         [motivoTexto]="desgloseLinea()!.motivo_no_pago ? etiquetaVeredicto(desgloseLinea()!.motivo_no_pago) : ''"
                                         [ventaMedida]="run()?.data_as_of ?? null" />
              }
            </app-side-peek>
          } @else if (!sel()!.run_id) {
            <div class="cm-card">
              <h2>Quincena {{ sel()!.period_no }} · {{ rango(sel()!) }}</h2>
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
            <p class="cm-empty">Cargando la corrida…</p>
          }
        </section>
      </div>
      <!-- [AUD-CM.10] El libro contra el motor es una simulación del AÑO, no el trámite de esta quincena:
           va al final. Arriba competía con «Aprobar» (dos botones naranjas a la vez) y repetía la pestaña
           «Libro vs motor». -->
      @if (resumenContraste().length) {
        <section class="cm-contraste">
          <div class="cm-contraste-tit">
            <p class="cm-eyebrow">El libro contra el motor · {{ anio() }}</p>
            <p class="cm-muted cm-micro">
              Lo que se pagó, contra lo que el motor pagaría hoy. Es una simulación: no es nómina.
            </p>
          </div>
          <div class="cm-contraste-chips">
            @for (r of resumenContraste(); track r.veredicto) {
              <span class="cm-chip" [attr.data-sev]="sevContraste(r.veredicto)"
                    [title]="'libro ' + money(r.libro) + ' · motor ' + money(r.motor)">
                <strong>{{ r.n }}</strong> {{ etiquetaVeredictoContraste(r.veredicto) }}
                @if (r.delta) { <span class="cm-mono">{{ money(r.delta) }}</span> }
              </span>
            }
          </div>
          @if (puedeGestionar()) {
            <button type="button" class="cm-btn cm-btn-sec" [disabled]="contrastando()"
                    (click)="correrContraste()">
              @if (contrasteAvance(); as a) {
                Contrastando Q{{ a.actual }} · {{ a.hechas }} de {{ a.total }}
              } @else {
                Volver a contrastar
              }
            </button>
          }
        </section>
        @if (contrastando()) {
          <p class="cm-muted cm-micro">
            El motor corre quincena por quincena y cada una cuesta unos segundos — lee tres fuentes
            de venta día por día. No deja corrida. Sólo las quincenas con libro: las demás no tienen
            con qué compararse.
          </p>
        }
        @if (contrasteFallas().length) {
          <p class="cm-micro" role="alert">
            No se pudieron contrastar {{ contrasteFallas().length }}:
            @for (f of contrasteFallas(); track f) { <span class="cm-mono">{{ f }}</span>@if (!$last) { · } }
          </p>
        }
      }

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
  // ⭐ `[RD.C3.1]` El conmutador de cinco vistas (`[AUD-A6]`, `[RD.92]`) se partió en pantallas, una
  // por acto (D2, Edgar, 2026-12-19): la quincena es ésta; el objetivo, quién cobra, bonos y
  // tabulador tienen su ruta. Lo que decía `[AUD-A6]` sigue valiendo: el objetivo es MENSUAL y no
  // cuelga de la quincena elegida, por eso es otra pantalla y no una pestaña de `tab()`.

  readonly tab = signal<string>('chofer');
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

  /**
   * El rail, agrupado por mes. ⛔ La primera version filtraba `if (!p.run_id) continue` y con
   * cero corridas dejaba el rail VACIO — 27 quincenas reales escondidas y un "Elegí una
   * quincena" sin nada que elegir. Las quincenas existen aunque no esten calculadas: el chip
   * dice cual es cual, que es distinto de no mostrarlas.
   */
  readonly porMes = computed(() => {
    const out: { mes: string; filas: CommissionBoardRow[] }[] = [];
    for (const p of this.board()) {
      if (p.date_from > this.hoy) continue;   // las que no empezaron van al pie
      const m = this.MESES[Number(p.date_to.slice(5, 7)) - 1] ?? '';
      const nombre = m.charAt(0).toUpperCase() + m.slice(1) + ' ' + p.date_to.slice(0, 4);
      const ult = out[out.length - 1];
      if (ult && ult.mes === nombre) ult.filas.push(p);
      else out.push({ mes: nombre, filas: [p] });
    }
    return out;
  });

  /** Lo que todavia no empieza no es "sin corrida": es futuro, y ocupa una linea. */
  readonly futuras = computed(() => this.board().filter((p) => p.date_from > this.hoy));

  // ── [AUD-A3] La tira del año ──────────────────────────────────────────────────────────────

  esFutura(p: CommissionBoardRow): boolean { return p.date_from > this.hoy; }

  readonly pagadas = computed(() => this.board().filter((p) => p.status === 'pagado').length);

  /**
   * La altura de cada barra, en píxeles, proporcional al monto de su quincena.
   *
   * ⭐ Es un `computed` que devuelve un **Map**, no un método. Un método en la plantilla se
   * ejecuta en CADA ciclo de detección y por cada una de las 27 celdas; acá el cálculo corre
   * una vez por cambio del tablero.
   *
   * ⛔ El piso de 3 px no es cosmético: una quincena pagada con monto bajo tiene que **verse
   * distinta de una sin corrida**, que vale 1 px. Sin el piso, la más chica del año se
   * confundiría con una vacía — que es dibujar un cero sobre algo que sí se midió (ADR-056).
   *
   * ⚠️ Y el monto cae a `total_a_pagar` cuando el neto es NULL, igual que lo hacía el riel:
   * las 20 quincenas del espejo no traen neto porque falta la deducción del supervisor.
   */
  readonly alturaBarra = computed(() => {
    const MIN = 3; const MAX = 16;
    const monto = (p: CommissionBoardRow) => Number(p.total_neto ?? p.total_a_pagar ?? 0) || 0;
    const vivos = this.board().filter((p) => p.run_id);
    const tope = Math.max(...vivos.map(monto), 0);
    const out = new Map<string, number>();
    for (const p of this.board()) {
      out.set(p.period_id, !p.run_id || tope <= 0 ? 1 : MIN + Math.round((monto(p) / tope) * (MAX - MIN)));
    }
    return out;
  });

  /** Lo que la barra NO puede decir: va al `title`, que es lo que lee un lector de pantalla. */
  tituloQuincena(p: CommissionBoardRow): string {
    const cuando = `Q${p.period_no} · ${this.rango(p)}`;
    if (this.esFutura(p)) return `${cuando} · todavía no empieza`;
    if (this.esHoy(p)) return `${cuando} · en curso, cierra el ${this.dia(p.date_to)}`;
    if (!p.run_id) return `${cuando} · cerrada y SIN calcular`;
    const m = p.total_neto ?? p.total_a_pagar;
    return `${cuando} · ${this.etiquetaEstado(p)} · ${m != null ? this.money(m) : 'sin monto'}`;
  }

  esHoy(p: CommissionBoardRow): boolean {
    return p.date_from <= this.hoy && this.hoy <= p.date_to;
  }

  /** `[RD.C3.1]` El orden de la tabla: la ruta como número y lo vacío al final. */
  readonly ordenar = ordenarFilas;

  readonly choferes = computed(() =>
    (this.run()?.lines ?? []).filter((l) => l.beneficiario === 'chofer' && !this.esFuera(l)));

  readonly fuera = computed(() =>
    (this.run()?.lines ?? []).filter((l) => l.beneficiario === 'chofer' && this.esFuera(l)));

  /** `[AUD-CM.1]` Las rutas de chofer que comisionan en la corrida elegida (cobren o no). */
  readonly rutasQueComisionan = computed(() => new Set(this.choferes().map((l) => l.route_code)));
  /**
   * `[AUD-CM.9]` La procedencia de costo que comparten TODAS las filas («sin costo» en 11 de 11):
   * se dice una vez arriba de la tabla y no en cada renglón, donde no distinguía nada.
   */
  readonly costoComun = computed<string | null>(() => {
    const ch = this.choferes();
    const v = new Set(ch.map((l) => l.costo_veredicto ?? ''));
    return ch.length > 1 && v.size === 1 ? [...v][0] || null : null;
  });
  /** `[AUD-CM.10]` La quincena elegida es la de la tarjeta de arriba: su neto ya está a la vista. */
  readonly netoYaArriba = computed(() => !!this.sel() && this.destacada()?.period_id === this.sel()?.period_id);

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

  /**
   * `[RD.92]` Las cifras de la tarjeta de arriba. En la quincena en curso salen de la
   * proyección —la fila del tablero no tiene corrida y las traía en NULL— y sólo si la
   * proyección es de ESA quincena.
   */
  readonly cifrasDestacada = computed(() => {
    const d = this.destacada();
    if (!d) return null;
    const r = this.run();
    const fuente = !d.run_id && r && this.sel()?.period_id === d.period_id ? r : d;
    const n = (v: string | number | null | undefined) => (v == null ? null : Number(v));
    return { neto: n(fuente.total_neto), tras: n(fuente.total_a_pagar), ded: n(fuente.total_deduccion) };
  });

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

  sumCh(campo: keyof CommissionLine): number {
    return this.choferes().reduce((s, l) => s + (Number(l[campo]) || 0), 0);
  }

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

  /** Los pesos que la nómina mandaba descontar y el piso no dejó. Se publican, no se pierden. */
  nominaSinAplicar(l: CommissionLine): number {
    return (Number(l.nomina_banco) || 0) - this.nominaAplicada(l);
  }

  /** La suma de la columna «Nómina» del pie: lo APLICADO, para que cuadre con «A pagar». */
  sumChNominaAplicada(): number {
    return this.choferes().reduce((s, l) => s + this.nominaAplicada(l), 0);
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

  /**
   * `[AUD-CM.12]` El % que COBRA el chofer. `pct_aplicado` es el del tabulador y se reparte con el
   * supervisor de la ruta (`share_supervisor_pct`); la parte de cada quien sale de las dos
   * comisiones de la misma ruta, que son lo que de verdad se paga. Sin supervisor, es todo suyo.
   */
  pctChofer(l: CommissionLine): number | null {
    if (l.pct_aplicado == null) return null;
    const sup = (this.run()?.lines ?? []).find((x) => x.beneficiario === 'supervisor' && x.route_code === l.route_code);
    const ch = Number(l.comision) || 0;
    const sp = Number(sup?.comision) || 0;
    if (ch + sp <= 0) return Number(l.pct_aplicado);
    return Number(l.pct_aplicado) * ch / (ch + sp);
  }

  tipPctChofer(l: CommissionLine): string {
    if (l.motivo_no_pago === 'bajo_piso') {
      return 'Vendió menos que el piso del chofer: él no cobra esta quincena; el supervisor sí.';
    }
    if (l.motivo_no_pago === 'sin_costo') return 'Sin costo no hay markup, y el tabulador vecinal se elige por markup.';
    if (l.motivo_no_pago === 'sin_tabulador') return 'Su familia no tiene un tabulador vigente: estrénalo en la pestaña Tabulador.';
    if (l.pct_aplicado == null) return 'No alcanzó el primer escalón del tabulador.';
    const pc = this.pctChofer(l);
    const ps = pc == null ? null : Number(l.pct_aplicado) - pc;
    return ps && ps > 0.0005
      ? `El tabulador da ${this.pct(l.pct_aplicado)}% sobre el subtotal: ${this.pct(pc)}% al chofer y ${this.pct(ps)}% al supervisor.`
      : `El tabulador da ${this.pct(l.pct_aplicado)}% sobre el subtotal, todo al chofer.`;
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

  avisos(r: CommissionRunDetail): CommissionGate[] {
    return (r.gates ?? []).filter((g) => g.estado === 'advierte' || g.estado === 'no_medido');
  }

  pestanas(): SegOption[] {
    const c = this.contrasteDelPeriodo();
    return [
      // [AUD-CM.5] La pestaña cuenta los renglones que muestra (decía 7 con 11 renglones: el 7 son
      // los que cobran, y eso lo dice el pie de la tabla).
      { label: `Choferes · ${this.choferes().length}`, value: 'chofer' },
      { label: `Supervisores · ${this.supervisores().length}`, value: 'supervisor' },
      ...(this.fuera().length ? [{ label: `No comisionan · ${this.fuera().length}`, value: 'fuera' }] : []),
      ...(this.faltoDelPeriodo().length
        ? [{ label: `Lo que faltó · ${this.faltoDelPeriodo().length}`, value: 'falto' }] : []),
      ...(c.length ? [{ label: `Libro vs motor · ${c.length}`, value: 'contraste' }] : []),
      // `[RD.92]` Quién cobra, Bonos y Tabulador ya no van acá: no son de la quincena. Viven
      // en `vistas()`, el conmutador de arriba, donde no dependen de que haya corrida.
    ];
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
    const comisionan = this.rutasQueComisionan();
    return f.filas
      .filter((x) => x.period_no === p.period_no && x.cercania !== 'en_el_tope' && comisionan.has(x.route_code))
      .sort((a, b) => (a.escalon_falta ?? 9e9) - (b.escalon_falta ?? 9e9));
  });

  /** ⭐ El caso que la pantalla tiene que gritar: quien no cobró nada por quedarse corto. */
  readonly acantilado = computed<CommissionHeadroomRow | null>(() =>
    this.faltoDelPeriodo().find((x) => x.cercania === 'sin_cobrar_por_poco') ?? null);

  /** Lo que estuvo al alcance de la mano en esta quincena, en pesos. */
  readonly oportunidadDelPeriodo = computed(() => this.faltoDelPeriodo()
    .filter((x) => x.cercania === 'sin_cobrar_por_poco' || x.cercania === 'al_alcance')
    .reduce((s, x) => s + (x.oportunidad ?? 0), 0));

  readonly enElTopeDelPeriodo = computed(() => {
    const f = this.falto(); const p = this.sel();
    if (!f || !p) return 0;
    const comisionan = this.rutasQueComisionan();
    return f.filas.filter((x) => x.period_no === p.period_no && x.cercania === 'en_el_tope' && comisionan.has(x.route_code)).length;
  });

  etiquetaCercania(c: string): string {
    const M: Record<string, string> = {
      sin_cobrar_por_poco: 'No cobró por poco', sin_cobrar: 'No cobró',
      al_alcance: 'Al alcance', cerca: 'Cerca', lejos: 'Lejos', en_el_tope: 'En el tope',
    };
    return M[c] ?? c;
  }

  sevCercania(c: string): 'danger' | 'warn' | 'secondary' | 'success' {
    if (c === 'sin_cobrar_por_poco') return 'danger';
    if (c === 'al_alcance') return 'warn';
    if (c === 'en_el_tope') return 'success';
    return 'secondary';
  }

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

  etiquetaCausa(c: string | null): string {
    if (c === 'faltan_dias_en_la_fuente') return 'le faltan días a la fuente';
    if (c === 'cobertura_no_medida') return 'cobertura sin medir';
    if (c === 'sin_explicar') return 'sin explicar';
    return '';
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
   * `[RD.64]` La cifra del rail cae a `total_a_pagar` cuando el neto no se pudo calcular, y se
   * marca con subrayado punteado. ⛔ Se llamaba `esBruto` y NO es el bruto: `total_a_pagar` ya
   * trae restada la nomina de cada renglon. El bruto de verdad es comision + bonos.
   */
  esTrasNomina(p: CommissionBoardRow): boolean { return !!p.run_id && p.total_neto == null && p.total_a_pagar != null; }

  tipMonto(p: CommissionBoardRow): string {
    if (!p.run_id) return '';
    if (p.total_neto != null) return 'Neto a pagar';
    if (p.total_a_pagar != null) return 'BRUTO — el neto no se puede calcular sin la deduccion del supervisor';
    return '';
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

  /**
   * `[RD.64]` El bruto DE VERDAD: comision + bonos, antes de cualquier resta.
   *
   * ⛔ No sale de la corrida: `commission_runs` no guarda el bruto -- guarda `total_comision`
   * y `total_a_pagar`, que ya trae la nomina restada. Se suma de las lineas, que es donde
   * viven los bonos. Si la corrida no trae lineas cargadas devuelve la comision sola, que es
   * el piso defendible, nunca un cero.
   */
  brutoReal(r: CommissionRunDetail): number {
    const lineas = r.lines ?? [];
    if (!lineas.length) return Number(r.total_comision) || 0;
    // ⛔ SOLO las que pagan. Una ruta con `motivo_no_pago` tiene comision calculada pero no
    //    cobra, y sumarla inflaba el bruto. Verificado contra prod: con el filtro puesto,
    //    bruto - nomina == total_a_pagar AL CENTAVO en las dos corridas pagadas (86,257.26 -
    //    33,939.84 = 52,317.42). Sin el filtro no cuadraba por 13,939.84, y esa fue la primera
    //    version de este arreglo -- la aritmetica se comprueba antes de publicarla, que es
    //    justo lo que el defecto original no hizo.
    return lineas
      .filter((l) => !l.motivo_no_pago)
      .reduce((a, l) => a + (Number(l.comision) || 0) + (Number(l.bonos) || 0), 0);
  }

  kpis(r: CommissionRunDetail): MetricStripItem[] {
    const conDato = r.rutas_con_dato ?? 0;
    const sinDato = r.rutas_sin_dato ?? 0;
    const items: MetricStripItem[] = [
      { label: 'Subtotal', value: Number(r.total_subtotal), format: 'currency' },
      // [AUD-CM.8] La comisión y el bruto suman choferes Y supervisores: sin decirlo, la tira
      // ($73,863) no cuadraba con la tabla de Choferes ($59,090.22) y nada explicaba la diferencia.
      { label: 'Comisión', value: Number(r.total_comision), format: 'currency',
        sub: `choferes ${this.money(this.sumCh('comision'))} · supervisores ${this.money(this.supervisores().reduce((s, x) => s + x.comision, 0))}` },
      // ⛔⛔ `[RD.64]` Esta tira decia **BRUTO** sobre `total_a_pagar`, y `total_a_pagar` NO es el
      //    bruto: ya trae restada la nomina de cada renglon. Medido sobre una corrida pagada:
      //    comision 76,057.26 + bonos 10,200.00 = 86,257.26 de bruto REAL, menos 47,879.68 de
      //    nomina = 52,317.42, que era lo que se publicaba como 'Bruto'. Son ~36 mil pesos de
      //    diferencia, y en pantalla quedaba un BRUTO MENOR que la COMISION de al lado -- algo
      //    imposible, que o se lee como un bug o se cree.
      //    Ahora la tira dice lo que la cifra es y pone la resta a la vista (Q.2: explicar el
      //    numero, no solo mostrarlo). El bruto real se publica aparte, que es el que cuadra
      //    con la suma de las columnas Comision y Bonos de la tabla de abajo.
      { label: 'Bruto', value: this.brutoReal(r), format: 'currency',
        sub: 'comisión + bonos de choferes y supervisores' },
      { label: 'Tras nómina', value: Number(r.total_a_pagar), format: 'currency',
        sub: `menos ${this.money(this.brutoReal(r) - Number(r.total_a_pagar))} de nómina` },
      // ⛔ `Number(null)` es **0**, y asi esta tira publicaba "NETO $0" en rojo sobre una
      // quincena en la que de verdad se pagaron $42,761. Un neto que no se puede calcular se
      // DECLARA; dibujarlo en cero es peor que no mostrarlo, porque parece una cifra.
      r.total_neto == null
        ? {
          label: 'Neto', value: '—', tone: 'warn' as const,
          sub: 'sin medir: falta la deduccion por persona del supervisor',
        }
        : {
          // [AUD-CM.11] Sin tono: el naranja es del botón principal, no de una cifra.
          label: 'Neto', value: Number(r.total_neto), format: 'currency' as const,
          sub: `menos ${this.money(r.total_deduccion)} de deducciones`,
        },
      {
        // [AUD-CM.16] Sin verde: un conteo completo es lo normal, no un logro, y el verde
        // contradecía el «Pasa, con reservas» de arriba. Sólo se tiñe lo que falta.
        label: 'Cobertura', value: conDato, format: 'number',
        ...(sinDato ? { tone: 'warn' as const } : {}),
        // [AUD-CM.4] «fuera» cuenta la MISMA lista que la pestaña «No comisionan» (decía 8 con 11
        // renglones en la pestaña: rutas_fuera se congeló con la corrida y usa otra definición).
        sub: `con dato, de ${conDato + sinDato} que comisionan${this.fuera().length ? ` · otras ${this.fuera().length} no comisionan` : ''}`,
      },
    ];
    return items.filter((k) => !(k.label === 'Neto' && this.netoYaArriba()));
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
  vecinalesSinAlta(): number { return this.fuera().filter((l) => this.vecinalSinAlta(l)).length; }

  /** `[RD.C3.1]` El alta vive en Quién cobra: el botón lleva allá la ruta y la familia puestas. */

  diasCortos(l: CommissionLine): boolean {
    return l.dias_con_venta != null && l.dias_esperados != null && l.dias_con_venta < l.dias_esperados;
  }

  tipDias(l: CommissionLine): string {
    if (l.dias_con_venta == null) return 'Esta ruta no tuvo fuente en el periodo.';
    const esp = l.dias_esperados;
    if (esp == null) return `${l.dias_con_venta} día(s) con venta.`;
    if (l.dias_con_venta >= esp) return `${l.dias_con_venta} días, los mismos que sus hermanas de plaza.`;
    return `${l.dias_con_venta} días contra los ${esp} que trabajaron sus hermanas de plaza. `
      + 'Puede ser que el camión no salió, o que la fuente perdió el día: el motor no los distingue, '
      + 'porque la fuente es el único testigo de las dos cosas.';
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

  sev(p: CommissionBoardRow): 'success' | 'warn' | 'danger' | 'secondary' | 'info' {
    // Ámbar, no gris: cerró y nadie la calculó. Es lo único de este tablero que pide acción.
    if (p.estado_calculo === 'sin_calcular') return 'warn';
    if (p.status === 'pagado') return 'success';
    if (p.status === 'aprobado') return 'info';
    if (p.status === 'bloqueada') return 'danger';
    return 'secondary';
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

  etiquetaCosto(v: string): string {
    const M: Record<string, string> = {
      sin_costo: 'sin costo',
      solo_wincaja_reexpresado: 'costo inestable',
      estandar_kepler_hoy: 'costo estándar de hoy',
      una_fuente_embarque: 'costo de una fuente',
      una_fuente_erp: 'costo de una fuente',
      una_fuente: 'costo de una fuente',
    };
    return M[v] ?? v;
  }

  tipCosto(v: string): string {
    if (v === 'sin_costo') return 'No hay costo en la fuente para estos días: el markup no se puede medir y el bono del supervisor no paga.';
    if (v === 'solo_wincaja_reexpresado') return 'El único costo disponible es el que Wincaja re-expresa cada noche: el markup de un mes cerrado cambia solo.';
    if (v === 'estandar_kepler_hoy') return 'Cantidad vendida × costo estándar de Kepler, el de HOY y no el del día de la venta. Contra el libro de Comercial difiere 1–2 % por quincena.';
    return 'El markup descansa en una sola fuente de costo, sin un segundo testigo que lo arbitre.';
  }

  tipMarkup(l: CommissionLine): string {
    const p: string[] = ['Markup sobre costo = (subtotal / costo − 1) × 100. NO es margen sobre venta.'];
    if (l.margen_sobre_venta_pct != null) p.push(`Margen sobre venta: ${this.pct(l.margen_sobre_venta_pct)}%`);
    if (l.cogs_ruta != null) p.push(`Costo del embarque: ${this.money(l.cogs_ruta)}`);
    if (l.cogs_erp != null) p.push(`Costo del ERP (c62): ${this.money(l.cogs_erp)}`);
    return p.join(' · ');
  }

  bonosTip(l: CommissionLine): string {
    if (!l.bonos_detalle?.length) return '';
    return l.bonos_detalle.map((b) => `${b.nombre}: ${this.money(b.monto)} (${b.metrica} > ${b.umbral})`).join(' · ');
  }

}
