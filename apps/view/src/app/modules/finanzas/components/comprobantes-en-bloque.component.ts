import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, HostListener, computed, inject, input, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import type { PagoPosible } from '@megadulces/contracts/finance/validacion-pago';
import { DescartarCambiosComponent } from '../../../shared/components/descartar-cambios/descartar-cambios.component';
import { todayMx } from '../../../core/utils/mx-date';
import { fechaCorta } from '../pages/calendario-pagos-grupos';
import { ComprobantesEnBloqueStore, type PdfDelBanco } from '../comprobantes-en-bloque.store';

/**
 * `[PGP.261]` **Los PDF del banco, todos juntos, en el Calendario de pagos** (anexo AV §9.2, R1 y R2).
 *
 * Las cinco preguntas (`diseno` §0b), contestadas en el anexo §9.2:
 *  1. Primero lo que espera una decisión (cuál es su pago, o por qué no tiene); después lo que quedó ligado, con su total.
 *  2. No un renglón por archivo en espera (sólo cuántos faltan) ni cómo se reconoce un pago.
 *  3. Todo con teclado; al ligar uno, el foco pasa al siguiente. En teléfono, una sola columna y botones de 44 px.
 *  4. Es el mismo camino que soltar el PDF en el renglón de su pago; lo que se pagó fuera del Calendario va a Comprobantes de pago.
 *  5. Le toca al Calendario: los pagos que prueban esos PDF están aquí.
 *
 * Pinta `ComprobantesEnBloqueStore`, que vive en la pantalla: este componente se vuelve a crear cuando el bloque se mueve.
 */
@Component({
  selector: 'app-comprobantes-en-bloque',
  standalone: true,
  imports: [RouterLink, ButtonModule, DescartarCambiosComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (puede()) {
      <button type="button" class="cb-soltar" [class.is-encima]="encima() === 'boton'" (click)="archivos.click()"
              (dragover)="sobre($event, 'boton')" (dragleave)="fuera($event)" (drop)="soltar($event)"
              aria-label="Comprobantes PDF: suelta aquí todos los del banco o elígelos">
        <i class="pi pi-file-pdf" aria-hidden="true"></i> Comprobantes PDF <span class="cb-soltar-d">suéltalos aquí</span>
      </button>
      <input #archivos type="file" accept="application/pdf,.pdf" multiple hidden (change)="elegirArchivos($event)" />
    }
    @if (s.aviso()) { <p class="cb-fuera" role="status">{{ s.aviso() }}</p> }
    @if (s.pdfs().length) {
      <section class="cb" [class.is-encima]="encima() === 'panel'" aria-labelledby="cb-h"
               (dragover)="sobre($event, 'panel')" (dragleave)="fuera($event)" (drop)="soltar($event)">
        <header class="cb-cab">
          <h4 #titulo id="cb-h" class="cb-t" tabindex="-1">{{ s.pdfs().length === 1 ? '1 comprobante' : s.pdfs().length + ' comprobantes' }}
            @if (s.porLeer()) { <span class="cb-d"><i class="pi pi-spin pi-spinner" aria-hidden="true"></i> {{ s.porLeer() === 1 ? 'falta 1 por leer' : 'faltan ' + s.porLeer() + ' por leer' }}</span> }
          </h4>
          <app-descartar-cambios etiqueta="Cerrar" [texto]="textoCerrar()" textoSeguir="Seguir aquí"
                                 [sucio]="s.porResolver().length > 0" [bloqueado]="s.ocupado()" (cerrar)="s.vaciar()" />
        </header>
        <span class="sr-only" role="status">{{ s.anuncio() }}</span>

        @if (s.porResolver().length) {
          <div class="cb-gr">
            <h5 class="cb-gt">Por resolver ({{ s.porResolver().length }})</h5>
            @if (conError().length > 1) {
              <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" (click)="s.reintentar(conError())">Reintentar ({{ conError().length }})</button>
            }
          </div>
          <ul class="cb-l">
            @for (p of s.porResolver(); track p.id) {
              <li class="cb-f" [attr.data-pdf]="p.id">
                <div class="cb-pdf">
                  @if (p.lectura; as l) {
                    @if (l.monto !== null) { <span class="cb-m"><b class="comm-num">{{ money(l.monto) }}</b> {{ l.fecha ? fecha(l.fecha) : 'sin fecha' }}</span> }
                    @if (l.beneficiario || l.cuenta_destino) { <span>{{ l.beneficiario }}@if (l.cuenta_destino) { <span class="cb-d"> cuenta {{ final(l.cuenta_destino) }}</span> }</span> }
                    @if (l.concepto) { <span class="cb-d">{{ l.concepto }}</span> }
                  }
                  <span class="cb-d cb-arch">{{ p.nombre }}</span>
                </div>
                <div class="cb-que">
                  <p class="cb-p" [class.is-mal]="p.estado === 'error'">{{ pregunta(p) }}</p>
                  @if (p.texto && p.estado === 'elegir') { <p class="cb-p is-mal" role="alert">{{ p.texto }}</p> }
                  @if (p.estado === 'error') {
                    <button pButton type="button" class="p-button-sm p-button-outlined p-button-secondary cb-b" (click)="s.reintentar([p.id])" [attr.aria-label]="'Reintentar ' + p.nombre">Reintentar</button>
                  } @else {
                    @for (x of p.posibles; track x.id) {
                      <div class="cb-pos">
                        <span class="cb-pos-q"><b>{{ x.titulo || 'Sin nombre' }}</b>
                          <span class="cb-d">{{ fecha(x.dia) }} · <span class="comm-num">{{ money(x.importe) }}</span>@if (x.facturas.length) { · {{ facturas(x) }} }</span>
                          @if (!x.liga) { <span class="cb-no">{{ x.motivo }}</span> }</span>
                        @if (x.liga) {
                          <button pButton type="button" class="p-button-sm p-button-outlined p-button-secondary cb-b" data-ligar [disabled]="p.estado === 'ligando'" (click)="ligar(p, x)"
                                  [attr.aria-label]="'Ligar ' + p.nombre + ' al pago de ' + (x.titulo || 'sin nombre') + ' del ' + fecha(x.dia) + ' por ' + money(x.importe)">Ligar pago</button>
                        }
                      </div>
                    }
                    @if (!p.posibles.length) {
                      <a class="cb-liga" routerLink="/finanzas/pagos-comprobantes" target="_blank" rel="noopener">Subirlo en Comprobantes de pago<span class="sr-only"> (se abre en otra pestaña)</span></a>
                    }
                  }
                </div>
                <button type="button" class="cb-x" [disabled]="p.estado === 'ligando'" (click)="quitar(p)" [attr.aria-label]="'Quitar ' + p.nombre"><i class="pi pi-times" aria-hidden="true"></i></button>
              </li>
            }
          </ul>
        }

        @if (s.ligados().length) {
          <div class="cb-gr">
            <h5 class="cb-gt">Ligados ({{ s.ligados().length }}) · <span class="comm-num">{{ money(totalLigado()) }}</span></h5>
            <span class="cb-d">se marcan pagados en un minuto</span>
          </div>
          <ul class="cb-l">
            @for (p of s.ligados(); track p.id) {
              <li class="cb-ok">
                <i class="pi pi-check" aria-hidden="true"></i>
                <span class="cb-ok-q"><b>{{ p.pago?.titulo || p.lectura?.beneficiario || 'Sin nombre' }}</b>
                  <span class="cb-d">@if (p.pago; as x) { {{ fecha(x.dia) }}@if (x.facturas.length) { · {{ facturas(x) }} } · }{{ p.como }}@if (p.sinAutorizar) { · <b>sin autorizar</b> }</span></span>
                <span class="comm-num cb-ok-m">{{ money(p.lectura?.monto) }}</span>
                <span class="cb-d cb-arch">{{ p.nombre }}</span>
              </li>
            }
          </ul>
        }

        @if (s.repetidos().length) {
          <div class="cb-gr"><h5 class="cb-gt">Ya estaban ({{ s.repetidos().length }})</h5></div>
          <ul class="cb-l">
            @for (p of s.repetidos(); track p.id) { <li class="cb-rep"><span class="cb-arch">{{ p.nombre }}</span> <span class="cb-d">{{ p.texto }}</span></li> }
          </ul>
        }
      </section>
    }
  `,
  styles: [`
    /* El botón queda en la fila de acciones de quien lo usa; lo demás baja a un renglón entero. */
    :host { display:contents; }
    .cb-soltar { all:unset; box-sizing:border-box; cursor:pointer; display:inline-flex; align-items:center; gap:var(--sp-1); min-height:1.75rem; padding:0 var(--sp-3);
      border:1.5px dashed var(--text-faint); border-radius:var(--r-sm); font-size:var(--fs-sm); font-weight:600; color:var(--text-main); background:var(--card-bg); }
    .cb-soltar-d { font-weight:400; color:var(--text-muted); }
    .cb-soltar:hover { background:var(--overlay-hover); }
    .cb-soltar:focus-visible, .cb-x:focus-visible, .cb-liga:focus-visible, .cb-t:focus-visible { outline:2px solid var(--focus-ring); outline-offset:2px; }
    .cb-soltar.is-encima, .cb.is-encima { border-color:var(--action); background:var(--overlay-selected); }
    .cb-fuera, .cb { flex:1 0 100%; order:10; min-width:0; }
    .cb-fuera { margin:0; font-size:var(--fs-sm); color:var(--warn-soft-fg); }
    .cb { container-type:inline-size; border:1px solid var(--border-color); border-radius:var(--r-md); background:var(--card-bg); font-size:var(--fs-sm); color:var(--text-main); }
    .cb-cab, .cb-gr { display:flex; flex-wrap:wrap; align-items:center; gap:var(--sp-1) var(--sp-3); padding:var(--sp-2) var(--sp-3); }
    .cb-cab { justify-content:space-between; }
    .cb-t, .cb-gt { margin:0; font-weight:700; }
    .cb-t { font-size:var(--fs-body); }
    .cb-gt { font-size:var(--fs-sm); }
    .cb-gr { border-top:1px solid var(--border-color); background:var(--surface-2); }
    .cb-d { color:var(--text-muted); font-weight:400; }
    .cb-l { list-style:none; margin:0; padding:0; }
    .cb-l > li { border-top:1px solid var(--border-color); padding:var(--sp-2) var(--sp-3); }
    .cb-f { display:grid; grid-template-columns:minmax(0, 1fr) minmax(0, 1.6fr) auto; gap:var(--sp-2) var(--sp-4); align-items:start; }
    .cb-pdf, .cb-que { display:grid; gap:var(--sp-1); min-width:0; overflow-wrap:anywhere; }
    .cb-m b { font-size:var(--fs-body); }
    .cb-arch { overflow-wrap:anywhere; }
    .cb-p { margin:0; font-weight:600; }
    .cb-p.is-mal { color:var(--bad-fg); }
    .cb-pos { display:flex; align-items:center; justify-content:space-between; gap:var(--sp-2) var(--sp-3); padding:var(--sp-2); border:1px solid var(--border-color); border-radius:var(--r-sm); }
    .cb-pos-q { display:grid; min-width:0; }
    .cb-no { color:var(--text-muted); }
    .cb-b { flex:0 0 auto; justify-self:start; white-space:nowrap; }
    .cb-liga { justify-self:start; color:var(--text-main); text-decoration:underline; text-underline-offset:2px; }
    .cb-x { all:unset; box-sizing:border-box; cursor:pointer; display:grid; place-items:center; width:1.75rem; height:1.75rem; border-radius:var(--r-sm); color:var(--text-muted); }
    .cb-x:hover { background:var(--overlay-hover); color:var(--text-main); }
    .cb-x:disabled { opacity:.5; cursor:default; }
    .cb-ok { display:grid; grid-template-columns:auto minmax(0, 1.6fr) auto minmax(0, 1fr); gap:0 var(--sp-3); align-items:baseline; }
    .cb-ok-q { display:grid; min-width:0; overflow-wrap:anywhere; }
    .cb-ok-m { text-align:right; font-weight:600; }
    .cb-rep { display:flex; flex-wrap:wrap; gap:0 var(--sp-3); }
    @container (max-width: 40rem) {
      .cb-f { grid-template-columns:minmax(0, 1fr) auto; }
      .cb-que { grid-column:1 / -1; grid-row:2; }
      .cb-ok { grid-template-columns:auto minmax(0, 1fr) auto; }
      .cb-ok .cb-arch { grid-column:2 / -1; }
    }
    @container (max-width: 26rem) {
      .cb-pos { flex-direction:column; align-items:stretch; }
      .cb-b { width:100%; }
    }
    @media (pointer: coarse) {
      .cb-soltar, .cb-b, .cb-liga { min-height:var(--tap-min); }
      .cb-liga { display:inline-flex; align-items:center; }
      .cb-x { width:var(--tap-min); height:var(--tap-min); }
      /* «Cerrar» lo pinta otra pieza: el alto le llega por el token de PrimeNG, que sí se hereda. */
      .cb-cab { --p-button-padding-y:0.8125rem; }
    }
  `],
})
export class ComprobantesEnBloqueComponent {
  protected readonly s = inject(ComprobantesEnBloqueStore);
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Puede registrar pagos: es el permiso que pide el servidor. */
  readonly puede = input(false);

  protected readonly encima = signal<'boton' | 'panel' | null>(null);
  private readonly titulo = viewChild<ElementRef<HTMLElement>>('titulo');

  protected readonly conError = computed(() => this.s.porResolver().filter((p) => p.estado === 'error').map((p) => p.id));
  protected readonly totalLigado = computed(() => this.s.ligados().reduce((t, p) => t + Math.round(Number(p.lectura?.monto ?? 0) * 100), 0) / 100);
  protected readonly textoCerrar = computed(() => { const n = this.s.porResolver().length; return n === 1 ? 'Queda 1 sin ligar.' : `Quedan ${n} sin ligar.`; });

  constructor() {
    // Un PDF que cae fuera de un lugar donde soltarlo hace que el navegador lo abra y se pierde la pantalla, con lo que falta de leer.
    const frenar = (e: DragEvent) => {
      if (e.defaultPrevented || !traeArchivos(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'none';
    };
    globalThis.addEventListener('dragover', frenar);
    globalThis.addEventListener('drop', frenar);
    inject(DestroyRef).onDestroy(() => {
      globalThis.removeEventListener('dragover', frenar);
      globalThis.removeEventListener('drop', frenar);
    });
  }

  protected pregunta(p: PdfDelBanco): string {
    if (p.estado === 'error') return p.texto ?? 'No se pudo leer el comprobante.';
    if (p.estado === 'ligando') return 'Ligando…';
    const libres = p.posibles.filter((x) => x.liga).length;
    if (libres === 1) return '¿Es el comprobante de este pago?';
    if (libres > 1) return '¿De cuál de estos pagos es?';
    if (p.posibles.length) return p.posibles.length === 1 ? 'No se puede ligar a este pago:' : 'No se puede ligar a estos pagos:';
    const cuando = p.lectura?.fecha ? ` cerca del ${this.fecha(p.lectura.fecha)}` : '';
    return `No hay un pago de ${this.money(p.lectura?.monto)}${cuando} en el Calendario.`;
  }

  protected async ligar(p: PdfDelBanco, x: PagoPosible): Promise<void> {
    const i = this.s.porResolver().findIndex((q) => q.id === p.id);
    if (await this.s.elegir(p.id, x)) this.pasarAlSiguiente(i);
    else this.enfocar(p.id);
  }

  protected quitar(p: PdfDelBanco): void {
    const i = this.s.porResolver().findIndex((q) => q.id === p.id);
    this.s.quitar(p.id);
    this.pasarAlSiguiente(i);
  }

  /** Al resolver uno, el foco pasa al siguiente que se puede ligar (de ahí hacia abajo, y luego desde arriba). */
  private pasarAlSiguiente(i: number): void {
    const quedan = this.s.porResolver();
    const orden = [...quedan.slice(i), ...quedan.slice(0, i)];
    this.enfocar((orden.find((p) => p.posibles.some((x) => x.liga)) ?? orden[0])?.id);
  }

  /** ⛔ Nunca a «Quitar»: un Enter de más sacaría un PDF que falta. Sin nada que hacer en esa fila, al título. */
  private enfocar(id: number | undefined): void {
    setTimeout(() => {
      if (!this.focoPerdido()) return;
      const fila = this.el.nativeElement.querySelector(`[data-pdf="${id}"]`);
      (fila?.querySelector<HTMLElement>('[data-ligar]:not(:disabled), .cb-que button, .cb-que a') ?? this.titulo()?.nativeElement)?.focus();
    });
  }

  /** Sólo se mueve el foco si el botón que lo tenía ya no está: si la persona se fue a otro lado, no se le quita. */
  private focoPerdido(): boolean { return !document.activeElement || document.activeElement === document.body; }

  protected elegirArchivos(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    void this.s.agregar(files);
  }

  protected sobre(ev: DragEvent, donde: 'boton' | 'panel'): void {
    if (!this.puede() || !traeArchivos(ev)) return;
    ev.preventDefault();
    if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'copy';
    this.encima.set(donde);
  }

  protected fuera(ev: DragEvent): void {
    const zona = ev.currentTarget as HTMLElement | null;
    if (zona && ev.relatedTarget instanceof Node && zona.contains(ev.relatedTarget)) return;
    this.encima.set(null);
  }

  protected soltar(ev: DragEvent): void {
    if (!this.puede() || !traeArchivos(ev)) return;
    ev.preventDefault();
    this.encima.set(null);
    void this.s.agregar(Array.from(ev.dataTransfer?.files ?? []));
  }

  /** Cerrar la pestaña a media lectura deja PDF sin leer. */
  @HostListener('window:beforeunload', ['$event'])
  protected alSalir(ev: BeforeUnloadEvent): void { if (this.s.ocupado()) ev.preventDefault(); }

  protected money(v: number | string | null | undefined): string {
    return (Number(v ?? 0) || 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 2 });
  }
  protected fecha(iso: string): string { return fechaCorta(iso, todayMx()); }
  protected facturas(x: PagoPosible): string { return `${x.facturas.length === 1 ? 'factura' : 'facturas'} ${x.facturas.join(', ')}`; }
  protected final(cuenta: string): string { return `··${cuenta.replace(/\D/g, '').slice(-4)}`; }
}

const traeArchivos = (e: DragEvent): boolean => Array.from(e.dataTransfer?.types ?? []).includes('Files');
