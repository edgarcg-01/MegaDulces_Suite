import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { ConfirmationService } from 'primeng/api';
import type { PresaleKeplerCustomerRecord, PresaleKeplerPaymentMethod, PresaleKeplerTicketPreview } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { irConservandoPanel } from '../../../core/panel/ir-conservando-panel';
import { TicketDelPedidoComponent } from './ticket-del-pedido.component';
import { ticketDeLoCobrado } from './ticket-de-lo-cobrado';
import { imprimirTicketDelCobro } from './ticket-cobro-b';
import { imprimirPapelExtra, type PapelExtra, type TicketVenta } from '../../comercial/ticket-venta';
import { todayMx } from '../../../core/utils/mx-date';
import { AlmacenPreventaService } from '../almacen-preventa.service';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { NgTemplateOutlet } from '@angular/common';
import { cantidadDe, errorDeCobro, errorDeVistaPrevia, firmaDePesos, pesoDe, pesosDe, resultadoDe, vistaDe, type ResultadoCobro } from './cobrar-kepler.logica';

const pesos = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const dia = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short' });

/**
 * `[MCP.40.3.1]` + `[MCP.40.3.3]` — **Cobrar en Kepler**, dentro de un pedido ya revisado en `/almacen/pedidos/revision`
 * (anexo TK de MCP, ADR-132; los doce pasos de diseño están en el anexo, §6b).
 *
 * Para quién: la cajera de la ruta vecinal con la clave `PREVENTA_COBRAR_EN_KEPLER`. La pregunta que contesta, en una
 * frase: «¿puedo cobrar este pedido en Kepler ahora?».
 *
 * Qué ve, en orden: (1) el veredicto —ya cobrado con su folio, listo, o no se puede con TODOS los motivos—; (2) si está
 * listo, la caja y su apertura, los renglones con su importe y el total con impuestos; (3) UN botón, con el total. Cobrar
 * escribe en el ERP y no se deshace desde aquí: pide confirmación y el botón se apaga en el primer toque.
 *
 * Lo que no ve: la póliza, la cuenta de ventas ni el interruptor (si algo de eso frena, llega como motivo en palabras).
 *
 * `[MCP.40.3.1b]` El granel (kg suelto) se pesa: cada renglón a granel pide su peso real, el servidor recalcula el importe
 * con el precio por kg del pedido y sólo entonces se ofrece cobrar. Si se cambia un peso ya calculado, el botón de cobrar se
 * quita hasta volver a calcular: nunca se cobra un total que no corresponde a lo tecleado.
 *
 * Lo que este panel todavía no hace, y por eso lo dice: el cliente que pide factura fiscal (se cobra en Kepler, D4).
 */
@Component({
  selector: 'app-cobrar-kepler',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, ConfirmDialogModule, LoadStateComponent, FreshnessPillComponent, SucursalPipe, TicketDelPedidoComponent],
  providers: [ConfirmationService],
  template: `
    <p-confirmdialog key="cobrar-kepler" />
    <section class="ck" aria-labelledby="ck-h">
      <header class="ck-top">
        <h2 class="ck-h" id="ck-h">Cobrar en Kepler</h2>
        @if (preguntadoEn()) {
          <app-freshness-pill measures="fetch" [since]="preguntadoEn()" [staleAfterSec]="120"></app-freshness-pill>
        }
      </header>

      <p class="ck-oculto" role="status" aria-live="polite">{{ anuncio() }}</p>

      @if (resultado(); as r) {
        <div #res tabindex="-1" class="ck-veredicto" [class.ck-ok]="r.tono === 'ok'" [class.ck-mal]="r.tono === 'mal'">
          <b><i class="pi" [class.pi-check-circle]="r.tono === 'ok'" [class.pi-times-circle]="r.tono === 'mal'" aria-hidden="true"></i> {{ r.titulo }}</b>
          @if (r.datos.length) {
            <dl class="ck-datos">
              @for (d of r.datos; track d.etiqueta) { <div><dt>{{ d.etiqueta }}</dt><dd>{{ d.valor }}</dd></div> }
            </dl>
          }
          @if (r.motivos.length) {
            <ul class="ck-motivos">@for (m of r.motivos; track m) { <li>{{ m }}</li> }</ul>
          }
        </div>
        <!-- [MCP.52] R2: el ticket sale solo al cobrar, con lo que se cobró. El botón es por si se atoró el papel. -->
        @if (papel(); as t) {
          <p class="ck-papel" [class.ck-papel-mal]="avisoPapel()">{{ avisoPapel() || 'El ticket de venta se mandó a imprimir.' }}</p>
          <button type="button" class="ck-btn" data-tecla="Alt+R" aria-keyshortcuts="Alt+R" [disabled]="reimprimiendo()" (click)="reimprimirPapel(t)"><i class="pi pi-print" aria-hidden="true"></i> Imprimir otra vez el ticket</button>
        } @else {
          @if (avisoPapel(); as a) { <p class="ck-papel ck-papel-mal">{{ a }}</p> }
          @if (puedeReimprimir && r.tono === 'ok' && folioCobrado(); as f) { <app-ticket-del-pedido [ticket]="f"></app-ticket-del-pedido> }
          @else if (r.tono === 'ok' && folioCobrado()) { <ng-container [ngTemplateOutlet]="sinReimpresion"></ng-container> }
        }
        @if (r.tono === 'mal') {
          <button type="button" class="ck-btn" (click)="preguntar()"><i class="pi pi-refresh" aria-hidden="true"></i> Volver a preguntar</button>
        }
      } @else {
        <app-load-state [loading]="cargando()" [error]="error()" [isEmpty]="false" [skeletonRows]="3"
                        errorTitle="No se pudo preguntar si se puede cobrar" (retry)="preguntar()">
          @if (previa(); as p) {
            @switch (vista()?.tipo) {
              @case ('cobrado') {
                <div class="ck-veredicto ck-ok">
                  <b><i class="pi pi-check-circle" aria-hidden="true"></i> Este pedido ya está cobrado en Kepler</b>
                  <dl class="ck-datos"><div><dt>Ticket</dt><dd>{{ p.linked_document }}</dd></div></dl>
                </div>
                @if (puedeReimprimir) { <app-ticket-del-pedido [ticket]="p.linked_document ?? null"></app-ticket-del-pedido> }
                @else { <ng-container [ngTemplateOutlet]="sinReimpresion"></ng-container> }
              }
              @case ('no_se_puede') {
                <div class="ck-veredicto ck-espera">
                  <b><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> Todavía no se puede cobrar en Kepler</b>
                  <ul class="ck-motivos">@for (m of motivos(); track m) { <li>{{ m }}</li> }</ul>
                </div>
                <!-- [MCP.70] D-70.2: el ticket de este pedido ya está en Kepler y falta ligarlo. Ligar no escribe en Kepler. -->
                @if (p.ticket_to_link; as folio) {
                  @if (errorCobro(); as e) {
                    <div class="ck-veredicto ck-mal" role="alert"><b><i class="pi pi-times-circle" aria-hidden="true"></i> {{ e }}</b></div>
                  }
                  <button type="button" class="ck-btn ck-btn-ok" [disabled]="cobrando() || cargando()" (click)="ligarLoDeKepler()">
                    @if (cobrando()) { <i class="pi pi-spin pi-spinner" aria-hidden="true"></i> Ligando }
                    @else { <i class="pi pi-link" aria-hidden="true"></i> Ligar el ticket {{ folio }} }
                  </button>
                } @else if (granel().length) {
                  <ng-container [ngTemplateOutlet]="pesos"></ng-container>
                } @else {
                  <button type="button" class="ck-btn" [disabled]="cargando()" (click)="preguntar()">
                    <i class="pi pi-refresh" aria-hidden="true"></i> Volver a preguntar
                  </button>
                }
              }
              @case ('listo') {
                <div class="ck-veredicto ck-listo">
                  <b>Listo para cobrar</b>
                  <span class="ck-total">{{ dinero(p.total_with_taxes) }} <small>con impuestos</small></span>
                  <span class="ck-caja">
                    {{ p.branch | sucursal }} · caja {{ p.register }}
                    @if (p.opening; as a) { · apertura {{ a.number }} del {{ fecha(a.opened_on) }} }
                  </span>
                </div>
                @if (granel().length) { <ng-container [ngTemplateOutlet]="pesos"></ng-container> }
                <ul class="ck-lineas" aria-label="Lo que se va a escribir en el ticket">
                  @for (l of p.lines; track l.sku + '|' + $index) {
                    <li>
                      <span class="ck-prod">{{ l.description || 'Sin descripción' }} <span class="ck-sku">SKU {{ l.sku }} · {{ cantidadDe(l) }}</span></span>
                      <span class="ck-imp">{{ dinero(l.amount_with_taxes) }} <small>con impuestos</small></span>
                    </li>
                  }
                </ul>
                <p class="ck-nota"><i class="pi pi-info-circle" aria-hidden="true"></i> Si el cliente pide factura fiscal, cóbralo en Kepler y no aquí.</p>
                <!-- [MCP.89] El cliente está dado de alta más de una vez: la cajera dice a cuál se carga. Nace sin elegir. -->
                @if (registros().length && !errorCobro() && !pesosCambiados()) {
                  <fieldset class="ck-medio ck-registro" aria-describedby="ck-registro-falta">
                    <legend>¿A qué registro se lo cargas?</legend>
                    <div class="ck-registro-ops">
                      @for (r of registros(); track r.code) {
                        <label class="ck-medio-op ck-registro-op" [class.on]="registro()?.code === r.code">
                          <input type="radio" name="ck-registro" [value]="r.code" [checked]="registro()?.code === r.code"
                                 [disabled]="cobrando()" (change)="elegido.set(r.code)" />
                          <span class="ck-registro-t">Clave {{ r.code }} · {{ r.name }}@if (r.from_order) { <small>El del pedido</small> }</span>
                          @if (datosDe(r); as d) { <span class="ck-registro-d">{{ d }}</span> }
                        </label>
                      }
                    </div>
                    <span class="ck-medio-falta" id="ck-registro-falta">@if (!registro()) { Elige el registro para poder cobrar }</span>
                  </fieldset>
                }
                <!-- [MCP.74] Con qué pagó: nace sin elegir (D-74.3) y sin elegir no se cobra. -->
                @if (!errorCobro() && !pesosCambiados()) {
                  <fieldset class="ck-medio" aria-describedby="ck-medio-falta">
                    <legend>¿Con qué pagó?</legend>
                    <div class="ck-medio-ops">
                      @for (m of medios; track m.valor) {
                        <label class="ck-medio-op" [class.on]="medio() === m.valor">
                          <input type="radio" name="ck-medio" [value]="m.valor" [checked]="medio() === m.valor"
                                 [disabled]="cobrando()" (change)="medio.set(m.valor)" />
                          <i class="pi" [class]="m.icono" aria-hidden="true"></i> {{ m.etiqueta }}
                        </label>
                      }
                    </div>
                    <span class="ck-medio-falta" id="ck-medio-falta">@if (!medio()) { Elige con qué pagó para poder cobrar }</span>
                  </fieldset>
                }
                @if (errorCobro(); as e) {
                  <div class="ck-veredicto ck-mal" role="alert"><b><i class="pi pi-times-circle" aria-hidden="true"></i> {{ e }}</b></div>
                  <button type="button" class="ck-btn" (click)="preguntar()"><i class="pi pi-refresh" aria-hidden="true"></i> Volver a preguntar</button>
                } @else if (!pesosCambiados()) {
                  <button type="button" class="ck-btn ck-btn-ok" data-tecla="F4" aria-keyshortcuts="F4" [disabled]="cobrando() || !medio() || faltaRegistro()" (click)="pedirConfirmacion(p)">
                    @if (cobrando()) { <i class="pi pi-spin pi-spinner" aria-hidden="true"></i> Escribiendo en Kepler }
                    @else { Cobrar en Kepler · {{ dinero(p.total_with_taxes) }} }
                  </button>
                }
              }
            }
          }
        </app-load-state>
      }

      <!-- [MCP.94] Sin la clave de Tickets de venta se va a la pestaña de la caja. [MCP.69] Sin ninguna de las dos, se dice. -->
      <ng-template #sinReimpresion>
        @if (tienePestanaReimprimir) {
          <button type="button" class="ck-btn" (click)="irAReimprimir()"><i class="pi pi-receipt" aria-hidden="true"></i> Ir a Reimprimir ticket</button>
        } @else {
        <p class="ck-nota"><i class="pi pi-info-circle" aria-hidden="true"></i> Si hace falta otro ticket, reimprímelo en Kepler: tu usuario no puede reimprimirlo desde aquí.</p>
        }
      </ng-template>

      <!-- [MCP.40.3.1b] El peso real de cada renglón a granel. El importe lo calcula el servidor, no la pantalla. -->
      <ng-template #pesos>
        <form class="ck-pesos" (submit)="$event.preventDefault(); calcular()">
          <b class="ck-pesos-t"><i class="pi pi-info-circle" aria-hidden="true"></i> Pesa lo que va suelto y escribe el peso real</b>
          @for (l of granel(); track l.line_id) {
            <div class="ck-peso">
              <label [attr.for]="'ck-kg-' + $index">{{ l.description || 'Sin descripción' }} <span class="ck-sku">SKU {{ l.sku }} · el pedido dice {{ pedidoKg(l) }} kg</span></label>
              <span class="ck-peso-in">
                <input [id]="'ck-kg-' + $index" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="done"
                       [value]="capturas()[l.line_id!] ?? ''" (input)="capturar(l.line_id!, $any($event.target).value)"
                       [attr.aria-invalid]="pesoMal(l.line_id!) ? 'true' : null" [attr.aria-describedby]="'ck-kg-a-' + $index" />
                <span aria-hidden="true">kg</span>
              </span>
              <span class="ck-peso-a" [id]="'ck-kg-a-' + $index">
                @if (pesoMal(l.line_id!)) { <i class="pi pi-exclamation-circle" aria-hidden="true"></i> Escríbelo con punto, como 20.86 }
              </span>
            </div>
          }
          @if (pesosCambiados() || vista()?.tipo !== 'listo') {
            <button type="submit" class="ck-btn ck-btn-ok" data-tecla="F4" aria-keyshortcuts="F4" [disabled]="!pesosListos() || cargando()">Calcular con este peso</button>
          }
        </form>
      </ng-template>
    </section>
  `,
  styles: [`
    :host { display: block; }
    .ck { display: flex; flex-direction: column; gap: var(--sp-3); padding: var(--sp-4); margin-bottom: var(--sp-3);
      border: 1px solid var(--border-color); border-radius: var(--r-xl); background: var(--card-bg); }
    /* Lo que va dentro del estado de carga no hereda la separación de la tarjeta: se la damos aquí. */
    app-load-state { display: flex; flex-direction: column; gap: var(--sp-3); }
    .ck-top { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3); }
    .ck-h { margin: 0; font-size: var(--fs-body); font-weight: 700; color: var(--text-main); }
    .ck-oculto { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    .ck-veredicto { display: flex; flex-direction: column; gap: var(--sp-2); padding: var(--sp-3) var(--sp-4); border-radius: var(--r-lg);
      border: 1px solid var(--border-color); font-size: var(--fs-body); color: var(--text-main); }
    .ck-veredicto b { font-size: var(--fs-lg); font-weight: 700; }
    .ck-veredicto:focus-visible { outline: 3px solid var(--focus-ring); outline-offset: 2px; }
    /* «Listo» no lleva caja propia: una tarjeta dentro de otra hacía con bordes el trabajo del espacio. */
    .ck-listo { border: 0; padding: 0; }
    .ck-ok { background: var(--ok-soft-bg); color: var(--ok-soft-fg); border-color: transparent; }
    .ck-mal { color: var(--bad-fg); border-color: var(--bad-border); }
    .ck-espera { color: var(--warn-soft-fg); }
    .ck-espera .ck-motivos { color: var(--text-main); }
    .ck-total { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 var(--sp-2); font-variant-numeric: tabular-nums; font-size: var(--fs-display); font-weight: 800; line-height: 1.1; }
    .ck-total small { font-size: var(--fs-body); font-weight: 400; color: var(--text-muted); white-space: nowrap; }
    .ck-caja { color: var(--text-muted); }
    .ck-datos { margin: 0; display: flex; flex-direction: column; gap: var(--sp-1); }
    .ck-datos div { display: flex; justify-content: space-between; gap: var(--sp-3); }
    .ck-datos dt { font-weight: 400; }
    .ck-datos dd { margin: 0; font-family: var(--font-mono); font-variant-numeric: tabular-nums; font-weight: 700; user-select: all; }
    .ck-motivos { margin: 0; padding-left: var(--sp-5); display: flex; flex-direction: column; gap: var(--sp-1); }
    .ck-lineas { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
    .ck-lineas li { display: flex; justify-content: space-between; align-items: baseline; gap: var(--sp-3); padding: var(--sp-2) 0;
      border-bottom: 1px solid var(--border-color); font-size: var(--fs-body); color: var(--text-main); }
    .ck-imp { font-variant-numeric: tabular-nums; white-space: nowrap; font-weight: 600; text-align: right; }
    .ck-imp small { display: block; font-weight: 400; color: var(--text-muted); font-size: var(--fs-sm); }
    .ck-prod { font-weight: 600; }
    .ck-sku { display: block; color: var(--text-muted); font-size: var(--fs-sm); font-weight: 400; }
    .ck-papel { margin: 0; font-size: var(--fs-body); color: var(--text-main); }
    .ck-papel-mal { color: var(--bad-fg); font-weight: 700; }
    .ck-nota { margin: 0; display: flex; gap: var(--sp-2); align-items: baseline; color: var(--text-muted); font-size: var(--fs-body); }
    .ck-pesos { display: flex; flex-direction: column; gap: var(--sp-3); padding: var(--sp-3) var(--sp-4); border-radius: var(--r-lg);
      border: 1px solid var(--border-color); }
    .ck-pesos-t { font-size: var(--fs-lg); font-weight: 700; color: var(--text-main); }
    .ck-peso { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--sp-1) var(--sp-3); align-items: center; }
    .ck-peso label { font-weight: 600; color: var(--text-main); font-size: var(--fs-body); }
    .ck-peso-in { display: flex; align-items: center; gap: var(--sp-2); font-weight: 700; color: var(--text-muted); }
    .ck-peso-in input { width: 8rem; min-height: 3.5rem; padding: 0 var(--sp-3); border-radius: var(--r-lg); border: 2px solid var(--border-color);
      background: var(--card-bg); color: var(--text-main); font-family: var(--font-mono); font-variant-numeric: tabular-nums;
      font-size: var(--fs-lg); font-weight: 700; text-align: right; }
    .ck-peso-in input:focus-visible { outline: 3px solid var(--focus-ring); outline-offset: 2px; }
    .ck-peso-in input[aria-invalid='true'] { border-color: var(--bad-border); }
    .ck-peso-a { grid-column: 1 / -1; min-height: 1.25rem; color: var(--bad-fg); font-weight: 700; font-size: var(--fs-sm); }
    /* [MCP.74] Con qué pagó: radios nativos (el grupo entra al tabulador aunque no haya ninguno elegido). */
    .ck-medio { margin: 0; padding: 0; border: 0; min-width: 0; display: flex; flex-direction: column; gap: var(--sp-2); }
    .ck-medio legend { padding: 0; margin-bottom: var(--sp-2); font-size: var(--fs-lg); font-weight: 700; color: var(--text-main); }
    .ck-medio-ops { display: grid; grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr)); gap: var(--sp-2); }
    .ck-medio-op { position: relative; display: flex; align-items: center; justify-content: center; gap: var(--sp-2); min-height: 3.5rem;
      padding: 0 var(--sp-3); border-radius: var(--r-lg); border: 2px solid var(--border-color); background: var(--card-bg);
      color: var(--text-main); font-size: var(--fs-body); font-weight: 600; text-align: center; cursor: pointer; }
    .ck-medio-op input { position: absolute; opacity: 0; inset: 0; margin: 0; cursor: pointer; }
    .ck-medio-op:has(input:focus-visible) { outline: 3px solid var(--focus-ring); outline-offset: 2px; }
    .ck-medio-op.on { border-color: var(--text-main); background: var(--overlay-selected); font-weight: 700; }
    .ck-medio-op:has(input:disabled) { cursor: not-allowed; opacity: .6; }
    /* [MCP.89] Cada registro es un renglón con lo que lo distingue: el nombre es casi siempre el mismo. */
    .ck-registro-ops { display: flex; flex-direction: column; gap: var(--sp-2); }
    .ck-registro-op { flex-direction: column; align-items: flex-start; gap: var(--sp-1); padding: var(--sp-3); text-align: left; }
    .ck-registro-t { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 var(--sp-2); overflow-wrap: anywhere; }
    .ck-registro-t small, .ck-registro-d { font-size: var(--fs-sm); font-weight: 400; color: var(--text-muted); overflow-wrap: anywhere; }
    @media (forced-colors: active) { .ck-medio-op.on { outline: 2px solid Highlight; outline-offset: -2px; } }
    .ck-medio-falta { min-height: 1.25rem; color: var(--text-muted); font-size: var(--fs-sm); }
    .ck-btn { display: flex; align-items: center; justify-content: center; gap: var(--sp-2); min-height: 3.5rem; width: 100%;
      padding: 0 var(--sp-4); border-radius: var(--r-lg); border: 2px solid var(--border-color); background: var(--card-bg);
      color: var(--text-main); font-size: var(--fs-lg); font-weight: 700; cursor: pointer; }
    .ck-btn:focus-visible { outline: 3px solid var(--focus-ring); outline-offset: 2px; }
    .ck-btn[data-tecla]::after { content: attr(data-tecla); padding: 0 var(--sp-2); border: 1px solid currentColor; border-radius: var(--r-md);
      font-family: var(--font-mono); font-size: var(--fs-sm); font-weight: 600; white-space: nowrap; }
    @media (pointer: coarse) { .ck-btn[data-tecla]::after { content: none; } }
    app-ticket-del-pedido { display: block; }
    .ck-btn:disabled { cursor: not-allowed; opacity: .6; }
    /* El botón que escribe va en el color de acción, el mismo de «Sí, cobrar»: el verde ya dice «revisado» justo arriba. */
    .ck-btn-ok { background: var(--action); border-color: var(--action); color: var(--action-ink); }
    .ck-btn-ok:hover:not(:disabled) { background: var(--action-hover); border-color: var(--action-hover); }
  `],
})
export class CobrarKeplerComponent {
  private readonly api = inject(AlmacenPreventaService);
  private readonly confirm = inject(ConfirmationService);
  private readonly destroyRef = inject(DestroyRef);

  /** El pedido ya revisado. Al cambiar de pedido se vuelve a preguntar. */
  readonly orderId = input.required<string>();
  /** El nombre del cliente, para que la confirmación diga a quién se le cobra (el folio solo no se reconoce). */
  readonly cliente = input<string>('');
  /** Se escribió (o se ligó) el ticket: la pantalla que lo aloja refresca su lista. */
  readonly cobrado = output<string>();
  /**
   * `[MCP.77.4]` La etiqueta del pedido recién revisado, para que salga en el MISMO envío que el ticket (un solo diálogo).
   * Al empezar el cobro se toma (`etiquetaTomada`) y desde ahí sale exactamente una vez: detrás del ticket si el ticket
   * sale, o sola si no (falló el cobro, ya estaba en Kepler, el total no cuadra). Nunca se pierde ni se repite.
   */
  readonly etiqueta = input<PapelExtra | null>(null);
  readonly etiquetaTomada = output<void>();
  /** `[MCP.57]` Reimprimir el ticket pide la clave de Tickets de venta: sin ella no se ofrece. */
  readonly puedeReimprimir = inject(PermissionsService).has(Permission.COMMERCIAL_TICKETS_VER);
  /** `[MCP.94]` La caja de la ruta tiene su pestaña «Reimprimir ticket», con la clave de Guías y Revisión. */
  readonly tienePestanaReimprimir = inject(PermissionsService).has(Permission.PREVENTA_GUIAS_GESTIONAR);
  private readonly router = inject(Router);
  irAReimprimir(): void { void irConservandoPanel(this.router, '/almacen/pedidos/tickets'); }
  /** El ticket que se acaba de escribir. */
  readonly folioCobrado = signal<string | null>(null);
  /** `[MCP.52]` R2: el papel de lo que se acaba de cobrar. null = no se armó (`avisoPapel` dice por qué, si hace falta). */
  readonly papel = signal<TicketVenta | null>(null);
  readonly avisoPapel = signal<string | null>(null);
  /** `[MCP.69]` Un toque = un papel: el botón se apaga un momento. */
  readonly reimprimiendo = signal(false);
  private cerrado = false;

  readonly previa = signal<PresaleKeplerTicketPreview | null>(null);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly preguntadoEn = signal<Date | null>(null);
  readonly cobrando = signal(false);
  readonly errorCobro = signal<string | null>(null);
  readonly resultado = signal<ResultadoCobro | null>(null);
  readonly anuncio = signal('');

  readonly vista = computed(() => { const p = this.previa(); return p ? vistaDe(p) : null; });
  readonly motivos = computed(() => { const v = this.vista(); return v?.tipo === 'no_se_puede' ? v.motivos : []; });

  /** `[MCP.40.3.1b]` Lo tecleado por renglón a granel, y la firma de los pesos con que el servidor calculó la vista previa. */
  readonly capturas = signal<Record<string, string>>({});
  readonly aplicados = signal('');
  readonly granel = computed(() => (this.previa()?.lines ?? []).filter((l) => l.needs_weight && l.line_id));
  private readonly pesos = computed(() => pesosDe(this.previa()?.lines ?? [], this.capturas()));
  readonly pesosListos = computed(() => this.pesos().completos);
  /** Lo tecleado ya no es lo que se calculó: el total en pantalla no corresponde, así que no se ofrece cobrar. */
  readonly pesosCambiados = computed(() => {
    const p = this.pesos();
    const firma = p.completos ? firmaDePesos(p.weights) : '';
    return this.granel().length > 0 && firma !== this.aplicados();
  });

  /**
   * `[MCP.74]` Con qué pagó el cliente: nace sin elegir (D-74.3) y cada pedido vuelve a empezar sin elegir. Las dos tarjetas
   * son las dos columnas de tarjeta del mostrador de Kepler; cuál es crédito y cuál débito espera confirmarse (D-74.1).
   */
  readonly medios: ReadonlyArray<{ valor: PresaleKeplerPaymentMethod; etiqueta: string; icono: string }> = [
    { valor: 'cash', etiqueta: 'Efectivo', icono: 'pi-money-bill' },
    { valor: 'credit_card', etiqueta: 'Tarjeta de crédito', icono: 'pi-credit-card' },
    { valor: 'debit_card', etiqueta: 'Tarjeta de débito', icono: 'pi-credit-card' },
    { valor: 'transfer', etiqueta: 'Transferencia', icono: 'pi-building-columns' },
  ];
  readonly medio = signal<PresaleKeplerPaymentMethod | null>(null);

  /** `[MCP.89]` Los registros del cliente en Kepler, sólo si hay más de uno. Nace sin elegir y cada pedido vuelve a empezar. */
  readonly registros = computed(() => { const r = this.previa()?.customer_records ?? []; return r.length > 1 ? r : []; });
  readonly elegido = signal<string | null>(null);
  readonly registro = computed(() => { const c = this.elegido(); return this.registros().find((r) => r.code === c) ?? null; });
  readonly faltaRegistro = computed(() => this.registros().length > 0 && !this.registro());

  readonly cantidadDe = cantidadDe;
  private readonly resEl = viewChild<ElementRef<HTMLElement>>('res');
  /** Cada pregunta lleva su número: la respuesta de un pedido que ya no está abierto se descarta. */
  private turno = 0;

  constructor() {
    // Otro pedido: lo tecleado era del anterior.
    effect(() => { this.orderId(); this.capturas.set({}); this.aplicados.set(''); this.medio.set(null); this.elegido.set(null); this.preguntar(); });
    this.destroyRef.onDestroy(() => { this.cerrado = true; });
    // Al terminar de cobrar el foco pasa al resultado: antes caía en el cuerpo de la página (medido, TK.UI.6).
    effect(() => { const el = this.resEl(); if (el && this.resultado()) el.nativeElement.focus(); });
  }

  /** Los kg que decía el pedido: con el peso ya aplicado vienen aparte; sin aplicar, son la cantidad. */
  pedidoKg(l: { quantity: number; ordered_quantity?: number | null }): number { return l.ordered_quantity ?? l.quantity; }
  capturar(lineId: string, texto: string): void { this.capturas.update((c) => ({ ...c, [lineId]: texto })); }
  /** Algo tecleado que todavía no es un peso. Vacío no es error: es «falta». */
  pesoMal(lineId: string): boolean { const t = (this.capturas()[lineId] ?? '').trim(); return t !== '' && pesoDe(t) == null; }
  calcular(): void { if (this.pesosListos() && !this.cargando()) this.preguntar(); }

  dinero(n: number | string | null | undefined): string { return pesos.format(Number(n) || 0); }
  /** «2026-12-07» → «7 dic». Se arma con las partes: `new Date('2026-12-07')` es medianoche UTC, el día anterior aquí. */
  fecha(iso: string): string {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
    return m ? dia.format(new Date(+m[1], +m[2] - 1, +m[3])) : iso;
  }

  /** `[MCP.89]` Lo que distingue a un registro de otro con el mismo nombre. */
  datosDe(r: PresaleKeplerCustomerRecord): string {
    return [r.rfc ? `RFC ${r.rfc}` : r.rfc === '' ? 'Sin RFC propio' : null, r.address, r.phone && `Tel. ${r.phone}`, r.last_purchase ? `Última compra: ${this.fecha(r.last_purchase)}` : 'Sin compras recientes a la vista']
      .filter(Boolean).join(' · ');
  }

  /** La vista previa: no escribe nada. También es la forma de saber si un cobro sin respuesta sí pasó. */
  preguntar(): void {
    const id = this.orderId();
    const turno = ++this.turno;
    // Con todos los pesos tecleados se pregunta CON ellos; a medias, sin ninguno.
    const pesos = untracked(() => this.pesos());
    const weights = pesos.completos ? pesos.weights : [];
    this.cargando.set(true);
    this.error.set(null);
    this.errorCobro.set(null);
    this.resultado.set(null);
    this.papel.set(null);
    this.avisoPapel.set(null);
    this.api.keplerTicketPreview(id, weights).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (p) => {
        if (turno !== this.turno) return;
        this.previa.set(p);
        this.aplicados.set(firmaDePesos(weights));
        this.preguntadoEn.set(new Date());
        this.cargando.set(false);
      },
      error: (e) => {
        if (turno !== this.turno) return;
        this.previa.set(null);
        this.error.set(errorDeVistaPrevia(e));
        this.cargando.set(false);
      },
    });
  }

  pedirConfirmacion(p: PresaleKeplerTicketPreview): void {
    const medio = this.medios.find((m) => m.valor === this.medio());
    if (this.cobrando() || !medio || this.faltaRegistro()) return;
    const reg = this.registro();
    const boton = document.activeElement as HTMLElement | null;
    const de = this.cliente().trim();
    this.confirm.confirm({
      key: 'cobrar-kepler',
      header: 'Cobrar en Kepler',
      message: `Se van a escribir en Kepler el ticket y la factura no fiscal del pedido ${p.order_code}${de ? ` de ${de}` : ''}, por ${this.dinero(p.total_with_taxes)} con impuestos, pagado con ${medio.etiqueta.toLowerCase()}.${reg ? ` Se carga a la clave ${reg.code}, ${reg.name}.` : ''} Desde aquí no se puede deshacer.`,
      acceptLabel: 'Sí, cobrar', rejectLabel: 'Cancelar',
      // «Cancelar» sin relleno: los dos botones iguales no dicen cuál escribe (visto en Playwright, 2026-12-07).
      // En táctil los dos botones miden 44 px (medían 35). Va por utilidad: PrimeNG cuelga el diálogo del cuerpo de la
      // página, donde los estilos del componente no llegan.
      rejectButtonStyleClass: 'p-button-text [@media(pointer:coarse)]:min-h-11', acceptButtonStyleClass: '[@media(pointer:coarse)]:min-h-11',
      // El foco nace en «Cancelar»: con él en «Sí, cobrar», Enter dos veces escribía en Kepler sin leer (medido, TK.UI.3).
      defaultFocus: 'reject',
      accept: () => this.cobrar(),
      // Al cancelar, el foco vuelve al botón que abrió la confirmación (caía en el cuerpo de la página, TK.UI.6).
      reject: () => setTimeout(() => boton?.focus()),
    });
  }

  /** `[MCP.52]` R2. Un fallo al imprimir no toca el cobro: ya quedó, y la pantalla lo sigue diciendo. */
  imprimirPapel(t: TicketVenta, etiqueta: PapelExtra | null = null): void {
    let salio = false;
    try { salio = imprimirTicketDelCobro(t, etiqueta); } catch { salio = false; }
    this.avisoPapel.set(salio ? null : 'Ya se cobró, pero el navegador no dejó imprimir el ticket. Permite la impresión para este sitio y toca «Imprimir otra vez el ticket».');
    // [MCP.69] El papel se lleva el foco y al quitarse (1.5 s) lo deja en la nada: se le regresa al resultado.
    // [MCP.96] Con etiqueta son dos envíos y se quita más tarde (a lo más, 3.7 s).
    if (salio) setTimeout(() => this.regresarFoco(), etiqueta ? 4000 : 1800);
  }

  private regresarFoco(): void {
    if (!this.cerrado && document.activeElement === document.body) this.resEl()?.nativeElement.focus();
  }

  /** `[MCP.69]` El botón: dos toques seguidos no son dos papeles. */
  reimprimirPapel(t: TicketVenta): void {
    if (this.reimprimiendo()) return;
    this.reimprimiendo.set(true);
    this.imprimirPapel(t);
    this.anuncio.set(this.avisoPapel() ?? 'El ticket se mandó a imprimir otra vez.');
    setTimeout(() => {
      this.reimprimiendo.set(false);
      this.regresarFoco();
    }, 2000);
  }

  cobrar(): void {
    // Se apaga en el mismo toque, antes de esperar al servidor: dos toques no son dos cobros.
    if (this.cobrando()) return;
    // Sólo se cobra con los pesos que el servidor ya calculó y que siguen tecleados.
    const pesos = this.pesos();
    if (this.pesosCambiados() || (this.granel().length > 0 && !pesos.completos)) return;
    // [MCP.74] Sin medio elegido no se cobra.
    const medio = this.medio();
    if (!medio || this.faltaRegistro()) return;
    this.enviarCobro(pesos.weights, medio, this.registro()?.code);
  }

  /**
   * `[MCP.70]` D-70.2: el ticket ya está en Kepler y falta ligarlo. Va por el mismo `POST`: el servidor encuentra la marca, lo
   * liga y contesta `ya_estaba` sin escribir otro. No pide confirmación de dinero: no escribe en Kepler ni pide pesos.
   * `[MCP.74]` Ligar no manda el medio: el ticket ya existe en Kepler con el suyo.
   */
  ligarLoDeKepler(): void {
    if (this.cobrando() || !this.previa()?.ticket_to_link) return;
    this.enviarCobro(undefined);
  }

  private enviarCobro(
    weights: Parameters<AlmacenPreventaService['keplerTicketCharge']>[1],
    medio?: Parameters<AlmacenPreventaService['keplerTicketCharge']>[2],
    registro?: string,
  ): void {
    this.cobrando.set(true);
    this.errorCobro.set(null);
    const id = this.orderId();
    // Lo que la cajera confirmó, antes de que nada lo refresque: con eso se imprime.
    const confirmado = this.previa();
    const cliente = this.cliente();
    // [MCP.88] Con qué pagó, para el papel.
    const pago = this.medios.find((m) => m.valor === medio)?.etiqueta ?? null;
    // [MCP.77.4] La etiqueta se toma al mandar el cobro: desde aquí es de este cobro, salga como salga.
    const etiqueta = this.etiqueta();
    if (etiqueta) this.etiquetaTomada.emit();
    const sola = () => { if (etiqueta) { try { imprimirPapelExtra(etiqueta); } catch { /* queda el botón «Etiqueta» */ } } };
    // [MCP.69] Sin `takeUntilDestroyed`: cerrar esta pantalla no detiene al servidor, sólo haría perder la respuesta. Si la
    // cajera se fue por el menú, el ticket de lo que se cobró sale igual.
    this.api.keplerTicketCharge(id, weights, medio, registro).subscribe({
      next: (r) => {
        this.cobrando.set(false);
        if (this.cerrado || id !== this.orderId()) {
          const t = r.status === 'escrito' && confirmado ? ticketDeLoCobrado(confirmado, r, cliente, todayMx(), pago) : null;
          if (t) this.imprimirPapel(t, etiqueta);
          else sola();
          return;
        }
        const res = resultadoDe(r, (n) => this.dinero(n));
        this.folioCobrado.set(r.status === 'escrito' || r.status === 'ya_estaba' ? r.folio_digital : null);
        this.resultado.set(res);
        if (r.status === 'escrito' && confirmado) {
          const papel = ticketDeLoCobrado(confirmado, r, cliente, todayMx(), pago);
          this.papel.set(papel);
          if (papel) this.imprimirPapel(papel, etiqueta);
          else { sola(); this.avisoPapel.set('No se imprimió el ticket: el total que quedó en Kepler no es el de esta pantalla. Reimprímelo desde Kepler y avisa a Sistemas.'); }
        } else sola();
        this.anuncio.set(`${res.titulo}. ${res.datos.map((d) => `${d.etiqueta} ${d.valor}`).join('. ')} ${res.motivos.join('. ')}`);
        if (r.status === 'escrito' || r.status === 'ya_estaba') this.cobrado.emit(r.folio_digital);
      },
      error: (e) => {
        this.cobrando.set(false);
        sola();
        if (this.cerrado || id !== this.orderId()) return;
        const texto = errorDeCobro(e);
        this.errorCobro.set(texto);
        this.anuncio.set(texto);
      },
    });
  }
}
