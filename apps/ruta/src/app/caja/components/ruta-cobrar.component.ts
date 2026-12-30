import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { pesos, r2 } from '@megadulces/ui-web/caja';
import { errorRecibido, pagosProbables } from '../caja-ruta.logica';
import { VentaRutaService } from '../venta-ruta.service';
import { TecladoNumComponent } from './teclado-num.component';

/** Cobrar: con cuánto paga y cuánto se le da de cambio. */
@Component({
  selector: 'app-ruta-cobrar',
  standalone: true,
  imports: [TecladoNumComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="cr-cuerpo cr-cobro">
      <div class="cr-entre"><span>Por cobrar, con impuestos</span><strong class="cr-total">{{ dinero(total()) }}</strong></div>
      @if (transferencia()) {
        <label class="cr-et">Clave de rastreo del comprobante<input #ref class="cr-campo" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="done" [value]="referencia()" (input)="referencia.set(ref.value)" (keydown.enter)="ref.blur()" /></label>
        <button type="button" class="cr-sec cr-ancho" (click)="cambiarForma(false)">Paga en efectivo</button>
      } @else {
        <div class="cr-monto"><span>¿Con cuánto paga?</span><output class="cr-num" aria-live="polite">{{ texto() ? '$' + texto() : '$0' }}</output></div>
        <div class="cr-opciones cr-cuatro">
          <button type="button" class="cr-sec" [attr.aria-pressed]="recibido() === total()" (click)="texto.set(total().toFixed(2))">Exacto</button>
          @for (b of probables(); track b) { <button type="button" class="cr-sec" [attr.aria-pressed]="recibido() === b" (click)="texto.set('' + b)">\${{ b.toLocaleString('es-MX') }}</button> }
        </div>
        <app-teclado-num [valor]="texto()" [decimales]="2" (cambia)="texto.set($event)" />
        <button type="button" class="cr-sec cr-ancho" (click)="cambiarForma(true)">Paga con transferencia</button>
      }
    </div>
    <div class="cr-pie">
      @if (!transferencia()) { <div class="cr-entre"><span>Cambio</span><strong class="cr-total">{{ cambio() === null ? '—' : dinero(cambio()!) }}</strong></div> }
      <button type="button" class="cr-cta" [disabled]="v.guardando() || !listo()" (click)="cobrar()">{{ transferencia() ? 'Cobrar transferencia' : 'Cobrar efectivo' }}</button>
    </div>`,
})
export class RutaCobrarComponent {
  protected readonly v = inject(VentaRutaService);
  readonly texto = signal('');
  readonly transferencia = signal(false);
  readonly referencia = signal('');
  readonly total = computed(() => this.v.totales().total);
  readonly recibido = computed(() => (this.texto() ? r2(Number(this.texto())) : 0));
  readonly cambio = computed(() => (errorRecibido(this.recibido(), this.total()) ? null : r2(this.recibido() - this.total())));
  /** Ya se escribió algo con qué cobrar. Si no alcanza, el botón sigue vivo y dice cuánto falta. */
  readonly listo = computed(() => (this.transferencia() ? !!this.referencia().trim() : this.recibido() > 0));
  readonly probables = computed(() => pagosProbables(this.total()));
  protected readonly dinero = pesos;
  cambiarForma(t: boolean): void { this.transferencia.set(t); this.v.aviso.set(null); }
  cobrar(): void { void (this.transferencia() ? this.v.cobrarTransferencia(this.referencia()) : this.v.cobrarEfectivo(this.recibido())); }
}
