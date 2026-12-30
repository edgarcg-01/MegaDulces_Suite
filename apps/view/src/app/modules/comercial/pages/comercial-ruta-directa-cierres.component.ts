import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Location } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import type { Subscription } from 'rxjs';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import type { CorteDelDia, DiaDeRuta, DiasDeRutaRespuesta, Recibio } from '@megadulces/contracts/pos/ruta-directa';
import { environment } from '../../../../environments/environment';
import { todayMx } from '../../../core/utils/mx-date';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { PageTabsComponent } from '../../../shared/components/page-tabs/page-tabs.component';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { RutaProductosComponent } from '../components/ruta-productos.component';
import { sumarDias } from '../mkt-calendario';
import { RUTA_DIRECTA_TABS } from '../ruta-directa-tabs';

const pesos = (n: number): string => Number(n || 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 2 });
/** Suma en centavos. */
const sumar = (xs: readonly number[]): number => xs.reduce((a, n) => a + Math.round(n * 100), 0) / 100;

/** Lo del corte en palabras. Nunca «Cuadra» si el libro no dice cuánto debía traer. */
export function textoDelCorteDeRuta(cs: readonly CorteDelDia[]): string {
  if (!cs.length) return 'Sin corte';
  return cs.map((c) => (c.diferencia === null ? 'No dice cuánto debía traer' : c.diferencia < 0 ? 'Faltan ' + pesos(-c.diferencia) : c.diferencia ? 'Sobran ' + pesos(c.diferencia) : 'Cuadra')).join(' · ');
}
export const textoDeQuien = (r: Recibio): string => r.quien ?? (r.sin_comprobar ? 'supervisor, sin comprobar el PIN' : 'nadie');

interface Fila extends DiaDeRuta { clave: string; vendido: number; pendientes: number }

/**
 * `[RD.CAJA.8]` **Cierre de ruta**: cómo cerró el día cada camioneta, de lo que su equipo subió. Sólo lectura.
 *
 * Ficha de pantalla: /comercial/ruta-directa/cierres (tipo `lista`)
 *  1. Ve, en orden: cuántas rutas piden revisión; cada ruta con lo que hay que revisar, su carga, lo vendido, lo que regresó
 *     y su corte. Las que piden revisión van arriba.
 *  2. No ve: costos ni utilidad; tampoco «lo que debería haber» en el camión, porque nadie lo ha contado completo.
 *  3. Alcance: el día en la dirección; cada ruta se abre a sus movimientos y a sus productos. Se ordena por columna.
 *  4. Ligas: los folios son los del traspaso de Kepler y los del equipo. Lo que se vende aquí todavía no pasa a Kepler.
 *  5. Le toca: sí, a quien supervisa los arqueos. Quien vende no la ve: su corte es a ciegas.
 */
@Component({
  selector: 'app-comercial-ruta-directa-cierres',
  standalone: true,
  imports: [FreshnessPillComponent, LoadStateComponent, MetricStripComponent, PageTabsComponent, RutaProductosComponent, SucursalPipe, TableModule, TagModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="surf-page">
      <app-page-tabs [tabs]="tabs" />
      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <h1>Cierre de ruta</h1>
          <p class="surf-page-sub">Una ruta aparece cuando su equipo sube el primer movimiento del día.</p>
        </div>
        <nav class="ci-dia" aria-label="Día">
          <button type="button" class="ci-btn" aria-label="Día anterior" (click)="mover(-1)"><i class="pi pi-chevron-left" aria-hidden="true"></i></button>
          <strong>{{ textoDia() }}</strong>
          <button type="button" class="ci-btn" aria-label="Día siguiente" [disabled]="dia() >= hoy" (click)="mover(1)"><i class="pi pi-chevron-right" aria-hidden="true"></i></button>
        </nav>
      </header>
      @if (vigente(); as d) {
        @if (d.dias.length) { <app-metric-strip [items]="cifras()" density="compact" [instant]="true" ariaLabel="Resumen del día" /> }
        <app-freshness-pill class="ci-edad" measures="fetch" [since]="d.generated_at" [staleAfterSec]="600" />
      }
      <app-load-state [loading]="cargando()" [error]="error()" [isEmpty]="!cargando() && !error() && !filas().length" emptyIcon="pi-truck"
          emptyTitle="Ninguna ruta subió movimientos este día" emptyHint="Si una ruta salió, su equipo puede estar sin señal o sin registrar."
          errorTitle="No se pudo cargar el cierre de las rutas" (retry)="cargar()">
        <div class="dt-scope">
          <p-table [value]="filas()" dataKey="clave" size="small" class="surf-table surf-table--plain dt-stack dt-stack--con-total">
            <ng-template #header>
              <tr>
                <th scope="col" pSortableColumn="ruta">Ruta <p-sort-icon field="ruta" /></th>
                <th scope="col" pSortableColumn="pendientes">Por revisar <p-sort-icon field="pendientes" /></th>
                <th scope="col">Carga</th>
                <th scope="col" class="comm-num" pSortableColumn="vendido">Venta con impuestos <p-sort-icon field="vendido" /></th>
                <th scope="col">Regresó</th>
                <th scope="col">Corte</th>
              </tr>
            </ng-template>
            <ng-template #body let-f>
              <tr>
                <td role="cell" data-label="Ruta" class="dt-id"><div>
                  <button type="button" class="ci-ruta" (click)="abierta.set(abierta() === f.clave ? '' : f.clave)" [attr.aria-expanded]="abierta() === f.clave" [attr.aria-controls]="abierta() === f.clave ? 'ci-' + f.clave : null">
                    <i class="pi" [class.pi-chevron-down]="abierta() === f.clave" [class.pi-chevron-right]="abierta() !== f.clave" aria-hidden="true"></i> Ruta {{ f.ruta }}
                  </button>
                  @if (f.practica) { <p-tag value="Práctica" severity="secondary" /> }
                  <span class="ci-sub">{{ f.warehouse_code | sucursal }} · {{ f.vendedor ?? 'sin día abierto' }}</span>
                  @if (f.ultimo_recibido) { <span class="ci-sub">Último envío {{ hora(f.ultimo_recibido) }}</span> }
                </div></td>
                <td role="cell" data-label="Por revisar">
                  @if (f.por_revisar.length) { <ul class="ci-rev">@for (x of f.por_revisar; track $index) { <li>{{ x }}</li> }</ul> } @else { <span class="ci-sub">Nada señalado</span> }
                </td>
                <td role="cell" data-label="Carga">@if (f.carga_previa; as c) { <div>Traspaso {{ c.folio }}<span class="ci-sub">Contado antes de salir, el {{ cuando(c.at) }}</span></div> }
                  @for (c of f.cargas; track $index) { <div>Traspaso {{ c.folio }}<span class="ci-sub">{{ c.renglones }} {{ c.renglones === 1 ? 'producto' : 'productos' }}</span></div> } @empty { @if (!f.carga_previa) { <span class="ci-sub">Sin recibir</span> } }</td>
                <td role="cell" data-label="Venta con impuestos" class="comm-num dt-num"><div>{{ pesos(f.vendido) }}<span class="ci-sub">{{ f.tickets }} {{ f.tickets === 1 ? 'ticket' : 'tickets' }}@if (f.devueltos) {, {{ f.devueltos }} {{ f.devueltos === 1 ? 'devuelto' : 'devueltos' }} }</span></div></td>
                <td role="cell" data-label="Regresó">@for (r of f.regresos; track $index) { <div>{{ r.renglones }} {{ r.renglones === 1 ? 'producto' : 'productos' }}@if (r.danado) { <span class="ci-sub">{{ r.danado }} por daño o caducidad</span> }</div> } @empty { <span class="ci-sub">Nada anotado</span> }</td>
                <td role="cell" data-label="Corte">{{ corte(f.cortes) }}</td>
              </tr>
              @if (abierta() === f.clave) {
                <tr><td role="cell" colspan="6" class="ci-det" [id]="'ci-' + f.clave">
                  <ul class="ci-mov">
                    @for (c of f.cargas; track $index) { <li><b>{{ hora(c.at) }}</b> Carga {{ c.folio }}. Productos: {{ c.renglones }}, sin coincidir: {{ c.no_coinciden }}. Firmó {{ quien(c) }}.</li> }
                    @for (r of f.regresos; track $index) { <li><b>{{ hora(r.at) }}</b> Regresó mercancía. Productos: {{ r.renglones }}. Recibió {{ quien(r) }}.</li> }
                    @for (c of f.cortes; track $index) { <li><b>{{ hora(c.at) }}</b> Corte: contó {{ pesos(c.contado) }} en efectivo. {{ corte([c]) }}. Recibió {{ quien(c) }}.</li> }
                    <li>Productos quitados con motivo: {{ f.quitados }}. Tickets cancelados: {{ f.cancelados }}. Devoluciones con impuestos: {{ pesos(f.devuelto_con_impuestos) }}.</li>
                  </ul>
                  @if (f.productos.length) {
                    <app-ruta-productos [productos]="f.productos" />
                  }
                </td></tr>
              }
            </ng-template>
            <ng-template #footer>
              @for (t of totales(); track t.que) {
                <tr class="ci-total"><td role="cell" colspan="3">{{ t.que }}</td><td role="cell" class="comm-num" [attr.data-label]="t.que">{{ pesos(t.vendido) }}</td><td role="cell" colspan="2"></td></tr>
              }
            </ng-template>
          </p-table>
        </div>
      </app-load-state>
    </div>`,
  styles: [`
    :host { display: block; }
    .surf-page-head-text { flex: 1 1 16rem; }
    .ci-dia { display: flex; align-items: center; gap: var(--sp-2); }
    .ci-btn { min-width: 32px; min-height: 32px; border: 1px solid var(--border-color); border-radius: var(--r-md); background: transparent; color: var(--text-main); cursor: pointer; }
    .ci-btn:disabled { opacity: .5; cursor: not-allowed; }
    .ci-btn:focus-visible, .ci-ruta:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .ci-edad { align-self: flex-start; }
    .ci-ruta { display: inline-flex; align-items: center; gap: var(--sp-2); min-height: 32px; padding: 0; border: 0; background: none; color: inherit; font: inherit; font-weight: var(--fw-bold); cursor: pointer; }
    .ci-ruta + p-tag { margin-left: var(--sp-2); }
    .ci-sub { display: block; font-size: var(--fs-xs); font-weight: 400; color: var(--text-muted); }
    .ci-rev { margin: 0; padding: 0; list-style: none; display: grid; gap: var(--sp-1); font-weight: 600; }
    .ci-det { padding-left: var(--sp-6); }
    .ci-mov { margin: 0 0 var(--sp-3); padding: 0; list-style: none; display: grid; gap: var(--sp-1); font-size: var(--fs-sm); }
    .ci-mov b { display: inline-block; min-width: 4.5rem; font-weight: 400; color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .ci-total td { font-weight: var(--fw-bold); }
    @media (pointer: coarse) { .ci-btn { min-width: 44px; } .ci-btn, .ci-ruta { min-height: 44px; } }
    @container densetable (max-width: 34rem) {
      .ci-det { padding-left: 0; }
      .ci-total { display: flex; justify-content: space-between; padding: var(--sp-2) 0; }
      .ci-total td:last-child { display: none; }
    }
  `],
})
export class ComercialRutaDirectaCierresComponent {
  private readonly http = inject(HttpClient);
  private readonly location = inject(Location);
  private readonly destroyRef = inject(DestroyRef);
  readonly tabs = RUTA_DIRECTA_TABS;
  readonly hoy = todayMx();
  readonly dia = signal(this.hoy);
  readonly abierta = signal('');
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  private readonly res = signal<DiasDeRutaRespuesta | null>(null);
  /** Sólo la respuesta del día que se ve. */
  readonly vigente = computed(() => { const r = this.res(); return r?.fecha === this.dia() ? r : null; });
  readonly filas = computed<Fila[]>(() => (this.vigente()?.dias ?? [])
    .map((d) => ({ ...d, clave: d.device_id, vendido: sumar([d.vendido_con_impuestos, -d.devuelto_con_impuestos]), pendientes: d.por_revisar.length }))
    .sort((a, b) => b.pendientes - a.pendientes));
  /** Lo de práctica nunca se suma con lo real. */
  readonly totales = computed(() => [{ que: 'Venta', de: this.filas().filter((f) => !f.practica) }, { que: 'Venta de práctica', de: this.filas().filter((f) => f.practica) }]
    .filter((g) => g.de.length).map((g) => ({ que: g.que, vendido: sumar(g.de.map((f) => f.vendido)) })));
  readonly cifras = computed<MetricStripItem[]>(() => {
    const fs = this.filas(), revisar = fs.filter((f) => f.pendientes).length;
    return [
      { label: 'Rutas por revisar', value: revisar, format: 'number', tone: revisar ? 'warn' : 'default', sub: 'de ' + fs.length + ' con movimientos' },
      { label: 'Sin corte', value: fs.filter((f) => !f.cortes.length).length, format: 'number' },
      ...this.totales().map((t): MetricStripItem => ({ label: t.que + ' con impuestos', value: t.vendido, format: 'currency2', sub: 'menos devoluciones' })),
    ];
  });
  readonly textoDia = computed(() => (this.dia() === this.hoy ? 'Hoy, ' : '') + new Date(this.dia() + 'T12:00:00Z').toLocaleDateString('es-MX', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }));
  protected readonly pesos = pesos;
  protected readonly corte = textoDelCorteDeRuta;
  protected readonly quien = textoDeQuien;
  private pedido: Subscription | null = null;

  constructor() {
    const d = inject(ActivatedRoute).snapshot.queryParamMap.get('date');
    if (d && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && d <= this.hoy) this.dia.set(d);
    this.cargar();
  }

  mover(n: number): void {
    const d = sumarDias(this.dia(), n);
    if (d > this.hoy) return;
    this.dia.set(d);
    this.abierta.set('');
    this.location.replaceState('/comercial/ruta-directa/cierres', 'date=' + d);
    this.cargar();
  }

  cargar(): void {
    this.pedido?.unsubscribe();
    this.cargando.set(true);
    this.error.set(null);
    this.pedido = this.http.get<DiasDeRutaRespuesta>(environment.apiUrl + '/commercial/pos/route/days', { params: { date: this.dia() } }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => { this.res.set(r); this.cargando.set(false); },
      error: (e: HttpErrorResponse) => { this.cargando.set(false); this.error.set(motivoHttp(e, 'cargar el cierre de las rutas')); },
    });
  }

  /** «lun 28, 17:40». */
  cuando(iso: string): string { return new Date(iso).toLocaleDateString('es-MX', { timeZone: 'America/Mexico_City', weekday: 'short', day: 'numeric' }) + ', ' + this.hora(iso); }
  hora(iso: string): string { return new Date(iso).toLocaleTimeString('es-MX', { timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit', hour12: false }); }
}
