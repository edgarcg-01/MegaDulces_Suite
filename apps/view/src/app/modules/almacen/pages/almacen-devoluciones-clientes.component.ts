import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { Permission } from '../../../core/constants/permissions';
import type { PresaleReturn, PresaleReturnOk, PresaleReturnsResponse } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { todayMx } from '../../../core/utils/mx-date';
import { encuestarVisible } from '../../../core/utils/poll-visible';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { DevolucionDetalleComponent } from '../components/devolucion-detalle.component';
import { DevolucionRegistrarComponent } from '../components/devolucion-registrar.component';
import { dinero, estado, siguiente } from '../components/devolucion-cliente.logica';
import { DevolucionesClientesService } from '../devoluciones-clientes.service';
import { motivoHttp } from '../shared/http-motivo';
import { cuando } from './almacen-por-regresar.util';

/** La cajera y la encargada ven la misma fila en dos pantallas: lo que una hace le aparece a la otra en segundos. */
const CADA_MS = 15_000;

/**
 * `[MCP.72]` **Devoluciones de clientes** — lo que un cliente de preventa regresa después de cobrado (tipo `bandeja`). No es «Por
 * regresar», que es mercancía de un pedido cancelado antes de salir.
 *
 * Ficha de pantalla: /almacen/pedidos/devoluciones
 * 1. Ve, en orden: cuántas esperan autorización y cuántas falta cerrar; luego esas, la más vieja arriba, con qué falta en cada una.
 * 2. No ve: las terminadas, que quedan a un toque con su conteo (15 días).
 * 3. Alcance: PC de la caja y celular de la encargada a 390 px; toques de 44 px; se registra y se resuelve en una ventana encima.
 * 4. Ligas: viene del pedido y su ticket de Kepler (folios en la fila); termina en la nota de Kepler, que se hace allá.
 * 5. Le toca: sí, a la caja y a quien autoriza. Ligar un ticket o ver el pedido completo vive en su detalle.
 */
@Component({
  selector: 'app-almacen-devoluciones-clientes',
  standalone: true,
  imports: [ButtonModule, DialogModule, LoadStateComponent, MetricStripComponent, FreshnessPillComponent, SucursalPipe, DevolucionRegistrarComponent, DevolucionDetalleComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="dc surf-page">
      <header class="dc-head">
        <h1 class="dc-title">Devoluciones de clientes</h1>
        @if (puedeRegistrar()) {
          <button pButton type="button" class="dc-btn" (click)="abrirRegistro()"><span class="p-button-label">Registrar devolución</span></button>
        }
      </header>
      <div class="dc-estado">
        <app-metric-strip [items]="cifras()" density="compact" ariaLabel="Devoluciones pendientes" />
        @if (leido(); as l) { <app-freshness-pill measures="fetch" [since]="l" [staleAfterSec]="90" /> }
      </div>
      @if (aviso(); as a) { <p class="dc-aviso" role="status"><i class="pi pi-check" aria-hidden="true"></i> {{ a }}</p> }
      @if (datos() && error(); as e) { <p class="dc-aviso" role="alert"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ e }}</p> }

      <app-load-state [loading]="!datos() && !error()" [error]="datos() ? null : error()" [isEmpty]="!datos()?.open?.length" [skeletonRows]="4"
                      errorTitle="No se pudieron cargar las devoluciones" emptyIcon="pi-check-circle" emptyTitle="Nada pendiente" (retry)="cargar()">
        @for (g of grupos(); track g.titulo) {
          <section class="dc-sec" [attr.aria-label]="g.titulo">
            <h2 class="dc-h2">{{ g.titulo }}</h2>
            <ul class="dc-list">
              @for (r of g.filas; track r.id) {
                <li><button type="button" class="dc-fila" (click)="abrir(r.id)" [attr.aria-label]="r.code + ', ' + siguiente(r)">
                  <span class="dc-txt"><b>{{ r.customer_name ?? 'Cliente sin nombre' }}</b>
                    <span class="dc-mut">{{ r.code }} · {{ r.order_code }} · ticket {{ r.ticket_folio }} · {{ r.branch | sucursal }}</span>
                    <span>{{ siguiente(r) }} <span class="dc-mut">· {{ r.requested_by }}, {{ hora(r.requested_at) }}</span></span></span>
                  <span class="dc-num">{{ dinero(r.amount) }} <i class="pi pi-angle-right" aria-hidden="true"></i></span>
                </button></li>
              }
            </ul>
          </section>
        }
      </app-load-state>

      @if (datos()?.ended?.length) {
        <section class="dc-sec">
          <button type="button" class="dc-link" (click)="verTerminadas.set(!verTerminadas())" [attr.aria-expanded]="verTerminadas()">
            {{ verTerminadas() ? 'Ocultar' : 'Ver' }} terminadas de {{ datos()!.days }} días ({{ datos()!.ended.length }}{{ datos()!.truncated ? ' más recientes' : '' }})</button>
          @if (sinNota(); as n) { <p class="dc-mal" role="alert">{{ n === 1 ? 'Una devolución cerrada ya no tiene' : n + ' devoluciones cerradas ya no tienen' }} su nota en Kepler</p> }
          @if (verTerminadas() || sinNota()) {
            <ul class="dc-list">
              @for (r of terminadas(); track r.id) {
                <li><button type="button" class="dc-fila" (click)="abrir(r.id)">
                  <span class="dc-txt"><b>{{ r.customer_name ?? 'Cliente sin nombre' }}</b>
                    <span class="dc-mut">{{ r.code }} · {{ r.order_code }} · ticket {{ r.ticket_folio }}</span>
                    <span>{{ estado(r.status) }}@if (r.note_missing) { <span class="dc-mal"> · sin nota en Kepler</span> }</span></span>
                  <span class="dc-num">{{ dinero(r.amount) }} <i class="pi pi-angle-right" aria-hidden="true"></i></span>
                </button></li>
              }
            </ul>
          }
        </section>
      }

      <p-dialog [visible]="registrando()" (visibleChange)="registrando.set($event)" [modal]="true" [style]="{ width: '44rem' }" [breakpoints]="{ '44rem': '100vw' }" header="Registrar devolución">
        @if (registrando()) { <app-devolucion-registrar (registrada)="trasCambio($event)" /> }
      </p-dialog>
      <p-dialog [visible]="!!viendo()" (visibleChange)="$event || abierta.set(null)" [modal]="true" [style]="{ width: '36rem' }" [breakpoints]="{ '36rem': '100vw' }" [header]="viendo() ? viendo()!.code + ' · ' + estado(viendo()!.status) : ''">
        @if (viendo(); as r) {
          <app-devolucion-detalle [devolucion]="r" [puedeRegistrar]="puedeRegistrar()" [puedeAutorizar]="puedeAutorizar()" (cambio)="trasCambio($event)" />
        }
      </p-dialog>
    </main>
  `,
  styles: [`
    :host { display: block; }
    .dc { max-width: 56rem; margin: 0 auto; padding: var(--sp-3) var(--sp-3) calc(var(--sp-12) + env(safe-area-inset-bottom)); display: flex; flex-direction: column; gap: var(--sp-4); color: var(--text-main); }
    .dc p { margin: 0; }
    .dc-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--sp-2); }
    .dc-title { margin: 0; font-size: var(--fs-h2); font-weight: var(--fw-bold, 700); }
    .dc-btn { min-height: 44px; }
    .dc-estado, .dc-sec { display: flex; flex-direction: column; gap: var(--sp-2); }
    .dc-sec + .dc-sec { margin-top: var(--sp-4); }
    .dc-aviso { display: flex; gap: var(--sp-2); padding: var(--sp-2) var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md); }
    .dc-h2 { margin: 0; font-size: var(--fs-body); font-weight: var(--fw-bold, 700); }
    .dc-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-1); }
    .dc-fila { width: 100%; min-height: 44px; display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3); padding: var(--sp-2) var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md); background: var(--card-bg); color: inherit; cursor: pointer; text-align: left; font-size: var(--fs-body); }
    .dc-fila:hover { background: var(--overlay-hover); }
    .dc-fila:focus-visible, .dc-link:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; }
    .dc-txt { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .dc-mut { color: var(--text-muted); font-size: var(--fs-sm); }
    .dc-mal { color: var(--bad-fg); }
    .dc-num { font-variant-numeric: tabular-nums; white-space: nowrap; }
    .dc-link { min-height: 44px; padding: 0; background: none; border: 0; color: var(--text-muted); text-decoration: underline; cursor: pointer; font-size: var(--fs-sm); align-self: flex-start; }
  `],
})
export class AlmacenDevolucionesClientesComponent {
  private readonly api = inject(DevolucionesClientesService);
  private readonly perms = inject(PermissionsService);
  private readonly hoy = todayMx();

  // `hasExplicit` y no `has`: el servidor no le da paso libre al administrador, y un botón que va a rebotar no se pinta.
  readonly puedeRegistrar = computed(() => this.perms.hasExplicit(Permission.PREVENTA_DEVOLUCION_REGISTRAR));
  readonly puedeAutorizar = computed(() => this.perms.hasExplicit(Permission.PREVENTA_DEVOLUCION_AUTORIZAR));
  readonly dinero = dinero;
  readonly estado = estado;
  readonly siguiente = siguiente;

  readonly datos = signal<PresaleReturnsResponse | null>(null);
  readonly error = signal<string | null>(null);
  readonly leido = signal<Date | null>(null);
  readonly aviso = signal<string | null>(null);
  readonly verTerminadas = signal(false);
  readonly registrando = signal(false);
  readonly abierta = signal<string | null>(null);
  private turno = 0;

  readonly viendo = computed<PresaleReturn | null>(() => {
    const d = this.datos();
    const id = this.abierta();
    return (id && d && [...d.open, ...d.ended].find((r) => r.id === id)) || null;
  });
  readonly grupos = computed(() => {
    const o = this.datos()?.open ?? [];
    return [
      { titulo: 'Por autorizar', filas: o.filter((r) => r.status === 'solicitada') },
      { titulo: 'Por cerrar', filas: o.filter((r) => r.status === 'autorizada') },
    ].filter((g) => g.filas.length);
  });
  readonly sinNota = computed(() => (this.datos()?.ended ?? []).filter((r) => r.note_missing).length);
  readonly terminadas = computed(() => {
    const e = this.datos()?.ended ?? [];
    return this.verTerminadas() ? e : e.filter((r) => r.note_missing);
  });
  readonly cifras = computed<MetricStripItem[]>(() => {
    const d = this.datos();
    // Mientras no llega, la cifra no se pinta como cero.
    const n = (s: string): Pick<MetricStripItem, 'value' | 'format'> => (d ? { value: d.open.filter((r) => r.status === s).length, format: 'number' } : { value: '—', format: 'text' });
    return [{ label: 'Por autorizar', ...n('solicitada') }, { label: 'Por cerrar', ...n('autorizada') }];
  });

  constructor() {
    this.cargar();
    encuestarVisible(CADA_MS, () => this.cargar());
  }

  hora(iso: string): string { return cuando(iso, this.hoy); }

  cargar(alLlegar?: () => void): void {
    const mio = ++this.turno;
    if (!this.datos()) this.error.set(null);
    this.api.lista().subscribe({
      next: (d) => {
        // Una respuesta vieja no pisa a la nueva.
        if (mio !== this.turno) return;
        this.datos.set(d);
        this.error.set(null);
        this.leido.set(new Date());
        alLlegar?.();
      },
      error: (e) => { if (mio === this.turno) this.error.set(motivoHttp(e, 'cargar las devoluciones')); },
    });
  }

  abrirRegistro(): void {
    this.aviso.set(null);
    this.registrando.set(true);
  }

  abrir(id: string): void {
    this.aviso.set(null);
    this.abierta.set(id);
  }

  /** Lo registrado o autorizado se queda abierto en su siguiente paso; lo terminado cierra la ventana y deja el aviso. */
  trasCambio(r: PresaleReturnOk): void {
    const sigue = r.status === 'solicitada' || r.status === 'autorizada';
    this.registrando.set(false);
    this.aviso.set(`${r.code}: ${estado(r.status).toLowerCase()}`);
    if (!sigue) this.abierta.set(null);
    this.cargar(() => { if (sigue) this.abierta.set(r.id); });
  }
}
