import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { LARGO_PIN_RESPALDO } from '@megadulces/contracts/pos/autorizacion-caja';
import { VentaRutaService } from '../venta-ruta.service';
import { TecladoNumComponent } from './teclado-num.component';

/** Quien supervisa firma en el handheld: el código de su teléfono por el lector, o su PIN. Lo de arriba lo pone cada pantalla. */
@Component({
  selector: 'app-ruta-firma',
  standalone: true,
  imports: [TecladoNumComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="cr-cuerpo">
      <ng-content />
      <div class="cr-monto"><span>Quien supervisa: pasa por el lector el código de tu teléfono, o escribe tu PIN</span><output class="cr-num" [attr.aria-label]="pin().length + ' de ' + largo + ' números'">{{ puntos() }}</output></div>
      <app-teclado-num [valor]="pin()" [pin]="largo" (cambia)="pin.set($event)" />
    </div>
    <div class="cr-pie">
      <button type="button" class="cr-cta" [disabled]="pin().length !== largo || v.guardando()" (click)="confirmar()">{{ boton() }}</button>
      <button type="button" class="cr-sec cr-ancho" [disabled]="v.guardando()" (click)="sinFirma.emit()">{{ sinQuien() }}</button>
    </div>`,
})
export class RutaFirmaComponent {
  protected readonly v = inject(VentaRutaService);
  readonly boton = input.required<string>();
  readonly sinQuien = input.required<string>();
  readonly firma = output<string>();
  readonly sinFirma = output<void>();
  readonly largo = LARGO_PIN_RESPALDO;
  readonly pin = signal('');
  readonly puntos = computed(() => '•'.repeat(this.pin().length) || '–');
  /** El PIN no se queda en la pantalla, haya pasado o no. */
  confirmar(): void { const p = this.pin(); this.pin.set(''); this.firma.emit(p); }
}
