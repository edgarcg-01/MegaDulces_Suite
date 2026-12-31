import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, untracked } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { ButtonModule } from 'primeng/button';
import type { DetalleTicket, DetalleTurno } from '@megadulces/contracts/pos/panel-caja';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { Carga, PuntoDeVentaEstado } from './pv-estado.service';
import { cuandoFue, cuantos, diaMx, dinero, fechaMx, forma, horaMx, nombreCaja, quien, quienAutorizo } from './pv-textos';

const EN_DIA = { desde: '', hasta: '' };

/** `[PDV.PV]` DM — El detalle de un ticket o de un turno, sin salir de la lista. */
@Component({
  selector: 'app-pv-detalle',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, LoadStateComponent, SidePeekComponent],
  template: `
    <app-side-peek [open]="!!est.detalle()" (openChange)="$event || est.detalle.set(null)" [title]="titulo()" [subtitle]="sub()" [width]="460">
      @if (est.detalle(); as d) {
        @if (sinCobrar()) {
          <p class="pv-aviso">Ese ticket no se ha cobrado, así que todavía no tiene detalle.</p>
          <button pButton type="button" class="p-button-outlined pv-otro" (click)="verTurno(d.seq)"><span class="p-button-label">Ver su turno</span></button>
        } @else {
          <app-load-state [loading]="carga().cargando()" [error]="carga().error()" (retry)="pedir()">
            @if (d.k === 'ticket' && ticket.datos(); as t) {
              @if (t.cierre; as x) {
                <p class="pv-aviso" [class.pv-aviso--mal]="t.estado === 'cancelado'">
                  <b>{{ t.estado === 'cancelado' ? 'Cancelado' : 'Devuelto' }}: {{ x.motivo || 'sin motivo registrado' }}.</b> {{ cuando(x.at) }}. {{ autorizo(x) }}.
                </p>
              }
              <h3>Productos</h3>
              <dl>
                @for (r of t.renglones; track $index) {
                  <div><dt>{{ r.nombre || r.codigo }}<span class="pv-u">{{ r.cantidad }} {{ r.unidad }} × {{ dinero(r.precio) }}</span></dt><dd>{{ dinero(r.importe) }}</dd></div>
                }
                <div class="pv-suma"><dt>Total con impuestos</dt><dd>{{ dinero(t.total) }}</dd></div>
              </dl>
              @if (t.quitados.length) {
                <h3>Se quitó antes de cobrar</h3>
                <dl>@for (q of t.quitados; track $index) {
                  <div><dt>{{ q.nombre }}<span class="pv-u">{{ hora(q.at) }}, {{ q.una_pieza ? 'una pieza' : 'el producto completo' }}. {{ q.corregido ? 'Corrección en 15 s, sin supervisor' : autorizo(q) }}{{ q.motivo ? '. ' + q.motivo : '' }}</span></dt><dd>{{ dinero(q.importe) }}</dd></div>
                }</dl>
              }
              <h3>Pago</h3>
              <dl>
                @for (p of t.pagos; track $index) {
                  <div><dt>{{ forma(p.forma) }}@if (p.cambio) { <span class="pv-u">Recibió {{ dinero(p.recibido) }}, cambio {{ dinero(p.cambio) }}</span> } @if (p.referencia) { <span class="pv-u">Referencia {{ p.referencia }}</span> }</dt><dd>{{ dinero(p.aplicado) }}</dd></div>
                } @empty { <div><dt>No se cobró</dt><dd></dd></div> }
              </dl>
              @if (t.cliente || t.copias || t.estuvo_en_espera) {
                <h3>Además</h3>
                <dl>
                  @if (t.cliente) { <div><dt>Cliente</dt><dd>{{ t.cliente }}</dd></div> }
                  @if (t.estuvo_en_espera) { <div><dt>Estuvo en espera</dt><dd></dd></div> }
                  @if (t.copias) { <div><dt>Copias impresas</dt><dd>{{ t.copias }}</dd></div> }
                </dl>
              }
              <button pButton type="button" class="p-button-outlined pv-otro" (click)="verTurno(t.seq)"><span class="p-button-label">Ver el turno de {{ quien(t) }}</span></button>
            }
            @if (d.k === 'turno' && turno.datos(); as u) {
              <p class="pv-aviso" [class.pv-aviso--mal]="(u.diferencia ?? 0) < 0" role="status">{{ veredicto(u) }}</p>
              <h3>Efectivo</h3>
              <dl>
                <div><dt>Fondo al abrir</dt><dd>{{ dinero(u.fondo) }}</dd></div>
                @if (u.propio) {
                  <div><dt>− Retirado</dt><dd>{{ dinero(u.retirado) }}</dd></div>
                  <div><dt>Debe haber</dt><dd class="pv-u">Se ve al cortar</dd></div>
                } @else {
                  <div><dt>+ Cobrado en efectivo<span class="pv-u">{{ cuantos(u.tickets, 'ticket cobrado', 'tickets cobrados') }}, con cualquier forma de pago</span></dt><dd>{{ dinero(u.cobrado!) }}</dd></div>
                  <div><dt>− Devuelto en efectivo</dt><dd>{{ dinero(u.devuelto!) }}</dd></div>
                  <div><dt>− Retirado</dt><dd>{{ dinero(u.retirado) }}</dd></div>
                  <div class="pv-suma"><dt>= Debe haber</dt><dd>{{ dinero(u.esperado!) }}</dd></div>
                }
                @if (u.contado !== null) {
                  <div><dt>Contado{{ u.contado_por ? ' por ' + u.contado_por : '' }}</dt><dd>{{ dinero(u.contado) }}</dd></div>
                  <div class="pv-suma"><dt>Diferencia</dt><dd [class.pv-falta]="(u.diferencia ?? 0) < 0">{{ dinero(u.diferencia ?? 0) }}</dd></div>
                }
              </dl>
              @if (otraCuenta(u)) {
                <p class="pv-aviso">En el corte, la caja anotó que debía haber {{ dinero(u.esperado_en_el_corte!) }}. Su libro da {{ dinero(u.esperado!) }}. Avisa a Sistemas.</p>
              }
              <h3>Retiros</h3>
              <dl>
                @for (r of u.retiros; track r.folio) { <div><dt>{{ r.folio }}, {{ hora(r.at) }}<span class="pv-u">{{ autorizo(r) }}</span></dt><dd>{{ dinero(r.monto) }}</dd></div> }
                @empty { <div><dt>Sin retiros en este turno</dt><dd></dd></div> }
              </dl>
              <h3>Quién autorizó</h3>
              <dl>
                <div><dt>Apertura, {{ hora(u.abierto_at) }}<span class="pv-u">{{ autorizo(u.apertura) }}</span></dt><dd></dd></div>
                @if (u.contado !== null) { <div><dt>Corte, {{ hora(u.cerrado_at!) }}<span class="pv-u">{{ autorizo(u.corte) }}</span></dt><dd></dd></div> }
              </dl>
            }
          </app-load-state>
        }
      }
    </app-side-peek>
  `,
  styles: [`
    :host { display: contents; }
    h3 { margin: var(--sp-5) 0 var(--sp-1); font-size: var(--fs-body); font-weight: var(--fw-bold); }
    dl { margin: 0; font-size: var(--fs-sm); font-variant-numeric: tabular-nums; }
    dl > div { display: flex; justify-content: space-between; gap: var(--sp-3); padding: var(--sp-2) 0; border-top: 1px solid var(--border-color); }
    dt { min-width: 0; }
    dd { margin: 0; text-align: right; }
    .pv-suma { font-weight: var(--fw-bold); }
    .pv-u { display: block; font-size: var(--fs-xs); font-weight: 400; color: var(--text-muted); }
    .pv-aviso { margin: 0 0 var(--sp-3); padding: var(--sp-3); border-radius: var(--r-md); background: var(--overlay-hover); font-size: var(--fs-sm); }
    .pv-aviso--mal { background: var(--bad-soft-bg); color: var(--bad-soft-fg); }
    .pv-falta { color: var(--bad-soft-fg); }
    .pv-otro { width: 100%; margin-top: var(--sp-5); justify-content: center; }
    @media (pointer: coarse) { .pv-otro { min-height: 44px; } }
  `],
})
export class PvDetalleComponent {
  private readonly http = inject(HttpClient);
  private readonly fin = inject(DestroyRef);
  protected readonly est = inject(PuntoDeVentaEstado);
  protected readonly ticket = new Carga<DetalleTicket>(this.http, this.fin, 'abrir el ticket');
  protected readonly turno = new Carga<DetalleTurno>(this.http, this.fin, 'abrir el turno');
  protected readonly dinero = dinero;
  protected readonly forma = forma;
  protected readonly quien = quien;
  protected readonly cuantos = cuantos;
  protected readonly hora = horaMx;
  protected readonly autorizo = quienAutorizo;

  protected readonly carga = computed(() => (this.est.detalle()?.k === 'ticket' ? this.ticket : this.turno));
  /** Un producto quitado de un ticket que sigue sin cobrarse: no hay ticket que abrir, pero sí su turno. */
  protected readonly sinCobrar = computed(() => { const d = this.est.detalle(); return d?.k === 'ticket' && d.seq > 0 && this.ticket.estado() === 404; });
  protected readonly titulo = computed(() => {
    const d = this.est.detalle();
    if (d?.k === 'ticket') { const t = this.ticket.datos(); return t ? 'Ticket ' + t.folio : 'Ticket'; }
    const u = this.turno.datos();
    return u ? nombreCaja(u) : 'Turno';
  });
  protected readonly sub = computed(() => {
    const d = this.est.detalle();
    if (d?.k === 'ticket') { const t = this.ticket.datos(); return t ? `${nombreCaja(t)} · ${quien(t)} · ${this.cuando(t.at)}` : null; }
    const u = this.turno.datos();
    if (!u) return null;
    const mismo = !!u.cerrado_at && fechaMx(u.cerrado_at) === fechaMx(u.abierto_at);
    return `${quien(u)} · ${diaMx(u.abierto_at)}, de ${horaMx(u.abierto_at)} a ${u.cerrado_at ? (mismo ? '' : diaMx(u.cerrado_at) + ', ') + horaMx(u.cerrado_at) : 'ahora'}`;
  });

  constructor() { effect(() => { this.est.detalle(); untracked(() => this.pedir()); }); }

  pedir(): void {
    const d = this.est.detalle();
    this.ticket.vaciar(); this.turno.vaciar();
    if (d?.k === 'ticket') this.ticket.pedir(`tickets/${d.device}/${encodeURIComponent(d.ticket)}`, new HttpParams());
    else if (d) this.turno.pedir(`shifts/${d.device}/${d.seq}`, new HttpParams());
  }

  verTurno(seq: number): void { const d = this.est.detalle(); if (d) this.est.detalle.set({ k: 'turno', device: d.device, seq }); }
  cuando(at: string): string { return cuandoFue(at, EN_DIA); }
  otraCuenta(u: DetalleTurno): boolean { return u.esperado !== null && u.esperado_en_el_corte !== null && u.esperado !== u.esperado_en_el_corte; }
  veredicto(u: DetalleTurno): string {
    if (u.diferencia !== null) return u.diferencia === 0 ? 'El corte cuadró.' : `${u.diferencia < 0 ? 'Faltaron' : 'Sobraron'} ${dinero(Math.abs(u.diferencia))} en el corte.`;
    return u.sin_corte ? 'El turno se cerró sin contar el efectivo.' : 'Turno abierto. Todavía no se cuenta el efectivo.';
  }
}
