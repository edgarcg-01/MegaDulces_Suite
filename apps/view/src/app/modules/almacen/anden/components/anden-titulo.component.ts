import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

/** `[PQ.112.23]` Dónde estoy y cómo regreso (DR46): el botón dice a dónde va, en vez de una flecha sola. */
@Component({
  selector: 'app-anden-titulo',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="at">
      <button type="button" class="at-back" [disabled]="ocupado()" [attr.aria-label]="'Volver a ' + a()" (click)="volver.emit()"><i class="pi pi-arrow-left" aria-hidden="true"></i> {{ a() }}</button>
      <!-- Quien no ve la pantalla oye a dónde llegó: el foco se queda en el campo de escaneo. -->
      <div class="at-id" aria-live="polite">
        <h2 class="at-t">{{ titulo() }}</h2>
        @if (sub(); as s) { <p class="at-s">{{ s }}</p> }
      </div>
    </header>
  `,
  styles: [`
    :host { display: block; }
    .at { display: flex; align-items: center; gap: var(--sp-3); }
    .at-back {
      flex: none; display: inline-flex; align-items: center; gap: var(--sp-2); min-height: 44px; max-width: 45%; padding: 0 var(--sp-3); cursor: pointer;
      font: inherit; font-size: var(--fs-sm); font-weight: var(--fw-bold); text-align: left; line-height: 1.15;
      color: var(--text-main); background: var(--card-bg); border: 1px solid var(--border-color); border-radius: var(--r-md);
    }
    .at-back .pi { font-size: var(--fs-xs); }
    .at-back:hover { background: var(--overlay-hover); }
    .at-back:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .at-id { min-width: 0; }
    .at-t { margin: 0; font-size: var(--fs-lg); font-weight: var(--fw-bold); line-height: 1.2; overflow-wrap: anywhere; }
    .at-s { margin: 0; font-size: var(--fs-sm); color: var(--text-muted); font-variant-numeric: tabular-nums; }
  `],
})
export class AndenTituloComponent {
  /** A dónde regresa: «Entradas», «Recibir compra», «Detenidas». */
  readonly a = input.required<string>();
  readonly titulo = input.required<string>();
  readonly sub = input<string | null>(null);
  readonly ocupado = input(false);
  readonly volver = output<void>();
}
