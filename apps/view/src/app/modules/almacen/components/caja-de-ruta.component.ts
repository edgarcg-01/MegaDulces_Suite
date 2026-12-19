import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, EventEmitter, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ConfirmationService } from 'primeng/api';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { SelectModule } from 'primeng/select';
import type { PresaleRegisterOpenRequest, PresaleRegisterStatus } from '@megadulces/contracts';
import { warehouseName } from '@megadulces/contracts';
import { encuestarVisible } from '../../../core/utils/poll-visible';
import { uuidV4 } from '../../../core/utils/uuid';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { SegmentedComponent, type SegOption } from '../../../shared/components/segmented/segmented.component';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { AlmacenPreventaService } from '../almacen-preventa.service';
import { CorteDeRutaComponent } from './corte-de-ruta.component';
import {
  capturaDe, errorDeAbrir, errorDeEstado, faltaEnCaptura, pesosDeTexto, resultadoDeAbrir, type CapturaApertura, type ResultadoApertura,
} from './caja-de-ruta.logica';

const pesos = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
/** Lo mismo con lo que la píldora marca el dato como viejo. */
const CADA_MS = 300_000;
const dia = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short' });

/**
 * PrimeNG cierra el emisor en el primer toque y el segundo truena: la encargada veía «Algo falló en esta pantalla» justo
 * después de abrir bien. Este no se cierra; que no se abra dos veces lo cuida `abrir()`.
 */
function alConfirmar<T>(hacer: () => void): EventEmitter<T> {
  const e = new EventEmitter<T>();
  e.subscribe(hacer);
  e.unsubscribe = () => undefined;
  return e;
}

/**
 * `[MCP.71]` — **Caja de la ruta**: la encargada en turno la abre en Kepler desde Revisión de pedidos, sin ir a Kepler
 * (anexo TK de MCP, §19). Contesta una pregunta: «¿la caja ya está abierta?». Si no, pide a quién se le entrega y UN botón.
 *
 * La caja, el fondo y los límites llegan propuestos: se confirman, no se teclean. El fondo no se edita aquí: es el mismo en
 * todas las sucursales y lo cambia Edgar (D-71.3). Con la caja abierta, «Revisar corte» muestra si cuadra antes de cortar
 * (F2b, anexo TK §22); el corte se sigue haciendo en Kepler, y se dice.
 */
@Component({
  selector: 'app-caja-de-ruta',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, ConfirmDialogModule, SelectModule, LoadStateComponent, FreshnessPillComponent, SegmentedComponent, SucursalPipe, CorteDeRutaComponent],
  providers: [ConfirmationService],
  template: `
    <p-confirmdialog key="caja-de-ruta" [style]="{ width: '30rem', maxWidth: 'calc(100vw - 2rem)' }" />
    <section class="cr" aria-labelledby="cr-h">
      <header class="cr-top">
        <h2 #titulo class="cr-h" id="cr-h" tabindex="-1">Caja de la ruta @if (sucursal() ?? estado()?.branch; as b) { <span class="cr-suc">{{ b | sucursal }} @if (estado()?.register; as r) { · caja {{ r }} }</span> }</h2>
        @if (preguntadoEn()) { <app-freshness-pill measures="fetch" [since]="preguntadoEn()" [staleAfterSec]="300"></app-freshness-pill> }
      </header>
      <p class="cr-oculto" role="status" aria-live="polite">{{ anuncio() }}</p>

      @if (resultado(); as r) {
        <div #res tabindex="-1" class="cr-aviso" [class.cr-ok]="r.tono === 'ok'" [class.cr-mal]="r.tono === 'mal'" [class.cr-duda]="r.tono === 'duda'">
          <b><i class="pi" [class.pi-check-circle]="r.tono === 'ok'" [class.pi-times-circle]="r.tono === 'mal'" [class.pi-exclamation-triangle]="r.tono === 'duda'" [class.pi-info-circle]="r.tono === 'nota'" aria-hidden="true"></i> {{ r.titulo }}</b>
          @if (r.motivos.length) { <ul>@for (m of r.motivos; track m) { <li>{{ m }}</li> }</ul> }
        </div>
      }

      @if (todas().length > 1) {
        <div class="cr-campo cr-corto">
          <label for="cr-suc">Sucursal</label>
          <p-select inputId="cr-suc" [options]="sucursales()" optionLabel="label" optionValue="value" placeholder="Elige la sucursal"
                    appendTo="body" [ngModel]="sucursal()" [disabled]="abriendo()" (ngModelChange)="elegirSucursal($event)"></p-select>
        </div>
      }

      <app-load-state [loading]="cargando()" [error]="error()" [isEmpty]="false" [skeletonRows]="2"
                      errorTitle="No se pudo preguntar por la caja" (retry)="preguntar(false, true)">
        @if (estado(); as s) {
          @if (s.opening; as a) {
            <p class="cr-abierta">
              <i class="pi" [class.pi-check-circle]="s.state === 'abierta_hoy'" [class.pi-exclamation-triangle]="s.state !== 'abierta_hoy'" aria-hidden="true"></i>
              @if (s.state === 'abierta_hoy') { <b>Abierta</b> } @else { <b>Falta el corte del {{ fecha(a.opened_on) }}</b> }
              <span>cobra {{ a.cashier_name || a.cashier_code }} · desde las {{ a.opened_at.slice(0, 5) }} del {{ fecha(a.opened_on) }} · apertura {{ a.number }}</span>
            </p>
            @if (s.state !== 'abierta_hoy') { <ul class="cr-motivos">@for (m of s.reasons; track m) { <li>{{ m }}</li> }</ul> }
            <button type="button" class="cr-btn cr-btn-corte" aria-controls="cr-corte" [attr.aria-expanded]="verCorte()" (click)="alternarCorte(a.number)">
              <i class="pi" [class.pi-chevron-down]="!verCorte()" [class.pi-chevron-up]="verCorte()" aria-hidden="true"></i> {{ verCorte() ? 'Ocultar corte' : 'Revisar corte' }}
            </button>
            @if (verCorte()) { <app-corte-de-ruta id="cr-corte" [branch]="s.branch" [apertura]="a.number"></app-corte-de-ruta> }
          } @else if (!s.can_open && (s.branch || !todas().length)) {
            <ul class="cr-motivos">@for (m of s.reasons; track m) { <li>{{ m }}</li> }</ul>
          } @else if (s.can_open && !enDuda()) {
            <form class="cr-form" (submit)="$event.preventDefault(); pedirConfirmacion()">
              <div class="cr-campo cr-ancho">
                <label for="cr-cajera">Quién va a cobrar</label>
                <p-select inputId="cr-cajera" name="cajera" [options]="cajeras()" optionLabel="label" optionValue="value" [filter]="true" filterBy="label"
                          placeholder="Elige a la cajera" emptyFilterMessage="Nadie con ese nombre o clave" appendTo="body"
                          [ngModel]="captura().cajera" (ngModelChange)="cambiar({ cajera: $event })"></p-select>
              </div>
              <div class="cr-campo">
                <span class="cr-et">Turno</span>
                <app-segmented [options]="turnos" [value]="captura().turno" ariaLabel="Turno" (valueChange)="cambiar({ turno: $any($event) })"></app-segmented>
              </div>
              <div class="cr-campo">
                <label for="cr-aviso">Avisar retiro al llegar a</label>
                <input id="cr-aviso" name="aviso" type="text" inputmode="decimal" autocomplete="off" [value]="captura().aviso"
                       (input)="cambiar({ aviso: $any($event.target).value })" aria-describedby="cr-falta" />
              </div>
              <div class="cr-campo">
                <label for="cr-maximo">Máximo en caja</label>
                <input id="cr-maximo" name="maximo" type="text" inputmode="decimal" autocomplete="off" [value]="captura().maximo"
                       (input)="cambiar({ maximo: $any($event.target).value })" aria-describedby="cr-falta" />
              </div>
              <p class="cr-fondo cr-ancho">Fondo que le entregas: <b>{{ dinero(s.proposal?.fund) }}</b></p>
              <p class="cr-falta cr-ancho" id="cr-falta">@if (falta(); as f) { <i class="pi pi-exclamation-circle" aria-hidden="true"></i> {{ f }} }</p>
              <button #abrirBtn type="submit" class="cr-btn cr-btn-ok cr-ancho" [disabled]="!!falta() || abriendo()">
                @if (abriendo()) { <i class="pi pi-spin pi-spinner" aria-hidden="true"></i> Abriendo en Kepler } @else { Abrir caja {{ s.register }} }
              </button>
            </form>
          }
          @if ((!s.can_open || enDuda()) && (s.branch || !todas().length)) {
            <button type="button" class="cr-btn cr-btn-2" (click)="preguntar(false, true)"><i class="pi pi-refresh" aria-hidden="true"></i> Volver a preguntar</button>
          }
        }
      </app-load-state>
    </section>
  `,
  styles: [`
    :host { display: block; }
    .cr { display: flex; flex-direction: column; gap: var(--sp-3); padding: var(--sp-4); margin-bottom: var(--sp-3);
      border: 1px solid var(--border-color); border-radius: var(--r-xl); background: var(--card-bg); color: var(--text-main); font-size: var(--fs-body); }
    app-load-state { display: flex; flex-direction: column; gap: var(--sp-3); }
    .cr-top { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3); }
    .cr-h { margin: 0; font-size: var(--fs-lg); font-weight: 700; }
    .cr-suc { font-size: var(--fs-body); font-weight: 400; color: var(--text-muted); }
    .cr-oculto { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    .cr-abierta { margin: 0; display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--sp-1) var(--sp-2); font-variant-numeric: tabular-nums; }
    .cr-abierta b { font-size: var(--fs-lg); }
    .cr-motivos, .cr-aviso ul { margin: 0; padding-left: var(--sp-5); display: flex; flex-direction: column; gap: var(--sp-1); }
    .cr-aviso { display: flex; flex-direction: column; gap: var(--sp-2); padding: var(--sp-3) var(--sp-4); border: 1px solid var(--border-color); border-radius: var(--r-lg); }
    .cr-aviso:focus-visible { outline: 3px solid var(--focus-ring); outline-offset: 2px; }
    .cr-ok { background: var(--ok-soft-bg); color: var(--ok-soft-fg); border-color: transparent; }
    .cr-mal { color: var(--bad-fg); border-color: var(--bad-border); }
    .cr-duda b { color: var(--warn-soft-fg); }
    .cr-form { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr)); gap: var(--sp-3) var(--sp-4); align-items: start; max-width: 44rem; }
    .cr-ancho { grid-column: 1 / -1; }
    .cr-campo { display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0; }
    .cr-campo label, .cr-et { font-weight: 600; }
    .cr-campo app-segmented { min-height: 2.75rem; display: flex; align-items: center; }
    .cr-campo input[inputmode] { min-height: 2.75rem; padding: 0 var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-lg);
      background: var(--card-bg); color: var(--text-main); font-size: var(--fs-lg); font-variant-numeric: tabular-nums; text-align: right; }
    .cr-campo input[inputmode]:focus-visible { outline: 3px solid var(--focus-ring); outline-offset: 2px; }
    .cr-fondo { margin: 0; font-size: var(--fs-lg); font-variant-numeric: tabular-nums; }
    .cr-falta { margin: 0; min-height: 1.25rem; color: var(--bad-fg); font-weight: 600; }
    .cr-btn { display: flex; align-items: center; justify-content: center; gap: var(--sp-2); min-height: 3rem; width: 100%; max-width: 44rem; padding: 0 var(--sp-4);
      border: 1px solid var(--border-color); border-radius: var(--r-lg); background: var(--card-bg); color: var(--text-main); font-size: var(--fs-lg); font-weight: 700; cursor: pointer; }
    .cr-btn-2, .cr-btn-corte { width: auto; align-self: flex-start; min-height: 2.75rem; font-size: var(--fs-body); }
    .cr-corto { max-width: 22rem; }
    .cr-btn:focus-visible { outline: 3px solid var(--focus-ring); outline-offset: 2px; }
    .cr-btn:disabled { cursor: not-allowed; opacity: .6; }
    .cr-btn-ok { background: var(--action); border-color: var(--action); color: var(--action-ink); }
    .cr-btn-ok:hover:not(:disabled) { background: var(--action-hover); border-color: var(--action-hover); }
  `],
})
export class CajaDeRutaComponent {
  private readonly api = inject(AlmacenPreventaService);
  private readonly confirm = inject(ConfirmationService);
  private readonly destroyRef = inject(DestroyRef);

  readonly estado = signal<PresaleRegisterStatus | null>(null);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly preguntadoEn = signal<Date | null>(null);
  readonly captura = signal<CapturaApertura>({ cajera: null, turno: '01', aviso: '', maximo: '' });
  readonly abriendo = signal(false);
  readonly resultado = signal<ResultadoApertura | null>(null);
  readonly anuncio = signal('');

  readonly falta = computed(() => faltaEnCaptura(this.captura()));
  readonly turnos: SegOption[] = [{ value: '01', label: '01' }, { value: '02', label: '02' }];
  /** Las de su alcance: al elegir una, la respuesta ya sólo trae ésa. */
  readonly todas = signal<string[]>([]);
  /** Con una apertura sin aclarar no se ofrece abrir: primero se vuelve a preguntar. */
  readonly enDuda = computed(() => this.resultado()?.tono === 'duda');
  readonly sucursales = computed(() => this.todas().map((value) => ({ value, label: warehouseName(value) || value })));
  readonly cajeras = computed(() => (this.estado()?.proposal?.cashiers ?? []).map((c) => ({ value: c.code, label: `${c.name} · ${c.code}` })));

  private readonly resEl = viewChild<ElementRef<HTMLElement>>('res');
  private readonly tituloEl = viewChild<ElementRef<HTMLElement>>('titulo');
  private readonly botonEl = viewChild<ElementRef<HTMLButtonElement>>('abrirBtn');
  /** `[MCP.71] F2b` El corte se revisa a pedido: es lo último del turno, y abierto desde la mañana sólo diría «sin conteo». */
  private readonly corteDe = signal<number | null>(null);
  /** Sólo el del turno que se ve: si el turno cambia, se cierra solo. */
  readonly verCorte = computed(() => this.corteDe() != null && this.corteDe() === this.estado()?.opening?.number);
  alternarCorte(apertura: number): void { this.corteDe.set(this.verCorte() ? null : apertura); }
  /** La que eligió quien tiene varias. */
  readonly sucursal = signal<string | null>(null);
  private turno = 0;
  /** La encargada cambió algo: volver a preguntar no se lo borra. Lo que nadie tocó sí se vuelve a proponer. */
  private tocada = false;

  constructor() {
    this.preguntar();
    // A mediodía se hizo el corte, o la pantalla se quedó prendida de un día para otro.
    encuestarVisible(CADA_MS, () => {
      if (!this.abriendo() && !this.cargando() && !document.querySelector('.p-dialog')) this.preguntar(true, false, true);
    });
  }

  dinero(n: number | null | undefined): string { return n == null ? 'sin registrar' : pesos.format(Number(n)); }
  /** «2026-12-16» → «16 dic», sin pasar por UTC. */
  fecha(iso: string): string {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
    return m ? dia.format(new Date(+m[1], +m[2] - 1, +m[3])) : iso;
  }
  cambiar(c: Partial<CapturaApertura>): void { this.tocada = true; this.captura.update((x) => ({ ...x, ...c })); }
  elegirSucursal(s: string | null): void { this.sucursal.set(s); this.estado.set(null); this.tocada = false; this.preguntar(); }

  /**
   * No escribe. `conservar` deja a la vista el resultado de abrir; `aMano`, la encargada lo pidió: se le dice qué contestó;
   * `callada`, por detrás: sin esqueleto, y si falla queda lo que había con su edad.
   */
  preguntar(conservar = false, aMano = false, callada = false): void {
    const turno = ++this.turno;
    const habiaDuda = aMano && this.enDuda();
    if (!callada) this.cargando.set(true);
    this.error.set(null);
    if (!conservar) this.resultado.set(null);
    this.api.registerStatus(this.sucursal()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (s) => {
        if (turno !== this.turno) return;
        this.estado.set(s);
        if (s.branches.length > 1) this.todas.set(s.branches);
        this.conciliar(s);
        this.preguntadoEn.set(new Date());
        this.cargando.set(false);
        this.error.set(null);
        if (aMano) this.decir(s, habiaDuda);
      },
      error: (e) => {
        if (turno !== this.turno || callada) return;
        this.error.set(errorDeEstado(e));
        this.cargando.set(false);
      },
    });
  }

  /** Kepler manda sobre lo que la pantalla traía. */
  private conciliar(s: PresaleRegisterStatus): void {
    if (s.opening) {
      this.tocada = false;
      const r = this.resultado();
      // La respuesta se perdió, pero la caja sí abrió: el aviso de duda ya no es cierto.
      if (r?.tono === 'duda') this.anuncio.set(`Kepler contestó: la caja ${s.register} está abierta`);
      // «Abierta» ya se lee abajo: no se dice dos veces.
      if (r?.tono === 'duda' || (r?.tono === 'ok' && !r.motivos.length)) this.resultado.set(null);
    } else if (s.proposal) {
      const { cajera } = this.captura();
      if (this.tocada && (!cajera || s.proposal.cashiers.some((x) => x.code === cajera))) return;
      this.tocada = false;
      this.captura.set(capturaDe(s));
    }
  }

  /** La respuesta de «Volver a preguntar», para quien la ve y para quien la oye. */
  private decir(s: PresaleRegisterStatus, habiaDuda: boolean): void {
    if (habiaDuda && s.state === 'cerrada') {
      this.resultado.set({ tono: 'nota', titulo: `En Kepler la caja ${s.register} sigue cerrada: puedes volver a abrirla`, motivos: [] });
    }
    this.anuncio.set(s.state === 'abierta_hoy' ? `La caja ${s.register} está abierta` : s.can_open ? `La caja ${s.register} está cerrada` : s.reasons.join('. '));
    this.enfocar();
  }

  private enfocar(): void { setTimeout(() => (this.resEl() ?? this.tituloEl())?.nativeElement.focus()); }

  pedirConfirmacion(): void {
    const s = this.estado();
    const c = this.captura();
    if (!s?.proposal || this.falta() || this.abriendo()) return;
    const quien = this.cajeras().find((x) => x.value === c.cajera)?.label ?? c.cajera;
    this.confirm.confirm({
      key: 'caja-de-ruta',
      header: `Abrir la caja ${s.register}`,
      message: `Se abre en Kepler a nombre de ${quien}, turno ${c.turno}, y confirmas que le entregaste ${this.dinero(s.proposal.fund)} de fondo. Desde aquí no se puede deshacer.`,
      acceptLabel: 'Sí, abrir caja', rejectLabel: 'Cancelar',
      rejectButtonStyleClass: 'p-button-text [@media(pointer:coarse)]:min-h-11', acceptButtonStyleClass: '[@media(pointer:coarse)]:min-h-11',
      defaultFocus: 'reject',
      acceptEvent: alConfirmar(() => this.abrir()),
      rejectEvent: alConfirmar(() => setTimeout(() => this.botonEl()?.nativeElement.focus())),
    });
  }

  abrir(): void {
    const s = this.estado();
    const c = this.captura();
    const aviso = pesosDeTexto(c.aviso);
    const maximo = pesosDeTexto(c.maximo);
    if (this.abriendo() || !s?.branch || !s.proposal || s.register == null || !c.cajera || aviso == null || maximo == null) return;
    this.abriendo.set(true);
    this.resultado.set(null);
    const cuerpo: PresaleRegisterOpenRequest = {
      branch: s.branch, request_id: uuidV4(), register: s.register, fund: s.proposal.fund,
      cashier_code: c.cajera, shift: c.turno, cash_warn: aviso, cash_max: maximo,
    };
    this.api.registerOpen(cuerpo).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => this.terminar(resultadoDeAbrir(r)),
      error: (e) => this.terminar(errorDeAbrir(e)),
    });
  }

  private terminar(r: ResultadoApertura): void {
    this.abriendo.set(false);
    this.resultado.set(r);
    this.anuncio.set([r.titulo, ...r.motivos].join('. '));
    // Se vuelve a preguntar siempre: lo que queda a la vista es lo que dice Kepler, no lo que se mandó.
    this.preguntar(true);
    this.enfocar();
  }
}
