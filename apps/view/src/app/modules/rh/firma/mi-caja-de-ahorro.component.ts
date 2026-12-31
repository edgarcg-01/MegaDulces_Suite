import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute } from '@angular/router';
import type { EstadoDeCuentaHttp } from '@megadulces/contracts';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { CajaDeAhorroEstadoDeCuentaComponent } from '../components/caja-de-ahorro-estado-de-cuenta.component';
import { environment } from '../../../../environments/environment';

/**
 * `[CAH.1.6]` — «Mi caja de ahorro»: el socio ve su estado de cuenta en SU teléfono, con la liga que le dio
 * Servicios al Personal (QR o WhatsApp). Pública (sin cuenta): la autoriza SÓLO el token de la liga, que vence a
 * los 30 días y se puede revocar. Está en `RUTAS_PUBLICAS`. Sólo lectura.
 *
 * Las cinco preguntas: las del estado de cuenta (`CajaDeAhorroEstadoDeCuentaComponent`), más una: la liga es
 * personal, y la página lo dice antes que nada («si no eres Fulano, avisa»).
 */
@Component({
  selector: 'app-mi-caja-de-ahorro',
  standalone: true,
  imports: [LoadStateComponent, CajaDeAhorroEstadoDeCuentaComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="mc">
      <app-load-state [loading]="cargando()" [error]="error()" [isEmpty]="false" [skeletonRows]="4" (retry)="abrir()">
        @if (estado(); as e) {
          <p class="mc-quien" role="note">Esta liga es sólo para <b>{{ e.nombre }}</b>. Si no eres tú, avisa a Servicios al Personal.</p>
          <app-caja-de-ahorro-estado-de-cuenta [estado]="e" />
        }
      </app-load-state>
    </main>
  `,
  styles: [`
    :host { display: block; min-height: 100dvh; background: var(--surface-ground); }
    .mc { max-width: 36rem; margin: 0 auto; padding: var(--sp-4) var(--sp-4) calc(var(--sp-8) + env(safe-area-inset-bottom)); display: flex; flex-direction: column; gap: var(--sp-3); }
    .mc { container-type: inline-size; }
    .mc-quien { margin: 0; padding: var(--sp-2) var(--sp-3); border-radius: var(--r-md); background: var(--warn-soft-bg); color: var(--warn-soft-fg); font-size: var(--fs-sm); }
    /* En un teléfono chico el aviso respira menos (va después: gana a la regla de arriba). */
    @container (max-width: 22rem) { .mc-quien { padding: var(--sp-2); } }
  `],
})
export class MiCajaDeAhorroComponent implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private token = '';

  readonly cargando = signal(true);
  readonly error = signal<string | null>(null);
  readonly estado = signal<EstadoDeCuentaHttp | null>(null);

  ngOnInit(): void {
    this.token = this.route.snapshot.paramMap.get('token') ?? '';
    this.abrir();
  }

  abrir(): void {
    this.cargando.set(true);
    this.error.set(null);
    this.http.get<EstadoDeCuentaHttp>(`${environment.apiUrl}/caja-de-ahorro/estado-de-cuenta/${encodeURIComponent(this.token)}`)
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (e) => { this.estado.set(e); this.cargando.set(false); },
        error: (e) => {
          this.estado.set(null);
          this.error.set(mensajeDe(e, 'No se pudo abrir tu estado de cuenta. Revisa tu señal e intenta de nuevo.'));
          this.cargando.set(false);
        },
      });
  }
}

/** La frase del servidor (una liga vencida o revocada la trae), o la de respaldo si no hubo respuesta. */
export function mensajeDe(e: unknown, porDefecto: string): string {
  const m = (e as { error?: { message?: string | string[] } })?.error?.message;
  return Array.isArray(m) ? m.join(' · ') : (m || porDefecto);
}
