import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, input, viewChild } from '@angular/core';
import { pintarQr } from '@megadulces/ui-web';
import { pesos } from '@megadulces/ui-web/caja';
import type { Entrega } from '../caja-ruta.logica';

/** Cómo recibe su ticket el cliente: por WhatsApp, impreso o con código. Al cobrar y al darle otra copia. En práctica nada sale. */
@Component({
  selector: 'app-ruta-entrega',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="cr-actual cr-entrega">
      @switch (entrega().medio) {
        @case ('whatsapp') { <h2><i class="pi pi-whatsapp" aria-hidden="true"></i> Su ticket va por WhatsApp</h2><p>Al número que termina en {{ termina() }}</p> }
        @case ('papel') { <h2><i class="pi pi-print" aria-hidden="true"></i> Entrega su ticket impreso</h2>@if (termina()) { <p>También le llega por WhatsApp cuando vuelva la señal, al número que termina en {{ termina() }}</p> } }
        @case ('qr') { <h2><i class="pi pi-qrcode" aria-hidden="true"></i> El cliente escanea su ticket</h2><div #qr class="cr-qr"></div> }
      }
      <p class="cr-practica">Práctica: no se mandó ni se imprimió nada.</p>
    </section>`,
})
export class RutaEntregaComponent {
  readonly entrega = input.required<Entrega>();
  readonly folio = input.required<string>();
  readonly total = input.required<number>();
  private readonly qr = viewChild<ElementRef<HTMLElement>>('qr');
  readonly termina = computed(() => { const e = this.entrega(); return e.medio === 'qr' ? null : e.termina; });
  constructor() {
    effect(() => {
      const el = this.qr()?.nativeElement;
      // En práctica el código lleva texto, no una dirección: el ticket no está en la central y una liga no abriría nada.
      if (el) void pintarQr(el, 'Mega Dulces. Ticket de práctica, sin valor. ' + this.folio() + ', total ' + pesos(this.total()) + ' con impuestos.', 180);
    });
  }
}
