import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

/**
 * Cuántas iguales, después de un toque en − + +5 +10. Desde el 1 inicial, +5 y +10 dan 5 y 10, no 6 y 11: «+10 +10» son
 * 20 (con 11 se terminaba en 21 y sobraba una).
 */
export function pasoDeIguales(actual: number, d: number, max = 999): number {
  const base = d > 1 && actual === 1 ? 0 : actual;
  return Math.min(max, Math.max(1, base + d));
}

/**
 * Los botones de «varias iguales»: − N + y +5 +10. Nació en Checar y la carga de traspaso es su segundo uso (`[PQ.190]`,
 * DT24). Ningún botón se queda con el foco: el lector teclea donde esté el foco, y en un botón la lectura se perdía y su
 * Enter volvía a tocarlo.
 */
@Component({
  selector: 'app-cuantas-iguales',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ci-stepper" role="group" aria-label="Cantidad">
      <button type="button" class="ci-b" (pointerdown)="$event.preventDefault()" (click)="paso.emit(-1)" [disabled]="cantidad() <= 1" aria-label="Una menos">−</button>
      <span class="ci-n" aria-live="polite">{{ cantidad() }}</span>
      <button type="button" class="ci-b" (pointerdown)="$event.preventDefault()" (click)="paso.emit(1)" [disabled]="cantidad() >= max()" aria-label="Una más">+</button>
    </div>
    <button type="button" class="ci-b ci-w" (pointerdown)="$event.preventDefault()" (click)="paso.emit(5)" [disabled]="cantidad() >= max()" aria-label="Cinco más">+5</button>
    <button type="button" class="ci-b ci-w" (pointerdown)="$event.preventDefault()" (click)="paso.emit(10)" [disabled]="cantidad() >= max()" aria-label="Diez más">+10</button>
  `,
  styles: [`
    /* Sin caja propia: los botones quedan en la fila de quien los usa. */
    :host { display: contents; }
    .ci-stepper { display: inline-flex; align-items: center; border: 1px solid var(--border-color); border-radius: var(--r-md); background: var(--card-bg); }
    .ci-stepper .ci-b { border: 0; background: transparent; }
    /* --tap-min vale 0 con mouse: el botón de un solo signo necesita su propia medida o desaparece. */
    .ci-b {
      display: inline-flex; align-items: center; justify-content: center; padding: 0;
      width: max(2.75rem, var(--tap-min)); height: max(2.75rem, var(--tap-min));
      border: 1px solid var(--border-color); border-radius: var(--r-md); background: var(--card-bg); color: var(--text-main);
      font-size: var(--fs-lg); line-height: 1; cursor: pointer;
    }
    .ci-b:disabled { color: var(--text-muted); cursor: not-allowed; }
    .ci-b:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .ci-w { width: auto; min-width: 2.75rem; padding: 0 .7rem; font-size: var(--fs-body); font-weight: var(--fw-bold); }
    .ci-n { min-width: 2.5rem; text-align: center; font-family: var(--font-mono); font-size: var(--fs-lg); font-weight: var(--fw-black); }
  `],
})
export class CuantasIgualesComponent {
  readonly cantidad = input.required<number>();
  readonly max = input(999);
  readonly paso = output<number>();
}
