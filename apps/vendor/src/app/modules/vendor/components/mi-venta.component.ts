import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, catchError, map, of, startWith, switchMap } from 'rxjs';
import { SELLER_SALES_MAX_DAYS, type SellerSalesProductsResponse, type SellerSalesResponse } from '@megadulces/contracts';
import { esSinSenal } from '../../../core/http/sin-senal';
import { MiVentaService, type PeriodoPedido } from '../mi-venta.service';
import { PERIODOS, cuantos, diaCorto, dinero, metaDe, rangoEnPalabras, renglonesPuente } from '../mi-venta';
import { hoyMx, sumarDias } from '../mis-pedidos-dia';

type Vista = 'dias' | 'clientes' | 'productos';
const VISTAS: readonly { id: Vista; texto: string }[] = [
  { id: 'dias', texto: 'Días' }, { id: 'clientes', texto: 'Clientes' }, { id: 'productos', texto: 'Productos' },
];
const hora = new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit', hour12: false });

/** Lo que se le dice si no cargó: qué pasó y qué hacer, sin el texto del servidor. */
const porQue = (e: unknown): string => {
  if (esSinSenal(e)) return 'Sin señal. Toca Reintentar cuando vuelva.';
  return (e as { status?: number })?.status === 403 ? 'Tu usuario no tiene permiso para ver esto. Pídeselo a tu supervisor.' : 'No se pudo cargar tu venta. Toca Reintentar.';
};

/**
 * `[MCP.92]` **Mi venta**: la tercera pestaña de «Pedidos». Contesta, en orden: cuánto llevo y cuánto me falta para la meta,
 * por qué no es lo mismo que levanté, y qué días, a quién y qué vendí. Sólo consulta y sólo lo suyo.
 */
@Component({
  selector: 'app-vendor-mi-venta',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="mv-head">
      <div>
        <h1>Mi venta</h1>
        <span class="mv-sub">@if (data(); as d) { {{ rango(d) }} · {{ edad(d) }} } @else { Lo cobrado en Kepler }</span>
      </div>
      <button type="button" class="mv-ref" (click)="recargar()" [disabled]="cargando()" aria-label="Actualizar">
        <i class="pi pi-refresh" [class.pi-spin]="cargando()" aria-hidden="true"></i>
      </button>
    </header>

    <div class="mv-per" role="group" aria-label="Periodo">
      @for (p of periodos; track p.id) {
        <button type="button" [class.on]="pedido().period === p.id && !eligiendo()" [attr.aria-pressed]="pedido().period === p.id && !eligiendo()" (click)="elegir(p.id)">{{ p.texto }}</button>
      }
      <button type="button" [class.on]="pedido().period === 'custom' || eligiendo()" [attr.aria-expanded]="eligiendo()" (click)="eligiendo.set(!eligiendo())">
        <i class="pi pi-calendar" aria-hidden="true"></i> Otras fechas
      </button>
    </div>
    @if (eligiendo()) {
      <div class="mv-card mv-fechas">
        <label>Desde <input type="date" [value]="desde()" [max]="hoy()" (change)="desde.set($any($event.target).value)" /></label>
        <label>Hasta <input type="date" [value]="hasta()" [min]="desde()" [max]="hoy()" (change)="hasta.set($any($event.target).value)" /></label>
        @if (malasFechas(); as m) { <p class="mv-nota" role="status">{{ m }}</p> }
        <button type="button" class="mv-ver" [disabled]="!!malasFechas()" (click)="verFechas()">Ver fechas</button>
      </div>
    }

    @if (error(); as e) {
      <div class="mv-card mv-err" role="alert">
        <i class="pi pi-exclamation-triangle" aria-hidden="true"></i><span>{{ e }}</span>
        <button type="button" (click)="recargar()">Reintentar</button>
      </div>
    }
    @if (cargando() && !data()) {
      <div class="mv-skel" aria-busy="true" aria-label="Cargando tu venta"><div></div><div></div><div></div></div>
    }

    @if (data(); as d) {
      <div class="mv-todo" [class.mv-viejo]="cargando()">
      <section class="mv-card">
        <span class="mv-sub">Cobrado en Kepler, con impuestos</span>
        @if (d.collected.amount !== null) {
          <b class="mv-big">{{ dinero(d.collected.amount) }}</b>
          @if (meta(); as m) {
            <div class="mv-bar" role="img" [attr.aria-label]="m.pct + ' % de tu meta'"><i [style.width.%]="m.ancho"></i></div>
            <div class="mv-l"><span><b>{{ m.pct }} %</b> de tu meta de <span class="num">{{ m.meta }}</span></span></div>
            <div class="mv-l"><b>{{ m.falta }}</b><span class="mv-sub">{{ m.cierre }}</span></div>
          } @else if (d.fortnight) {
            <span class="mv-sub">Sin meta capturada en esta catorcena.</span>
          }
          <span class="mv-sub">{{ cuantos(d.collected.tickets, 'ticket', 'tickets') }} · {{ cuantos(d.collected.customers, 'cliente', 'clientes') }}</span>
        } @else {
          <b class="mv-big mv-sin">Sin dato</b>
          <span class="mv-sub">{{ d.collected.unmeasured_reason }}</span>
          <div class="mv-r"><span>Levantaste<small>{{ cuantos(d.raised.orders, 'pedido', 'pedidos') }}</small></span><b class="num">{{ dinero(d.raised.amount) }}</b></div>
        }
      </section>

      @if (d.bridge && d.collected.amount !== null) {
        <section class="mv-card" aria-label="De lo que levantaste a lo cobrado">
          @for (r of puente(); track r.clave) {
            <div class="mv-r"><span>{{ r.texto }}<small>{{ r.detalle }}</small></span><span class="num" [class.mv-f]="r.clave === 'raised'">{{ r.monto }}</span></div>
          }
          <div class="mv-r mv-t"><span>Cobrado</span><span class="num">{{ dinero(d.collected.amount) }}</span></div>
        </section>

        <div class="mv-seg" role="group" aria-label="Ver la venta por">
          @for (v of vistas; track v.id) {
            <button type="button" [class.on]="vista() === v.id" [attr.aria-pressed]="vista() === v.id" (click)="verPor(v.id)">{{ v.texto }}</button>
          }
        </div>
        <section class="mv-card">
          @switch (vista()) {
            @case ('dias') {
              @for (x of d.days; track x.date) {
                <div class="mv-dia">
                  <button type="button" (click)="abrirDia(x.date)" [attr.aria-expanded]="diaAbierto() === x.date">
                    <span>{{ diaCorto(x.date) }}</span>
                    <span class="mv-bar" aria-hidden="true"><i [style.width.%]="ancho(x.amount)"></i></span>
                    <b class="num">{{ dinero(x.amount) }}</b>
                    <i class="pi" [class.pi-chevron-up]="diaAbierto() === x.date" [class.pi-chevron-down]="diaAbierto() !== x.date" aria-hidden="true"></i>
                  </button>
                  @if (diaAbierto() === x.date) {
                    <div class="mv-det">
                      @for (t of x.tickets; track $index) {
                        <div class="mv-r"><span>{{ t.customer_name || 'Sin cliente en el ticket' }}<small class="num">{{ t.linked ? '' : 'Ticket ' }}{{ t.folio }}</small></span>
                          <span class="mv-m"><b class="num">{{ dinero(t.amount) }}</b><small>Cobrado</small></span></div>
                      }
                      @if (x.pending.length) {
                        <h3>Levantados ese día sin cobro ligado</h3>
                        @for (t of x.pending; track t.folio) {
                          <div class="mv-r"><span>{{ t.customer_name || 'Cliente sin nombre' }}<small class="num">{{ t.folio }}</small></span>
                            <span class="mv-m"><span class="num">{{ dinero(t.amount) }}</span><small>Sin cobro ligado</small></span></div>
                        }
                      }
                    </div>
                  }
                </div>
              } @empty { <p class="mv-vacio">No hay venta cobrada ni pedidos por cobrar en estas fechas.</p> }
            }
            @case ('clientes') {
              @for (c of d.customers; track c.key) {
                <div class="mv-r"><span>{{ c.name || 'Sin cliente en el ticket' }}<small>{{ cuantos(c.tickets, 'ticket', 'tickets') }}</small></span><b class="num">{{ dinero(c.amount) }}</b></div>
              } @empty { <p class="mv-vacio">No hay venta cobrada en estas fechas.</p> }
              @if (d.customers.length) { <div class="mv-r mv-t"><span>Cobrado</span><span class="num">{{ dinero(d.collected.amount) }}</span></div> }
            }
            @case ('productos') {
              @if (errorProductos(); as e) {
                <div class="mv-err" role="alert"><span>{{ e }}</span><button type="button" (click)="pedirProductos()">Reintentar</button></div>
              } @else if (productos(); as p) {
                @if (p.total === null) { <p class="mv-vacio">{{ p.unmeasured_reason }}</p> } @else {
                  @for (x of p.products; track x.sku + '|' + x.unit) {
                    <div class="mv-r"><span>{{ x.name || x.sku }}<small>{{ x.qty }} {{ x.unit || '' }}</small></span><b class="num">{{ dinero(x.amount) }}</b></div>
                  } @empty { <p class="mv-vacio">No hay venta cobrada en estas fechas.</p> }
                  @if (p.unexplained) { <div class="mv-r"><span>Sin producto en el ticket<small>redondeos y tickets sin renglones</small></span><span class="num">{{ dinero(p.unexplained) }}</span></div> }
                  @if (p.products.length || p.unexplained) { <div class="mv-r mv-t"><span>Cobrado</span><span class="num">{{ dinero(p.total) }}</span></div> }
                }
              } @else {
                <div class="mv-skel" aria-busy="true" aria-label="Cargando productos"><div></div><div></div></div>
              }
            }
          }
        </section>
      }
      </div>
    }
  `,
  styles: [`
    :host { display: block; }
    .num { font-family: var(--font-mono); font-variant-numeric: tabular-nums; white-space: nowrap; }
    .mv-head { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--sp-2); margin-bottom: var(--sp-2); }
    .mv-head h1 { margin: 0; font-size: var(--fs-h2); font-weight: 800; }
    .mv-sub { font-size: var(--fs-sm); color: var(--text-muted); }
    .mv-ref { width: var(--tap-min); height: var(--tap-min); border: 1px solid var(--border-color); border-radius: var(--r-md); background: var(--card-bg); color: var(--text-main); }
    .mv-per { display: flex; gap: var(--sp-2); overflow-x: auto; padding-bottom: var(--sp-2); }
    .mv-per button { flex: none; min-height: var(--tap-min); padding: 0 var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-pill);
      background: var(--card-bg); color: var(--text-main); font-family: inherit; font-size: var(--fs-sm); font-weight: 600; }
    .mv-per button.on { background: var(--overlay-selected); border-color: var(--text-main); font-weight: 800; }
    .mv-todo { display: flex; flex-direction: column; gap: var(--sp-3); }
    .mv-viejo { opacity: 0.6; }
    .mv-card { display: flex; flex-direction: column; gap: var(--sp-1); padding: var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-lg); background: var(--card-bg); }
    .mv-fechas { display: grid; grid-template-columns: 1fr 1fr; gap: var(--sp-2); margin-bottom: var(--sp-3); }
    .mv-fechas label { display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .mv-fechas input { min-width: 0; min-height: var(--tap-min); padding: 0 var(--sp-2); border: 1px solid var(--border-color); border-radius: var(--r-md);
      background: var(--card-bg); color: var(--text-main); font-family: inherit; font-size: var(--fs-lg); }
    .mv-nota, .mv-ver { grid-column: 1 / -1; margin: 0; font-size: var(--fs-sm); }
    .mv-ver { min-height: var(--tap-min); border: 0; border-radius: var(--r-md); background: var(--action); color: var(--action-ink); font-family: inherit; font-weight: 700; }
    .mv-ver:disabled { opacity: 0.5; }
    .mv-big { font-family: var(--font-mono); font-size: var(--fs-h1); font-weight: 800; font-variant-numeric: tabular-nums; }
    .mv-sin { color: var(--text-muted); font-family: inherit; font-size: var(--fs-h2); }
    .mv-bar { display: block; height: var(--sp-2); border-radius: var(--r-pill); background: var(--overlay-active); overflow: hidden; }
    .mv-bar i { display: block; height: 100%; border-radius: inherit; background: var(--text-main); }
    .mv-l { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: var(--sp-1) var(--sp-2); font-size: var(--fs-body); }
    .mv-r { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3); padding: var(--sp-2) 0; border-bottom: 1px solid var(--border-color); font-size: var(--fs-body); }
    .mv-r:last-child { border-bottom: 0; }
    .mv-r > span:first-child { min-width: 0; overflow-wrap: anywhere; }
    .mv-r small { display: block; font-size: var(--fs-xs); color: var(--text-muted); }
    .mv-m { text-align: right; }
    .mv-f, .mv-t { font-weight: 800; }
    .mv-seg { display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--sp-1); padding: var(--sp-1); border: 1px solid var(--border-color); border-radius: var(--r-md); background: var(--card-bg); }
    .mv-seg button { min-height: var(--tap-min); border: 0; border-radius: var(--r-sm); background: transparent; color: var(--text-muted); font-family: inherit; font-size: var(--fs-body); font-weight: 600; }
    .mv-seg button.on { background: var(--overlay-selected); color: var(--text-main); font-weight: 800; }
    .mv-dia { border-bottom: 1px solid var(--border-color); }
    .mv-dia:last-child { border-bottom: 0; }
    .mv-dia > button { display: grid; grid-template-columns: 6rem 1fr auto 1rem; align-items: center; gap: var(--sp-2); width: 100%; min-height: var(--tap-min); padding: 0; border: 0;
      background: transparent; color: var(--text-main); font-family: inherit; font-size: var(--fs-body); text-align: left; }
    .mv-det { padding: 0 0 var(--sp-2) var(--sp-3); }
    .mv-det h3 { margin: var(--sp-2) 0 0; font-size: var(--fs-xs); color: var(--text-muted); }
    .mv-vacio { margin: 0; padding: var(--sp-3) 0; color: var(--text-muted); font-size: var(--fs-body); text-align: center; }
    .mv-err { display: flex; flex-direction: row; align-items: center; gap: var(--sp-2); margin-bottom: var(--sp-3); font-size: var(--fs-sm); }
    .mv-err button { margin-left: auto; min-height: var(--tap-min); padding: 0 var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md); background: var(--card-bg); color: var(--text-main); font-family: inherit; }
    .mv-skel { display: flex; flex-direction: column; gap: var(--sp-3); }
    .mv-skel div { height: 6rem; border-radius: var(--r-lg); background: var(--overlay-active); }
    button { cursor: pointer; }
    button:focus-visible, input:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
  `],
})
export class VendorMiVentaComponent implements OnInit {
  private readonly api = inject(MiVentaService);
  private readonly destroyRef = inject(DestroyRef);

  readonly periodos = PERIODOS;
  readonly vistas = VISTAS;
  readonly dinero = dinero;
  readonly diaCorto = diaCorto;
  readonly cuantos = cuantos;
  readonly rango = rangoEnPalabras;

  readonly pedido = signal<PeriodoPedido>({ period: 'fortnight' });
  readonly data = signal<SellerSalesResponse | null>(null);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly productos = signal<SellerSalesProductsResponse | null>(null);
  readonly errorProductos = signal<string | null>(null);
  readonly vista = signal<Vista>('dias');
  readonly diaAbierto = signal<string | null>(null);

  readonly hoy = signal(hoyMx());
  readonly eligiendo = signal(false);
  readonly desde = signal(sumarDias(hoyMx(), -6));
  readonly hasta = signal(hoyMx());
  readonly malasFechas = computed<string | null>(() => {
    const [a, b] = [this.desde(), this.hasta()];
    if (!a || !b) return 'Elige desde y hasta qué día.';
    if (a > b) return 'La fecha «desde» va antes que «hasta».';
    if (b > this.hoy()) return 'Ese día todavía no llega.';
    return b > sumarDias(a, SELLER_SALES_MAX_DAYS - 1) ? `Elige ${SELLER_SALES_MAX_DAYS} días o menos.` : null;
  });

  readonly meta = computed(() => { const d = this.data(); return d ? metaDe(d) : null; });
  readonly puente = computed(() => { const b = this.data()?.bridge; return b ? renglonesPuente(b) : []; });
  private readonly mayor = computed(() => Math.max(1, ...(this.data()?.days ?? []).map((x) => x.amount)));

  /** `switchMap`: si cambia de periodo a media carga, la respuesta vieja no pisa a la nueva. */
  private readonly pedir = new Subject<PeriodoPedido>();
  private readonly pedirProd = new Subject<PeriodoPedido | null>();

  ngOnInit(): void {
    this.pedir.pipe(
      switchMap((p) => this.api.venta(p).pipe(
        map((d) => ({ d, e: null as string | null })),
        catchError((e: unknown) => of({ d: null, e: porQue(e) })),
        startWith(null),
      )),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe((r) => {
      this.cargando.set(!r);
      if (!r) return;
      this.error.set(r.e);
      if (r.d) this.data.set(r.d);
    });
    this.pedirProd.pipe(
      switchMap((p) => (p ? this.api.productos(p).pipe(
        map((d) => ({ d, e: null as string | null })),
        catchError((e: unknown) => of({ d: null, e: porQue(e) })),
      ) : of({ d: null, e: null }))),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe((r) => { this.productos.set(r.d); this.errorProductos.set(r.e); });
    this.recargar();
  }

  elegir(period: PeriodoPedido['period']): void { this.eligiendo.set(false); this.cambiar({ period }); }

  verFechas(): void {
    if (this.malasFechas()) return;
    this.eligiendo.set(false);
    this.cambiar({ period: 'custom', from: this.desde(), to: this.hasta() });
  }

  /** Otro periodo: lo del anterior se quita, para que ninguna cifra quede bajo un periodo que no es el suyo. */
  private cambiar(p: PeriodoPedido): void {
    this.pedido.set(p);
    this.data.set(null);
    this.diaAbierto.set(null);
    this.recargar();
  }

  recargar(): void {
    this.hoy.set(hoyMx());
    this.error.set(null);
    this.pedir.next(this.pedido());
    if (this.vista() === 'productos') this.pedirProductos(); else this.pedirProd.next(null);
  }

  verPor(v: Vista): void {
    this.vista.set(v);
    if (v === 'productos' && !this.productos()) this.pedirProductos();
  }

  pedirProductos(): void {
    this.productos.set(null);
    this.errorProductos.set(null);
    this.pedirProd.next(this.pedido());
  }

  abrirDia(f: string): void { this.diaAbierto.update((d) => (d === f ? null : f)); }
  ancho(n: number): number { return Math.max(0, (n / this.mayor()) * 100); }

  /** De cuándo es la venta de Kepler, no de cuándo contestó el servidor. */
  edad(d: SellerSalesResponse): string {
    const f = d.freshness;
    if (!f.data_as_of) return 'sin hora de actualización';
    return f.stale && f.age_human ? `actualizado hace ${f.age_human}` : `actualizado ${hora.format(new Date(f.data_as_of))}`;
  }
}
