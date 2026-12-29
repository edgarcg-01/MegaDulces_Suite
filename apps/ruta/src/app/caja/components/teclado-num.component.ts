import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

/** Teclado de números en la pantalla: el del teléfono tapa casi la mitad del handheld. Devuelve el texto ya cambiado. */
@Component({
  selector: 'app-teclado-num',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="cr-teclas" role="group" aria-label="Teclado de números">
      @for (t of teclas; track t) { <button type="button" class="cr-tecla" (click)="poner(t)">{{ t }}</button> }
      @if (decimales()) { <button type="button" class="cr-tecla" aria-label="Punto" (click)="poner('.')">.</button> } @else { <span></span> }
      <button type="button" class="cr-tecla" (click)="poner('0')">0</button>
      <button type="button" class="cr-tecla" aria-label="Borrar" (click)="cambia.emit(valor().slice(0, -1))"><i class="pi pi-delete-left" aria-hidden="true"></i></button>
    </div>`,
})
export class TecladoNumComponent {
  readonly valor = input.required<string>();
  /** Cuántos decimales admite; 0 = sin punto. */
  readonly decimales = input(0);
  /** Cuántos números lleva un PIN; 0 = es una cantidad. En un PIN el cero de adelante cuenta. */
  readonly pin = input(0);
  readonly cambia = output<string>();
  readonly teclas = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

  poner(t: string): void {
    if (this.pin()) { if (t !== '.' && this.valor().length < this.pin()) this.cambia.emit(this.valor() + t); return; }
    const v = (this.valor() + t).replace(/^0+(?=\d)/, '');
    const n = v.startsWith('.') ? '0' + v : v;
    if (new RegExp(this.decimales() ? '^\\d{1,5}(\\.\\d{0,' + this.decimales() + '})?$' : '^\\d{1,4}$').test(n)) this.cambia.emit(n);
  }
}
