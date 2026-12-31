import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { Permission } from '../../../core/constants/permissions';
import { irConservandoPanel } from '../../../core/panel/ir-conservando-panel';
import { PermissionsService } from '../../../core/services/permissions.service';
import { TicketsService } from '../../comercial/tickets.service';
import { imprimirTicketVenta } from '../../comercial/ticket-venta';
import { PresaleReviewService } from '../presale-review.service';
import { motivoHttp } from '../shared/http-motivo';

type Estado =
  | { tipo: 'por_pedir' }
  | { tipo: 'buscando' }
  | { tipo: 'error'; texto: string }
  | { tipo: 'sin_ticket'; cliente: string | null; revisado: boolean; pedido: string }
  | { tipo: 'listo'; cliente: string | null; ticket: string };

/**
 * `[MCP.57]` El ticket de Kepler de un pedido, para **reimprimirlo** en el rollo de 80 mm (David, 2026-12-15: «cuando
 * escaneen el QR que puedan reimprimir el ticket»). Con `folio` (PD-…) pregunta cuál es su ticket, de cualquier día y
 * aunque ya se haya entregado; con `ticket` (ya se sabe) no pregunta.
 *
 * No maqueta nada: el papel es el mismo de Comercial › Tickets de venta (`imprimirTicketVenta`, TK.5). Quien lo aloja
 * revisa la clave `COMMERCIAL_TICKETS_VER`: sin ella el servidor contestaría 403.
 */
@Component({
  selector: 'app-ticket-del-pedido',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (estado(); as e) {
      <div class="tp" role="status">
        @switch (e.tipo) {
          @case ('por_pedir') {
            <button type="button" class="tp-btn" data-tecla="Alt+R" aria-keyshortcuts="Alt+R" (click)="buscar(true)"><i class="pi pi-print" aria-hidden="true"></i> Reimprimir ticket</button>
          }
          @case ('buscando') { <span><i class="pi pi-spin pi-spinner" aria-hidden="true"></i> Buscando el ticket de {{ folio() }}…</span> }
          @case ('error') {
            <span class="tp-mal"><i class="pi pi-times" aria-hidden="true"></i> {{ e.texto }}</span>
            <button type="button" class="tp-btn" (click)="buscar(true)">Volver a buscar</button>
          }
          @case ('sin_ticket') {
            <span><b>{{ folio() }}</b>{{ e.cliente ? ' · ' + e.cliente : '' }}. {{ e.revisado ? 'Ya se revisó, pero no tiene ticket de Kepler ligado.' : 'Todavía no se revisa ni se cobra.' }}</span>
            <!-- [MCP.69] Revisado y sin ticket: quien cobra lo abre desde aquí, aunque ya no salga en la lista. -->
            @if (e.revisado && puedeCobrar()) { <button type="button" class="tp-btn" (click)="cobrar.emit(e.pedido)">Abrir para cobrarlo en Kepler</button> }
          }
          @case ('listo') {
            @if (folio()) { <span><b>{{ folio() }}</b>{{ e.cliente ? ' · ' + e.cliente : '' }} · ticket <span class="tp-mono">{{ e.ticket }}</span></span> }
            @if (puedeImprimir()) {
            <button #btn type="button" class="tp-btn" data-tecla="Alt+R" aria-keyshortcuts="Alt+R" [disabled]="imprimiendo()" (click)="reimprimir(e.ticket)">
              <i class="pi" [class.pi-print]="!imprimiendo()" [class.pi-spin]="imprimiendo()" [class.pi-spinner]="imprimiendo()" aria-hidden="true"></i> Reimprimir ticket
            </button>
            } @else if (tienePestanaReimprimir) {
              <button type="button" class="tp-btn" (click)="irAReimprimir()"><i class="pi pi-receipt" aria-hidden="true"></i> Ir a Reimprimir ticket</button>
            } @else { <span>Ya está cobrado. Tu usuario no puede reimprimirlo desde aquí: hazlo en Kepler.</span> }
            @if (aviso(); as a) { <span class="tp-mal"><i class="pi pi-times" aria-hidden="true"></i> {{ a }}</span> }
          }
        }
      </div>
    }
  `,
  styles: [`
    :host { display: block; }
    .tp { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2) var(--sp-3); font-size: var(--fs-body); color: var(--text-main); }
    .tp-mono { font-family: var(--font-mono); font-variant-numeric: tabular-nums; font-weight: 700; }
    .tp-mal { color: var(--bad-fg); font-weight: 700; }
    .tp-btn { display: inline-flex; align-items: center; justify-content: center; gap: var(--sp-2); min-height: 3.25rem; padding: 0 var(--sp-4);
      border-radius: var(--r-lg); border: 2px solid var(--border-color); background: var(--card-bg); color: var(--text-main);
      font-size: var(--fs-body); font-weight: 700; cursor: pointer; }
    .tp-btn:focus-visible { outline: 3px solid var(--focus-ring); outline-offset: 2px; }
    .tp-btn:disabled { cursor: not-allowed; opacity: .6; }
    .tp-btn[data-tecla]::after { content: attr(data-tecla); padding: 0 var(--sp-2); border: 1px solid currentColor; border-radius: var(--r-md);
      font-family: var(--font-mono); font-size: var(--fs-sm); font-weight: 600; }
    @media (pointer: coarse) { .tp-btn[data-tecla]::after { content: none; } }
  `],
})
export class TicketDelPedidoComponent {
  private readonly pedidos = inject(PresaleReviewService);
  private readonly tickets = inject(TicketsService);
  private readonly destroyRef = inject(DestroyRef);

  /** El pedido (`PD-…`) del que se busca el ticket. */
  readonly folio = input<string | null>(null);
  /** El ticket de Kepler si ya se sabe (`01UD1004-0004013`). */
  readonly ticket = input<string | null>(null);
  /** Al encontrarlo, el foco pasa al botón: se escanea y con Enter se imprime. */
  readonly enfocar = input(false);

  /** No preguntar al abrir: con «Reimprimir» se busca y se imprime de una vez. */
  readonly aPeticion = input(false);

  /** `[MCP.69]` Quien cobra en Kepler puede abrir el pedido revisado que no tiene ticket. */
  readonly puedeCobrar = input(false);
  /** `[MCP.69]` La cajera que cobra puede no tener la clave de Tickets de venta: se le dice, no se le ofrece un 403. */
  readonly puedeImprimir = input(true);
  /** `[MCP.94]` Sin esa clave, la caja lo saca en su pestaña «Reimprimir ticket». */
  readonly tienePestanaReimprimir = inject(PermissionsService).has(Permission.PREVENTA_GUIAS_GESTIONAR);
  private readonly router = inject(Router);
  irAReimprimir(): void { void irConservandoPanel(this.router, '/almacen/pedidos/tickets'); }

  /** El `order_id` del pedido por cobrar. */
  readonly cobrar = output<string>();

  readonly estado = signal<Estado | null>(null);
  readonly imprimiendo = signal(false);
  readonly aviso = signal<string | null>(null);
  private readonly btn = viewChild<ElementRef<HTMLButtonElement>>('btn');
  /** La respuesta de un folio que ya no es el que se ve se descarta. */
  private turno = 0;

  constructor() {
    effect(() => { this.folio(); this.ticket(); untracked(() => this.buscar()); });
    effect(() => { const b = this.btn(); if (b && this.enfocar()) b.nativeElement.focus(); });
  }

  buscar(pedido = false): void {
    const turno = ++this.turno;
    this.aviso.set(null);
    this.imprimiendo.set(false);
    const t = this.ticket();
    if (t) { this.estado.set({ tipo: 'listo', cliente: null, ticket: t }); return; }
    const folio = this.folio();
    if (!folio) { this.estado.set(null); return; }
    if (this.aPeticion() && !pedido) { this.estado.set({ tipo: 'por_pedir' }); return; }
    this.estado.set({ tipo: 'buscando' });
    this.pedidos.ticketOf(folio).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        if (turno !== this.turno) return;
        this.estado.set(r.ticket ? { tipo: 'listo', cliente: r.customer_name, ticket: r.ticket } : { tipo: 'sin_ticket', cliente: r.customer_name, revisado: r.reviewed, pedido: r.order_id });
        if (r.ticket && this.aPeticion()) this.reimprimir(r.ticket);
      },
      error: (e: { status?: number }) => {
        if (turno !== this.turno) return;
        this.estado.set({ tipo: 'error', texto: e?.status === 404 ? `No encontré ${folio} en tu sucursal.` : motivoHttp(e, 'No se pudo buscar el ticket. Revisa la conexión.') });
      },
    });
  }

  reimprimir(ticket: string): void {
    if (this.imprimiendo()) return;
    const turno = this.turno;
    this.imprimiendo.set(true);
    this.aviso.set(null);
    this.tickets.detalle(ticket).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => {
        if (turno !== this.turno) return;
        this.imprimiendo.set(false);
        if (!imprimirTicketVenta(d)) this.aviso.set('El navegador no dejó imprimir. Permite la impresión para este sitio.');
      },
      error: (e: { status?: number }) => {
        if (turno !== this.turno) return;
        this.imprimiendo.set(false);
        this.aviso.set(e?.status === 404
          ? `Todavía no puedo leer el ticket ${ticket}. Si lo acabas de cobrar, espera un minuto y vuelve a intentar.`
          : motivoHttp(e, 'No se pudo traer el ticket. Revisa la conexión.'));
      },
    });
  }
}
