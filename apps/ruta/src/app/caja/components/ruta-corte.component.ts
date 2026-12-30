import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { totalDenominaciones } from '@megadulces/contracts';
import { pesos } from '@megadulces/ui-web/caja';
import { cantidadTexto, diaDe, horaDe } from '../caja-ruta.logica';
import { CamionRutaService } from '../camion-ruta.service';
import { VentaRutaService } from '../venta-ruta.service';
import { RutaConteoComponent } from './ruta-conteo.component';

/** Cerrar el día: contar el dinero, revisar y entregar. No dice cuánto debería haber: el conteo es a ciegas. */
@Component({
  selector: 'app-ruta-corte',
  standalone: true,
  imports: [RouterLink, RutaConteoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @switch (v.vista()) {
      @case ('corte') {
        <app-ruta-conteo class="cr-vista" [piezas]="v.conteo()" (piezasChange)="v.contar($event)">
          <h2 class="cr-t2">Cuenta el efectivo que cobraste</h2>
          <p class="cr-mini">Las transferencias no se cuentan aquí. Si diste cambio con dinero tuyo, no lo cuentes.</p>
          <div pie class="cr-pie">
            <div class="cr-entre"><span><small>Contaste</small><strong class="cr-total">{{ dinero(contado()) }}</strong></span><button type="button" class="cr-cta cr-media" (click)="v.ir('entregar')">Revisar corte</button></div>
          </div>
        </app-ruta-conteo>
      }
      @case ('entregar') {
        <div class="cr-cuerpo">
          <div><p>Contaste</p><p class="cr-t1">{{ dinero(contado()) }}</p><p class="cr-mini">{{ ventas() }}</p></div>
          @if (!contado()) { <p class="cr-aviso cr-fijo">Vas a entregar sin efectivo. Si traes dinero, vuelve a contar.</p> }
          @if (mercancia().length) {
            <section><h3 class="cr-t3">Entrega aparte la mercancía devuelta</h3><ul class="cr-lista">@for (m of mercancia(); track $index) { <li><div class="cr-ren"><span><b>{{ m.nombre }}</b><small>{{ m.cuanto }}, del ticket {{ m.folio }}</small></span></div></li> }</ul></section>
          }
          <p><strong>Sigue quien supervisa.</strong> Cuando reciba, se cierra el día: ya no podrás vender, devolver ni corregir este conteo.</p>
        </div>
        <div class="cr-pie">
          <button type="button" class="cr-cta" [disabled]="v.guardando()" (click)="v.ir('recibir')">Entregar corte</button>
          <button type="button" class="cr-sec cr-ancho" [disabled]="v.guardando()" (click)="v.ir('corte')">Volver a contar</button>
        </div>
      }
      @default {
        <div class="cr-cuerpo cr-centro">
          <div><h2 class="cr-t2"><i class="pi pi-check" aria-hidden="true"></i> Corte entregado</h2>
            @if (v.corte(); as c) { <p class="cr-t1">{{ dinero(c.contado) }}</p><p class="cr-mini">El {{ dia(c.at) }} a las {{ hora(c.at) }}</p><p class="cr-mini">{{ c.recibio ? 'Recibió: ' + c.recibio : 'Nadie lo ha recibido' }}</p> }</div>
          <p>Lleva ese dinero a Caja General.</p>
          <p class="cr-mini" role="status">{{ v.respaldo.aviso().texto }}</p>
          <p class="cr-practica">Práctica: este corte no entra a Caja General.</p>
        </div>
        <div class="cr-pie">
          @if (v.numeroDeRuta()) { <button type="button" class="cr-cta" (click)="camion.abrir()">Ir al camión</button> }
          @else { <a class="cr-cta" routerLink="/cuenta">Ir a tu cuenta</a> }
          <button type="button" class="cr-sec cr-ancho" (click)="v.ir('empezar')">Empezar otro día</button>
        </div>
      }
    }`,
})
export class RutaCorteComponent {
  protected readonly v = inject(VentaRutaService);
  protected readonly camion = inject(CamionRutaService);
  readonly contado = computed(() => totalDenominaciones(this.v.conteo()).total);
  readonly ventas = computed(() => {
    const n = this.v.guardadas(), d = this.v.devueltos().length;
    return (n === 1 ? '1 venta' : n + ' ventas') + (d ? ', ' + (d === 1 ? '1 devuelta' : d + ' devueltas') : '');
  });
  readonly mercancia = computed(() => this.v.devueltos().flatMap((t) => t.renglones.filter((r) => !r.quitado)
    .map((r) => ({ nombre: r.nombre, folio: t.folio, cuanto: cantidadTexto({ cantidad: r.cantidad, unidad: r.unidad, granel: r.unidad.toUpperCase() === 'KG' }) }))));
  protected readonly dinero = pesos;
  protected readonly dia = diaDe;
  protected readonly hora = horaDe;
}
