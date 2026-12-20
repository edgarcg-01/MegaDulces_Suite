import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { TableModule } from 'primeng/table';
import { forkJoin } from 'rxjs';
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
  emparejar, porExplicar, solicitudesQueGeneraria, sumaTecleada,
  type Familia, type Par, type SolicitudSuite, type VistaPreviaSuite,
} from './comisiones-solicitudes.logic';
import { ComercialService, type CommissionBoardRow, type SolicitudTecleadaRD } from '../comercial.service';

/** Un renglón de la comparación, plano para que la tabla lo ordene por cualquier columna de dinero. */
interface FilaComparada {
  ruta: string;
  persona: string;
  suite: number | null;
  porQueNo: string | null;
  tecleado: number | null;
  line_no: number | null;
  diferencia: number | null;
  veredicto: Par['veredicto'];
  porOrden: boolean;
}

interface GrupoComparado {
  s: SolicitudSuite;
  filas: FilaComparada[];
  tecleadoTotal: number | null;
  diferencia: number | null;
  porExplicar: number;
}

/**
 * `[RD.C3.11]` Las solicitudes de gasto de una catorcena: lo que la Suite armaría con la corrida,
 * junto a lo que Prevención tecleó. Ensayo de sólo lectura: nada se guarda y nada va a Kepler.
 *
 * Ficha de pantalla (tipo `detalle`: una catorcena):
 *  1. Ve, en orden: la catorcena y cuánto armaría la Suite contra lo tecleado; cada solicitud de la
 *     Suite (zona y tipo) con sus renglones frente a los tecleados; lo tecleado sin pareja; los
 *     supervisores, que ninguna solicitud paga.
 *  2. No ve: proyecto y departamento de la Suite (nadie los ha definido) ni el detalle del cálculo
 *     (vive en Quincena).
 *  3. Alcance: la catorcena se elige arriba y queda en la dirección; la tabla se apila a 390 px.
 *  4. Ligas: viene de la corrida de Quincena; cada tecleada dice su folio y su gasto en Kepler.
 *  5. Le toca: sí; la ven quienes ven comisiones (Prevención la usa para pagar).
 *
 * ⛔ El renglón tecleado no dice a quién se paga: la pareja de una solicitud la elige la persona, y
 * dentro de ella los renglones se ponen frente a las rutas por centavo y luego por orden. Se dice.
 */
@Component({
  selector: 'app-comisiones-solicitudes',
  standalone: true,
  imports: [PageTabsComponent, ContextHelpComponent, LoadStateComponent, FreshnessPillComponent, SucursalPipe, FormsModule, TableModule],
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
              <span>{{ explicar() }} renglones por explicar.</span>
            } @else {
              <span>Elige con qué solicitud tecleada se compara cada una.</span>
            }
          </p>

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
                  <select [ngModel]="pareja()[g.s.clave] ?? ''" (ngModelChange)="emparejarCon(g.s.clave, $event)">
                    <option value="">Ninguna</option>
                    @for (t of validas(); track t.proof_id) {
                      <option [value]="t.proof_id" [disabled]="ocupada(t.proof_id, g.s.clave)">
                        {{ t.folio_solicitud || 'Sin folio' }} · {{ t.sucursal | sucursal }} · {{ money(t.importe) }}{{ t.comentarios ? ' · ' + t.comentarios : '' }}
                      </option>
                    }
                  </select>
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
  /** clave de la solicitud de la Suite → proof_id tecleado. Lo elige la persona; no se guarda. */
  readonly pareja = signal<Record<string, string>>({});

  /** Las rechazadas no se comparan: no se pagaron. Se listan sin pareja, marcadas. */
  readonly validas = computed(() => this.tecleadas().filter((t) => t.status !== 'rechazada'));
  readonly totalSuite = computed(() =>
    (this.vista()?.solicitudes ?? []).reduce((s, x) => s + Math.round(x.total * 100), 0) / 100);
  readonly totalTecleado = computed(() =>
    this.validas().reduce((s, t) => s + Math.round(Number(t.importe ?? 0) * 100), 0) / 100);

  readonly grupos = computed<GrupoComparado[]>(() => {
    const porId = new Map(this.tecleadas().map((t) => [t.proof_id, t]));
    const par = this.pareja();
    return (this.vista()?.solicitudes ?? []).map((s) => {
      const t = par[s.clave] ? porId.get(par[s.clave]) : undefined;
      const pares = emparejar(s.renglones, t?.renglones ?? []);
      const filas: FilaComparada[] = pares.map((p) => ({
        ruta: p.suite?.route_code ?? '—',
        persona: p.suite ? (p.suite.persona ?? 'Sin chofer en el padrón') : 'Sin ruta en la Suite',
        suite: p.suite ? (p.suite.genera ? p.suite.monto : 0) : null,
        porQueNo: p.suite && !p.suite.genera ? p.suite.porQueNo : null,
        tecleado: p.tecleado?.amount ?? null,
        line_no: p.tecleado?.line_no ?? null,
        diferencia: t ? (p.diferencia ?? (p.suite ? (p.suite.genera ? p.suite.monto : 0) : -(p.tecleado?.amount ?? 0))) : null,
        veredicto: p.veredicto,
        porOrden: p.como === 'orden',
      }));
      const tecleadoTotal = t ? sumaTecleada(pares) : null;
      return {
        s, filas, tecleadoTotal,
        diferencia: tecleadoTotal == null ? null : Math.round((s.total - tecleadoTotal) * 100) / 100,
        porExplicar: t ? porExplicar(pares) : 0,
      };
    });
  });

  readonly emparejadas = computed(() => Object.values(this.pareja()).some(Boolean));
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
    this.vista.set(null);
    this.cargando.set(true);
    this.err.set(null);
    const sigue = () => this.periodoId() === p.period_id;
    forkJoin({
      run: this.api.commissionRun(p.run_id!),
      tecleadas: this.api.commissionSolicitudesTecleadas(p.period_id),
    }).subscribe({
      next: ({ run, tecleadas }) => {
        if (!sigue()) return;
        this.vista.set(solicitudesQueGeneraria(run.lines ?? []));
        this.tecleadas.set((tecleadas ?? []).map((t) => ({
          ...t,
          importe: t.importe == null ? null : Number(t.importe),
          renglones: t.renglones.map((r) => ({ ...r, amount: Number(r.amount) })),
        })));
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

  emparejarCon(clave: string, proofId: string): void {
    const sig = { ...this.pareja() };
    if (proofId) sig[clave] = proofId; else delete sig[clave];
    this.pareja.set(sig);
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
