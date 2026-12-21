import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { TableModule } from 'primeng/table';
import { DialogModule } from 'primeng/dialog';
import { forkJoin } from 'rxjs';
import { Permission } from '../../../core/constants/permissions';
import { PermissionsService } from '../../../core/services/permissions.service';
import { PageTabsComponent } from '../../../shared/components/page-tabs/page-tabs.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { ContextHelpComponent } from '../../../shared/context-help/context-help.component';
import { RUTA_DIRECTA_TABS } from '../ruta-directa-tabs';
import { COMISIONES_TABS } from './comisiones-tabs';
import { dia, money, motivoComisiones } from './comisiones-comun';
import type { ErrorHttpLike } from '../../almacen/shared/http-motivo';
import {
  claveDeRenglon, emparejar, explicacionVigente, montoSuite, MOTIVOS_RD, motivoTxt, pideExplicacion,
  solicitudesQueGeneraria, sumaTecleada,
  type Familia, type Par, type SolicitudSuite, type VistaPreviaSuite,
} from './comisiones-solicitudes.logic';
import {
  ComercialService, type CommissionBoardRow, type CotejoRD, type ExplicacionRD, type MotivoDiferenciaRD,
  type SolicitudTecleadaRD,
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
}

interface GrupoComparado {
  s: SolicitudSuite;
  filas: FilaComparada[];
  tecleadoTotal: number | null;
  diferencia: number | null;
  /** Los que piden explicación y no la tienen vigente. */
  porExplicar: number;
  explicadas: number;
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
 *  2. No ve: proyecto y departamento de la Suite (nadie los ha definido) ni el detalle del cálculo
 *     (vive en Quincena).
 *  3. Alcance: la catorcena se elige arriba y queda en la dirección; la tabla se apila a 390 px;
 *     explicar es un botón por renglón que abre un diálogo con teclado.
 *  4. Ligas: viene de la corrida de Quincena; cada tecleada dice su folio y su gasto en Kepler.
 *  5. Le toca: sí; Prevención la usa para pagar y explica aquí lo que no cuadra.
 *
 * ⛔ El renglón tecleado no dice a quién se paga: la pareja de una solicitud la elige la persona, y
 * dentro de ella los renglones se ponen frente a las rutas por centavo y luego por orden. Se dice.
 */
@Component({
  selector: 'app-comisiones-solicitudes',
  standalone: true,
  imports: [PageTabsComponent, ContextHelpComponent, LoadStateComponent, FreshnessPillComponent, SucursalPipe, FormsModule, TableModule, DialogModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './comisiones.css',
  styles: [`
    :host { display: block; }
    .sl-elige { display: inline-flex; flex-direction: column; gap: var(--sp-1); font-size: var(--fs-sm); color: var(--text-muted); }
    .sl-elige select { min-height: 36px; padding: 0 var(--sp-2); border: 1px solid var(--border-color); border-radius: var(--r-sm);
      background: var(--card-bg); color: var(--text-main); font: inherit; font-size: var(--fs-body); max-width: 100%; }
    .sl-estado { display: flex; flex-wrap: wrap; gap: var(--sp-1) var(--sp-3); align-items: baseline; margin: 0 0 var(--sp-5);
      padding: var(--sp-3) var(--sp-4); border: 1px solid var(--border-color); border-radius: var(--r-md); background: var(--card-bg); font-size: var(--fs-body); }
    .sl-estado strong { color: var(--text-main); }
    .sl-sol { margin: 0 0 var(--sp-6); }
    .sl-sol-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: var(--sp-2) var(--sp-4); margin-bottom: var(--sp-2); }
    .sl-sol-head h2 { margin: 0; font-size: var(--fs-h3); font-weight: var(--fw-bold); color: var(--text-main); }
    .sl-sol-head p { margin: var(--sp-1) 0 0; }
    .sl-num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .sl-no { color: var(--text-muted); }
    .sl-lectura { display: inline-flex; gap: var(--sp-1); align-items: baseline; }
    .sl-lectura.difiere { font-weight: var(--fw-bold); color: var(--text-main); }
    .sl-nota { display: block; font-size: var(--fs-xs); color: var(--text-muted); }
    .sl-vieja { text-decoration: line-through; color: var(--text-muted); }
    .sl-explica { margin-top: var(--sp-1); }
    tfoot td { font-weight: var(--fw-bold); }
    @media (pointer: coarse) { .sl-elige select { min-height: 44px; } }
  `],
  template: `
    <div class="cm-page">
      <app-page-tabs [tabs]="tabsRD" />
      <app-page-tabs [tabs]="tabsComisiones" variant="underline" ariaLabel="Secciones de comisiones" />
      <header class="cm-head">
        <div>
          <h1>Solicitudes de gasto de la catorcena</h1>
          <p class="cm-sub">Lo que la Suite armaría, junto a lo que se tecleó.</p>
        </div>
        @if (catorcenas().length) {
          <label class="sl-elige cm-year">Catorcena
            <select [ngModel]="periodoId()" (ngModelChange)="elegir($event)">
              @for (p of catorcenas(); track p.period_id) {
                <option [value]="p.period_id">{{ p.period_no }} · del {{ dia(p.date_from) }} al {{ dia(p.date_to) }}</option>
              }
            </select>
          </label>
        }
        <app-freshness-pill measures="fetch" [since]="leidoEn()" />
        <app-context-help topic="comisiones-rd" />
      </header>

      <app-load-state [loading]="cargando()" [error]="err()" (retry)="cargar()"
                      errorTitle="No se pudieron leer las solicitudes"
                      [isEmpty]="!catorcenas().length"
                      emptyIcon="pi-file" emptyTitle="Ninguna catorcena calculada"
                      emptyHint="Cuando se calcule una en Quincena, aquí se compara con lo tecleado.">
        @if (vista(); as v) {
          <p class="sl-estado" role="status">
            <strong>Ensayo: nada se escribe en Kepler.</strong> Montos sin impuestos.
            <span>La Suite armaría {{ v.solicitudes.length }} solicitudes por {{ money(totalSuite()) }} a choferes;
              se teclearon {{ validas().length }} por {{ money(totalTecleado()) }}.</span>
            @if (emparejadas()) {
              <span><strong>{{ explicar() }}</strong> {{ explicar() === 1 ? 'renglón' : 'renglones' }} por explicar.</span>
            } @else if (puedeConciliar()) {
              <span>Elige con qué solicitud tecleada se compara cada una.</span>
            } @else {
              <span>Nadie ha elegido con qué solicitud tecleada se compara cada una.</span>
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
                  <h2 [id]="'sl-t-' + i">{{ g.s.zona }} · {{ familiaTxt(g.s.familia) }}</h2>
                  <p class="cm-muted cm-micro">
                    @if (g.s.generados) {
                      La Suite: {{ g.s.generados }} {{ g.s.generados === 1 ? 'renglón' : 'renglones' }} por {{ money(g.s.total) }}. Comisión, no lleva IVA.
                    } @else {
                      La Suite no armaría esta solicitud: ninguna ruta cobra.
                    }
                  </p>
                </div>
                <label class="sl-elige">Se compara con
                  <select [ngModel]="pareja()[g.s.clave] ?? ''" (ngModelChange)="emparejarCon(g.s.clave, $event)"
                          [disabled]="!puedeConciliar() || guardandoPareja() === g.s.clave">
                    <option value="">Ninguna</option>
                    @for (t of validas(); track t.proof_id) {
                      <option [value]="t.proof_id" [disabled]="ocupada(t.proof_id, g.s.clave)">
                        {{ t.folio_solicitud || 'Sin folio' }} · {{ t.sucursal | sucursal }} · {{ money(t.importe) }}{{ t.comentarios ? ' · ' + t.comentarios : '' }}
                      </option>
                    }
                  </select>
                  @if (guardandoPareja() === g.s.clave) {
                    <span class="sl-nota">Guardando…</span>
                  } @else if (parejaInfo()[g.s.clave]; as pi) {
                    <span class="sl-nota">Elegida por {{ pi.created_by_name || 'alguien sin nombre' }} el {{ dia(pi.created_at) }}</span>
                  }
                </label>
              </div>
              <div class="cm-table-wrap dt-scope">
                <p-table [value]="g.filas" size="small" [rowHover]="true" selectionMode="single" [(selection)]="filaSel"
                         class="surf-table surf-table--plain dt-stack">
                  <ng-template #header>
                    <tr>
                      <th scope="col">Ruta</th>
                      <th scope="col">Quién cobra</th>
                      <th scope="col" class="comm-num" pSortableColumn="suite">La Suite pagaría <p-sort-icon field="suite" /></th>
                      <th scope="col" class="comm-num" pSortableColumn="tecleado">Se tecleó <p-sort-icon field="tecleado" /></th>
                      <th scope="col" class="comm-num" pSortableColumn="diferencia">Diferencia <p-sort-icon field="diferencia" /></th>
                      <th scope="col">Lectura</th>
                      <th scope="col">Por qué difiere</th>
                    </tr>
                  </ng-template>
                  <ng-template #body let-f>
                    <tr [pSelectableRow]="f">
                      <td data-label="Ruta" class="comm-num">{{ f.ruta }}</td>
                      <td data-label="Quién cobra">{{ f.persona }}</td>
                      <td data-label="La Suite pagaría" class="comm-num sl-num">
                        @if (f.porQueNo) { <span class="sl-no">No se paga</span><span class="sl-nota">{{ f.porQueNo }}</span> }
                        @else if (f.suite != null) { {{ money(f.suite) }} }
                        @else { — }
                      </td>
                      <td data-label="Se tecleó" class="comm-num sl-num">
                        @if (f.tecleado != null) { {{ money(f.tecleado) }}<span class="sl-nota">renglón {{ f.line_no }}</span> }
                        @else { — }
                      </td>
                      <td data-label="Diferencia" class="comm-num sl-num">{{ f.diferencia == null ? '—' : conSigno(f.diferencia) }}</td>
                      <td data-label="Lectura">
                        <span class="sl-lectura" [class.difiere]="f.veredicto === 'difiere'">
                          <i [class]="iconoDe(f.veredicto)" aria-hidden="true"></i>{{ lecturaDe(f.veredicto) }}
                        </span>
                        @if (f.porOrden) { <span class="sl-nota">puesto por el orden de captura</span> }
                      </td>
                      <td data-label="Por qué difiere">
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
                          <button type="button" class="cm-btn-sec cm-btn-min sl-explica" (click)="abrirExplicar(f)"
                                  [attr.aria-label]="(f.explicacion ? 'Cambiar la explicación de ' : 'Explicar ') + (f.ruta !== '—' ? 'la ruta ' + f.ruta : 'el renglón ' + f.line_no)">
                            {{ f.explicacion ? 'Cambiar' : 'Explicar' }}
                          </button>
                        }
                      </td>
                    </tr>
                  </ng-template>
                  <ng-template #footer>
                    <tr>
                      <td data-label="Ruta">Total</td>
                      <td data-label="Quién cobra">{{ g.s.generados }} de {{ g.s.renglones.length }} rutas</td>
                      <td data-label="La Suite pagaría" class="comm-num sl-num">{{ money(g.s.total) }}</td>
                      <td data-label="Se tecleó" class="comm-num sl-num">{{ g.tecleadoTotal == null ? '—' : money(g.tecleadoTotal) }}</td>
                      <td data-label="Diferencia" class="comm-num sl-num">{{ g.diferencia == null ? '—' : conSigno(g.diferencia) }}</td>
                      <td data-label="Lectura">{{ g.tecleadoTotal == null ? 'Sin comparar' : g.porExplicar + ' por explicar' }}</td>
                      <td data-label="Por qué difiere">{{ g.tecleadoTotal == null ? '' : g.explicadas + ' explicadas' }}</td>
                    </tr>
                  </ng-template>
                </p-table>
              </div>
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
                <p-table [value]="sinPareja()" size="small" [rowHover]="true" selectionMode="single" [(selection)]="filaSel" class="surf-table surf-table--plain dt-stack">
                  <ng-template #header>
                    <tr>
                      <th scope="col">Solicitud</th>
                      <th scope="col">Sucursal</th>
                      <th scope="col" pSortableColumn="created_at">Capturada <p-sort-icon field="created_at" /></th>
                      <th scope="col">Nota</th>
                      <th scope="col" class="comm-num">Renglones</th>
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
                      <td data-label="Renglones" class="comm-num">{{ t.renglones.length }}</td>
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
                <p-table [value]="v.supervisores" size="small" [rowHover]="true" selectionMode="single" [(selection)]="filaSel" class="surf-table surf-table--plain dt-stack">
                  <ng-template #header>
                    <tr>
                      <th scope="col">Quién cobra</th>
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
            <label class="cm-campo">
              <span>Por qué difiere</span>
              <select name="motivo" [ngModel]="fMotivo()" (ngModelChange)="fMotivo.set($event)" required>
                <option [ngValue]="null" disabled>Elige una razón</option>
                @for (m of motivos; track m.value) { <option [ngValue]="m.value">{{ m.label }}</option> }
              </select>
            </label>
            <label class="cm-campo">
              <span>Nota {{ fMotivo() === 'other' ? '' : '(opcional)' }}</span>
              <textarea name="nota" rows="2" maxlength="500" [ngModel]="fNota()" (ngModelChange)="fNota.set($event)"></textarea>
            </label>
            @if (errExplicar(); as e) {
              <p class="cm-err" role="alert"><i class="pi pi-times-circle" aria-hidden="true"></i> {{ e }}</p>
            }
            <div class="cm-form-pie">
              @if (f.explicacion) {
                <button type="button" class="cm-btn-sec" [disabled]="guardandoExpl()" (click)="guardarExplicacion(null)">Quitar la explicación</button>
              }
              <button type="button" class="cm-btn-sec" (click)="cerrarExplicar()">Cancelar</button>
              <button type="submit" class="cm-btn" [disabled]="!explicacionOk() || guardandoExpl()">
                {{ guardandoExpl() ? 'Guardando…' : 'Guardar' }}
              </button>
            </div>
          </form>
        }
      </p-dialog>
    </div>
  `,
})
export class ComisionesSolicitudesComponent {
  private readonly api = inject(ComercialService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly tabsRD = RUTA_DIRECTA_TABS;
  readonly tabsComisiones = COMISIONES_TABS;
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

  readonly motivos = MOTIVOS_RD;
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
    return (this.vista()?.solicitudes ?? []).map((s) => {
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
        };
      });
      const tecleadoTotal = t ? sumaTecleada(pares) : null;
      return {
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
    return this.tecleadas().filter((t) => !usadas.has(t.proof_id));
  });
  readonly renglonesSinPareja = computed(() => this.sinPareja().reduce((n, t) => n + t.renglones.length, 0));
  readonly importeSinPareja = computed(() =>
    this.sinPareja().reduce((s, t) => s + Math.round(Number(t.importe ?? 0) * 100), 0) / 100);

  constructor() { this.cargar(); }

  cargar(): void {
    this.cargando.set(true);
    this.err.set(null);
    const anio = new Date().getFullYear();
    this.api.commissionBoard(anio).subscribe({
      next: (b) => {
        const con = this.conCorrida(b.periodos);
        // En los primeros días del año todavía no hay corrida: se mira el año anterior.
        if (con.length) { this.fijarCatorcenas(con); return; }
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
    this.errGuardar.set(null);
    this.vista.set(null);
    this.cargando.set(true);
    this.err.set(null);
    const sigue = () => this.periodoId() === p.period_id;
    forkJoin({
      run: this.api.commissionRun(p.run_id!),
      tecleadas: this.api.commissionSolicitudesTecleadas(p.period_id),
      cotejo: this.api.commissionCotejo(p.period_id),
    }).subscribe({
      next: ({ run, tecleadas, cotejo }) => {
        if (!sigue()) return;
        this.vista.set(solicitudesQueGeneraria(run.lines ?? []));
        this.tecleadas.set((tecleadas ?? []).map((t) => ({
          ...t,
          importe: t.importe == null ? null : Number(t.importe),
          renglones: t.renglones.map((r) => ({ ...r, amount: Number(r.amount) })),
        })));
        this.aplicarCotejo(cotejo);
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
