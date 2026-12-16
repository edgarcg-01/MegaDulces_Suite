import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, output, signal } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { PagoPendienteDeClienteDto, PagosPendientesDto } from '@megadulces/contracts';

import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { CobrosClientesApi } from '../cobros-clientes.service';
import { PENDIENTES_A_LA_VISTA, pendienteEnPalabras } from './cartera-pagos-banco';

/**
 * `[CAU.1.7]` Arriba de la lista de Crédito: los clientes con pagos del banco que Kepler no tiene igual (30 días). Un clic
 * abre el detalle del cliente, donde se registran (`app-cartera-pagos-banco`). Sin pendientes no ocupa lugar; sin la llave
 * de Bancos (403) tampoco. Tarda lo que la bandeja de Bancos (3 a 5 s): llega después de la lista y no la detiene.
 */
@Component({
  selector: 'app-cartera-pagos-pendientes',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CurrencyPipe, SucursalPipe],
  template: `
    @if (error()) {
      <p class="pp pp--mal" role="status">
        <i class="pi pi-exclamation-triangle" aria-hidden="true"></i> No se pudieron leer los pagos del banco por registrar.
        <button type="button" class="pp-link" (click)="cargar()">Reintentar</button>
      </p>
    } @else if (!data() && !oculto()) {
      <!-- Mientras llega no se dice «nada pendiente»: se dice que se está buscando (tarda lo que la bandeja de Bancos). -->
      <p class="pp pp-cargando" role="status">Buscando pagos del banco por registrar…</p>
    } @else if (data(); as d) {
      @if (d.clientes.length) {
        <section class="pp" aria-labelledby="pp-titulo" data-testid="pagos-pendientes">
          <h2 id="pp-titulo" class="pp-titulo">
            <i class="pi pi-building-columns" aria-hidden="true"></i>
            Pagos del banco por registrar en Kepler <span class="pp-sub">· {{ d.clientes.length }} {{ d.clientes.length === 1 ? 'cliente' : 'clientes' }} · últimos {{ d.dias }} días</span>
          </h2>
          <ul class="pp-lista">
            @for (c of visibles(); track c.sucursal + c.cliente) {
              <li>
                <button type="button" class="pp-cli" [class.pp-cli--mal]="c.revisar > 0" (click)="abrir.emit(c)"
                        [attr.aria-label]="'Abrir ' + nombre(c) + ' de ' + (c.sucursal | sucursal) + ': ' + texto(c)">
                  @if (c.revisar) { <i class="pi pi-exclamation-triangle" aria-hidden="true"></i> }
                  <b>{{ nombre(c) }}</b>
                  <span class="pp-det">{{ c.sucursal | sucursal }} · {{ c.importe | currency:'MXN':'symbol-narrow':'1.2-2' }} · {{ texto(c) }}</span>
                </button>
              </li>
            }
          </ul>
          @if (d.clientes.length > tope) {
            <button type="button" class="pp-link" (click)="todos.set(!todos())" [attr.aria-expanded]="todos()">
              {{ todos() ? 'Ver menos' : 'Ver los ' + d.clientes.length }}
            </button>
          }
        </section>
      }
    }
  `,
  styles: [`
    :host { display: block; }
    .pp { margin: 0 0 var(--sp-3); font-size: var(--fs-sm); }
    section.pp { border: 1px solid var(--border-color); border-radius: var(--r-md); padding: var(--sp-2) var(--sp-3); }
    .pp-cargando { color: var(--text-muted); font-size: var(--fs-xs); }
    .pp--mal { color: var(--bad-fg); display: flex; align-items: center; gap: var(--sp-1); }
    .pp-titulo { margin: 0 0 var(--sp-2); font-size: var(--fs-sm); font-weight: 600; color: var(--text-main); display: flex; align-items: center; gap: var(--sp-1); flex-wrap: wrap; }
    .pp-sub { font-weight: 400; color: var(--text-muted); }
    .pp-lista { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: var(--sp-2); }
    .pp-cli { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--sp-1); text-align: left; cursor: pointer;
              background: none; border: 1px solid var(--border-color); border-radius: var(--r-sm); padding: var(--sp-1) var(--sp-2);
              color: var(--text-main); font: inherit; }
    .pp-cli:hover { background: var(--overlay-hover); }
    .pp-cli:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; }
    .pp-cli--mal { border-color: var(--bad-fg); }
    .pp-cli--mal .pi { color: var(--bad-fg); }
    .pp-det { color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .pp-link { background: none; border: 0; padding: 0; margin-top: var(--sp-2); color: var(--action); cursor: pointer; font: inherit; }
    .pp-link:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; }
    @media (pointer: coarse) { .pp-cli, .pp-link { min-height: var(--tap-min); } }
  `],
})
export class CarteraPagosPendientesComponent implements OnInit {
  private readonly api = inject(CobrosClientesApi);
  private readonly destroyRef = inject(DestroyRef);

  /** El cliente elegido: la pantalla abre su detalle. */
  readonly abrir = output<PagoPendienteDeClienteDto>();

  readonly data = signal<PagosPendientesDto | null>(null);
  readonly error = signal(false);
  /** Sin la llave de Bancos (403): no se muestra nada, ni el «buscando». */
  readonly oculto = signal(false);
  readonly todos = signal(false);
  readonly tope = PENDIENTES_A_LA_VISTA;
  readonly visibles = computed(() => { const c = this.data()?.clientes ?? []; return this.todos() ? c : c.slice(0, this.tope); });
  readonly texto = pendienteEnPalabras;

  ngOnInit(): void { this.cargar(); }

  cargar(): void {
    this.error.set(false);
    this.api.pendientes().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => this.data.set(d),
      error: (e: { status?: number }) => { if (e?.status === 403) this.oculto.set(true); else this.error.set(true); },
    });
  }

  nombre(c: PagoPendienteDeClienteDto): string { return c.cliente_nombre || `Cliente ${c.cliente}`; }
}
