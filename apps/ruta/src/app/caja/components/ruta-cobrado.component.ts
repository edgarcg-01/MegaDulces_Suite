import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, signal, viewChild } from '@angular/core';
import { pintarQr } from '@megadulces/ui-web';
import { pesos } from '@megadulces/ui-web/caja';
import { ticketEnPapel } from '../caja-ruta.logica';
import { VentaRutaService } from '../venta-ruta.service';

/** Cobrado: cuánto cambio se entrega y cómo recibe su ticket el cliente. En práctica nada se manda ni se imprime. */
@Component({
  selector: 'app-ruta-cobrado',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (v.cobrada(); as c) {
      <div class="cr-cuerpo cr-centro">
        @if (c.forma === 'Efectivo') {
          <div><p class="cr-t2">Entrega de cambio</p><p class="cr-cambio">{{ dinero(c.cambio) }}</p><p class="cr-mini">Recibiste {{ dinero(c.recibido) }} de un total de {{ dinero(c.total) }}</p></div>
        } @else {
          <div><p class="cr-t2">Pagó con transferencia</p><p class="cr-cambio">{{ dinero(c.total) }}</p><p class="cr-mini">Referencia {{ c.referencia }}</p></div>
        }
        <section class="cr-actual cr-entrega">
          @switch (c.entrega.medio) {
            @case ('whatsapp') { <h2><i class="pi pi-whatsapp" aria-hidden="true"></i> Su ticket va por WhatsApp</h2><p>Al número que termina en {{ termina() }}</p> }
            @case ('papel') { <h2><i class="pi pi-print" aria-hidden="true"></i> Entrega su ticket impreso</h2>@if (termina()) { <p>También le llega por WhatsApp cuando vuelva la señal, al número que termina en {{ termina() }}</p> } }
            @case ('qr') { <h2><i class="pi pi-qrcode" aria-hidden="true"></i> El cliente escanea su ticket</h2><div #qr class="cr-qr"></div> }
          }
          <p class="cr-practica">Práctica: no se mandó ni se imprimió nada.</p>
        </section>
        @if (papel()) { <pre class="cr-papel" aria-label="Así sale el ticket impreso">{{ renglones() }}</pre> }
      </div>
      <div class="cr-pie">
        <button type="button" class="cr-cta" (click)="v.siguienteVenta()">Siguiente venta</button>
        @if (c.entrega.medio !== 'papel') { <button type="button" class="cr-sec cr-ancho" [attr.aria-expanded]="papel()" (click)="verPapel.set(!verPapel())">{{ papel() ? 'Ocultar ticket impreso' : 'Ver ticket impreso' }}</button> }
      </div>
    }`,
})
export class RutaCobradoComponent {
  protected readonly v = inject(VentaRutaService);
  private readonly qr = viewChild<ElementRef<HTMLElement>>('qr');
  readonly verPapel = signal(false);
  readonly papel = computed(() => this.verPapel() || this.v.cobrada()?.entrega.medio === 'papel');
  readonly termina = computed(() => { const e = this.v.cobrada()?.entrega; return e && e.medio !== 'qr' ? e.termina : null; });
  readonly renglones = computed(() => {
    const c = this.v.cobrada();
    return c ? ticketEnPapel(c, { ruta: this.v.ruta(), sucursal: this.v.sucursal()?.nombre ?? '', vendedor: this.v.yo }).join('\n') : '';
  });
  protected readonly dinero = pesos;
  constructor() {
    effect(() => {
      const c = this.v.cobrada(), el = this.qr()?.nativeElement;
      // En práctica el código lleva texto, no una dirección: el ticket no está en la central y una liga no abriría nada.
      if (c && el) void pintarQr(el, 'Mega Dulces. Ticket de práctica, sin valor. ' + c.folio + ', total ' + pesos(c.total) + ' con impuestos.', 180);
    });
  }
}
