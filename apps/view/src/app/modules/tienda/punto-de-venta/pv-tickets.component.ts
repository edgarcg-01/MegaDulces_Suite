import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Subject, debounceTime, distinctUntilChanged } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import type { PanelTickets, TicketDelPanel } from '@megadulces/contracts/pos/panel-caja';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FORMAS_DE_PAGO } from '../caja-libro/formas-de-pago';
import { Carga, PuntoDeVentaEstado, SIN_FILTRO, type FiltroLista } from './pv-estado.service';
import { ESTADO, cuandoFue, dinero, formas, nombreCaja, quien } from './pv-textos';

/** `[PDV.PV]` DM — Tickets, uno por uno. Los filtros van al servidor: el total es el de todo el filtro, no el de lo que se ve. */
@Component({
  selector: 'app-pv-tickets',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, ButtonModule, InputTextModule, SelectModule, TableModule, TagModule, LoadStateComponent],
  template: `
    <div class="pv-barra">
      <input pInputText type="search" class="pv-busca" aria-label="Buscar por folio, producto o cajera" placeholder="Folio, producto o cajera" enterkeyhint="search" autocomplete="off"
             [ngModel]="texto()" (ngModelChange)="teclea($event)" />
      <p-select ariaLabel="Forma de pago" [options]="opFormas" optionLabel="label" optionValue="value" [ngModel]="est.filtro().forma" (ngModelChange)="pon({ forma: $event })" appendTo="body" />
      <p-select ariaLabel="Estado" [options]="opEstados" optionLabel="label" optionValue="value" [ngModel]="est.filtro().estado" (ngModelChange)="pon({ estado: $event })" appendTo="body" />
      @if (est.filtro().hora !== null) { <button type="button" class="pv-chip" (click)="pon({ hora: null })">De {{ est.filtro().hora }} a {{ est.filtro().hora! + 1 }} h <i class="pi pi-times" aria-hidden="true"></i><span class="pv-oculto">, quitar</span></button> }
      @if (est.filtro().producto; as p) { <button type="button" class="pv-chip" (click)="pon({ producto: null })">Con {{ p.nombre }} <i class="pi pi-times" aria-hidden="true"></i><span class="pv-oculto">, quitar</span></button> }
      @if (c.datos(); as r) { <p class="pv-suma" role="status"><b>{{ r.total.toLocaleString('es-MX') }}</b> {{ r.total === 1 ? 'ticket' : 'tickets' }} · vendido en ellos <b>{{ dinero(r.vendido) }}</b> con impuestos</p> }
    </div>
    <app-load-state [loading]="c.cargando() && !c.datos()" [error]="c.error()" [isEmpty]="!!c.datos() && !filas().length"
      [emptyTitle]="hayFiltro() ? 'Ningún ticket coincide con lo que buscas' : 'Sin tickets en este periodo'" emptyIcon="pi-receipt"
      [emptyCta]="hayFiltro() ? 'Quitar los filtros' : null" emptyCtaIcon="pi pi-filter-slash" (cta)="limpiar()" (retry)="est.actualizar()">
      @if (c.datos(); as r) {
        <div class="dt-scope" [class.pv-viejo]="c.cargando()" [attr.aria-busy]="c.cargando()">
          <p-table [value]="filas()" class="surf-table surf-table--plain dt-stack" size="small">
            <ng-template #header>
              <tr>
                <th scope="col">Folio</th><th scope="col">Cuándo</th><th scope="col">Caja</th><th scope="col">Cajera</th><th scope="col" class="comm-num">Productos</th>
                <th scope="col">Pago</th><th scope="col" class="comm-num">Total <span class="pv-u">con impuestos</span></th><th scope="col">Estado</th>
              </tr>
            </ng-template>
            <ng-template #body let-t>
              <tr>
                <td role="cell" data-label="Folio"><button type="button" class="pv-abre" (click)="abrir(t)">{{ t.folio }}</button></td>
                <td role="cell" data-label="Cuándo">{{ cuando(t) }}</td>
                <td role="cell" data-label="Caja">{{ caja(t) }}</td>
                <td role="cell" data-label="Cajera">{{ cajera(t) }}</td>
                <td role="cell" class="comm-num" data-label="Productos">{{ t.productos }}</td>
                <td role="cell" data-label="Pago">{{ pago(t) }}</td>
                <td role="cell" class="comm-num pv-fuerte" data-label="Total, con impuestos">{{ dinero(t.total) }}</td>
                <td role="cell" data-label="Estado"><p-tag [severity]="estado(t).tono" [value]="estado(t).t" /></td>
              </tr>
            </ng-template>
          </p-table>
          <div class="pv-pie">
            <span>Se ven {{ filas().length.toLocaleString('es-MX') }} de {{ r.total.toLocaleString('es-MX') }}, el más nuevo primero.</span>
            @if (hayMas()) { <p-button type="button" label="Ver más" severity="secondary" [outlined]="true" [loading]="mas.cargando()" (onClick)="verMas()" /> }
            @if (mas.error(); as e) { <span class="pv-mal" role="alert">{{ e }}</span> }
          </div>
        </div>
      }
    </app-load-state>
  `,
  styles: [`
    :host { display: block; }
    .dt-scope th.comm-num, .dt-scope td.comm-num { text-align: right; }
    .comm-num .pv-u, th.comm-num { font-family: var(--font-body); }
    .pv-barra { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2) var(--sp-3); margin-bottom: var(--sp-4); }
    .pv-busca { flex: 0 1 18rem; min-width: 12rem; }
    .pv-chip { display: inline-flex; align-items: center; gap: var(--sp-2); min-height: 36px; padding: 0 var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-pill);
               background: var(--overlay-selected); color: var(--text-main); font: inherit; font-size: var(--fs-sm); font-weight: 600; cursor: pointer; }
    .pv-chip .pi { font-size: var(--fs-micro); }
    .pv-suma { margin: 0 0 0 auto; font-size: var(--fs-sm); font-variant-numeric: tabular-nums; }
    .pv-u { font-size: var(--fs-xs); color: var(--text-muted); font-weight: 400; }
    .pv-fuerte { font-weight: 600; }
    .pv-viejo { opacity: .6; }
    .pv-abre { min-height: 36px; padding: 0; border: 0; background: none; color: inherit; font: inherit; font-weight: 600; cursor: pointer;
               text-decoration: underline; text-decoration-color: var(--text-faint); text-underline-offset: 4px; }
    .pv-abre:focus-visible, .pv-chip:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: var(--r-sm); }
    .pv-pie { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3); padding: var(--sp-3); font-size: var(--fs-sm); color: var(--text-muted); }
    .pv-mal { color: var(--bad-soft-fg); }
    .pv-oculto { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
    @media (pointer: coarse) { .pv-abre, .pv-chip { min-height: 44px; } }
    @media (max-width: 40rem) { .pv-busca { flex: 1 1 100%; } .pv-suma { margin-left: 0; } }
  `],
})
export class PvTicketsComponent {
  private readonly http = inject(HttpClient);
  private readonly fin = inject(DestroyRef);
  protected readonly est = inject(PuntoDeVentaEstado);
  protected readonly c = new Carga<PanelTickets>(this.http, this.fin, 'cargar los tickets');
  protected readonly mas = new Carga<PanelTickets>(this.http, this.fin, 'traer más tickets');
  protected readonly filas = signal<TicketDelPanel[]>([]);
  /** Cuántos ha entregado el servidor: con ventas entrando, una página puede repetir tickets que ya se ven. */
  private readonly leidos = signal(0);
  protected readonly texto = signal(this.est.filtro().q);
  private readonly teclas = new Subject<string>();
  protected readonly dinero = dinero;

  protected readonly opFormas = [{ label: 'Todas las formas de pago', value: '' }, ...FORMAS_DE_PAGO.map((f) => ({ label: f.etiqueta, value: f.codigo }))];
  protected readonly opEstados = [
    { label: 'Todos los estados', value: '' }, { label: 'Cobrados', value: 'cobrado' }, { label: 'Cancelados', value: 'cancelado' },
    { label: 'Devueltos', value: 'devuelto' }, { label: 'Cancelados y devueltos', value: 'no_vendido' },
  ];
  protected readonly hayFiltro = computed(() => { const f = this.est.filtro(); return !!(f.q || f.forma || f.estado || f.producto) || f.hora !== null; });
  protected readonly hayMas = computed(() => this.leidos() < (this.c.datos()?.total ?? 0));
  private readonly params = computed((): HttpParams => {
    const f = this.est.filtro();
    let p = this.est.params();
    if (f.q) p = p.set('q', f.q);
    if (f.forma) p = p.set('method', f.forma);
    if (f.estado) p = p.set('status', f.estado);
    if (f.hora !== null) p = p.set('hour', f.hora);
    if (f.producto) p = p.set('product', f.producto.codigo);
    return p;
  });

  constructor() {
    effect(() => {
      const p = this.params();
      untracked(() => {
        this.mas.vaciar();
        this.c.pedir('tickets', p, (r) => { this.est.llego(r); this.filas.set(r.tickets); this.leidos.set(r.tickets.length); });
      });
    });
    this.teclas.pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed(this.fin)).subscribe((q) => this.pon({ q: q.trim() }));
  }

  teclea(t: string): void { this.texto.set(t); this.teclas.next(t); }
  pon(f: Partial<FiltroLista>): void { this.est.filtro.update((a) => ({ ...a, ...f })); }
  limpiar(): void { this.texto.set(''); this.teclas.next(''); this.est.filtro.set(SIN_FILTRO); }
  verMas(): void {
    this.mas.pedir('tickets', this.params().set('offset', this.leidos()), (r) => {
      const ya = new Set(this.filas().map((t) => t.device_id + t.ticket_id));
      this.filas.update((l) => [...l, ...r.tickets.filter((t) => !ya.has(t.device_id + t.ticket_id))]);
      // Una página vacía dice que ya no hay: sin esto, «Ver más» se quedaría pidiendo lo mismo.
      this.leidos.set(r.tickets.length ? r.offset + r.tickets.length : Number.MAX_SAFE_INTEGER);
    });
  }

  cuando(t: TicketDelPanel): string { return cuandoFue(t.at, this.c.datos()!); }
  caja(t: TicketDelPanel): string { return nombreCaja(t); }
  cajera(t: TicketDelPanel): string { return quien(t); }
  pago(t: TicketDelPanel): string { return formas(t.formas); }
  estado(t: TicketDelPanel): (typeof ESTADO)[keyof typeof ESTADO] { return ESTADO[t.estado]; }
  abrir(t: TicketDelPanel): void { this.est.detalle.set({ k: 'ticket', device: t.device_id, ticket: t.ticket_id, seq: 0 }); }
}
