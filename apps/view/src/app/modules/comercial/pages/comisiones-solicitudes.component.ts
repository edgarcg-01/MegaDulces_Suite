import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { SelectModule } from 'primeng/select';
import { TextareaModule } from 'primeng/textarea';
import { warehouseName } from '@megadulces/contracts';
import { forkJoin } from 'rxjs';
import { Permission } from '../../../core/constants/permissions';
import { nombrePropio } from '@megadulces/contracts/personas/nombre-propio';
import { PermissionsService } from '../../../core/services/permissions.service';
import { PageTabsComponent } from '../../../shared/components/page-tabs/page-tabs.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { ContextHelpComponent } from '../../../shared/context-help/context-help.component';
import { ManualLinkComponent } from '../../../shared/components/manual-link/manual-link.component';
import { RUTA_DIRECTA_TABS } from '../ruta-directa-tabs';
import { tabsDeComisiones } from './comisiones-tabs';
import { dia, money, motivoComisiones, ordenarFilas, zonaCorta } from './comisiones-comun';
import type { ErrorHttpLike } from '../../almacen/shared/http-motivo';
import {
  claveDeRenglon, destinoTecleado, difiereDelDestino, emparejar, explicacionVigente, montoSuite, MOTIVOS_RD, motivoTxt,
  pideExplicacion, solicitudesQueGeneraria, sugerirPareja, sumaTecleada,
  type DestinoTecleado, type Familia, type Par, type SolicitudSuite, type VistaPreviaSuite,
} from './comisiones-solicitudes.logic';
import {
  ComercialService, type CatalogoDestinoRD, type CommissionBoardRow, type CotejoRD, type DestinoRD, type DestinosRD,
  type ExplicacionRD, type MotivoDiferenciaRD, type SolicitudTecleadaRD,
} from '../comercial.service';

/** Un renglón de la comparación, plano para que la tabla lo ordene por cualquier columna de dinero. */
interface FilaComparada {
  /** `[RD.C2.5]` La llave con que se guarda su explicación. */
  clave: string;
  grupo: string;
  ruta: string;
  persona: string;
  suite: number | null;
  porQueNo: string | null;
  tecleado: number | null;
  line_no: number | null;
  proofId: string | null;
  diferencia: number | null;
  veredicto: Par['veredicto'];
  porOrden: boolean;
  pide: boolean;
  explicacion: ExplicacionRD | null;
  /** vigente = explicada con estos montos; otros_montos = se explicó, pero los montos ya cambiaron. */
  estado: 'vigente' | 'otros_montos' | null;
  /** Lo que dice la columna Lectura. Sin pareja elegida no se comparó nada, y eso dice. */
  lectura: string;
}

const SIN_COMPARAR = 'Sin comparar';

interface GrupoComparado {
  s: SolicitudSuite;
  filas: FilaComparada[];
  tecleadoTotal: number | null;
  diferencia: number | null;
  /** Los que piden explicación y no la tienen vigente. */
  porExplicar: number;
  explicadas: number;
  /** `[RD.C2.6]` A dónde va esta solicitud en esta catorcena, o null si nadie lo ha decidido. */
  destino: DestinoRD | null;
  /** Con qué destino se tecleó la solicitud con la que se compara, o null si no tiene pareja. */
  tecleadoDestino: DestinoTecleado | null;
  /** Qué no coincide entre la regla y lo tecleado; vacío = coincide; null = falta un lado. */
  difiereDestino: string[] | null;
}

/**
 * `[RD.C3.11]` Las solicitudes de gasto de una catorcena: lo que la Suite armaría con la corrida,
 * junto a lo que Prevención tecleó. Ensayo: nada va a Kepler.
 * `[RD.C3.12]` Lo que se decide aquí se guarda: con qué tecleada se compara cada solicitud y por
 * qué difiere cada renglón, con quién y cuándo. Lo guarda quien tiene la llave de explicar
 * diferencias; quien sólo ve, lo lee.
 *
 * Ficha de pantalla (tipo `detalle`: una catorcena):
 *  1. Ve, en orden: la catorcena y cuántos renglones faltan por explicar; cada solicitud de la
 *     Suite (zona y tipo) con sus renglones frente a los tecleados y el porqué de cada diferencia;
 *     lo tecleado sin pareja; los supervisores, que ninguna solicitud paga.
 *  2. No ve: el detalle del cálculo (vive en Catorcena).
 * `[RD.C3.13]` Cada solicitud dice a dónde va (sucursal, proyecto y departamento de Kepler, con su
 * nombre) y si lo tecleado usó otro; quien tiene la llave de decidirlo lo cambia desde esta catorcena.
 *  3. Alcance: la catorcena se elige arriba y queda en la dirección; la tabla se apila a 390 px;
 *     explicar es un botón por renglón que abre un diálogo con teclado.
 *  4. Ligas: viene de la catorcena calculada; cada tecleada dice su folio y su gasto en Kepler.
 *  5. Le toca: sí; Prevención la usa para pagar y explica aquí lo que no cuadra.
 *
 * ⛔ El renglón tecleado no dice a quién se paga: la pareja de una solicitud la elige la persona, y
 * dentro de ella los renglones se ponen frente a las rutas por centavo y luego por orden. Se dice.
 */
@Component({
  selector: 'app-comisiones-solicitudes',
  standalone: true,
  imports: [RouterLink, ButtonModule, PageTabsComponent, ContextHelpComponent, ManualLinkComponent, LoadStateComponent, FreshnessPillComponent, SucursalPipe, FormsModule, TableModule, DialogModule, SelectModule, TextareaModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './comisiones.css',
  styles: [`
    :host { display: block; }
    .sl-elige { display: flex; flex-direction: column; gap: var(--sp-1); font-size: var(--fs-sm); color: var(--text-muted); width: min(26rem, 100%); }
    .sl-estado { display: flex; flex-wrap: wrap; gap: var(--sp-1) var(--sp-3); align-items: baseline; margin: 0 0 var(--sp-5);
      padding: var(--sp-3) var(--sp-4); border: 1px solid var(--border-color); border-radius: var(--r-md); background: var(--card-bg); font-size: var(--fs-body); }
    .sl-estado strong { color: var(--text-main); }
    .sl-sol { margin: 0 0 var(--sp-6); }
    .sl-sol-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: var(--sp-2) var(--sp-4); margin-bottom: var(--sp-2); }
    .sl-sol-head h2 { margin: 0; font-size: var(--fs-h3); font-weight: var(--fw-bold); color: var(--text-main); }
    .sl-sol-head p { margin: var(--sp-1) 0 0; }
    .sl-num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .sl-no { color: var(--text-muted); }
    /* Una sola caja por celda: apilada en celular, cada pieza suelta era una columna y el motivo se salía. */
    .sl-celda { display: block; min-width: 0; white-space: normal; }
    @container densetable (max-width: 34rem) { .sl-celda { text-align: right; } }
    .sl-lectura { display: inline-flex; gap: var(--sp-1); align-items: baseline; }
    .sl-lectura.difiere { font-weight: var(--fw-bold); color: var(--text-main); }
    .sl-nota { display: block; font-size: var(--fs-xs); color: var(--text-muted); }
    .sl-vieja { text-decoration: line-through; color: var(--text-muted); }
    .sl-explica { margin-top: var(--sp-1); }
    tfoot td { font-weight: var(--fw-bold); }
    .sl-destino { display: flex; flex-direction: column; align-items: flex-start; gap: var(--sp-1); margin-top: var(--sp-2); font-size: var(--fs-body); color: var(--text-main); }
    .sl-aviso { display: inline-flex; gap: var(--sp-1); align-items: baseline; font-size: var(--fs-sm); color: var(--warn-soft-fg); font-weight: var(--fw-bold); }
  `],
  template: `
    <div class="cm-page">
      <app-page-tabs [tabs]="tabsRD" />
      <app-page-tabs [tabs]="tabsComisiones" variant="underline" ariaLabel="Secciones de comisiones" />
      <header class="cm-head">
        <div>
          <a pButton severity="secondary" [text]="true" size="small" class="cm-volver" routerLink="/comercial/comisiones" [queryParams]="volverA()">
            <i class="pi pi-arrow-left" aria-hidden="true"></i> {{ volverTxt() }}</a>
          <h1>Solicitudes de gasto</h1>
          <p class="cm-sub">Lo que la Suite pediría, frente a lo que tecleó Prevención. Esta pantalla sólo compara: no escribe en Kepler.</p>
        </div>
        <div class="cm-head-der">
        @if (catorcenas().length) {
          <span class="cm-year"><span id="sl-cat">Catorcena</span>
            <p-select [options]="opCatorcena()" optionLabel="label" optionValue="value" [ngModel]="periodoId()"
                      (ngModelChange)="elegir($event)" ariaLabelledBy="sl-cat" size="small" appendTo="body" />
          </span>
        }
        <app-freshness-pill measures="fetch" [since]="leidoEn()" />
        <app-manual-link manual="comisiones" titulo="Solicitudes de gasto" ancla="paso-8" />
        <app-context-help topic="comisiones-rd" />
        </div>
      </header>

      <app-load-state [loading]="cargando()" [error]="err()" (retry)="cargar()"
                      errorTitle="No se pudieron leer las solicitudes"
                      [isEmpty]="!catorcenas().length"
                      emptyIcon="pi-file" emptyTitle="Ninguna catorcena calculada"
                      emptyHint="Cuando se calcule una en Pagar la catorcena, aquí se compara con lo tecleado.">
        @if (vista(); as v) {
          <p class="sl-estado" role="status">
            <span>La Suite pediría <strong>{{ queSePiden() }}</strong> {{ queSePiden() === 1 ? 'solicitud' : 'solicitudes' }} por <strong>{{ money(totalSuite()) }}</strong>, sólo choferes.</span>
            <span>Prevención tecleó <strong>{{ validas().length }}</strong> por <strong>{{ money(totalTecleado()) }}</strong>; ahí puede venir telemarketing, que la Suite no calcula.</span>
            <span>Todo sin impuestos.</span>
            @if (emparejadas()) {
              <span><strong>{{ explicar() }}</strong> {{ explicar() === 1 ? 'renglón' : 'renglones' }} por explicar.</span>
            } @else if (puedeConciliar()) {
              <span>Elige con qué solicitud tecleada se compara cada una.</span>
            } @else {
              <span>Nadie ha elegido con qué solicitud tecleada se compara cada una.</span>
            }
            @if (sinDestino()) {
              <span><strong>{{ sinDestino() }}</strong> {{ sinDestino() === 1 ? 'solicitud' : 'solicitudes' }} sin decidir a dónde va.</span>
            }
            @if (!puedeConciliar()) {
              <span class="cm-muted">Sólo lectura: explicar diferencias pide su propio permiso.</span>
            }
          </p>
          @if (errGuardar(); as e) {
            <p class="cm-err" role="alert"><i class="pi pi-times-circle" aria-hidden="true"></i> {{ e }}</p>
          }

          @for (g of grupos(); track g.s.clave; let i = $index) {
            <section class="sl-sol" [attr.aria-labelledby]="'sl-t-' + i">
              <div class="sl-sol-head">
                <div>
                  <h2 [id]="'sl-t-' + i">{{ zonaCorta(g.s.zona) }} · {{ familiaTxt(g.s.familia) }}</h2>
                  <p class="cm-muted cm-micro">
                    @if (g.s.generados) {
                      La Suite pediría {{ g.s.generados }} {{ g.s.generados === 1 ? 'renglón' : 'renglones' }} por {{ money(g.s.total) }}, sin impuestos.
                    } @else {
                      La Suite no pediría esta solicitud: {{ g.s.renglones.length === 1 ? 'la ruta' : 'las rutas' }} {{ rutasDe(g) }} no {{ g.s.renglones.length === 1 ? 'cobra' : 'cobran' }}.
                    }
                  </p>
                  @if (g.s.generados || g.destino) {
                  <div class="sl-destino">
                    @if (g.destino; as d) {
                      <span>Se pide en <strong>{{ d.sucursal | sucursal }}</strong> · proyecto <strong>{{ d.project_name || d.project_code }}</strong> ({{ d.project_code }})
                        · departamento <strong>{{ d.department_name || d.department_code }}</strong> ({{ d.department_code }})</span>
                      <span class="sl-nota">Desde la catorcena {{ d.period_no ?? '—' }}, lo decidió {{ d.created_by_name || 'alguien sin nombre' }} el {{ dia(d.created_at) }}@if (d.note) { · «{{ d.note }}» }</span>
                      @if (d.otro_ano) {
                        <span class="sl-aviso" role="note"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ d.otro_ano }}.</span>
                      }
                    } @else {
                      <span class="sl-no">Falta decidir en qué sucursal, proyecto y departamento se pide.</span>
                    }
                    @if (g.difiereDestino?.length && g.tecleadoDestino; as td) {
                      <span class="sl-aviso" role="note"><i class="pi pi-exclamation-circle" aria-hidden="true"></i>
                        Se tecleó con otro destino ({{ g.difiereDestino!.join(', ') }}): {{ td.sucursal | sucursal }} · {{ nombresDe(td.proyectos, 'p') }} · {{ nombresDe(td.departamentos, 'd') }}</span>
                    } @else if (g.difiereDestino && !g.difiereDestino.length) {
                      <span class="sl-nota"><i class="pi pi-check" aria-hidden="true"></i> Lo tecleado usó este mismo destino.</span>
                    }
                    @if (puedeImputar()) {
                      <button type="button" pButton severity="secondary" [text]="true" size="small" (click)="abrirDestino(g)"
                              [attr.aria-label]="(g.destino ? 'Cambiar a dónde va ' : 'Decidir a dónde va ') + zonaCorta(g.s.zona) + ', ' + familiaTxt(g.s.familia)">
                        {{ g.destino ? 'Cambiar destino' : 'Decidir a dónde va' }}
                      </button>
                    }
                  </div>
                  }
                </div>
                <div class="sl-elige"><span [id]="'sl-par-' + i">Se compara con</span>
                  <p-select [options]="opPareja()[g.s.clave] ?? []" optionLabel="label" optionValue="value" optionDisabled="disabled"
                            [ngModel]="pareja()[g.s.clave] ?? null" (ngModelChange)="emparejarCon(g.s.clave, $event ?? '')"
                            [disabled]="!puedeConciliar() || guardandoPareja() === g.s.clave"
                            placeholder="Ninguna" [showClear]="!!pareja()[g.s.clave]" [ariaLabelledBy]="'sl-par-' + i"
                            size="small" appendTo="body" [fluid]="true" />
                  @if (guardandoPareja() === g.s.clave) {
                    <span class="sl-nota" role="status">Guardando…</span>
                  } @else if (parejaInfo()[g.s.clave]; as pi) {
                    <span class="sl-nota">{{ pareja()[g.s.clave] ? 'Elegida' : 'Quitada' }} por {{ pi.created_by_name || 'alguien sin nombre' }} el {{ dia(pi.created_at) }}</span>
                  } @else if (puedeConciliar() && sugeridas()[g.s.clave]; as sg) {
                    <button type="button" pButton severity="secondary" [text]="true" size="small" (click)="emparejarCon(g.s.clave, sg.proof_id)">
                      Usar {{ sg.nombre }}: {{ sg.coinciden }} renglones iguales
                    </button>
                  }
                </div>
              </div>
              <!-- Sin pareja elegida no hay contra qué comparar: sólo se pinta lo que la Suite pediría. -->
              @if (g.s.generados || g.tecleadoTotal != null) {
              <div class="cm-table-wrap dt-scope">
                <p-table [value]="g.filas" dataKey="clave" size="small" [rowHover]="true" [customSort]="true" (sortFunction)="ordenar($event)" selectionMode="single" [(selection)]="filaSel"
                         class="surf-table surf-table--plain dt-stack">
                  <ng-template #header>
                    <tr>
                      <th scope="col" pSortableColumn="ruta">Ruta <p-sort-icon field="ruta" /></th>
                      <th scope="col" pSortableColumn="persona">Quién cobra <p-sort-icon field="persona" /></th>
                      <th scope="col" class="comm-num" pSortableColumn="suite">La Suite pagaría <p-sort-icon field="suite" /></th>
                      @if (g.tecleadoTotal != null) {
                      <th scope="col" class="comm-num" pSortableColumn="tecleado">Se tecleó <p-sort-icon field="tecleado" /></th>
                      <th scope="col" class="comm-num" pSortableColumn="diferencia">Diferencia <p-sort-icon field="diferencia" /></th>
                      <th scope="col" pSortableColumn="lectura">Lectura <p-sort-icon field="lectura" /></th>
                      <th scope="col">Por qué difiere</th>
                      }
                    </tr>
                  </ng-template>
                  <ng-template #body let-f>
                    <tr [pSelectableRow]="f">
                      <td data-label="Ruta">{{ f.ruta }}</td>
                      <td data-label="Quién cobra">{{ f.persona }}</td>
                      <td data-label="La Suite pagaría" class="comm-num sl-num">
                        @if (f.porQueNo) { <span class="sl-celda"><span class="sl-no">No se paga</span><span class="sl-nota">{{ f.porQueNo }}</span></span> }
                        @else if (f.suite != null) { {{ money(f.suite) }} }
                        @else { — }
                      </td>
                      @if (g.tecleadoTotal != null) {
                      <td data-label="Se tecleó" class="comm-num sl-num">
                        @if (f.tecleado != null) { <span class="sl-celda">{{ money(f.tecleado) }}<span class="sl-nota">renglón {{ f.line_no }}</span></span> }
                        @else { — }
                      </td>
                      <td data-label="Diferencia" class="comm-num sl-num">{{ f.diferencia == null ? '—' : conSigno(f.diferencia) }}</td>
                      <td data-label="Lectura"><span class="sl-celda">
                        <span class="sl-lectura" [class.difiere]="f.veredicto === 'difiere'">
                          <i [class]="iconoDe(f.lectura === SIN_COMPARAR ? 'solo_suite' : f.veredicto)" aria-hidden="true"></i>{{ f.lectura }}
                        </span>
                        @if (f.porOrden) { <span class="sl-nota">puesto por el orden de captura</span> }
                      </span></td>
                      <td data-label="Por qué difiere"><span class="sl-celda">
                        @if (f.explicacion && f.estado) {
                          <span [class.sl-vieja]="f.estado === 'otros_montos'">{{ motivoTxt(f.explicacion.reason_code) }}</span>
                          @if (f.explicacion.note) { <span class="sl-nota">«{{ f.explicacion.note }}»</span> }
                          <span class="sl-nota">
                            @if (f.estado === 'otros_montos') { <i class="pi pi-exclamation-triangle" aria-hidden="true"></i> Se explicó con otros montos · }
                            {{ f.explicacion.created_by_name || 'alguien sin nombre' }}, {{ dia(f.explicacion.created_at) }}
                          </span>
                        } @else if (f.pide && emparejadaG(g.s.clave)) {
                          <span class="sl-no">Sin explicar</span>
                        } @else { — }
                        @if (puedeConciliar() && emparejadaG(g.s.clave) && (f.pide || f.explicacion)) {
                          <button type="button" pButton severity="secondary" [text]="true" size="small" (click)="abrirExplicar(f)"
                                  [attr.aria-label]="(f.explicacion ? 'Cambiar la explicación de ' : 'Explicar ') + (f.ruta !== '—' ? 'la ruta ' + f.ruta : 'el renglón ' + f.line_no)">
                            {{ f.explicacion ? 'Cambiar' : 'Explicar' }}
                          </button>
                        }
                      </span></td>
                      }
                    </tr>
                  </ng-template>
                  <ng-template #footer>
                    <tr>
                      <td data-label="Ruta">Total</td>
                      <td data-label="Quién cobra">{{ g.s.generados }} de {{ g.s.renglones.length }} rutas</td>
                      <td data-label="La Suite pagaría" class="comm-num sl-num">{{ money(g.s.total) }}</td>
                      @if (g.tecleadoTotal != null) {
                      <td data-label="Se tecleó" class="comm-num sl-num">{{ g.tecleadoTotal == null ? '—' : money(g.tecleadoTotal) }}</td>
                      <td data-label="Diferencia" class="comm-num sl-num">{{ g.diferencia == null ? '—' : conSigno(g.diferencia) }}</td>
                      <td data-label="Lectura">{{ g.tecleadoTotal == null ? 'Sin comparar' : g.porExplicar + ' por explicar' }}</td>
                      <td data-label="Por qué difiere">{{ g.tecleadoTotal == null ? '' : g.explicadas + ' explicadas' }}</td>
                      }
                    </tr>
                  </ng-template>
                </p-table>
              </div>
              }
            </section>
          }

          <section class="sl-sol" aria-labelledby="sl-sin">
            <div class="sl-sol-head">
              <div>
                <h2 id="sl-sin">Tecleadas sin pareja</h2>
                <p class="cm-muted cm-micro">Telemarketing no lo calcula la Suite: sus solicitudes quedan aquí.</p>
              </div>
            </div>
            @if (sinPareja().length) {
              <div class="cm-table-wrap dt-scope">
                <p-table [value]="sinPareja()" dataKey="proof_id" size="small" [rowHover]="true" [customSort]="true" (sortFunction)="ordenar($event)" selectionMode="single" [(selection)]="filaSel" class="surf-table surf-table--plain dt-stack">
                  <ng-template #header>
                    <tr>
                      <th scope="col" pSortableColumn="folio_solicitud">Solicitud <p-sort-icon field="folio_solicitud" /></th>
                      <th scope="col" pSortableColumn="sucursal">Sucursal <p-sort-icon field="sucursal" /></th>
                      <th scope="col" pSortableColumn="created_at">Capturada <p-sort-icon field="created_at" /></th>
                      <th scope="col">Nota</th>
                      <th scope="col" class="comm-num" pSortableColumn="nRenglones">Renglones <p-sort-icon field="nRenglones" /></th>
                      <th scope="col" class="comm-num" pSortableColumn="importe">Importe, sin impuestos <p-sort-icon field="importe" /></th>
                      <th scope="col">Gasto en Kepler</th>
                    </tr>
                  </ng-template>
                  <ng-template #body let-t>
                    <tr [pSelectableRow]="t">
                      <td data-label="Solicitud">{{ t.folio_solicitud || 'Sin folio' }}@if (t.status === 'rechazada') { <span class="sl-nota">rechazada</span> }</td>
                      <td data-label="Sucursal">{{ t.sucursal | sucursal }}</td>
                      <td data-label="Capturada">{{ dia(t.created_at) }}</td>
                      <td data-label="Nota">{{ t.comentarios || '—' }}</td>
                      <td data-label="Renglones" class="comm-num">{{ t.nRenglones }}</td>
                      <td data-label="Importe, sin impuestos" class="comm-num sl-num">{{ money(t.importe) }}</td>
                      <td data-label="Gasto en Kepler">{{ t.kepler_expense_folio || '—' }}</td>
                    </tr>
                  </ng-template>
                  <ng-template #footer>
                    <tr>
                      <td data-label="Solicitud">Total</td>
                      <td data-label="Sucursal">{{ sinPareja().length }} solicitudes</td>
                      <td data-label="Capturada"></td><td data-label="Nota"></td>
                      <td data-label="Renglones" class="comm-num">{{ renglonesSinPareja() }}</td>
                      <td data-label="Importe, sin impuestos" class="comm-num sl-num">{{ money(importeSinPareja()) }}</td>
                      <td data-label="Gasto en Kepler"></td>
                    </tr>
                  </ng-template>
                </p-table>
              </div>
            } @else {
              <p class="cm-muted">Todas las solicitudes tecleadas tienen pareja.</p>
            }
          </section>

          @if (v.supervisores.length) {
            <section class="sl-sol" aria-labelledby="sl-sup">
              <div class="sl-sol-head">
                <div>
                  <h2 id="sl-sup">Supervisores sin solicitud</h2>
                  <p class="cm-muted cm-micro">Ninguna solicitud de la Suite los incluye: falta definir por dónde se les paga.</p>
                </div>
              </div>
              <div class="cm-table-wrap dt-scope">
                <p-table [value]="v.supervisores" dataKey="persona" size="small" [rowHover]="true" [customSort]="true" (sortFunction)="ordenar($event)" selectionMode="single" [(selection)]="filaSel" class="surf-table surf-table--plain dt-stack">
                  <ng-template #header>
                    <tr>
                      <th scope="col" pSortableColumn="persona">Quién cobra <p-sort-icon field="persona" /></th>
                      <th scope="col">Rutas</th>
                      <th scope="col" class="comm-num" pSortableColumn="monto">A pagar, sin impuestos <p-sort-icon field="monto" /></th>
                    </tr>
                  </ng-template>
                  <ng-template #body let-s>
                    <tr [pSelectableRow]="s">
                      <td data-label="Quién cobra">{{ s.persona }}</td>
                      <td data-label="Rutas">{{ s.rutas.join(', ') }}</td>
                      <td data-label="A pagar, sin impuestos" class="comm-num sl-num">{{ money(s.monto) }}</td>
                    </tr>
                  </ng-template>
                  <ng-template #footer>
                    <tr>
                      <td data-label="Quién cobra">Total</td>
                      <td data-label="Rutas">{{ v.supervisores.length }} personas</td>
                      <td data-label="A pagar, sin impuestos" class="comm-num sl-num">{{ money(v.totalSupervisores) }}</td>
                    </tr>
                  </ng-template>
                </p-table>
              </div>
            </section>
          }
          @if (v.fuera) {
            <p class="cm-muted cm-micro">{{ v.fuera }} {{ v.fuera === 1 ? 'ruta no entra' : 'rutas no entran' }} al cálculo: no son camión o no tienen tipo declarado.</p>
          }
        }
      </app-load-state>

      <p-dialog [visible]="!!editando()" (visibleChange)="$event ? null : cerrarExplicar()" [modal]="true" [draggable]="false"
                [style]="{ width: '32rem' }" [header]="tituloExplicar()">
        @if (editando(); as f) {
          <form class="cm-form" (ngSubmit)="guardarExplicacion(fMotivo())">
            <p class="cm-micro">
              La Suite pagaría {{ f.suite == null ? '—' : money(f.suite) }}; se tecleó {{ f.tecleado == null ? '—' : money(f.tecleado) }}.
              Diferencia {{ f.diferencia == null ? '—' : conSigno(f.diferencia) }}, sin impuestos.
            </p>
            <div class="cm-campo">
              <span id="sl-motivo">Por qué difiere</span>
              <p-select name="motivo" [options]="opMotivo" optionLabel="label" optionValue="value" [ngModel]="fMotivo()"
                        (ngModelChange)="fMotivo.set($event)" placeholder="Elige una razón" ariaLabelledBy="sl-motivo"
                        size="small" appendTo="body" [fluid]="true" />
            </div>
            <label class="cm-campo">
              <span>Nota @if (fMotivo() !== 'other') { <span class="cm-muted">(opcional)</span> }</span>
              <textarea pTextarea name="nota" rows="2" maxlength="500" [ngModel]="fNota()" (ngModelChange)="fNota.set($event)"></textarea>
            </label>
            @if (errExplicar(); as e) {
              <p class="cm-err" role="alert"><i class="pi pi-times-circle" aria-hidden="true"></i> {{ e }}</p>
            }
            <div class="cm-form-pie">
              @if (f.explicacion) {
                <button type="button" pButton severity="secondary" [text]="true" size="small" [disabled]="guardandoExpl()" (click)="guardarExplicacion(null)">Quitar la explicación</button>
              }
              <button type="button" pButton severity="secondary" [text]="true" size="small" (click)="cerrarExplicar()">Cancelar</button>
              <button type="submit" pButton size="small" [disabled]="!explicacionOk() || guardandoExpl()">
                {{ guardandoExpl() ? 'Guardando…' : 'Guardar' }}
              </button>
            </div>
          </form>
        }
      </p-dialog>

      <p-dialog [visible]="!!editDestino()" (visibleChange)="$event ? null : cerrarDestino()" [modal]="true" [draggable]="false"
                [style]="{ width: '36rem' }" [header]="tituloDestino()">
        @if (editDestino(); as g) {
          <form class="cm-form" (ngSubmit)="guardarDestino()">
            <p class="cm-micro">Vale desde esta catorcena, que se paga el {{ dia(payDate()) }}, y para las siguientes hasta que alguien lo cambie. Lo anterior queda en el historial.</p>
            @if (prellenado(); as pr) { <p class="cm-micro cm-muted">{{ pr }}</p> }
            <div class="cm-campo">
              <span id="sl-suc">Sucursal donde se pide</span>
              <p-select name="sucursal" [options]="opSucursal" optionLabel="label" optionValue="value" [ngModel]="dSucursal() || null"
                        (ngModelChange)="elegirSucursal($event)" placeholder="Elige la sucursal" ariaLabelledBy="sl-suc"
                        size="small" appendTo="body" [fluid]="true" />
            </div>
            @if (cargandoCat()) {
              <p class="cm-micro" role="status">Leyendo el catálogo de Kepler…</p>
            } @else if (catalogo()) {
              <div class="cm-campo">
                <span id="sl-proy">Proyecto (presupuesto)</span>
                <p-select name="proyecto" [options]="opProyecto()" optionLabel="label" optionValue="value" optionDisabled="disabled"
                          [ngModel]="dProyecto() || null" (ngModelChange)="dProyecto.set($event ?? '')" [filter]="opProyecto().length > 8"
                          placeholder="Elige el proyecto" ariaLabelledBy="sl-proy" size="small" appendTo="body" [fluid]="true" />
                @if (!proyectosDelAno()) {
                  <span class="sl-aviso" role="note"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
                    Kepler no tiene ningún presupuesto del año en que se paga esta catorcena en esa sucursal: Finanzas tiene que darlos de alta.</span>
                }
              </div>
              <div class="cm-campo">
                <span id="sl-depto">Departamento</span>
                <p-select name="departamento" [options]="opDepto()" optionLabel="label" optionValue="value"
                          [ngModel]="dDepto() || null" (ngModelChange)="dDepto.set($event ?? '')" [filter]="opDepto().length > 8"
                          placeholder="Elige el departamento" ariaLabelledBy="sl-depto" size="small" appendTo="body" [fluid]="true" />
              </div>
            }
            <label class="cm-campo">
              <span>Nota <span class="cm-muted">(opcional)</span></span>
              <textarea pTextarea name="notaDestino" rows="2" maxlength="500" [ngModel]="dNota()" (ngModelChange)="dNota.set($event)"></textarea>
            </label>
            @if (errDestino(); as e) {
              <p class="cm-err" role="alert"><i class="pi pi-times-circle" aria-hidden="true"></i> {{ e }}</p>
            }
            <div class="cm-form-pie">
              <button type="button" pButton severity="secondary" [text]="true" size="small" (click)="cerrarDestino()">Cancelar</button>
              <button type="submit" pButton size="small" [disabled]="!destinoOk() || guardandoDestino()">
                {{ guardandoDestino() ? 'Guardando…' : 'Guardar' }}
              </button>
            </div>
          </form>
        }
      </p-dialog>
    </div>
  `,
})
export class ComisionesSolicitudesComponent {
  readonly zonaCorta = zonaCorta;
  readonly rutasDe = (g: GrupoComparado): string => g.s.renglones.map((r) => r.route_code).join(', ');
  private readonly api = inject(ComercialService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly tabsRD = RUTA_DIRECTA_TABS;
  readonly tabsComisiones = tabsDeComisiones('/comercial/comisiones/solicitudes');
  readonly money = money;
  readonly dia = dia;
  /** La fila con el cursor del teclado (pSelectableRow): las tablas se recorren con flechas. */
  filaSel: unknown = null;

  readonly cargando = signal(true);
  readonly err = signal<string | null>(null);
  readonly leidoEn = signal<Date | null>(null);
  /** Las catorcenas con corrida, la más reciente primero. */
  readonly catorcenas = signal<CommissionBoardRow[]>([]);
  readonly periodoId = signal<string | null>(null);
  readonly vista = signal<VistaPreviaSuite | null>(null);
  readonly tecleadas = signal<SolicitudTecleadaRD[]>([]);
  /** clave de la solicitud de la Suite → proof_id tecleado. Lo elige la persona y se guarda (`[RD.C2.5]`). */
  readonly pareja = signal<Record<string, string>>({});
  /** Quién eligió la pareja vigente de cada solicitud, y cuándo. */
  readonly parejaInfo = signal<Record<string, { created_by_name: string | null; created_at: string }>>({});
  /** grupo|renglón → la explicación vigente guardada. */
  readonly explicaciones = signal<Map<string, ExplicacionRD>>(new Map());

  private readonly perms = inject(PermissionsService);
  readonly puedeConciliar = computed(() => this.perms.has(Permission.COMMERCIAL_COMMISSIONS_CONCILIAR));
  readonly errGuardar = signal<string | null>(null);
  /** La solicitud cuya pareja se está guardando: su selector se apaga hasta que contesta el servidor. */
  readonly guardandoPareja = signal<string | null>(null);

  // ── `[RD.C2.6]` A dónde va cada solicitud ─────────────────────────────────────────────
  readonly puedeImputar = computed(() => this.perms.has(Permission.COMMERCIAL_COMMISSIONS_IMPUTAR));
  /** group_key → destino vigente para la catorcena abierta. */
  readonly destinos = signal<Record<string, DestinoRD>>({});
  readonly nombres = signal<DestinosRD['nombres']>({ proyectos: {}, departamentos: {} });
  readonly payDate = signal<string | null>(null);
  /** Las sucursales de Kepler donde se puede pedir; en pantalla, por su nombre. */
  readonly opSucursal = ['00', '01', '02', '03', '04', '05', '06', '07', '08'].map((c) => ({ value: c, label: warehouseName(c) }));
  readonly opProyecto = computed(() => (this.catalogo()?.proyectos ?? []).map((p) => ({
    value: p.codigo, label: `${p.nombre} (${p.codigo})${p.de_otro_ano ? ' · de otro año' : ''}`, disabled: !!p.de_otro_ano })));
  readonly opDepto = computed(() => (this.catalogo()?.departamentos ?? []).map((d) => ({ value: d.codigo, label: `${d.nombre} (${d.codigo})` })));
  readonly editDestino = signal<GrupoComparado | null>(null);
  readonly dSucursal = signal('');
  readonly dProyecto = signal('');
  readonly dDepto = signal('');
  readonly dNota = signal('');
  readonly prellenado = signal<string | null>(null);
  readonly catalogo = signal<CatalogoDestinoRD | null>(null);
  readonly cargandoCat = signal(false);
  readonly errDestino = signal<string | null>(null);
  readonly guardandoDestino = signal(false);
  readonly destinoOk = computed(() => {
    const cat = this.catalogo();
    const p = cat?.proyectos.find((x) => x.codigo === this.dProyecto());
    return !!this.dSucursal() && !!p && !p.de_otro_ano
      && !!cat?.departamentos.some((x) => x.codigo === this.dDepto()) && this.dNota().trim().length <= 500;
  });
  readonly proyectosDelAno = computed(() => (this.catalogo()?.proyectos ?? []).some((p) => !p.de_otro_ano));
  readonly tituloDestino = computed(() => {
    const g = this.editDestino();
    return g ? `A dónde va · ${g.s.zona} · ${this.familiaTxt(g.s.familia)}` : '';
  });
  readonly sinDestino = computed(() => this.grupos().filter((g) => g.s.generados > 0 && !g.destino).length);

  readonly opMotivo = [...MOTIVOS_RD];
  readonly SIN_COMPARAR = SIN_COMPARAR;
  readonly ordenar = ordenarFilas;
  /** La catorcena que se está viendo. Su año viaja también: en enero, la última que se paga es del año anterior. */
  private readonly elegida = computed(() => this.catorcenas().find((p) => p.period_id === this.periodoId()) ?? null);
  private readonly anioLista = signal(new Date().getFullYear());
  readonly volverTxt = computed(() => { const p = this.elegida(); return p ? `Volver a la catorcena ${p.period_no}` : 'Volver a la catorcena'; });
  readonly volverA = computed(() => { const p = this.elegida(); return p ? { catorcena: p.period_id, anio: this.anioLista() } : {}; });
  readonly opCatorcena = computed(() => this.catorcenas().map((p) => ({
    value: p.period_id, label: `${p.period_no} · del ${dia(p.date_from)} al ${dia(p.date_to)}` })));
  /** clave → las tecleadas que se pueden elegir; las que ya usa otra solicitud salen apagadas. */
  readonly opPareja = computed(() => {
    const ops: Record<string, { value: string; label: string; disabled: boolean }[]> = {};
    for (const s of this.vista()?.solicitudes ?? []) {
      ops[s.clave] = this.validas().map((t) => ({
        value: t.proof_id, disabled: this.ocupada(t.proof_id, s.clave),
        label: [t.folio_solicitud || 'Sin folio', t.sucursal ? warehouseName(t.sucursal) : null, money(t.importe), t.comentarios].filter(Boolean).join(' · '),
      }));
    }
    return ops;
  });
  /** clave → la tecleada que más se le parece, si nadie ha elegido pareja y sólo hay una candidata clara. */
  readonly sugeridas = computed(() => {
    const out: Record<string, { proof_id: string; coinciden: number; nombre: string }> = {};
    const libres = this.validas().filter((t) => !Object.values(this.pareja()).includes(t.proof_id));
    for (const s of this.vista()?.solicitudes ?? []) {
      if (this.pareja()[s.clave]) continue;
      const g = sugerirPareja(s, libres);
      const t = g && libres.find((x) => x.proof_id === g.proof_id);
      if (g && t) out[s.clave] = { ...g, nombre: this.nombreTecleada(t) };
    }
    return out;
  });
  private nombreTecleada(t: SolicitudTecleadaRD): string { return t.folio_solicitud ? `la ${t.folio_solicitud}` : 'la que no tiene folio'; }
  /** Las que de verdad se pedirían: una zona donde nadie cobra no genera solicitud. */
  readonly queSePiden = computed(() => (this.vista()?.solicitudes ?? []).filter((s) => s.generados > 0).length);
  readonly motivoTxt = motivoTxt;
  readonly editando = signal<FilaComparada | null>(null);
  readonly fMotivo = signal<MotivoDiferenciaRD | null>(null);
  readonly fNota = signal('');
  readonly errExplicar = signal<string | null>(null);
  readonly guardandoExpl = signal(false);
  readonly explicacionOk = computed(() => {
    const m = this.fMotivo();
    const nota = this.fNota().trim();
    return !!m && (m !== 'other' || nota.length >= 3) && nota.length <= 500;
  });
  readonly tituloExplicar = computed(() => {
    const f = this.editando();
    if (!f) return '';
    return f.ruta !== '—' ? `Ruta ${f.ruta} · ${f.persona}` : `Renglón tecleado ${f.line_no ?? ''}`;
  });

  /** Las rechazadas no se comparan: no se pagaron. Se listan sin pareja, marcadas. */
  readonly validas = computed(() => this.tecleadas().filter((t) => t.status !== 'rechazada'));
  readonly totalSuite = computed(() =>
    (this.vista()?.solicitudes ?? []).reduce((s, x) => s + Math.round(x.total * 100), 0) / 100);
  readonly totalTecleado = computed(() =>
    this.validas().reduce((s, t) => s + Math.round(Number(t.importe ?? 0) * 100), 0) / 100);

  readonly grupos = computed<GrupoComparado[]>(() => {
    const porId = new Map(this.tecleadas().map((t) => [t.proof_id, t]));
    const par = this.pareja();
    const notas = this.explicaciones();
    const dest = this.destinos();
    // Primero lo que la Suite sí pediría; al final las zonas donde nadie cobra.
    const orden = [...(this.vista()?.solicitudes ?? [])].sort((a, b) => Number(b.generados > 0) - Number(a.generados > 0));
    return orden.map((s) => {
      const t = par[s.clave] ? porId.get(par[s.clave]) : undefined;
      const pares = emparejar(s.renglones, t?.renglones ?? []);
      const filas: FilaComparada[] = pares.map((p) => {
        const clave = claveDeRenglon(p, t?.proof_id ?? null);
        const e = notas.get(`${s.clave}#${clave}`);
        return {
          clave,
          grupo: s.clave,
          ruta: p.suite?.route_code ?? '—',
          persona: p.suite ? (p.suite.persona ?? 'Sin chofer en el padrón') : 'Sin ruta en la Suite',
          suite: montoSuite(p),
          porQueNo: p.suite && !p.suite.genera ? p.suite.porQueNo : null,
          tecleado: p.tecleado?.amount ?? null,
          line_no: p.tecleado?.line_no ?? null,
          proofId: t?.proof_id ?? null,
          diferencia: t ? (p.diferencia ?? (p.suite ? (montoSuite(p) ?? 0) : -(p.tecleado?.amount ?? 0))) : null,
          veredicto: p.veredicto,
          porOrden: p.como === 'orden',
          pide: !!t && pideExplicacion(p),
          explicacion: e ?? null,
          estado: t ? explicacionVigente(p, e) : null,
          lectura: t ? this.lecturaDe(p.veredicto) : SIN_COMPARAR,
        };
      });
      const tecleadoTotal = t ? sumaTecleada(pares) : null;
      const destino = dest[s.clave] ?? null;
      const tecleadoDestino = t ? destinoTecleado(t) : null;
      return {
        destino, tecleadoDestino, difiereDestino: difiereDelDestino(destino, tecleadoDestino),
        s, filas, tecleadoTotal,
        diferencia: tecleadoTotal == null ? null : Math.round((s.total - tecleadoTotal) * 100) / 100,
        porExplicar: filas.filter((f) => f.pide && f.estado !== 'vigente').length,
        explicadas: filas.filter((f) => f.pide && f.estado === 'vigente').length,
      };
    });
  });

  readonly emparejadas = computed(() => Object.values(this.pareja()).some(Boolean));
  emparejadaG(clave: string): boolean { return !!this.pareja()[clave]; }
  readonly explicar = computed(() => this.grupos().reduce((n, g) => n + g.porExplicar, 0));
  readonly sinPareja = computed(() => {
    const usadas = new Set(Object.values(this.pareja()));
    return this.tecleadas().filter((t) => !usadas.has(t.proof_id)).map((t) => ({ ...t, nRenglones: t.renglones.length }));
  });
  readonly renglonesSinPareja = computed(() => this.sinPareja().reduce((n, t) => n + t.renglones.length, 0));
  readonly importeSinPareja = computed(() =>
    this.sinPareja().reduce((s, t) => s + Math.round(Number(t.importe ?? 0) * 100), 0) / 100);

  constructor() { this.cargar(); }

  cargar(): void {
    this.cargando.set(true);
    this.err.set(null);
    const anio = new Date().getFullYear();
    this.anioLista.set(anio);
    this.api.commissionBoard(anio).subscribe({
      next: (b) => {
        const con = this.conCorrida(b.periodos);
        // En los primeros días del año todavía no hay corrida: se mira el año anterior.
        if (con.length) { this.fijarCatorcenas(con); return; }
        this.anioLista.set(anio - 1);
        this.api.commissionBoard(anio - 1).subscribe({
          next: (b2) => this.fijarCatorcenas(this.conCorrida(b2.periodos)),
          error: (e) => this.fallo(e),
        });
      },
      error: (e) => this.fallo(e),
    });
  }

  private conCorrida(p: CommissionBoardRow[] | null | undefined): CommissionBoardRow[] {
    return (p ?? []).filter((x) => !!x.run_id).sort((a, b) => b.date_to.localeCompare(a.date_to));
  }

  private fijarCatorcenas(lista: CommissionBoardRow[]): void {
    this.catorcenas.set(lista);
    if (!lista.length) { this.cargando.set(false); return; }
    const pedida = this.route.snapshot.queryParamMap.get('catorcena');
    const p = lista.find((x) => x.period_id === pedida) ?? lista[0];
    this.abrir(p);
  }

  elegir(periodId: string): void {
    const p = this.catorcenas().find((x) => x.period_id === periodId);
    if (!p) return;
    void this.router.navigate([], { relativeTo: this.route, queryParams: { catorcena: p.period_id }, replaceUrl: true });
    this.abrir(p);
  }

  private abrir(p: CommissionBoardRow): void {
    this.periodoId.set(p.period_id);
    this.pareja.set({});
    this.parejaInfo.set({});
    this.explicaciones.set(new Map());
    this.destinos.set({});
    this.payDate.set(null);
    this.errGuardar.set(null);
    this.vista.set(null);
    this.cargando.set(true);
    this.err.set(null);
    const sigue = () => this.periodoId() === p.period_id;
    forkJoin({
      run: this.api.commissionRun(p.run_id!),
      tecleadas: this.api.commissionSolicitudesTecleadas(p.period_id),
      cotejo: this.api.commissionCotejo(p.period_id),
      destinos: this.api.commissionDestinos(p.period_id),
    }).subscribe({
      next: ({ run, tecleadas, cotejo, destinos }) => {
        if (!sigue()) return;
        this.vista.set(solicitudesQueGeneraria((run.lines ?? []).map((l) => ({ ...l, beneficiario_nombre: nombrePropio(l.beneficiario_nombre) || null }))));
        this.tecleadas.set((tecleadas ?? []).map((t) => ({
          ...t,
          importe: t.importe == null ? null : Number(t.importe),
          renglones: t.renglones.map((r) => ({ ...r, amount: Number(r.amount) })),
        })));
        this.aplicarCotejo(cotejo);
        this.aplicarDestinos(destinos);
        this.leidoEn.set(new Date());
        this.cargando.set(false);
      },
      error: (e) => { if (sigue()) this.fallo(e); },
    });
  }

  private fallo(e: unknown): void {
    this.err.set(motivoComisiones(e as ErrorHttpLike, 'leer las solicitudes de la catorcena'));
    this.cargando.set(false);
  }

  /** Lo guardado manda: la pareja y las explicaciones vigentes de la catorcena. */
  private aplicarCotejo(c: CotejoRD | null | undefined): void {
    const par: Record<string, string> = {};
    const info: Record<string, { created_by_name: string | null; created_at: string }> = {};
    for (const p of c?.parejas ?? []) {
      if (p.proof_id) par[p.group_key] = p.proof_id;
      info[p.group_key] = { created_by_name: p.created_by_name, created_at: p.created_at };
    }
    this.pareja.set(par);
    this.parejaInfo.set(info);
    this.explicaciones.set(new Map((c?.explicaciones ?? []).map((e) => [`${e.group_key}#${e.row_key}`, e])));
  }

  /** Elegir la pareja la guarda en el acto. Si el servidor no la acepta, vuelve a la anterior y lo dice. */
  emparejarCon(clave: string, proofId: string): void {
    const periodo = this.periodoId();
    if (!periodo || !this.puedeConciliar() || this.guardandoPareja()) return;
    const antes = this.pareja();
    const sig = { ...antes };
    if (proofId) sig[clave] = proofId; else delete sig[clave];
    this.pareja.set(sig);
    this.guardandoPareja.set(clave);
    this.errGuardar.set(null);
    this.api.commissionCotejoPareja(periodo, { group_key: clave, proof_id: proofId || null, idempotency_key: crypto.randomUUID() })
      .subscribe({
        next: (c) => {
          if (this.periodoId() === periodo) this.aplicarCotejo(c);
          this.guardandoPareja.set(null);
        },
        error: (e) => {
          if (this.periodoId() === periodo) {
            this.pareja.set(antes);
            this.errGuardar.set(motivoComisiones(e as ErrorHttpLike, 'guardar con qué solicitud se compara'));
          }
          this.guardandoPareja.set(null);
        },
      });
  }

  abrirExplicar(f: FilaComparada): void {
    this.editando.set(f);
    this.fMotivo.set(f.explicacion?.reason_code ?? null);
    this.fNota.set(f.explicacion?.note ?? '');
    this.errExplicar.set(null);
  }

  cerrarExplicar(): void {
    if (this.guardandoExpl()) return;
    this.editando.set(null);
  }

  /** Guarda la explicación con los dos montos de hoy; `null` la quita. El botón se apaga en el primer clic. */
  guardarExplicacion(motivo: MotivoDiferenciaRD | null): void {
    const f = this.editando();
    const periodo = this.periodoId();
    if (!f || !periodo || this.guardandoExpl()) return;
    if (motivo !== null && !this.explicacionOk()) return;
    this.guardandoExpl.set(true);
    this.errExplicar.set(null);
    const nota = this.fNota().trim();
    this.api.commissionCotejoExplicacion(periodo, {
      group_key: f.grupo, row_key: f.clave, route_code: f.ruta !== '—' ? f.ruta : null,
      proof_id: f.proofId, line_no: f.line_no, suite_amount: f.suite, typed_amount: f.tecleado,
      reason_code: motivo, note: motivo === null ? null : (nota || null), idempotency_key: crypto.randomUUID(),
    }).subscribe({
      next: (c) => {
        if (this.periodoId() === periodo) this.aplicarCotejo(c);
        this.guardandoExpl.set(false);
        this.editando.set(null);
      },
      error: (e) => {
        this.guardandoExpl.set(false);
        this.errExplicar.set(motivoComisiones(e as ErrorHttpLike, 'guardar la explicación'));
      },
    });
  }

  private aplicarDestinos(d: DestinosRD | null | undefined): void {
    this.destinos.set(Object.fromEntries((d?.destinos ?? []).map((x) => [x.group_key, x])));
    this.nombres.set(d?.nombres ?? { proyectos: {}, departamentos: {} });
    this.payDate.set(d?.pay_date ?? null);
  }

  /** Los códigos tecleados, con su nombre del catálogo cuando se conoce. */
  nombresDe(codigos: readonly string[], tipo: 'p' | 'd'): string {
    if (!codigos.length) return 'sin dato';
    const n = tipo === 'p' ? this.nombres().proyectos : this.nombres().departamentos;
    return codigos.map((c) => (n[c] ? `${n[c]} (${c})` : c)).join(' y ');
  }

  /**
   * Abre el diálogo con lo que ya hay: la regla vigente, o si no hay, lo que se tecleó en la pareja
   * (dicho, para que se revise: lo tecleado no siempre usó el presupuesto de su tipo).
   */
  abrirDestino(g: GrupoComparado): void {
    const d = g.destino;
    const t = g.tecleadoDestino;
    const deT = !d && t && t.proyectos.length === 1 && t.departamentos.length === 1 ? t : null;
    this.editDestino.set(g);
    this.dSucursal.set(d?.sucursal ?? deT?.sucursal ?? '');
    this.dProyecto.set(d?.project_code ?? deT?.proyectos[0] ?? '');
    this.dDepto.set(d?.department_code ?? deT?.departamentos[0] ?? '');
    this.dNota.set('');
    this.prellenado.set(deT ? 'Prellenado con lo que se tecleó en la solicitud con la que se compara. Revísalo: no siempre se usó el presupuesto de este tipo.' : null);
    this.errDestino.set(null);
    this.catalogo.set(null);
    if (this.dSucursal()) this.leerCatalogo(this.dSucursal());
  }

  elegirSucursal(s: string): void {
    this.dSucursal.set(s);
    this.leerCatalogo(s);
  }

  private leerCatalogo(sucursal: string): void {
    const periodo = this.periodoId();
    if (!periodo || !sucursal) return;
    this.cargandoCat.set(true);
    this.catalogo.set(null);
    this.api.commissionDestinosCatalogo(periodo, sucursal).subscribe({
      next: (c) => {
        if (this.dSucursal() !== sucursal) return;
        this.catalogo.set(c);
        // Lo prellenado que no existe en el catálogo de esa sucursal no se queda elegido en silencio.
        if (!c.proyectos.some((p) => p.codigo === this.dProyecto() && !p.de_otro_ano)) this.dProyecto.set('');
        if (!c.departamentos.some((d) => d.codigo === this.dDepto())) this.dDepto.set('');
        this.cargandoCat.set(false);
      },
      error: (e) => {
        this.cargandoCat.set(false);
        this.errDestino.set(motivoComisiones(e as ErrorHttpLike, 'leer el catálogo de Kepler'));
      },
    });
  }

  cerrarDestino(): void {
    if (this.guardandoDestino()) return;
    this.editDestino.set(null);
  }

  /** Guarda desde esta catorcena. El botón se apaga en el primer clic. */
  guardarDestino(): void {
    const g = this.editDestino();
    const periodo = this.periodoId();
    if (!g || !periodo || this.guardandoDestino() || !this.destinoOk()) return;
    this.guardandoDestino.set(true);
    this.errDestino.set(null);
    this.api.commissionGuardarDestino(periodo, {
      group_key: g.s.clave, sucursal: this.dSucursal(), project_code: this.dProyecto(), department_code: this.dDepto(),
      note: this.dNota().trim() || null, idempotency_key: crypto.randomUUID(),
    }).subscribe({
      next: (d) => {
        if (this.periodoId() === periodo) this.aplicarDestinos(d);
        this.guardandoDestino.set(false);
        this.editDestino.set(null);
      },
      error: (e) => {
        this.guardandoDestino.set(false);
        this.errDestino.set(motivoComisiones(e as ErrorHttpLike, 'guardar a dónde va la solicitud'));
      },
    });
  }

  /** Una tecleada se compara con una sola solicitud de la Suite. */
  ocupada(proofId: string, clave: string): boolean {
    return Object.entries(this.pareja()).some(([k, v]) => v === proofId && k !== clave);
  }

  familiaTxt(f: Familia): string { return f === 'vecinal' ? 'vecinal' : 'ruta directa'; }

  conSigno(n: number): string {
    if (Math.round(n * 100) === 0) return money(0);
    return (n > 0 ? '+' : '−') + money(Math.abs(n));
  }

  lecturaDe(v: Par['veredicto']): string {
    switch (v) {
      case 'cuadra': return 'Cuadra';
      case 'redondeo': return 'Un centavo de redondeo';
      case 'difiere': return 'Difiere';
      case 'solo_suite': return 'Sin renglón tecleado';
      default: return 'Tecleado sin ruta';
    }
  }

  iconoDe(v: Par['veredicto']): string {
    return v === 'cuadra' || v === 'redondeo' ? 'pi pi-check' : v === 'difiere' ? 'pi pi-exclamation-circle' : 'pi pi-minus';
  }
}
