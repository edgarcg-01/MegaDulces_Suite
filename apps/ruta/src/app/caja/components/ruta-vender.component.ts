import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { importeRenglon, pesos, precioRenglon, type LineaCaja } from '@megadulces/ui-web/caja';
import { cantidadTexto, nombreUnidad, terminaEn } from '../caja-ruta.logica';
import { VentaRutaService } from '../venta-ruta.service';

/** Vender: el producto que acaba de entrar en grande, los demás abajo y el total siempre a la vista. */
@Component({
  selector: 'app-ruta-vender',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="cr-cuerpo">
      <button type="button" class="cr-cliente" (click)="v.ir('cliente')">
        <span><strong>{{ v.cliente()?.nombre ?? 'Público en general' }}</strong><small>{{ recibe() }}</small></span><span class="cr-liga">Cambiar</span>
      </button>
      <ng-content />
      @if (actual(); as a) {
        <section class="cr-actual" aria-live="polite">
          <div class="cr-entre cr-arriba"><h2>{{ a.l.nombre }}</h2><strong>{{ importe(a.l) }}</strong></div>
          <p class="cr-mini">{{ precio(a.l) }}</p>
          <div class="cr-pasos">
            <button type="button" class="cr-paso" [disabled]="v.guardando()" aria-label="Quitar uno" (click)="v.menos(a.i)"><i class="pi pi-minus" aria-hidden="true"></i></button>
            <button type="button" class="cr-cant" (click)="v.pedirCantidad(a.i, a.l)">{{ cantidad(a.l) }}</button>
            <button type="button" class="cr-paso" aria-label="Agregar uno" (click)="v.sumar(a.i)"><i class="pi pi-plus" aria-hidden="true"></i></button>
          </div>
          @if (siguiente(a.l); as s) { <p class="cr-mini">{{ s }}</p> }
        </section>
      }
      <ng-content select="[avisos]" />
      @if (otros().length) {
        <ul class="cr-lista">
          @for (o of otros(); track o.i) {
            <li>
              @if (o.l.quitado) {
                <div class="cr-ren cr-quitado"><span><b>{{ o.l.nombre }}</b><small>Quitado: {{ o.l.quitado.motivo }}</small></span></div>
              } @else {
                <button type="button" class="cr-ren" (click)="v.pedirCantidad(o.i, o.l)">
                  <span><b>{{ o.l.nombre }}</b><small>{{ cantidad(o.l) }} · {{ precio(o.l) }}</small></span><strong>{{ importe(o.l) }}</strong>
                </button>
              }
            </li>
          }
        </ul>
      }
      @if (v.lineas().length) { <button type="button" class="cr-sec cr-ancho cr-cancelar" [disabled]="v.guardando()" (click)="v.pedirCancelar()">Cancelar ticket</button> }
    </div>
    <div class="cr-pie">
      <div class="cr-entre">
        <span><small>{{ deCuantos() }}</small><strong class="cr-total">{{ dinero(v.totales().total) }}</strong>@if (v.totales().ahorro) { <small>Ahorro por mayoreo {{ dinero(v.totales().ahorro) }}</small> }</span>
        <button type="button" class="cr-cta cr-media" [disabled]="!v.totales().renglones" (click)="v.ir('cobrar')">Cobrar</button>
      </div>
    </div>`,
})
export class RutaVenderComponent {
  protected readonly v = inject(VentaRutaService);
  /** Del más nuevo al más viejo. El que se acaba de tocar va aparte, arriba. */
  private readonly vista = computed(() => this.v.lineas().map((l, i) => ({ l, i })).reverse());
  readonly actual = computed(() => this.vista().find((x) => x.i === this.v.sel() && !x.l.quitado) ?? null);
  readonly otros = computed(() => this.vista().filter((x) => x.i !== this.actual()?.i));
  /** Cuántos productos lleva, para compararlos con lo que se entrega: con cinco ya no caben en la pantalla. */
  readonly deCuantos = computed(() => { const n = this.v.totales().renglones; return 'Total' + (n ? ' de ' + n + (n === 1 ? ' producto' : ' productos') : '') + ', con impuestos'; });
  readonly recibe = computed(() => {
    const c = this.v.cliente(), t = c?.permiso ? terminaEn(c.whatsapp) : null;
    return t ? 'Ticket por WhatsApp, termina en ' + t : 'Ticket impreso o con código QR';
  });
  protected readonly dinero = pesos;
  protected readonly cantidad = cantidadTexto;
  importe(l: LineaCaja): string { return pesos(importeRenglon(l)); }
  precio(l: LineaCaja): string {
    const p = precioRenglon(l);
    return pesos(p.precio) + ' por ' + nombreUnidad(l.unidad) + (p.precio < p.lista ? ', antes ' + pesos(p.lista) : '');
  }
  siguiente(l: LineaCaja): string | null {
    const s = precioRenglon(l).siguiente;
    return s ? 'Desde ' + s.desde + ' ' + nombreUnidad(l.unidad, s.desde) + ': ' + pesos(s.precio) + ' por ' + nombreUnidad(l.unidad) : null;
  }
}
