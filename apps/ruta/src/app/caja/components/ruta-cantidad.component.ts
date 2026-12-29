import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { importeRenglon, pesos } from '@megadulces/ui-web/caja';
import { nombreUnidad } from '../caja-ruta.logica';
import { VentaRutaService } from '../venta-ruta.service';
import { TecladoNumComponent } from './teclado-num.component';

/** Cuántas piezas o cuántos kilos. Si baja, o si se quita todo, sigue el motivo. */
@Component({
  selector: 'app-ruta-cantidad',
  standalone: true,
  imports: [TecladoNumComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (v.enCantidad(); as e) {
      <div class="cr-cuerpo">
        <h2 class="cr-t2">{{ e.linea.nombre }}</h2>
        <div class="cr-monto"><span>{{ e.linea.granel ? '¿Cuántos kilos quedan en total?' : '¿Cuántas quedan en total? En ' + unidad(e.linea.unidad) }}</span><output class="cr-num" aria-live="polite">{{ texto() || (e.indice === null && e.linea.cantidad === 1 ? '0' : e.linea.cantidad) }}</output></div>
        <div class="cr-entre"><span>Importe, con impuestos</span><strong>{{ importe() }}</strong></div>
        <app-teclado-num [valor]="texto()" [decimales]="e.linea.granel ? 3 : 0" (cambia)="texto.set($event)" />
      </div>
      <div class="cr-pie"><button type="button" class="cr-cta" (click)="v.ponerCantidad(valor())">{{ e.indice === null ? 'Agregar producto' : 'Guardar cantidad' }}</button>
        @if (e.indice !== null) { <button type="button" class="cr-sec cr-ancho" (click)="v.pedirQuitar(e.indice)">Quitar producto</button> }
      </div>
    }`,
})
export class RutaCantidadComponent {
  protected readonly v = inject(VentaRutaService);
  readonly texto = signal('');
  /** Sin teclear nada vale lo que ya traía; un producto a granel nuevo no trae nada. */
  readonly valor = computed(() => {
    const e = this.v.enCantidad();
    if (this.texto()) return Number(this.texto());
    return e && (e.indice !== null || e.linea.cantidad !== 1) ? e.linea.cantidad : null;
  });
  readonly importe = computed(() => {
    const e = this.v.enCantidad(), n = this.valor();
    return e && n ? pesos(importeRenglon({ ...e.linea, cantidad: n, cantidadPrecio: undefined })) : pesos(0);
  });
  unidad(u: string): string { return nombreUnidad(u, 2); }
}
