import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { MessageService } from 'primeng/api';
import type { BandejaDuplicados, GrupoDuplicado } from '@megadulces/contracts';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { SegmentedComponent, type SegOption } from '../../../shared/components/segmented/segmented.component';
import { AltaClientesService } from '../alta-clientes.service';

type Vista = 'pendientes' | 'probables' | 'todos';

/**
 * `[ALC.6.2]` **Clientes repetidos en Kepler** — la bandeja de revisión.
 *
 * Las cinco preguntas (skill `diseno` §0b), contestadas antes de la plantilla:
 *  1. Al entrar: cuántos grupos faltan por revisar y cuántos clientes tiene el maestro (el
 *     denominador). Abre en «Por revisar», y dentro de eso lo más probable arriba.
 *  2. No se ve: el RFC —es un dato fiscal y no necesita salir para decidir—, ni los grupos ya
 *     resueltos (a un clic, con su conteo).
 *  3. Acceso: cada clave con su nombre, su saldo y, pidiéndolo, su última venta; la decisión se
 *     toma en la misma fila donde se ve el problema.
 *  4. Ligada a: el alta de clientes, que es donde se evita crear el siguiente duplicado; y a
 *     Kepler, donde una persona ejecuta la baja — aquí queda el acuerdo, no la ejecución.
 *  5. Le toca a esta pantalla: quien da de alta clientes es quien sabe si dos fichas son el mismo
 *     negocio. Ver, lo puede quien ve la bandeja; decidir, quien captura altas.
 *
 * Jerarquía: primario = cuántos faltan · secundario = el grupo y sus claves · terciario = el saldo,
 * las bases y quién lo decidió.
 *
 * ⛔⛔ **Esta pantalla NO fusiona ni da de baja a nadie.** En 9 de los grupos las dos claves siguen
 * vendiendo y 18 claves traen saldo abierto; además la Suite no tiene camino para modificar el
 * maestro de Kepler. Lo que se guarda es la decisión, y la baja la hace una persona en Kepler.
 *
 * ⚠️ La última venta **no se trae con la lista**: cuesta ~1.1 s por grupo (medido contra prod) y la
 * lista abre en 46 ms sin ella. Mientras no se pida, dice «sin medir» — nunca «sin ventas».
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

        <app-segmented [options]="vistas()" [value]="vista()" (valueChange)="vista.set($any($event))"
                       ariaLabel="Qué grupos mostrar" />

        <p-table [value]="visibles()" dataKey="llave" size="small"
                 class="surf-table surf-table--plain" [tableStyle]="{ 'min-width': '44rem' }">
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
              <td role="cell" data-label="Claves de Kepler">
                <ul class="ad-claves">
                  @for (c of g.claves; track c.clave) {
                    <li>
                      <span class="ad-mono">{{ c.clave }}</span> {{ c.nombre }}
                      <span class="ad-sub">
                        @if (c.ultima_venta) { última venta {{ c.ultima_venta | date:'dd/MM/yy' }} · {{ c.documentos }} docs }
                        @else if (c.documentos === 0) { sin venta en 2 años }
                        @else { <span class="ad-faint">movimiento sin medir</span> }
                        @if (c.bases < 9) { · <span class="ad-ojo">sólo en {{ c.bases }} de 9 bases</span> }
                      </span>
                    </li>
                  }
                </ul>
                @if (!medidos().has(llave(g))) {
                  <button pButton type="button" size="small" class="p-button-text p-button-sm"
                          [disabled]="midiendo() === llave(g)" (click)="medir(g)">
                    {{ midiendo() === llave(g) ? 'Midiendo…' : 'Ver su movimiento' }}
                  </button>
                }
              </td>
              <td role="cell" data-label="Por qué">
                @if (g.mismo_nombre) { <p-tag severity="warn" value="Mismo RFC y mismo nombre" /> }
                @else { <p-tag severity="info" value="Mismo RFC, nombre distinto" /> }
                @if (g.pareja_clave_vieja) { <div class="ad-sub">clave vieja y clave nueva</div> }
              </td>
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
                  </div>
                }
              </td>
            </tr>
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
              <span><span class="ad-mono">{{ c.clave }}</span> {{ c.nombre }}</span>
            </label>
          }
          <label class="ad-nota">
            <span>Por qué (queda registrado)</span>
            <input pInputText type="text" [(ngModel)]="nota" maxlength="300"
                   placeholder="Ej. la clave vieja ya no se usa desde el cambio de razón social" />
          </label>
          <p class="ad-sub">Las demás claves quedan marcadas para darlas de baja en Kepler. La Suite no las toca.</p>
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
    .ad-claves { margin: 0; padding-left: var(--sp-4); }
    .ad-claves li { margin-bottom: var(--sp-1); }
    .ad-mono { font-family: var(--font-mono, monospace); font-weight: 600; }
    .ad-sub { font-size: var(--fs-xs); color: var(--text-muted); }
    .ad-faint { color: var(--text-faint); }
    .ad-ojo { color: var(--warn-fg, var(--text-main)); }
    .ad-saldo { font-variant-numeric: tabular-nums; font-weight: 600; }
    .ad-decidir { display: flex; gap: var(--sp-2); flex-wrap: wrap; }
    .ad-form { display: flex; flex-direction: column; gap: var(--sp-3); }
    .ad-opcion { display: flex; align-items: center; gap: var(--sp-2); cursor: pointer; }
    .ad-nota { display: flex; flex-direction: column; gap: var(--sp-1); font-size: var(--fs-sm); }
    .ad-botones { display: flex; justify-content: flex-end; gap: var(--sp-2); }
  `],
})
export class AltaClientesDuplicadosComponent {
  readonly abierto = input.required<boolean>();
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
  readonly decidiendo = signal<GrupoDuplicado | null>(null);
  conservar = '';
  nota = '';

  readonly grupos = computed(() => this.bandeja()?.grupos ?? []);
  readonly puedeDecidir = computed(() => this.bandeja()?.puede_decidir === true && this.bandeja()?.migrada === true);
  readonly pendientes = computed(() => this.grupos().filter((g) => g.estado === 'pendiente'));
  readonly probables = computed(() => this.grupos().filter((g) => g.estado === 'pendiente' && g.mismo_nombre));

  readonly metricas = computed<MetricStripItem[]>(() => [
    { label: 'Grupos por revisar', value: this.pendientes().length, format: 'number' },
    { label: 'De ésos, mismo nombre', value: this.probables().length, format: 'number' },
    { label: 'Clientes en Kepler', value: this.bandeja()?.clientes_en_kepler ?? 0, format: 'number' },
  ]);

  readonly vistas = computed<SegOption[]>(() => [
    { value: 'pendientes', label: `Por revisar (${this.pendientes().length})` },
    { value: 'probables', label: `Mismo nombre (${this.probables().length})` },
    { value: 'todos', label: `Todos (${this.grupos().length})` },
  ]);

  readonly visibles = computed(() => {
    const v = this.vista();
    const base = v === 'probables' ? this.probables() : v === 'pendientes' ? this.pendientes() : this.grupos();
    return base.map((g) => ({ ...g, llave: this.llave(g) }));
  });

  constructor() {
    effect(() => { if (this.abierto()) this.cargar(); });
  }

  /** Un grupo se identifica por sus claves: el RFC que lo agrupa no sale del servidor. */
  llave(g: GrupoDuplicado): string { return g.claves.map((c) => c.clave).join('|'); }

  saldoDe(g: GrupoDuplicado): number | null {
    const s = g.claves.reduce((a, c) => a + (c.saldo ?? 0), 0);
    return s ? s : null;
  }

  cargar(): void {
    this.cargando.set(true);
    this.error.set(null);
    this.api.duplicadosDeKepler().subscribe({
      next: (b) => { this.bandeja.set(b); this.leidoEn.set(new Date()); this.cargando.set(false); },
      error: (e: HttpErrorResponse) => {
        this.error.set(e.error?.message ?? 'No se pudo leer el maestro de clientes de Kepler.');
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
        this.toast.add({ severity: 'error', summary: 'No se pudo medir', detail: e.error?.message ?? '', life: 6000 });
      },
    });
  }

  abrirDecision(g: GrupoDuplicado): void {
    this.conservar = '';
    this.nota = '';
    this.decidiendo.set(g);
  }

  noEsDuplicado(g: GrupoDuplicado): void {
    this.enviar(g, 'no_es_duplicado', null, null);
  }

  guardar(g: GrupoDuplicado): void {
    this.enviar(g, 'revisado', this.conservar, this.nota.trim() || null);
  }

  private enviar(g: GrupoDuplicado, estado: GrupoDuplicado['estado'], conservar: string | null, nota: string | null): void {
    this.guardando.set(true);
    this.api.decidirDuplicado({ claves: g.claves.map((c) => c.clave), estado, clave_conservar: conservar, nota }).subscribe({
      next: (b) => {
        this.bandeja.set(b);
        this.leidoEn.set(new Date());
        this.guardando.set(false);
        this.decidiendo.set(null);
        this.toast.add({ severity: 'success', summary: 'Decisión guardada' });
      },
      error: (e: HttpErrorResponse) => {
        this.guardando.set(false);
        this.toast.add({ severity: 'error', summary: 'No se guardó', detail: e.error?.message ?? '', life: 8000 });
      },
    });
  }
}
