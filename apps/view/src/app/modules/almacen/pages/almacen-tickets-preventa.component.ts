import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, OnInit, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';
import { DatePickerModule } from 'primeng/datepicker';
import { filtrarPorBusqueda } from '@megadulces/ui-web';
import { folioDeLectura, folioDeTicketKepler, type PresaleTicketRow, type PresaleTicketsResponse } from '@megadulces/contracts';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { SegmentedComponent, type SegOption } from '../../../shared/components/segmented/segmented.component';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { todayMx } from '../../../core/utils/mx-date';
import { imprimirReimpresion } from '../components/ticket-reimpreso';
import { etiquetaDia, sumarDiasIso } from '../pedidos-por-dia';
import { PresaleTicketsService } from '../presale-tickets.service';
import { motivoHttp } from '../shared/http-motivo';
import { escribeFueraDelCampo } from '../teclas-revision';

const pesos = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const hora = new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', hour: 'numeric', minute: '2-digit', hour12: true });
/** Un toque, un papel: cuánto se queda apagado después de mandar a imprimir. */
const PAUSA_MS = 1500;

/** Lo buscado en cualquier día, cuando no está entre los del día que se ve. */
interface Fuera { q: string; estado: 'buscando' | 'listo' | 'error'; data: PresaleTicketRow[]; truncated: boolean; error: string | null }

/**
 * `[MCP.94]` **Reimprimir ticket**, para la caja de la ruta vecinal (David, 2026-12-30: «así como en Tickets de venta, pero más
 * simple para ellas»). Los tickets cobrados hoy, el último arriba, y un botón en cada uno. Un solo campo: el folio del ticket,
 * el PD- o el cliente; el lector entra ahí mismo y, si queda uno, Enter lo imprime.
 *
 * Lo que no está en el día que se ve se busca en cualquier día. Un código leído completo se imprime en cuanto aparece; un
 * nombre se enseña primero, porque puede ser un ticket de otro día.
 */
@Component({
  selector: 'app-almacen-tickets-preventa',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, DatePickerModule, LoadStateComponent, FreshnessPillComponent, MetricStripComponent, SegmentedComponent, SucursalPipe],
  host: { '(document:keydown)': 'alTeclado($event)' },
  template: `
    <div class="surf-page in tk-page">
      <header class="tk-top">
        <h1 class="tk-h1">Reimprimir ticket</h1>
        <app-freshness-pill measures="fetch" [since]="cargadoEn()" [staleAfterSec]="300"></app-freshness-pill>
        <button type="button" class="tk-btn tk-btn-ch" [disabled]="cargando()" (click)="cargar()"><i class="pi pi-refresh" [class.pi-spin]="cargando()" aria-hidden="true"></i> Actualizar</button>
      </header>

      <div class="tk-busca">
        <label class="tk-l" for="tk-q"><i class="pi pi-search" aria-hidden="true"></i> Escanea el ticket o escribe folio, pedido o cliente</label>
        <input #campo id="tk-q" class="tk-in" type="search" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search"
               aria-describedby="tk-aviso" [value]="texto()" (input)="escribir($any($event.target).value)" (keydown.enter)="alEnter($event)" (keydown.escape)="limpiar()" />
        <p class="tk-aviso" id="tk-aviso" role="status" [class.tk-mal]="aviso()?.mal" [class.tk-ok]="aviso() && !aviso()!.mal">
          @if (aviso(); as a) { <i class="pi" [class.pi-times-circle]="a.mal" [class.pi-check-circle]="!a.mal" aria-hidden="true"></i> <span>{{ a.texto }}</span> }
        </p>
      </div>

      @if (!fuera()) {
        <div class="tk-dias">
          <app-segmented class="tk-seg seg--lleno" [options]="pestanas()" [value]="dia()" ariaLabel="Día en que se cobró" (valueChange)="verDia($any($event))"></app-segmented>
          <p-datepicker [ngModel]="null" (ngModelChange)="elegirFecha($event)" [maxDate]="maxCalendario" [showIcon]="true" [readonlyInput]="true"
                        dateFormat="dd/mm/yy" placeholder="Otro día" appendTo="body" ariaLabel="Ver los tickets de otro día"></p-datepicker>
        </div>
      } @else {
        <button type="button" class="tk-btn tk-btn-ch" (click)="limpiar()"><i class="pi pi-arrow-left" aria-hidden="true"></i> Volver a los {{ delDia() }}</button>
      }

      @if (respuesta()?.scope === 'ninguno') {
        <p class="tk-banda" role="status"><i class="pi pi-info-circle" aria-hidden="true"></i> Tu usuario no tiene una sucursal asignada. Pide que te la asignen en Administración › Personas.</p>
      } @else {
        @if (!fuera() && respuesta()?.incomplete) {
          <p class="tk-banda" role="status"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> No se pudo leer Kepler: faltan totales y puede faltar algún ticket. Toca Actualizar.</p>
        }
        @if (cortada()) {
          <p class="tk-banda" role="status"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> Hay más tickets de los que se ven. Escribe el folio completo.</p>
        }

        <app-load-state [loading]="ocupada()" [error]="falla()" [isEmpty]="!filas().length" [skeletonRows]="5"
                        errorTitle="No se pudieron cargar los tickets" emptyIcon="pi-receipt" [emptyTitle]="vacio().titulo" [emptyHint]="vacio().pista"
                        [emptyCta]="vacio().boton" emptyCtaIcon="pi pi-search" (cta)="buscarFuera(texto())" (retry)="reintentar()">
          <app-metric-strip class="tk-cuantos" [items]="cuantos()" density="compact" [instant]="true" ariaLabel="Cuántos tickets se ven"></app-metric-strip>
          <ul class="tk-lista">
            @for (t of filas(); track t.ticket) {
              <li class="tk-fila">
                <span class="tk-hora">
                  @if (fuera()) { <span class="tk-fecha">{{ diaDe(t) }}</span> }
                  @if (t.charged_at) { <span>{{ horaDe(t.charged_at) }}</span> } @else { <span class="tk-gris">Sin hora</span> }
                </span>
                <span class="tk-quien">
                  <strong>{{ t.customer_name || 'Cliente sin nombre' }}</strong>
                  <span class="tk-folios"><span>{{ t.order_code }}</span> <span>Ticket {{ t.ticket }}</span>
                    @if (variasSucursales()) { <span class="tk-suc">{{ t.branch | sucursal }}</span> }</span>
                </span>
                <span class="tk-total">
                  @if (t.total_with_taxes !== null) { {{ dinero(t.total_with_taxes) }} <small>con impuestos</small> } @else { <span class="tk-gris">Sin dato</span> <small>total</small> }
                </span>
                <button type="button" class="tk-btn tk-imprimir" [class.tk-uno]="filas().length === 1 && !!texto()" [disabled]="imprimiendo() !== null"
                        [attr.aria-label]="'Reimprimir el ticket de ' + (t.customer_name || t.order_code)" (click)="imprimir(t)">
                  <i class="pi" [class.pi-print]="imprimiendo() !== t.ticket" [class.pi-spin]="imprimiendo() === t.ticket" [class.pi-spinner]="imprimiendo() === t.ticket" aria-hidden="true"></i> Reimprimir
                </button>
              </li>
            }
          </ul>
        </app-load-state>
      }
    </div>
  `,
  styles: [`
    :host { display: block; }
    .tk-page { max-width: 80rem; display: flex; flex-direction: column; gap: var(--sp-3); container-type: inline-size; }
    .tk-top { display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-2) var(--sp-3); }
    .tk-h1 { flex: 1 1 auto; margin: 0; font-size: var(--fs-h2); font-weight: 800; line-height: 1.2; color: var(--text-main); }
    .tk-cuantos { display: block; margin-bottom: var(--sp-2); }
    .tk-busca { display: flex; flex-direction: column; gap: var(--sp-1); }
    .tk-l { display: flex; align-items: center; gap: var(--sp-2); font-size: var(--fs-lg); font-weight: 700; color: var(--text-main); }
    .tk-in { width: 100%; min-height: 3.5rem; padding: 0 var(--sp-4); border: 2px solid var(--border-color); border-radius: var(--r-lg);
      background: var(--card-bg); color: var(--text-main); font-size: var(--fs-h3); }
    .tk-in:focus-visible { outline: 3px solid var(--focus-ring); outline-offset: 2px; }
    /* Siempre ocupa su renglón: el aviso no empuja la lista cuando ya vas a tocar un botón. */
    .tk-aviso { display: flex; align-items: baseline; gap: var(--sp-2); min-height: 1.75rem; margin: 0; font-size: var(--fs-lg); font-weight: 700; color: var(--text-main); }
    .tk-ok .pi { color: var(--ok-soft-fg); }
    .tk-mal { color: var(--bad-fg); }
    .tk-dias { display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-2); }
    /* Del tamaño de lo demás: el control compartido nace con letra chica. */
    .tk-seg { --tap-min: 2.75rem; --fs-xs: var(--fs-body); flex: 0 0 auto; }
    .tk-banda { display: flex; align-items: baseline; gap: var(--sp-2); margin: 0; padding: var(--sp-3); border: 1px solid var(--border-color);
      border-radius: var(--r-md); font-size: var(--fs-body); color: var(--text-main); }
    .tk-lista { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-2); }
    .tk-fila { display: grid; grid-template-columns: 7rem minmax(0, 1fr) auto auto; align-items: center; gap: var(--sp-2) var(--sp-4);
      padding: var(--sp-3) var(--sp-4); border: 1px solid var(--border-color); border-radius: var(--r-lg); background: var(--card-bg); color: var(--text-main); }
    .tk-hora { display: flex; flex-direction: column; font-size: var(--fs-lg); font-weight: 700; font-variant-numeric: tabular-nums; }
    .tk-fecha { font-size: var(--fs-body); }
    .tk-quien { display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0; }
    .tk-quien strong { font-size: var(--fs-lg); line-height: 1.25; overflow-wrap: anywhere; }
    .tk-folios { display: flex; flex-wrap: wrap; gap: 0 var(--sp-3); font-size: var(--fs-body); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .tk-total { font-size: var(--fs-h3); font-weight: 800; text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .tk-total small { display: block; font-size: var(--fs-sm); font-weight: 400; color: var(--text-muted); }
    .tk-gris { font-size: var(--fs-body); font-weight: 400; color: var(--text-muted); }
    .tk-btn { display: inline-flex; align-items: center; justify-content: center; gap: var(--sp-2); min-height: 3.5rem; padding: 0 var(--sp-5);
      border: 2px solid var(--border-color); border-radius: var(--r-lg); background: var(--card-bg); color: var(--text-main);
      font-size: var(--fs-lg); font-weight: 700; white-space: nowrap; cursor: pointer; }
    .tk-btn:hover:not(:disabled) { background: var(--surface-hover); }
    .tk-btn:focus-visible { outline: 3px solid var(--focus-ring); outline-offset: 2px; }
    .tk-btn:disabled { cursor: not-allowed; opacity: .6; }
    .tk-btn-ch { align-self: flex-start; min-height: 2.75rem; padding: 0 var(--sp-3); border-width: 1px; font-size: var(--fs-body); }
    /* Con uno solo, Enter lo imprime: ese botón es el principal. */
    .tk-uno { background: var(--action); border-color: var(--action); color: var(--action-ink); }
    .tk-uno:hover:not(:disabled) { background: var(--action-hover); border-color: var(--action-hover); }
    @container (max-width: 44rem) {
      .tk-fila { grid-template-columns: minmax(0, 1fr) auto; }
      .tk-quien { grid-column: 1 / -1; order: -1; }
      .tk-imprimir { grid-column: 1 / -1; }
      .tk-hora { flex-direction: row; gap: var(--sp-2); align-items: baseline; }
      .tk-fecha { font-size: inherit; }
    }
  `],
})
export class AlmacenTicketsPreventaComponent implements OnInit {
  private readonly api = inject(PresaleTicketsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly raiz = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly campo = viewChild.required<ElementRef<HTMLInputElement>>('campo');

  readonly texto = signal('');
  readonly aviso = signal<{ texto: string; mal: boolean } | null>(null);
  /** El folio que se está mandando a imprimir. Mientras tanto ningún botón imprime. */
  readonly imprimiendo = signal<string | null>(null);

  readonly respuesta = signal<PresaleTicketsResponse | null>(null);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly cargadoEn = signal<Date | null>(null);
  readonly fuera = signal<Fuera | null>(null);

  readonly maxCalendario = new Date();
  private readonly elegido = signal<string | null>(null);
  readonly hoy = computed(() => this.respuesta()?.today ?? todayMx());
  readonly dia = computed(() => this.elegido() ?? this.hoy());
  readonly delDia = computed(() => this.dia() === this.hoy() ? 'de hoy' : this.dia() === sumarDiasIso(this.hoy(), -1) ? 'de ayer' : `del ${etiquetaDia(this.dia(), this.hoy())}`);
  readonly pestanas = computed<SegOption[]>(() => {
    const hoy = this.hoy(), ayer = sumarDiasIso(hoy, -1), d = this.dia();
    const op: SegOption[] = [{ value: hoy, label: 'Hoy' }, { value: ayer, label: 'Ayer' }];
    return d === hoy || d === ayer ? op : [...op, { value: d, label: etiquetaDia(d, hoy) }];
  });

  /** Los del día que casan con lo escrito. Un código completo casa sólo con el suyo. */
  private readonly locales = computed<PresaleTicketRow[]>(() => {
    const filas = this.respuesta()?.data ?? [], t = this.texto();
    const codigo = codigoCompleto(t);
    if (codigo) return filas.filter((f) => f.ticket === codigo || f.order_code === codigo);
    return filtrarPorBusqueda(filas, t, (f) => [f.customer_name, f.ticket, f.order_code]);
  });
  readonly filas = computed<PresaleTicketRow[]>(() => this.fuera()?.data ?? this.locales());
  readonly ocupada = computed(() => { const f = this.fuera(); return f ? f.estado === 'buscando' : this.cargando() && !this.respuesta(); });
  readonly falla = computed(() => { const f = this.fuera(); return f ? f.error : this.respuesta() ? null : this.error(); });
  readonly cortada = computed(() => !!(this.fuera() ?? this.respuesta())?.truncated);
  readonly variasSucursales = computed(() => new Set(this.filas().map((f) => f.branch)).size > 1);
  /** Lo escrito, como se le enseña a la persona: del QR se lee una dirección larga y se muestra su folio. */
  private readonly buscado = computed(() => codigoCompleto(this.texto()) ?? this.texto().trim());
  readonly cuantos = computed<MetricStripItem[]>(() => {
    const f = this.fuera(), t = f ? f.q : this.buscado(), n = this.filas().length;
    return [{ label: `${n === 1 ? 'Ticket' : 'Tickets'} ${f ? 'de cualquier día' : this.delDia()}${t ? ` con «${t}»` : ''}`, value: String(n), format: 'text' }];
  });
  readonly vacio = computed<{ titulo: string; pista: string | null; boton: string | null }>(() => {
    const f = this.fuera(), t = this.buscado();
    if (f) return { titulo: `No hay ningún ticket con «${f.q}»`, pista: 'Aquí sólo salen los tickets de pedidos de ruta de tu sucursal.', boton: null };
    if (t) return { titulo: `Ningún ticket ${this.delDia()} con «${t}»`, pista: null, boton: 'Buscar en todos los días' };
    return { titulo: `No hay tickets ${this.delDia()}`, pista: 'Cuando cobres un pedido de ruta, su ticket aparece aquí.', boton: null };
  });

  private pidiendo: Subscription | null = null;
  private buscando: Subscription | null = null;
  private pausa: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    afterNextRender(() => this.alCampo());
    this.destroyRef.onDestroy(() => { if (this.pausa) clearTimeout(this.pausa); });
  }

  ngOnInit(): void { this.cargar(); }

  cargar(): void {
    this.pidiendo?.unsubscribe();
    this.cargando.set(true);
    this.error.set(null);
    this.pidiendo = this.api.delDia(this.elegido()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => { this.respuesta.set(r); this.cargando.set(false); this.cargadoEn.set(new Date()); },
      error: (e) => {
        const m = motivoHttp(e, 'cargar los tickets');
        this.cargando.set(false);
        this.error.set(m);
        // Con la lista a la vista no se borra: se dice que no se actualizó.
        if (this.respuesta()) this.aviso.set({ texto: m, mal: true });
      },
    });
  }

  verDia(d: string): void {
    if (!d || d === this.dia()) return;
    this.elegido.set(d === this.hoy() ? null : d);
    this.aviso.set(null);
    // Los del día anterior no se quedan a la vista bajo el nombre del nuevo.
    this.respuesta.set(null);
    this.cargar();
  }
  elegirFecha(d: Date | null): void {
    if (!(d instanceof Date) || Number.isNaN(d.getTime())) return;
    const dos = (n: number): string => String(n).padStart(2, '0');
    this.verDia(`${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`);
  }

  escribir(t: string): void {
    this.texto.set(t);
    this.aviso.set(null);
    this.cerrarFuera();
  }
  limpiar(): void {
    this.escribir('');
    this.alCampo();
  }

  /** El lector termina con Enter. Lee el campo, no la señal: escribe más rápido de lo que se pinta. */
  alEnter(ev: Event): void {
    ev.preventDefault();
    if ((ev as KeyboardEvent).repeat || this.imprimiendo()) return;
    const t = (ev.target as HTMLInputElement).value.trim();
    if (!t) return;
    if (t !== this.texto().trim()) this.escribir(t);
    const f = this.fuera();
    if (f?.estado === 'buscando') return;
    const filas = this.filas();
    if (filas.length === 1) { this.imprimir(filas[0]); return; }
    if (filas.length > 1) { this.aviso.set({ texto: `Salen ${filas.length} tickets: toca Reimprimir en el que buscas.`, mal: false }); return; }
    this.buscarFuera(t);
  }

  buscarFuera(texto: string): void {
    const codigo = codigoCompleto(texto);
    const q = codigo ?? texto.trim();
    if (!q) return;
    this.buscando?.unsubscribe();
    this.aviso.set(null);
    this.fuera.set({ q, estado: 'buscando', data: [], truncated: false, error: null });
    this.buscando = this.api.buscar(q).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.fuera.set({ q, estado: 'listo', data: r.data, truncated: r.truncated, error: null });
        if (codigo && r.data.length === 1) this.imprimir(r.data[0]);
      },
      error: (e) => this.fuera.set({ q, estado: 'error', data: [], truncated: false, error: motivoHttp(e, 'buscar el ticket') }),
    });
  }
  reintentar(): void {
    const f = this.fuera();
    if (f) this.buscarFuera(f.q); else this.cargar();
  }

  imprimir(t: PresaleTicketRow): void {
    if (this.imprimiendo()) return;
    this.imprimiendo.set(t.ticket);
    this.aviso.set(null);
    this.api.ticket(t.ticket).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        const salio = imprimirReimpresion(r);
        this.aviso.set(salio
          ? { texto: `Ticket de ${t.customer_name || t.order_code} enviado a la impresora.`, mal: false }
          : { texto: 'El navegador no dejó imprimir. Permite la impresión para este sitio.', mal: true });
        this.pausa = setTimeout(() => { this.imprimiendo.set(null); this.alCampo(); }, PAUSA_MS);
      },
      error: (e) => {
        this.imprimiendo.set(null);
        this.aviso.set({ texto: motivoHttp(e, 'reimprimir el ticket'), mal: true });
      },
    });
  }

  /** ↑ y ↓ recorren los botones; lo que escribe el lector con el foco en otro lado entra al campo. */
  alTeclado(ev: KeyboardEvent): void {
    const el = document.activeElement as HTMLElement | null;
    if (el && el !== document.body && !this.raiz.nativeElement.contains(el)) return;
    const campo = this.campo().nativeElement;
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      const paradas: HTMLElement[] = [campo, ...Array.from(this.raiz.nativeElement.querySelectorAll<HTMLElement>('.tk-imprimir'))];
      const i = el ? paradas.indexOf(el) : -1;
      const sig = i < 0 ? null : paradas[i + (ev.key === 'ArrowDown' ? 1 : -1)];
      if (sig) { ev.preventDefault(); sig.focus(); }
      return;
    }
    if (escribeFueraDelCampo(ev, el)) { campo.focus(); campo.select(); }
  }

  /** Al campo y con lo escrito marcado: el siguiente código lo reemplaza. En el teléfono no, que abriría el teclado. */
  private alCampo(): void {
    if (globalThis.matchMedia?.('(pointer: coarse)').matches) return;
    const c = this.campo().nativeElement;
    c.focus();
    c.select();
  }
  private cerrarFuera(): void {
    this.buscando?.unsubscribe();
    this.fuera.set(null);
  }

  dinero(n: number): string { return pesos.format(n); }
  horaDe(iso: string): string { return hora.format(new Date(iso)); }
  diaDe(t: PresaleTicketRow): string { return t.date ? etiquetaDia(t.date, this.hoy()) : 'Sin fecha'; }
}

/** El folio de un ticket o de un pedido, leído COMPLETO. A medio teclear no cuenta: «PD-2026-001» todavía es una búsqueda. */
export function codigoCompleto(texto: string): string | null {
  const digitos = texto.replace(/\D/g, '').length;
  return digitos >= 9 ? folioDeTicketKepler(texto) ?? folioDeLectura(texto) : null;
}
