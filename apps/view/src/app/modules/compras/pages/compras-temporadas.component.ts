import { ChangeDetectionStrategy, Component, DestroyRef, Injector, OnInit, afterNextRender, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Location } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { DialogModule } from 'primeng/dialog';
import { DatePickerModule } from 'primeng/datepicker';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { TextareaModule } from 'primeng/textarea';
import {
  TEMPORADAS_LOTE_MAX, planDePropuesta, validarDecisionTemporada, validarFechasTemporada,
  type CandidatosTemporada, type ConfirmarFechasTemporadaDto, type DecisionProductoTemporadaDto,
  type DecisionTemporada, type FechasTemporada, type MomentoTemporada, type RecurrenciaTemporada, type ReposicionTemporada,
  type FechasPropuestas, type PlanDePropuesta, type TemporadaResumen, type TemporadasVista,
} from '@megadulces/contracts';
import { coincideBusqueda } from '@megadulces/ui-web';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { SegmentedComponent, type SegOption } from '../../../shared/components/segmented/segmented.component';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { TemporadasService } from '../temporadas.service';
import { fechaRelevante, motivoTemporadas } from '../temporadas-reglas';
import {
  etiquetaProponer, fuentesDePropuesta, lineaDeFechas, otraPropuesta, proponibles, textoFaltaProponer, textoMovil, textoPropuesta,
} from '../temporadas-proponer';
import {
  avisosAlConfirmar, avisosAlDescartar, baseDeDecision, cuentasDeProductos, decididosEn, esFiltroLlego, filasDeProductos, filtrarFilas, seleccionQueSeVe, seMideEl, textoCayo,
  textoLlego, textoPorque, totalVenta,
  type FiltroLlego, type FilaProductoTemporada, type LlegoTemporada,
} from '../temporadas-productos';
import { ofreceEnCurso as hayEnCurso } from '../temporadas-en-curso';

const MOMENTO: Record<MomentoTemporada, string> = { por_iniciar: 'Por iniciar', en_venta: 'En venta', terminada: 'Terminada' };
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const PESOS = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });

/**
 * Una temporada del calendario con su temporada-año relevante (`fechaRelevante`) y, si la hay, la propuesta de
 * OTRO año por confirmar (`otraPropuesta`, PQ.99.2): Navidad 2026 en venta y su 2027 propuesta.
 */
interface FilaCalendario {
  readonly t: TemporadaResumen;
  readonly f: FechasTemporada | null;
  readonly otra: FechasTemporada | null;
}

/**
 * `[PQ.94]` Compras › Temporadas (PQ.99, primera entrega). Plan: FASE_PQ §19.8–§19.11.
 *
 * Dos vistas de una sola pregunta cada una:
 *  · Calendario — ¿qué temporada está en venta o viene, y qué falta confirmar? (PQ.99.2: si falta dar de alta el
 *    año, eso va primero, con «Proponer 2027» como la acción principal.)
 *  · Productos de una temporada-año — ¿cuáles son de esta temporada? Lo que propone la venta y lo decidido antes,
 *    en UNA tabla con su venta y, si no lo propone la venta, por qué (PQ.99.1, ficha D1–D5).
 *
 * ⛔ Veracidad: lo PROPUESTO no frena nada (ADR-056). Lo confirmado sale marcado en Pedido (PQ.95) cuando las
 * fechas están confirmadas; el sugerido no cambia (PQ.95.2). La pantalla lo dice en las dos vistas.
 * ⛔ Una sola puerta de escritura: estos POST son el único lugar donde se escribe la temporada de un producto.
 * Lo que no existe todavía (preliminar, remate, informes con IA) no tiene pestaña.
 */
@Component({
  selector: 'app-compras-temporadas',
  standalone: true,
  imports: [
    FormsModule, ButtonModule, TableModule, TagModule, DialogModule, DatePickerModule, InputNumberModule, InputTextModule,
    TextareaModule, LoadStateComponent, MetricStripComponent, FreshnessPillComponent, SegmentedComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="surf-page tp-page">
      <header class="surf-page-head">
        <div class="surf-page-head-text">
          @if (fechaSel()) {
            <button type="button" class="tp-volver" (click)="volverAlCalendario()">
              <i class="pi pi-arrow-left" aria-hidden="true"></i> Calendario de temporadas
            </button>
            <h1>{{ temporadaAbierta()?.name ?? cands()?.temporada ?? 'Temporada' }} {{ cands()?.year ?? '' }}</h1>
          } @else {
            <h1>Temporadas</h1>
          }
          <p class="surf-page-sub">Lo confirmado sale marcado en Pedido; el sugerido no cambia.</p>
        </div>
        <div class="tp-head-acc">
          @if (fechaSel()) {
            <!-- [PQ.99.1] D4: la edad de la VENTA (el refresco de cada noche), no la hora en que se armó la lista. -->
            @if (ventaAl(); as al) {
              <app-freshness-pill measures="data" label="Venta actualizada" [since]="al" [staleAfterSec]="ventaVieja" />
            } @else if (cands()) {
              <span class="tp-sin-dato">Venta: sin dato</span>
            }
          } @else {
            <app-freshness-pill measures="fetch" [since]="cargadoCalEn()" />
          }
        </div>
      </header>

      <!-- El error de una accion se ve aunque el dialogo ya se haya cerrado mientras guardaba. -->
      @if (errorAccion()) { <p class="tp-error tp-error-fuera" role="alert">{{ errorAccion() }}</p> }

      @if (!fechaSel()) {
        <!-- ===== Calendario ===== -->
        <!-- Respuesta y cifras SOLO con el calendario leido: cargando o con error no se dibuja un cero. -->
        @if (vista() && !errorCal()) {
          <!-- [PQ.99.2] Lo que espera decisión va primero: falta dar de alta un año. Mientras se vea, su botón es la acción principal. -->
          @if (plan(); as p) {
            <div class="tp-falta-anio">
              <span class="tp-falta-anio-txt">{{ faltaTxt() }}</span>
              @if (puedeGestionar()) {
                <button pButton type="button" class="p-button-sm" [disabled]="ocupado()" (click)="abrirProponer()">
                  <span class="p-button-label">Proponer {{ p.year }}</span>
                </button>
              }
            </div>
          }
          @if (avisoCal()) { <p class="tp-aviso" id="tp-aviso-cal" tabindex="-1" role="status">{{ avisoCal() }}</p> }
          @if (respuestaCal()) { <p class="tp-respuesta" role="status">{{ respuestaCal() }}</p> }
          <app-metric-strip [items]="kpisCal()" density="compact" ariaLabel="Resumen del calendario de temporadas" />
        }

        <app-load-state class="dt-scope" [loading]="cargandoCal()" [error]="errorCal()" [isEmpty]="!filas().length" [skeletonRows]="7"
                        emptyIcon="pi-calendar" emptyTitle="Todavía no hay temporadas"
                        emptyHint="Las temporadas se cargan con la migración del calendario; si no aparece ninguna, la base no la tiene aplicada."
                        (retry)="cargarCalendario()">
          <p-table [value]="filas()" dataKey="t.id" class="tp-table dt-stack surf-table surf-table--plain surf-table--sticky" size="small"
                   [rowHover]="true" [tableStyle]="{ 'min-width': '60rem' }">
            <ng-template #header>
              <tr>
                <th>Temporada</th>
                <th>Venta del mayorista</th>
                <th>Hoy</th>
                <th>Fechas</th>
                <th class="comm-num">Productos confirmados</th>
                <th class="comm-num">Descartados</th>
                <th><span class="tp-sr">Acciones</span></th>
              </tr>
            </ng-template>
            <ng-template #body let-x>
              <tr>
                <td role="cell" data-label="Temporada">
                  <span class="tp-pri">{{ x.t.name }}</span>
                  @if (x.t.date_rule === 'movil') { <span class="tp-sub">fecha móvil</span> }
                </td>
                <td role="cell" data-label="Venta del mayorista">
                  @if (x.f) {
                    {{ dia(x.f.sale_from) }} al {{ dia(x.f.sale_to) }} <span class="tp-sub">{{ x.f.year }}</span>
                  } @else { <span class="tp-falta">sin fechas</span> }
                </td>
                <td role="cell" data-label="Hoy">
                  @if (x.f) { <p-tag [value]="momento(x.f.momento)" severity="secondary" /> } @else { — }
                </td>
                <td role="cell" data-label="Fechas">
                  <!-- [PQ.99.2] Un solo bloque: apilada en el celular, la línea de 2027 va debajo y no en una tercera columna. -->
                  <div class="tp-celda">
                  @if (!x.f) {
                    <span class="tp-falta">sin definir</span>
                  } @else if (x.f.status === 'confirmada') {
                    <span class="tp-pri">Confirmadas</span>
                    <span class="tp-sub">{{ x.f.confirmed_by_name ?? 'sin nombre' }} · {{ momentoDe(x.f.confirmed_at) }}</span>
                  } @else {
                    <span class="tp-falta">Propuestas, sin confirmar</span>
                  }
                  @if (x.otra; as o) {
                    <span class="tp-sub tp-otra">{{ o.year }} · propuesta · {{ dia(o.sale_from) }} al {{ dia(o.sale_to) }}</span>
                  }
                  </div>
                </td>
                <td role="cell" data-label="Productos confirmados" class="comm-num">{{ x.t.productos.confirmados }}</td>
                <td role="cell" data-label="Descartados" class="comm-num">{{ x.t.productos.descartados }}</td>
                <td role="cell" data-label="Acciones">
                  <div class="tp-acc">
                    @if (x.f) {
                      <!-- [PQ.97] La temporada que se vende (y su remate, hasta que acaba la cola): cómo va, qué falta y qué sobra. -->
                      @if (ofreceEnCurso(x.f)) {
                        <button pButton type="button" class="p-button-sm p-button-outlined p-button-secondary" (click)="abrirEnCurso(x.f.id)"
                                [attr.aria-label]="'Ver avance de ' + x.t.name + ' ' + x.f.year + ': lo que falta, lo que sobra y el remate'">
                          <span class="p-button-label">Ver avance</span>
                        </button>
                      }
                      <!-- Neutros a proposito (T6): con 7 filas, el naranja en cada una no distinguia nada. -->
                      <button pButton type="button" class="p-button-sm p-button-outlined p-button-secondary" (click)="abrirProductos(x.f.id)"
                              [attr.aria-label]="'Ver los productos de ' + x.t.name + ' ' + x.f.year">
                        <span class="p-button-label">Ver productos</span>
                      </button>
                      @if (puedeGestionar()) {
                        <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" (click)="abrirFechas(x.t, x.f)"
                                [attr.aria-label]="(x.f.status === 'propuesta' ? 'Confirmar' : 'Corregir') + ' las fechas de ' + x.t.name + ' ' + x.f.year">
                          <span class="p-button-label">{{ x.f.status === 'propuesta' ? 'Confirmar fechas' : 'Corregir fechas' }}</span>
                        </button>
                      }
                    }
                    @if (x.otra && puedeGestionar()) {
                      <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" (click)="abrirFechas(x.t, x.otra)"
                              [attr.aria-label]="'Confirmar las fechas de ' + x.t.name + ' ' + x.otra.year">
                        <span class="p-button-label">Confirmar {{ x.otra.year }}</span>
                      </button>
                    }
                  </div>
                </td>
              </tr>
            </ng-template>
          </p-table>
          <!-- [PQ.99.2] Con «Proponer», la fecha fija y la móvil salen de reglas distintas: una sola línea mentiría para la otra. -->
          @if (fuentes().length === 1) {
            <p class="tp-nota">De dónde salen las fechas propuestas: {{ fuentes()[0].fuente }}.</p>
          } @else if (fuentes().length > 1) {
            <div class="tp-nota">
              De dónde salen las fechas propuestas:
              <ul class="tp-fuentes">
                @for (g of fuentes(); track g.fuente) { <li>{{ g.temporadas.join(', ') }}: {{ g.fuente }}.</li> }
              </ul>
            </div>
          }
        </app-load-state>
      } @else {
        <!-- ===== Productos de una temporada-año ===== -->
        @if (anios().length > 1) {
          <app-segmented [options]="anios()" [value]="fechaSel() ?? ''" (valueChange)="cambiarAnio($event)" ariaLabel="Año de la temporada" />
        }

        @if (cands(); as c) {
          <p class="tp-nota">
            Venta del {{ dia(c.sale_from) }} al {{ dia(c.sale_to) }} de {{ c.year }}, contada por meses: de {{ mes(c.meses.desde) }} a {{ mes(c.meses.hasta) }}.
            Venta en pesos: Wincaja sin impuestos y Kepler con impuestos.
          </p>
          <!-- Advertencias de LECTURA (nivel secundario, no banner rojo): lo que el numero de abajo no puede decir solo. -->
          @if (c.fechas_status === 'propuesta') {
            <!-- [PQ.99.1] Pedido sólo marca lo confirmado de fechas CONFIRMADAS (v_product_season_status): con fechas propuestas, la tira no es lo que marca Pedido. -->
            <p class="tp-advertencia">Las fechas siguen propuestas: Pedido no marca estos productos hasta confirmarlas.</p>
          }
          @if (!c.ventana_cerrada) {
            <p class="tp-advertencia">La propuesta puede cambiar hasta el {{ seMide(c.meses.hasta) }}.</p>
          }
          @if (!c.base.completa) {
            <p class="tp-advertencia">El «% de su año» se calculó con {{ c.base.meses }} de 12 meses (antes de 2025 no hay historia): sale inflado, revísalo con más cuidado.</p>
          }
          <app-metric-strip [items]="kpisProd()" density="compact" ariaLabel="Productos de esta temporada: por decidir, confirmados y descartados" />
        }
        <!-- Fuera del estado de carga: si la tabla sale vacia, el resultado del lote no se esconde. -->
        @if (aviso()) { <p class="tp-aviso" role="status">{{ aviso() }}</p> }

        <app-load-state class="dt-scope" [loading]="cargandoCand()" [error]="errorCand()" [isEmpty]="!!cands() && !productos().length"
                        [skeletonRows]="8" emptyIcon="pi-search"
                        emptyTitle="Esta temporada no tiene productos"
                        emptyHint="La venta no propone ninguno y nadie ha decidido uno. Revisa otro año."
                        (retry)="cargarCandidatos()">
          <div class="tp-barra">
            <input pInputText type="search" class="tp-buscar" [value]="busqueda()" (input)="alBuscar($any($event.target).value)"
                   placeholder="Buscar por nombre o SKU" aria-label="Buscar productos por nombre o SKU" autocomplete="off" enterkeyhint="search" />
            <app-segmented [options]="opcionesLlego()" [value]="filtroLlego()" (valueChange)="cambiarLlego($event)" ariaLabel="Cómo llegó el producto" />
            <span class="tp-sel">{{ filasVisibles().length }} de {{ productos().length }}</span>
            @if (puedeGestionar()) {
              <span class="tp-sel" role="status">{{ seleccionVisible().length }} seleccionados</span>
              <button pButton type="button" class="p-button-sm" [disabled]="!seleccionVisible().length || ocupado()" (click)="abrirConfirmar()">
                <span class="p-button-label">Confirmar</span>
              </button>
              <span class="tp-esp"></span>
              <button pButton type="button" class="p-button-sm p-button-text tp-btn-bad" [disabled]="!seleccionVisible().length || ocupado()" (click)="abrirDescartar()">
                <span class="p-button-label">Descartar</span>
              </button>
            }
          </div>

          <!-- [PQ.99.1] D2: UNA tabla con la propuesta y lo decidido antes; D3: el motivo en la fila; contrato de tabla T.1/T.2. -->
          <p-table [value]="filasVisibles()" dataKey="sku" class="tp-table dt-stack surf-table surf-table--plain surf-table--sticky" size="small"
                   [rowHover]="true" [tableStyle]="{ 'min-width': '44rem' }"
                   [selection]="seleccion()" (selectionChange)="seleccion.set($event)">
            <ng-template #header>
              <tr>
                @if (puedeGestionar()) { <th class="tp-chk"><p-table-header-checkbox ariaLabel="Seleccionar todos los que se ven" /></th> }
                <th pSortableColumn="nombre">Producto <p-sort-icon field="nombre" /></th>
                <th pSortableColumn="venta_temporada" class="comm-num">Venta en la temporada <p-sort-icon field="venta_temporada" /></th>
                <th pSortableColumn="concentracion" class="comm-num">% de su año <p-sort-icon field="concentracion" /></th>
                <th>Cayó después</th>
                <th>Cómo llegó</th>
                <th pSortableColumn="orden_decision">Decisión <p-sort-icon field="orden_decision" /></th>
              </tr>
            </ng-template>
            <ng-template #body let-c>
              <tr [class.tp-fallo]="!!fallidas()[c.sku]">
                @if (puedeGestionar()) {
                  <td class="tp-chk"><p-table-checkbox [value]="c" [ariaLabel]="'Seleccionar ' + (c.nombre || c.sku)" /></td>
                }
                <td role="cell" data-label="Producto">
                  <span class="tp-pri">{{ c.nombre || '—' }}</span>
                  <span class="tp-sub">SKU {{ c.sku }}</span>
                </td>
                <td role="cell" data-label="Venta en la temporada" class="comm-num">
                  @if (c.venta_temporada === null) { <span class="tp-falta">—</span> } @else { {{ pesos(c.venta_temporada) }} }
                </td>
                <td role="cell" data-label="% de su año" class="comm-num">
                  @if (c.concentracion === null) { <span class="tp-falta">—</span> } @else { {{ pct(c.concentracion) }} }
                </td>
                <td role="cell" data-label="Cayó después">
                  <!-- Sin venta en la ventana (o sin dato) no hay de qué caer: «—», no «se mide el…». -->
                  @if (c.llego !== 'propuesta' && (c.venta_temporada === null || c.motivo === 'sin_venta')) {
                    <span class="tp-falta">—</span>
                  } @else {
                    <span [class.tp-falta]="c.cayo_despues === null">{{ cayoTxt(c.cayo_despues) }}</span>
                  }
                </td>
                <td role="cell" data-label="Cómo llegó">
                  <span class="tp-pri">{{ llegoTxt(c.llego) }}</span>
                  <span class="tp-sub">{{ porque(c) }}</span>
                </td>
                <td role="cell" data-label="Decisión">
                  @if (c.decision === 'confirmada') {
                    <p-tag value="Confirmado" icon="pi pi-check" severity="secondary" />
                  } @else if (c.decision === 'descartada') {
                    <p-tag value="Descartado" severity="secondary" />
                  } @else {
                    <span class="tp-pri">Por decidir</span>
                  }
                  @if (fallidas()[c.sku]; as m) { <span class="tp-error">No se guardó: {{ m }}</span> }
                </td>
              </tr>
            </ng-template>
            <ng-template #footer>
              @if (filasVisibles().length) {
                <tr class="tp-total">
                  @if (puedeGestionar()) { <td class="tp-chk"></td> }
                  <td role="cell" data-label="Productos">Total · {{ filasVisibles().length }} productos</td>
                  <td role="cell" data-label="Venta en la temporada" class="comm-num">
                    @if (total().total === null) { <span class="tp-falta">—</span> } @else { {{ pesos(total().total!) }} }
                    @if (total().sinDato) { <span class="tp-sub">{{ total().sinDato }} sin dato</span> }
                  </td>
                  <td></td><td></td><td></td><td></td>
                </tr>
              }
            </ng-template>
            <ng-template #emptymessage>
              <tr><td [attr.colspan]="puedeGestionar() ? 7 : 6" class="tp-nota">Ningún producto coincide con la búsqueda y el filtro.</td></tr>
            </ng-template>
          </p-table>
          <!-- [PQ.99.1] dense-table.css esconde el pie al apilar: a esa anchura el total va en esta línea, fuera de la tabla, como
               indica esa hoja (sin perforar el encapsulado). Fuera del apilado no se ve: lo lleva el pie. -->
          @if (filasVisibles().length) {
            <p class="tp-total-movil">
              <span>Total · {{ filasVisibles().length }} productos</span>
              <span class="comm-num">
                @if (total().total === null) { <span class="tp-falta">—</span> } @else { {{ pesos(total().total!) }} }
                @if (total().sinDato) { <span class="tp-sub">{{ total().sinDato }} sin dato</span> }
              </span>
            </p>
          }
          <p class="tp-nota">
            «% de su año»: qué parte de la venta de 12 meses del producto cayó en esta ventana. «Cayó después»: si el mes siguiente vendió menos de la cuarta parte.
          </p>
        </app-load-state>
      }

      <!-- ===== Confirmar productos ===== -->
      <p-dialog [visible]="dlgConfirmar()" (visibleChange)="dlgConfirmar.set($event)" [modal]="true" [draggable]="false"
                header="Confirmar productos de la temporada" [style]="{ width: '34rem' }" appendTo="body">
        <div class="tp-form">
          <p>{{ seleccionVisible().length }} productos de {{ cands()?.temporada }} {{ cands()?.year }}.</p>
          <!-- [PQ.99.1] Ley 13: la decisión es de la temporada, no del año; lo que ya estaba decidido se pisa y se dice antes. -->
          @for (a of avisosConfirmar(); track a) { <p class="tp-advertencia">{{ a }}</p> }
          <span class="tp-label" id="tp-rec-l">¿Vuelven cada año?</span>
          <app-segmented [options]="opcionesRecurrencia" [value]="recurrencia" (valueChange)="cambiarRecurrencia($event)" ariaLabel="Si los productos vuelven cada año" />
          @if (recurrencia === 'solo_un_anio') {
            <label class="tp-label" for="tp-anio">¿De qué año?</label>
            <p-inputnumber [(ngModel)]="anioUnico" [useGrouping]="false" [min]="2020" [max]="2100" inputId="tp-anio" />
          }
          <span class="tp-label">¿Se reponen dentro de la temporada?</span>
          <app-segmented [options]="opcionesReposicion" [value]="reposicion ?? ''" (valueChange)="cambiarReposicion($event)" ariaLabel="Si se reponen dentro de la temporada" />
          @if (problemaLote('confirmada'); as p) { <p class="tp-sub" role="status">{{ p }}</p> }
          @if (errorDlg()) { <p class="tp-error" role="alert">{{ errorDlg() }}</p> }
          <div class="tp-acc">
            <button pButton type="button" class="p-button-sm" [disabled]="!!problemaLote('confirmada') || ocupado()" (click)="enviar('confirmada')">
              <span class="p-button-label">{{ ocupado() ? 'Guardando…' : 'Confirmar ' + seleccionVisible().length }}</span>
            </button>
            <button pButton type="button" class="p-button-sm p-button-text" [disabled]="ocupado()" (click)="dlgConfirmar.set(false)">
              <span class="p-button-label">Cancelar</span>
            </button>
          </div>
        </div>
      </p-dialog>

      <!-- ===== Descartar productos ===== -->
      <p-dialog [visible]="dlgDescartar()" (visibleChange)="dlgDescartar.set($event)" [modal]="true" [draggable]="false"
                header="Descartar productos de la temporada" [style]="{ width: '32rem' }" appendTo="body">
        <div class="tp-form">
          <p>{{ seleccionVisible().length }} productos dejan de proponerse para {{ cands()?.temporada }}.</p>
          @for (a of avisosDescartar(); track a) { <p class="tp-advertencia">{{ a }}</p> }
          <label class="tp-label" for="tp-motivo">¿Por qué no son de esta temporada? (obligatorio)</label>
          <textarea pTextarea id="tp-motivo" rows="3" [(ngModel)]="motivo" maxlength="500"
                    placeholder="Ejemplo: se vende todo el año; fue un lanzamiento"></textarea>
          @if (problemaLote('descartada'); as p) { <p class="tp-sub" role="status">{{ p }}</p> }
          @if (errorDlg()) { <p class="tp-error" role="alert">{{ errorDlg() }}</p> }
          <div class="tp-acc">
            <button pButton type="button" class="p-button-sm tp-btn-bad-solid" [disabled]="!!problemaLote('descartada') || ocupado()" (click)="enviar('descartada')">
              <span class="p-button-label">{{ ocupado() ? 'Guardando…' : 'Descartar ' + seleccionVisible().length }}</span>
            </button>
            <button pButton type="button" class="p-button-sm p-button-text" [disabled]="ocupado()" (click)="dlgDescartar.set(false)">
              <span class="p-button-label">Cancelar</span>
            </button>
          </div>
        </div>
      </p-dialog>

      <!-- ===== [PQ.99.2] Proponer las fechas de un año ===== -->
      <p-dialog [visible]="dlgProponer()" (visibleChange)="dlgProponer.set($event)" [modal]="true" [draggable]="false"
                [header]="'Proponer las fechas de ' + (planAbierto()?.year ?? '')" [style]="{ width: '40rem' }" appendTo="body">
        <div class="tp-form">
          <p class="tp-sub">Quedan como propuesta: no frenan ni marcan nada en Pedido hasta que alguien las confirme.</p>
          <ul class="tp-lista">
            @for (p of planAbierto()?.temporadas ?? []; track p.season_id) {
              <li>
                <span class="tp-pri">{{ p.temporada }}</span>
                @if (p.fechas; as f) {
                  <span>{{ linea(f) }}</span>
                  <span class="tp-sub">copiadas de {{ p.desde_anio }}{{ p.date_rule === 'movil' ? ' · fecha móvil: ' + movil(f) : '' }}</span>
                } @else {
                  <span class="tp-falta">No se propone: {{ p.motivo }}</span>
                }
              </li>
            }
          </ul>
          @if (!proponiblesAbierto().length) {
            <p class="tp-sub" role="status">Ninguna se puede proponer: corrige primero las fechas del año anterior.</p>
          }
          @if (errorDlg()) { <p class="tp-error" role="alert">{{ errorDlg() }}</p> }
          <div class="tp-acc">
            <button pButton type="button" class="p-button-sm" [disabled]="!proponiblesAbierto().length || ocupado()" (click)="proponer()">
              <span class="p-button-label">{{ ocupado() ? 'Proponiendo…' : botonProponer() }}</span>
            </button>
            <button pButton type="button" class="p-button-sm p-button-text" [disabled]="ocupado()" (click)="dlgProponer.set(false)">
              <span class="p-button-label">Cancelar</span>
            </button>
          </div>
        </div>
      </p-dialog>

      <!-- ===== Confirmar o corregir fechas (mismo endpoint) ===== -->
      <p-dialog [visible]="dlgFechas()" (visibleChange)="dlgFechas.set($event)" [modal]="true" [draggable]="false"
                [header]="(corrigiendo() ? 'Corregir' : 'Confirmar') + ' fechas de ' + (fechasDe()?.t?.name ?? '') + ' ' + (fechasDe()?.f?.year ?? '')"
                [style]="{ width: '34rem' }" appendTo="body">
        <div class="tp-form">
          @if (corrigiendo()) {
            <p class="tp-sub">Ya estaban confirmadas por {{ fechasDe()?.f?.confirmed_by_name ?? 'alguien sin nombre registrado' }}. Al corregirlas quedan con tu nombre y la fecha de hoy.</p>
          } @else {
            <p class="tp-sub">Al confirmarlas, las fechas dejan de ser propuesta y quedan con tu nombre. Las que nadie ha definido pueden quedar vacías.</p>
          }
          <div class="tp-fechas">
            <label class="tp-label" for="tp-f1">Venta desde</label>
            <p-datepicker [(ngModel)]="fVentaDesde" dateFormat="dd/mm/yy" appendTo="body" [showOnFocus]="false" [showIcon]="true" inputId="tp-f1" />
            <label class="tp-label" for="tp-f2">Venta hasta</label>
            <p-datepicker [(ngModel)]="fVentaHasta" dateFormat="dd/mm/yy" appendTo="body" [showOnFocus]="false" [showIcon]="true" inputId="tp-f2" />
            <label class="tp-label" for="tp-f3">Comprar antes de (opcional)</label>
            <p-datepicker [(ngModel)]="fComprarAntes" dateFormat="dd/mm/yy" appendTo="body" [showOnFocus]="false" [showIcon]="true" inputId="tp-f3" [showClear]="true" />
            <label class="tp-label" for="tp-f4">Corte de reposición (opcional)</label>
            <p-datepicker [(ngModel)]="fCorte" dateFormat="dd/mm/yy" appendTo="body" [showOnFocus]="false" [showIcon]="true" inputId="tp-f4" [showClear]="true" />
            <label class="tp-label" for="tp-f5">Remate desde (opcional)</label>
            <p-datepicker [(ngModel)]="fRemate" dateFormat="dd/mm/yy" appendTo="body" [showOnFocus]="false" [showIcon]="true" inputId="tp-f5" [showClear]="true" />
          </div>
          @if (!corrigiendo() && fechasDe()?.f?.proposal_source; as fuente) { <p class="tp-sub">Propuesta: {{ fuente }}</p> }
          @if (problemaFechas(); as p) { <p class="tp-sub" role="status">{{ p }}</p> }
          @if (errorDlg()) { <p class="tp-error" role="alert">{{ errorDlg() }}</p> }
          <div class="tp-acc">
            <button pButton type="button" class="p-button-sm" [disabled]="!!problemaFechas() || ocupado()" (click)="confirmarFechas()">
              <span class="p-button-label">{{ ocupado() ? 'Guardando…' : (corrigiendo() ? 'Guardar la corrección' : 'Confirmar fechas') }}</span>
            </button>
            <button pButton type="button" class="p-button-sm p-button-text" [disabled]="ocupado()" (click)="dlgFechas.set(false)">
              <span class="p-button-label">Cancelar</span>
            </button>
          </div>
        </div>
      </p-dialog>
    </div>
  `,
  styleUrls: ['./compras-temporadas.component.css'],
})
export class ComprasTemporadasComponent implements OnInit {
  private readonly api = inject(TemporadasService);
  private readonly perms = inject(PermissionsService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);

  readonly puedeGestionar = this.perms.has$(Permission.COMPRAS_TEMPORADAS_GESTIONAR);
  readonly loteMax = TEMPORADAS_LOTE_MAX;

  // ── Calendario ──────────────────────────────────────────────────────────────────────────────
  readonly vista = signal<TemporadasVista | null>(null);
  readonly cargandoCal = signal(true);
  readonly errorCal = signal<string | null>(null);
  readonly cargadoCalEn = signal<Date | null>(null);

  // ── Productos de una temporada-año ─────────────────────────────────────────────────────────
  /** El id de `catalog.season_dates` abierto (va en la URL: `?fecha=`). `null` = calendario. */
  readonly fechaSel = signal<string | null>(null);
  readonly cands = signal<CandidatosTemporada | null>(null);
  readonly cargandoCand = signal(false);
  readonly errorCand = signal<string | null>(null);
  readonly busqueda = signal('');
  /** [PQ.99.1] Filtro «Cómo llegó». Va en la dirección (`?como=`) con la búsqueda (`?q=`): un enlace abre lo mismo. */
  readonly filtroLlego = signal<FiltroLlego>('todos');
  readonly seleccion = signal<FilaProductoTemporada[]>([]);
  /** La venta se refresca de noche: si su sello pasa de 30 h, la píldora lo marca atrasado. */
  readonly ventaVieja = 30 * 60 * 60;
  /** Motivo por clave de lo que NO se guardó en el último lote: la fila lo muestra y sigue seleccionada. */
  readonly fallidas = signal<Record<string, string>>({});
  readonly aviso = signal<string | null>(null);

  // ── Diálogos ────────────────────────────────────────────────────────────────────────────────
  readonly dlgConfirmar = signal(false);
  readonly dlgDescartar = signal(false);
  readonly dlgFechas = signal(false);
  /** [PQ.99.2] El plan tal como se abrió: lo que el diálogo muestra es lo que se manda, aunque el calendario se recargue. */
  readonly dlgProponer = signal(false);
  readonly planAbierto = signal<PlanDePropuesta | null>(null);
  readonly proponiblesAbierto = computed(() => proponibles(this.planAbierto()));
  /** [PQ.99.2] La línea después de proponer: lo creado, lo que ya estaba y lo que no se pudo. */
  readonly avisoCal = signal<string | null>(null);
  readonly fechasDe = signal<{ t: TemporadaResumen; f: FechasTemporada } | null>(null);
  readonly ocupado = signal(false);
  readonly errorDlg = signal<string | null>(null);
  /** El error de la última acción, también FUERA del diálogo: si se cerró mientras guardaba, no se pierde. */
  readonly errorAccion = signal<string | null>(null);
  /** Las fechas abiertas ya estaban confirmadas: el diálogo corrige en vez de confirmar (mismo endpoint). */
  readonly corrigiendo = computed(() => this.fechasDe()?.f.status === 'confirmada');

  // Formularios: ngModel, así que son campos y no signals (los métodos de abajo se recalculan por evento).
  recurrencia: RecurrenciaTemporada = 'anual';
  anioUnico: number | null = null;
  reposicion: ReposicionTemporada | null = null;
  motivo = '';
  fVentaDesde: Date | null = null;
  fVentaHasta: Date | null = null;
  fComprarAntes: Date | null = null;
  fCorte: Date | null = null;
  fRemate: Date | null = null;

  readonly opcionesRecurrencia: SegOption[] = [
    { label: 'Vuelve cada año', value: 'anual' },
    { label: 'Sólo un año', value: 'solo_un_anio' },
  ];
  readonly opcionesReposicion: SegOption[] = [
    { label: 'Compra única: no se repone', value: 'compra_unica' },
    { label: 'Se repone hasta el corte', value: 'hasta_corte' },
  ];

  // ── Derivados del calendario ────────────────────────────────────────────────────────────────
  /**
   * El orden lo da la API (en venta → por iniciar → terminadas): no se reordena aquí. De cada temporada se
   * muestra la temporada-año RELEVANTE, no la más reciente a secas: el día que exista 2027, una de 2026 que
   * sigue en venta no puede desaparecer del calendario.
   */
  readonly filas = computed<FilaCalendario[]>(() =>
    (this.vista()?.temporadas ?? []).map((t) => {
      const f = fechaRelevante(t.fechas);
      return { t, f, otra: otraPropuesta(t.fechas, f) };
    }));

  /**
   * [PQ.99.2] El año que falta proponer, con TODAS las fechas de cada temporada (no sólo la de la fila): el en curso
   * si a alguna le falta; si no, el siguiente, en cuanto alguna temporada se queda sin nada por delante. `null` = nada.
   */
  readonly plan = computed<PlanDePropuesta | null>(() => {
    const v = this.vista();
    return v ? planDePropuesta(v) : null;
  });
  readonly faltaTxt = computed(() => {
    const p = this.plan();
    return p ? textoFaltaProponer(p) : '';
  });

  readonly respuestaCal = computed(() => {
    const fs = this.filas();
    if (!fs.length) return '';
    const enVenta = fs.find((x) => x.f?.momento === 'en_venta');
    const proxima = fs.find((x) => x.f?.momento === 'por_iniciar');
    const partes: string[] = [];
    if (enVenta?.f) {
      partes.push(`${enVenta.t.name} está en venta (del ${this.dia(enVenta.f.sale_from)} al ${this.dia(enVenta.f.sale_to)}).`);
      partes.push(enVenta.f.status === 'propuesta'
        ? 'Sus fechas siguen propuestas: todavía no frenan nada.'
        : 'Sus fechas están confirmadas.');
    } else {
      partes.push('Hoy no hay ninguna temporada en venta.');
    }
    if (proxima?.f) partes.push(`La que sigue es ${proxima.t.name}, desde el ${this.dia(proxima.f.sale_from)}.`);
    return partes.join(' ');
  });

  readonly kpisCal = computed<MetricStripItem[]>(() => {
    const fs = this.filas();
    const porConfirmar = fs.filter((x) => x.f?.status === 'propuesta').length;
    const conf = fs.reduce((s, x) => s + x.t.productos.confirmados, 0);
    const desc = fs.reduce((s, x) => s + x.t.productos.descartados, 0);
    return [
      { label: 'Fechas por confirmar', value: porConfirmar, format: 'number', sub: `de ${fs.length} temporadas: la que está en venta o la próxima de cada una` },
      { label: 'Productos confirmados', value: conf, format: 'number', sub: 'en todas las temporadas' },
      { label: 'Productos descartados', value: desc, format: 'number', sub: 'en todas las temporadas, con su motivo' },
    ];
  });

  /** De dónde salen las fechas propuestas que se ven, agrupadas por origen (con la siembra, una sola para todas). */
  readonly fuentes = computed(() => fuentesDePropuesta(this.filas()));

  // ── Derivados de la vista de productos ─────────────────────────────────────────────────────
  readonly temporadaAbierta = computed<TemporadaResumen | null>(() => {
    const id = this.fechaSel();
    if (!id) return null;
    return this.vista()?.temporadas.find((t) => t.fechas.some((f) => f.id === id)) ?? null;
  });

  readonly anios = computed<SegOption[]>(() =>
    (this.temporadaAbierta()?.fechas ?? []).map((f) => ({ label: String(f.year), value: f.id })));

  /**
   * [PQ.99.1] Todas las filas de la temporada-año: lo que propone la venta y lo decidido antes (D2). Por decidir
   * primero; después del que más vendió al que menos (`filasDeProductos`).
   */
  readonly productos = computed<FilaProductoTemporada[]>(() => filasDeProductos(this.cands()));

  /** Lo que se ve: filtro «Cómo llegó» y búsqueda. La tira NO lo usa (cuenta la temporada entera); el total sí. */
  readonly filasVisibles = computed<FilaProductoTemporada[]>(() => {
    const q = this.busqueda();
    return filtrarFilas(this.productos(), this.filtroLlego(), (f) => coincideBusqueda(q, f.nombre, f.sku));
  });

  /** Lo seleccionado que se ve: el lote actúa sólo sobre esto (lo escondido por el filtro sigue marcado, no viaja). */
  readonly seleccionVisible = computed<FilaProductoTemporada[]>(() => seleccionQueSeVe(this.seleccion(), this.filasVisibles()));

  /** Lo seleccionado que ya tiene decisión: el diálogo dice qué se pisa antes de enviar (ley 13). */
  readonly yaDecididos = computed(() => decididosEn(this.seleccionVisible()));
  readonly avisosConfirmar = computed(() => avisosAlConfirmar(this.yaDecididos()));
  readonly avisosDescartar = computed(() => avisosAlDescartar(this.yaDecididos()));

  /** El total al pie: la venta de lo que se ve (contrato de tabla T.2). */
  readonly total = computed(() => totalVenta(this.filasVisibles()));

  /** Cuentas de la temporada-año entera (D1): lo que aplica a este año, propuesto o decidido antes. */
  readonly cuentas = computed(() => cuentasDeProductos(this.productos()));

  readonly kpisProd = computed<MetricStripItem[]>(() => {
    const c = this.cuentas();
    return [
      { label: 'Por decidir', value: c.porDecidir, format: 'number', sub: `de ${c.propuestos} que propone la venta` },
      { label: 'Confirmados', value: c.confirmados, format: 'number', sub: `${c.confirmadosPropuesta} de la propuesta · ${c.confirmadosFuera} fuera de ella` },
      { label: 'Descartados', value: c.descartados, format: 'number', sub: `${c.descartadosPropuesta} de la propuesta · ${c.descartadosFuera} fuera de ella` },
    ];
  });

  /** El filtro con su conteo: se ve cuántos hay detrás de cada opción antes de elegirla. */
  readonly opcionesLlego = computed<SegOption[]>(() => {
    const fs = this.productos();
    const prop = fs.filter((f) => f.llego === 'propuesta').length;
    return [
      { label: `Todos (${fs.length})`, value: 'todos' },
      { label: `De la propuesta (${prop})`, value: 'propuesta' },
      { label: `Fuera de la propuesta (${fs.length - prop})`, value: 'antes' },
    ];
  });

  /** D4: el sello del refresco de la venta. `null` (o una API anterior) = sin dato, nunca la hora de la lista. */
  readonly ventaAl = computed<string | null>(() => this.cands()?.venta_al ?? null);

  ngOnInit(): void {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((p) => {
      const id = p.get('fecha');
      if (id !== this.fechaSel()) {
        this.fechaSel.set(id);
        this.limpiarProductos();
        // [PQ.99.1] T.5: un enlace con ?como= y ?q= abre la tabla como se compartió.
        if (id) {
          const como = p.get('como');
          if (esFiltroLlego(como)) this.filtroLlego.set(como);
          this.busqueda.set(p.get('q') ?? '');
          this.cargarCandidatos();
        }
      }
    });
    this.cargarCalendario();
  }

  // ── Carga ───────────────────────────────────────────────────────────────────────────────────
  cargarCalendario(): void {
    this.cargandoCal.set(true);
    this.errorCal.set(null);
    this.api.calendario().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (v) => { this.vista.set(v); this.cargandoCal.set(false); this.cargadoCalEn.set(new Date()); },
      error: (e) => { this.errorCal.set(this.mensajeDe(e, 'leer el calendario de temporadas')); this.cargandoCal.set(false); },
    });
  }

  cargarCandidatos(conservar: string[] = []): void {
    const id = this.fechaSel();
    if (!id) return;
    // Con la tabla ya pintada (después de un lote) se recarga sin esqueleto: no se pierde el lugar ni el foco.
    if (!this.cands()) this.cargandoCand.set(true);
    this.errorCand.set(null);
    this.api.candidatos(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        if (this.fechaSel() !== id) return; // el usuario ya abrió otra temporada-año
        this.cands.set(r);
        this.seleccion.set(filasDeProductos(r).filter((c) => conservar.includes(c.sku)));
        this.cargandoCand.set(false);
      },
      error: (e) => {
        if (this.fechaSel() !== id) return;
        this.errorCand.set(this.mensajeDe(e, 'leer los productos de esta temporada'));
        this.cargandoCand.set(false);
      },
    });
  }

  // ── Navegación ──────────────────────────────────────────────────────────────────────────────
  abrirProductos(seasonDateId: string): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { fecha: seasonDateId, como: null, q: null }, queryParamsHandling: 'merge' });
  }

  /** [PQ.97] Mientras se vende y hasta que acaba su cola (D14). */
  ofreceEnCurso(f: FechasTemporada): boolean {
    return hayEnCurso(f, this.vista()?.hoy ?? '');
  }

  abrirEnCurso(seasonDateId: string): void {
    void this.router.navigate(['/compras/temporadas/en-curso'], { queryParams: { fecha: seasonDateId } });
  }

  volverAlCalendario(): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { fecha: null, como: null, q: null }, queryParamsHandling: 'merge' });
  }

  private limpiarProductos(): void {
    this.cands.set(null);
    this.errorCand.set(null);
    this.busqueda.set('');
    this.filtroLlego.set('todos');
    this.seleccion.set([]);
    this.fallidas.set({});
    this.aviso.set(null);
  }

  // ── Decisiones por lote ─────────────────────────────────────────────────────────────────────
  abrirConfirmar(): void {
    this.errorDlg.set(null);
    this.errorAccion.set(null);
    this.recurrencia = 'anual';
    this.anioUnico = this.cands()?.year ?? null;
    this.reposicion = null; // a propósito sin valor: es una decisión, no un default
    this.dlgConfirmar.set(true);
  }

  abrirDescartar(): void {
    this.errorDlg.set(null);
    this.errorAccion.set(null);
    this.motivo = '';
    this.dlgDescartar.set(true);
  }

  cambiarRecurrencia(v: string): void {
    this.recurrencia = v === 'solo_un_anio' ? 'solo_un_anio' : 'anual';
  }

  cambiarReposicion(v: string): void {
    this.reposicion = v === 'hasta_corte' ? 'hasta_corte' : v === 'compra_unica' ? 'compra_unica' : null;
  }

  /**
   * Lo que viaja: una decisión por fila seleccionada, con la evidencia que la fila mostró. [PQ.99.1] El origen es
   * el GUARDADO (`baseDeDecision`): volver a decidir algo agregado a mano no lo convierte en «propuesta».
   */
  private decisiones(decision: DecisionTemporada): DecisionProductoTemporadaDto[] {
    const year = this.cands()?.year ?? null;
    return this.seleccionVisible().map((c) => ({
      ...baseDeDecision(c, year),
      decision,
      ...(decision === 'confirmada'
        ? {
            recurrence: this.recurrencia,
            only_year: this.recurrencia === 'solo_un_anio' ? this.anioUnico : null,
            replenishment: this.reposicion,
          }
        : { reason: this.motivo.trim() }),
    }));
  }

  /** La MISMA validación del servidor (contrato), antes de enviar. `null` = se puede enviar. */
  problemaLote(decision: DecisionTemporada): string | null {
    const n = this.seleccionVisible().length;
    if (!n) return 'Elige al menos un producto.';
    if (n > TEMPORADAS_LOTE_MAX) return `Elige hasta ${TEMPORADAS_LOTE_MAX} productos a la vez.`;
    for (const d of this.decisiones(decision)) {
      const p = validarDecisionTemporada(d);
      if (p) return p;
    }
    return null;
  }

  enviar(decision: DecisionTemporada): void {
    if (this.ocupado() || this.problemaLote(decision)) return;
    // La temporada sale de los CANDIDATOS, no del calendario: con un enlace directo (?fecha=) el calendario
    // puede no haber llegado todavía, y entonces el botón no hacía nada sin decir por qué.
    const seasonId = this.cands()?.season_id ?? null;
    if (!seasonId) {
      this.errorDlg.set('No se sabe a qué temporada pertenecen estos productos: vuelve a abrirla desde el calendario.');
      return;
    }
    this.ocupado.set(true); // en el primer clic, antes de esperar la respuesta
    this.errorDlg.set(null);
    this.errorAccion.set(null);
    const enviadas = this.decisiones(decision);
    this.api.decidir(seasonId, { decisiones: enviadas }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.ocupado.set(false);
        const fall: Record<string, string> = {};
        for (const f of r.fallidas) fall[f.sku] = f.motivo;
        this.fallidas.set(fall);
        const verbo = decision === 'confirmada' ? 'confirmados' : 'descartados';
        this.aviso.set(r.fallidas.length
          ? `${r.guardadas} ${verbo} · ${r.fallidas.length} no se guardaron (siguen seleccionados, con su motivo).`
          : `${r.guardadas} ${verbo}.`);
        this.dlgConfirmar.set(false);
        this.dlgDescartar.set(false);
        // Se vuelve a leer: la decisión que se ve es la que quedó en la base, no la que se mandó.
        this.cargarCandidatos(r.fallidas.map((f) => f.sku));
        this.cargarCalendario();
      },
      error: (e) => {
        this.ocupado.set(false);
        const m = `No se guardó ninguna decisión. ${this.mensajeDe(e, 'guardar las decisiones')}`;
        this.errorDlg.set(m);
        this.errorAccion.set(m); // por si el diálogo ya se cerró
      },
    });
  }

  // ── [PQ.99.2] Proponer el año ───────────────────────────────────────────────────────────────
  abrirProponer(): void {
    this.errorDlg.set(null);
    this.errorAccion.set(null);
    this.avisoCal.set(null);
    this.planAbierto.set(this.plan());
    this.dlgProponer.set(true);
  }

  proponer(): void {
    const p = this.planAbierto();
    if (!p || this.ocupado() || !this.proponiblesAbierto().length) return;
    this.ocupado.set(true); // en el primer clic, antes de esperar la respuesta
    this.errorDlg.set(null);
    this.errorAccion.set(null);
    this.api.proponer({ year: p.year }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.ocupado.set(false);
        this.dlgProponer.set(false);
        this.avisoCal.set(textoPropuesta(r, (s) => this.dia(s)));
        this.cargarCalendario();
        // El botón que abrió el diálogo desaparece con el aviso: el foco va a la respuesta, no se pierde en la página.
        afterNextRender(() => document.getElementById('tp-aviso-cal')?.focus(), { injector: this.injector });
      },
      error: (e) => {
        this.ocupado.set(false);
        // El servidor propone todo en una sola transacción: si falla, no quedó ninguna fecha a medias.
        const m = `No se propuso ninguna fecha. ${this.mensajeDe(e, 'proponer las fechas')}`;
        this.errorDlg.set(m);
        this.errorAccion.set(m); // por si el diálogo ya se cerró
      },
    });
  }

  botonProponer(): string {
    return etiquetaProponer(this.proponiblesAbierto().length);
  }

  linea(f: FechasPropuestas): string {
    return lineaDeFechas(f, (s) => this.dia(s));
  }

  movil(f: FechasPropuestas): string {
    return textoMovil(f.sale_to);
  }

  // ── Confirmar fechas ────────────────────────────────────────────────────────────────────────
  abrirFechas(t: TemporadaResumen, f: FechasTemporada): void {
    this.errorDlg.set(null);
    this.errorAccion.set(null);
    this.fechasDe.set({ t, f });
    this.fVentaDesde = this.aFecha(f.sale_from);
    this.fVentaHasta = this.aFecha(f.sale_to);
    this.fComprarAntes = this.aFecha(f.buy_by);
    this.fCorte = this.aFecha(f.cutoff);
    this.fRemate = this.aFecha(f.clearance_from);
    this.dlgFechas.set(true);
  }

  private dtoFechas(): ConfirmarFechasTemporadaDto {
    return {
      sale_from: this.fVentaDesde ? this.iso(this.fVentaDesde) : '',
      sale_to: this.fVentaHasta ? this.iso(this.fVentaHasta) : '',
      buy_by: this.fComprarAntes ? this.iso(this.fComprarAntes) : null,
      cutoff: this.fCorte ? this.iso(this.fCorte) : null,
      clearance_from: this.fRemate ? this.iso(this.fRemate) : null,
    };
  }

  /** Con el AÑO de la temporada-año que se confirma o corrige: la venta tiene que empezar en ese año. */
  problemaFechas(): string | null {
    return validarFechasTemporada(this.dtoFechas(), this.fechasDe()?.f.year);
  }

  confirmarFechas(): void {
    const sel = this.fechasDe();
    if (!sel || this.ocupado() || this.problemaFechas()) return;
    this.ocupado.set(true);
    this.errorDlg.set(null);
    this.api.confirmarFechas(sel.f.id, this.dtoFechas()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.ocupado.set(false);
        this.dlgFechas.set(false);
        this.cargarCalendario();
        if (this.fechaSel() === sel.f.id) this.cargarCandidatos(this.seleccion().map((c) => c.sku));
      },
      error: (e) => {
        this.ocupado.set(false);
        const m = `Las fechas no cambiaron. ${this.mensajeDe(e, 'guardar las fechas')}`;
        this.errorDlg.set(m);
        this.errorAccion.set(m); // por si el diálogo ya se cerró
      },
    });
  }

  // ── Presentación ────────────────────────────────────────────────────────────────────────────
  momento(m: MomentoTemporada | undefined): string {
    return m ? MOMENTO[m] : '—';
  }

  /** `YYYY-MM-DD` → «1 sep» sin pasar por la zona horaria (un `Date` en UTC de noche adelanta el día). */
  dia(s: string | null | undefined): string {
    if (!s) return '—';
    const [, m, d] = s.split('-').map(Number);
    return `${d} ${MESES[(m || 1) - 1]}`;
  }

  /** «1 sep 2026, 14:05» de un timestamp completo, en hora local. */
  momentoDe(ts: string | null | undefined): string {
    if (!ts) return '';
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '';
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getDate()} ${MESES[d.getMonth()]} ${d.getFullYear()}, ${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  /** `YYYY-MM` → «sep 2025». */
  mes(s: string | null | undefined): string {
    if (!s) return '—';
    const [y, m] = s.split('-').map(Number);
    return `${MESES[(m || 1) - 1]} ${y}`;
  }

  pesos(v: number | string | null | undefined): string {
    return PESOS.format(Number(v ?? 0));
  }

  pct(v: number | string | null | undefined): string {
    return `${Math.round(Number(v ?? 0) * 100)} %`;
  }

  /** [PQ.99.1] `null` = el mes siguiente no ha cerrado: dice cuándo se mide; nunca «No» ni «sin medir». */
  cayoTxt(v: boolean | null): string {
    return textoCayo(v, this.cands()?.meses.hasta);
  }

  llegoTxt(l: LlegoTemporada): string {
    return textoLlego(l);
  }

  /** D3: por qué lo propone la venta, o por qué no. */
  porque(f: FilaProductoTemporada): string {
    return textoPorque(f);
  }

  seMide(hasta: string | null | undefined): string {
    return seMideEl(hasta);
  }

  alBuscar(v: string): void {
    this.busqueda.set(v);
    this.filtrosEnLaDireccion();
  }

  cambiarLlego(v: string): void {
    this.filtroLlego.set(esFiltroLlego(v) ? v : 'todos');
    this.filtrosEnLaDireccion();
  }

  /**
   * T.5: el filtro y la búsqueda viajan en la dirección. `replaceState` (no `navigate`): no recarga ni llena el
   * historial con cada letra. El router no los ve: un enlace compartido los deja en su estado, así que
   * `abrirProductos` y `volverAlCalendario` los mandan en null (si no, cambiar de año revivía el filtro del enlace).
   */
  private filtrosEnLaDireccion(): void {
    const como = this.filtroLlego();
    const q = this.busqueda().trim();
    const url = this.router.createUrlTree([], {
      relativeTo: this.route,
      queryParams: { fecha: this.fechaSel(), como: como === 'todos' ? null : como, q: q || null },
    });
    this.location.replaceState(url.toString());
  }

  cambiarAnio(id: string): void {
    if (id && id !== this.fechaSel()) this.abrirProductos(id);
  }

  private aFecha(s: string | null | undefined): Date | null {
    if (!s) return null;
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, (m || 1) - 1, d || 1);
  }

  /** `YYYY-MM-DD` en hora LOCAL: `toISOString()` es UTC y de noche adelanta el día. */
  private iso(f: Date): string {
    const p = (n: number) => String(n).padStart(2, '0');
    return `${f.getFullYear()}-${p(f.getMonth() + 1)}-${p(f.getDate())}`;
  }

  private mensajeDe(e: unknown, accion: string): string {
    return motivoTemporadas(e, accion);
  }
}
