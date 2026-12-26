import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { TableModule } from 'primeng/table';
import type { SalidaDeBodega, SalidasDelDiaResponse, SucursalParaRecibir } from '@megadulces/contracts';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { motivoHttp } from '../shared/http-motivo';
import { SalidasDeBodegaService } from '../salidas-de-bodega.service';
import { caducidadEnPalabras, cantidadEnPalabras } from './salidas-de-bodega.component';

/** `AAAA-MM-DD` de hoy en la Ciudad de México, y el día anterior o siguiente de uno dado. Puro. */
export function hoyMx(ahora = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' }).format(ahora);
}
export function moverDia(dia: string, dias: number): string {
  const [a, m, d] = dia.split('-').map(Number);
  const t = new Date(Date.UTC(a, m - 1, d + dias));
  return t.toISOString().slice(0, 10);
}
/** «sábado 20 de diciembre». Puro. */
export function diaEnPalabras(dia: string): string {
  const [a, m, d] = dia.split('-').map(Number);
  return new Intl.DateTimeFormat('es-MX', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(Date.UTC(a, m - 1, d)));
}

/**
 * `[SDB.1]` **Salidas del día** — lista de lo que salió de la bodega hacia el piso en una sucursal y un día.
 *
 * Ficha de pantalla: /almacen/salidas-bodega/dia
 *  1. Ve, en orden: sucursal y día; cuántas salidas y cuántas sin fecha de caducidad; la lista, lo más reciente arriba.
 *  2. No ve: existencia ni costo (esto es sólo control de lo que salió).
 *  3. Alcance: cada salida con producto y SKU, cantidad con su equivalente en piezas, caducidad, quién y a qué hora;
 *     las canceladas con su motivo. Día anterior y siguiente a un toque. Se apila a 390 px.
 *  4. Ligas: viene de «Registrar salida»; no toca Kepler ni el inventario.
 *  5. Le toca: sí. Quien puede registrar corrige aquí lo que registró por error (cancelar con motivo).
 */
@Component({
  selector: 'app-salidas-de-bodega-dia',
  standalone: true,
  imports: [FormsModule, RouterLink, TableModule, LoadStateComponent, MetricStripComponent, FreshnessPillComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="sd">
      <header class="sd-head">
        <div>
          <h1 class="sd-titulo">Salidas de bodega</h1>
          @if (sucursales().length > 1) {
            <select class="sd-sel" [ngModel]="sucursal()" (ngModelChange)="sucursal.set($event); cargar()" aria-label="Sucursal">
              @for (s of sucursales(); track s.codigo) { <option [value]="s.codigo">{{ s.nombre }}</option> }
            </select>
          } @else {
            <p class="sd-suc">{{ nombreSucursal() }}</p>
          }
        </div>
        @if (puedeRegistrar()) {
          <a class="sd-link" routerLink="/almacen/salidas-bodega"><i class="pi pi-sign-out" aria-hidden="true"></i> Registrar salida</a>
        }
      </header>

      <nav class="sd-dia" aria-label="Día">
        <button type="button" class="sd-btn" aria-label="Día anterior" (click)="mover(-1)"><i class="pi pi-chevron-left" aria-hidden="true"></i></button>
        <strong class="sd-dia-txt">{{ dia() === hoy ? 'Hoy, ' : '' }}{{ diaTexto() }}</strong>
        <button type="button" class="sd-btn" aria-label="Día siguiente" [disabled]="dia() >= hoy" (click)="mover(1)"><i class="pi pi-chevron-right" aria-hidden="true"></i></button>
      </nav>

      @if (datos(); as d) {
        <div class="sd-cifras">
          <app-metric-strip [items]="cifras()" density="compact" ariaLabel="Salidas de bodega del día" />
          <app-freshness-pill measures="fetch" [since]="cargadoEn()" [staleAfterSec]="300" />
        </div>
        @if (d.has_more) {
          <p class="sd-aviso" role="status">Se muestran las {{ d.tope }} más recientes de {{ d.registradas + canceladas() }}.</p>
        }
      }
      @if (aviso()) { <p class="sd-aviso" role="alert">{{ aviso() }}</p> }

      <app-load-state [loading]="cargando()" [error]="error()" [isEmpty]="!cargando() && !error() && !(datos()?.salidas?.length)"
                      emptyIcon="pi-sign-out" emptyTitle="No salió nada de la bodega este día" errorTitle="No se pudieron cargar las salidas"
                      (retry)="cargar()">
        <div class="dt-scope">
        <p-table [value]="datos()?.salidas ?? []" size="small" class="surf-table surf-table--plain dt-stack" dataKey="id">
          <ng-template #header>
            <tr>
              <th>Hora</th>
              <th>Producto</th>
              <th class="comm-num">Cantidad y piezas</th>
              <th>Caducidad</th>
              <th>Quién</th>
              <th>Estado</th>
            </tr>
          </ng-template>
          <ng-template #body let-s>
            <tr [class.sd-cancelada]="s.estado === 'cancelada'">
              <td data-label="Hora" role="cell" class="sd-mono">{{ hora(s.registrada_at) }}</td>
              <td data-label="Producto" role="cell" class="dt-id"><span class="sd-nombre">{{ s.nombre || 'Sin nombre' }}</span><span class="sd-sub">SKU {{ s.sku }}</span>@if (s.numero_caja) {<span class="sd-sub">Caja {{ s.numero_caja }}</span>}@if (s.numero_caja_mas_vieja) {<span class="sd-sub"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> Había una más vieja: caja {{ s.numero_caja_mas_vieja }}</span>}</td>
              <td data-label="Cantidad y piezas" role="cell" class="comm-num dt-num">{{ enPalabras(s) }}</td>
              <td data-label="Caducidad" role="cell">{{ cadEnPalabras(s) }}</td>
              <td data-label="Quién" role="cell">{{ s.registrada_por }}</td>
              <td data-label="Estado" role="cell" class="dt-actions">
                @if (s.estado === 'cancelada') {
                  <span><i class="pi pi-times-circle" aria-hidden="true"></i> Cancelada</span>
                  <span class="sd-sub">{{ s.motivo_cancelacion }} ({{ s.cancelada_por }})</span>
                } @else if (cancelandoId() === s.id) {
                  <label class="sd-sub" [for]="'sd-m-' + s.id">¿Por qué la cancelas?</label>
                  <input class="sd-input" [id]="'sd-m-' + s.id" type="text" maxlength="300" autocomplete="off"
                         [ngModel]="motivo()" (ngModelChange)="motivo.set($event)" (keydown.enter)="cancelar(s)" />
                  <span class="sd-fila">
                    <button type="button" class="sd-btn sd-btn--peligro" [disabled]="!motivo().trim() || enviando()" (click)="cancelar(s)">Cancelar salida</button>
                    <button type="button" class="sd-btn" (click)="cancelandoId.set(null)">No cancelar</button>
                  </span>
                } @else {
                  <span class="sd-estado"><i class="pi pi-check-circle" aria-hidden="true"></i> Registrada
                    @if (puedeRegistrar()) {
                      <button type="button" class="sd-link sd-link--btn" (click)="abrirCancelar(s.id)">Cancelar</button>
                    }
                  </span>
                }
              </td>
            </tr>
          </ng-template>
        </p-table>
        </div>
      </app-load-state>
    </main>
  `,
  styles: [
    `
      :host { display: block; }
      .sd { padding: var(--sp-4); display: flex; flex-direction: column; gap: var(--sp-3); max-width: 72rem; margin: 0 auto; }
      .sd-head { display: flex; justify-content: space-between; align-items: flex-start; gap: var(--sp-3); flex-wrap: wrap; }
      .sd-titulo { font-size: var(--fs-xl); font-weight: var(--fw-bold, 700); margin: 0; color: var(--text-main); }
      .sd-suc { font-size: var(--fs-lg); margin: var(--sp-1) 0 0; color: var(--text-main); }
      .sd-sel { font-size: var(--fs-body); min-height: 44px; margin-top: var(--sp-1); border: 1px solid var(--border-color); border-radius: var(--r-md); background: transparent; color: var(--text-main); padding: 0 var(--sp-2); }
      .sd-link { color: var(--text-main); text-decoration: underline; min-height: 44px; display: inline-flex; align-items: center; gap: var(--sp-1); }
      .sd-link--btn { background: none; border: 0; padding: 0; cursor: pointer; font-size: var(--fs-sm); }
      .sd-dia { display: flex; align-items: center; gap: var(--sp-2); }
      .sd-dia-txt { font-size: var(--fs-body); color: var(--text-main); }
      .sd-btn { min-height: 44px; min-width: 44px; padding: 0 var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md); background: transparent; color: var(--text-main); cursor: pointer; display: inline-flex; align-items: center; justify-content: center; }
      .sd-btn:disabled { opacity: 0.5; cursor: not-allowed; }
      .sd-btn:focus-visible, .sd-input:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
      .sd-btn--peligro { color: var(--bad-fg); border-color: var(--bad-fg); }
      .sd-cifras { display: flex; flex-direction: column; align-items: stretch; gap: var(--sp-1); }
      .sd-cifras app-freshness-pill { align-self: flex-start; }
      .sd-estado { display: inline-flex; align-items: center; gap: var(--sp-2); flex-wrap: wrap; }
      .sd-aviso { margin: 0; font-size: var(--fs-sm); color: var(--bad-fg); }
      .sd-nombre { display: block; color: var(--text-main); }
      .sd-sub { display: block; font-size: var(--fs-sm); color: var(--text-muted); }
      .sd-mono { font-variant-numeric: tabular-nums; }
      .sd-cancelada td { color: var(--text-muted); }
      .sd-input { width: 100%; min-height: 44px; border: 1px solid var(--border-color); border-radius: var(--r-md); background: transparent; color: var(--text-main); padding: 0 var(--sp-2); margin: var(--sp-1) 0; }
      .sd-fila { display: flex; gap: var(--sp-2); flex-wrap: wrap; }
    `,
  ],
})
export class SalidasDeBodegaDiaComponent implements OnInit {
  private readonly api = inject(SalidasDeBodegaService);

  readonly hoy = hoyMx();
  readonly sucursales = signal<SucursalParaRecibir[]>([]);
  readonly sucursal = signal<string | null>(null);
  readonly puedeRegistrar = signal(false);
  readonly nombreSucursal = computed(() => this.sucursales().find((s) => s.codigo === this.sucursal())?.nombre ?? '');
  readonly dia = signal(this.hoy);
  readonly diaTexto = computed(() => diaEnPalabras(this.dia()));

  readonly cargando = signal(true);
  readonly error = signal<string | null>(null);
  readonly datos = signal<SalidasDelDiaResponse | null>(null);
  readonly canceladas = computed(() => (this.datos()?.salidas ?? []).filter((s) => s.estado === 'cancelada').length);
  readonly aviso = signal<string | null>(null);
  readonly cargadoEn = signal<Date | null>(null);
  readonly cifras = computed<MetricStripItem[]>(() => {
    const d = this.datos();
    if (!d) return [];
    return [
      { label: 'Salidas', value: d.registradas, format: 'number' },
      { label: 'Sin fecha de caducidad', value: d.sin_caducidad, format: 'number' },
      { label: 'Canceladas', value: this.canceladas(), format: 'number' },
    ];
  });

  readonly cancelandoId = signal<string | null>(null);
  readonly motivo = signal('');
  readonly enviando = signal(false);

  readonly enPalabras = cantidadEnPalabras;
  readonly cadEnPalabras = caducidadEnPalabras;

  ngOnInit(): void {
    void this.iniciar();
  }

  async iniciar(): Promise<void> {
    this.cargando.set(true);
    try {
      const r = await firstValueFrom(this.api.sucursales());
      this.sucursales.set(r.sucursales);
      this.puedeRegistrar.set(r.puede_registrar);
      this.sucursal.set(r.sucursales[0]?.codigo ?? null);
      if (!this.sucursal()) {
        this.error.set('Tu usuario no tiene una sucursal donde ver salidas de bodega.');
        this.cargando.set(false);
        return;
      }
      await this.cargar();
    } catch (e) {
      this.error.set(motivoHttp(e as never, 'cargar tus sucursales'));
      this.cargando.set(false);
    }
  }

  async cargar(): Promise<void> {
    const suc = this.sucursal();
    if (!suc) return;
    this.cargando.set(true);
    this.error.set(null);
    try {
      this.datos.set(await firstValueFrom(this.api.delDia(suc, this.dia())));
      this.cargadoEn.set(new Date());
    } catch (e) {
      this.datos.set(null);
      this.error.set(motivoHttp(e as never, 'cargar las salidas'));
    } finally {
      this.cargando.set(false);
    }
  }

  mover(dias: number): void {
    const nuevo = moverDia(this.dia(), dias);
    if (nuevo > this.hoy) return;
    this.dia.set(nuevo);
    this.cancelandoId.set(null);
    void this.cargar();
  }

  hora(iso: string): string {
    return new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
  }

  abrirCancelar(id: string): void {
    this.motivo.set('');
    this.cancelandoId.set(id);
    setTimeout(() => document.getElementById('sd-m-' + id)?.focus(), 0);
  }

  async cancelar(s: SalidaDeBodega): Promise<void> {
    const m = this.motivo().trim();
    if (!m || this.enviando()) return;
    this.enviando.set(true);
    this.aviso.set(null);
    try {
      const nueva = await firstValueFrom(this.api.cancelar(s.id, m));
      const d = this.datos();
      if (d) {
        this.datos.set({
          ...d,
          salidas: d.salidas.map((x) => (x.id === nueva.id ? nueva : x)),
          registradas: d.registradas - 1,
          sin_caducidad: d.sin_caducidad - (s.sin_caducidad ? 1 : 0),
        });
      }
      this.cancelandoId.set(null);
    } catch (e) {
      this.aviso.set(motivoHttp(e as never, 'cancelar la salida'));
    } finally {
      this.enviando.set(false);
    }
  }
}
