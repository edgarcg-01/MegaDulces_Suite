import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { nombreUnidad } from '../caja-ruta.logica';
import { CamionRutaService } from '../camion-ruta.service';
import { VentaRutaService } from '../venta-ruta.service';
import { RutaFirmaComponent } from './ruta-firma.component';

/** La carga contada contra su traspaso, y la firma de quien supervisa. El camión sale con lo contado. */
@Component({
  selector: 'app-ruta-firmar-carga',
  standalone: true,
  imports: [RutaFirmaComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (c.carga(); as x) {
      <app-ruta-firma class="cr-vista" boton="Firmar carga" sinQuien="Salir sin quien firme" siSinQuien="Sí, salir sin firma" consecuencia="Queda anotado que nadie revisó esta carga. Después ya no se puede firmar." (firma)="c.firmar($event)" (sinFirma)="c.asentar()">
        <div><h2 class="cr-t2">{{ c.noCoinciden().length ? c.noCoinciden().length + (c.noCoinciden().length === 1 ? ' producto no coincide' : ' productos no coinciden') : 'Todo coincide con el traspaso' }}</h2>
          <p class="cr-mini">{{ x.embarque.renglones.length }} productos contados. El camión sale con lo contado.</p></div>
        <ul class="cr-lista">
          @for (r of c.noCoinciden(); track r.i) {
            <li><button type="button" class="cr-ren" [disabled]="v.guardando()" (click)="c.recontar(r.i)"><span><b>{{ r.producto }}</b><small>Traspaso {{ r.cantidad }}, subieron {{ r.subio }} {{ unidad(r.unidad, r.subio) }}</small></span><span class="cr-liga">Contar</span></button></li>
          }
        </ul>
      </app-ruta-firma>
    }`,
})
export class RutaFirmarCargaComponent {
  protected readonly c = inject(CamionRutaService);
  protected readonly v = inject(VentaRutaService);
  protected readonly unidad = nombreUnidad;
}
