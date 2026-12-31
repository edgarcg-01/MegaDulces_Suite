import { ChangeDetectionStrategy, Component, computed, input, linkedSignal, output } from '@angular/core';

/**
 * La cantidad en el equipo de mano, en un renglón: ya viene puesta; con − y + se ajusta de uno en uno, y al tocar el número salen
 * las teclas de la app. Son las mismas de «Contar» (`[ICR.Z1.21]`), que todavía viven dentro de esa pantalla: el teclado de Android no se abre.
 */
@Component({
  selector: 'app-cantidad-tactil',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ct" role="group" [attr.aria-label]="etiqueta()" (mousedown)="$event.preventDefault()">
      <span class="ct-r" aria-hidden="true">{{ etiqueta() }}</span>
        <button type="button" class="ct-b" [attr.aria-label]="'Quitar 1. ' + etiqueta()" [disabled]="!numero()" (click)="paso.emit(-1)"><i class="pi pi-minus" aria-hidden="true"></i></button>
        <button type="button" class="ct-n" [class.ct-on]="abierto()" [attr.aria-expanded]="abierto()" [attr.aria-label]="etiqueta() + ': ' + (valor() || 0) + '. Cambiar'"
          (click)="alternar.emit()">{{ valor() || '0' }}</button>
        <button type="button" class="ct-b" [attr.aria-label]="'Agregar 1. ' + etiqueta()" (click)="paso.emit(1)"><i class="pi pi-plus" aria-hidden="true"></i></button>
    </div>
  `,
  styles: [`
    :host { display: block; min-width: 0; }
    .ct { display: grid; grid-template-columns: minmax(0, 1fr) 48px 84px 48px; align-items: center; gap: var(--sp-1); }
    .ct-r { font-size: var(--fs-sm); color: var(--text-muted); overflow-wrap: anywhere; }
    .ct-b, .ct-n {
      min-width: 0; min-height: 48px; padding: 0; font: inherit; cursor: pointer; touch-action: manipulation;
      background: var(--card-bg); color: var(--text-main); border: 1px solid var(--border-color); border-radius: var(--r-md);
    }
    .ct-b:disabled { color: var(--text-faint); cursor: default; }
    .ct-n { font-size: var(--fs-h2); font-weight: var(--fw-black); font-variant-numeric: tabular-nums; }
    .ct-on { border: 2px solid var(--text-main); }
    .ct-b:focus-visible, .ct-n:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
  `],
})
export class CantidadTactilComponent {
  readonly etiqueta = input.required<string>();
  /** Como se escribe: enteros, o kilos con punto. */
  readonly valor = input.required<string>();
  /** Sus teclas están a la vista. */
  readonly abierto = input(false);
  readonly alternar = output<void>();
  /** Uno más o uno menos: qué significa (una caja escaneada, el total, un kilo) lo decide quien la usa. */
  readonly paso = output<1 | -1>();
  readonly numero = computed(() => Number(this.valor().replace(',', '.')) || 0);
}

/** Las teclas de la app: en el lugar de los meses, mientras se cambia una cantidad. */
@Component({
  selector: 'app-teclas-tactiles',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="tt" role="group" aria-label="Teclas para escribir la cantidad" (mousedown)="$event.preventDefault()">
      @for (t of teclas(); track t) {
        <button type="button" class="tt-t" (click)="tecla(t)" [attr.aria-label]="t === 'borrar' ? 'Borrar el último número' : t === '.' ? 'Punto decimal' : t">
          @if (t === 'borrar') { <i class="pi pi-delete-left" aria-hidden="true"></i> } @else { {{ t }} }
        </button>
      }
      <button type="button" class="tt-t tt-listo" (click)="listo.emit()">Listo</button>
    </div>
  `,
  styles: [`
    :host { display: block; }
    .tt { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--sp-1); }
    .tt-t {
      min-height: 48px; font: inherit; font-size: var(--fs-h2); font-weight: var(--fw-bold); font-variant-numeric: tabular-nums; cursor: pointer; touch-action: manipulation;
      background: var(--card-bg); color: var(--text-main); border: 1px solid var(--border-color); border-radius: var(--r-md);
    }
    .tt-listo { font-size: var(--fs-body); }
    .tt-t:active { background: var(--overlay-active); }
    .tt-t:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
  `],
})
export class TeclasTactilesComponent {
  readonly valor = input.required<string>();
  readonly decimal = input(false);
  /** De qué cantidad son: al abrir otra, el primer número la reemplaza, sin borrar antes. */
  readonly de = input.required<string>();
  readonly cambio = output<string>();
  readonly listo = output<void>();
  private readonly nueva = linkedSignal<string, boolean>({ source: () => this.de(), computation: () => true });
  readonly teclas = computed(() => ['1', '2', '3', '4', '5', '6', '7', '8', '9', ...(this.decimal() ? ['.'] : []), 'borrar', '0']);

  tecla(t: string): void {
    const antes = this.nueva() ? '' : this.valor();
    this.nueva.set(false);
    if (t === 'borrar') { this.cambio.emit((this.valor()).slice(0, -1)); return; }
    if (t === '.' && antes.includes('.')) return;
    if (antes.replace('.', '').length >= 6) return;
    this.cambio.emit(antes === '0' && t !== '.' ? t : `${antes || (t === '.' ? '0' : '')}${t}`);
  }
}
