import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { pesos } from '@megadulces/ui-web/caja';
import { ticketEnPapel } from '../caja-ruta.logica';
import { VentaRutaService } from '../venta-ruta.service';
import { RutaEntregaComponent } from './ruta-entrega.component';

/** Cobrado: cuánto cambio se entrega y cómo recibe su ticket el cliente. En práctica nada se manda ni se imprime. */
@Component({
  selector: 'app-ruta-cobrado',
  standalone: true,
  imports: [RutaEntregaComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (v.cobrada(); as c) {
      <div class="cr-cuerpo cr-centro">
        @if (c.forma === 'Efectivo') {
          <div><p class="cr-t2">Entrega de cambio</p><p class="cr-cambio">{{ dinero(c.cambio) }}</p><p class="cr-mini">Recibiste {{ dinero(c.recibido) }} de un total de {{ dinero(c.total) }}</p></div>
        } @else {
          <div><p class="cr-t2">Pagó con transferencia</p><p class="cr-cambio">{{ dinero(c.total) }}</p><p class="cr-mini">Referencia {{ c.referencia }}</p></div>
        }
        <app-ruta-entrega [entrega]="c.entrega" [folio]="c.folio" [total]="c.total" />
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
  readonly verPapel = signal(false);
  readonly papel = computed(() => this.verPapel() || this.v.cobrada()?.entrega.medio === 'papel');
  readonly renglones = computed(() => {
    const c = this.v.cobrada();
    return c ? ticketEnPapel(c, { ruta: this.v.ruta(), sucursal: this.v.sucursal()?.nombre ?? '', vendedor: this.v.yo }).join('\n') : '';
  });
  protected readonly dinero = pesos;
}
