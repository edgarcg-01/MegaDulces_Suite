import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal } from '@angular/core';
import type { Subscription } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import type { CorteCaja, CortesCajaRespuesta, ExcepcionCaja, ExcepcionesCajaRespuesta, ExcepcionesCajera } from '@megadulces/contracts/pos/protocolo-caja';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import {
  ExcepcionesCajaService, actosDe, cajerasConCortes, claveCajera, corteDe, cortesDe, diferenciaDelCorte, textoCorteCajera,
  textoDelActo, textoDelCorte, totalExcepciones,
} from '../caja-libro/excepciones-caja.service';

/**
 * `[PDV.VAL]` V1 — Lo que cada cajera quitó, canceló y abrió a mano en la caja de la Suite, en Arqueos por cajera
 * (decisión D1 de Edgar, 2026-12-15). Sale sólo del libro de la caja: no se cruza con los cortes de Kepler de arriba,
 * porque la caja de la Suite no depende de Kepler. Los actos de práctica van marcados y nunca se suman con los reales
 * (D2). Sin umbral: sólo conteos e importes (D3).
 *
 * Cada excepción (quitados, corregidos, cancelados, devueltos, copias impresas, gaveta) se abre a sus actos en la misma fila (ley 12); tickets y
 * retiros todavía no (deuda con nombre, plan §0.1e). La gaveta sin aperturas registradas no es cero: es «Sin dato».
 *
 * `[PDV.AUT]` AUT.2 R2: la columna «Corte» dice lo contado contra lo esperado en los cortes de cada cajera, del acto
 * `corte` de su libro (`GET commercial/pos/shift-closings`). Faltante y sobrante van por separado; sin corte en el periodo
 * dice «Sin corte», no «Cuadra». Cada corte se abre en la misma fila.
 */
@Component({
  selector: 'app-caja-excepciones',
  standalone: true,
  imports: [TableModule, TagModule, LoadStateComponent, FreshnessPillComponent, SucursalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="cx" aria-labelledby="cx-titulo">
      <header class="cx-h">
        <h2 id="cx-titulo">Caja de la Suite</h2>
        <span class="cx-sub">Tickets, quitados, cancelados, devueltos, gaveta abierta a mano, retiros y corte, por cajera</span>
        @if (res(); as r) { <app-freshness-pill measures="data" [freshness]="r.freshness" label="Libro de las cajas" /> }
      </header>

      <app-load-state [loading]="cargando() && !res()" [error]="error()" [isEmpty]="!cargando() && !error() && !filas().length"
        emptyTitle="Sin actividad en la caja de la Suite" emptyIcon="pi-inbox"
        emptyHint="En este periodo ninguna cajera cobró en la caja de la Suite." (retry)="cargar()">
        @if (errorCortes(); as ec) {
          <p class="cx-aviso" role="status">No se leyeron los cortes: {{ ec }} <button type="button" class="cx-reintentar" (click)="cargarCortes()">Reintentar</button></p>
        }
        <div class="dt-scope">
        <p-table [value]="filas()" dataKey="clave" class="surf-table surf-table--plain dt-stack cx-tabla" size="small"
                 [class.cx-viejo]="cargando()" [attr.aria-busy]="cargando()">
          <ng-template #header>
            <tr>
              <th scope="col">Cajera</th>
              <th scope="col" class="comm-num">Tickets <span class="cx-u">y lo vendido, con impuestos</span></th>
              <th scope="col" class="comm-num">Quitados <span class="cx-u">y su importe con impuestos</span></th>
              <th scope="col" class="comm-num">Corregidos en 15 s <span class="cx-u">sin supervisor</span></th>
              <th scope="col" class="comm-num">Cancelados <span class="cx-u">y su importe con impuestos</span></th>
              <th scope="col" class="comm-num">Devueltos <span class="cx-u">y su importe con impuestos</span></th>
              <th scope="col" class="comm-num">Gaveta abierta <span class="cx-u">sin venta, retiro ni corte</span></th>
              <th scope="col" class="comm-num">Retiros</th>
              <th scope="col" class="comm-num">Corte <span class="cx-u">efectivo contado contra lo esperado</span></th>
            </tr>
          </ng-template>
          <ng-template #body let-f>
            @if (f.primeraPractica) {
              <tr class="cx-grupo"><td role="cell" colspan="9">Práctica · no se suma con lo real</td></tr>
            }
            <tr>
              <td role="cell" data-label="Cajera">
                <button type="button" class="cx-quien" (click)="alternar(f.clave)" [attr.aria-expanded]="abierta(f.clave)"
                        [attr.aria-controls]="abierta(f.clave) ? 'cx-det-' + f.clave : null" [disabled]="!f.total && !f.cortes.length">
                  @if (f.total || f.cortes.length) { <i class="pi cx-chev" [class.pi-chevron-down]="abierta(f.clave)" [class.pi-chevron-right]="!abierta(f.clave)" aria-hidden="true"></i> }
                  <span class="cx-nombre">{{ f.c.nombre || f.c.actor }}</span>
                </button>
                <span class="cx-suc">{{ f.c.warehouse_code | sucursal }}</span>
                @if (f.c.practica) { <p-tag value="Simulación" severity="secondary" /> }
              </td>
              <td role="cell" class="comm-num" data-label="Tickets y lo vendido, con impuestos" [class.cx-hay]="(f.c.reimpresiones ?? 0) > 0"><span>{{ f.c.tickets }} <span class="cx-u">· {{ money(f.c.vendido_con_impuestos) }}</span>
                @if (f.c.reimpresiones) { <span class="cx-u">· {{ f.c.reimpresiones }} {{ f.c.reimpresiones === 1 ? 'copia impresa' : 'copias impresas' }}</span> }</span></td>
              <td role="cell" class="comm-num" data-label="Quitados y su importe con impuestos" [class.cx-hay]="f.c.renglones_quitados > 0">
                <span>{{ f.c.renglones_quitados }} @if (f.c.renglones_quitados) { <span class="cx-u">· {{ money(f.c.quitado_con_impuestos) }}</span> }</span>
              </td>
              <td role="cell" class="comm-num" data-label="Corregidos en 15 s, sin supervisor">{{ f.c.correcciones_inmediatas }}</td>
              <td role="cell" class="comm-num" data-label="Cancelados y su importe con impuestos" [class.cx-hay]="f.c.tickets_cancelados + (f.c.incidentes_de_espera ?? 0) + (f.c.esperas_sin_cobrar ?? 0) > 0">
                <span>{{ f.c.tickets_cancelados }} @if (f.c.tickets_cancelados) { <span class="cx-u">· {{ money(f.c.cancelado_con_impuestos) }}</span> }
                  <!-- [PDV.ESP] El incidente que revisa Prevención: se canceló o se le quitó algo a un ticket que estuvo en espera. -->
                  @if (f.c.incidentes_de_espera) { <span class="cx-u">· {{ f.c.incidentes_de_espera }} {{ f.c.incidentes_de_espera === 1 ? 'incidente' : 'incidentes' }} con ticket en espera</span> }
                  @if (f.c.esperas_sin_cobrar) { <span class="cx-u">· {{ f.c.esperas_sin_cobrar }} en espera sin cobrar</span> }</span>
              </td>
              <td role="cell" class="comm-num" data-label="Devueltos y su importe con impuestos" [class.cx-hay]="(f.c.tickets_devueltos ?? 0) > 0">
                <span>{{ f.c.tickets_devueltos ?? 0 }} @if (f.c.tickets_devueltos) { <span class="cx-u">· {{ money(f.c.devuelto_con_impuestos ?? 0) }}</span> }</span>
              </td>
              <td role="cell" class="comm-num" data-label="Gaveta abierta sin venta, retiro ni corte" [class.cx-hay]="f.c.gaveta_sin_orden + (f.c.gaveta_sin_acto ?? 0) + (f.c.gaveta_sensor_caido ?? 0) > 0">
                @if (f.c.gaveta_aperturas > 0) { {{ f.c.gaveta_sin_orden + (f.c.gaveta_sin_acto ?? 0) }} }
                @else if (f.c.gaveta_sin_acto) { {{ f.c.gaveta_sin_acto }} <span class="cx-u">· sin sensor</span> }
                @else { <span class="cx-sin">Sin dato</span> }
                <!-- [PDV.SEG] G3: con el sensor caído, abrirla con la llave no deja rastro: la cifra de arriba puede quedarse corta. -->
                @if (f.c.gaveta_sensor_caido) { <span class="cx-u">· sensor caído {{ f.c.gaveta_sensor_caido }} {{ f.c.gaveta_sensor_caido === 1 ? 'vez' : 'veces' }}</span> }
              </td>
              <td role="cell" class="comm-num" data-label="Retiros"><span>{{ f.c.retiros }} @if (f.c.retiros) { <span class="cx-u">· {{ money(f.c.retirado) }}</span> }</span></td>
              <td role="cell" class="comm-num" data-label="Corte, efectivo contado contra lo esperado" [class.cx-hay]="f.corte && (f.corte.faltante > 0 || f.corte.sobrante > 0 || f.corte.cortes_sin_esperado > 0)">
                @if (errorCortes()) { <span class="cx-sin">No se leyó</span> }
                @else if (!cortesVigentes()) { <span class="cx-sin">Cargando</span> }
                @else if (f.corte) { <span>{{ textoCorte(f.corte) }}</span> }
                @else { <span class="cx-sin">Sin corte</span> }
              </td>
            </tr>
            @if (abierta(f.clave)) {
              <tr class="cx-det-fila">
                <td role="cell" colspan="9" [id]="'cx-det-' + f.clave">
                  <ul class="cx-det">
                    @for (x of f.actos; track $index) {
                      <li>
                        <span class="cx-hora">{{ hora(x) }}</span>
                        <span class="cx-que">{{ texto(x) }}</span>
                        @if (x.importe_con_impuestos != null) { <span class="cx-monto">{{ x.kind === 'ticket_en_espera' ? '' : '−' }}{{ money(x.importe_con_impuestos) }}</span> }
                      </li>
                    }
                  </ul>
                  @if (f.actos.length < f.total) {
                    <p class="cx-tope">Se ven {{ f.actos.length }} de {{ f.total }}: el periodo trae más de {{ tope() }} excepciones. Acorta el periodo para verlas todas.</p>
                  }
                  @if (f.cortes.length) {
                    <ul class="cx-det">
                      @for (x of f.cortes; track $index) {
                        <li>
                          <span class="cx-hora">{{ hora(x) }}</span>
                          <span class="cx-que">{{ textoCorteUno(x) }}</span>
                          @if (diferencia(x); as d) { <span class="cx-monto">{{ d }}</span> }
                        </li>
                      }
                    </ul>
                  }
                  @if (f.corte && f.cortes.length < f.corte.cortes) {
                    <p class="cx-tope">Se ven {{ f.cortes.length }} de {{ f.corte.cortes }} cortes: el periodo trae más de {{ cortesVigentes()?.cortes?.length }}. Acorta el periodo para verlos todos.</p>
                  }
                </td>
              </tr>
            }
          </ng-template>
        </p-table>
        </div>
      </app-load-state>
    </section>
  `,
  styles: [`
    :host { display: block; }
    .cx { margin-top: var(--sp-6); }
    .cx-h { display: flex; align-items: baseline; flex-wrap: wrap; gap: var(--sp-2) var(--sp-3); margin-bottom: var(--sp-2); }
    .cx-h h2 { font-size: var(--fs-h3); font-weight: var(--fw-bold); margin: 0; }
    .cx-sub { font-size: var(--fs-sm); color: var(--text-muted); }
    .cx-h app-freshness-pill { margin-left: auto; }
    .cx-quien { display: inline-flex; align-items: center; gap: var(--sp-1); background: none; border: 0; padding: 0;
                color: inherit; cursor: pointer; font: inherit; text-align: left; min-height: 32px; }
    .cx-quien:disabled { cursor: default; }
    .cx-quien:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: var(--r-sm); }
    .cx-nombre { font-weight: 600; }
    .cx-chev { font-size: var(--fs-micro); color: var(--text-muted); }
    .cx-suc { margin: 0 var(--sp-2); font-size: var(--fs-xs); color: var(--text-muted); }
    .cx-u { font-size: var(--fs-xs); color: var(--text-muted); font-weight: 400; }
    .cx-hay { font-weight: 700; }
    .cx-sin { color: var(--text-muted); font-size: var(--fs-xs); }
    .cx-det { list-style: none; margin: 0; padding: var(--sp-1) 0 var(--sp-2) var(--sp-5); display: grid; gap: var(--sp-1); }
    .cx-det li { display: flex; gap: var(--sp-3); font-size: var(--fs-sm); font-variant-numeric: tabular-nums; align-items: baseline; }
    .cx-hora { flex: 0 0 auto; min-width: 6.5rem; color: var(--text-muted); }
    .cx-que { flex: 1 1 auto; min-width: 0; }
    .cx-monto { flex: 0 0 auto; font-weight: 600; }
    .cx-tope { font-size: var(--fs-xs); color: var(--text-muted); margin: var(--sp-1) 0 0 var(--sp-5); }
    .cx-viejo { opacity: .6; }
    .cx-aviso { font-size: var(--fs-sm); color: var(--warn-soft-fg); margin: 0 0 var(--sp-2); }
    .cx-reintentar { background: none; border: 0; padding: 0; color: inherit; text-decoration: underline; cursor: pointer; font: inherit; min-height: 32px; }
    .cx-reintentar:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: var(--r-sm); }
    .cx-grupo td { font-size: var(--fs-xs); font-weight: var(--fw-bold); color: var(--text-muted); padding-top: var(--sp-4); }
    @media (pointer: coarse) { .cx-quien { min-height: 44px; } }
  `],
})
export class CajaExcepcionesComponent {
  private readonly svc = inject(ExcepcionesCajaService);
  private readonly destroyRef = inject(DestroyRef);

  /** El periodo de la pantalla (fechas de México, inclusivas). */
  readonly desde = input.required<string>();
  readonly hasta = input.required<string>();
  /** Vacía: todas las que alcanza quien pregunta. */
  readonly sucursal = input('');
  /** Lo sube la página en cada «Actualizar» y en cada encuesta: vuelve a pedir aunque el periodo no cambie. */
  readonly refresco = input(0);

  readonly res = signal<ExcepcionesCajaRespuesta | null>(null);
  /** `[PDV.AUT]` Los cortes llegan aparte: si fallan, las excepciones se siguen viendo y la columna dice «No se leyó». */
  readonly resCortes = signal<CortesCajaRespuesta | null>(null);
  readonly errorCortes = signal<string | null>(null);
  /** Sólo los cortes del periodo que se ve: los de otro periodo, mientras llega la respuesta, no se pintan. */
  readonly cortesVigentes = computed(() => {
    const rc = this.resCortes();
    return rc && rc.desde === this.desde() && rc.hasta === this.hasta() ? rc : null;
  });
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  private readonly abiertas = signal<ReadonlySet<string>>(new Set());

  /** Las cajeras con más excepciones arriba, como las ordena el servidor; cada una con sus actos para el desglose. */
  readonly filas = computed(() => {
    const r = this.res();
    if (!r) return [];
    const rc = this.cortesVigentes();
    const cajeras = cajerasConCortes(r.cajeras, rc?.cajeras ?? []);
    return cajeras.map((c: ExcepcionesCajera, i: number) => ({
      clave: claveCajera(c), c, actos: actosDe(c, r.excepciones), total: totalExcepciones(c),
      corte: rc ? corteDe(c, rc.cajeras) : null, cortes: rc ? cortesDe(c, rc.cortes) : [],
      /** La práctica llega después de lo real: la primera abre su grupo. */
      primeraPractica: c.practica && (i === 0 || !cajeras[i - 1].practica),
    }));
  });
  readonly tope = computed(() => this.res()?.excepciones.length ?? 0);

  constructor() {
    effect(() => { this.desde(); this.hasta(); this.sucursal(); this.refresco(); this.cargar(); });
  }

  private pedido: Subscription | null = null;
  private pedidoCortes: Subscription | null = null;

  /** Una sola petición viva: la de un periodo anterior se cancela, para que «Hoy» nunca pinte los 30 días que llegaron tarde. */
  cargar(): void {
    const d = this.desde(), h = this.hasta();
    this.pedido?.unsubscribe();
    this.cargando.set(true);
    this.error.set(null);
    this.pedido = this.svc.listar(d, h, this.sucursal()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => { this.res.set(r); this.cargando.set(false); },
      error: (e: HttpErrorResponse) => { this.cargando.set(false); this.error.set(motivoHttp(e, 'cargar la caja de la Suite')); },
    });
    this.cargarCortes();
  }

  /** La misma regla: una sola petición viva, la del periodo que se ve. */
  cargarCortes(): void {
    const d = this.desde(), h = this.hasta();
    this.pedidoCortes?.unsubscribe();
    this.errorCortes.set(null);
    this.pedidoCortes = this.svc.cortes(d, h, this.sucursal()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => this.resCortes.set(r),
      error: (e: HttpErrorResponse) => { this.resCortes.set(null); this.errorCortes.set(motivoHttp(e, 'leer los cortes')); },
    });
  }

  abierta(k: string): boolean { return this.abiertas().has(k); }
  alternar(k: string): void {
    const s = new Set(this.abiertas());
    if (s.has(k)) s.delete(k); else s.add(k);
    this.abiertas.set(s);
  }

  texto(x: ExcepcionCaja): string { return textoDelActo(x); }
  textoCorte(x: NonNullable<ReturnType<typeof corteDe>>): string { return textoCorteCajera(x); }
  textoCorteUno(x: CorteCaja): string { return textoDelCorte(x); }
  diferencia(x: CorteCaja): string | null { return diferenciaDelCorte(x); }

  /** Con un solo día basta la hora; con más, el día va delante. Hora de México. */
  hora(x: { occurred_at: string }): string {
    const d = new Date(x.occurred_at);
    const hora = d.toLocaleTimeString('es-MX', { timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit', hour12: false });
    if (this.desde() === this.hasta()) return hora;
    return d.toLocaleDateString('es-MX', { timeZone: 'America/Mexico_City', day: '2-digit', month: '2-digit' }) + ' ' + hora;
  }

  money(v: number): string {
    return Number(v || 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
}
