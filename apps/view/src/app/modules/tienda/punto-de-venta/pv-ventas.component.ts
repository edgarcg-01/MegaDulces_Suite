import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import type { PanelVentas } from '@megadulces/contracts/pos/panel-caja';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { Carga, PuntoDeVentaEstado, type FiltroLista } from './pv-estado.service';
import { cuantos, dinero, enPeriodo, forma } from './pv-textos';

interface Barra { clave: string; t: string; n: number; v: number; ancho: number; filtro: Partial<FiltroLista> }
const A_LA_VISTA = 10;

/** `[PDV.PV]` DM — Ventas por hora, por producto y por forma de pago. Cada barra abre sus tickets. */
@Component({
  selector: 'app-pv-ventas',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LoadStateComponent],
  template: `
    <app-load-state [loading]="c.cargando() && !c.datos()" [error]="c.error()" [isEmpty]="!!c.datos() && !c.datos()!.tickets" emptyTitle="Sin ventas en este periodo" emptyIcon="pi-chart-bar"
      (retry)="est.actualizar()">
      @if (c.datos(); as r) {
        <div [class.pv-viejo]="c.cargando()" [attr.aria-busy]="c.cargando()">
          <p class="pv-frase"><b class="pv-total">{{ dinero(r.vendido) }}</b> vendidos {{ periodo() }}, con impuestos. {{ cuadran() }}</p>
          <div class="pv-tres">
            @for (g of cuadros(); track g.t) {
              <section class="pv-caja" [attr.aria-label]="g.t">
                <h2>{{ g.t }}</h2>
                <ul>
                  @for (b of g.barras.slice(0, g.k === 'producto' ? tope() : g.barras.length); track b.clave) {
                    <li><button type="button" class="pv-barra" (click)="est.verTickets(b.filtro)">
                      <span>{{ b.t }} <span class="pv-u">{{ cuantos(b.n, 'ticket', 'tickets') }}</span></span><span class="pv-v">{{ dinero(b.v) }}</span>
                      <span class="pv-riel" aria-hidden="true"><span class="pv-relleno" [style.width.%]="b.ancho"></span></span>
                    </button></li>
                  }
                </ul>
                @if (g.k === 'producto' && g.barras.length > tope()) {
                  <button type="button" class="pv-mas" (click)="tope.set(tope() + 50)">Se ven {{ tope() }} de {{ g.barras.length }}. Ver más</button>
                }
              </section>
            }
          </div>
        </div>
      }
    </app-load-state>
  `,
  styles: [`
    :host { display: block; }
    .pv-viejo { opacity: .6; }
    .pv-frase { margin: 0 0 var(--sp-4); font-size: var(--fs-body); font-variant-numeric: tabular-nums; }
    .pv-total { font-size: var(--fs-h2); }
    .pv-tres { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 19rem), 1fr)); gap: var(--sp-5); align-items: start; }
    .pv-caja { border: 1px solid var(--border-color); border-radius: var(--r-lg); background: var(--card-bg); padding: var(--sp-4) var(--sp-3) var(--sp-3); min-width: 0; }
    .pv-caja h2 { margin: 0 var(--sp-2) var(--sp-2); font-size: var(--fs-h3); font-weight: var(--fw-bold); }
    .pv-caja ul { list-style: none; margin: 0; padding: 0; }
    .pv-barra { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--sp-1) var(--sp-3); width: 100%; min-height: 44px; align-content: center; padding: var(--sp-1) var(--sp-2);
                border: 0; border-radius: var(--r-sm); background: none; color: inherit; font: inherit; font-size: var(--fs-sm); text-align: left; cursor: pointer; }
    .pv-barra:hover { background: var(--overlay-hover); }
    .pv-u { font-size: var(--fs-xs); color: var(--text-muted); }
    .pv-v { font-weight: 600; font-variant-numeric: tabular-nums; }
    .pv-riel { grid-column: 1 / -1; height: 8px; }
    .pv-relleno { display: block; height: 8px; min-width: 2px; border-radius: 0 4px 4px 0; background: var(--chart-2); forced-color-adjust: none; }
    .pv-mas { width: 100%; min-height: 44px; border: 0; background: none; color: inherit; font: inherit; font-size: var(--fs-sm); font-weight: 600; text-decoration: underline; text-underline-offset: 4px; cursor: pointer; }
    .pv-barra:focus-visible, .pv-mas:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
  `],
})
export class PvVentasComponent {
  protected readonly est = inject(PuntoDeVentaEstado);
  protected readonly c = new Carga<PanelVentas>(inject(HttpClient), inject(DestroyRef), 'cargar las ventas');
  protected readonly tope = signal(A_LA_VISTA);
  protected readonly dinero = dinero;
  protected readonly cuantos = cuantos;

  protected readonly periodo = computed(() => { const r = this.c.datos(); return r ? enPeriodo(r) : ''; });
  protected readonly cuadros = computed(() => {
    const r = this.c.datos();
    if (!r) return [];
    const cuadro = (k: 'hora' | 'producto' | 'forma', t: string, l: Omit<Barra, 'ancho'>[]) => {
      const max = Math.max(1, ...l.map((b) => b.v));
      return { k, t, barras: l.map((b): Barra => ({ ...b, ancho: (100 * Math.max(0, b.v)) / max, filtro: { ...b.filtro, estado: 'cobrado' } })) };
    };
    return [
      cuadro('hora', 'Por hora', r.por_hora.map((h) => ({ clave: 'h' + h.hora, t: `${h.hora} a ${h.hora + 1} h`, n: h.tickets, v: h.vendido, filtro: { hora: h.hora } }))),
      cuadro('producto', 'Por producto', r.por_producto.map((p) => ({ clave: 'p' + p.codigo, t: p.nombre || p.codigo, n: p.tickets, v: p.vendido, filtro: { producto: { codigo: p.codigo, nombre: p.nombre || p.codigo } } }))),
      cuadro('forma', 'Por forma de pago', r.por_forma.map((f) => ({ clave: 'f' + f.forma, t: forma(f.forma), n: f.tickets, v: f.vendido, filtro: { forma: f.forma } }))),
    ];
  });
  /** «Suman lo mismo» se comprueba, no se promete. */
  protected readonly cuadran = computed(() => {
    const r = this.c.datos();
    if (!r) return '';
    const mal = this.cuadros().filter((g) => Math.abs(g.barras.reduce((a, b) => a + b.v, 0) - r.vendido) > 0.05);
    return mal.length ? mal.map((g) => `«${g.t}» suma ${dinero(g.barras.reduce((a, b) => a + b.v, 0))}`).join(' y ') + ': no es lo mismo que el total de los tickets.' : 'Los tres cuadros suman lo mismo.';
  });

  constructor() {
    effect(() => { const p = this.est.params(); untracked(() => this.c.pedir('sales', p, this.est.llego)); });
  }
}
