import { ChangeDetectionStrategy, Component, computed, inject, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { PRESALE_RETURN_REASONS } from '@megadulces/contracts';
import type { PresaleReturnOk, PresaleReturnReason, PresaleReturnTicket } from '@megadulces/contracts';
import { uuidV4 } from '../../../core/utils/uuid';
import { DevolucionesClientesService } from '../devoluciones-clientes.service';
import { motivoHttp } from '../shared/http-motivo';
import { cantidad, cobro, dePasada, dinero, importeAproximado, renglonesDe, type Captura } from './devolucion-cliente.logica';

/** `[MCP.72.2]` Registrar una devolución: el folio, qué regresa y por qué. Va en la ventana de Devoluciones de clientes. */
@Component({
  selector: 'app-devolucion-registrar',
  standalone: true,
  imports: [FormsModule, ButtonModule, SelectModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="dr-busca" (ngSubmit)="buscar()">
      <label for="dr-folio">Folio del pedido o del ticket</label>
      <div class="dr-row">
        <input id="dr-folio" name="folio" class="dr-input" type="text" autocomplete="off" enterkeyhint="search" autofocus
               [ngModel]="folio()" (ngModelChange)="folio.set($event)" placeholder="PD-… o 01UD1004-…" />
        <button pButton type="submit" class="p-button-outlined dr-btn" [disabled]="buscando() || folio().trim().length < 4"><span class="p-button-label">Buscar</span></button>
      </div>
    </form>
    @if (error(); as e) { <p class="dr-err" role="alert">{{ e }}</p> }

    @if (ticket(); as t) {
      <section class="dr-quien">
        <b>{{ t.customer_name ?? 'Cliente sin nombre' }}</b>
        <span class="dr-mut">{{ t.order_code }}@if (t.ticket_folio) { · ticket {{ t.ticket_folio }} · {{ dinero(t.ticket_total) }} con impuestos }</span>
        @if (t.ticket_folio) { <span class="dr-mut">{{ cobro(t.collected) }}</span> }
      </section>
      @if (t.reasons.length) {
        <ul class="dr-no" role="alert">@for (r of t.reasons; track r) { <li>{{ r }}</li> }</ul>
      } @else {
        <ul class="dr-lista" aria-label="Productos del ticket">
          @for (l of t.lines; track l.ticket_line) {
            <li class="dr-ren" [class.dr-ren--no]="l.available <= 0">
              <div class="dr-prod">
                <span>{{ l.description ?? l.sku }}</span>
                <span class="dr-mut">{{ l.sku }} · compró {{ cant(l.sold, l.unit) }}@if (l.returned > 0) { · ya devolvió {{ cant(l.returned, l.unit) }} }</span>
              </div>
              @if (l.available > 0) {
                <div class="dr-cants">
                  @for (d of destinos; track d.key) {
                    <label class="dr-cant" [for]="'dr-' + d.key + l.ticket_line"><span class="dr-mut">{{ d.label }}</span>
                      <input [id]="'dr-' + d.key + l.ticket_line" class="dr-input dr-num" type="number" inputmode="decimal" min="0" [max]="l.available" step="any"
                             [attr.aria-label]="d.label + ', ' + (l.description ?? l.sku)" [attr.aria-invalid]="pasada(l)"
                             [ngModel]="captura()[l.ticket_line]?.[d.key] ?? null" (ngModelChange)="poner(l.ticket_line, d.key, $event)" />
                    </label>
                  }
                </div>
                @if (pasada(l)) { <p class="dr-err" role="alert">Sólo quedan {{ cant(l.available, l.unit) }} por devolver</p> }
              }
            </li>
          }
        </ul>
        <div class="dr-campo">
          <label for="dr-motivo">Motivo</label>
          <p-select inputId="dr-motivo" [options]="motivos" optionLabel="label" optionValue="code" [ngModel]="motivo()" (ngModelChange)="motivo.set($event)"
                    placeholder="Elige el motivo" appendTo="body" ariaLabel="Motivo" />
          @if (motivo() === 'otro') {
            <input class="dr-input" type="text" maxlength="300" aria-label="Cuál motivo" placeholder="¿Cuál?" [ngModel]="nota()" (ngModelChange)="nota.set($event)" />
          }
        </div>
        <footer class="dr-pie">
          <span class="dr-mut">Importe aproximado, con impuestos <b class="dr-tot">{{ dinero(aproximado()) }}</b></span>
          <button pButton type="button" class="dr-btn" [disabled]="!listo() || guardando()" (click)="registrar(t)"><span class="p-button-label">Registrar devolución</span></button>
        </footer>
      }
    }
  `,
  styles: [`
    :host { display: flex; flex-direction: column; gap: var(--sp-3); }
    p { margin: 0; }
    .dr-busca, .dr-campo { display: flex; flex-direction: column; gap: var(--sp-1); }
    .dr-row { display: flex; gap: var(--sp-2); }
    .dr-input { width: 100%; min-width: 0; min-height: 44px; padding: 0 var(--sp-3); font-size: var(--fs-body); border: 1px solid var(--border-color); border-radius: var(--r-md); background: var(--card-bg); color: var(--text-main); box-sizing: border-box; }
    .dr-input:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; }
    .dr-btn { min-height: 44px; justify-content: center; white-space: nowrap; }
    .dr-quien { display: flex; flex-direction: column; gap: 2px; color: var(--text-main); }
    .dr-mut { color: var(--text-muted); font-size: var(--fs-sm); }
    .dr-err { color: var(--bad-fg); font-size: var(--fs-sm); }
    .dr-no { margin: 0; padding: var(--sp-2) var(--sp-3); list-style: none; border: 1px solid var(--border-color); border-radius: var(--r-md); color: var(--text-main); display: flex; flex-direction: column; gap: var(--sp-1); }
    .dr-lista { list-style: none; margin: 0; padding: 0; }
    .dr-ren { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--sp-2); padding: var(--sp-2) 0; border-bottom: 1px solid var(--border-color); }
    .dr-ren > .dr-err { flex-basis: 100%; }
    .dr-ren--no { color: var(--text-muted); }
    .dr-prod { display: flex; flex-direction: column; gap: 2px; flex: 1 1 14rem; min-width: 0; color: inherit; }
    .dr-cants { display: flex; gap: var(--sp-2); }
    .dr-cant { display: flex; flex-direction: column; gap: 2px; width: 6.5rem; }
    .dr-num { text-align: right; font-variant-numeric: tabular-nums; }
    .dr-pie { position: sticky; bottom: 0; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--sp-2); padding: var(--sp-2) 0 calc(var(--sp-2) + env(safe-area-inset-bottom)); background: var(--surface-overlay, var(--card-bg)); border-top: 1px solid var(--border-color); }
    .dr-tot { color: var(--text-main); font-size: var(--fs-lg); font-variant-numeric: tabular-nums; }
  `],
})
export class DevolucionRegistrarComponent {
  private readonly api = inject(DevolucionesClientesService);
  readonly registrada = output<PresaleReturnOk>();

  readonly destinos = [{ key: 'venta' as const, label: 'A venta' }, { key: 'merma' as const, label: 'A merma' }];
  readonly motivos = [...PRESALE_RETURN_REASONS];
  readonly dinero = dinero;
  readonly cobro = cobro;
  readonly cant = cantidad;

  readonly folio = signal('');
  readonly buscando = signal(false);
  readonly guardando = signal(false);
  readonly error = signal<string | null>(null);
  readonly ticket = signal<PresaleReturnTicket | null>(null);
  readonly captura = signal<Captura>({});
  readonly motivo = signal<PresaleReturnReason | null>(null);
  readonly nota = signal('');
  /** Una por intento de confirmar: si la red se corta, reintentar lleva la misma y no registra dos. Cambia al cambiar lo capturado. */
  private peticion = uuidV4();

  readonly aproximado = computed(() => importeAproximado(this.ticket()?.lines ?? [], this.captura()));
  readonly listo = computed(() => {
    const t = this.ticket();
    return !!t && renglonesDe(this.captura()).length > 0 && !t.lines.some((l) => dePasada(l, this.captura()))
      && !!this.motivo() && (this.motivo() !== 'otro' || this.nota().trim().length >= 5);
  });
  readonly pasada = (l: PresaleReturnTicket['lines'][number]): boolean => dePasada(l, this.captura());

  buscar(): void {
    const f = this.folio().trim();
    if (f.length < 4 || this.buscando()) return;
    this.buscando.set(true);
    this.error.set(null);
    this.ticket.set(null);
    this.captura.set({});
    this.peticion = uuidV4();
    this.api.ticket(f).subscribe({
      next: (t) => { this.buscando.set(false); this.ticket.set(t); },
      error: (e) => { this.buscando.set(false); this.error.set(motivoHttp(e, 'buscar el ticket')); },
    });
  }

  poner(linea: number, destino: 'venta' | 'merma', valor: number | null): void {
    this.captura.update((c) => ({ ...c, [linea]: { ...(c[linea] ?? { venta: null, merma: null }), [destino]: valor } }));
    this.peticion = uuidV4();
  }

  registrar(t: PresaleReturnTicket): void {
    if (!this.listo() || this.guardando() || !t.ticket_folio) return;
    this.guardando.set(true);
    this.error.set(null);
    this.api.registrar({
      request_id: this.peticion, order_id: t.order_id, ticket_folio: t.ticket_folio, reason_code: this.motivo() as PresaleReturnReason,
      reason_note: this.motivo() === 'otro' ? this.nota().trim() : null, lines: renglonesDe(this.captura()),
    }).subscribe({
      next: (r) => { this.guardando.set(false); this.registrada.emit(r); },
      error: (e) => { this.guardando.set(false); this.error.set(motivoHttp(e, 'registrar la devolución')); },
    });
  }
}
