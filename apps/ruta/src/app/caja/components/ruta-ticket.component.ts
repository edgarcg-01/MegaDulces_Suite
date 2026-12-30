import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { copiaEnPapel } from '../caja-ruta.logica';
import { VentaRutaService } from '../venta-ruta.service';
import { RutaEntregaComponent } from './ruta-entrega.component';

/** Un ticket ya cobrado: qué se vendió, darle otra copia al cliente o devolverlo. */
@Component({
  selector: 'app-ruta-ticket',
  standalone: true,
  imports: [RutaEntregaComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (v.abierto(); as t) {
      <div class="cr-cuerpo">
        @if (copia()) { <app-ruta-entrega class="cr-centro" [entrega]="v.entregaDe(t)" [folio]="t.folio" [total]="t.total" /> }
        <pre class="cr-papel" aria-label="El ticket cobrado">{{ papel() }}</pre>
      </div>
      <div class="cr-pie">
        @if (!copia()) { <button type="button" class="cr-cta" (click)="copia.set(true)">Dar otra copia</button> }
        <button type="button" class="cr-sec cr-ancho" (click)="v.pedirDevolver(t)">Devolver este ticket</button>
      </div>
    }`,
})
export class RutaTicketComponent {
  protected readonly v = inject(VentaRutaService);
  readonly copia = signal(false);
  readonly papel = computed(() => {
    const t = this.v.abierto();
    return t ? copiaEnPapel(t, { ruta: this.v.ruta(), sucursal: this.v.sucursal()?.nombre ?? '', vendedor: this.v.yo }).join('\n') : '';
  });
}
