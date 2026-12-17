import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { MessageService } from 'primeng/api';
import type { BandejaDuplicados, ClaveDuplicada, GrupoDuplicado } from '@megadulces/contracts';
import { filtrarPorBusqueda } from '@megadulces/ui-web';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { SegmentedComponent, type SegOption } from '../../../shared/components/segmented/segmented.component';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { AltaClientesService } from '../alta-clientes.service';

type Vista = 'pendientes' | 'probables' | 'sin_venta' | 'todos';
/** La opción «son clientes distintos» en la ventana de decidir: no es una clave. */
const DISTINTOS = 'distintos';

/**
 * `[ALC.6.2]` **Clientes repetidos en Kepler** — la bandeja de revisión.
 *
 * Las cinco preguntas (skill `diseno` §0b), contestadas antes de la plantilla:
 *  1. Al entrar: cuántos grupos faltan por revisar y cuántos clientes tiene el maestro (el
 *     denominador). Abre en «Por revisar» —los que tienen alguna clave que vende, que son los que
 *     cuentan para la meta (`[ALC.10.4.2]`)— y arriba los de una sola clave viva: se deciden en segundos.
 *  2. No se ve: el RFC —es un dato fiscal y no necesita salir para decidir—, ni los grupos ya
 *     resueltos o sin venta reciente (a un clic, con su conteo).
 *  3. Acceso: se busca por nombre o clave; cada clave dice si vende, su saldo y, pidiéndolo, su última
 *     venta; la decisión se toma en la misma fila donde se ve el problema, y se puede cambiar.
 *  4. Ligada a: el alta de clientes, que es donde se evita crear el siguiente duplicado; y a
 *     Kepler, donde una persona ejecuta la baja — aquí queda el acuerdo, no la ejecución.
 *  5. Le toca a esta pantalla: quien da de alta clientes es quien sabe si dos fichas son el mismo
 *     negocio. Ver, lo puede quien ve la bandeja; decidir, quien captura altas.
 *
 * Jerarquía: primario = cuántos faltan · secundario = el grupo y sus claves · terciario = el saldo,
 * las bases y quién lo decidió.
 *
 * ⛔⛔ **Esta pantalla NO fusiona ni da de baja a nadie.** En 36 de los 126 grupos con venta siguen
 * vendiendo dos claves o más, y hay claves con saldo abierto. Lo que se guarda es la decisión, y la baja la hace una persona en Kepler.
 *
 * ⚠️ La fecha de la última venta **no se trae con la lista**: cuesta ~1.1 s por grupo (medido contra
 * prod). Lo que sí viene es si vendió en 90 días.
 */
@Component({
  selector: 'app-alta-clientes-duplicados',
  standalone: true,
  imports: [
    DatePipe, DecimalPipe, FormsModule, ButtonModule, DialogModule, InputTextModule, TableModule, TagModule,
    LoadStateComponent, FreshnessPillComponent, MetricStripComponent, SegmentedComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog [visible]="abierto()" (visibleChange)="!$event && cerrar.emit()" [modal]="true"
              header="Clientes repetidos en Kepler" [style]="{ width: '58rem', maxWidth: '96vw' }"
              [draggable]="false" [dismissableMask]="true">
      <app-load-state [loading]="cargando()" [error]="error()" [isEmpty]="!grupos().length"
                      [skeletonRows]="6" emptyTitle="Ningún cliente repetido" (retry)="cargar()" class="dt-scope">
        <div class="ad-top">
          <app-metric-strip [items]="metricas()" [contenedor]="false" ariaLabel="Clientes repetidos en Kepler" />
          <app-freshness-pill measures="fetch" [since]="leidoEn()" label="leído del ERP" />
        </div>

        <p class="ad-aviso" role="status">
          Aquí se decide; la baja la hace una persona en Kepler. La Suite no modifica el maestro.
        </p>

        <div class="ad-controles">
          <app-segmented [options]="vistas()" [value]="vista()" (valueChange)="vista.set($any($event))"
                         ariaLabel="Qué grupos mostrar" />
          <input pInputText type="search" class="ad-buscar" [ngModel]="busqueda()" (ngModelChange)="busqueda.set($event)"
                 placeholder="Buscar por nombre o clave" aria-label="Buscar por nombre o clave" autocomplete="off" enterkeyhint="search" />
        </div>

        <p-table [value]="visibles()" dataKey="llave" size="small" [paginator]="visibles().length > 25" [rows]="25"
                 class="surf-table surf-table--plain dt-stack">
          <ng-template #header>
            <tr>
              <th scope="col">Claves de Kepler</th>
              <th scope="col">Por qué</th>
              <th scope="col" class="comm-num">Saldo abierto<br><span class="ad-sub">con impuestos</span></th>
              <th scope="col">Decisión</th>
            </tr>
          </ng-template>
          <ng-template #body let-g>
            <tr>
              <td role="cell" class="dt-id"><div>
                <ul class="ad-claves">
                  @for (c of g.claves; track c.clave) {
                    <li>
                      <span class="ad-mono">{{ c.clave }}</span> {{ c.nombre }}
                      <span class="ad-sub" [class.ad-vende]="c.activa">{{ comoVa(c) }}</span>
                    </li>
                  }
                </ul>
                @if (!medidos().has(llave(g))) {
                  <button pButton type="button" size="small" class="p-button-text p-button-sm"
                          [disabled]="midiendo() === llave(g)" (click)="medir(g)">
                    {{ midiendo() === llave(g) ? 'Midiendo…' : 'Ver su movimiento' }}
                  </button>
                }
              </div></td>
              <td role="cell" data-label="Por qué"><div>
                @if (g.mismo_nombre) { <p-tag severity="warn" value="Mismo RFC y mismo nombre" /> }
                @else { <p-tag severity="info" value="Mismo RFC, nombre distinto" /> }
                @if (g.reabierto) { <div class="ad-ojo">Entró otra clave: decide otra vez</div> }
                @if (g.pareja_clave_vieja) { <div class="ad-sub">clave vieja y clave nueva</div> }
              </div></td>
              <td role="cell" data-label="Saldo abierto con impuestos" class="comm-num dt-num">
                @if (saldoDe(g); as s) { <span class="ad-saldo">{{ s | number:'1.2-2' }}</span> }
                @else { <span class="ad-faint">—</span> }
              </td>
              <td role="cell" data-label="Decisión">
                @if (g.estado === 'pendiente') {
                  @if (puedeDecidir()) {
                    <div class="ad-decidir">
                      <button pButton type="button" size="small" severity="secondary" [outlined]="true"
                              class="p-button-sm" [disabled]="guardando()" (click)="abrirDecision(g)">Decidir</button>
                      <button pButton type="button" size="small" class="p-button-text p-button-sm"
                              [disabled]="guardando()" (click)="noEsDuplicado(g)">No es duplicado</button>
                    </div>
                  } @else { <span class="ad-faint">Por revisar</span> }
                } @else {
                  <div>
                    <strong>{{ g.estado === 'revisado' ? 'Se conserva ' + g.clave_conservar : 'No es duplicado' }}</strong>
                    <div class="ad-sub">
                      {{ g.decidido_por_nombre || 'sistema' }}
                      @if (g.decidido_el) { · {{ g.decidido_el | date:'dd/MM/yy' }} }
                    </div>
                    @if (g.nota) { <div class="ad-sub">{{ g.nota }}</div> }
                    @if (retiradasQueVenden(g); as r) { <div class="ad-ojo">{{ r }} sigue vendiendo: dala de baja en Kepler</div> }
                    @if (puedeDecidir()) {
                      <button pButton type="button" size="small" class="p-button-text p-button-sm" [disabled]="guardando()"
                              [attr.aria-label]="'Cambiar la decisión de ' + g.claves[0].clave" (click)="abrirDecision(g)">Cambiar</button>
                    }
                  </div>
                }
              </td>
            </tr>
          </ng-template>
          <ng-template #emptymessage>
            <tr><td colspan="4" role="cell">{{ busqueda() ? 'Ninguno con esa búsqueda.' : 'Ninguno por aquí.' }}</td></tr>
          </ng-template>
        </p-table>
      </app-load-state>
    </p-dialog>

    <!-- La decisión, en su propio paso: qué clave se queda y por qué. -->
    <p-dialog [visible]="!!decidiendo()" (visibleChange)="!$event && decidiendo.set(null)" [modal]="true"
              header="¿Cuál clave se conserva?" [style]="{ width: '32rem', maxWidth: '96vw' }" [draggable]="false">
      @if (decidiendo(); as g) {
        <div class="ad-form">
          @for (c of g.claves; track c.clave) {
            <label class="ad-opcion">
              <input type="radio" name="conservar" [value]="c.clave" [(ngModel)]="conservar" />
              <span><span class="ad-mono">{{ c.clave }}</span> {{ c.nombre }}
                @if (c.activa) { <strong class="ad-sub ad-vende">vende</strong> } @else if (c.activa === false) { <span class="ad-sub">sin venta en 90 días</span> }</span>
            </label>
          }
          <label class="ad-opcion">
            <input type="radio" name="conservar" [value]="distintos" [(ngModel)]="conservar" />
            <span>Ninguna se retira: son clientes distintos</span>
          </label>
          <label class="ad-nota">
            <span>Por qué (queda registrado)</span>
            <input pInputText type="text" [(ngModel)]="nota" maxlength="300"
                   placeholder="Ej. la clave vieja ya no se usa desde el cambio de razón social" />
          </label>
          @if (conservar !== distintos) {
            <p class="ad-sub">Las demás claves quedan marcadas para darlas de baja en Kepler. La Suite no las toca.</p>
          }
          <div class="ad-botones">
            <button pButton type="button" severity="secondary" [text]="true" (click)="decidiendo.set(null)">Cancelar</button>
            <button pButton type="button" [disabled]="!conservar || guardando()" (click)="guardar(g)">Guardar la decisión</button>
          </div>
        </div>
      }
    </p-dialog>
  `,
  styles: [`
    :host { display: block; }
    .ad-top { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: var(--sp-3); margin: 0 0 var(--sp-3); }
    .ad-aviso { margin: 0 0 var(--sp-3); font-size: var(--fs-sm); color: var(--text-muted); }
    .ad-controles { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--sp-3); margin: 0 0 var(--sp-3); }
    .ad-buscar { flex: 1 1 14rem; min-width: 0; max-width: 22rem; }
    .ad-vende { color: var(--text-main); font-weight: var(--fw-medium); }
    .ad-claves { margin: 0; padding-left: var(--sp-4); font-weight: var(--fw-regular); }
    .ad-claves li { margin-bottom: var(--sp-1); }
    .ad-mono { font-family: var(--font-mono, monospace); font-weight: 600; }
    .ad-sub { font-size: var(--fs-xs); color: var(--text-muted); }
    .ad-faint { color: var(--text-faint); }
    .ad-ojo { font-size: var(--fs-xs); color: var(--warn-soft-fg); }
    th.comm-num, td.comm-num { text-align: right; }
    .ad-saldo { font-variant-numeric: tabular-nums; font-weight: 600; }
    .ad-decidir { display: flex; gap: var(--sp-2); flex-wrap: wrap; }
    .ad-form { display: flex; flex-direction: column; gap: var(--sp-3); }
    .ad-opcion { display: flex; align-items: center; gap: var(--sp-2); cursor: pointer; }
    .ad-nota { display: flex; flex-direction: column; gap: var(--sp-1); font-size: var(--fs-sm); }
    .ad-botones { display: flex; justify-content: flex-end; gap: var(--sp-2); }
    @media (pointer: coarse) {
      button, .ad-buscar, .ad-nota input, .ad-opcion { min-height: var(--tap-min); }
      :host { --p-button-icon-only-width: var(--tap-min); --p-paginator-nav-button-width: var(--tap-min); --p-paginator-nav-button-height: var(--tap-min); }
    }
  `],
})
export class AltaClientesDuplicadosComponent {
  readonly abierto = input.required<boolean>();
  /** La clave con la que llega quien viene de «Avance de clientes»: abre ya filtrado a su grupo. */
  readonly buscar = input('');
  readonly cerrar = output<void>();

  private readonly api = inject(AltaClientesService);
  private readonly toast = inject(MessageService);

  readonly bandeja = signal<BandejaDuplicados | null>(null);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly leidoEn = signal<Date | null>(null);
  readonly guardando = signal(false);
  readonly midiendo = signal<string | null>(null);
  /** Grupos cuyo movimiento YA se midió: lo demás dice «sin medir», no «sin ventas». */
  readonly medidos = signal<Set<string>>(new Set());
  readonly vista = signal<Vista>('pendientes');
  readonly busqueda = signal('');
  readonly distintos = DISTINTOS;
  readonly decidiendo = signal<GrupoDuplicado | null>(null);
  conservar = '';
  nota = '';

  readonly grupos = computed(() => this.bandeja()?.grupos ?? []);
  readonly puedeDecidir = computed(() => this.bandeja()?.puede_decidir === true && this.bandeja()?.migrada === true);
  /** Lo que cuenta para la meta: pendiente y con alguna clave que vende. Lo que ya no vende va aparte. */
  readonly pendientes = computed(() => this.grupos().filter((g) => g.estado === 'pendiente' && g.activas > 0));
  readonly sinVenta = computed(() => this.grupos().filter((g) => g.estado === 'pendiente' && !g.activas));
  readonly probables = computed(() => this.pendientes().filter((g) => g.mismo_nombre));

  readonly metricas = computed<MetricStripItem[]>(() => [
    { label: 'Grupos por revisar', value: this.pendientes().length, format: 'number' },
    { label: 'De ésos, sólo una vende', value: this.pendientes().filter((g) => g.activas === 1).length, format: 'number' },
    { label: 'Con el mismo nombre', value: this.probables().length, format: 'number' },
    { label: 'Clientes en Kepler', value: this.bandeja()?.clientes_en_kepler ?? 0, format: 'number' },
  ]);

  readonly vistas = computed<SegOption[]>(() => [
    { value: 'pendientes', label: `Por revisar (${this.pendientes().length})` },
    { value: 'probables', label: `Mismo nombre (${this.probables().length})` },
    { value: 'sin_venta', label: `Sin venta reciente (${this.sinVenta().length})` },
    { value: 'todos', label: `Todos (${this.grupos().length})` },
  ]);

  readonly visibles = computed(() => {
    const v = this.vista();
    const base = v === 'probables' ? this.probables() : v === 'pendientes' ? this.pendientes() : v === 'sin_venta' ? this.sinVenta() : this.grupos();
    return filtrarPorBusqueda(base, this.busqueda(), (g) => g.claves.flatMap((c) => [c.clave, c.nombre])).map((g) => ({ ...g, llave: this.llave(g) }));
  });

  constructor() {
    effect(() => {
      if (!this.abierto()) return;
      const b = this.buscar();
      untracked(() => { this.busqueda.set(b); this.cargar(); });
    });
  }

  /** Un grupo se identifica por sus claves: el RFC que lo agrupa no sale del servidor. */
  llave(g: GrupoDuplicado): string { return g.claves.map((c) => c.clave).join('|'); }

  /** Cómo va una clave, en una línea. Lo que no se ha pedido no se dice: ni «sin ventas» ni un cero. */
  comoVa(c: ClaveDuplicada): string {
    const dia = c.ultima_venta?.slice(0, 10).split('-').reverse().join('/');
    return [
      c.activa ? 'vende' : c.documentos === 0 ? 'sin venta en 2 años' : c.activa === false ? 'sin venta en 90 días' : '',
      dia ? `última venta ${dia}` : '',
      c.documentos ? `${c.documentos} ${c.documentos === 1 ? 'documento' : 'documentos'} en 2 años` : '',
      c.bases < 9 ? `sólo en ${c.bases} de 9 sucursales` : '',
    ].filter(Boolean).join(' · ');
  }

  saldoDe(g: GrupoDuplicado): number | null {
    const s = g.claves.reduce((a, c) => a + (c.saldo ?? 0), 0);
    return s ? s : null;
  }

  cargar(): void {
    this.cargando.set(true);
    this.error.set(null);
    this.api.duplicadosDeKepler().subscribe({
      next: (b) => {
        this.bandeja.set(b);
        this.leidoEn.set(new Date());
        this.cargando.set(false);
        // Quien llega con una clave la ve, esté donde esté: no aterriza en una lista vacía.
        if (this.busqueda() && !this.visibles().length) this.vista.set('todos');
      },
      error: (e: HttpErrorResponse) => {
        this.error.set(motivoHttp(e, 'cargar los clientes repetidos'));
        this.cargando.set(false);
      },
    });
  }

  /** El movimiento se pide por grupo: cuesta ~1.1 s y no se le cobra a quien sólo mira la lista. */
  medir(g: GrupoDuplicado): void {
    const llave = this.llave(g);
    this.midiendo.set(llave);
    this.api.movimientoDeDuplicados(g.claves.map((c) => c.clave)).subscribe({
      next: (filas) => {
        const porClave = new Map(filas.map((f) => [f.clave, f]));
        this.bandeja.update((b) => !b ? b : ({
          ...b,
          grupos: b.grupos.map((x) => this.llave(x) !== llave ? x : ({
            ...x,
            claves: x.claves.map((c) => {
              const f = porClave.get(c.clave);
              return f ? { ...c, ultima_venta: f.ultima_venta, documentos: f.documentos } : c;
            }),
          })),
        }));
        this.medidos.update((s) => new Set(s).add(llave));
        this.midiendo.set(null);
      },
      error: (e: HttpErrorResponse) => {
        this.midiendo.set(null);
        this.toast.add({ severity: 'error', summary: 'No se pudo ver su movimiento', detail: motivoHttp(e, 'ver su movimiento'), life: 6000 });
      },
    });
  }

  abrirDecision(g: GrupoDuplicado): void {
    // Al cambiar una decisión se parte de la que hay.
    this.conservar = g.estado === 'no_es_duplicado' ? DISTINTOS : g.clave_conservar ?? '';
    this.nota = g.nota ?? '';
    this.decidiendo.set(g);
  }

  noEsDuplicado(g: GrupoDuplicado): void {
    this.enviar(g, 'no_es_duplicado', null, null);
  }

  guardar(g: GrupoDuplicado): void {
    const nota = this.nota.trim() || null;
    if (this.conservar === DISTINTOS) this.enviar(g, 'no_es_duplicado', null, nota);
    else this.enviar(g, 'revisado', this.conservar, nota);
  }

  /** «Es el mismo» cuenta para la que se queda; la retirada que sigue vendiendo deja el caso abierto. */
  retiradasQueVenden(g: GrupoDuplicado): string {
    if (g.estado !== 'revisado') return '';
    return g.claves.filter((c) => c.activa && c.clave !== g.clave_conservar).map((c) => c.clave).join(' y ');
  }

  private enviar(g: GrupoDuplicado, estado: GrupoDuplicado['estado'], conservar: string | null, nota: string | null): void {
    this.guardando.set(true);
    this.api.decidirDuplicado({ claves: g.claves.map((c) => c.clave), estado, clave_conservar: conservar, nota }).subscribe({
      next: (d) => {
        const llave = this.llave(g);
        this.bandeja.update((b) => !b ? b : ({ ...b, grupos: b.grupos.map((x) => (this.llave(x) === llave ? { ...x, ...d, reabierto: false } : x)) }));
        this.guardando.set(false);
        this.decidiendo.set(null);
        this.toast.add({ severity: 'success', summary: 'Decisión guardada' });
      },
      error: (e: HttpErrorResponse) => {
        this.guardando.set(false);
        this.toast.add({ severity: 'error', summary: 'No se guardó la decisión', detail: motivoHttp(e, 'guardar la decisión'), life: 8000 });
      },
    });
  }
}
