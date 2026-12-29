import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { devolucionEnPapel } from '../caja-ruta.logica';
import { VentaRutaService } from '../venta-ruta.service';

/** Lo que se queda el cliente al devolver: qué regresó, cuánto y cómo se le regresa su dinero. En práctica no se imprime. */
@Component({
  selector: 'app-ruta-comprobante',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="cr-cuerpo cr-centro">
      <h2 class="cr-t2">El cliente se queda con este comprobante</h2>
      <pre class="cr-papel" aria-label="Así sale el comprobante impreso">{{ papel() }}</pre>
      <p class="cr-practica">Práctica: no se imprimió nada.</p>
    </div>
    <div class="cr-pie"><button type="button" class="cr-cta" (click)="v.ir('tickets')">Volver a los tickets</button></div>`,
})
export class RutaComprobanteComponent {
  protected readonly v = inject(VentaRutaService);
  readonly papel = computed(() => {
    const t = this.v.comprobante();
    return t ? devolucionEnPapel(t, { ruta: this.v.ruta(), sucursal: this.v.sucursal()?.nombre ?? '', vendedor: this.v.yo }).join('\n') : '';
  });
}
