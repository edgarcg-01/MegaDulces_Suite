import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import type { PresaleRegisterStatus } from '@megadulces/contracts';
import { encuestarVisible } from '../../../core/utils/poll-visible';
import { AlmacenPreventaService } from '../almacen-preventa.service';

/** Lo bastante seguido para ver la caja recién abierta sin recargar; lo bastante lento para no cargar a Kepler. */
const CADA_MS = 60_000;

/**
 * `[MCP.71]` D-71.9: la caja de la ruta se abre en Tienda › Cajas abiertas. En Revisión sólo queda este aviso, para quien
 * tiene la llave de abrir, cuando la caja no deja cobrar. Si no se supo, calla: «Cobrar en Kepler» ya dice por qué no cobra.
 */
@Component({
  selector: 'app-aviso-caja-ruta',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (texto(); as t) {
      <p class="ac" role="status">
        <i class="pi pi-lock" aria-hidden="true"></i>
        <span>{{ t }}</span>
        <a class="ac-link" routerLink="/tienda/cajas">{{ cerrada() ? 'Abrirla' : 'Ver la caja' }}</a>
      </p>
    }
  `,
  styles: [`
    :host { display: block; }
    .ac { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); margin: 0; padding: var(--sp-2) var(--sp-3);
          border: 1px solid var(--border-color); border-radius: var(--r-md); color: var(--text-main); font-size: var(--fs-body); }
    .ac i { color: var(--text-muted); }
    .ac-link { min-height: 44px; display: inline-flex; align-items: center; margin-left: auto; color: var(--action); font-weight: var(--fw-bold, 700); }
    .ac-link:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; }
  `],
})
export class AvisoCajaRutaComponent {
  private readonly api = inject(AlmacenPreventaService);
  private readonly destroyRef = inject(DestroyRef);
  readonly estado = signal<PresaleRegisterStatus | null>(null);

  readonly cerrada = computed(() => this.estado()?.state === 'cerrada');
  readonly texto = computed(() => {
    const s = this.estado();
    // Quien ve varias sucursales elige la suya en Tienda: aquí no se adivina cuál.
    if (!s?.branch) return null;
    if (s.state === 'cerrada') return 'La caja de la ruta está cerrada: sin abrirla no se puede cobrar.';
    if (s.state === 'abierta_otro_dia') return `La caja de la ruta sigue abierta desde el ${s.opening?.opened_on ?? 'otro día'}: falta su corte en Kepler.`;
    return null;
  });

  constructor() {
    this.leer();
    encuestarVisible(CADA_MS, () => this.leer());
  }

  private leer(): void {
    this.api.registerStatus(null).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (s) => this.estado.set(s),
      // Un error no se pinta como «cerrada»: se queda lo último que se supo.
      error: () => undefined,
    });
  }
}
