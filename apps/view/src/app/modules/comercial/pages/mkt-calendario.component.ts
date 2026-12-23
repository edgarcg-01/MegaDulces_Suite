import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, OnInit, computed, inject, signal } from '@angular/core';
import { Location } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { InputTextModule } from 'primeng/inputtext';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import type { TemporadaResumen } from '@megadulces/contracts';
import { filtrarPorBusqueda } from '@megadulces/ui-web';

import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { todayMx } from '../../../core/utils/mx-date';
import { MetricStripComponent, MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { motivoHttp, type ErrorHttpLike } from '../../almacen/shared/http-motivo';
import { TemporadasService } from '../../compras/temporadas.service';
import { PromoAgreementsService, AcuerdoResumen, CampanaOpcion } from '../promo-agreements.service';
import {
  ETIQUETA_MUEVE_CORTA,
  ETIQUETA_ORIGEN,
  acuerdosPorCampana,
  campanasComoTemporadas,
  campanasDelMes,
  campanasSinFechas,
  esClaveDeCampana,
  servidorMandaClasificacion,
  sinClasificar,
} from '../mkt-clasificacion';
import { ETIQUETA_ETAPA, TONO_ETAPA, type PestanaBandeja } from '../mkt-acuerdos-ciclo';
import {
  armarSemanas,
  cuentasDelMes,
  primerDia,
  ultimoDia,
  diaLargo,
  esDia,
  fechaCorta,
  filasDe,
  franjasDeSemana,
  mesDe,
  mesVecino,
  nombreMes,
  semanasDelMes,
  sumarDias,
  temporadasDelMes,
  vigenciaDelCalendario,
  vistaAParam,
  vistaDe,
  type CifraCalendario,
  type DiaCalendario,
  type FranjaSemana,
  type Mes,
  type VistaTabla,
} from '../mkt-calendario';

/**
 * La pestaña de la bandeja de Acuerdos que cuenta EXACTAMENTE lo mismo que la vista. Sólo las de «de cualquier mes»:
 * «corren», «arrancan» y las canceladas son del mes, y la bandeja cuenta todo, así que llevar ahí sería otro universo.
 */
const PESTANA_DE: Partial<Record<CifraCalendario | 'canceladas' | 'sinfin' | 'sinclasificar', PestanaBandeja>> = {
  borradores: 'borradores',
  esperando: 'esperando',
};

const DIAS_CABECERA = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
/** Eventos que caben en un día de escritorio; el resto va como «+N arrancan», «+N terminan». */
const EVENTOS_POR_DIA = 2;
const ATAJOS = 'ArrowLeft ArrowRight ArrowUp ArrowDown Home End PageUp PageDown';

interface EventoDia { tipo: 'arranca' | 'termina'; acuerdo: AcuerdoResumen }
interface EventosDia { visibles: EventoDia[]; masArrancan: number; masTerminan: number }

/**
 * `[PAM.1.5]` R1.1 — **Calendario de Mercadotecnia: el mes.** Tipo `tablero`.
 *
 * ── Qué contesta ─────────────────────────────────────────────────────────────────────────────
 * «¿Cómo vamos este mes y dónde meto la mano?». Cuatro cifras (corren, arrancan, borradores y
 * esperando al proveedor), el mes de lunes a domingo sobre las temporadas de Compras, y la tabla de
 * lo que se eligió: una cifra o un día. Cada acuerdo abre su expediente; lo pendiente se resuelve en
 * la bandeja de Acuerdos, no aquí. Ficha: `FASE_PAM_PLAN_ANUAL_MERCADOTECNIA.md` §R1.1.
 *
 * ── Lo que NO está, y se dice ────────────────────────────────────────────────────────────────
 * Montos (su base se declara en R4); TOP, folleto y plan del proveedor (R1.3 y R1.4). `[PAM.1.1]` R1.2 suma las
 * campañas de Presupuesto (franja si tienen fechas; en su renglón con «Nuevo acuerdo»), el lugar de cada acuerdo en
 * el plan del año en la tabla, y los acuerdos sin clasificar, contados y a un clic.
 * Un «hasta agotar» abierto se dibuja hasta hoy: lo que sigue no se sabe y se declara aparte.
 *
 * ── Datos ────────────────────────────────────────────────────────────────────────────────────
 * Las dos lecturas que ya existen: Acuerdos (con su alcance; a quien tiene GESTIONAR le llega el
 * monto, pero aquí no se pinta) y Temporadas de Compras. La lista de Acuerdos trae además el día de
 * cierre (`closed_on`), que es el fin de un «hasta agotar». Si las temporadas fallan, el calendario se
 * ve sin ellas y lo dice; los acuerdos no esperan. Deuda con nombre: la lectura trae todos los
 * acuerdos y aquí se recorta el mes (ver la ficha).
 */
@Component({
  selector: 'app-mkt-calendario',
  standalone: true,
  imports: [
    FormsModule, RouterLink, ButtonModule, IconFieldModule, InputIconModule, InputTextModule, TableModule, TagModule,
    MetricStripComponent, LoadStateComponent, FreshnessPillComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="surf-page in">
      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <h1>Calendario de Mercadotecnia</h1>
          <p class="surf-page-sub">Qué corre, qué arranca y qué espera</p>
        </div>
        <div class="cal-head-actions">
          <app-freshness-pill measures="fetch" [since]="cargadoAt()" [staleAfterSec]="900" />
        </div>
      </header>

      <nav class="cal-mes" aria-label="Cambiar de mes">
        <button pButton type="button" [text]="true" severity="secondary"
                [attr.aria-label]="'Ir a ' + nombreDe(mesAnterior())" (click)="irAMes(mesAnterior())">
          <span class="p-button-icon pi pi-chevron-left" aria-hidden="true"></span>
        </button>
        <h2 class="cal-mes-nombre" aria-live="polite">{{ nombreDe(mes()) }}</h2>
        <button pButton type="button" [text]="true" severity="secondary"
                [attr.aria-label]="'Ir a ' + nombreDe(mesSiguiente())" (click)="irAMes(mesSiguiente())">
          <span class="p-button-icon pi pi-chevron-right" aria-hidden="true"></span>
        </button>
        @if (mes() !== mesDeHoy) {
          <button pButton type="button" [outlined]="true" severity="secondary" size="small" (click)="irAMes(mesDeHoy)">Este mes</button>
        }
      </nav>

      <app-load-state [loading]="cargando() && !cargado()" [error]="errorCarga()" [isEmpty]="false"
                      errorTitle="No se pudieron cargar los acuerdos" (retry)="recargar()">
        <app-metric-strip [items]="kpis()" [selected]="cifraElegida()" (drill)="elegirCifra($any($event))"
                          ariaLabel="Cifras del mes" />

        @if (errorTemporadas(); as e) {
          <p class="cal-aviso" role="status">
            <i class="pi pi-info-circle" aria-hidden="true"></i>
            <strong>Sin temporadas de Compras.</strong>
            <span>{{ e }}</span>
            <button pButton type="button" [text]="true" severity="secondary" size="small" (click)="cargarTemporadas()">Reintentar</button>
          </p>
        }
        @if (errorCampanas(); as e) {
          <p class="cal-aviso" role="status">
            <i class="pi pi-info-circle" aria-hidden="true"></i>
            <strong>Sin campañas de Presupuesto.</strong>
            <span>{{ e }}</span>
            <button pButton type="button" [text]="true" severity="secondary" size="small" (click)="cargarCampanas()">Reintentar</button>
          </p>
        }

        <p class="cal-unidad">Cada número es cuántos acuerdos corren ese día; el punto, que alguno arranca.</p>
        <section class="cal" aria-label="Días del mes">
          <div class="cal-cabecera" aria-hidden="true">
            @for (d of diasCabecera; track d) { <span>{{ d }}</span> }
          </div>
          @for (semana of semanas(); track semana[0].fecha; let w = $index) {
            <div class="cal-semana">
              @for (f of franjas()[w]; track f.clave) {
                <span class="cal-franja" aria-hidden="true"
                      [class.cal-franja--campana]="esCampana(f.clave)"
                      [class.cal-franja--propuesta]="!f.confirmada"
                      [class.cal-franja--antes]="f.vieneDeAntes" [class.cal-franja--despues]="f.sigueDespues"
                      [style.grid-column]="f.colDesde + ' / ' + (f.colHasta + 1)" [style.grid-row]="f.carril + 1"
                      [style.--tono]="tonoDe(f.clave)" [title]="tituloFranja(f)">
                  @if (esCampana(f.clave)) { <span class="cal-franja-tipo">Campaña · </span> }{{ f.nombre }}@if (!f.confirmada) { <em> · propuesta</em> }
                </span>
              }
              @for (d of semana; track d.fecha) {
                @let ev = eventosDe(d);
                <button type="button" class="cal-dia" [attr.data-dia]="d.fecha"
                        [style.grid-row]="carrilesDe(w) + 1"
                        [class.cal-dia--fuera]="!d.delMes" [class.cal-dia--hoy]="d.esHoy"
                        [class.cal-dia--elegido]="d.fecha === diaElegido()"
                        [attr.tabindex]="d.fecha === diaConFoco() ? 0 : -1"
                        [attr.aria-pressed]="d.fecha === diaElegido()"
                        [attr.aria-label]="etiquetaDia(d)" [attr.aria-keyshortcuts]="atajos"
                        (click)="elegirDia(d.fecha, $event)" (keydown)="moverFoco($event, d.fecha)">
                  <span class="cal-num">{{ numeroDe(d.fecha) }}@if (d.esHoy) { <span class="cal-hoy">hoy</span> }</span>
                  @if (d.corren.length) {
                    <span class="cal-cuenta">
                      <span class="cal-cuenta-n">{{ d.corren.length }}</span><span class="cal-cuenta-palabra"> {{ d.corren.length === 1 ? 'corre' : 'corren' }}</span>
                      @if (d.arrancan.length) { <span class="cal-punto" aria-hidden="true"></span> }
                    </span>
                    @for (e of ev.visibles; track e.acuerdo.id + e.tipo) {
                      <span class="cal-ev" [class.cal-ev--termina]="e.tipo === 'termina'">
                        <span class="cal-ev-verbo">{{ e.tipo === 'arranca' ? 'Arranca' : 'Termina' }}</span> {{ e.acuerdo.proveedor }}
                      </span>
                    }
                    @if (ev.masArrancan) { <span class="cal-ev cal-ev--mas">+{{ ev.masArrancan }} {{ ev.masArrancan === 1 ? 'arranca' : 'arrancan' }}</span> }
                    @if (ev.masTerminan) { <span class="cal-ev cal-ev--mas">+{{ ev.masTerminan }} {{ ev.masTerminan === 1 ? 'termina' : 'terminan' }}</span> }
                  }
                </button>
              }
            </div>
          }
        </section>
        <p class="cal-atajos">Teclado: flechas para moverte entre días, Inicio y Fin para la semana, RePág y AvPág para el mes, Enter para elegir.</p>

        @if (cuentas().sinfin; as n) {
          <p class="cal-nota">
            <i class="pi pi-info-circle" aria-hidden="true"></i>
            <span>{{ n }} {{ n === 1 ? 'acuerdo «hasta agotar» sigue abierto' : 'acuerdos «hasta agotar» siguen abiertos' }}: se dibujan hasta hoy, porque no se sabe cuándo terminan.</span>
            <button pButton type="button" [text]="true" severity="secondary" size="small" (click)="elegirVista('sinfin')">Ver cuáles</button>
          </p>
        }
        @if (nSinClasificar(); as n) {
          <p class="cal-nota cal-nota--plan">
            <i class="pi pi-info-circle" aria-hidden="true"></i>
            <span>{{ n }} {{ n === 1 ? 'acuerdo no dice' : 'acuerdos no dicen' }} de dónde nace ni qué activación es (de cualquier mes): se clasifican desde su expediente.</span>
            <button pButton type="button" [text]="true" severity="secondary" size="small" (click)="elegirVista('sinclasificar')">Ver cuáles</button>
          </p>
        }

        @if (campanasDelRenglon().length) {
          <section class="cal-campanas" aria-labelledby="cal-campanas-titulo">
            <h3 id="cal-campanas-titulo" class="cal-campanas-titulo">Campañas de Presupuesto</h3>
            <ul class="cal-campanas-lista">
              @for (c of campanasDelRenglon(); track c.id) {
                <li class="cal-campana">
                  <span class="cal-campana-nombre">{{ c.name }}</span>
                  <span class="cal-campana-meta">
                    @if (c.start_date && c.end_date) { {{ fecha(c.start_date) }} → {{ fecha(c.end_date) }} } @else { sin fechas: no se dibuja en el mes }
                    · {{ acuerdosDe(c) }} {{ acuerdosDe(c) === 1 ? 'acuerdo' : 'acuerdos' }}
                  </span>
                  @if (gestiona() && admiteAcuerdo(c)) {
                    <a pButton [text]="true" severity="secondary" size="small" routerLink="/mkt/acuerdos/nueva"
                       [queryParams]="parametrosNuevo(c)" [attr.aria-label]="'Nuevo acuerdo en la campaña ' + c.name">
                      <span class="p-button-icon p-button-icon-left pi pi-plus" aria-hidden="true"></span>
                      <span class="p-button-label">Nuevo acuerdo</span>
                    </a>
                  }
                </li>
              }
            </ul>
          </section>
        }

        @if (leyenda().length) {
          <div class="cal-leyenda">
            <span class="cal-leyenda-titulo">Temporadas de Compras (ventana de venta al mayoreo):</span>
            @for (t of leyenda(); track t.clave) {
              <span class="cal-leyenda-item" [class.cal-leyenda-item--propuesta]="!t.confirmada" [style.--tono]="tonoDe(t.clave)">
                <span class="cal-muestra" aria-hidden="true"></span>
                {{ t.nombre }} · {{ fecha(t.desde) }} → {{ fecha(t.hasta) }}@if (!t.confirmada) { · propuesta, sin confirmar }
              </span>
            }
          </div>
        }

        <section class="cal-tabla" aria-labelledby="cal-tabla-titulo">
          <div class="cal-tabla-head">
            <h3 id="cal-tabla-titulo" aria-live="polite">
              {{ tituloTabla() }}
              <span class="cal-n">{{ filasVisibles().length }}@if (busqueda().trim()) { de {{ filas().length }} }</span>
            </h3>
            <div class="cal-tabla-acciones">
              @if (filas().length > 8) {
                <p-iconfield>
                  <p-inputicon><i class="pi pi-search" aria-hidden="true"></i></p-inputicon>
                  <input pInputText type="search" class="cal-q" autocomplete="off" enterkeyhint="search"
                         aria-label="Buscar por folio o proveedor" placeholder="Folio o proveedor"
                         [ngModel]="busqueda()" (ngModelChange)="buscar($event)" />
                </p-iconfield>
              }
              @if (pestanaBandeja(); as p) {
                <a pButton [text]="true" severity="secondary" size="small" routerLink="/mkt/acuerdos" [queryParams]="{ pestana: p }">
                  <span class="p-button-label">Abrir en Acuerdos</span>
                  <span class="p-button-icon p-button-icon-right pi pi-arrow-right" aria-hidden="true"></span>
                </a>
              }
              @if (gestiona() && diaElegido(); as dia) {
                <a pButton [outlined]="true" size="small" routerLink="/mkt/acuerdos/nueva" [queryParams]="{ desde: dia }"
                   [attr.aria-label]="'Nuevo acuerdo que arranque el ' + diaLargoDe(dia)">
                  <span class="p-button-icon p-button-icon-left pi pi-plus" aria-hidden="true"></span>
                  <span class="p-button-label">Nuevo acuerdo</span>
                </a>
              }
            </div>
          </div>

          <app-load-state [loading]="false" [error]="null" [isEmpty]="!filasVisibles().length"
                          [emptyTitle]="vacioTitulo()" [emptyHint]="vacioPista()" emptyIcon="pi-calendar">
            <div class="dt-scope">
              <!-- Sin sortField: el orden de entrada es el de filasDe (por arranque; «esperando», lo más viejo arriba). -->
              <p-table [value]="filasVisibles()" class="dt-stack" styleClass="p-datatable-sm surf-table" [rowHover]="true"
                       [paginator]="filasVisibles().length > 25" [rows]="25">
                <ng-template #header>
                  <tr>
                    <th scope="col" pSortableColumn="folio">Folio <p-sort-icon field="folio" /></th>
                    <th scope="col" pSortableColumn="proveedor">Proveedor <p-sort-icon field="proveedor" /></th>
                    <th scope="col" pSortableColumn="vigencia_desde">Vigencia <p-sort-icon field="vigencia_desde" /></th>
                    <th scope="col" pSortableColumn="clasificacion.activity.label">Activación <p-sort-icon field="clasificacion.activity.label" /></th>
                    <th scope="col" class="cal-th-nw" pSortableColumn="clasificacion.moves">Mueve <p-sort-icon field="clasificacion.moves" /></th>
                    <th scope="col" class="cal-th-nw" pSortableColumn="clasificacion.origin">Nace de <p-sort-icon field="clasificacion.origin" /></th>
                    @if (vista() === 'esperando') {
                      <th scope="col" class="cal-num-col" pSortableColumn="dias_esperando">Días esperando <p-sort-icon field="dias_esperando" /></th>
                    }
                    <th scope="col" class="cal-num-col" pSortableColumn="canales_con_evidencia">Plazas con evidencia <p-sort-icon field="canales_con_evidencia" /></th>
                    <th scope="col" pSortableColumn="etapa">Etapa hoy <p-sort-icon field="etapa" /></th>
                  </tr>
                </ng-template>
                <ng-template #body let-a>
                  <tr class="cal-fila" tabindex="0" (click)="abrir(a)" (keydown.enter)="abrir(a)"
                      [attr.aria-label]="'Abrir ' + (a.folio || 'borrador') + ' de ' + a.proveedor">
                    <td class="cal-mono" data-label="Folio" role="cell">
                      @if (a.folio) { {{ a.folio }} } @else { <span class="cal-sin-dato">Sin folio</span> }
                    </td>
                    <td class="cal-prov" data-label="Proveedor" role="cell">{{ a.proveedor }}</td>
                    <td class="cal-vig" data-label="Vigencia" role="cell">{{ vigencia(a) }}</td>
                    @if (a.clasificacion; as c) {
                      <td data-label="Activación" role="cell">{{ c.activity.label || 'Sin dato' }}</td>
                      <td data-label="Mueve" role="cell">{{ mueveCorto(c.moves) }}</td>
                      <td data-label="Nace de" role="cell"><span class="cal-nace">{{ naceDe(c.origin) }}@if (c.campaign?.name) { <small class="cal-sub">{{ c.campaign?.name }}</small> }</span></td>
                    } @else {
                      <td data-label="Activación" role="cell">
                        <span class="cal-sin-dato">{{ a.clasificacion === null ? 'Sin clasificar' : 'Sin dato' }}</span>
                      </td>
                      <td data-label="Mueve" role="cell"><span class="cal-sin-dato">—</span></td>
                      <td data-label="Nace de" role="cell"><span class="cal-sin-dato">—</span></td>
                    }
                    @if (vista() === 'esperando') {
                      <td class="cal-num-col" data-label="Días esperando" role="cell">
                        @if (a.dias_esperando === null || a.dias_esperando === undefined) { <span class="cal-sin-dato">sin dato</span> }
                        @else { {{ a.dias_esperando }} {{ a.dias_esperando === 1 ? 'día' : 'días' }} }
                      </td>
                    }
                    <td class="cal-num-col" data-label="Plazas con evidencia" role="cell">
                      @if (a.canales_total) { {{ a.canales_con_evidencia }} / {{ a.canales_total }} }
                      @else { <span class="cal-sin-dato">sin canales</span> }
                    </td>
                    <td data-label="Etapa hoy" role="cell"><p-tag [value]="etiqueta(a)" [severity]="tono(a)"></p-tag></td>
                  </tr>
                </ng-template>
                <ng-template #footer>
                  <tr class="cal-total">
                    <td data-label="En la lista" [attr.colspan]="vista() === 'esperando' ? 9 : 8">{{ filasVisibles().length }} {{ filasVisibles().length === 1 ? 'acuerdo' : 'acuerdos' }}</td>
                  </tr>
                </ng-template>
              </p-table>
            </div>
          </app-load-state>

          @if (vista() !== 'canceladas' && cuentas().canceladas) {
            <button pButton type="button" [text]="true" severity="secondary" size="small" class="cal-canceladas" (click)="elegirVista('canceladas')">Ver canceladas ({{ cuentas().canceladas }})</button>
          }
        </section>
      </app-load-state>
    </div>
  `,
  styles: [`
    :host { display: block; container: cal / inline-size; }
    .cal-head-actions { display: flex; align-items: center; gap: var(--sp-2); flex-wrap: wrap; }
    .cal-mes { display: flex; align-items: center; gap: var(--sp-1); margin: var(--sp-2) 0 var(--sp-3); }
    .cal-mes-nombre { margin: 0 var(--sp-2); font-size: var(--fs-lg); font-weight: 700; color: var(--fg-1); min-width: 11rem; text-align: center; }
    app-metric-strip { display: block; margin: 0 0 var(--sp-4); }
    .cal-aviso { display: flex; align-items: center; gap: var(--sp-2); flex-wrap: wrap; margin: 0 0 var(--sp-3); padding: var(--sp-2) var(--sp-3);
      border: 1px solid var(--border-color); border-radius: var(--r-md); font-size: var(--fs-sm); color: var(--fg-2); }

    /* El mes: una rejilla de 7 por semana. Arriba de cada semana, las franjas de temporada por carril; abajo, los días. */
    .cal { border: 1px solid var(--border-color); border-radius: var(--r-lg); overflow: hidden; }
    .cal-cabecera, .cal-semana { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); }
    .cal-cabecera { border-bottom: 1px solid var(--border-color); }
    .cal-cabecera span { padding: var(--sp-1) var(--sp-2); font-size: var(--fs-xs); font-weight: 600; color: var(--fg-3); }
    .cal-semana { grid-auto-rows: auto; row-gap: 2px; padding-top: 2px; border-bottom: 1px solid var(--border-color); }
    .cal-semana:last-child { border-bottom: 0; }
    /* El nombre nunca se corta con «…»: si no cabe en la franja, baja a un segundo renglón. */
    .cal-franja { margin: 0 2px; padding: 0 var(--sp-2); font-size: var(--fs-xs); line-height: 1.4; color: var(--fg-1);
      overflow-wrap: anywhere; border-radius: var(--r-sm);
      background: color-mix(in srgb, var(--tono) 18%, transparent); border-left: 3px solid var(--tono); }
    .cal-franja--antes { border-left-width: 0; border-top-left-radius: 0; border-bottom-left-radius: 0; margin-left: 0; }
    .cal-franja--despues { border-top-right-radius: 0; border-bottom-right-radius: 0; margin-right: 0; }
    /* Propuesta: sin relleno y con borde punteado que contrasta en los dos temas; el tono sólo en la orilla. */
    .cal-franja--propuesta { background: transparent; border: 1px dashed var(--fg-2); border-left: 3px solid var(--tono); }
    .cal-franja--propuesta.cal-franja--antes { border-left: 1px dashed var(--fg-2); }
    .cal-franja em { font-style: italic; color: var(--fg-2); }
    /* [PAM.1.1] La campaña: sin relleno, borde fino de texto y su palabra delante; el color no la distingue sola. */
    .cal-franja--campana { background: transparent; border: 1px solid var(--fg-2); border-left: 3px solid var(--fg-1); }
    .cal-franja--campana.cal-franja--antes { border-left: 1px solid var(--fg-2); }
    .cal-franja-tipo { color: var(--fg-2); }
    th.cal-th-nw { white-space: nowrap; }
    .cal-nace { display: inline-block; }
    .cal-campanas { margin: var(--sp-3) 0 0; display: grid; gap: var(--sp-1); }
    .cal-campanas-titulo { margin: 0; font-size: var(--fs-sm); font-weight: 600; color: var(--fg-1); }
    .cal-campanas-lista { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--sp-1); }
    .cal-campana { display: flex; flex-wrap: wrap; align-items: center; gap: 0 var(--sp-2); font-size: var(--fs-sm); }
    .cal-campana-nombre { font-weight: 600; color: var(--fg-1); }
    .cal-campana-meta { color: var(--fg-2); font-variant-numeric: tabular-nums; }
    .cal-sub { display: block; font-size: var(--fs-xs); color: var(--fg-2); }
    .cal-dia { display: flex; flex-direction: column; align-items: stretch; gap: 2px; min-height: 6.5rem; min-width: 0;
      padding: var(--sp-1) var(--sp-2) var(--sp-2); text-align: left; font: inherit; color: var(--fg-1);
      background: transparent; border: 0; border-right: 1px solid var(--border-color); cursor: pointer; }
    .cal-dia:last-child { border-right: 0; }
    .cal-dia:hover { background: var(--overlay-hover); }
    .cal-dia:focus-visible { outline: 2px solid var(--focus-ring, var(--action)); outline-offset: -2px; }
    /* El día de otro mes sólo atenúa su número: lo que corre en él se lee igual (contraste completo). */
    .cal-dia--fuera .cal-num { color: var(--fg-3); }
    /* El elegido, con el color del texto: --action queda para la acción principal. */
    .cal-dia--elegido { background: var(--overlay-selected); box-shadow: inset 0 0 0 2px var(--fg-1); }
    .cal-num { font-size: var(--fs-sm); font-weight: 600; font-variant-numeric: tabular-nums; }
    .cal-hoy { margin-left: var(--sp-1); padding: 0 var(--sp-1); font-size: var(--fs-xs); font-weight: 600; color: var(--fg-2);
      border: 1px solid var(--border-color); border-radius: var(--r-sm); }
    .cal-dia--hoy .cal-num { font-weight: 800; }
    .cal-cuenta { font-size: var(--fs-xs); color: var(--fg-2); font-variant-numeric: tabular-nums; }
    .cal-punto { display: none; }
    .cal-ev { display: block; font-size: var(--fs-xs); line-height: 1.3; color: var(--fg-1); overflow-wrap: anywhere; }
    .cal-ev-verbo { color: var(--fg-2); }
    .cal-ev--termina { color: var(--fg-2); }
    .cal-ev--mas { color: var(--fg-2); }
    .cal-unidad { display: none; margin: 0 0 var(--sp-2); font-size: var(--fs-xs); color: var(--fg-2); }
    .cal-atajos { margin: var(--sp-1) 0 0; font-size: var(--fs-xs); color: var(--fg-3); }
    .cal-nota { display: flex; align-items: center; gap: var(--sp-2); flex-wrap: wrap; margin: var(--sp-2) 0 0; font-size: var(--fs-sm); color: var(--fg-2); }

    .cal-leyenda { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-1) var(--sp-4); margin: var(--sp-2) 0 var(--sp-5); font-size: var(--fs-xs); color: var(--fg-2); }
    .cal-leyenda-titulo { color: var(--fg-3); }
    .cal-leyenda-item { display: inline-flex; align-items: center; gap: var(--sp-1); font-variant-numeric: tabular-nums; }
    .cal-muestra { width: .75rem; height: .75rem; border-radius: var(--r-sm); background: color-mix(in srgb, var(--tono) 18%, transparent); border-left: 3px solid var(--tono); }
    .cal-leyenda-item--propuesta .cal-muestra { background: transparent; border: 1px dashed var(--tono); }

    .cal-tabla-head { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-2) var(--sp-3); flex-wrap: wrap; margin: 0 0 var(--sp-2); }
    .cal-tabla-head h3 { margin: 0; font-size: var(--fs-h3); font-weight: 700; color: var(--fg-1); }
    .cal-n { margin-left: var(--sp-2); font-weight: 400; color: var(--fg-3); font-variant-numeric: tabular-nums; }
    .cal-tabla-acciones { display: flex; align-items: center; gap: var(--sp-2); flex-wrap: wrap; }
    .cal-q { width: 14rem; }
    .cal-mono { font-family: var(--font-mono); white-space: nowrap; }
    .cal-prov { font-weight: 600; }
    .cal-vig { white-space: nowrap; font-variant-numeric: tabular-nums; }
    .cal-num-col { text-align: right; font-variant-numeric: tabular-nums; }
    .cal-sin-dato { color: var(--fg-3); font-style: italic; }
    .cal-fila { cursor: pointer; }
    .cal-fila:focus-visible { outline: 2px solid var(--action); outline-offset: -2px; }
    .cal-canceladas { margin-top: var(--sp-2); }
    /* El renglón de total: separado por su borde, no por color (contrato de tabla T.2). */
    /* Sin ::ng-deep: el renglón está en esta plantilla y lleva el atributo del componente. */
    tr.cal-total > td { border-top: 2px solid var(--border-color); font-variant-numeric: tabular-nums; font-weight: 600; }
    /* Al apilar (34rem) dense-table.css esconde el pie, y aquí se queda así: el número ya va en el título de la tabla. */

    /* En celular el día se queda con su número y cuántos corren; el detalle sale en la tabla al tocarlo. */
    @container cal (max-width: 40rem) {
      .cal-mes-nombre { min-width: 0; font-size: var(--fs-body); }
      .cal-cabecera span { padding: var(--sp-1); text-align: center; }
      .cal-dia { min-height: 3.25rem; padding: var(--sp-1); align-items: center; text-align: center; }
      .cal-ev { display: none; }
      .cal-hoy { display: none; }
      /* Sólo el número, en pastilla para que no se lea como fecha, y su unidad escrita arriba del mes; el día
         completo va en su nombre y en la tabla. El punto dice que algo arranca ese día. */
      .cal-cuenta-palabra { display: none; }
      .cal-cuenta-n { display: inline-block; min-width: 1.25rem; padding: 0 var(--sp-1); border: 1px solid var(--border-color); border-radius: var(--r-sm); }
      .cal-punto { display: block; width: .375rem; height: .375rem; margin: 2px auto 0; border-radius: 50%; background: var(--fg-1); }
      .cal-unidad { display: block; }
      .cal-atajos { display: none; }
      .cal-franja { padding: 0 var(--sp-1); }
      .cal-q { width: 100%; }
      .cal-tabla-acciones { width: 100%; }
    }
    /* Con el dedo no hay teclado que anunciar. */
    @media (pointer: coarse) { .cal-atajos { display: none; } }
  `],
})
export class MktCalendarioComponent implements OnInit {
  private readonly acuerdosSvc = inject(PromoAgreementsService);
  private readonly temporadasSvc = inject(TemporadasService);
  private readonly perms = inject(PermissionsService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly diasCabecera = DIAS_CABECERA;
  readonly atajos = ATAJOS;
  readonly hoy = todayMx();
  readonly mesDeHoy: Mes = this.hoy.slice(0, 7);

  readonly gestiona = computed(() => this.perms.has(Permission.MKT_AGREEMENTS_GESTIONAR));

  // ── Lo que pide la dirección ──────────────────────────────────────────────
  readonly mes = signal<Mes>(this.mesDeHoy);
  readonly vista = signal<VistaTabla>('corren');
  readonly busqueda = signal('');
  /** El día que recibe el foco con Tab (foco itinerante): el elegido, o hoy, o el 1 del mes. */
  private readonly foco = signal<string | null>(null);

  // ── Estado ────────────────────────────────────────────────────────────────
  readonly acuerdos = signal<AcuerdoResumen[]>([]);
  readonly cargando = signal(false);
  readonly cargado = signal(false);
  readonly errorCarga = signal<string | null>(null);
  /** Hora del navegador en que se pidió la lista: «cargado hace N», no la edad del dato. */
  readonly cargadoAt = signal<Date | null>(null);
  readonly temporadas = signal<readonly TemporadaResumen[]>([]);
  readonly errorTemporadas = signal<string | null>(null);
  /** `[PAM.1.1]` Las campañas que publica Presupuesto. Si fallan, el mes se ve sin ellas y lo dice. */
  readonly campanas = signal<readonly CampanaOpcion[]>([]);
  readonly errorCampanas = signal<string | null>(null);

  ngOnInit(): void {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((p) => {
      const mes = mesDe(p.get('mes'), this.hoy);
      let vista = vistaDe(p.get('ver'));
      // Un día que no es del mes pedido no se muestra en su tabla: se cae a «corren».
      if (typeof vista === 'object' && !vista.dia.startsWith(mes)) vista = 'corren';
      this.mes.set(mes);
      this.vista.set(vista);
      this.busqueda.set(p.get('q') ?? '');
    });
    this.recargar();
    this.cargarTemporadas();
    this.cargarCampanas();
  }

  recargar(): void {
    this.cargando.set(true);
    this.errorCarga.set(null);
    this.acuerdosSvc.listar().subscribe({
      next: (r) => { this.acuerdos.set(r); this.cargadoAt.set(new Date()); this.cargando.set(false); this.cargado.set(true); },
      error: (e) => { this.cargando.set(false); this.errorCarga.set(motivoHttp(e, 'cargar los acuerdos')); },
    });
  }

  cargarTemporadas(): void {
    this.errorTemporadas.set(null);
    this.temporadasSvc.calendario().subscribe({
      next: (r) => this.temporadas.set(r?.temporadas ?? []),
      error: (e) => this.errorTemporadas.set(motivoHttp(e, 'cargar las temporadas de Compras')),
    });
  }

  cargarCampanas(): void {
    this.errorCampanas.set(null);
    try {
      this.acuerdosSvc.catalogos().subscribe({
        next: (c) => this.campanas.set(c?.campaigns ?? []),
        error: (e) => this.errorCampanas.set(motivoHttp(e, 'cargar las campañas de Presupuesto')),
      });
    } catch (e) {
      // Si pedirlas truena antes de salir, el calendario sigue con los acuerdos y lo declara.
      this.errorCampanas.set(motivoHttp(e as ErrorHttpLike, 'cargar las campañas de Presupuesto'));
    }
  }

  // ── El mes ────────────────────────────────────────────────────────────────
  readonly mesAnterior = computed(() => mesVecino(this.mes(), -1));
  readonly mesSiguiente = computed(() => mesVecino(this.mes(), 1));
  readonly semanas = computed<DiaCalendario[][]>(() => armarSemanas(this.acuerdos(), this.mes(), this.hoy));
  readonly franjas = computed<FranjaSemana[][]>(() =>
    semanasDelMes(this.mes()).map((semana) => franjasDeSemana(this.franjeables(), semana)),
  );
  /** Temporadas y campañas con fechas, en los mismos carriles para que no se enciman. */
  private readonly franjeables = computed(() => [...this.temporadas(), ...campanasComoTemporadas(this.campanas())]);
  /** Las campañas del mes que se ve y, después, las vivas sin fechas (no se dibujan; se nombran). */
  readonly campanasDelRenglon = computed(() => [
    ...campanasDelMes(this.campanas(), primerDia(this.mes()), ultimoDia(this.mes())),
    ...campanasSinFechas(this.campanas()),
  ]);
  private readonly cuentaPorCampana = computed(() => acuerdosPorCampana(this.acuerdos()));
  /** `[PAM.1.1]` Cuántos no dicen su lugar en el plan. Con una lista de un servidor anterior, no se cuenta. */
  readonly nSinClasificar = computed(() => (servidorMandaClasificacion(this.acuerdos()) ? sinClasificar(this.acuerdos()).length : 0));
  readonly leyenda = computed(() => temporadasDelMes(this.temporadas(), this.mes()));
  readonly diaElegido = computed(() => { const v = this.vista(); return typeof v === 'object' ? v.dia : null; });
  readonly diaConFoco = computed(() => {
    const mes = this.mes();
    const f = this.foco();
    if (f && f.startsWith(mes)) return f;
    const elegido = this.diaElegido();
    if (elegido) return elegido;
    return this.hoy.startsWith(mes) ? this.hoy : `${mes}-01`;
  });

  carrilesDe(semana: number): number {
    return this.franjas()[semana]?.reduce((m, f) => Math.max(m, f.carril + 1), 0) ?? 0;
  }

  irAMes(mes: Mes): void {
    this.mes.set(mes);
    if (typeof this.vista() === 'object') this.vista.set('corren');
    this.foco.set(null);
    this.alDireccion();
  }

  /**
   * Elegir un día llena la tabla de abajo. Con el ratón o el dedo (`detail > 0`), si la tabla quedó fuera de la vista se
   * lleva hasta ella; con el teclado no, para no sacar el foco del mes (el título de la tabla se anuncia solo).
   */
  elegirDia(dia: string, ev?: MouseEvent): void {
    const mes = dia.slice(0, 7);
    if (mes !== this.mes()) this.mes.set(mes);
    this.vista.set({ dia });
    this.foco.set(dia);
    this.busqueda.set('');
    this.alDireccion();
    if (ev && ev.detail > 0) this.llevarALaTabla();
  }

  private llevarALaTabla(): void {
    setTimeout(() => {
      const cabeza = this.host.nativeElement.querySelector<HTMLElement>('.cal-tabla-head');
      if (!cabeza || typeof window === 'undefined' || typeof cabeza.scrollIntoView !== 'function') return;
      const { top } = cabeza.getBoundingClientRect();
      if (top < window.innerHeight - 96) return;
      const quieto = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
      cabeza.scrollIntoView({ block: 'start', behavior: quieto ? 'auto' : 'smooth' });
    });
  }

  /** Flechas: día anterior o siguiente; arriba y abajo, una semana; Inicio y Fin, el primero y el último de la semana. */
  moverFoco(ev: KeyboardEvent, dia: string): void {
    const pasos: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    let destino: string | null = null;
    if (ev.key in pasos) destino = sumarDias(dia, pasos[ev.key]);
    else if (ev.key === 'Home') destino = sumarDias(dia, -this.columnaDe(dia));
    else if (ev.key === 'End') destino = sumarDias(dia, 6 - this.columnaDe(dia));
    else if (ev.key === 'PageUp' || ev.key === 'PageDown') {
      const mes = mesVecino(this.mes(), ev.key === 'PageUp' ? -1 : 1);
      destino = `${mes}-${dia.slice(8, 10)}`;
      if (!esDia(destino)) destino = `${mes}-01`;
    }
    if (!destino) return;
    ev.preventDefault();
    const mes = destino.slice(0, 7);
    if (mes !== this.mes()) {
      this.mes.set(mes);
      if (typeof this.vista() === 'object') this.vista.set('corren');
      this.alDireccion();
    }
    this.foco.set(destino);
    const objetivo = destino;
    setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>(`button[data-dia="${objetivo}"]`)?.focus());
  }

  private columnaDe(dia: string): number {
    return (new Date(Date.parse(`${dia}T00:00:00Z`)).getUTCDay() + 6) % 7;
  }

  /** Lo que se escribe en el día: primero lo que arranca, luego lo que termina; lo que no cabe, contado por tipo. */
  eventosDe(d: DiaCalendario): EventosDia {
    const todos: EventoDia[] = [
      ...d.arrancan.map((acuerdo) => ({ tipo: 'arranca' as const, acuerdo })),
      ...d.terminan.map((acuerdo) => ({ tipo: 'termina' as const, acuerdo })),
    ];
    const visibles = todos.slice(0, EVENTOS_POR_DIA);
    const arrancanVisibles = visibles.filter((e) => e.tipo === 'arranca').length;
    return {
      visibles,
      masArrancan: d.arrancan.length - arrancanVisibles,
      masTerminan: d.terminan.length - (visibles.length - arrancanVisibles),
    };
  }

  etiquetaDia(d: DiaCalendario): string {
    const partes = [diaLargo(d.fecha)];
    if (d.esHoy) partes.push('hoy');
    const n = d.corren.length;
    partes.push(n ? `${n} ${n === 1 ? 'acuerdo corre' : 'acuerdos corren'}` : 'ningún acuerdo corre');
    if (d.arrancan.length) partes.push(`${d.arrancan.length} ${d.arrancan.length === 1 ? 'arranca' : 'arrancan'}`);
    if (d.terminan.length) partes.push(`${d.terminan.length} ${d.terminan.length === 1 ? 'termina' : 'terminan'}`);
    return partes.join(', ');
  }

  // ── Las cifras ────────────────────────────────────────────────────────────
  readonly cuentas = computed(() => cuentasDelMes(this.acuerdos(), this.mes(), this.hoy));
  /** El mes anterior, contado con la misma regla: la cifra de comparación de «Corren» y «Arrancan». */
  private readonly cuentasAntes = computed(() => cuentasDelMes(this.acuerdos(), this.mesAnterior(), this.hoy));
  readonly cifraElegida = computed(() => {
    const v = this.vista();
    return typeof v === 'string' && v !== 'canceladas' && v !== 'sinfin' && v !== 'sinclasificar' ? v : null;
  });

  readonly kpis = computed<MetricStripItem[]>(() => {
    if (!this.cargado()) return [];
    const c = this.cuentas();
    const a = this.cuentasAntes();
    const mes = nombreMes(this.mes()).replace(/ de \d{4}$/, '');
    const antes = nombreMes(this.mesAnterior()).replace(/ de \d{4}$/, '');
    return [
      { label: `Corren en ${mes}`, value: c.corren, format: 'number', sub: `con algún día en el mes · ${a.corren} en ${antes}`, drill: 'corren', drillLabel: 'Ver los acuerdos que corren' },
      { label: `Arrancan en ${mes}`, value: c.arrancan, format: 'number', sub: `su primer día cae en el mes · ${a.arrancan} en ${antes}`, drill: 'arrancan', drillLabel: 'Ver los acuerdos que arrancan' },
      { label: 'Borradores', value: c.borradores, format: 'number', sub: 'de cualquier mes, sin autorizar', drill: 'borradores', drillLabel: 'Ver los borradores' },
      { label: 'Esperando al proveedor', value: c.esperando, format: 'number', sub: 'de cualquier mes', drill: 'esperando', drillLabel: 'Ver lo que espera al proveedor' },
    ];
  });

  elegirCifra(c: CifraCalendario): void { this.elegirVista(c); }

  elegirVista(v: CifraCalendario | 'canceladas' | 'sinfin' | 'sinclasificar'): void {
    this.vista.set(v);
    this.busqueda.set('');
    this.alDireccion();
  }

  // ── La tabla ──────────────────────────────────────────────────────────────
  readonly filas = computed(() => filasDe(this.vista(), this.acuerdos(), this.mes(), this.hoy));
  readonly filasVisibles = computed(() => filtrarPorBusqueda(this.filas(), this.busqueda(), (a) => [a.folio, a.proveedor]));
  readonly pestanaBandeja = computed<PestanaBandeja | null>(() => {
    const v = this.vista();
    return typeof v === 'object' ? null : (PESTANA_DE[v] ?? null);
  });

  readonly tituloTabla = computed(() => {
    const v = this.vista();
    const mes = nombreMes(this.mes());
    if (typeof v === 'object') return `Corren el ${diaLargo(v.dia)}`;
    return {
      corren: `Corren en ${mes}`,
      arrancan: `Arrancan en ${mes}`,
      borradores: 'Borradores',
      esperando: 'Esperando al proveedor',
      canceladas: `Canceladas de ${mes}`,
      sinfin: `Hasta agotar sin fecha de fin en ${mes}`,
      sinclasificar: 'Sin clasificar en el plan del año',
    }[v];
  });
  readonly vacioTitulo = computed(() => {
    if (this.busqueda().trim()) return 'Ningún acuerdo coincide con la búsqueda';
    const v = this.vista();
    if (typeof v === 'object') return 'Ningún acuerdo corre este día';
    return {
      corren: 'Ningún acuerdo corre este mes',
      arrancan: 'Ningún acuerdo arranca este mes',
      borradores: 'Sin borradores',
      esperando: 'Nadie te debe una prueba',
      canceladas: 'Ninguna cancelada este mes',
      sinfin: 'Ningún «hasta agotar» abierto en este mes',
      sinclasificar: 'Todos dicen de dónde nacen',
    }[v];
  });
  readonly vacioPista = computed<string | null>(() => {
    if (this.busqueda().trim()) return 'Busca por folio o por proveedor.';
    const v = this.vista();
    if (typeof v === 'object') return this.gestiona() ? 'Con «Nuevo acuerdo» das de alta uno que arranque este día.' : null;
    if (v === 'corren' || v === 'arrancan') return this.gestiona() ? 'Elige un día para dar de alta uno que arranque ese día.' : null;
    return null;
  });

  buscar(q: string): void {
    this.busqueda.set(q);
    this.alDireccion();
  }

  abrir(a: AcuerdoResumen): void {
    if (a.status === 'borrador' && this.gestiona()) {
      void this.router.navigate(['/mkt/acuerdos/nueva'], { queryParams: { borrador: a.id } });
    } else {
      void this.router.navigate(['/mkt/acuerdos', a.id]);
    }
  }

  /** T.5: el mes, la vista y la búsqueda viajan en la dirección, sin recargar ni llenar el historial. */
  private alDireccion(): void {
    const v = vistaAParam(this.vista());
    const q = this.busqueda().trim();
    const url = this.router.createUrlTree([], {
      relativeTo: this.route,
      queryParams: { mes: this.mes() === this.mesDeHoy ? null : this.mes(), ver: v === 'corren' ? null : v, q: q || null },
    });
    this.location.replaceState(url.toString());
  }

  // ── Presentación ──────────────────────────────────────────────────────────
  nombreDe(mes: Mes): string { const n = nombreMes(mes); return n.charAt(0).toUpperCase() + n.slice(1); }
  numeroDe(dia: string): number { return Number(dia.slice(8, 10)); }
  /** «10 mar», con el año si no es el del mes que se ve. */
  fecha(dia: string): string { return fechaCorta(dia, this.mes()); }
  tituloFranja(f: FranjaSemana): string {
    if (esClaveDeCampana(f.clave)) return `Campaña ${f.nombre}: ${this.fecha(f.desde)} → ${this.fecha(f.hasta)}`;
    return `${f.nombre}: ${this.fecha(f.desde)} → ${this.fecha(f.hasta)} (${f.confirmada ? 'confirmada' : 'propuesta, sin confirmar'})`;
  }
  /**
   * Color de grupo por temporada (Q.6): el lugar de la temporada en la lista de Compras, sobre la paleta de
   * gráficas, que se voltea con el tema. Siete temporadas, ocho colores: dos que se cruzan nunca comparten color.
   * Nunca es el único portador: la franja lleva el nombre y la leyenda la ventana.
   */
  private readonly lugarDeTemporada = computed(() => {
    const m = new Map<string, number>();
    [...this.temporadas()].sort((x, y) => x.key.localeCompare(y.key)).forEach((t, i) => m.set(t.id, i));
    return m;
  });
  tonoDe(clave: string): string {
    if (esClaveDeCampana(clave)) return 'var(--fg-2)';
    const i = this.lugarDeTemporada().get(clave.split(':')[0]) ?? 0;
    return `var(--chart-${(i % 8) + 1})`;
  }
  diaLargoDe(dia: string): string { return diaLargo(dia); }
  esCampana(clave: string): boolean { return esClaveDeCampana(clave); }
  acuerdosDe(c: CampanaOpcion): number { return this.cuentaPorCampana().get(c.id) ?? 0; }
  mueveCorto(m: keyof typeof ETIQUETA_MUEVE_CORTA): string { return ETIQUETA_MUEVE_CORTA[m] ?? 'Sin dato'; }
  naceDe(o: keyof typeof ETIQUETA_ORIGEN): string { return ETIQUETA_ORIGEN[o] ?? 'Sin dato'; }
  /** Una campaña cerrada o ya terminada no recibe acuerdos nuevos (el servidor dice lo mismo de la cerrada). */
  admiteAcuerdo(c: CampanaOpcion): boolean {
    return c.status !== 'cerrada' && !(esDia(c.end_date) && (c.end_date as string) < this.hoy);
  }
  /** La alta llega con la campaña puesta y, si tiene fechas, arrancando el día que empieza (u hoy, si ya empezó). */
  parametrosNuevo(c: CampanaOpcion): Record<string, string> {
    const p: Record<string, string> = { campana: c.id };
    if (esDia(c.start_date)) p['desde'] = (c.start_date as string) < this.hoy ? this.hoy : (c.start_date as string);
    return p;
  }
  vigencia(a: AcuerdoResumen): string { return vigenciaDelCalendario(a, this.mes()); }
  etiqueta(a: AcuerdoResumen): string { return a.etapa ? ETIQUETA_ETAPA[a.etapa] : a.status; }
  tono(a: AcuerdoResumen): 'success' | 'info' | 'warn' | 'danger' | 'secondary' { return a.etapa ? TONO_ETAPA[a.etapa] : 'secondary'; }
}
