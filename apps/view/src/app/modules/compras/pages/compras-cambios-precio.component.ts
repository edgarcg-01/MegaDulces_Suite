import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, OnInit, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Location } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { TextareaModule } from 'primeng/textarea';
import { ToastModule } from 'primeng/toast';
import { MessageService } from 'primeng/api';
import { filtrarPorBusqueda } from '@megadulces/ui-web';
import type {
  ProductPriceChangeActionResultDto,
  ProductPriceChangeDetailDto,
  ProductPriceChangeListDto,
  ProductPriceChangeStatus,
  ProductPriceChangeSummaryDto,
} from '@megadulces/contracts';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { SegmentedComponent, type SegOption } from '../../../shared/components/segmented/segmented.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { AuthService } from '../../../core/services/auth.service';
import { Permission } from '../../../core/constants/permissions';
import { CatalogoMenuComponent } from './catalogo-menu.component';
import { CambiosPrecioService } from '../cambios-precio.service';
import {
  ESTADO_TEXTO,
  ESTADOS_DEL_FILTRO,
  agruparPlan,
  avanceEnKepler,
  avisosDelPlan,
  comparacionTexto,
  fechaMx,
  motivoDelCambio,
  notaDeTramos,
  resumenDelPlan,
  haceCuanto,
  impuestosDelPrecio,
  queCambia,
  queSigue,
  seComparaConKepler,
  sucursalesTexto,
  pesos,
  unidadTexto,
  type LineaDelResumen,
  type RenglonDelPlan,
} from '../cambios-precio';
import { agruparNiveles, avanceDeVolumen, markupPorTeclear, precioQueQuedo, publicadoTexto } from '../precio-por-volumen';
import { aMediasTexto, bloquesDelCambio, detalleDelPlan, masCaros, pasosDeCaptura } from '../ficha-unica-precios';
import { ComprasFichaPreciosComponent } from '../components/compras-ficha-precios.component';

type Nota = { accion: 'rechazar' | 'cancelar'; texto: string } | null;
/** Cuántos cambios trae la lista de una vez (el tope del servidor). Si hay más, la pantalla lo dice: «Por aprobar» trae los más antiguos; lo demás, los más recientes. */
const TOPE_DE_LA_LISTA = 200;

/**
 * `[CPK.1.4]` — **Cambios de costo y precio** (bandeja). Pregunta: «¿qué cambios de costo y precio esperan decisión?».
 * Ficha de pantalla: `FASE_CPK_COSTOS_Y_PRECIOS_EN_KEPLER.md` §4.14.
 *
 *  · Arriba, cuántos esperan decisión y hace cuánto espera el más antiguo; la lista «Por aprobar», del más antiguo al
 *    más nuevo. Lo ya decidido queda a un clic, con su conteo.
 *  · La fila abre la ventana con el plan (cada casilla en palabras), la evidencia, la historia y las acciones. Aprobar
 *    es el botón principal; rechazar y cancelar piden nota. A quien lo propuso no se le ofrece decidir (el servidor
 *    también lo niega).
 *  · ⛔ En R1 la Suite no escribe en Kepler: aprobado, el cambio dice «Captúralo en el Concentrador de Kepler».
 *  · `[CPK.1.6]` El testigo lo cierra solo cuando lo ve allá. El detalle dice qué hay en Kepler casilla por casilla
 *    (igual, distinto con su valor, sin dato o falta) y, si va a medias, en qué sucursales falta, por nombre.
 *  · `[CPK.1.7.5]` Un precio por volumen se lee por nivel, no por casilla. Aprobado, trae la escala como se teclea en
 *    Kepler, con el porcentaje de cada renglón: si no se vuelve a teclear, Kepler deja el precio que estaba.
 *  · `[CPK.1.8.5]` «Markup y precios» se decide con la misma tabla de quien propone, con los avisos arriba. Aprobado, trae
 *    las capturas en orden y en qué sucursales se ha visto cada una. Lo que lleva más de un día a medias se marca en la lista.
 */
@Component({
  selector: 'app-compras-cambios-precio',
  standalone: true,
  imports: [
    FormsModule, RouterLink, ButtonModule, InputTextModule, TableModule, TagModule, TextareaModule, ToastModule,
    LoadStateComponent, MetricStripComponent, FreshnessPillComponent, SegmentedComponent, SidePeekComponent, CatalogoMenuComponent, ComprasFichaPreciosComponent,
  ],
  providers: [MessageService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-toast />
    <div class="surf-page cpc">
      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <h1>Cambios de costo y precio</h1>
          <p class="surf-page-sub"><app-freshness-pill measures="fetch" [since]="cargadoEn()" /></p>
        </div>
        <div class="cpc-acciones">
          <a pButton routerLink="/compras/catalogo/cambios/por-revisar" class="p-button-text p-button-sm"><span class="p-button-label">Precios por revisar</span></a>
          @if (puedeProponer()) {
            <a pButton routerLink="/compras/catalogo/cambios/nuevo" class="p-button-outlined p-button-sm">
              <i class="pi pi-plus" aria-hidden="true"></i><span class="p-button-label">Proponer cambio</span>
            </a>
          }
        </div>
      </header>

      <app-catalogo-menu />

      @if (datos() && !error()) {
        <app-metric-strip [items]="kpis()" density="compact" [instant]="true" ariaLabel="Cambios por aprobar" (drill)="irAlMasAntiguo()" />
      }

      <div class="cpc-barra">
        <app-segmented [options]="opcionesEstado()" [value]="estado()" (valueChange)="cambiarEstado($event)" ariaLabel="Estado del cambio" />
        <input pInputText type="search" class="cpc-buscar" [ngModel]="q()" (ngModelChange)="buscar($event)"
               placeholder="Buscar folio, SKU, producto o motivo" aria-label="Buscar folio, SKU, producto o motivo"
               autocomplete="off" enterkeyhint="search" />
        @if (datos()) {
          <span class="cpc-cuenta" aria-live="polite">{{ filtrados().length }} de {{ datos()!.total }}</span>
        }
      </div>

      <app-load-state class="dt-scope" [loading]="cargando()" [error]="error()" [isEmpty]="!!datos() && datos()!.items.length === 0"
                      [skeletonRows]="5" emptyIcon="pi-check-circle" [emptyTitle]="vacioTitulo()"
                      [emptyCta]="puedeProponer() ? 'Proponer cambio' : null" (cta)="irANuevo()" (retry)="cargar()">
        <p-table [value]="filtrados()" dataKey="id" class="dt-stack surf-table surf-table--plain surf-table--sticky" size="small"
                 [rowHover]="true" [tableStyle]="{ 'min-width': '48rem' }" sortField="proposed_at" [sortOrder]="orden()"
                 selectionMode="single" [selection]="filaSel()" (onRowSelect)="abrir($any($event).data.id)" (onRowUnselect)="abrir($any($event).data.id)">
          <ng-template #header>
            <tr>
              <th>Folio</th>
              <th pSortableColumn="product_code">Producto <p-sort-icon field="product_code" /></th>
              <th>Qué cambia</th>
              <th>Motivo</th>
              <th pSortableColumn="proposed_by">Propuso <p-sort-icon field="proposed_by" /></th>
              <th pSortableColumn="proposed_at">Fecha <p-sort-icon field="proposed_at" /></th>
            </tr>
          </ng-template>
          <ng-template #body let-c>
            <tr [pSelectableRow]="c" [class.cpc-sel]="sel()?.id === c.id">
              <td role="cell" data-label="Folio">
                <span class="cpc-folio">{{ c.folio }}</span>
              </td>
              <td role="cell" data-label="Producto">
                <div class="cpc-celda"><span>{{ c.description || 'Sin descripción' }}</span><span class="cpc-sub">SKU {{ c.product_code }}</span></div>
              </td>
              <td role="cell" data-label="Qué cambia">
                <div class="cpc-celda"><span>{{ queCambia(c.kind, c.branch) }}</span>@if (aMedias(c.half_captured_since); as t) { <span class="cpc-medias"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ t }}</span> } @if (c.status === 'captured' && c.match && c.match !== 'match') { <span class="cpc-sub">{{ comparacion(c.match) }}</span> }</div>
              </td>
              <td role="cell" data-label="Motivo">{{ c.reason }}</td>
              <td role="cell" data-label="Propuso">
                <div class="cpc-celda"><span>{{ c.proposed_by ?? '—' }}</span>@if (c.proposed_by_me) { <span class="cpc-sub">Tú</span> }</div>
              </td>
              <td role="cell" data-label="Fecha">
                <div class="cpc-celda"><span>{{ haceCuanto(c.proposed_at) }}</span><span class="cpc-sub">{{ fechaMx(c.proposed_at) }}</span></div>
              </td>
            </tr>
          </ng-template>
          <ng-template #emptymessage>
            <tr><td colspan="6" class="cpc-nota">Ningún cambio con esa búsqueda.</td></tr>
          </ng-template>
        </p-table>
        @if (datos(); as d) {
          @if (d.total > d.items.length) {
            <p class="cpc-nota">Se ven los {{ d.items.length }} {{ estado() === 'proposed' ? 'más antiguos' : 'más recientes' }} de {{ d.total }}: el buscador mira sólo ésos.</p>
          }
        }
      </app-load-state>

      <app-side-peek [open]="!!sel()" (openChange)="!$event && cerrar()" [width]="560"
                     [title]="sel() ? sel()!.folio + ' · ' + queCambia(sel()!.kind, sel()!.branch) : 'Cambio'"
                     [subtitle]="sel() ? (sel()!.description || 'Sin descripción') + ' · SKU ' + sel()!.product_code : null"
                     [sucio]="!!nota()?.texto">
        @if (detalleError(); as e) {
          <p class="cpc-error" role="alert">{{ e }}</p>
        }
        @if (sel(); as c) {
          <div class="cpc-peek">
            <section class="cpc-estado">
              <p-tag [value]="estadoTexto(c.status)" [severity]="c.status === 'expired' ? 'danger' : 'secondary'" />
              <span>{{ queSigue(c.status) }}</span>
              @if (c.status === 'captured' && comparacion(c.match); as t) {
                <span class="cpc-sub" id="cpc-comparacion">{{ t }}@if (c.captured_at) { · desde {{ fechaMx(c.captured_at) }} }</span>
              }
              @if (avance(); as a) { <span class="cpc-sub" id="cpc-avance">{{ a }}</span> }
              @if (otroPrecio(); as t) { <p class="cpc-aviso cpc-error" id="cpc-otro-precio"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ t }}</p> }
              @for (t of masCaros(); track t) { <p class="cpc-aviso cpc-error"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ t }}</p> }
            </section>

            <dl class="cpc-datos">
              <div><dt>Motivo</dt><dd>{{ c.reason }}</dd></div>
              <div><dt>Propuso</dt><dd>{{ c.proposed_by ?? '—' }} · {{ fechaMx(c.proposed_at) }}</dd></div>
              @if (c.decided_at) {
                <div><dt>Decidió</dt><dd>{{ c.decided_by ?? '—' }} · {{ fechaMx(c.decided_at) }}@if (c.decision_note) { · «{{ c.decision_note }}» }</dd></div>
              }
              <div><dt>Lista o factura</dt>
                <dd>
                  @if (c.evidence_view_url) {
                    <a [href]="c.evidence_view_url" target="_blank" rel="noopener noreferrer"><i class="pi pi-file" aria-hidden="true"></i> Abrir</a>
                  } @else if (c.evidence_url) {
                    <span class="cpc-sub">No se pudo abrir.</span>
                    <button pButton type="button" class="p-button-text p-button-sm" (click)="abrir(c.id)"><span class="p-button-label">Volver a abrir</span></button>
                  } @else {
                    <span class="cpc-sub">Sin lista adjunta</span>
                  }
                </dd>
              </div>
            </dl>

            @if (porTeclear().length) {
              <section aria-labelledby="cpc-teclear-t" id="cpc-teclear">
                <h2 id="cpc-teclear-t" class="cpc-h2">Lo que se teclea en Kepler</h2>
                <p class="cpc-aviso"><i class="pi pi-info-circle" aria-hidden="true"></i> Teclea el porcentaje en cada renglón, aunque no cambie: si no, Kepler deja el precio anterior.</p>
                @for (e of porTeclear(); track e.unit) {
                  <h3 class="cpc-h3">Por {{ unidadTexto(e.unit) }}@if (e.removed) { <span class="cpc-sub"> · se {{ e.removed === 1 ? 'quita 1 nivel' : 'quitan ' + e.removed + ' niveles' }}: deja sólo éstos</span> }</h3>
                  <ol class="cpc-teclas">
                    @for (l of e.levels; track l.from) {
                      <li>
                        <dl>
                          <div><dt>Desde</dt><dd>{{ l.from }}</dd></div>
                          <div><dt>Hasta</dt><dd>{{ l.to }}</dd></div>
                          <div><dt>Porcentaje</dt><dd class="cpc-nuevo">{{ markupPorTeclear(l.markup) }}</dd></div>
                          <div><dt>Debe salir, {{ impuestos() }}</dt><dd>{{ pesos(l.price) }}</dd></div>
                        </dl>
                      </li>
                    }
                  </ol>
                }
              </section>
            }

            @if (pasos().length) {
              <section aria-labelledby="cpc-pasos-t" id="cpc-pasos">
                <h2 id="cpc-pasos-t" class="cpc-h2">Lo que se teclea en Kepler</h2>
                <ol class="cpc-pasos">
                  @for (p of pasos(); track p.clave) {
                    <li>
                      <h3 class="cpc-h3">{{ p.titulo }}@if (p.seQuitan) { <span class="cpc-sub"> · se {{ p.seQuitan === 1 ? 'quita 1 nivel' : 'quitan ' + p.seQuitan + ' niveles' }}: deja sólo éstos</span> }</h3>
                      <ul class="cpc-teclas">
                        @for (t of p.teclas; track t.clave) {
                          <li>
                            <dl>
                              @if (t.desde != null) {
                                <div><dt>Desde</dt><dd>{{ t.desde }}</dd></div>
                                <div><dt>Hasta</dt><dd>{{ t.hasta }}</dd></div>
                              } @else { <div class="cpc-doble"><dt>Unidad</dt><dd>{{ t.que }}</dd></div> }
                              <div><dt>Porcentaje</dt><dd class="cpc-nuevo">{{ t.porcentaje }}</dd></div>
                              <div><dt>Debe salir, {{ impuestos() }}</dt><dd>{{ t.precio }}</dd></div>
                            </dl>
                          </li>
                        }
                      </ul>
                      @if (p.teclas.length && p.teclas[0].desde != null) { <p class="cpc-aviso">Teclea el porcentaje en cada renglón, aunque no cambie: si no, Kepler deja el precio anterior.</p> }
                      @if (p.avance) { <p class="cpc-aviso" [class.cpc-listo]="p.completo"><i [class]="p.completo ? 'pi pi-check' : 'pi pi-clock'" aria-hidden="true"></i> {{ p.avance }}</p> }
                      @if (p.espera) { <p class="cpc-aviso cpc-nuevo">Antes de seguir, espera a verlo en las {{ c.servers.length }}.</p> }
                    </li>
                  }
                </ol>
              </section>
            }

            <section aria-labelledby="cpc-plan-t">
              <h2 id="cpc-plan-t" class="cpc-h2">{{ tituloDelPlan() }}</h2>
              @if (avisos().length) {
                <ul class="cpc-avisos" id="cpc-avisos">@for (t of avisos(); track t) { <li><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ t }}</li> }</ul>
              }
              @if (c.sheet; as h) {
                <app-compras-ficha-precios [impuestos]="impuestos()" [bloques]="bloques()" [sheet]="h" />
              }
              <p class="cpc-sub">{{ esVolumen() ? 'Precios ' + impuestos() : 'Costos sin impuestos · precios ' + impuestos() }}</p>
              @if (resumen().length && !c.sheet) {
                <ul class="cpc-resumen">
                  @for (l of resumen(); track l.rotulo) {
                    <li><span>{{ l.rotulo }}</span> <span class="cpc-num">{{ l.antes }} → <strong>{{ l.despues }}</strong></span>@if (l.cambio) { <span class="cpc-sub cpc-num">{{ l.cambio }}</span> }</li>
                  }
                </ul>
              }
              @if (notaTramos(); as n) {
                <p class="cpc-sub" id="cpc-nota-tramos"><i class="pi pi-info-circle" aria-hidden="true"></i> {{ n }}</p>
              }
              @if (c.sheet) {
                <button pButton type="button" class="p-button-text p-button-sm" id="cpc-detalle" [attr.aria-expanded]="conDetalle()" (click)="conDetalle.set(!conDetalle())">
                  <i [class]="conDetalle() ? 'pi pi-chevron-up' : 'pi pi-chevron-down'" aria-hidden="true"></i><span class="p-button-label">{{ conDetalle() ? 'Ocultar detalle' : 'Ver detalle de Kepler' }}</span>
                </button>
              }
              @if (!c.sheet || conDetalle()) {
              <div class="dt-scope">
              <p-table [value]="lasQueCambian()" dataKey="clave" class="dt-stack surf-table surf-table--plain" size="small">
                <ng-template #header>
                  <tr><th>{{ esVolumen() ? 'Unidad' : 'Casilla' }}</th><th class="comm-num">Antes</th><th class="comm-num">Después</th>@if (conKepler()) { <th>En Kepler</th> }<th>Sucursales</th></tr>
                </ng-template>
                <ng-template #body let-r>
                  <tr>
                    <td role="cell" [attr.data-label]="esVolumen() ? 'Unidad' : 'Casilla'">{{ r.rotulo }}</td>
                    <td role="cell" data-label="Antes" class="comm-num">{{ r.antes }}</td>
                    <td role="cell" data-label="Después" class="comm-num cpc-nuevo">{{ r.despues }}</td>
                    @if (conKepler()) { <td role="cell" data-label="En Kepler" class="cpc-kepler">{{ r.kepler ?? '—' }}</td> }
                    <td role="cell" data-label="Sucursales">{{ sucursales(r) }}</td>
                  </tr>
                </ng-template>
                <ng-template #footer>
                  <tr><td [attr.colspan]="columnasDelPlan()" class="cpc-sub">{{ esVolumen() ? 'En ' : c.fields_total + ' casillas en ' }}{{ c.servers.length }} sucursales</td></tr>
                </ng-template>
                <ng-template #emptymessage>
                  <tr><td [attr.colspan]="columnasDelPlan()" class="cpc-nota">Sin casillas que cambien.</td></tr>
                </ng-template>
              </p-table>
              </div>
              }
              @if (publicados().length) {
                <h3 class="cpc-h3">En el catálogo y los pedidos</h3>
                <ul class="cpc-lista" id="cpc-publicado">@for (t of publicados(); track t) { <li>{{ t }}</li> }</ul>
              }
              @if (historial().length && (!c.sheet || conDetalle())) {
                <details class="cpc-historial">
                  <summary>Historial de precios de Kepler ({{ historial().length }})</summary>
                  <div class="dt-scope">
                    <p-table [value]="historial()" dataKey="clave" class="dt-stack surf-table surf-table--plain" size="small">
                      <ng-template #header>
                        <tr><th>Casilla</th><th class="comm-num">Antes</th><th class="comm-num">Después</th>@if (conKepler()) { <th>En Kepler</th> }<th>Sucursales</th></tr>
                      </ng-template>
                      <ng-template #body let-r>
                        <tr>
                          <td role="cell" data-label="Casilla">{{ r.rotulo }}</td>
                          <td role="cell" data-label="Antes" class="comm-num">{{ r.antes }}</td>
                          <td role="cell" data-label="Después" class="comm-num">{{ r.despues }}</td>
                          @if (conKepler()) { <td role="cell" data-label="En Kepler" class="cpc-kepler">{{ r.kepler ?? '—' }}</td> }
                          <td role="cell" data-label="Sucursales">{{ sucursales(r) }}</td>
                        </tr>
                      </ng-template>
                    </p-table>
                  </div>
                </details>
              }
            </section>

            <section aria-labelledby="cpc-hist-t">
              <h2 id="cpc-hist-t" class="cpc-h2">Historia</h2>
              <ol class="cpc-hist">
                @for (h of c.history; track $index) {
                  <li>
                    <span class="cpc-hist-a">{{ estadoTexto($any(h.to)) }}</span>
                    <span class="cpc-sub">{{ h.who ?? '—' }} · {{ fechaMx(h.at) }}</span>
                    @if (h.reason) { <span class="cpc-sub">«{{ h.reason }}»</span> }
                  </li>
                }
              </ol>
              @if (!c.history_complete) { <p class="cpc-sub">La historia no trae cómo nació este cambio.</p> }
            </section>

            @if (c.status === 'captured' && c.kind === 'supplier_cost' && puedeProponer()) {
              <a pButton class="p-button-outlined p-button-sm cpc-a-precios" id="cpc-a-precios" routerLink="/compras/catalogo/cambios/nuevo" [queryParams]="{ sku: c.product_code, cambia: 'precio' }"><span class="p-button-label">Revisar precios</span></a>
            }

            @if (nota(); as n) {
              <section class="cpc-nota-caja">
                <label for="cpc-nota-txt">{{ n.accion === 'rechazar' ? 'Por qué se rechaza' : 'Por qué se cancela' }}</label>
                @if (n.accion === 'cancelar' && (esVolumen() || c.sheet) && c.status === 'approved') {
                  <p class="cpc-aviso" id="cpc-no-regresa"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> Lo que ya se guardó en Kepler no se regresa al cancelar.</p>
                }
                <textarea #notaTxt pTextarea id="cpc-nota-txt" rows="2" maxlength="500" [ngModel]="n.texto" (ngModelChange)="escribirNota($event)"></textarea>
                <div class="cpc-acciones">
                  <button pButton type="button" class="p-button-sm p-button-outlined p-button-danger" [disabled]="enviando() || n.texto.trim().length < 3" (click)="confirmarNota()">
                    <span class="p-button-label">{{ n.accion === 'rechazar' ? 'Rechazar cambio' : 'Cancelar cambio' }}</span>
                  </button>
                  <button pButton type="button" class="p-button-sm p-button-text" (click)="nota.set(null)"><span class="p-button-label">Volver</span></button>
                </div>
              </section>
            } @else if (puedeDecidir() || puedeCancelar()) {
              <div class="cpc-acciones cpc-acciones--pie">
                @if (puedeDecidir()) {
                  <button pButton type="button" class="p-button-sm" [disabled]="enviando()" (click)="aprobar()">
                    <i class="pi pi-check" aria-hidden="true"></i><span class="p-button-label">Aprobar</span>
                  </button>
                  <button pButton type="button" class="p-button-sm p-button-outlined" [disabled]="enviando()" (click)="pedirNota('rechazar')">
                    <span class="p-button-label">Rechazar</span>
                  </button>
                }
                @if (puedeCancelar()) {
                  <button pButton type="button" class="p-button-sm p-button-text cpc-lejos" [disabled]="enviando()" (click)="pedirNota('cancelar')">
                    <span class="p-button-label">Cancelar cambio</span>
                  </button>
                }
              </div>
            } @else if (c.status === 'proposed' && c.proposed_by_me) {
              <p class="cpc-sub">Lo propusiste tú: lo decide otra persona.</p>
            }
          </div>
        } @else if (cargandoDetalle()) {
          <p class="cpc-sub" role="status">Cargando el cambio…</p>
        }
      </app-side-peek>
    </div>
  `,
  styles: [`
    :host { display: block; }
    .cpc .surf-page-head { flex-wrap: wrap; }
    .cpc .surf-page-head-text { flex: 1 1 16rem; }
    .cpc-barra { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3); margin: var(--sp-3) 0; }
    .cpc-buscar { flex: 1 1 16rem; min-width: 0; }
    .cpc-cuenta { color: var(--text-muted); font-size: var(--fs-sm); font-variant-numeric: tabular-nums; }
    .cpc-folio { font-weight: 600; }
    .cpc-celda { display: flex; flex-direction: column; gap: 2px; }
    .cpc-sub { color: var(--text-muted); font-size: var(--fs-sm); }
    .cpc-nota { color: var(--text-muted); font-size: var(--fs-sm); padding: var(--sp-2) 0; }
    .cpc-error { color: var(--bad-fg); font-size: var(--fs-sm); }
    tr.cpc-sel > td { background: var(--overlay-selected); }
    .cpc-resumen { list-style: none; margin: var(--sp-2) 0 var(--sp-3); padding: 0; display: grid; gap: var(--sp-1); }
    .cpc-resumen li { display: flex; flex-wrap: wrap; gap: var(--sp-2); align-items: baseline; }
    .cpc-num { font-variant-numeric: tabular-nums; }
    .cpc-historial { margin-top: var(--sp-3); }
    .cpc-historial summary { cursor: pointer; font-size: var(--fs-sm); color: var(--text-muted); }
    @media (pointer: coarse) { .cpc-historial summary { min-height: var(--tap-min); display: flex; align-items: center; } }
    .cpc-peek { display: flex; flex-direction: column; gap: var(--sp-5); }
    .cpc-estado { display: flex; align-items: center; gap: var(--sp-3); flex-wrap: wrap; }
    .cpc-datos { display: grid; gap: var(--sp-2); margin: 0; }
    .cpc-datos > div { display: grid; grid-template-columns: 9rem 1fr; gap: var(--sp-3); }
    .cpc-datos dt { color: var(--text-muted); font-size: var(--fs-sm); }
    .cpc-datos dd { margin: 0; }
    .cpc-h2 { font-size: var(--fs-body); font-weight: 600; margin: 0 0 var(--sp-1); }
    .cpc-nuevo { font-weight: 600; }
    .cpc-h3 { font-size: var(--fs-sm); font-weight: 600; margin: var(--sp-3) 0 var(--sp-1); }
    .cpc-teclas { list-style: none; margin: 0; padding: 0; }
    .cpc-teclas li { padding: var(--sp-2) 0; border-bottom: 1px solid var(--border-color); }
    .cpc-teclas dl { display: grid; grid-template-columns: 4rem 5rem 6rem 1fr; gap: var(--sp-2); margin: 0; }
    .cpc-teclas dt { color: var(--text-muted); font-size: var(--fs-sm); }
    .cpc-teclas dd { margin: 0; font-variant-numeric: tabular-nums; }
    .cpc-medias { font-size: var(--fs-sm); }
    .cpc-medias .pi, .cpc-avisos .pi { color: var(--warn-fg); }
    .cpc-avisos { list-style: none; margin: var(--sp-2) 0; padding: 0; display: grid; gap: var(--sp-1); font-size: var(--fs-sm); }
    .cpc-pasos { margin: 0; padding-left: var(--sp-5); display: grid; gap: var(--sp-4); list-style: decimal; }
    .cpc-pasos > li::marker { font-weight: 600; }
    .cpc-doble { grid-column: span 2; }
    .cpc-listo { color: var(--ok-fg); }
    .cpc-a-precios { align-self: flex-start; }
    .cpc-aviso { margin: 0; font-size: var(--fs-sm); }
    .cpc-lista { margin: var(--sp-1) 0 0; padding-left: var(--sp-5); display: grid; gap: var(--sp-1); font-size: var(--fs-sm); font-variant-numeric: tabular-nums; }
    .cpc-hist { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--sp-2); }
    .cpc-hist li { display: flex; flex-wrap: wrap; gap: var(--sp-2); align-items: baseline; }
    .cpc-hist-a { font-weight: 600; }
    .cpc-nota-caja { display: grid; gap: var(--sp-2); }
    .cpc-acciones { display: flex; flex-wrap: wrap; gap: var(--sp-2); align-items: center; }
    .cpc-acciones--pie { position: sticky; bottom: 0; padding: var(--sp-3) 0 calc(var(--sp-3) + env(safe-area-inset-bottom)); background: var(--card-bg); border-top: 1px solid var(--border-color); }
    .cpc-lejos { margin-left: auto; }
    @container densetable (max-width: 34rem) { .cpc-datos > div { grid-template-columns: 1fr; gap: 0; } }
  `],
})
export class ComprasCambiosPrecioComponent implements OnInit {
  private readonly svc = inject(CambiosPrecioService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(MessageService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly notaTxt = viewChild<ElementRef<HTMLTextAreaElement>>('notaTxt');

  readonly queCambia = queCambia;
  readonly queSigue = queSigue;
  readonly comparacion = comparacionTexto;
  readonly fechaMx = fechaMx;
  readonly haceCuanto = haceCuanto;
  readonly unidadTexto = unidadTexto;
  readonly pesos = pesos;
  readonly markupPorTeclear = markupPorTeclear;
  readonly aMedias = aMediasTexto;
  readonly conDetalle = signal(false);

  readonly estado = signal<ProductPriceChangeStatus>('proposed');
  readonly q = signal('');
  readonly datos = signal<ProductPriceChangeListDto | null>(null);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly cargadoEn = signal<Date | null>(null);
  readonly sel = signal<ProductPriceChangeDetailDto | null>(null);
  readonly cargandoDetalle = signal(false);
  readonly detalleError = signal<string | null>(null);
  readonly nota = signal<Nota>(null);
  readonly enviando = signal(false);

  private tiene(p: Permission): boolean {
    return this.auth.user()?.permissions?.[p] === true;
  }
  readonly puedeProponer = computed(() => this.tiene(Permission.COMMERCIAL_PRICE_CHANGE_PROPONER));
  readonly puedeAprobar = computed(() => this.tiene(Permission.COMMERCIAL_PRICE_CHANGE_APROBAR));

  /** Lo que espera decisión, del más antiguo al más nuevo; lo ya decidido, lo más reciente primero. */
  readonly orden = computed(() => (this.estado() === 'proposed' ? 1 : -1));

  /** La fila del cambio abierto: la tabla la marca y las flechas siguen desde ahí (Enter abre la que tiene el foco). */
  readonly filaSel = computed(() => {
    const id = this.sel()?.id;
    return (id && this.datos()?.items.find((c) => c.id === id)) || null;
  });

  readonly filtrados = computed<ProductPriceChangeSummaryDto[]>(() =>
    filtrarPorBusqueda(this.datos()?.items ?? [], this.q(), (c) => [c.folio, c.product_code, c.description, c.reason, c.proposed_by]));

  readonly opcionesEstado = computed<SegOption[]>(() => {
    const n = this.datos()?.by_status;
    return ESTADOS_DEL_FILTRO
      // «Visto en Kepler» llega con la comparación contra el Concentrador: sin ninguno, no se ofrece.
      .filter((s) => s !== 'captured' || (n?.captured ?? 0) > 0)
      .map((s) => ({ label: ESTADO_TEXTO[s], value: s, count: n ? n[s] : undefined }));
  });

  readonly kpis = computed<MetricStripItem[]>(() => {
    const d = this.datos();
    const pendientes = d?.by_status.proposed ?? 0;
    // Los que propuso quien mira no los decide él: se dice cuántos son, si la lista está completa en pantalla.
    const completa = this.estado() === 'proposed' && !!d && d.total === d.items.length;
    const mios = completa ? d.items.filter((c) => c.proposed_by_me).length : 0;
    const items: MetricStripItem[] = [{ label: 'Por aprobar', value: pendientes, format: 'number', ...(mios ? { sub: `${mios} los propusiste tú` } : {}) }];
    // El más antiguo sólo se afirma si la lista «Por aprobar» está completa en pantalla.
    if (this.estado() === 'proposed' && d && d.total === d.items.length && d.items.length) {
      const viejo = [...d.items].sort((a, b) => a.proposed_at.localeCompare(b.proposed_at))[0];
      items.push({ label: 'Espera desde', value: haceCuanto(viejo.proposed_at), format: 'text', sub: viejo.folio, drill: 'antiguo', drillLabel: `Ver el cambio ${viejo.folio}` });
    }
    return items;
  });

  readonly vacioTitulo = computed(() => (this.estado() === 'proposed' ? 'Nada pendiente' : `Ningún cambio ${ESTADO_TEXTO[this.estado()].toLowerCase()}`));

  readonly plan = computed<RenglonDelPlan[]>(() => {
    const c = this.sel();
    if (c?.kind === 'volume') return agruparNiveles(c.servers);
    if (c?.kind === 'price_sheet') return detalleDelPlan(c.servers, c.units, c.supplier_names);
    return c ? agruparPlan(c.servers, c.units, c.supplier_names) : [];
  });
  readonly lasQueCambian = computed(() => this.plan().filter((r) => !r.historial));
  readonly historial = computed(() => this.plan().filter((r) => r.historial));
  /** `[CPK.1.6]` La columna «En Kepler» aparece en cuanto el testigo vio algo de este cambio. */
  readonly conKepler = computed(() => { const c = this.sel(); return !!c && seComparaConKepler(c.servers); });
  readonly columnasDelPlan = computed(() => (this.conKepler() ? 5 : 4));
  /** `[CPK.1.6]` Aprobado y a medias en Kepler: dónde ya está igual, dónde distinto y dónde falta. */
  readonly avance = computed(() => {
    const c = this.sel();
    if (c?.status !== 'approved' || c.kind === 'price_sheet') return null;
    return c.kind === 'volume' ? avanceDeVolumen(c.servers) : avanceEnKepler(c.servers);
  });
  /** Capturaron lo aprobado sin volver a teclear el porcentaje: Kepler dejó el precio anterior. */
  readonly otroPrecio = computed(() => { const c = this.sel(); return c?.kind === 'volume' || c?.kind === 'price_sheet' ? precioQueQuedo(c.servers) : null; });
  readonly esVolumen = computed(() => this.sel()?.kind === 'volume');
  /** `[CPK.1.7.5]` La escala para capturarla, sólo cuando ya se puede capturar. */
  readonly porTeclear = computed(() => { const c = this.sel(); return c?.status === 'approved' && c.kind === 'volume' ? c.volume?.scales ?? [] : []; });
  readonly bloques = computed(() => { const c = this.sel(); return c?.sheet ? bloquesDelCambio(c.sheet, c.volume, c.units) : []; });
  /** `[CPK.1.8.5]` Las capturas en orden, cuando ya se puede capturar. */
  readonly pasos = computed(() => { const c = this.sel(); return c?.status === 'approved' ? pasosDeCaptura(c.sheet, c.volume, c.capture, c.units) : []; });
  /** También si se canceló a la mitad: Kepler se quedó así. */
  readonly masCaros = computed(() => masCaros(this.sel()?.capture));
  readonly publicados = computed(() => (this.sel()?.volume?.published ?? []).map(publicadoTexto));
  /** Los avisos que vio quien propuso: quien aprueba decide con lo mismo. */
  readonly avisos = computed(() => avisosDelPlan(this.sel()?.servers ?? []));
  /** Los precios por volumen: conservan el markup de su tramo, y cuántos se mueven un centavo por redondeo. */
  readonly notaTramos = computed(() => { const c = this.sel(); return c && c.kind !== 'volume' && c.kind !== 'price_sheet' ? notaDeTramos(c.servers) : null; });
  /** Arriba del plan, sólo lo que cambia de la ficha: antes, después y cuánto se mueve. */
  readonly resumen = computed<LineaDelResumen[]>(() => {
    const c = this.sel();
    return c ? resumenDelPlan(c.servers, c.units) : [];
  });
  /** Lo rechazado, cancelado o vencido no cambia nada: se dice que es lo que se propuso. */
  readonly tituloDelPlan = computed(() => {
    const s = this.sel()?.status;
    if (s === 'proposed' || s === 'approved') return 'Lo que cambia en Kepler';
    if (s === 'captured') return 'Lo que cambió en Kepler';
    return 'Lo que se propuso';
  });
  readonly impuestos = computed(() => {
    const c = this.sel();
    return c ? impuestosDelPrecio(c.iva, c.ieps) : '';
  });

  readonly puedeDecidir = computed(() => {
    const c = this.sel();
    return !!c && c.status === 'proposed' && !c.proposed_by_me && this.puedeAprobar();
  });
  readonly puedeCancelar = computed(() => {
    const c = this.sel();
    return !!c && (c.status === 'proposed' || c.status === 'approved') && (c.proposed_by_me || this.puedeAprobar());
  });

  ngOnInit(): void {
    const qp = this.route.snapshot.queryParamMap;
    const e = qp.get('estado') as ProductPriceChangeStatus | null;
    if (e && ESTADOS_DEL_FILTRO.includes(e)) this.estado.set(e);
    this.q.set(qp.get('q') ?? '');
    this.cargar();
    const id = qp.get('cambio');
    if (id) this.abrir(id);
  }

  cargar(): void {
    this.cargando.set(true);
    this.error.set(null);
    this.svc.lista({ status: this.estado(), limit: TOPE_DE_LA_LISTA }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => { this.datos.set(d); this.cargadoEn.set(new Date()); this.cargando.set(false); },
      error: (e) => { this.error.set(motivoDelCambio(e, 'ver los cambios de precio')); this.cargando.set(false); },
    });
  }

  cambiarEstado(v: string): void {
    this.estado.set(v as ProductPriceChangeStatus);
    this.datos.set(null);
    this.guardarEnDireccion();
    this.cargar();
  }

  buscar(v: string): void {
    this.q.set(v);
    this.guardarEnDireccion();
  }

  estadoTexto(s: ProductPriceChangeStatus): string {
    return ESTADO_TEXTO[s] ?? s;
  }

  sucursales(r: RenglonDelPlan): string {
    return sucursalesTexto(r.sucursales, this.sel()?.servers.length ?? 0);
  }

  abrir(id: string): void {
    this.nota.set(null);
    this.conDetalle.set(false);
    this.detalleError.set(null);
    this.cargandoDetalle.set(true);
    this.svc.detalle(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => { this.sel.set(d); this.cargandoDetalle.set(false); this.guardarEnDireccion(); },
      error: (e) => { this.detalleError.set(motivoDelCambio(e, 'ver los cambios de precio')); this.cargandoDetalle.set(false); },
    });
  }

  cerrar(): void {
    this.sel.set(null);
    this.nota.set(null);
    this.guardarEnDireccion();
  }

  irAlMasAntiguo(): void {
    const d = this.datos();
    if (!d?.items.length) return;
    this.abrir([...d.items].sort((a, b) => a.proposed_at.localeCompare(b.proposed_at))[0].id);
  }

  irANuevo(): void {
    void this.router.navigate(['/compras/catalogo/cambios/nuevo']);
  }

  /** Rechazar o cancelar piden por qué: el foco va directo a la nota. */
  pedirNota(accion: 'rechazar' | 'cancelar'): void {
    this.nota.set({ accion, texto: '' });
    afterNextRender(() => this.notaTxt()?.nativeElement.focus(), { injector: this.injector });
  }

  escribirNota(t: string): void {
    const n = this.nota();
    if (n) this.nota.set({ ...n, texto: t });
  }

  aprobar(): void {
    const c = this.sel();
    if (!c || this.enviando()) return;
    this.enviando.set(true); // síncrono en el primer clic: el doble clic no repite
    this.svc.aprobar(c.id).subscribe({ next: (r) => this.resuelto(r, true), error: (e) => this.fallo(e, 'aprobar cambios de precio') });
  }

  confirmarNota(): void {
    const c = this.sel();
    const n = this.nota();
    if (!c || !n || this.enviando()) return;
    this.enviando.set(true);
    const dto = { note: n.texto.trim() };
    const pedido = n.accion === 'rechazar' ? this.svc.rechazar(c.id, dto) : this.svc.cancelar(c.id, dto);
    pedido.subscribe({
      next: (r) => this.resuelto(r, n.accion === 'rechazar'),
      error: (e) => this.fallo(e, n.accion === 'rechazar' ? 'rechazar cambios de precio' : 'cancelar este cambio'),
    });
  }

  /** Resuelto uno: se avisa, se recarga y, en la bandeja, el foco pasa al siguiente que espera decisión. */
  private resuelto(r: ProductPriceChangeActionResultDto, pasarAlSiguiente: boolean): void {
    this.enviando.set(false);
    this.nota.set(null);
    const vencido = r.outcome === 'expired';
    this.toast.add({
      severity: vencido ? 'warn' : 'success',
      summary: vencido ? `${r.folio} se venció` : `${r.folio}: ${ESTADO_TEXTO[r.status].toLowerCase()}`,
      detail: vencido ? 'Kepler cambió desde que se propuso. Propónlo de nuevo.' : r.message,
    });
    const siguiente = pasarAlSiguiente && this.estado() === 'proposed'
      ? [...(this.datos()?.items ?? [])].sort((a, b) => a.proposed_at.localeCompare(b.proposed_at)).find((x) => x.id !== r.id && x.status === 'proposed' && !x.proposed_by_me)
      : undefined;
    this.cargar();
    if (siguiente) this.abrir(siguiente.id);
    else this.abrir(r.id);
  }

  private fallo(e: unknown, accion: string): void {
    this.enviando.set(false);
    this.toast.add({ severity: 'error', summary: 'No se guardó la decisión', detail: motivoDelCambio(e, accion) });
  }

  private guardarEnDireccion(): void {
    const params: Record<string, string> = {};
    if (this.estado() !== 'proposed') params['estado'] = this.estado();
    if (this.q().trim()) params['q'] = this.q().trim();
    const sel = this.sel();
    if (sel) params['cambio'] = sel.id;
    const url = this.router.createUrlTree([], { relativeTo: this.route, queryParams: params }).toString();
    this.location.replaceState(url);
  }
}
