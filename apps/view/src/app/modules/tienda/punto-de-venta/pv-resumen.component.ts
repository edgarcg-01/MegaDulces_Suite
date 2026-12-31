import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { TableModule } from 'primeng/table';
import type { CajaDelPanel, PanelResumen } from '@megadulces/contracts/pos/panel-caja';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { MetricStripComponent, MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { Carga, PuntoDeVentaEstado } from './pv-estado.service';
import { contraAntes, cuandoFue, cuantos, dinero, enPeriodo, nombreCaja, porRevisar, turnoDeCaja, type PorRevisar } from './pv-textos';

/** Lo que cabe sin tapar las cajas; el resto, a un clic con su conteo. */
const A_LA_VISTA = 6;
/** Los movimientos se abren por pedazos: 1,000 renglones de golpe traban un celular. */
const DE_MAS = 50;

/** `[PDV.PV]` DM — Resumen: cómo va el día, qué cajas están abiertas y qué hay que preguntar. */
@Component({
  selector: 'app-pv-resumen',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TableModule, LoadStateComponent, MetricStripComponent],
  template: `
    <app-load-state [loading]="c.cargando() && !c.datos()" [error]="c.error()" [isEmpty]="!!c.datos() && !c.datos()!.cajas.length"
      emptyTitle="Ninguna caja registrada" emptyIcon="pi-desktop" emptyHint="En tus sucursales todavía no hay cajas de la Suite."
      (retry)="est.actualizar()">
      @if (c.datos(); as r) {
        <div [class.pv-viejo]="c.cargando()" [attr.aria-busy]="c.cargando()">
          <app-metric-strip class="pv-tira" [items]="cifras()" [instant]="true" ariaLabel="Resumen del punto de venta" (drill)="abrirCifra($event)" />
          <div class="pv-dos">
            <section class="pv-caja" aria-labelledby="pv-cajas">
              <h2 id="pv-cajas">Cajas</h2>
              <div class="dt-scope">
                <p-table [value]="r.cajas" dataKey="device_id" class="surf-table surf-table--plain dt-stack" size="small">
                  <ng-template #header>
                    <tr>
                      <th scope="col">Caja</th><th scope="col">Turno</th><th scope="col" class="comm-num">Tickets</th>
                      <th scope="col" class="comm-num">Vendido <span class="pv-u">con impuestos</span></th>
                      <th scope="col" class="comm-num">En gaveta <span class="pv-u">debe haber ahora</span></th>
                    </tr>
                  </ng-template>
                  <ng-template #body let-x>
                    <tr>
                      <td role="cell" data-label="Caja">
                        @if (x.turno) { <button type="button" class="pv-abre" (click)="verTurno(x)">{{ caja(x) }}</button> } @else { {{ caja(x) }} }
                      </td>
                      <td role="cell" data-label="Turno"><span class="pv-doble"><span>{{ turno(x).que }}</span><span class="pv-u">{{ turno(x).detalle }}</span></span></td>
                      <td role="cell" class="comm-num" data-label="Tickets">{{ x.tickets.toLocaleString('es-MX') }}</td>
                      <td role="cell" class="comm-num" data-label="Vendido, con impuestos">{{ dinero(x.vendido) }}</td>
                      <td role="cell" class="comm-num" data-label="En gaveta, debe haber ahora">
                        @if (x.en_gaveta !== null) { {{ dinero(x.en_gaveta) }} } @else { <span class="pv-u">{{ x.propio ? 'Es tu turno: se ve al cortar' : 'Sin turno' }}</span> }
                      </td>
                    </tr>
                  </ng-template>
                </p-table>
              </div>
              <p class="pv-pie">Sólo salen las sucursales con caja registrada.</p>
            </section>

            <section class="pv-caja" aria-labelledby="pv-rev">
              <h2 id="pv-rev">Para revisar</h2>
              @if (revisar().length) {
                <p class="pv-pie pv-pie--arriba">Lo más nuevo primero. Son movimientos para preguntar, no faltas.</p>
                <ul class="pv-lista">
                  @for (x of revisar().slice(0, tope()); track x.clave) {
                    <li><button type="button" class="pv-fila" (click)="abrir(x)">
                      <span class="pv-fuerte">{{ x.que }}</span><span class="pv-fuerte pv-der">{{ x.monto }}</span>
                      <span class="pv-u">{{ x.donde }}</span><span class="pv-u pv-der">{{ cuando(x) }}</span>
                    </button></li>
                  }
                </ul>
                @if (revisar().length > tope()) {
                  <button type="button" class="pv-mas" (click)="tope.set(tope() + deMas)">
                    {{ revisar().length - tope() > deMas ? 'Ver ' + deMas + ' más de ' + revisar().length : 'Ver los ' + revisar().length }}
                  </button>
                }
                @if (!r.actos_completos) { <p class="pv-pie">El periodo trae más movimientos de los que caben. Elige una sucursal o menos días para verlos todos.</p> }
              } @else { <p class="pv-pie">Nada que revisar en este periodo.</p> }
            </section>
          </div>
        </div>
      }
    </app-load-state>
  `,
  styles: [`
    :host { display: block; }
    .dt-scope th.comm-num, .dt-scope td.comm-num { text-align: right; }
    .comm-num .pv-u, th.comm-num { font-family: var(--font-body); }
    .pv-viejo { opacity: .6; }
    .pv-tira { margin-bottom: var(--sp-5); }
    .pv-dos { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); gap: var(--sp-5); align-items: start; }
    .pv-caja { border: 1px solid var(--border-color); border-radius: var(--r-lg); background: var(--card-bg); padding: var(--sp-4) var(--sp-3) var(--sp-2); min-width: 0; }
    .pv-caja h2 { margin: 0 var(--sp-2) var(--sp-1); font-size: var(--fs-h3); font-weight: var(--fw-bold); }
    .pv-u { font-size: var(--fs-xs); color: var(--text-muted); font-weight: 400; }
    .pv-doble { display: grid; }
    .pv-abre { min-height: 36px; padding: 0; border: 0; background: none; color: inherit; font: inherit; font-weight: 600; text-align: left; cursor: pointer;
               text-decoration: underline; text-decoration-color: var(--text-faint); text-underline-offset: 4px; }
    .pv-lista { list-style: none; margin: 0; padding: 0; }
    .pv-fila { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 0 var(--sp-3); width: 100%; min-height: 52px; align-content: center; padding: var(--sp-1) var(--sp-2);
               border: 0; border-top: 1px solid var(--border-color); background: none; color: inherit; font: inherit; font-size: var(--fs-sm); text-align: left; cursor: pointer; font-variant-numeric: tabular-nums; }
    .pv-fila:hover { background: var(--overlay-hover); }
    .pv-fuerte { font-weight: 600; }
    .pv-der { text-align: right; }
    .pv-mas { width: 100%; min-height: 44px; border: 0; border-top: 1px solid var(--border-color); background: none; color: inherit; font: inherit; font-size: var(--fs-sm); font-weight: 600; text-decoration: underline; text-underline-offset: 4px; cursor: pointer; }
    .pv-pie { margin: var(--sp-2); font-size: var(--fs-sm); color: var(--text-muted); }
    .pv-pie--arriba { margin-top: 0; }
    .pv-abre:focus-visible, .pv-fila:focus-visible, .pv-mas:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; border-radius: var(--r-sm); }
    @media (pointer: coarse) { .pv-abre { min-height: 44px; } }
    @media (max-width: 64rem) { .pv-dos { grid-template-columns: minmax(0, 1fr); } }
  `],
})
export class PvResumenComponent {
  protected readonly est = inject(PuntoDeVentaEstado);
  protected readonly c = new Carga<PanelResumen>(inject(HttpClient), inject(DestroyRef), 'cargar el resumen');
  protected readonly dinero = dinero;
  protected readonly deMas = DE_MAS;
  protected readonly tope = signal(A_LA_VISTA);

  protected readonly revisar = computed(() => { const r = this.c.datos(); return r ? porRevisar(r) : []; });
  protected readonly cifras = computed((): MetricStripItem[] => {
    const r = this.c.datos();
    if (!r) return [];
    const abiertas = r.cajas.filter((x) => x.turno && !x.turno.cerrado_at);
    const aparte = r.cancelados.tickets + r.devueltos.tickets, k = r.cortes;
    return [
      { label: `Vendido ${enPeriodo(r)}, con impuestos`, value: r.vendido, format: 'currency2', sub: `${cuantos(r.tickets, 'ticket', 'tickets')} · ${contraAntes(r)}`, drill: 'ventas' },
      { label: 'Turnos abiertos ahora', value: `${abiertas.length} de ${cuantos(r.cajas.length, 'caja', 'cajas')}`, format: 'text', drill: 'turnos',
        sub: dinero(abiertas.reduce((a, x) => a + (x.en_gaveta ?? 0), 0)) + ' en gavetas' + (abiertas.some((x) => x.propio) ? ', sin contar la tuya' : '') },
      { label: 'Cortes con diferencia', value: k.total ? `${k.con_diferencia} de ${k.total}` : 'Sin cortes', format: 'text', tone: k.con_diferencia ? 'bad' : 'default', drill: 'cortes',
        sub: k.con_diferencia ? [k.faltante ? 'faltaron ' + dinero(k.faltante) : '', k.sobrante ? 'sobraron ' + dinero(k.sobrante) : ''].filter(Boolean).join(' · ') : k.total ? 'todos cuadraron' : 'todavía' },
      { label: 'Cancelados y devueltos', value: cuantos(aparte, 'ticket', 'tickets'), format: 'text', drill: 'aparte', sub: dinero(r.cancelados.importe + r.devueltos.importe) + ', no suman a lo vendido' },
    ];
  });

  constructor() {
    effect(() => { const p = this.est.params(); untracked(() => this.c.pedir('summary', p, this.est.llego)); });
    effect(() => { this.est.dias(); this.est.sucursal(); this.tope.set(A_LA_VISTA); });
    // El tablero se queda abierto: se pone al día solo mientras alguien lo ve.
    const reloj = setInterval(() => { if (document.visibilityState === 'visible') this.est.actualizar(); }, 60_000);
    inject(DestroyRef).onDestroy(() => clearInterval(reloj));
  }

  caja(x: CajaDelPanel): string { return nombreCaja({ warehouse_code: x.warehouse_code, caja: x.nombre }); }
  turno(x: CajaDelPanel): { que: string; detalle: string } { return turnoDeCaja(x.turno, this.c.datos()!.hasta); }
  cuando(x: PorRevisar): string { return cuandoFue(x.at, this.c.datos()!); }
  verTurno(x: CajaDelPanel): void { if (x.turno) this.est.detalle.set({ k: 'turno', device: x.device_id, seq: x.turno.seq }); }
  abrir(x: PorRevisar): void { this.est.detalle.set(x.ticket ? { k: 'ticket', device: x.device, ticket: x.ticket, seq: x.seq } : { k: 'turno', device: x.device, seq: x.seq }); }
  abrirCifra(k: string): void {
    if (k === 'ventas') this.est.verVentas();
    else if (k === 'aparte') this.est.verTickets({ estado: 'no_vendido' });
    else this.est.verTurnos(k === 'cortes' && !!this.c.datos()?.cortes.con_diferencia);
  }
}
