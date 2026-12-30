import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, output, signal } from '@angular/core';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TagModule } from 'primeng/tag';
import type { CobroEscritoPorSuiteDto, CobrosEscritosPorSuiteDto } from '@megadulces/contracts';

import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { CobrosClientesApi } from '../cobros-clientes.service';
import { DIAS_DEL_CONTROL, aLaVista, canceladoReciente, escritaEnPalabras, ordenEscritas, quienEnPalabras, resumenEscritas } from './cartera-escritas-suite';

/**
 * `[CAU.1.8]` «Escritas por la Suite», en la lista de Crédito, debajo de los pagos por registrar: lo que la Suite
 * registró (o intentó) en Kepler en 30 días, sola o con el botón. Lo que pide una mano (no entró, en duda, sin timbre,
 * duplicado en Kepler) se ve siempre, y también lo que la Suite registró en los últimos 7 días: es lo que Crédito no debe
 * capturar otra vez (`[CAU.1.9]`, 2026-12-22: escondido, se repitió un cobro). Lo más viejo, a un clic. Cada renglón abre el detalle del cliente. Sin la llave de Bancos (403) no
 * ocupa lugar.
 */
@Component({
  selector: 'app-cartera-escritas-suite',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CurrencyPipe, DatePipe, SucursalPipe, TagModule],
  template: `
    @if (error()) {
      <p class="es es--mal" role="status">
        <i class="pi pi-exclamation-triangle" aria-hidden="true"></i> No se pudieron leer los cobros registrados por la Suite.
        <button type="button" class="es-link" (click)="cargar()">Reintentar</button>
      </p>
    } @else if (data(); as d) {
      <section class="es" aria-labelledby="es-titulo" data-testid="escritas-por-suite">
        <h2 id="es-titulo" class="es-titulo">
          <i class="pi pi-check-square" aria-hidden="true"></i>
          Ya registrados por la Suite en Kepler: no los captures otra vez
          <span class="es-sub">· últimos 30 días · {{ r().tope }}</span>
        </h2>
        @if (!d.cobros.length) {
          <p class="es-vacio">La Suite no ha registrado cobros en estos 30 días.</p>
        } @else {
          <p class="es-cifras">
            <b>{{ r().total }}</b> {{ r().total === 1 ? 'cobro' : 'cobros' }} · {{ r().solos }} {{ r().solos === 1 ? 'automático' : 'automáticos' }}
            @if (cancelados()) { · {{ cancelados() }} {{ cancelados() === 1 ? 'cancelado' : 'cancelados' }} en Kepler }
            @if (r().problemas) { · <span class="es-mal"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ r().problemas }} {{ r().problemas === 1 ? 'pide' : 'piden' }} revisión</span> }
          </p>
          <ul class="es-lista">
            @for (x of visibles(); track x.renglon_banco) {
              @let p = palabras(x);
              <li>
                <button type="button" class="es-fila" [class.es-fila--mal]="p.tono === 'mal'" (click)="abrir.emit(x)"
                        [attr.aria-label]="p.estado + ': ' + nombre(x) + ', ' + (x.importe | currency:'MXN':'symbol-narrow':'1.2-2') + '. ' + p.detalle">
                  <p-tag [value]="p.estado" [severity]="p.tono === 'mal' ? 'danger' : 'secondary'" />
                  <span class="es-cli"><b>{{ nombre(x) }}</b> · {{ x.sucursal | sucursal }}</span>
                  <span class="es-det">
                    Depósito del {{ x.fecha_banco | date:'d MMM':'UTC' }} · {{ x.importe | currency:'MXN':'symbol-narrow':'1.2-2' }} con impuestos
                    @if (x.folio) { · cobro {{ x.folio }} } · {{ facturas(x) }}
                    · {{ quien(x) }} · {{ x.registrado_en | date:'d MMM, HH:mm' }}
                  </span>
                  <span class="es-nota">{{ p.detalle }}</span>
                </button>
              </li>
            }
          </ul>
          @if (ocultos() > 0 || todos()) {
            <button type="button" class="es-link" (click)="todos.set(!todos())" [attr.aria-expanded]="todos()">
              {{ todos() ? 'Ver sólo lo reciente y lo que pide revisión' : 'Ver los ' + d.cobros.length + ' de los 30 días' }}
            </button>
          }
        }
      </section>
    }
  `,
  styles: [`
    :host { display: block; }
    .es { margin: 0 0 var(--sp-3); font-size: var(--fs-sm); }
    section.es { border: 1px solid var(--border-color); border-radius: var(--r-md); padding: var(--sp-2) var(--sp-3); }
    .es--mal, .es-mal { color: var(--bad-fg); }
    .es--mal { display: flex; align-items: center; gap: var(--sp-1); }
    .es-titulo { margin: 0 0 var(--sp-1); font-size: var(--fs-sm); font-weight: 600; color: var(--text-main); display: flex; align-items: center; gap: var(--sp-1); flex-wrap: wrap; }
    .es-sub { font-weight: 400; color: var(--text-muted); }
    .es-vacio { margin: 0; color: var(--text-muted); }
    .es-cifras { margin: 0 0 var(--sp-2); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .es-cifras b { color: var(--text-main); }
    .es-lista { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-1); }
    .es-fila { display: grid; grid-template-columns: auto 1fr; column-gap: var(--sp-2); row-gap: 2px; align-items: baseline; width: 100%;
               text-align: left; cursor: pointer; background: none; border: 1px solid var(--border-color); border-radius: var(--r-sm);
               padding: var(--sp-1) var(--sp-2); color: var(--text-main); font: inherit; }
    .es-fila:hover { background: var(--overlay-hover); }
    .es-fila:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; }
    .es-fila--mal { border-color: var(--bad-fg); }
    .es-det, .es-nota { grid-column: 2; color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .es-nota { font-size: var(--fs-xs); }
    .es-link { background: none; border: 0; padding: 0; margin-top: var(--sp-2); color: var(--action); cursor: pointer; font: inherit; }
    .es-link:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; }
    @media (pointer: coarse) { .es-fila, .es-link { min-height: var(--tap-min); } }
  `],
})
export class CarteraEscritasSuiteComponent implements OnInit {
  private readonly api = inject(CobrosClientesApi);
  private readonly destroyRef = inject(DestroyRef);

  /** El cliente del renglón: la pantalla abre su detalle. */
  readonly abrir = output<CobroEscritoPorSuiteDto>();

  readonly data = signal<CobrosEscritosPorSuiteDto | null>(null);
  readonly error = signal(false);
  readonly todos = signal(false);
  private readonly ahora = signal(new Date());

  readonly ordenados = computed(() => { const d = this.data(); return d ? ordenEscritas(d.cobros, this.ahora(), d.desde_horas) : []; });
  /** Sin abrir: lo que pide una mano o va en camino, lo que la Suite registró en los últimos 7 días (`aLaVista`) y lo que se le canceló en ese lapso. */
  private readonly pendientes = computed(() => {
    const d = this.data();
    return d ? this.ordenados().filter((x) => aLaVista(x, this.ahora(), d.desde_horas) || canceladoReciente(x, this.ahora())) : [];
  });
  readonly visibles = computed(() => (this.todos() ? this.ordenados() : this.pendientes()));
  readonly ocultos = computed(() => this.ordenados().length - this.pendientes().length);
  readonly r = computed(() => { const d = this.data(); return d ? resumenEscritas(d, this.ahora()) : { total: 0, solos: 0, problemas: 0, tope: '' }; });
  readonly quien = quienEnPalabras;
  /** Cobros de la Suite que alguien canceló en Kepler en los últimos 7 días. */
  readonly cancelados = computed(() => (this.data()?.cobros ?? []).filter((x) => canceladoReciente(x, this.ahora())).length);

  ngOnInit(): void { this.cargar(); }

  cargar(): void {
    this.error.set(false);
    this.api.escritas(DIAS_DEL_CONTROL).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => { this.ahora.set(new Date()); this.data.set(d); },
      // Sin la llave de Bancos (403) no se muestra nada; cualquier otra falla se dice con su reintento.
      error: (e: { status?: number }) => { if (e?.status !== 403) this.error.set(true); },
    });
  }

  palabras(x: CobroEscritoPorSuiteDto) { return escritaEnPalabras(x, this.ahora(), (this.data() as CobrosEscritosPorSuiteDto).desde_horas); }
  nombre(x: CobroEscritoPorSuiteDto): string { return x.cliente_nombre || `Cliente ${x.cliente}`; }
  facturas(x: CobroEscritoPorSuiteDto): string {
    const n = x.factura ? x.factura.split(',').filter((f) => f.trim()).length : 0;
    return n > 1 ? `${n} facturas: ${x.factura}` : `factura ${x.factura}`;
  }
}
