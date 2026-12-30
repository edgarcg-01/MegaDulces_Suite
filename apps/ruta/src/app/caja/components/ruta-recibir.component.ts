import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { totalDenominaciones } from '@megadulces/contracts';
import { pesos } from '@megadulces/ui-web/caja';
import { VentaRutaService } from '../venta-ruta.service';
import { RutaFirmaComponent } from './ruta-firma.component';

/** Quien supervisa recibe: marca la mercancía devuelta que sí vio y confirma con el código de su teléfono o su PIN. */
@Component({
  selector: 'app-ruta-recibir',
  standalone: true,
  imports: [RutaFirmaComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-ruta-firma class="cr-vista" boton="Recibir corte" sinQuien="Cerrar sin quien reciba" siSinQuien="Sí, cerrar el día" consecuencia="El día se cierra y queda anotado que nadie recibió el dinero. No se puede deshacer." (firma)="v.recibirCorte($event)" (sinFirma)="v.entregarCorte()">
      <div><p>Quien supervisa recibe</p><p class="cr-t1">{{ dinero(contado()) }}</p></div>
      @if (v.devueltos().length) {
        <section>
          <h3 class="cr-t3">Marca la mercancía devuelta que tienes enfrente</h3>
          <ul class="cr-lista">
            @for (t of v.devueltos(); track t.ticket_id) {
              <li><button type="button" class="cr-ren" role="checkbox" [attr.aria-checked]="v.vistasPorSupervisor().has(t.ticket_id)" (click)="v.marcarVista(t.ticket_id)">
                <span><b>{{ mercancia(t.renglones) }}</b><small>Ticket {{ t.folio }}, {{ dinero(t.total) }}</small></span>
                <i class="pi" [class.pi-check-square]="v.vistasPorSupervisor().has(t.ticket_id)" [class.pi-stop]="!v.vistasPorSupervisor().has(t.ticket_id)" aria-hidden="true"></i></button></li>
            }
          </ul>
        </section>
      }
    </app-ruta-firma>`,
})
export class RutaRecibirComponent {
  protected readonly v = inject(VentaRutaService);
  readonly contado = computed(() => totalDenominaciones(this.v.conteo()).total);
  protected readonly dinero = pesos;
  mercancia(r: readonly { nombre: string; quitado?: unknown }[]): string { const n = r.filter((x) => !x.quitado).map((x) => x.nombre); return n.length > 1 ? n[0] + ' y ' + (n.length - 1) + ' más' : n[0] ?? ''; }
}
