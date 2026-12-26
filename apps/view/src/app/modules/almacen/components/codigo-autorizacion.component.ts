import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, signal } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import type { Observable } from 'rxjs';
import type { PresaleReturnCode } from '@megadulces/contracts';
import { motivoHttp } from '../shared/http-motivo';
import { reloj, segundosQueQuedan } from './devolucion-cliente.logica';

/**
 * `[MCP.72]` **Generar código**: la encargada o la auxiliar saca seis números en SU sesión y los dice; quien opera los teclea en la suya.
 * Se borran de la pantalla al vencer. La misma pieza sirve para la devolución y para quitar un ticket que cobró la Suite.
 */
@Component({
  selector: 'app-codigo-autorizacion',
  standalone: true,
  imports: [ButtonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (codigo() && quedan() > 0) {
      <div class="ca" role="status" aria-live="polite">
        <span class="ca-mut">Díctalo a quien lo va a teclear</span>
        <b class="ca-num" [attr.aria-label]="'Código ' + codigo()!.split('').join(' ')">{{ codigo() }}</b>
        <span class="ca-mut" aria-hidden="true">Vence en {{ tiempo() }}</span>
      </div>
    } @else {
      @if (vencio()) { <p class="ca-mut" role="status">El código venció.</p> }
      <button pButton type="button" class="ca-btn" [disabled]="ocupado()" (click)="generar()">
        <span class="p-button-label">{{ vencio() ? 'Generar otro código' : 'Generar código' }}</span>
      </button>
    }
    @if (error(); as e) { <p class="ca-err" role="alert">{{ e }}</p> }
  `,
  styles: [`
    :host { display: flex; flex-direction: column; gap: var(--sp-2); }
    p { margin: 0; }
    .ca { display: flex; flex-direction: column; align-items: center; gap: var(--sp-1); padding: var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md); }
    .ca-num { font-size: var(--fs-display, var(--fs-h1)); font-weight: var(--fw-bold, 700); letter-spacing: .2em; font-variant-numeric: tabular-nums; color: var(--text-main); user-select: all; }
    .ca-mut { color: var(--text-muted); font-size: var(--fs-sm); }
    .ca-err { color: var(--bad-fg); font-size: var(--fs-body); }
    .ca-btn { min-height: 44px; justify-content: center; }
  `],
})
export class CodigoAutorizacionComponent {
  /** La petición que genera el código de ESTE asunto. */
  readonly pedir = input.required<() => Observable<PresaleReturnCode>>();

  readonly codigo = signal<string | null>(null);
  readonly error = signal<string | null>(null);
  readonly ocupado = signal(false);
  readonly vencio = signal(false);
  private readonly vence = signal<string | null>(null);
  private readonly ahora = signal(Date.now());
  readonly quedan = computed(() => segundosQueQuedan(this.vence(), this.ahora()));
  readonly tiempo = computed(() => reloj(this.quedan()));
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.parar());
  }

  generar(): void {
    if (this.ocupado()) return;
    this.ocupado.set(true);
    this.error.set(null);
    this.pedir()().subscribe({
      next: (c) => {
        this.ocupado.set(false);
        this.vencio.set(false);
        // Cuenta desde que llegó: el reloj de la computadora puede no coincidir con el del servidor.
        this.ahora.set(Date.now());
        this.vence.set(new Date(Date.now() + c.seconds * 1000).toISOString());
        this.codigo.set(c.code);
        this.parar();
        this.timer = setInterval(() => {
          this.ahora.set(Date.now());
          if (this.quedan() <= 0) {
            this.codigo.set(null);
            this.vencio.set(true);
            this.parar();
          }
        }, 1000);
      },
      error: (e) => { this.ocupado.set(false); this.error.set(motivoHttp(e, 'generar el código')); },
    });
  }

  private parar(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
