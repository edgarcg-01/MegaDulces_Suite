import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, OnDestroy, effect, input, output, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { BrowserMultiFormatReader, IScannerControls } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import { controlesSiSigueAbierta, detenerLector } from '../../../../shared/util/lector-camara.util';
import { camaraDisponible, motivoSinCamara, TEXTO_SIN_ACCESO_A_CAMARA } from '@megadulces/ui-web';

/**
 * **La barra única del Andén — escanear y buscar son el mismo campo.**
 *
 * No es un campo de escaneo con un buscador al lado: **dos inputs compitiendo por
 * el foco es justo lo que rompe una pistola en modo wedge**, porque el disparo se
 * va al elemento equivocado y el operario tiene que tocar la pantalla con guantes
 * antes de cada lectura.
 *
 * Con un solo campo:
 *  - **La pistola dispara** y, si el código deja una sola coincidencia, `Enter`
 *    abre ese renglón. Ese es el gesto completo: apuntar y disparar.
 *  - **Tecleando filtra en vivo** por nombre, SKU y —en Ubicación— por rack, sin
 *    acentos ni mayúsculas. Es la salida cuando la etiqueta está rota.
 *  - **El mismo Enter sirve para los dos.** El operario no tiene que saber en qué
 *    modo está.
 *
 * El foco vuelve solo tras cada disparo, cada guardado y cada cierre de panel: el
 * padre llama `enfocar()`. Sin eso no hay ráfaga.
 */
@Component({
  selector: 'app-scan-field',
  standalone: true,
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="sf">
      <div class="sf-row" [class.sf-con]="compacto()">
        @if (compacto()) { <i class="pi pi-barcode sf-ic" aria-hidden="true"></i> }
        <input
          #campo
          class="sf-in"
          type="text"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          [attr.inputmode]="(soloLector() || compacto()) && !teclado() ? 'none' : numerico() ? 'numeric' : 'text'"
          [attr.enterkeyhint]="soloLector() ? 'send' : null"
          [attr.aria-label]="etiqueta()"
          [placeholder]="compacto() && !activo() ? 'Toca aquí para activar la pistola' : placeholder()"
          [ngModel]="valor()"
          (ngModelChange)="valorChange.emit($event)"
          (keydown.enter)="enterAqui = true"
          (keyup.enter)="alEnter(campo)"
          (keyup.escape)="limpiar()"
          (focus)="activo.set(true)"
          (blur)="activo.set(false)"
        />
        @if (valor()) {
          @if (rotulos().borrar; as b) { <button type="button" class="sf-esc" (click)="limpiar()">{{ b }}</button> }
          @else { <button type="button" class="sf-x icon-btn" aria-label="Limpiar" (click)="limpiar()">✕</button> }
        }
        @if (compacto() && conTeclado()) {
          <button type="button" class="sf-esc" [attr.aria-pressed]="teclado()" (click)="alternarTeclado()">{{ teclado() ? rotulos().cerrar : rotulos().abrir }}</button>
        }
        @if (conCamara()) {
          <button type="button" class="sf-cam icon-btn" aria-label="Escanear con la cámara" (click)="abrirCamara()">
            <i class="pi pi-camera" aria-hidden="true"></i>
          </button>
        }
      </div>

      @if (camaraAbierta()) {
        <div class="sf-cam-ov" role="dialog" aria-modal="true" aria-label="Escaneo con la cámara">
          <video #video class="sf-cam-vid" playsinline muted></video>
          <button #cancelar type="button" class="sf-cam-x" (click)="cerrarCamara()"
            (keyup.escape)="cerrarCamara()">Cancelar</button>
        </div>
      }

      @if (!compacto()) {
      <div class="sf-pie">
        <span class="sf-est" [class.sf-listo]="activo()">
          <span class="sf-dot" aria-hidden="true"></span>
          {{ activo() ? 'Pistola lista' : 'Toca el campo para activar la pistola' }}
        </span>
        @if (soloLector()) {
          <button type="button" class="sf-tec" [attr.aria-pressed]="teclado()" (click)="alternarTeclado()">
            {{ teclado() ? 'Ocultar teclado' : 'Escribir código' }}
          </button>
        } @else if (valor() && total()) {
          <span class="sf-cnt">{{ visibles() }} de {{ total() }}</span>
        }
      </div>
      }
    </div>
  `,
  styles: [`
    :host { display: block; }
    .sf-row { display: flex; gap: var(--sp-2); }
    .sf-in {
      flex: 1; min-width: 0;
      /* 52px: se teclea con guantes. No se deja al --tap-min porque ése vale 0
         en puntero fino, y el andén también corre en equipos que se declaran así. */
      min-height: 52px; padding: var(--sp-2) var(--sp-3);
      background: var(--card-bg); color: var(--text-main);
      border: 1px solid var(--border-color); border-radius: var(--r-md);
      font: inherit; font-size: var(--fs-body); font-weight: var(--fw-medium);
    }
    .sf-con { position: relative; }
    .sf-con .sf-in { padding-left: var(--sp-10); }
    .sf-ic { position: absolute; left: var(--sp-3); top: 18px; font-size: var(--fs-lg); line-height: 1; color: var(--text-muted); pointer-events: none; }
    .sf-in:focus {
      outline: none; border-color: var(--action);
      box-shadow: 0 0 0 3px var(--action-ring);
    }
     .sf-in:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
    .sf-in::placeholder { color: var(--text-faint); font-weight: var(--fw-regular); }
    /* La clase icon-btn va a propósito: es el selector que ya aplica --tap-min
       en styles.css. Renombrarla rompe el tamaño táctil sin que se note. */
    .sf-x, .sf-cam {
      flex: 0 0 auto; min-width: 52px; min-height: 52px;
      background: var(--card-bg); color: var(--text-muted);
      border: 1px solid var(--border-color); border-radius: var(--r-md);
      font: inherit; cursor: pointer;
    }
    .sf-x:hover, .sf-cam:hover { border-color: var(--action); color: var(--action); }
    .sf-esc {
      flex: 0 0 auto; min-height: 52px; max-width: 5.5rem; padding: 0 var(--sp-3); cursor: pointer; font: inherit; font-size: var(--fs-sm); line-height: 1.15; text-align: center;
      background: var(--card-bg); color: var(--text-main); font-weight: var(--fw-bold); border: 1px solid rgba(var(--ink-rgb), 0.4); border-radius: var(--r-md);
    }
    .sf-esc:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .sf-pie {
      display: flex; align-items: center; justify-content: space-between; gap: var(--sp-2);
      margin-top: var(--sp-1); font-size: var(--fs-micro);
    }
    .sf-est { display: flex; align-items: center; gap: 6px; color: var(--text-faint); }
    .sf-listo { color: var(--ok-soft-fg); }
    .sf-dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
    .sf-cnt { color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .sf-tec {
      min-height: 44px; padding: 0 var(--sp-2); background: none; border: 0; cursor: pointer;
      color: var(--text-muted); font: inherit; font-size: var(--fs-sm); text-decoration: underline;
    }
    .sf-tec:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .sf-cam-ov {
      position: fixed; inset: 0; z-index: 1200;
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--sp-3);
      /* Fondo propio, no un negro puro: el token vale en ambos temas. */
      background: var(--layout-bg); padding: var(--sp-3);
    }
    .sf-cam-vid { width: min(100%, 520px); aspect-ratio: 4 / 3; object-fit: cover;
      background: var(--surface-ground); border-radius: var(--r-md); }
    .sf-cam-x {
      min-height: 52px; min-width: 160px; padding: 0 var(--sp-4);
      background: var(--card-bg); color: var(--text-main);
      border: 1px solid var(--border-color); border-radius: var(--r-md);
      font: inherit; font-weight: var(--fw-bold); cursor: pointer;
    }
  `],
})
export class ScanFieldComponent implements AfterViewInit, OnDestroy {
  readonly valor = input.required<string>();
  readonly etiqueta = input('Escanea o busca');
  readonly placeholder = input('Escanea o escribe para buscar');
  readonly numerico = input(false);
  readonly conCamara = input(true);
  /**
   * `[PQ.190]` Aquí sólo se lee, no se busca: el teclado del teléfono no sale solo (tapaba media pantalla en cada lectura)
   * y se pide con un botón. Sin el contador, que es de buscar. Y lo que teclee el lector siempre cae aquí: si el foco quedó
   * en un botón o en un renglón, la primera tecla lo trae de vuelta.
   */
  readonly soloLector = input(false);
  /**
   * `[PQ.112.13]` En el equipo de mano cada renglón cuenta: sin pie. Que la pistola está lista lo dice el campo mismo, y el
   * teclado del teléfono se pide con «Escribir», también donde se busca.
   */
  readonly compacto = input(false);
  /** En compacto, el botón «Escribir». Se quita donde el renglón es para otra cosa y el código también se puede escoger de una lista. */
  readonly conTeclado = input(true);
  /** `[PQ.112.23]` Cómo se llaman los botones del campo. Con `borrar`, la ✕ lo dice con palabras (DR46). */
  readonly rotulos = input<{ abrir: string; cerrar: string; borrar?: string }>({ abrir: 'Escribir', cerrar: 'Ocultar' });
  /** Coincidencias visibles / total, para el contador `N de M`. */
  readonly visibles = input(0);
  readonly total = input(0);
  /** Reenfoca cuando cambia: el padre lo incrementa tras guardar o cerrar panel. */
  readonly refocoTick = input(0);

  readonly valorChange = output<string>();
  readonly enter = output<void>();
  /** Motivo por el que la cámara no abrió, para que el padre lo muestre. */
  readonly sinCamara = output<string>();
  /** `[UB.VN.12]` El fallo con su nombre, para que la página lo registre. `output` nuevo: no cambia a nadie. */
  readonly falloCamara = output<{ motivo: string; seguro: boolean | null }>();

  readonly activo = signal(false);
  readonly teclado = signal(false);
  /** El Enter que se suelta aquí también se oprimió aquí. Uno que anotó la fecha en otro campo no es un Enter en blanco de éste. */
  enterAqui = false;
  readonly camaraAbierta = signal(false);
  private readonly campo = viewChild<ElementRef<HTMLInputElement>>('campo');
  private readonly video = viewChild<ElementRef<HTMLVideoElement>>('video');
  private readonly cancelar = viewChild<ElementRef<HTMLButtonElement>>('cancelar');
  private lector?: BrowserMultiFormatReader;
  private controles?: IScannerControls;

  constructor() {
    effect(() => {
      this.refocoTick();
      this.enfocar();
    });
  }

  ngAfterViewInit(): void {
    this.enfocar();
    if (this.soloLector()) document.addEventListener('keydown', this.alTeclearFuera);
  }

  /** El foco se toma ANTES de que la tecla escriba, así que ni la primera letra del código se pierde. */
  private readonly alTeclearFuera = (e: KeyboardEvent): void => {
    const el = this.campo()?.nativeElement;
    if (!el || this.camaraAbierta() || e.ctrlKey || e.altKey || e.metaKey || e.key.length !== 1 || e.key === ' ') return;
    if (document.activeElement?.closest('input, textarea, select, [contenteditable], [role="dialog"]')) return;
    el.focus();
  };

  /** Devuelve el foco y selecciona: el siguiente disparo pisa lo anterior. */
  enfocar(): void {
    setTimeout(() => {
      const el = this.campo()?.nativeElement;
      if (!el) return;
      // Donde sólo se lee: si ya lo tiene, el lector puede ir a media caja y seleccionar le borraría lo que lleva escrito. Y
      // tomarlo no mueve la pantalla, que puede estar más abajo, en lo contado.
      if (this.soloLector() && document.activeElement === el) return;
      el.focus({ preventScroll: this.soloLector() });
      el.select();
    }, 0);
  }

  /**
   * Con `soloLector` el campo se vacía aquí mismo y no por `valor`: si el código y su Enter llegan juntos, el padre pasa de
   * vacío a vacío sin que Angular lo note, el código se queda escrito y el siguiente se le pega.
   */
  alEnter(el: HTMLInputElement): void {
    const propio = this.enterAqui;
    this.enterAqui = false;
    if (this.soloLector() && !el.value.trim() && !propio) return;
    this.enter.emit();
    if (this.soloLector()) el.value = '';
    // Ya se escribió el código: el teclado se guarda, para que se vea lo que se abrió.
    if (this.compacto() && this.teclado()) this.alternarTeclado();
  }

  /** El teléfono sólo revisa si saca el teclado al recibir el foco: se suelta y se vuelve a tomar. */
  alternarTeclado(): void {
    this.teclado.set(!this.teclado());
    this.campo()?.nativeElement.blur();
    this.enfocar();
  }

  limpiar(): void {
    this.valorChange.emit('');
    this.enfocar();
  }

  // ── Cámara (respaldo cuando no hay pistola o la etiqueta no lee) ───────────

  /**
   * La cámara es **respaldo**, no el camino principal: en el andén la pistola es
   * más rápida y no obliga a encuadrar. Sirve cuando el handheld no la trae, o
   * cuando el código quedó arrugado y la pistola no engancha.
   */
  async abrirCamara(): Promise<void> {
    // `getUserMedia` no existe fuera de contexto seguro: en http de LAN el botón
    // tiene que decir por qué no abre, no quedarse mudo.
    if (!camaraDisponible()) {
      this.sinCamara.emit(TEXTO_SIN_ACCESO_A_CAMARA);
      this.falloCamara.emit({ motivo: 'sin_getusermedia', seguro: typeof isSecureContext === 'boolean' ? isSecureContext : null });
      return;
    }
    this.camaraAbierta.set(true);
    setTimeout(() => this.cancelar()?.nativeElement?.focus(), 150);
    setTimeout(async () => {
      const v = this.video()?.nativeElement;
      if (!v) return;
      const hints = new Map();
      // Sólo los formatos de retail: menos trabajo por intento, engancha antes.
      hints.set(DecodeHintType.POSSIBLE_FORMATS, [
        BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E,
        BarcodeFormat.CODE_128,
        // La caja cerrada suele traer ITF. Donde se busca por producto no se pide: cada formato de más tarda.
        ...(this.soloLector() ? [BarcodeFormat.ITF] : []),
      ]);
      this.lector = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 100 });
      try {
        this.controles = controlesSiSigueAbierta(await this.lector.decodeFromConstraints(
          { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } },
          v,
          (r) => { if (r) this.leido(r.getText()); },
        ), this.camaraAbierta());
      } catch (e) {
        // `[UB.VN.12]` Ver el comentario gemelo en `product-scan-field`: el motivo real, no uno solo
        // para todos los casos, y el fallo queda registrado.
        this.cerrarCamara();
        this.sinCamara.emit(motivoSinCamara(e));
        this.falloCamara.emit({
          motivo: String((e as { name?: unknown } | null)?.name ?? 'desconocido'),
          seguro: typeof isSecureContext === 'boolean' ? isSecureContext : null,
        });
      }
    }, 80);
  }

  private leido(raw: string): void {
    // El zumbido confirma sin mirar la pantalla: en el andén se lee de reojo.
    if (navigator.vibrate) navigator.vibrate(80);
    this.cerrarCamara();
    this.valorChange.emit(raw.trim());
    // Un tick para que el padre recalcule el filtro antes de resolver el Enter.
    setTimeout(() => this.enter.emit(), 0);
  }

  cerrarCamara(): void {
    this.camaraAbierta.set(false);
    detenerLector(this.controles);
    this.controles = undefined;
    this.lector = undefined;
    this.enfocar();
  }

  ngOnDestroy(): void {
    document.removeEventListener('keydown', this.alTeclearFuera);
    this.cerrarCamara();
  }
}
