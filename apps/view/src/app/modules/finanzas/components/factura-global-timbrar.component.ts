import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, linkedSignal, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import type { Observable } from 'rxjs';
import { type Confirmation, ConfirmationService, MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { InputTextModule } from 'primeng/inputtext';
import {
  warehouseName, type BusquedaPedidoFacturaGlobalDto, type DescartarPedidoFacturaGlobalBody, type DescartarPedidoFacturaGlobalDto, type DiaFacturaGlobalDto,
  type PedidoFacturaGlobalDto, type PedirFacturaGlobalBody, type PedirFacturaGlobalDto,
} from '@megadulces/contracts';
import { environment } from '../../../../environments/environment';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { sePuedeCancelar, type Accion } from '../pages/factura-global-pedidos.shared';
import { conMayuscula, idDe, ventaDe } from '../pages/factura-global.shared';
import { money } from '../pages/finanzas-format';
import { plural } from '../pages/tickets-sin-factura.shared';

/**
 * `[CSU.GL.4]` — **El pie del panel de un día: timbrar su global** (anexo TF §8i). Un solo botón principal según en qué va: timbrar,
 * buscar en Kepler la que quedó por confirmar, o seguir con la siguiente. Pedirla sólo la guarda: la hace el worker, y la
 * pantalla se entera leyendo los pedidos (`cambio` avisa que hay que leerlos otra vez).
 * `[CSU.GL.6.3]` En una sucursal semanal, el renglón es la semana: la pregunta y los avisos la nombran de lunes a domingo.
 */
@Component({
  selector: 'app-factura-global-timbrar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, ButtonModule, ConfirmDialogModule, InputTextModule],
  host: { '[class.ft-vacio]': 'vacio()' },
  template: `
    <p-confirmdialog key="factura-global" [style]="estiloPregunta" />
    @if (aviso(); as a) { <p class="ft-aviso" [class.ft-mal]="a.mal" [attr.role]="a.mal ? 'alert' : 'status'">{{ a.texto }}</p> }
    @switch (accion()) {
      @case ('timbrar') {
        <div class="ft-fila">
          <span class="ft-cuanto"><strong>{{ money(dia().deben.importe) }}</strong> en {{ plural(dia().deben.tickets, 'ticket', 'tickets') }}</span>
          <button pButton type="button" class="ft-tap" [loading]="ocupado()" [disabled]="ocupado()" (click)="preguntar()"><span class="p-button-icon p-button-icon-left pi pi-file-check" aria-hidden="true"></span><span class="p-button-label">Timbrar global</span></button>
        </div>
      }
      @case ('timbrando') {
        @if (pedido(); as p) { @if (sePuedeCancelar(p, ahora())) {
          <div class="ft-fila">
            <button pButton type="button" class="p-button-outlined ft-tap" [loading]="ocupado()" [disabled]="ocupado()" (click)="descartar('La canceló antes de mandarse')"><span class="p-button-label">Cancelar pedido</span></button>
          </div>
        } }
      }
      @case ('por_confirmar') {
        @if (descartable()) {
          <div class="ft-motivo"><label for="ft-porque">Por qué se descarta</label>
            <input pInputText id="ft-porque" type="text" maxlength="400" autocomplete="off" [ngModel]="porque()" (ngModelChange)="porque.set($event)" placeholder="No está en Kepler ni en el SAT" /></div>
        }
        <div class="ft-fila">
          @if (descartable()) { <button pButton type="button" class="p-button-outlined p-button-danger ft-tap" [disabled]="ocupado() || porque().trim().length < 5" (click)="descartar(porque())"><span class="p-button-label">Descartar pedido</span></button> }
          <button pButton type="button" class="ft-tap" [loading]="ocupado()" [disabled]="ocupado()" (click)="buscar()"><span class="p-button-icon p-button-icon-left pi pi-search" aria-hidden="true"></span><span class="p-button-label">Buscar en Kepler</span></button>
        </div>
      }
      @case ('recien') {
        @if (siguiente(); as s) {
          <div class="ft-fila">
            <span class="ft-cuanto">Sigue {{ s.nombre }}, {{ ventaDelSiguiente(s) }}</span>
            <button pButton type="button" class="ft-tap" (click)="abrirSiguiente.emit()"><span class="p-button-label">Abrir siguiente</span></button>
          </div>
        }
      }
    }
  `,
  styles: [`
    /* Vive al final de .fg-dia, dentro del panel: los márgenes deshacen el relleno de los dos para llegar a las orillas y al borde de abajo. */
    :host { display:flex; flex-direction:column; gap:var(--sp-2); position:sticky; inset-block-end:-1.25rem; z-index:1; background:var(--card-bg); border-top:1px solid var(--border-color);
      margin:0 -1.5rem calc(-1.25rem - var(--sp-4)); padding:var(--sp-3) 1.5rem calc(var(--sp-3) + env(safe-area-inset-bottom)); }
    :host(.ft-vacio) { margin:0; padding:0; border:0; }
    .ft-fila { display:flex; flex-wrap:wrap; align-items:center; justify-content:flex-end; gap:var(--sp-2) var(--sp-3); }
    .ft-cuanto { font-size:var(--fs-sm); color:var(--text-muted); margin-inline-end:auto; }
    .ft-cuanto strong { font-family:var(--font-mono); font-variant-numeric:tabular-nums; color:var(--text-main); }
    .ft-tap { min-height:var(--tap-min); }
    .ft-aviso { margin:0; font-size:var(--fs-sm); line-height:1.45; overflow-wrap:anywhere; }
    .ft-mal { color:var(--bad-soft-fg); }
    .ft-motivo { display:flex; flex-direction:column; gap:.25rem; }
    .ft-motivo label { font-size:var(--fs-xs); color:var(--text-muted); }
    .ft-motivo input { width:100%; }
    @media (pointer: coarse) { .ft-motivo input { min-height:var(--tap-min); } }
    @media (max-width: 40rem) { .ft-tap { flex:1 1 auto; justify-content:center; } }
  `],
})
export class FacturaGlobalTimbrarComponent {
  readonly dia = input.required<DiaFacturaGlobalDto>();
  readonly pedido = input<PedidoFacturaGlobalDto | null>(null);
  readonly accion = input.required<Accion>();
  readonly ahora = input.required<number>();
  /** La que sigue lista para timbrar, para ofrecerla al terminar ésta. */
  readonly siguiente = input<{ nombre: string; fecha: string; dia?: { semana?: { desde: string; hasta: string } } } | null>(null);
  /** Hay que volver a leer los pedidos; `dia`, también el día y la lista (los tickets cambiaron). */
  readonly cambio = output<{ dia: boolean }>();
  readonly abrirSiguiente = output<void>();

  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly confirmar = inject(ConfirmationService);
  private readonly toast = inject(MessageService);
  private readonly url = `${environment.apiUrl}/finance/cortes-sucursales/factura-global/pedidos`;

  /** La pregunta se pinta fuera de este componente: con el dedo, los 44 px de sus botones le llegan por los tokens de PrimeNG. */
  readonly estiloPregunta = {
    width: 'min(30rem, 100vw)', '--p-button-icon-only-width': 'max(2.25rem, var(--tap-min))', '--p-button-sm-padding-y': 'max(.375rem, calc((var(--tap-min) - 1rem) / 2))',
  };
  readonly money = money;
  readonly plural = plural;
  readonly ventaDelSiguiente = (s: { fecha: string; dia?: { semana?: { desde: string; hasta: string } } }): string => ventaDe({ fecha: s.fecha, semana: s.dia?.semana });
  readonly sePuedeCancelar = sePuedeCancelar;
  readonly ocupado = signal(false);
  /**
   * Lo que se contestó vale para el día y el paso en que se preguntó: al cambiar cualquiera de los dos, se borra. `computed` y no
   * una función: al volver a leer el mismo día, `linkedSignal` borraría el aviso aunque el paso sea el mismo.
   */
  private readonly paso = computed(() => `${idDe(this.dia())}|${this.pedido()?.id ?? ''}|${this.accion()}`);
  readonly aviso = linkedSignal<string, { texto: string; mal: boolean } | null>({ source: this.paso, computation: () => null });
  readonly descartable = linkedSignal<string, boolean>({ source: this.paso, computation: () => false });
  readonly porque = linkedSignal<string, string>({ source: this.paso, computation: () => '' });

  /** Sin nada que decir ni que hacer (Kepler la está haciendo, o ya no sigue otra), la franja no se pinta. */
  readonly vacio = computed(() => {
    const p = this.pedido();
    if (this.aviso()) return false;
    return this.accion() === 'timbrando' ? !p || !sePuedeCancelar(p, this.ahora()) : this.accion() === 'recien' && !this.siguiente();
  });

  preguntar(): void {
    const d = this.dia();
    if (this.ocupado()) return;
    const pregunta: Confirmation = {
      key: 'factura-global',
      header: `¿Timbrar la global de ${warehouseName(d.sucursal)}?`,
      message: `${conMayuscula(ventaDe(d))}: ${plural(d.deben.tickets, 'ticket', 'tickets')} por ${money(d.deben.importe)} con impuestos. Queda timbrada ante el SAT: si algo está mal, hay que cancelarla en Kepler.`,
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: 'Timbrar global', rejectLabel: 'Revisar otra vez', defaultFocus: 'reject',
      acceptButtonStyleClass: 'p-button-sm', rejectButtonStyleClass: 'p-button-text p-button-sm',
      // Al aceptar, PrimeNG cierra el aviso de aceptación; el segundo clic de un doble clic lo volvía a usar y salía «Algo falló en esta
      // pantalla» justo al timbrar. Sin él, ese clic no hace nada.
      accept: () => { pregunta.acceptEvent = undefined; this.pedir(d); },
    };
    this.confirmar.confirm(pregunta);
  }

  /** Manda lo que la persona vio. Si el día cambió, el servidor no la pide y dice qué cambió. */
  private pedir(d: DiaFacturaGlobalDto): void {
    const body: PedirFacturaGlobalBody = { sucursal: d.sucursal, fecha: d.fecha, tickets: d.deben.tickets, total: d.deben.importe };
    this.mandar(this.http.post<PedirFacturaGlobalDto>(this.url, body), 'pedir la factura global', (r) => {
      if (!r.ok) this.aviso.set({ texto: `No se pidió. ${r.motivo}.`, mal: true });
      this.cambio.emit({ dia: !r.ok });
    });
  }

  buscar(): void {
    const p = this.pedido();
    if (!p) return;
    this.mandar(this.http.post<BusquedaPedidoFacturaGlobalDto>(`${this.url}/${p.id}/buscar`, {}), 'buscar la factura en Kepler', (r) => {
      this.descartable.set(r.descartable);
      this.aviso.set({ texto: `${r.motivo}.`, mal: false });
      if (r.encontrada) this.toast.add({ severity: 'success', summary: 'Kepler sí la tiene', detail: `${r.motivo}.`, life: 9000 });
      // Si no la encontró, el pedido sigue igual y lo que se contestó se queda a la vista.
      if (r.encontrada) this.cambio.emit({ dia: true });
    });
  }

  descartar(motivo: string): void {
    const p = this.pedido();
    if (!p) return;
    const body: DescartarPedidoFacturaGlobalBody = { motivo: motivo.trim() };
    this.mandar(this.http.post<DescartarPedidoFacturaGlobalDto>(`${this.url}/${p.id}/descartar`, body), 'descartar el pedido', (r) => {
      if (r.ok) this.toast.add({ severity: 'info', summary: 'Pedido descartado', detail: `${warehouseName(p.sucursal)}, ${ventaDe(p)}`, life: 6000 });
      else this.aviso.set({ texto: `No se descartó. ${r.motivo}.`, mal: true });
      this.cambio.emit({ dia: false });
    });
  }

  private mandar<T>(peticion: Observable<T>, accion: string, listo: (r: T) => void): void {
    if (this.ocupado()) return;
    this.ocupado.set(true);
    this.aviso.set(null);
    peticion.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => { this.ocupado.set(false); listo(r); },
      error: (e) => {
        this.ocupado.set(false);
        this.aviso.set({ texto: e?.status === 403 ? 'Tu puesto no tiene el permiso para timbrar en esta sucursal.' : motivoHttp(e, accion), mal: true });
        // Sin respuesta no se sabe si llegó: los pedidos lo dicen.
        this.cambio.emit({ dia: false });
      },
    });
  }
}
