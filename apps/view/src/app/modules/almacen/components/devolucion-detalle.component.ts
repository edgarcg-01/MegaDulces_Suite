import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import type { Observable } from 'rxjs';
import type { PresaleRefundMethod, PresaleReturn, PresaleReturnOk } from '@megadulces/contracts';
import { todayMx } from '../../../core/utils/mx-date';
import { SegmentedComponent, type SegOption } from '../../../shared/components/segmented/segmented.component';
import { DevolucionesClientesService } from '../devoluciones-clientes.service';
import { cuando } from '../pages/almacen-por-regresar.util';
import { motivoHttp } from '../shared/http-motivo';
import { CodigoAutorizacionComponent } from './codigo-autorizacion.component';
import { cantidad, cobro, dinero, estado, motivo } from './devolucion-cliente.logica';

/** `[MCP.72]` Una devolución: qué regresa, quién la pidió y UN siguiente paso según su estado y la llave de quien la mira. */
@Component({
  selector: 'app-devolucion-detalle',
  standalone: true,
  imports: [FormsModule, ButtonModule, SegmentedComponent, CodigoAutorizacionComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let r = devolucion();
    <section class="dd-quien">
      <b>{{ r.customer_name ?? 'Cliente sin nombre' }}</b>
      <span class="dd-mut">{{ r.order_code }} · ticket {{ r.ticket_folio }}</span>
      <span class="dd-mut">{{ cobro(r.collected) }}</span>
    </section>
    <ul class="dd-lista" aria-label="Lo que se devuelve">
      @for (l of r.lines; track l.ticket_line + l.destination) {
        <li class="dd-ren">
          <span class="dd-prod">{{ l.description ?? l.sku }}<span class="dd-mut">{{ cant(l.quantity, l.unit) }} · {{ l.destination === 'merma' ? 'a merma' : 'vuelve a venta' }}</span></span>
          <span class="dd-num">{{ dinero(l.amount) }}</span>
        </li>
      }
      <li class="dd-ren dd-total"><span>Total con impuestos</span><span class="dd-num">{{ dinero(r.amount) }}</span></li>
    </ul>
    <p>{{ motivo(r) }}</p>
    <p class="dd-mut">Registró {{ r.requested_by }} · {{ hora(r.requested_at) }}@if (r.decided_by && r.status !== 'rechazada') { <br />Autorizó {{ r.decided_by }} · {{ hora(r.decided_at) }} }</p>
    @if (error(); as e) { <p class="dd-err" role="alert">{{ e }}</p> }

    @switch (r.status) {
      @case ('solicitada') {
        @if (puedeAutorizar() && !r.requested_by_me) {
          <app-codigo-autorizacion [pedir]="pedirCodigo()" />
        } @else if (puedeAutorizar() && !puedeRegistrar()) {
          <p>La registraste tú: la autoriza otra persona.</p>
        }
        @if (puedeRegistrar() && (!puedeAutorizar() || r.requested_by_me)) {
          <form class="dd-form" (ngSubmit)="autorizar()">
            <label for="dd-cod">Código de la encargada</label>
            <div class="dd-row">
              <input id="dd-cod" name="cod" class="dd-input dd-cod" type="text" inputmode="numeric" maxlength="6" autocomplete="off" [ngModel]="codigo()" (ngModelChange)="codigo.set($event)" />
              <button pButton type="submit" class="dd-btn" [disabled]="ocupado() || !codigoOk()"><span class="p-button-label">Autorizar</span></button>
            </div>
          </form>
        }
      }
      @case ('autorizada') {
        @if (r.note; as n) {
          <section class="dd-caja">
            <b>Nota {{ n.folio }} · {{ dinero(n.amount) }}</b>
            <span class="dd-mut">Hecha el {{ dia(n.date) }}</span>
            @if (r.refund_amount === 0) { <span>El cliente no pagó esta parte: no se regresa dinero.</span> }
            @else if (r.refund_amount !== null) { <span>Se le regresan <b class="dd-sale">{{ dinero(r.refund_amount) }}</b> en efectivo.</span> }
          </section>
        } @else {
          <section class="dd-caja">
            <b>Haz la nota en Kepler por {{ dinero(r.amount) }}</b>
            <span>{{ r.invoice_folio ? 'Desde la factura ' + r.invoice_folio + '.' : 'Su ticket todavía no tiene factura en Kepler: hazla primero.' }}</span>
            @if (!r.kepler_read) { <span class="dd-err">No se pudo revisar si ya existe. Vuelve a intentar.</span> }
          </section>
          @if (!aMano()) { <button type="button" class="dd-link" (click)="aMano.set(true)">Ya la hice y no aparece</button> }
          @else {
            <div class="dd-form"><label for="dd-nota">Folio de la nota</label>
              <input id="dd-nota" class="dd-input" type="text" autocomplete="off" placeholder="UA2501-0000106" [ngModel]="folio()" (ngModelChange)="folio.set($event)" /></div>
          }
        }
        @if (r.note || aMano()) {
          @if (r.refund_amount === null) {
            <div class="dd-form"><span class="dd-mut" id="dd-medio">¿Se le regresa dinero?</span>
              <app-segmented [options]="medios" [value]="medio() ?? ''" (valueChange)="ponerMedio($event)" ariaLabel="¿Se le regresa dinero?" /></div>
          }
          @if (pideRazon()) {
            <div class="dd-form"><label for="dd-razon">{{ otroDia() ? '¿De dónde sale el dinero?' : 'Explica qué pasó con la nota' }}</label>
              <input id="dd-razon" class="dd-input" type="text" maxlength="300" [ngModel]="razon()" (ngModelChange)="razon.set($event)" /></div>
          }
          <button pButton type="button" class="dd-btn" [disabled]="ocupado() || !cierreOk()" (click)="cerrar()">
            <span class="p-button-label">{{ medioFinal() === 'efectivo' ? 'Entregué el dinero' : 'Cerrar devolución' }}</span></button>
        }
      }
      @case ('cerrada') {
        <section class="dd-caja">
          <b>Nota {{ r.note?.folio }} · {{ dinero(r.note?.amount) }}</b>
          <span>{{ r.refund_method === 'efectivo' ? 'Se regresaron ' + dinero(r.refund_amount) + ' en efectivo' : 'No se regresó dinero' }} · cerró {{ r.closed_by ?? 'Sin dato' }}, {{ hora(r.closed_at) }}</span>
          @if (r.note_missing) { <span class="dd-err">Esta nota ya no está en Kepler o está cancelada. Avisa a la encargada.</span> }
        </section>
      }
      @default { <p class="dd-caja">{{ estado(r.status) }}: {{ r.ended_reason }}</p> }
    }

    @if (r.status === 'solicitada' || (r.status === 'autorizada' && !r.note)) {
      @if (quitar(); as q) {
        <div class="dd-form dd-caja"><label for="dd-mot">{{ q === 'rechazar' ? '¿Por qué la rechazas?' : '¿Por qué la cancelas?' }}</label>
          <input id="dd-mot" class="dd-input" type="text" maxlength="300" [ngModel]="porque()" (ngModelChange)="porque.set($event)" />
          <div class="dd-row dd-fin">
            <button type="button" class="dd-link" (click)="quitar.set(null)">Conservar</button>
            <button pButton type="button" class="p-button-outlined p-button-danger dd-btn" [disabled]="ocupado() || porque().trim().length < 5" (click)="terminar(q)">
              <span class="p-button-label">{{ q === 'rechazar' ? 'Rechazar devolución' : 'Cancelar devolución' }}</span></button>
          </div></div>
      } @else {
        <div class="dd-row dd-fin">
          @if (r.status === 'solicitada' && puedeAutorizar() && !r.requested_by_me) { <button type="button" class="dd-link" (click)="quitar.set('rechazar')">Rechazar…</button> }
          @else { <button type="button" class="dd-link" (click)="quitar.set('cancelar')">Cancelar devolución…</button> }
        </div>
      }
    }
  `,
  styles: [`
    :host { display: flex; flex-direction: column; gap: var(--sp-3); color: var(--text-main); }
    p { margin: 0; }
    .dd-quien, .dd-form, .dd-caja { display: flex; flex-direction: column; gap: var(--sp-1); }
    .dd-caja { padding: var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md); }
    .dd-mut { color: var(--text-muted); font-size: var(--fs-sm); }
    .dd-err { color: var(--bad-fg); }
    .dd-sale { color: var(--bad-fg); font-variant-numeric: tabular-nums; }
    .dd-lista { list-style: none; margin: 0; padding: 0; }
    .dd-ren { display: flex; justify-content: space-between; align-items: baseline; gap: var(--sp-3); padding: var(--sp-2) 0; border-bottom: 1px solid var(--border-color); }
    .dd-prod { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .dd-num { font-variant-numeric: tabular-nums; white-space: nowrap; }
    .dd-total { font-weight: var(--fw-bold, 700); border-bottom: 0; }
    .dd-row { display: flex; gap: var(--sp-2); align-items: center; }
    .dd-fin { justify-content: flex-end; }
    .dd-input { width: 100%; min-width: 0; min-height: 44px; padding: 0 var(--sp-3); font-size: var(--fs-body); border: 1px solid var(--border-color); border-radius: var(--r-md); background: var(--card-bg); color: var(--text-main); box-sizing: border-box; }
    .dd-cod { font-size: var(--fs-h2); letter-spacing: .2em; font-variant-numeric: tabular-nums; text-align: center; }
    .dd-btn { min-height: 44px; justify-content: center; }
    .dd-link { min-height: 44px; padding: 0 var(--sp-2); background: none; border: 0; color: var(--text-muted); text-decoration: underline; cursor: pointer; font-size: var(--fs-sm); align-self: flex-start; }
    .dd-input:focus-visible, .dd-link:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; }
  `],
})
export class DevolucionDetalleComponent {
  private readonly api = inject(DevolucionesClientesService);
  private readonly hoy = todayMx();

  readonly devolucion = input.required<PresaleReturn>();
  readonly puedeRegistrar = input(false);
  readonly puedeAutorizar = input(false);
  readonly cambio = output<PresaleReturnOk>();

  readonly dinero = dinero;
  readonly cant = cantidad;
  readonly cobro = cobro;
  readonly motivo = motivo;
  readonly estado = estado;
  readonly medios: SegOption[] = [{ value: 'efectivo', label: 'Sí, en efectivo' }, { value: 'sin_dinero', label: 'No' }];

  readonly ocupado = signal(false);
  readonly error = signal<string | null>(null);
  readonly codigo = signal('');
  readonly aMano = signal(false);
  readonly folio = signal('');
  readonly medio = signal<PresaleRefundMethod | null>(null);
  readonly razon = signal('');
  readonly quitar = signal<'rechazar' | 'cancelar' | null>(null);
  readonly porque = signal('');

  readonly pedirCodigo = computed(() => { const id = this.devolucion().id; return () => this.api.generar(id); });
  readonly codigoOk = computed(() => /^\d{6}$/.test(this.codigo().trim()));
  /** Lo que el servidor ya sabe no se pregunta: sólo se elige cuando no hay registro del cobro. */
  readonly medioFinal = computed<PresaleRefundMethod | null>(() => {
    const d = this.devolucion().refund_amount;
    return d === null ? this.medio() : d > 0 ? 'efectivo' : 'sin_dinero';
  });
  readonly otroDia = computed(() => { const n = this.devolucion().note; return !!n && n.date !== this.hoy && this.medioFinal() === 'efectivo'; });
  readonly pideRazon = computed(() => {
    const r = this.devolucion();
    return !r.note || this.otroDia() || r.note.amount < r.amount - 0.5;
  });
  readonly cierreOk = computed(() => !!this.medioFinal() && (!!this.devolucion().note || this.folio().trim().length >= 8)
    && (!this.pideRazon() || this.razon().trim().length >= 5));

  hora(iso: string | null): string { return cuando(iso, this.hoy); }
  dia(ymd: string): string { return new Date(`${ymd}T12:00:00`).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }); }
  ponerMedio(v: string): void { this.medio.set(v as PresaleRefundMethod); }

  autorizar(): void {
    if (this.codigoOk()) this.mandar(() => this.api.autorizar(this.devolucion().id, this.codigo().trim()), 'autorizar la devolución', () => this.codigo.set(''));
  }

  cerrar(): void {
    const r = this.devolucion();
    const refund_method = this.medioFinal();
    if (!refund_method || !this.cierreOk()) return;
    this.mandar(() => this.api.cerrar(r.id, { note_folio: r.note?.folio ?? this.folio().trim(), reason: this.razon().trim() || null, refund_method }), 'cerrar la devolución');
  }

  terminar(que: 'rechazar' | 'cancelar'): void {
    this.mandar(() => this.api[que](this.devolucion().id, this.porque().trim()), `${que} la devolución`);
  }

  private mandar(pedir: () => Observable<PresaleReturnOk>, que: string, alFallar?: () => void): void {
    if (this.ocupado()) return;
    this.ocupado.set(true);
    this.error.set(null);
    pedir().subscribe({
      next: (r) => { this.ocupado.set(false); this.cambio.emit(r); },
      error: (e) => { this.ocupado.set(false); this.error.set(motivoHttp(e, que)); alFallar?.(); },
    });
  }
}
