import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { Observable } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import {
  FIXTURE_KINDS,
  nombreDeCara,
  nombrePieza,
  racksDeLaCara,
  racksPorPieza,
  type CaraAcomodada,
  type CaraDelPlano,
  type Cuadro,
  type FixtureFace,
  type LocationZone,
  type PlanoResponse,
  type SoltarCara,
  type WarehouseFixture,
  type AltaDePiezaResult,
} from '@megadulces/contracts';
import { AlmacenUbicacionesCatalogoService } from '../almacen-ubicaciones-catalogo.service';
import { AgregarMuebleComponent } from './agregar-mueble.component';
import { textoDeAlta } from './agregar-mueble.logica';
import { motivoHttp } from '../shared/http-motivo';
import {
  colocada,
  cuadroBajo,
  deshacerMover,
  gestoDeTecla,
  laQueNacio,
  lugarEnPalabras,
  rackDondeSeUnio,
  rectDeCara,
  soltarEn,
  tramosQueSeTocan,
  ventanaDelPlano,
  type Deshacer,
  type Rect,
} from './plano-editor.logica';

/** Lo que se arrastra: qué cara y en qué cuadro de ella la tomó el puntero. */
interface Arrastre {
  id: string;
  /** Cuadros entre el primero de la cara y el que quedó bajo el puntero al tomarla. */
  dFila: number;
  dColumna: number;
  movio: boolean;
  x0: number;
  y0: number;
}

/**
 * `[UB.PL.26]` R3 — **El editor del plano libre en cuadros.** Cada cara se suelta en cualquier
 * cuadro, se gira, se parte en un rack y se une con su otro tramo; el mueble entero se mueve y gira
 * con Shift. Cada gesto es una petición y el servidor lo vuelve a revisar con lo que hay en la base:
 * aquí no se da nada por guardado hasta que contesta.
 *
 * Qué racks lleva una cara y cómo se llama siguen en el panel de configurar del Mapa: este editor
 * sólo pide abrirlo (`configurar`).
 */
@Component({
  selector: 'app-plano-editor',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, ButtonModule, SelectModule, AgregarMuebleComponent],
  template: `
    <div class="pe" (keydown)="onKey($event)">
      <div class="pe-head">
        <p class="pe-linea" role="status" aria-live="polite">
          @if (guardando()) {
            Guardando…
          } @else if (enMano(); as c) {
            <b>{{ nombre(c) }}</b>: {{ lugar(c) }}.
          } @else if (caras().length) {
            Toma una cara y ponla en el plano.
          }
        </p>
        <div class="pe-acciones">
          @if (enMano(); as c) {
            @if (estaColocada(c)) {
              <button pButton type="button" class="p-button-sm p-button-text" [disabled]="guardando()" (click)="girar(false)"><span class="p-button-label">Girar la cara</span></button>
              <button pButton type="button" class="p-button-sm p-button-text" [disabled]="guardando()" (click)="girar(true)"><span class="p-button-label">Girar el mueble</span></button>
            }
            @if (racksParaPartir().length) {
              <span class="pe-partir">
                <p-select [options]="racksParaPartir()" [ngModel]="enRack()" (ngModelChange)="enRack.set($event)" optionLabel="label" optionValue="value"
                  placeholder="Rack" ariaLabel="Rack donde se parte" size="small" appendTo="body" />
                <button pButton type="button" class="p-button-sm p-button-text" [disabled]="guardando() || !enRack()" (click)="partir()"><span class="p-button-label">Partir aquí</span></button>
              </span>
            }
            @for (u of unibles(); track u.a + u.b) {
              <button pButton type="button" class="p-button-sm p-button-text" [disabled]="guardando()" (click)="unir(u.a, u.b)"><span class="p-button-label">Unir con {{ nombrePorId(u.a === c.id ? u.b : u.a) }}</span></button>
            }
            <button pButton type="button" class="p-button-sm p-button-text" (click)="configurar.emit(c.id)"><span class="p-button-label">Configurar mueble</span></button>
            @if (estaColocada(c)) {
              <button pButton type="button" class="p-button-sm p-button-text pe-sacar" [disabled]="guardando()" (click)="sacar()"><span class="p-button-label">Sacar del plano</span></button>
            }
          }
          <button pButton type="button" class="p-button-sm p-button-text" [disabled]="guardando() || !historia().length" (click)="deshacer()"
            aria-keyshortcuts="Control+Z"><span class="p-button-label">Deshacer</span></button>
        </div>
      </div>
      @if (error(); as e) { <p class="pe-error" role="alert">{{ e }}</p> }
      @if (alta(); as a) { <p class="pe-hint" role="status">{{ a }}</p> }

      <div class="pe-cuerpo">
        <div class="pe-scroll">
          <div #plano class="pe-plano" role="application" tabindex="0" aria-roledescription="plano en cuadros"
            [attr.aria-label]="'Plano de ' + ventana().filas + ' por ' + ventana().columnas + ' cuadros. Tab recorre las caras; Enter toma una; flechas la mueven.'"
            [style.--pe-cols]="ventana().columnas" [style.--pe-filas]="ventana().filas"
            (click)="clicEnPlano($event)">
            @for (d of dibujadas(); track d.id) {
              <button type="button" class="pe-cara pe-{{ d.mira }}" [class.media]="d.media" [class.vertical]="d.vertical"
                [class.tomada]="tomada() === d.id" [attr.aria-pressed]="tomada() === d.id" [attr.data-pe]="d.id"
                [style.grid-row]="d.r.fila + ' / span ' + d.r.filas" [style.grid-column]="d.r.columna + ' / span ' + d.r.columnas"
                [attr.aria-label]="d.nombre + ', ' + d.lugar" [title]="d.nombre"
                (pointerdown)="agarrar($event, d.id)" (click)="$event.stopPropagation(); clicEnCara(d.id)">
                <span class="pe-cara-t">{{ d.corto }}</span>
              </button>
            }
            @if (fantasma(); as f) {
              <div class="pe-fantasma" [class.mal]="!f.ok" aria-hidden="true"
                [style.grid-row]="f.r.fila + ' / span ' + f.r.filas" [style.grid-column]="f.r.columna + ' / span ' + f.r.columnas"></div>
            }
          </div>
        </div>
        <section class="pe-bandeja" aria-labelledby="pe-sin-lugar">
          <div class="pe-bandeja-head">
            <h3 id="pe-sin-lugar" class="pe-ph">Fuera del plano<span class="num"> · {{ sinLugar().length }}</span></h3>
            <!-- [UB.PL.20] Poner un mueble que todavía no existe: nace aquí, fuera del plano, y se arrastra. -->
            <app-agregar-mueble [warehouseId]="warehouseId()" [zona]="zona()" [piezas]="piezas()" [letrasSinMueble]="letrasSinMueble()" [deshabilitado]="guardando() || !!porTomar()" (agregado)="alAgregar($event)" />
          </div>
          @if (sinLugar().length) {
            <div class="pe-chips">
              @for (c of sinLugar(); track c.id) {
                <button type="button" class="pe-chip" [class.tomada]="tomada() === c.id" [attr.aria-pressed]="tomada() === c.id" [attr.data-pe]="c.id"
                  (pointerdown)="agarrar($event, c.id)" (click)="clicEnCara(c.id)">{{ nombre(c) }}</button>
              }
            </div>
          } @else {
            <p class="pe-hint">{{ caras().length ? 'Todas las caras están en el plano.' : 'Esta zona no tiene muebles todavía.' }}</p>
          }
        </section>
      </div>
      <p class="pe-atajos">
        <kbd>Flechas</kbd> mover · <kbd>Shift</kbd> + flechas el mueble · <kbd>R</kbd> girar · <kbd>Shift</kbd> + <kbd>R</kbd> girar el mueble · <kbd>Esc</kbd> dejar · <kbd>Ctrl</kbd> + <kbd>Z</kbd> deshacer
      </p>
    </div>
  `,
  styles: [`
    :host { display:block; container-type:inline-size; }
    .pe { display:flex; flex-direction:column; gap:var(--sp-2); padding:.75rem .85rem; }
    .pe-head { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:var(--sp-2); }
    .pe-linea { margin:0; font-size:var(--fs-sm); color:var(--text-main); min-height:1.5em; }
    .pe-acciones { display:flex; flex-wrap:wrap; align-items:center; gap:var(--sp-1); }
    .pe-partir { display:inline-flex; align-items:center; gap:var(--sp-1); }
    .pe-sacar { margin-left:var(--sp-3); }
    .pe-error { margin:0; font-size:var(--fs-sm); color:var(--bad-fg); }
    .pe-cuerpo { display:flex; gap:var(--sp-3); align-items:flex-start; }
    .pe-scroll { flex:1 1 auto; min-width:0; max-height:70vh; overflow:auto; overscroll-behavior:contain;
      border:1px solid var(--border-color); border-radius:var(--r-md); background:var(--card-bg); }
    .pe-plano { --pe-q:32px; position:relative; display:grid;
      grid-template-columns:repeat(var(--pe-cols), var(--pe-q)); grid-template-rows:repeat(var(--pe-filas), var(--pe-q));
      width:max-content; touch-action:pan-x pan-y;
      background-image:linear-gradient(to right, var(--border-color) 1px, transparent 1px), linear-gradient(to bottom, var(--border-color) 1px, transparent 1px);
      background-size:var(--pe-q) var(--pe-q); }
    .pe-plano:focus-visible { outline:2px solid var(--focus-ring); outline-offset:2px; }
    @media (pointer: coarse) { .pe-plano { --pe-q:44px; } }
    .pe-cara { position:relative; z-index:1; margin:0; padding:0 var(--sp-1); min-width:0; min-height:0; overflow:hidden;
      display:flex; align-items:center; justify-content:flex-start; cursor:grab; touch-action:none;
      border:1px solid var(--text-muted); border-radius:var(--r-sm); background:var(--surface-2); color:var(--text-main);
      font-size:var(--fs-xs); white-space:nowrap; }
    .pe-cara:hover { border-color:var(--text-main); }
    .pe-cara:focus-visible { outline:2px solid var(--focus-ring); outline-offset:1px; z-index:3; }
    .pe-cara.tomada { border-color:var(--text-main); box-shadow:inset 0 0 0 2px var(--text-main); z-index:2; }
    /* El frente: el borde grueso va del lado del corredor al que mira la cara. No depende del color. */
    .pe-arriba { border-top-width:4px; }
    .pe-abajo { border-bottom-width:4px; }
    .pe-izquierda { border-left-width:4px; }
    .pe-derecha { border-right-width:4px; }
    /* Dos caras espalda con espalda pisan los mismos cuadros: cada una ocupa la mitad de su lado. */
    .pe-cara.media.pe-arriba { align-self:start; height:50%; }
    .pe-cara.media.pe-abajo { align-self:end; height:50%; }
    .pe-cara.media.pe-izquierda { justify-self:start; width:50%; }
    .pe-cara.media.pe-derecha { justify-self:end; width:50%; }
    .pe-cara.vertical { justify-content:center; padding:var(--sp-1) 0; }
    .pe-cara.vertical .pe-cara-t { writing-mode:vertical-rl; }
    .pe-cara-t { overflow:hidden; text-overflow:ellipsis; pointer-events:none; }
    .pe-fantasma { z-index:2; pointer-events:none; border:2px dashed var(--text-main); border-radius:var(--r-sm); }
    .pe-fantasma.mal { border-color:var(--bad-fg); }
    .pe-bandeja { flex:0 0 14rem; display:flex; flex-direction:column; gap:var(--sp-2); }
    .pe-bandeja-head { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:var(--sp-1); }
    .pe-ph { margin:0; font-size:var(--fs-sm); font-weight:600; color:var(--text-main); }
    .pe-chips { display:flex; flex-wrap:wrap; gap:var(--sp-1); }
    .pe-chip { border:1px solid var(--border-color); border-radius:var(--r-sm); background:var(--card-bg); color:var(--text-main);
      font-size:var(--fs-xs); padding:var(--sp-1) var(--sp-2); cursor:grab; touch-action:none; text-align:left; }
    .pe-chip:hover { border-color:var(--text-main); }
    .pe-chip.tomada { border-color:var(--text-main); box-shadow:inset 0 0 0 2px var(--text-main); }
    .pe-chip:focus-visible { outline:2px solid var(--focus-ring); outline-offset:1px; }
    @media (pointer: coarse) { .pe-chip { min-height:44px; } }
    .pe-hint { margin:0; font-size:var(--fs-xs); color:var(--text-muted); }
    .pe-atajos { margin:0; font-size:var(--fs-xs); color:var(--text-muted); }
    .pe-atajos kbd { font-family:var(--font-mono); font-size:var(--fs-nano); border:1px solid var(--border-color); border-radius:var(--r-sm); padding:0 var(--sp-1); }
    /* Angosto (teléfono, o la ventana en una pantalla chica): la bandeja baja debajo del plano. */
    @container (max-width: 40rem) {
      .pe-cuerpo { flex-direction:column; align-items:stretch; }
      .pe-bandeja { flex-basis:auto; }
      .pe-scroll { max-height:60vh; }
    }
  `],
})
export class PlanoEditorComponent {
  private readonly api = inject(AlmacenUbicacionesCatalogoService);
  private readonly destroyRef = inject(DestroyRef);

  readonly warehouseId = input.required<string>();
  readonly zona = input.required<LocationZone>();
  readonly piezas = input.required<readonly WarehouseFixture[]>();
  readonly caras = input.required<readonly FixtureFace[]>();
  /** `[UB.PL.20]` Letras con ubicaciones sin mueble, para que «Agregar mueble» las ofrezca. */
  readonly letrasSinMueble = input<readonly string[]>([]);

  /** Las caras como quedaron, para que el Mapa redibuje sin volver a pedir. */
  readonly carasCambiaron = output<FixtureFace[]>();
  /** Abrir el panel de configurar el mueble de esta cara. */
  readonly configurar = output<string>();
  /** Hay una petición en camino: quien hospeda al editor no lo cierra a la mitad. */
  readonly ocupado = output<boolean>();
  /** `[UB.PL.20]` Nació un mueble: quien hospeda al editor recarga el croquis para que llegue con sus caras. */
  readonly muebleAgregado = output<AltaDePiezaResult>();

  private readonly planoEl = viewChild<ElementRef<HTMLElement>>('plano');

  readonly tomada = signal<string | null>(null);
  readonly guardando = signal(false);
  readonly error = signal<string | null>(null);
  readonly enRack = signal<number | null>(null);
  readonly historia = signal<Deshacer[]>([]);
  readonly fantasma = signal<{ r: Rect; ok: boolean } | null>(null);
  private arrastre: Arrastre | null = null;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  /** `[UB.PL.20]` El mueble recién agregado: cuando llegan sus caras, la primera queda en la mano. */
  readonly porTomar = signal<string | null>(null);
  /** `[UB.PL.20]` Lo que pasó al agregar el último mueble, dicho dentro de la ventana donde se agregó. */
  readonly alta = signal<string | null>(null);

  constructor() {
    effect(() => {
      const id = this.porTomar();
      if (!id) return;
      const cara = this.caras().find((c) => c.fixture_id === id);
      if (!cara) return;
      this.porTomar.set(null);
      this.tomada.set(cara.id);
      queueMicrotask(() => this.host.nativeElement.querySelector<HTMLElement>(`[data-pe="${cara.id}"]`)?.focus());
    });
  }

  /** `[UB.PL.20]` El mueble nació fuera del plano: se pide el croquis y su primera cara queda en la mano. */
  alAgregar(r: AltaDePiezaResult): void {
    this.error.set(null);
    this.alta.set(textoDeAlta(nombrePieza(r), r.ubicaciones_nuevas, r.ubicaciones_que_ya_existian, !!FIXTURE_KINDS[r.tipo]?.generaCodigos));
    this.porTomar.set(r.id);
    this.muebleAgregado.emit(r);
  }

  private readonly racks = computed(() => racksPorPieza(this.piezas()));
  private readonly plano = computed<CaraDelPlano[]>(() => this.caras().map((c) => ({ ...c })));
  readonly ventana = computed(() => ventanaDelPlano(this.plano(), this.racks()));
  readonly sinLugar = computed(() => this.caras().filter((c) => !colocada(c)));
  readonly enMano = computed(() => this.caras().find((c) => c.id === this.tomada()) ?? null);

  readonly dibujadas = computed(() => {
    const racks = this.racks();
    const puestas = this.plano().filter(colocada);
    return puestas.map((c) => {
      const r = rectDeCara(c, racks) as Rect;
      // Otra cara en los mismos cuadros mirando al lado contrario: espalda con espalda.
      const media = puestas.some((o) => o.id !== c.id && o.fila === c.fila && o.columna === c.columna && o.mira !== c.mira);
      const f = this.caras().find((x) => x.id === c.id) as FixtureFace;
      return {
        id: c.id,
        mira: c.mira,
        r,
        media,
        vertical: r.filas > r.columnas,
        nombre: this.nombre(f),
        corto: this.corto(f),
        lugar: lugarEnPalabras(c),
      };
    });
  });

  readonly unibles = computed(() => {
    const id = this.tomada();
    if (!id) return [];
    return tramosQueSeTocan(this.plano(), this.racks()).filter((u) => u.a === id || u.b === id);
  });

  /** Los racks donde se puede partir la cara en la mano: todos menos el primero. */
  readonly racksParaPartir = computed(() => {
    const c = this.enMano();
    if (!c || c.racks_modo === 'ninguno') return [];
    const pieza = this.piezas().find((p) => p.id === c.fixture_id);
    const racks = racksDeLaCara(c, pieza?.racks ?? 0);
    return racks.slice(1).map((r) => ({ label: `Rack ${String(r).padStart(2, '0')}`, value: r }));
  });

  nombre(c: FixtureFace): string {
    const p = this.piezas().find((x) => x.id === c.fixture_id);
    return p ? nombreDeCara(p, c) : 'la cara';
  }

  /** El rótulo dentro del dibujo: la letra o el nombre del mueble y qué racks lleva. */
  private corto(c: FixtureFace): string {
    const p = this.piezas().find((x) => x.id === c.fixture_id);
    const base = p?.label || p?.pasillo || p?.tipo || '';
    const desde = c.rack_desde != null ? ` ${String(c.rack_desde).padStart(2, '0')}–${String(c.rack_hasta).padStart(2, '0')}` : '';
    if (c.racks_modo === 'nones' || c.racks_modo === 'pares') return `${base} · ${c.racks_modo}${desde}`;
    if (c.racks_modo === 'rango') return `${base}${desde}`;
    return base;
  }

  nombrePorId(id: string): string {
    const c = this.caras().find((x) => x.id === id);
    return c ? this.nombre(c) : 'el otro tramo';
  }

  lugar(c: FixtureFace): string {
    return lugarEnPalabras(c);
  }

  estaColocada(c: FixtureFace): boolean {
    return colocada(c);
  }

  // ── Tomar y soltar ───────────────────────────────────────────────────────────────────────────

  clicEnCara(id: string): void {
    // El clic que cierra un arrastre ya hizo su trabajo al soltar.
    if (this.arrastreTermino) {
      this.arrastreTermino = false;
      return;
    }
    this.error.set(null);
    this.enRack.set(null);
    this.tomada.set(this.tomada() === id ? null : id);
  }

  /** Tocar un cuadro vacío con una cara en la mano la suelta ahí: tocar y tocar, sin arrastrar. */
  clicEnPlano(ev: MouseEvent): void {
    if (this.arrastreTermino) {
      this.arrastreTermino = false;
      return;
    }
    const id = this.tomada();
    if (!id || this.guardando()) return;
    const q = this.cuadroDe(ev.clientX, ev.clientY);
    if (!q) return;
    this.mover(soltarEn(this.plano(), this.racks(), id, q));
  }

  private arrastreTermino = false;

  agarrar(ev: PointerEvent, id: string): void {
    if (ev.button !== 0 || this.guardando()) return;
    const c = this.plano().find((x) => x.id === id);
    if (!c) return;
    const q = colocada(c) ? this.cuadroDe(ev.clientX, ev.clientY) : null;
    this.arrastre = {
      id,
      dFila: q ? q.fila - (c.fila as number) : 0,
      dColumna: q ? q.columna - (c.columna as number) : 0,
      movio: false,
      x0: ev.clientX,
      y0: ev.clientY,
    };
    const mover = (e: PointerEvent) => this.arrastrando(e);
    const soltar = (e: PointerEvent) => {
      window.removeEventListener('pointermove', mover);
      window.removeEventListener('pointerup', soltar);
      window.removeEventListener('pointercancel', soltar);
      this.alSoltar(e);
    };
    window.addEventListener('pointermove', mover);
    window.addEventListener('pointerup', soltar);
    window.addEventListener('pointercancel', soltar);
  }

  private arrastrando(e: PointerEvent): void {
    const a = this.arrastre;
    if (!a) return;
    if (!a.movio && Math.hypot(e.clientX - a.x0, e.clientY - a.y0) < 6) return;
    a.movio = true;
    const destino = this.destinoDe(e, a);
    if (!destino) {
      this.fantasma.set(null);
      return;
    }
    const c = this.plano().find((x) => x.id === a.id) as CaraDelPlano;
    const r = soltarEn(this.plano(), this.racks(), a.id, destino);
    const rect = rectDeCara({ ...c, fila: destino.fila, columna: destino.columna, mira: c.mira ?? 'abajo' }, this.racks()) as Rect;
    this.fantasma.set({ r: rect, ok: r.ok });
  }

  private alSoltar(e: PointerEvent): void {
    const a = this.arrastre;
    this.arrastre = null;
    this.fantasma.set(null);
    if (!a || !a.movio || e.type === 'pointercancel') return;
    // El navegador manda un clic tras soltar (a la cara o al plano, según dónde quedó el puntero);
    // ese clic no es otro gesto. Si no llega, la marca se apaga sola en la vuelta siguiente.
    this.arrastreTermino = true;
    setTimeout(() => (this.arrastreTermino = false));
    const destino = this.destinoDe(e, a);
    if (!destino) return;
    this.tomada.set(a.id);
    this.mover(soltarEn(this.plano(), this.racks(), a.id, destino));
  }

  private destinoDe(e: PointerEvent, a: Arrastre): Cuadro | null {
    const q = this.cuadroDe(e.clientX, e.clientY);
    if (!q) return null;
    const fila = q.fila - a.dFila;
    const columna = q.columna - a.dColumna;
    return fila >= 1 && columna >= 1 ? { fila, columna } : null;
  }

  private cuadroDe(x: number, y: number): Cuadro | null {
    const el = this.planoEl()?.nativeElement;
    if (!el) return null;
    const box = el.getBoundingClientRect();
    const q = parseFloat(getComputedStyle(el).getPropertyValue('--pe-q')) || 32;
    return cuadroBajo(x - box.left, y - box.top, q, this.ventana());
  }

  // ── Teclado ──────────────────────────────────────────────────────────────────────────────────

  onKey(ev: KeyboardEvent): void {
    if (ev.ctrlKey || ev.metaKey || ev.altKey) {
      if (ev.key === 'z' || ev.key === 'Z') {
        ev.preventDefault();
        this.deshacer();
      }
      // Ctrl + R recarga, Ctrl + flecha es del navegador: no son del editor.
      return;
    }
    if (ev.key === 'Escape' && this.tomada()) {
      ev.preventDefault();
      this.tomada.set(null);
      return;
    }
    const id = this.tomada();
    if (!id || this.guardando()) return;
    // En un campo (el rack donde se parte) las flechas son del campo.
    const t = ev.target as HTMLElement | null;
    if (t && t.closest('input, select, textarea, p-select, [role="listbox"], [role="combobox"]')) return;
    const r = gestoDeTecla(this.plano(), this.racks(), id, { key: ev.key, shift: ev.shiftKey });
    if (!r) return;
    ev.preventDefault();
    this.mover(r, () => this.enfocarCara(id));
  }

  private enfocarCara(id: string): void {
    queueMicrotask(() => this.planoEl()?.nativeElement.querySelector<HTMLElement>(`[data-pe="${id}"]`)?.focus());
  }

  // ── Los gestos que van al servidor ───────────────────────────────────────────────────────────

  girar(mueble: boolean): void {
    const id = this.tomada();
    if (!id) return;
    const r = gestoDeTecla(this.plano(), this.racks(), id, { key: 'r', shift: mueble });
    if (r) this.mover(r);
  }

  sacar(): void {
    const id = this.tomada();
    if (!id) return;
    this.enviarGestos([{ id, fila: null, columna: null, mira: null }], true);
  }

  /** Un movimiento que el dominio ya revisó: si no cabe, se dice por qué y no sale nada. */
  private mover(r: { ok: true; cambios: CaraAcomodada[] } | { ok: false; motivo: string }, despues?: () => void): void {
    if (!r.ok) {
      this.error.set(r.motivo);
      return;
    }
    if (!r.cambios.length) return;
    this.enviarGestos(r.cambios.map((c) => ({ id: c.id, fila: c.fila, columna: c.columna, mira: c.mira })), true, despues);
  }

  private enviarGestos(gestos: SoltarCara[], recordar: boolean, despues?: () => void): void {
    const antes = this.plano();
    const atras = deshacerMover(antes, gestos);
    this.pedir(() => this.api.acomodarPlano({ warehouse_id: this.warehouseId(), zona: this.zona(), gestos }), 'mover la cara', () => {
      if (recordar) this.historia.update((h) => [...h, atras]);
      despues?.();
    });
  }

  partir(): void {
    const c = this.enMano();
    const enRack = this.enRack();
    if (!c || !enRack) return;
    const antes = this.caras();
    this.pedir(() => this.api.partirCara(c.id, { en_rack: enRack }), 'partir la cara', (res) => {
      const nueva = laQueNacio(antes, res.caras);
      if (nueva) this.historia.update((h) => [...h, { tipo: 'partir', queda: c.id, nueva }]);
      this.enRack.set(null);
    });
  }

  unir(a: string, b: string): void {
    const ca = this.plano().find((x) => x.id === a);
    const cb = this.plano().find((x) => x.id === b);
    if (!ca || !cb) return;
    const pieza = this.piezas().find((p) => p.id === ca.fixture_id);
    const enRack = rackDondeSeUnio(ca, cb, pieza?.racks ?? 0);
    // Se queda la del tramo que empieza antes, que es la que contesta el servidor.
    const queda = enRack != null && racksDeLaCara(ca, pieza?.racks ?? 0)[0] < enRack ? a : b;
    this.pedir(() => this.api.unirCaras({ cara_a: a, cara_b: b }), 'unir los tramos', () => {
      if (enRack != null) this.historia.update((h) => [...h, { tipo: 'unir', queda, enRack }]);
      this.tomada.set(queda);
    });
  }

  /** Deshacer es otra petición, no un cambio local: el plano guardado es el que manda. */
  deshacer(): void {
    const h = this.historia();
    const ultimo = h[h.length - 1];
    if (!ultimo || this.guardando()) return;
    const quitar = () => this.historia.update((x) => x.slice(0, -1));
    if (ultimo.tipo === 'mover') {
      this.pedir(() => this.api.acomodarPlano({ warehouse_id: this.warehouseId(), zona: this.zona(), gestos: ultimo.gestos }), 'deshacer', quitar);
    } else if (ultimo.tipo === 'partir') {
      this.pedir(() => this.api.unirCaras({ cara_a: ultimo.queda, cara_b: ultimo.nueva }), 'deshacer', quitar);
    } else {
      this.pedir(() => this.api.partirCara(ultimo.queda, { en_rack: ultimo.enRack }), 'deshacer', quitar);
    }
  }

  /** Una petición a la vez: el botón se apaga al primer clic, antes de que conteste nadie. */
  private pedir(hacer: () => Observable<PlanoResponse>, accion: string, alAcabar: (res: PlanoResponse) => void): void {
    if (this.guardando()) return;
    this.guardando.set(true);
    this.ocupado.emit(true);
    this.error.set(null);
    hacer().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (res) => {
        this.guardando.set(false);
        this.ocupado.emit(false);
        this.carasCambiaron.emit(res.caras);
        alAcabar(res);
      },
      error: (e: HttpErrorResponse) => {
        this.guardando.set(false);
        this.ocupado.emit(false);
        this.error.set(motivoHttp(e, accion));
      },
    });
  }
}
