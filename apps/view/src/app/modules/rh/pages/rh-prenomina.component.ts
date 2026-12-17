import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { Location } from '@angular/common';
import { HttpErrorResponse, HttpParams } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { rxResource } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { tap } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { TableModule } from 'primeng/table';
import { filtrarPorBusqueda } from '@megadulces/ui-web';
import type { HrPersonaPrenominaDto, HrPrenominaSombraDto } from '@megadulces/contracts';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { SegmentedComponent, type SegOption } from '../../../shared/components/segmented/segmented.component';
import { ContextHelpComponent } from '../../../shared/context-help/context-help.component';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { NominaPrenominaService } from '../nomina-prenomina.service';
import { RhPrenominaEquivalenciasComponent } from '../components/rh-prenomina-equivalencias.component';
import { fechaEnPalabras } from '../cheques-nomina-formato';
import {
  type FilaDePersona, type VistaPrenomina,
  cuentaPorVista, diasDePersona, esVista, estadoEnPalabras, filasDeClave, filasDePersonas, filtrarFilas, iconoDeEstado,
  lecturaDeLaSemana, mapaDe, motivoSinPuenteEnPalabras, opcionesDeSemana, ordenarFilas, semanaEnPalabras, totalDeClaves,
} from '../prenomina-formato';

/**
 * `[NE.4.2]` R2 · C3 — **Prenómina contra NomiPAQ**: lo que la Suite mandaría a NomiPAQ en una
 * semana de pago, contra lo que RH tecleó a mano. En sombra: no escribe nada.
 *
 * Tipo de pantalla: **`tablero`** (`docs/TIPOS_DE_PANTALLA.md`). La pregunta, en una oración y sin
 * «y»: **«¿dónde no coincide la prenómina de la Suite con lo que RH tecleó en NomiPAQ esta
 * semana?»**. La abre RH (`tania_solorio`, D6) con `HR_NOMINA_GESTIONAR`, y Dirección para decidir
 * cuándo la Suite ya puede mandar sola (D1: cuatro semanas que cuadren).
 *
 * ── Las cinco preguntas (skill `diseno` §0b), contestadas ANTES de la plantilla ──────────────
 *
 * 1. **Qué ve al entrar, y en qué orden.** La última semana que NomiPAQ tiene. Arriba, la lectura
 *    en una línea («De 76 incidencias tecleadas en NomiPAQ, la Suite coincide en 5…») y cuatro
 *    cifras: cuánto coincide, cuántas personas difieren, cuántas no tienen checador y cuántas no
 *    tienen persona en la Suite. Luego el cruce por tipo de incidencia (ahí se ve que el
 *    desacuerdo es casi todo falta injustificada) y al final las personas, primero quien más se
 *    contradice. Medido en prod el 2026-12-16, semana al 11-dic: 76 tecleadas, 5 coinciden; 23
 *    difieren, 34 sin checador, 35 sin persona; de las 71 que sólo tiene NomiPAQ, 51 son días sin
 *    medir.
 * 2. **Qué NO ve.** Nombres de tablas, ni a quien cuadra sin incidencias (a un clic, «Cuadran», con
 *    su conteo). Las equivalencias con NomiPAQ, a un clic desde la línea que dice cuántas faltan.
 * 3. **Accesibilidad.** Por semana (selector), por estado (segmentado con conteos), por tipo de
 *    incidencia (desde su renglón) y por nombre o código (búsqueda); todo queda en la dirección.
 *    Cada persona abre sus días en una ventana encima. Teclado completo; a 390 px las tablas se
 *    apilan. Tarda unos segundos: lo dice mientras carga.
 * 4. **Ligas.** Viene de la tarjeta de incidencias de NomiPAQ (lo que RH tecleó) y de
 *    `/rh/asistencia` (los días de cada persona). Quien no tiene persona va a «Nómina sin
 *    persona» con su código ya buscado. Va a R3 (mandar a NomiPAQ con un botón), que no existe.
 * 5. **Le toca a esta pantalla.** Sí: es la única que compara las dos. Lo único que se corrige aquí
 *    es la equivalencia de claves (en una ventana encima, `[NE.4.2]`), porque cambia la comparación;
 *    lo demás vive en otro lado (la asistencia, NomiPAQ o la cola del puente).
 *
 * Jerarquía: primario = la lectura y cuánto coincide; secundario = el cruce por tipo y las
 * personas que difieren; terciario = los días de cada persona.
 *
 * ⛔ Lo que no puede resolver: la semana de asistencia (jueves a miércoles) no es la de NomiPAQ (sábado a viernes, D2); y quien
 * no checa no tiene cómo capturar sus incidencias en la Suite (D5).
 */
@Component({
  selector: 'app-rh-prenomina',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule, RouterLink, ButtonModule, InputTextModule, SelectModule, TableModule,
    LoadStateComponent, FreshnessPillComponent, MetricStripComponent, SidePeekComponent, SegmentedComponent, ContextHelpComponent,
    RhPrenominaEquivalenciasComponent,
  ],
  template: `
    <section class="surf-page pn-page">
      <header class="surf-page-head">
        <div>
          <h1>Prenómina contra NomiPAQ</h1>
          <p class="pn-sub">Lo que la Suite mandaría, contra lo tecleado en NomiPAQ.</p>
        </div>
        <div class="pn-head-acc">
          @if (opcionesSemana().length) {
            <p-select [options]="opcionesSemana()" optionLabel="label" optionValue="value"
                      [ngModel]="semanaElegida()" (ngModelChange)="elegirSemana($event)"
                      ariaLabel="Viernes de pago" />
          }
          <app-freshness-pill measures="fetch" [since]="leidoEl()" />
          <app-context-help topic="rh-prenomina" />
        </div>
      </header>

      @if (res.isLoading()) {
        <p class="pn-cargando" role="status"><i class="pi pi-spin pi-spinner" aria-hidden="true"></i> Comparando la semana con NomiPAQ…</p>
      }
      <app-load-state [loading]="res.isLoading()" [error]="error()" [isEmpty]="false" (retry)="res.reload()">
        @if (datos(); as d) {
          <div class="pn-lectura">
            <p class="pn-semana-txt">{{ semana(d) }}</p>
            <p class="pn-respuesta">{{ lectura() }}</p>
            @if (d.mapa.propuestos > 0) {
              <p class="pn-mapa-aviso">Equivalencias con NomiPAQ sin confirmar por RH: {{ d.mapa.propuestos }} de {{ d.mapa.propuestos + d.mapa.confirmados }}.
                <button pButton type="button" size="small" [text]="true" severity="secondary" id="pn-equivalencias"
                        (click)="equivalencias.set(true)">Revisar equivalencias</button></p>
            }
            @if (!d.resumen.cierra) {
              <p class="pn-falta" role="alert"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
                Faltan incidencias de NomiPAQ en esta comparación: no la uses para decidir.</p>
            }
            @if (d.mapa.propuestos === 0) {
              <p class="pn-nota">
                @if (d.mapa.confirmados > 0) {
                  <i class="pi pi-check-circle" aria-hidden="true"></i>
                  Calculado con las {{ d.mapa.confirmados }} equivalencias confirmadas por RH.
                } @else {
                  Sin equivalencias con NomiPAQ.
                }
                <button pButton type="button" size="small" [text]="true" severity="secondary" id="pn-equivalencias"
                        (click)="equivalencias.set(true)">Ver equivalencias</button>
              </p>
            }
          </div>

          <app-metric-strip [items]="kpis()" ariaLabel="La semana contra NomiPAQ" (drill)="elegirVista($event, true)" />

          <section class="pn-bloque" aria-labelledby="pn-tipos-t">
            <h2 id="pn-tipos-t">Por incidencia de NomiPAQ</h2>
            <div class="dt-scope">
              <p-table [value]="claves()" dataKey="clave" [sortMode]="'single'"
                       class="surf-table surf-table--plain dt-stack" [tableStyle]="{ 'min-width': '40rem' }">
                <ng-template #header>
                  <tr>
                    <th scope="col" pSortableColumn="nombre">Incidencia en NomiPAQ <p-sort-icon field="nombre" /></th>
                    <th scope="col" class="comm-num" pSortableColumn="coincide">En las dos <p-sort-icon field="coincide" /></th>
                    <th scope="col" class="comm-num" pSortableColumn="soloSuite">Sólo en la Suite <p-sort-icon field="soloSuite" /></th>
                    <th scope="col" class="comm-num" pSortableColumn="soloNomipaq">Sólo en NomiPAQ <p-sort-icon field="soloNomipaq" /></th>
                    <th scope="col" class="pn-acc"><span class="sr-only">Ver personas</span></th>
                  </tr>
                </ng-template>
                <ng-template #body let-c>
                  <tr [class.pn-elegida]="clave() === c.clave">
                    <td role="cell" class="dt-id">
                      <span class="pn-nombre">{{ c.nombre }}</span>
                      <span class="pn-detalle">Clave {{ c.clave }}</span>
                    </td>
                    <td role="cell" class="comm-num" data-label="En las dos (días)">{{ c.coincide }}</td>
                    <td role="cell" class="comm-num" data-label="Sólo en la Suite (días)">{{ c.soloSuite }}</td>
                    <td role="cell" class="comm-num" data-label="Sólo en NomiPAQ (días)">{{ c.soloNomipaq }}</td>
                    <td role="cell" class="pn-acc dt-actions">
                      <button pButton type="button" size="small" [text]="true" severity="secondary"
                              [attr.aria-label]="'Ver las personas con ' + c.nombre" (click)="elegirClave(c.clave)">Ver personas</button>
                    </td>
                  </tr>
                </ng-template>
                <ng-template #footer>
                  <tr>
                    <td role="cell">Total de días</td>
                    <td role="cell" class="comm-num" data-label="En las dos (días)">{{ totalClaves().coincide }}</td>
                    <td role="cell" class="comm-num" data-label="Sólo en la Suite (días)">{{ totalClaves().soloSuite }}</td>
                    <td role="cell" class="comm-num" data-label="Sólo en NomiPAQ (días)">{{ totalClaves().soloNomipaq }}</td>
                    <td role="cell"></td>
                  </tr>
                </ng-template>
                <ng-template #emptymessage>
                  <tr><td role="cell" colspan="5" class="pn-vacio">Ni la Suite ni NomiPAQ tienen incidencias esta semana.</td></tr>
                </ng-template>
              </p-table>
            </div>
            @if (d.resumen.sinMapa.length) {
              <p class="pn-nota">Sin equivalente en NomiPAQ: {{ sinMapaSemana() }}
                <button pButton type="button" size="small" [text]="true" severity="secondary"
                        (click)="equivalencias.set(true)">Asignar clave</button></p>
            }
          </section>

          <section class="pn-bloque" aria-labelledby="pn-personas-t">
            <h2 id="pn-personas-t">Personas</h2>
            <div class="pn-barra" role="group" aria-label="Qué personas mostrar">
              <app-segmented [options]="vistas()" [value]="vista()" (valueChange)="elegirVista($event)" ariaLabel="Qué personas mostrar" />
              <input pInputText type="search" class="pn-buscar" enterkeyhint="search" autocomplete="off"
                     placeholder="Buscar por nombre o código" aria-label="Buscar por nombre o código"
                     [ngModel]="q()" (ngModelChange)="q.set($event)" />
              <span class="pn-cuenta" aria-live="polite">{{ visibles().length }} de {{ filas().length }}</span>
            </div>
            @if (clave(); as k) {
              <p class="pn-filtro">
                Sólo quien tiene <strong>{{ nombreDeClave(k) }}</strong> algún día.
                <button pButton type="button" size="small" [text]="true" severity="secondary" icon="pi pi-times"
                        (click)="elegirClave(null)">Quitar</button>
              </p>
            }

            <div class="dt-scope">
              <p-table [value]="visibles()" dataKey="codigo" [sortMode]="'single'"
                       [paginator]="visibles().length > 50" [rows]="50"
                       class="surf-table surf-table--plain surf-table--sticky dt-stack" [tableStyle]="{ 'min-width': '56rem' }">
                <ng-template #header>
                  <tr>
                    <th scope="col" pSortableColumn="nombre">Persona en la nómina <p-sort-icon field="nombre" /></th>
                    <th scope="col">Estado</th>
                    <th scope="col" pSortableColumn="plazas">Plaza <p-sort-icon field="plazas" /></th>
                    <th scope="col" class="comm-num" pSortableColumn="coincide">En las dos <p-sort-icon field="coincide" /></th>
                    <th scope="col" class="comm-num" pSortableColumn="soloSuite">Sólo en la Suite <p-sort-icon field="soloSuite" /></th>
                    <th scope="col" class="comm-num" pSortableColumn="soloNomipaq">Sólo en NomiPAQ <p-sort-icon field="soloNomipaq" /></th>
                    <th scope="col" class="pn-acc"><span class="sr-only">Ver días</span></th>
                  </tr>
                </ng-template>
                <ng-template #body let-f>
                  <tr>
                    <td role="cell" class="dt-id">
                      <span class="pn-nombre">{{ f.nombre || 'Sin nombre en la nómina' }}</span>
                      <span class="pn-detalle">Código de nómina {{ f.codigo }}</span>
                    </td>
                    <td role="cell" data-label="Estado">
                      <span class="pn-estado"><i [class]="icono(f.persona)" aria-hidden="true"></i> {{ estado(f.persona) }}</span>
                      @if (f.persona.estado === 'sin_puente') {
                        <span class="pn-detalle">{{ motivo(f.persona) }}</span>
                      }
                    </td>
                    <td role="cell" data-label="Plaza">{{ f.plazas || '—' }}</td>
                    <td role="cell" class="comm-num" data-label="En las dos (días)">{{ f.coincide }}</td>
                    <td role="cell" class="comm-num" data-label="Sólo en la Suite (días)">{{ f.soloSuite }}</td>
                    <td role="cell" class="comm-num" data-label="Sólo en NomiPAQ (días)">
                      {{ f.soloNomipaq }}
                      @if (f.sinMedir) { <span class="pn-detalle">{{ f.sinMedir }} sin medir</span> }
                    </td>
                    <td role="cell" class="pn-acc dt-actions">
                      <button pButton type="button" size="small" [outlined]="true" severity="secondary" [id]="'pn-ver-' + f.codigo"
                              [attr.aria-label]="'Ver los días de ' + (f.nombre || f.codigo)" (click)="abrir(f)">Ver días</button>
                    </td>
                  </tr>
                </ng-template>
                <ng-template #footer>
                  <tr>
                    <td role="cell" colspan="3">Total: {{ visibles().length }} {{ visibles().length === 1 ? 'persona' : 'personas' }}</td>
                    <td role="cell" class="comm-num" data-label="En las dos (días)">{{ totalVisibles().coincide }}</td>
                    <td role="cell" class="comm-num" data-label="Sólo en la Suite (días)">{{ totalVisibles().soloSuite }}</td>
                    <td role="cell" class="comm-num" data-label="Sólo en NomiPAQ (días)">{{ totalVisibles().soloNomipaq }}</td>
                    <td role="cell"></td>
                  </tr>
                </ng-template>
                <ng-template #emptymessage>
                  <tr><td role="cell" colspan="7" class="pn-vacio">{{ tituloVacio() }}</td></tr>
                </ng-template>
              </p-table>
            </div>
          </section>
        }
      </app-load-state>

      <app-side-peek [open]="!!abierta()" (openChange)="!$event && cerrar()" [width]="560"
                     [title]="abierta()?.nombre || 'Sin nombre en la nómina'" [subtitle]="subtituloPeek()">
        @if (abierta(); as f) {
          <p class="pn-p-estado"><i [class]="icono(f.persona)" aria-hidden="true"></i> {{ estado(f.persona) }}
            @if (f.persona.estado === 'sin_puente') { · {{ motivo(f.persona) }} }
          </p>
          @if (f.persona.estado === 'sin_puente') {
            <a pButton [outlined]="true" size="small" icon="pi pi-link" routerLink="/rh/nomina-sin-persona"
               [queryParams]="{ q: f.codigo }">Ligar en Nómina sin persona</a>
          }
          @if (f.persona.diasSinMedir) {
            <p class="pn-detalle">{{ f.persona.diasSinMedir }} {{ f.persona.diasSinMedir === 1 ? 'día' : 'días' }} de la semana sin checadas en la Suite.</p>
          }

          @if (diasAbiertos().length) {
            <ol class="pn-dias" aria-label="Días con incidencias">
              @for (dia of diasAbiertos(); track dia.fecha) {
                <li>
                  <h3>{{ dia.etiqueta }}</h3>
                  <ul>
                    @for (x of dia.renglones; track x.clave + x.resultado) {
                      <li>
                        <span class="pn-nombre">{{ x.incidencia }}</span>
                        <span class="pn-lado"><i [class]="x.resultado === 'coincide' ? 'pi pi-check' : 'pi pi-arrows-h'" aria-hidden="true"></i> {{ x.lado }}</span>
                        @if (x.enLaSuite) { <span class="pn-detalle">En la Suite: {{ x.enLaSuite }}</span> }
                        @if (x.sinMedir) { <span class="pn-detalle">La Suite no midió ese día</span> }
                      </li>
                    }
                  </ul>
                </li>
              }
            </ol>
          } @else {
            <p class="pn-detalle">Ni la Suite ni NomiPAQ tienen incidencias suyas esta semana.</p>
          }

          @if (f.persona.sinMapa.length) {
            <p class="pn-nota">Sin equivalente en NomiPAQ: {{ sinMapaDePersona() }}</p>
          }
        }
      </app-side-peek>

      <app-rh-prenomina-equivalencias [(open)]="equivalencias" [evidencia]="datos()?.resumen?.porClave ?? []" (cambio)="res.reload()" />
    </section>
  `,
  styles: [`
    :host { display: block; container-type: inline-size; }
    .dt-scope { min-width: 0; }
    .pn-page { display: flex; flex-direction: column; gap: var(--sp-4); min-height: 0; }
    .pn-sub { margin: var(--sp-1) 0 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .pn-head-acc { display: flex; flex-wrap: wrap; gap: var(--sp-3); align-items: center; }
    .pn-lectura { display: flex; flex-direction: column; gap: var(--sp-1); }
    .pn-semana-txt { margin: 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .pn-mapa-aviso { margin: 0; font-size: var(--fs-body); color: var(--text-main); display: flex; flex-wrap: wrap; gap: var(--sp-2); align-items: center; }
    .pn-respuesta { margin: 0; font-size: var(--fs-lg); font-weight: var(--fw-medium); color: var(--fg-1); font-variant-numeric: tabular-nums; }
    .pn-falta { margin: 0; display: flex; gap: var(--sp-2); align-items: baseline; color: var(--bad-fg); }
    .pn-nota { margin: 0; display: flex; flex-wrap: wrap; gap: var(--sp-1); align-items: baseline; font-size: var(--fs-sm); color: var(--text-muted); }
    .pn-bloque { display: flex; flex-direction: column; gap: var(--sp-3); }
    .pn-bloque h2 { margin: 0; font-size: var(--fs-body); color: var(--fg-1); }
    .pn-barra { display: flex; flex-wrap: wrap; gap: var(--sp-3); align-items: center; }
    .pn-buscar { flex: 1 1 16rem; max-width: 24rem; }
    .pn-cuenta { font-size: var(--fs-sm); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .pn-filtro { margin: 0; display: flex; flex-wrap: wrap; gap: var(--sp-2); align-items: center; font-size: var(--fs-sm); color: var(--fg-2); }
    .pn-nombre { display: block; font-weight: var(--fw-medium); color: var(--fg-1); }
    .pn-detalle { display: block; font-size: var(--fs-xs); color: var(--text-muted); }
    .pn-estado { display: inline-flex; gap: var(--sp-1); align-items: baseline; color: var(--fg-1); }
    .pn-elegida td { background: var(--overlay-selected); }
    .pn-vacio { color: var(--text-muted); }
    .pn-cargando { margin: 0; display: flex; gap: var(--sp-2); align-items: baseline; font-size: var(--fs-sm); color: var(--text-muted); }
    .pn-acc { white-space: nowrap; text-align: right; }
    .pn-p-estado { margin: 0 0 var(--sp-3); display: flex; flex-wrap: wrap; gap: var(--sp-1); align-items: baseline; color: var(--fg-1); }
    .pn-dias { list-style: none; margin: var(--sp-4) 0 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-4); }
    .pn-dias h3 { margin: 0 0 var(--sp-1); font-size: var(--fs-sm); color: var(--fg-2); }
    .pn-dias ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
    .pn-dias ul li { padding: var(--sp-2) 0; border-bottom: 1px solid var(--border-color); }
    .pn-lado { display: inline-flex; gap: var(--sp-1); align-items: baseline; font-size: var(--fs-sm); color: var(--fg-2); }
    @media (pointer: coarse) { .pn-acc button { min-height: 44px; } }
  `],
})
export class RhPrenominaComponent {
  private readonly svc = inject(NominaPrenominaService);
  private readonly location = inject(Location);
  private readonly route = inject(ActivatedRoute);

  // ── La semana ─────────────────────────────────────────────────────────────────────────────

  private readonly qp = this.route.snapshot.queryParamMap;
  readonly viernes = signal<string | undefined>(this.qp.get('viernes') || undefined);
  readonly leidoEl = signal<number | null>(null);

  readonly res = rxResource({
    params: () => ({ viernes: this.viernes() }),
    stream: ({ params }) => this.svc.sombra(params.viernes).pipe(tap(() => this.leidoEl.set(Date.now()))),
  });
  // En error, `value()` lanza: se lee sólo si hay valor, y el error lo dice `error()`.
  readonly datos = computed<HrPrenominaSombraDto | null>(() => (this.res.hasValue() ? this.res.value() : null));
  readonly error = computed(() => {
    const e = this.res.error() as HttpErrorResponse | undefined;
    return e ? motivoHttp(e, 'comparar la semana con NomiPAQ') : null;
  });

  readonly semanaElegida = computed(() => this.viernes() ?? this.datos()?.periodo.hasta ?? null);
  readonly opcionesSemana = computed(() => opcionesDeSemana(this.datos()?.semanas ?? []));

  private readonly nombresDeClave = computed(() => mapaDe(this.datos()?.nombresDeClave, 'clave', 'nombre'));
  private readonly nombresDeTipo = computed(() => mapaDe(this.datos()?.nombresDeTipo, 'tipo', 'nombre'));
  private readonly nombresDePlaza = computed(() => mapaDe(this.datos()?.nombresDePlaza, 'plaza', 'nombre'));

  readonly lectura = computed(() => {
    const d = this.datos();
    return d ? lecturaDeLaSemana(d.resumen) : '';
  });

  readonly kpis = computed<MetricStripItem[]>(() => {
    const d = this.datos();
    if (!d) return [];
    const r = d.resumen;
    return [
      { label: 'Coinciden', value: r.coincide, format: 'number',
        sub: `de ${r.testigo} ${r.testigo === 1 ? 'incidencia tecleada' : 'incidencias tecleadas'} en NomiPAQ` },
      { label: 'Difieren', value: r.difieren, format: 'number', sub: r.difieren === 1 ? 'persona' : 'personas',
        drill: 'difieren', drillLabel: 'Ver las personas que difieren' },
      { label: 'Sin checador', value: r.sinReloj, format: 'number', sub: 'la Suite no tiene sus días',
        drill: 'sin_reloj', drillLabel: 'Ver las personas sin checador' },
      { label: 'Sin persona en la Suite', value: r.sinPuente, format: 'number', sub: 'se ligan en Nómina sin persona',
        drill: 'sin_puente', drillLabel: 'Ver las personas sin persona en la Suite' },
    ];
  });

  // ── El cruce por tipo de incidencia ───────────────────────────────────────────────────────

  readonly claves = computed(() => {
    const d = this.datos();
    return d ? filasDeClave(d.resumen, this.nombresDeClave()) : [];
  });
  readonly totalClaves = computed(() => totalDeClaves(this.claves()));
  readonly sinMapaSemana = computed(() =>
    (this.datos()?.resumen.sinMapa ?? []).map((s) => `${this.tipo(s.tipo)} (${s.dias} ${s.dias === 1 ? 'día' : 'días'})`).join(', '));

  // ── Las personas: vista, tipo y búsqueda, en la dirección ─────────────────────────────────

  readonly vista = signal<VistaPrenomina>(esVista(this.qp.get('vista')) ? this.qp.get('vista') as VistaPrenomina : 'difieren');
  readonly clave = signal<string | null>(this.qp.get('clave') || null);
  readonly q = signal(this.qp.get('q') ?? '');

  readonly filas = computed(() => ordenarFilas(filasDePersonas(this.datos()?.personas ?? [], this.nombresDePlaza())));
  readonly conteos = computed(() => cuentaPorVista(this.datos()?.personas ?? []));
  readonly vistas = computed<SegOption[]>(() => {
    const c = this.datos() ? this.conteos() : null;
    return [
      { label: 'Difieren', value: 'difieren', count: c?.difieren },
      { label: 'Sin checador', value: 'sin_reloj', count: c?.sin_reloj },
      { label: 'Sin persona', value: 'sin_puente', count: c?.sin_puente },
      { label: 'Cuadran', value: 'cuadran', count: c?.cuadran },
      { label: 'Todas', value: 'todas', count: c?.todas },
    ];
  });

  readonly visibles = computed(() => {
    const porVista = filtrarFilas(this.filas(), this.vista(), this.clave());
    return filtrarPorBusqueda(porVista, this.q(), (f) => [f.nombre, f.codigo, f.plazas]);
  });
  readonly totalVisibles = computed(() => totalDeClaves(this.visibles()));

  readonly tituloVacio = computed(() => {
    if (this.q().trim()) return 'Nadie con esa búsqueda.';
    if (this.clave()) return 'Nadie de este grupo tiene esa incidencia.';
    return this.vista() === 'difieren' ? 'Nadie difiere esta semana.' : 'Nadie en este grupo.';
  });

  constructor() {
    /** Lo que la persona eligió se escribe en la dirección: un enlace compartido abre lo mismo. */
    effect(() => {
      const viernes = this.viernes();
      const v = this.vista();
      const k = this.clave();
      const q = this.q().trim();
      let p = new HttpParams();
      if (viernes) p = p.set('viernes', viernes);
      if (v !== 'difieren') p = p.set('vista', v);
      if (k) p = p.set('clave', k);
      if (q) p = p.set('q', q);
      this.location.replaceState(this.location.path().split('?')[0], p.toString());
    });
  }

  elegirSemana(s: string): void {
    if (!s || s === this.semanaElegida()) return;
    this.cerrar();
    this.viernes.set(s);
  }

  /** Desde el segmentado o desde una cifra de arriba (que además lleva la vista a la tabla). */
  elegirVista(v: string, desdeCifra = false): void {
    if (!esVista(v)) return;
    this.vista.set(v);
    if (desdeCifra) {
      this.clave.set(null);
      setTimeout(() => document.getElementById('pn-personas-t')?.scrollIntoView({ block: 'start' }));
    }
  }

  /** Ver a quién le toca una incidencia: todas las personas que la tienen algún día. */
  elegirClave(k: string | null): void {
    this.clave.set(k);
    if (k) {
      this.vista.set('todas');
      setTimeout(() => document.getElementById('pn-personas-t')?.scrollIntoView({ block: 'start' }));
    }
  }

  // ── Los días de una persona ───────────────────────────────────────────────────────────────

  readonly abierta = signal<FilaDePersona | null>(null);
  /** El panel de equivalencias con NomiPAQ: al cambiar una, la semana se vuelve a comparar. */
  readonly equivalencias = signal(false);
  readonly diasAbiertos = computed(() => {
    const f = this.abierta();
    const clave = this.nombresDeClave();
    const tipo = this.nombresDeTipo();
    return f ? diasDePersona(f.persona, clave, tipo) : [];
  });
  readonly subtituloPeek = computed(() => {
    const f = this.abierta();
    return f ? `Código de nómina ${f.codigo}${f.plazas ? ' · ' + f.plazas : ''}` : null;
  });

  readonly sinMapaDePersona = computed(() =>
    (this.abierta()?.persona.sinMapa ?? []).map((s) => `${this.tipo(s.tipo)} el ${fechaEnPalabras(s.fecha)}`).join(', '));

  abrir(f: FilaDePersona): void { this.abierta.set(f); }

  cerrar(): void {
    const f = this.abierta();
    this.abierta.set(null);
    if (f) setTimeout(() => document.getElementById('pn-ver-' + f.codigo)?.focus());
  }

  // ── Lo que la plantilla pregunta ──────────────────────────────────────────────────────────

  semana(d: HrPrenominaSombraDto) { return semanaEnPalabras(d.periodo); }
  estado(p: HrPersonaPrenominaDto) { return estadoEnPalabras(p.estado); }
  icono(p: HrPersonaPrenominaDto) { return iconoDeEstado(p.estado); }
  motivo(p: HrPersonaPrenominaDto) { return motivoSinPuenteEnPalabras(p.motivoSinPuente); }
  nombreDeClave(k: string) { return this.nombresDeClave().get(k) ?? k; }
  tipo(t: string) { return this.nombresDeTipo().get(t) ?? 'Otra incidencia'; }
}
