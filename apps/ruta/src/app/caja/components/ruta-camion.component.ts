import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import type { EmbarqueDeRuta } from '@megadulces/contracts/pos/ruta-directa';
import { cuandoEs } from '@megadulces/ui-web/campo';
import { CamionRutaService } from '../camion-ruta.service';
import { VentaRutaService } from '../venta-ruta.service';

/** El camión: el traspaso que falta recibir y la mercancía que regresa. */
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
          <h3 class="cr-t3">Traspaso {{ x.embarque.folio }}</h3>
          <p>{{ c.contados() }} de {{ x.embarque.renglones.length }} productos contados</p>
          <button type="button" class="cr-cta" (click)="c.seguirCarga()">{{ c.completa() ? 'Firmar la carga' : 'Seguir contando' }}</button>
        </div>
      } @else {
        <ul class="cr-lista">
          @for (e of c.cargas(); track e.serie + e.folio) {
            <li><button type="button" class="cr-ren" (click)="c.empezarCarga(e)"><span><b>Traspaso {{ e.folio }}</b><small>{{ resumen(e) }}</small>@if (nota(e); as n) { <small>{{ n }}</small> }</span><span class="cr-liga">Contar</span></button></li>
          }
        </ul>
        @if (!c.cargas().length && !c.fallo()) { <p class="cr-vacio" role="status">{{ c.leyendo() ? 'Buscando el traspaso…' : 'No hay traspasos por recibir.' }}</p> }
        @if (c.ajustes().length) {
          <section>
            <h3 class="cr-t3">Ajustes de inventario</h3>
            <p class="cr-mini">Por su nota, la sucursal los hizo para cuadrar lo que ya traes. Cuéntalos sólo si de verdad subió mercancía.</p>
            <ul class="cr-lista">
              @for (e of c.ajustes(); track e.serie + e.folio) {
                <li class="cr-ren"><span><b>Traspaso {{ e.folio }}</b><small>{{ resumen(e) }}</small><small>{{ e.nota }}</small></span><button type="button" class="cr-sec" [attr.aria-label]="'Sí subió el traspaso ' + e.folio + ': contarlo'" (click)="c.empezarCarga(e)">Sí subió</button></li>
              }
            </ul>
          </section>
        }
        @if (c.al(); as a) { <p class="cr-mini">Traspasos de Kepler hasta {{ cuando(a) }}. Uno más nuevo puede tardar en salir aquí.</p> }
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
  /** «sáb 26 dic · 70 productos». */
  resumen(e: EmbarqueDeRuta): string { const n = e.renglones.length; return this.dia(e.fecha) + ' · ' + n + (n === 1 ? ' producto' : ' productos'); }
  /** Lo que escribió la sucursal, si dice algo más que «TRASPASO…», que ya lo dice el renglón. */
  nota(e: EmbarqueDeRuta): string | null { return e.nota && !/^\s*TRASPASO\b/i.test(e.nota) ? e.nota : null; }
  /** «sáb 26 dic», de la fecha del documento: a mediodía, para que ninguna zona la mueva de día. */
  dia(f: string): string { return new Date(f + 'T12:00:00').toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short' }); }
}
