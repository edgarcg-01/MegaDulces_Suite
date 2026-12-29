import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import type { Subscription } from 'rxjs';
import { TableModule } from 'primeng/table';
import { warehouseName } from '@megadulces/contracts';
import type { ActoSinSolicitud, AutorizacionADistancia, EnElLibro, ReporteADistancia } from '@megadulces/contracts/pos/autorizacion-a-distancia';
import { environment } from '../../../../environments/environment';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { pesos } from '../caja-motor';
import { periodoYSucursal } from '../caja-libro/excepciones-caja.service';

const QUE: Record<string, string> = {
  apertura: 'Abrir turno', corte: 'Corte', quitar: 'Quitar un producto', bajar: 'Quitar una pieza', cancelar: 'Cancelar el ticket', devolver: 'Devolver el ticket',
};
const LIBRO: Record<EnElLibro, string> = {
  igual: 'Coincide', otro_importe: 'Otro importe', otro_acto: 'Hizo otra cosa', repetida: 'La usó más de una vez', sin_acto: 'Sin registro de la caja',
};
/** Lo que hay que revisar va arriba. `sin_acto` puede ser una caja sin internet que todavía no sube su libro. */
const ORDEN: Record<EnElLibro, number> = { repetida: 0, otro_acto: 1, otro_importe: 2, sin_acto: 3, igual: 4 };

export function resumenADistancia(l: readonly AutorizacionADistancia[]): string {
  const n = (e: AutorizacionADistancia['estado']) => l.filter((x) => x.estado === e).length;
  const partes = ([['autorizada', 'autorizadas'], ['rechazada', 'rechazadas'], ['vencida', 'sin respuesta'], ['anulada', 'anuladas por la caja'], ['pendiente', 'esperando']] as const)
    .map(([e, t]) => [n(e), t] as const).filter(([c]) => c > 0).map(([c, t]) => c + ' ' + (c === 1 ? t.replace(/(ada|ida)s/, '$1') : t));
  return (l.length === 1 ? '1 solicitud' : l.length + ' solicitudes') + (partes.length ? ': ' + partes.join(', ') + '.' : '.');
}
export const tardanza = (s: number | null): string => (s === null ? '' : s < 60 ? s + ' s' : Math.floor(s / 60) + ' min ' + (s % 60) + ' s');

/**
 * `[PDV.DIS]` DL — Lo autorizado a distancia, para Prevención, en Arqueos por cajera: quién pidió, quién contestó, cuánto
 * tardó y si la caja hizo lo que se autorizó. Quien autoriza desde lejos cree lo que la cajera teclea; por eso cada renglón
 * se coteja con el libro de la caja, que se escribe por separado, y los que no coinciden van primero.
 *
 * No muestra la diferencia del corte: está en la columna «Corte» de la tabla de arriba.
 */
@Component({
  selector: 'app-caja-a-distancia',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TableModule, LoadStateComponent],
  template: `
    <section class="cd" aria-labelledby="cd-titulo">
      <h2 id="cd-titulo">Autorizado a distancia</h2>
      <app-load-state [loading]="cargando() && !res()" [error]="error()" [isEmpty]="false" [skeletonRows]="2" (retry)="cargar()">
        @if (res(); as r) {
          <p class="cd-terc">{{ r.solicitudes.length ? resumen(r.solicitudes) : 'Ninguna caja pidió autorización a distancia en este periodo.' }}</p>
          @if (!r.completas) { <p class="cd-terc">Se ven las {{ r.solicitudes.length }} más nuevas. Acorta el periodo para verlas todas.</p> }
          @if (r.sin_solicitud.length) {
            <div class="cd-mal" role="status">
              <p><b>{{ r.sin_solicitud.length === 1 ? 'Un acto dice' : r.sin_solicitud.length + ' actos dicen' }} «a distancia» y nadie lo autorizó.</b></p>
              <ul>@for (x of r.sin_solicitud; track $index) { <li>{{ sinSolicitud(x) }}</li> }</ul>
            </div>
          }
          @if (filas().length) {
            <div class="dt-scope">
              <p-table [value]="filas()" dataKey="id" class="surf-table surf-table--plain dt-stack" size="small" [attr.aria-busy]="cargando()">
                <ng-template #header>
                  <tr>
                    <th scope="col" pSortableColumn="pedida_at">Cuándo <p-sort-icon field="pedida_at" /></th>
                    <th scope="col" pSortableColumn="sucursal">Sucursal <p-sort-icon field="sucursal" /></th>
                    <th scope="col">Qué pidió</th>
                    <th scope="col" class="comm-num" pSortableColumn="monto">Importe <span class="cd-u">con impuestos</span> <p-sort-icon field="monto" /></th>
                    <th scope="col" pSortableColumn="pidio">Pidió <p-sort-icon field="pidio" /></th>
                    <th scope="col" pSortableColumn="respondio">Contestó <p-sort-icon field="respondio" /></th>
                    <th scope="col" class="comm-num" pSortableColumn="tardo_s">Tardó <p-sort-icon field="tardo_s" /></th>
                    <th scope="col">En el libro de la caja</th>
                  </tr>
                </ng-template>
                <ng-template #body let-f>
                  <tr>
                    <td role="cell" data-label="Cuándo">{{ cuando(f.pedida_at) }}</td>
                    <td role="cell" data-label="Sucursal"><span>{{ f.sucursal }}@if (f.caja) { <span class="cd-u"> · {{ f.caja }}</span> }</span></td>
                    <td role="cell" data-label="Qué pidió"><span>
                      <button type="button" class="cd-abre" (click)="alternar(f.id)" [attr.aria-expanded]="abierta() === f.id">{{ que[f.acto] }}</button>
                      @if (f.folio) { <span class="cd-u"> · ticket {{ f.folio }}</span> }
                    </span></td>
                    <td role="cell" class="comm-num" data-label="Importe con impuestos"><span>{{ dinero(f.monto) }}@if (f.acto === 'apertura' || f.acto === 'corte') { <span class="cd-u"> efectivo</span> }</span></td>
                    <td role="cell" data-label="Pidió">{{ f.pidio }}</td>
                    <td role="cell" data-label="Contestó"><span>{{ f.respondio || 'Nadie' }} <span class="cd-u">{{ f.fin }}</span></span></td>
                    <td role="cell" class="comm-num" data-label="Tardó">{{ tarda(f.tardo_s) || '—' }}</td>
                    <td role="cell" data-label="En el libro de la caja" [class.cd-ojo]="f.en_el_libro && f.en_el_libro.que !== 'igual' && f.en_el_libro.que !== 'sin_acto'">
                      @if (f.en_el_libro) { {{ f.cotejo }} } @else { <span class="cd-u">No aplica</span> }
                    </td>
                  </tr>
                  @if (abierta() === f.id) {
                    <tr><td role="cell" colspan="8">
                      <ul class="cd-det">
                        @if (f.motivo) { <li>{{ f.motivo }}</li> }
                        @if (f.de_espera) { <li>El ticket estuvo en espera.</li> }
                        @for (x of f.renglones; track $index) { <li>{{ x }}</li> }
                        @if (f.renglones_de_mas) { <li>Y {{ f.renglones_de_mas }} productos más.</li> }
                      </ul>
                    </td></tr>
                  }
                </ng-template>
              </p-table>
            </div>
          }
          @if (r.telefonos.length) {
            <h3>Teléfonos registrados para autorizar</h3>
            <ul class="cd-det">
              @for (t of r.telefonos; track $index) { <li>{{ cuando(t.registrado_at) }} · {{ t.nombre || t.username }} · {{ t.telefono }}{{ t.reemplazo ? ', en lugar del que tenía' : '' }}</li> }
            </ul>
          }
        }
      </app-load-state>
    </section>
  `,
  styles: [`
    :host { display: block; }
    .cd { margin-top: var(--sp-6); }
    .cd h2 { margin: 0 0 var(--sp-1); font-size: var(--fs-h3); font-weight: var(--fw-bold); }
    .cd h3 { margin: var(--sp-4) 0 var(--sp-1); font-size: var(--fs-sm); font-weight: 600; }
    .cd p { margin: 0 0 var(--sp-2); }
    .cd-terc { font-size: var(--fs-sm); color: var(--text-muted); }
    .cd-u { font-size: var(--fs-xs); font-weight: 400; color: var(--text-muted); }
    .cd th.comm-num, .cd td.comm-num { text-align: right; }
    .cd-ojo { font-weight: 700; color: var(--bad-soft-fg); }
    .cd-abre { min-height: 32px; padding: 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; text-decoration: underline; cursor: pointer; }
    .cd-abre:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: var(--r-sm); }
    .cd-det, .cd-mal ul { margin: 0; padding: 0; list-style: none; font-size: var(--fs-sm); font-variant-numeric: tabular-nums; }
    .cd-det li, .cd-mal li { padding: var(--sp-1) 0; }
    .cd-mal { margin-bottom: var(--sp-3); padding: var(--sp-2) var(--sp-3); border-radius: var(--r-md); color: var(--bad-soft-fg); background: var(--bad-soft-bg); }
    @media (pointer: coarse) { .cd-abre { min-height: 44px; } }
  `],
})
export class CajaADistanciaComponent {
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  readonly desde = input.required<string>();
  readonly hasta = input.required<string>();
  /** Vacía: todas las que alcanza quien pregunta. */
  readonly sucursal = input('');
  readonly refresco = input(0);

  readonly que = QUE;
  private readonly fin: Record<AutorizacionADistancia['estado'], string> = { autorizada: 'autorizó', rechazada: 'rechazó', vencida: 'a tiempo', anulada: '· la caja la anuló', pendiente: 'todavía' };
  readonly dinero = pesos;
  readonly resumen = resumenADistancia;
  readonly tarda = tardanza;
  readonly res = signal<ReporteADistancia | null>(null);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly abierta = signal<string | null>(null);
  readonly filas = computed(() => (this.res()?.solicitudes ?? [])
    .map((s) => ({ ...s, sucursal: warehouseName(s.warehouse_code), pidio: s.cajera_nombre || s.cajera, respondio: s.contesto?.nombre || s.contesto?.username || '',
      fin: this.fin[s.estado], cotejo: this.cotejo(s.en_el_libro) }))
    .sort((a, b) => (a.en_el_libro ? ORDEN[a.en_el_libro.que] : 4) - (b.en_el_libro ? ORDEN[b.en_el_libro.que] : 4)));
  private pedido: Subscription | null = null;

  constructor() { effect(() => { this.desde(); this.hasta(); this.sucursal(); this.refresco(); this.cargar(); }); }

  /** Una sola petición viva: la del periodo que se ve. */
  cargar(): void {
    this.pedido?.unsubscribe();
    this.cargando.set(true); this.error.set(null);
    const params = periodoYSucursal(this.desde(), this.hasta(), this.sucursal());
    this.pedido = this.http.get<ReporteADistancia>(`${environment.apiUrl}/commercial/pos/remote-approvals/report`, { params }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => { this.res.set(r); this.cargando.set(false); },
      error: (e: HttpErrorResponse) => { this.cargando.set(false); this.error.set(motivoHttp(e, 'cargar lo autorizado a distancia')); },
    });
  }

  private cotejo(l: AutorizacionADistancia['en_el_libro']): string {
    return !l ? '' : LIBRO[l.que] + (l.que === 'igual' || l.importe === null ? '' : ': ' + pesos(l.importe));
  }
  alternar(id: string): void { this.abierta.update((x) => (x === id ? null : id)); }
  sinSolicitud(x: ActoSinSolicitud): string {
    return [this.cuando(x.occurred_at), warehouseName(x.warehouse_code), x.cajera, QUE[x.acto] ?? 'Otro acto', x.folio ? 'ticket ' + x.folio : '', x.importe === null ? '' : pesos(x.importe)].filter(Boolean).join(' · ');
  }
  cuando(iso: string): string {
    return new Date(iso).toLocaleString('es-MX', { timeZone: 'America/Mexico_City', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
  }
}
