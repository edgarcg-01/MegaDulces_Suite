import { ChangeDetectionStrategy, Component, ElementRef, ViewChild, computed, input, model, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { nombreDeUnidad } from '../pages/conteo-niveles';
import { avisoDeLaCantidad, botonesDeLaPieza, cuentaDeLaPieza, esCeroTecleado, nativaDe, numeroDeLaCantidad, presentacionDeLaUnidad, SI_NO_HAY, type UnidadContable } from './cantidad-contada.logic';

/**
 * ⭐ `[ICR.R2a]`/`[ICR.R2b]` **La cantidad contada: una sola pieza** para Recontar, Contar y la bandeja de unidades
 * (ley 9, [MET.PRECEDENTE.4]).
 *
 * Lleva el campo del número, la unidad en botones (el rótulo de Contar) y la cuenta en la unidad del producto
 * («3 cajas × 24 = 72 piezas», D22), con el factor que el servidor va a aplicar. Quien la usa pone la pregunta y decide qué
 * hacer al terminar (`listo`, o `tecla` si la pantalla vigila el lector); la pieza no envía nada.
 *
 * - Teclado numérico (`inputmode`), decimal sólo si la unidad lo admite (el kg). Con el teclado de la app
 *   (`tecladoDelSistema = false`, lector Eyoyo) el del teléfono no se abre.
 * - Al enfocar se selecciona lo escrito: corregir 75 por 3 no deja 753 (F8). Campo de texto, no `p-inputnumber`: ni
 *   flechas que cambien el número (F9) ni tope que recorte un código a 1,000,000 ([ICR.Z1.3]).
 * - `conBotones`: menos y más, de 54 px (D21: Contar los conserva). No se quedan con el foco: vuelve al campo.
 * - `conOtra`: la fila de unidades sale aunque haya una sola, con el lugar para el botón «Otra» de la pantalla
 *   (`[ccOtra]`). Lo demás que la pantalla proyecta (el selector completo, los avisos) va debajo de la fila.
 * - La cuenta es la descripción del campo: el lector la lee al enfocar, sin hablar en cada tecla.
 * - ⛔ Un número que no se puede guardar (2.5 en una unidad sin decimales) no muestra cuenta: nunca se dice una cifra que
 *   el servidor no va a guardar. Con `avisaNoValido`, lo dice la pieza.
 * - ⭐ `[ICR.R2d]` (D16) `conNoHay`: el botón «No hay». La pieza no envía: avisa (`noHay`) y la pantalla manda la marca.
 *   Un 0 tecleado no tiene cuenta y la pieza dice «Si no hay, toca «No hay».»: la pantalla no lo guarda.
 */
@Component({
  selector: 'app-cantidad-contada',
  standalone: true,
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <label class="cc-et" [for]="idCampo()">{{ etiqueta() }}</label>
    <div class="cc-fila">
      @if (conBotones()) {
        <button type="button" class="cc-paso" tabindex="-1" aria-label="Restar 1" (mousedown)="$event.preventDefault()" (click)="paso(-1)"><i class="pi pi-minus" aria-hidden="true"></i></button>
      }
      <!-- [ICR.FL.E3] «search» no busca nada: con «text», Chrome de Android pone encima del teclado su franja de llaves y tarjetas (64 px) y «Anotar» queda tapado. Medido en una PDA. -->
      <input #campo type="search" role="textbox" [id]="idCampo()" [attr.inputmode]="!tecladoDelSistema() ? 'none' : admiteDecimales() ? 'decimal' : 'numeric'"
             [attr.pattern]="admiteDecimales() ? null : '[0-9]*'" enterkeyhint="done" autocomplete="off"
             [class]="'cc-num ' + claseDelCampo()" [ngModel]="cantidad()" (ngModelChange)="cantidad.set($event)"
             (focus)="seleccionar()" (click)="seleccionar()" (keydown)="tecla.emit($event)" (keydown.enter)="listo.emit()"
             [attr.aria-invalid]="invalido() || noValido() || cero() || null" [attr.aria-describedby]="descripcion()" />
      @if (conBotones()) {
        <button type="button" class="cc-paso" tabindex="-1" aria-label="Sumar 1" (mousedown)="$event.preventDefault()" (click)="paso(1)"><i class="pi pi-plus" aria-hidden="true"></i></button>
      }
    </div>
    @if (botones().length || conOtra()) {
      <div class="cc-unidades" role="group" aria-label="¿En qué contaste?">
        @for (b of botones(); track b.unit) {
          <button type="button" class="cc-unidad" [class.cc-unidad--sel]="marcarBoton() && b.unit === unidadElegida()"
                  [attr.aria-pressed]="marcarBoton() && b.unit === unidadElegida()" [attr.aria-label]="b.completa" (click)="elegir(b.unit)">{{ b.etiqueta }}</button>
        }
        <ng-content select="[ccOtra]" />
      </div>
    }
    @if (ofreceNoHay()) {
      <button type="button" class="cc-nohay" [disabled]="noHayDeshabilitado()" (click)="noHay.emit()">
        <i class="pi pi-ban" aria-hidden="true"></i> No hay
      </button>
    }
    <ng-content />
    @if (aviso(); as a) {
      <p class="cc-aviso" [id]="idAviso" role="status">{{ a }}</p>
    }
    @if (cuentaAparte(); as t) {
      <p class="cc-cuenta" [class.cc-solo-lector]="!cuentaVisible()" [id]="idEquivale"><b>{{ t }}</b></p>
    } @else if (cuenta(); as c) {
      <p class="cc-cuenta" [class.cc-solo-lector]="!cuentaVisible()" [id]="idEquivale">{{ c.operacion }} <b>{{ c.total }}</b><span class="cc-pregunta">{{ c.pregunta }}</span></p>
    } @else if (presentacion()) {
      <p class="cc-equivale" [class.cc-solo-lector]="!cuentaVisible()" [id]="idEquivale">{{ presentacion() }}</p>
    }
  `,
  styles: [
    `
      :host { display: block; }
      /* [ICR.FL.C1] La cuenta la sigue leyendo el lector de pantalla aunque no se pinte (la pantalla la dice en su botón). */
      .cc-solo-lector { position: absolute !important; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
      .cc-et { display: block; margin-bottom: var(--sp-1); font-size: var(--fs-body); font-weight: var(--fw-bold, 700); color: var(--text-main); }
      .cc-fila { display: flex; gap: var(--sp-2); align-items: stretch; }
      .cc-num { appearance: textfield; }
      .cc-num::-webkit-search-cancel-button { display: none; }
      .cc-num {
        flex: 1 1 auto; min-width: 0; min-height: 52px; padding: var(--sp-2) var(--sp-3); border: 1px solid var(--fg-2); border-radius: var(--r-md);
        background: var(--card-bg); color: var(--text-main); text-align: center; font-family: var(--font-mono); font-variant-numeric: tabular-nums;
        font-weight: var(--fw-bold, 700); font-size: calc(var(--fs-h2) * 1.4);
        scroll-margin-top: var(--cc-margen-arriba, 0px);
      }
      .cc-num:focus-visible, .cc-paso:focus-visible, .cc-unidad:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
      .cc-paso {
        flex: 0 0 54px; min-height: 52px; display: inline-flex; align-items: center; justify-content: center; border: 1px solid var(--border-color);
        border-radius: var(--r-md); background: var(--card-bg); color: var(--text-main); cursor: pointer;
      }
      .cc-unidades { display: flex; flex-wrap: nowrap; gap: var(--sp-2); margin-top: var(--sp-2); }
      .cc-unidad {
        flex: 1 1 0; min-width: 0; min-height: 48px; padding: 0 var(--sp-2); border: 1px solid var(--fg-2); border-radius: var(--r-md);
        background: var(--card-bg); color: var(--text-main); font-size: var(--fs-body); font-weight: var(--fw-bold, 700); line-height: 1.15;
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: pointer;
      }
      .cc-unidad--sel { border: 2px solid var(--action); background: var(--overlay-selected); }
      .cc-unidades:has(> :nth-child(4)) .cc-unidad { padding: 0 var(--sp-1); font-size: var(--fs-sm); }
      .cc-cuenta {
        display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 var(--sp-1); margin: var(--sp-2) 0 0; padding: var(--sp-1) var(--sp-3);
        border: 1px solid var(--border-color); border-left-width: 3px; border-radius: var(--r-md); background: var(--hover-bg);
        font-family: var(--font-mono); font-variant-numeric: tabular-nums; font-size: var(--fs-sm); color: var(--text-muted);
      }
      .cc-cuenta b { font-size: var(--fs-h3, 1.15rem); font-weight: var(--fw-bold, 700); color: var(--text-main); }
      .cc-pregunta {
        flex-basis: 100%; font-family: inherit; font-size: var(--fs-xs); line-height: 1.35;
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      .cc-equivale, .cc-aviso { margin: var(--sp-1) 0 0; font-size: var(--fs-body); color: var(--text-muted); font-variant-numeric: tabular-nums; }
      .cc-aviso { color: var(--warn-soft-fg); }
      .cc-nohay {
        display: flex; width: 100%; min-height: 48px; margin-top: var(--sp-2); align-items: center; justify-content: center; gap: var(--sp-2);
        border: 1px solid var(--fg-2); border-radius: var(--r-md); background: var(--card-bg); color: var(--text-main);
        font-size: var(--fs-body); font-weight: var(--fw-bold, 700); cursor: pointer;
      }
      .cc-nohay:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
      .cc-nohay:disabled { opacity: 0.5; cursor: not-allowed; }
    `,
  ],
})
export class CantidadContadaComponent {
  /** La pregunta del campo («¿Cuántas cajas hay?»). */
  readonly etiqueta = input.required<string>();
  /** Las unidades en que se puede contar. Con una sola no hay botones (salvo `conOtra`). */
  readonly unidades = input<readonly UnidadContable[]>([]);
  /** Las unidades usadas antes con este producto en este teléfono: van primero (Contar, [ICR.Z1.3]). */
  readonly usadas = input<readonly string[]>([]);
  readonly admiteDecimales = input(false);
  /** Clase extra del campo (los estilos viven en la pieza: los de la pantalla no la alcanzan). */
  readonly claseDelCampo = input('');
  /** El id del campo, si la pantalla lo necesita fijo. */
  readonly idDelCampo = input<string | null>(null);
  readonly invalido = input(false);
  readonly describedBy = input<string | null>(null);
  /** D21: los botones de menos y más. */
  readonly conBotones = input(false);
  /** `false` con el teclado de la app: el campo no abre el del teléfono. */
  readonly tecladoDelSistema = input(true);
  /** La fila de unidades sale aunque haya una sola, con el lugar del botón «Otra» de la pantalla. */
  readonly conOtra = input(false);
  /** Una cuenta que arma la pantalla (la mixta: «3 cajas + 2 piezas = 74 pza»), en lugar de la de una unidad. */
  readonly cuentaAparte = input<string | null>(null);
  /** `[ICR.RD13]` Cuántos botones de unidad caben (Contar: 3 y su «Otra»; Recontar: todas). */
  readonly maximoDeBotones = input(3);
  /** `[ICR.RD.M5]` Los botones dicen la unidad con su nombre («Caja», «Pieza»), siempre igual; la presentación va en la cuenta. */
  readonly nombreCompleto = input(false);
  /**
   * `[ICR.FL.C1]` `false`: la cuenta («3 cajas × 24 = 72 piezas») no se pinta, porque la pantalla ya la dice en su botón
   * («Anotar 3 cajas = 72 piezas»); el lector de pantalla la sigue leyendo como descripción del campo.
   */
  readonly cuentaVisible = input(true);
  /** `false` mientras la pantalla tiene abierto su selector completo («Otra»): ningún botón se marca. */
  readonly marcarBoton = input(true);
  /** La pieza dice «Sólo números enteros» si lo tecleado no se puede guardar (Recontar lo dice por su cuenta). */
  readonly avisaNoValido = input(false);
  /** `[ICR.R2d]` El botón «No hay» (D16). */
  readonly conNoHay = input(false);
  /** Mientras la pantalla no puede mandar «No hay» (enviando, «Corregir», una captura mixta a medias). */
  readonly noHayDeshabilitado = input(false);
  /** Lo tecleado, tal cual (la pantalla lo lee con `numeroDeLaCantidad` o con su propia regla). */
  readonly cantidad = model('');
  /** La unidad elegida; `null` = la nativa. Una que no está en la lista no marca ningún botón. */
  readonly unidad = model<string | null>(null);
  readonly listo = output<void>();
  /** `[ICR.R2d]` Tocaron «No hay»: la pantalla lo manda con su marca. */
  readonly noHay = output<void>();
  /** Cada toque en un botón de unidad, aunque sea la ya elegida (el model sólo avisa si cambia): Contar cierra «Otra». */
  readonly unidadTocada = output<string>();
  /** Cada tecla del campo, para la pantalla que distingue un lector de una persona ([ICR.Z1.3]). */
  readonly tecla = output<KeyboardEvent>();

  @ViewChild('campo') private campo?: ElementRef<HTMLInputElement>;

  /** El contador de ids, ANTES del campo que lo usa: al revés tiró el build de R2a (TS2729, 5078faac5). */
  private static n = 0;
  private readonly num = ++CantidadContadaComponent.n;
  /** El id de la línea de la cuenta, único por pieza. */
  readonly idEquivale = `cc-equivale-${this.num}`;
  readonly idAviso = `cc-aviso-${this.num}`;
  readonly idCampo = computed(() => this.idDelCampo() ?? `cc-num-${this.num}`);

  readonly botones = computed(() => {
    const bs = botonesDeLaPieza(this.unidades(), this.usadas(), this.conOtra(), this.maximoDeBotones());
    if (!this.nombreCompleto()) return bs;
    return bs.map((b) => {
      const n = nombreDeUnidad(b.unit, 1);
      return n ? { ...b, etiqueta: n.charAt(0).toUpperCase() + n.slice(1) } : b;
    });
  });
  /** `[ICR.FL.E2]` Con una cantidad escrita, «No hay» se contradice con ella y empuja «Anotar» debajo del teclado: se quita. */
  readonly ofreceNoHay = computed(() => this.conNoHay() && !((numeroDeLaCantidad(this.cantidad(), this.admiteDecimales()) ?? 0) > 0));
  readonly unidadElegida = computed(() => this.unidad() ?? nativaDe(this.unidades())?.unidad ?? null);
  readonly numero = computed(() => numeroDeLaCantidad(this.cantidad(), this.admiteDecimales()));
  readonly noValido = computed(() => !!String(this.cantidad() ?? '').trim() && this.numero() === null);
  /** Sin cuenta para un 0 tecleado con «No hay» a la vista (`[ICR.R2d]`): no se escribe una cifra que no se guarda. */
  readonly cuenta = computed(() => (this.cero() ? null : cuentaDeLaPieza(this.numero(), this.unidadElegida(), this.unidades())));
  /** `[ICR.R2d]` Un 0 tecleado con el botón «No hay» a la vista: no tiene cuenta y se dice cómo se dice «no hay». */
  readonly cero = computed(() => this.conNoHay() && esCeroTecleado(this.cantidad(), this.admiteDecimales()));
  readonly aviso = computed(() => (this.cero() ? SI_NO_HAY : this.avisaNoValido() ? avisoDeLaCantidad(this.cantidad(), this.admiteDecimales()) : null));
  readonly presentacion = computed(() => (String(this.cantidad() ?? '').trim() ? '' : presentacionDeLaUnidad(this.unidadElegida(), this.unidades()) ?? ''));
  private readonly hayDescripcion = computed(() => !!(this.cuentaAparte() || this.cuenta() || this.presentacion()));
  readonly descripcion = computed(() => [this.describedBy(), this.aviso() ? this.idAviso : null, this.hayDescripcion() ? this.idEquivale : null].filter(Boolean).join(' ') || null);

  /** Al elegir unidad el foco vuelve al campo sólo si está vacío: si ya hay número, reabrir el teclado taparía la cuenta. */
  elegir(unidad: string): void {
    this.unidad.set(unidad);
    this.unidadTocada.emit(unidad);
    if (!String(this.cantidad() ?? '').trim()) this.enfocar();
  }

  /**
   * D21: uno menos o uno más sobre lo escrito (nunca abajo de cero; sobre un texto que no es número, desde cero).
   * ⛔ (auditoría R2b) El foco NO se queda en el botón: vuelve al campo, como en el p-inputnumber de antes. Si se quedara,
   * el siguiente escaneo caería en el botón y su Enter sumaría uno en silencio.
   */
  paso(d: 1 | -1): void {
    const n = this.numero() ?? 0;
    this.cantidad.set(String(Math.max(0, +(n + d).toFixed(3))));
    this.enfocar();
  }

  enfocar(): void {
    this.campo?.nativeElement.focus();
  }

  seleccionar(): void {
    this.campo?.nativeElement.select();
  }
}
