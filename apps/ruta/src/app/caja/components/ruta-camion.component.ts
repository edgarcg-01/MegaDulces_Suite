import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { cuandoEs } from '@megadulces/ui-web/campo';
import { CamionRutaService } from '../camion-ruta.service';
import { VentaRutaService } from '../venta-ruta.service';

/** El camión: el embarque que falta recibir y la mercancía que regresa. */
@Component({
  selector: 'app-ruta-camion',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="cr-cuerpo">
      <h2 class="cr-t2">Carga por recibir</h2>
      @if (c.fallo(); as f) { <p class="cr-aviso cr-fijo" role="status">{{ f }}</p> }
      @if (c.carga(); as x) {
        <div class="cr-actual">
          <h3 class="cr-t3">Embarque {{ x.embarque.folio }}</h3>
          <p>{{ c.contados() }} de {{ x.embarque.renglones.length }} productos contados</p>
          <button type="button" class="cr-cta" (click)="c.seguirCarga()">{{ c.completa() ? 'Firmar la carga' : 'Seguir contando' }}</button>
        </div>
      } @else {
        <ul class="cr-lista">
          @for (e of c.embarques(); track e.serie + e.folio) {
            <li><button type="button" class="cr-ren" (click)="c.empezarCarga(e)"><span><b>Embarque {{ e.folio }}</b><small>{{ dia(e.fecha) }} · {{ e.renglones.length }} {{ e.renglones.length === 1 ? 'producto' : 'productos' }}</small></span><span class="cr-liga">Contar</span></button></li>
          }
        </ul>
        @if (!c.embarques().length && !c.fallo()) { <p class="cr-vacio" role="status">{{ c.leyendo() ? 'Buscando el embarque…' : 'No hay embarques por recibir.' }}</p> }
        @if (c.al(); as a) { <p class="cr-mini">Embarques de Kepler hasta {{ cuando(a) }}. Uno más nuevo puede tardar en salir aquí.</p> }
        @if (!c.leyendo()) { <button type="button" class="cr-sec cr-ancho" (click)="c.bajar()">Buscar otra vez</button> }
      }
    </div>
    <div class="cr-pie">
      <button type="button" class="cr-sec cr-ancho" [disabled]="v.guardando()" (click)="c.empezarRegreso()">Regresar mercancía{{ c.regreso().length ? ' (' + c.regreso().length + ' sin entregar)' : '' }}</button>
    </div>`,
})
export class RutaCamionComponent {
  protected readonly c = inject(CamionRutaService);
  protected readonly v = inject(VentaRutaService);
  cuando(a: string): string { return cuandoEs(a).texto; }
  /** «sáb 26 dic», de la fecha del documento: a mediodía, para que ninguna zona la mueva de día. */
  dia(f: string): string { return new Date(f + 'T12:00:00').toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short' }); }
}
