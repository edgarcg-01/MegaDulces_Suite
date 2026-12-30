import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MOTIVOS_QUITAR, pesos, r3, type LineaCaja } from '@megadulces/ui-web/caja';
import { cantidadTexto } from '../caja-ruta.logica';
import { VentaRutaService } from '../venta-ruta.service';
import { RutaMotivosComponent } from './ruta-motivos.component';

/** Quitar un producto, bajarle piezas o cancelar el ticket: qué sale, en cuánto queda el total y por qué. */
@Component({
  selector: 'app-ruta-quitar',
  standalone: true,
  imports: [RutaMotivosComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="cr-cuerpo">
      <div>
        <h2 class="cr-t2">{{ titulo() }}</h2>
        @if (detalle(); as d) { <p>{{ d }}</p> }
      </div>
      <app-ruta-motivos [pregunta]="ticket() ? '¿Por qué se cancela?' : '¿Por qué se quita?'" [motivos]="motivos" [(elegido)]="motivo" />
      <p class="cr-mini">Queda anotado con tu usuario y el motivo.</p>
    </div>
    <div class="cr-pie">
      <button type="button" class="cr-cta cr-peligro" [disabled]="!motivo() || v.guardando()" (click)="v.quitar(motivo())">{{ ticket() ? 'Cancelar el ticket' : 'Quitar producto' }}</button>
      <button type="button" class="cr-sec cr-ancho" [disabled]="v.guardando()" (click)="v.ir('vender')">{{ ticket() ? 'Seguir con la venta' : 'No quitar' }}</button>
    </div>`,
})
export class RutaQuitarComponent {
  protected readonly v = inject(VentaRutaService);
  readonly motivos = MOTIVOS_QUITAR;
  readonly motivo = signal('');
  readonly ticket = computed(() => this.v.porQuitar()?.que === 'ticket');
  private readonly linea = computed<LineaCaja | null>(() => { const q = this.v.porQuitar(); return q?.que === 'renglon' ? this.v.lineas()[q.indice] ?? null : null; });
  readonly titulo = computed(() => (this.ticket() ? 'Ticket ' + this.v.folio() + ', de ' + pesos(this.v.totales().total) : this.linea()?.nombre ?? ''));
  readonly detalle = computed(() => {
    const q = this.v.porQuitar(), l = this.linea();
    if (!q) return '';
    if (q.que === 'ticket') return 'Se quitan todos los productos y no se cobra nada.';
    if (!l) return '';
    const sale = r3(l.cantidad - q.quedan);
    return 'Quitas ' + (q.quedan ? (l.granel ? sale.toFixed(3) : sale) + ' de ' : '') + cantidadTexto(l) + '. El total pasa de ' + pesos(this.v.totales().total) + ' a ' + pesos(this.v.totalSin(q)) + '.';
  });
}
