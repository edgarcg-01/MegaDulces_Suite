import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, ViewChild, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { AuthService } from '../../../core/services/auth.service';
import { CountFocusService } from '../../../core/services/count-focus.service';
import { InventoryMonitorSocketService } from '../../comercial/inventory-monitor-socket.service';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { motivoHttp } from '../shared/http-motivo';
import { guardarBorrador, leerBorrador, limpiarBorradoresViejos } from '../seguimiento/borrador-del-conteo';
import { CapturaMixta } from '../seguimiento/captura-mixta';
import { OtrasUbicaciones } from '../seguimiento/otras-ubicaciones';
import { dichoDeLaParada, loQueSigue, nombreDeZona } from '../seguimiento/recorrido.logic';
import { SeguimientoApi, type CountFollowUpStop, type MyFollowUpRoute } from '../seguimiento/seguimiento.api';
import { diaCorto, enPalabras, rotuloCorto, tituloDeTarea, vacioDeLaLista } from '../seguimiento/seguimiento.logic';

/**
 * ⭐⭐ `[ICR.SEG.14]` **«Buscar y recontar» por recorrido** (C3; tipo `piso`: «¿qué sigue aquí?»). Reemplaza al conteo de
 * uno por uno (`[ICR.SEG.4]`) en la misma ruta.
 *
 * Propósito: contar lo que hay en el lugar donde la persona está parada, y caminar al siguiente. Toda la tienda primero,
 * luego la bodega, pasillo por pasillo, y al final «Lo que no tiene lugar» (DS14, DS15). El orden lo decide el servidor;
 * el sistema suma los lugares de cada producto (DS13). Arriba y grande: el pasillo y la ubicación; el cambio de pasillo
 * se anuncia. La cantidad, en las unidades de la ficha, mezcladas si hace falta (DS17).
 *
 * `[ICR.SEG.32]` «Más unidades»: se cuenta en lo que se encontró, aunque la ficha no lo tenga (DS27). Se pregunta cuánto trae; quien no
 * sabe lo deja vacío y se guarda igual: lo confirma Prevención.
 *
 * `[ICR.SEG.31]` «Agregar otra ubicación»: si el producto también está en bodega o en otro anaquel, se anota ahí mismo y se
 * guarda todo junto. Reemplaza a «Lo vi en otro lugar», que se usó 2 veces en 839 conteos y llegaba tarde (DS26).
 *
 * ⛔ Ciega: ni Kepler, ni lo que contó el inventario, ni si cuadró. ⛔ En línea: sin red no se guarda, y lo escrito se
 * queda en el teléfono, aunque se cierre la pantalla.
 */
@Component({
  selector: 'app-almacen-seguimiento-recorrido',
  standalone: true,
  imports: [FormsModule, ButtonModule, LoadStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="bc-page">
      <header class="bc-head">
        <div>
          <h1>Buscar y recontar</h1>
          @if (sigue(); as s) {
            <span class="bc-sub">{{ s.tarea.folio }}@if (s.tarea.warehouse) { · {{ s.tarea.warehouse }} } · te faltan {{ productos() }} · vence el {{ dia(s.tarea.due_at) }}</span>
          }
        </div>
        <button pButton type="button" [text]="true" severity="secondary" size="small" (click)="salir()" aria-label="Salir de Buscar y recontar">
          <span class="p-button-icon p-button-icon-left pi pi-arrow-left" aria-hidden="true"></span><span class="p-button-label">Salir</span>
        </button>
      </header>

      @if (!sigue() && error(); as e) { <p class="bc-error" role="alert">{{ e }}</p> }

      <app-load-state class="bc-cuerpo" [loading]="ruta() === null && !errorCarga()" [error]="errorCarga()" [isEmpty]="!!ruta() && !sigue()"
                      [skeletonRows]="3" errorTitle="No se pudo leer tu lista" emptyIcon="pi-check-circle"
                      [emptyTitle]="vacio().titulo" [emptyHint]="vacio().pista" (retry)="cargar()">
        @if (hecho(); as h) { <p class="bc-hecho" role="status"><i class="pi pi-check" aria-hidden="true"></i> Listo: {{ h }}.</p> }

        @if (sigue(); as s) {
          <!-- Dónde estás: el pasillo y la ubicación, grandes y arriba; su cambio se anuncia (regla 11). -->
          <section class="bc-lugar" aria-live="polite" aria-atomic="true" [attr.aria-label]="'Dónde contar: ' + s.donde">
            <!-- Una sola línea: al cambiar de pasillo dice «Ahora: Bodega · pasillo A» en vez de repetir el pasillo abajo. -->
            <p class="bc-paso" [class.bc-cambio]="!!cambio()">@if (cambio()) {<i class="pi pi-directions" aria-hidden="true"></i> Ahora: }{{ s.donde }}</p>
            @if (s.bin) { <p class="bc-bin">{{ s.bin }}</p> } @else { <p class="bc-sin-lugar">Búscalo en tienda y bodega</p> }
            <p class="bc-resto">{{ resto() }}</p>
          </section>

          <section class="bc-tarea" [attr.aria-label]="titulo(s.tarea)">
            <p class="bc-tipo">{{ titulo(s.tarea) }}</p>
            <h2 class="bc-producto">{{ s.tarea.name || 'Producto sin nombre' }}</h2>
            @if (s.tarea.sku) { <p class="bc-sku">{{ s.tarea.sku }}</p> }
          </section>

          @if (!cap.unidades().length) {
            <p class="bc-aviso" role="note">Este producto no tiene unidad en Kepler para esta sucursal. Avisa a Prevención y sigue con otro.</p>
          } @else {
            @if (recuperado()) { <p class="bc-nota" role="status">Recuperamos lo que habías escrito.</p> }
            <label class="bc-campo">
              <span class="bc-campo-et">{{ cap.pregunta() }}</span>
              <input #campo type="text" (focus)="alEnfocar($event)" inputmode="decimal" enterkeyhint="done" autocomplete="off" class="bc-num"
                     [ngModel]="cap.texto()" (ngModelChange)="cap.texto.set($event); error.set(null)" (keydown.enter)="alTerminar()"
                     [attr.aria-invalid]="!!cap.errorNumero()" aria-describedby="bc-error" />
            </label>
            <div class="bc-chips" role="group" aria-label="En qué unidad contaste">
              @for (u of cap.botones(); track u.unit) {
                <button type="button" class="bc-chip bc-chip--unidad" [class.bc-chip--sel]="u.unit === cap.unidad()" [attr.aria-pressed]="u.unit === cap.unidad()"
                        [attr.aria-label]="u.texto" (click)="escogerUnidad(cap, u.unit)">{{ corto(u.unit) }}</button>
              }
              @if (cap.hayMas()) { <button type="button" class="bc-chip bc-chip--mas" (click)="verMasUnidades(cap, $event)">Más unidades</button> }
            </div>
            @if (cap.preguntaTrae(); as p) {
              <label class="bc-campo">
                <span class="bc-campo-et">{{ p }}</span>
                <input #traeCampo type="text" (focus)="alEnfocar($event)" inputmode="decimal" enterkeyhint="done" autocomplete="off" class="bc-num"
                       [ngModel]="cap.textoTrae()" (ngModelChange)="cap.ponerTrae($event); error.set(null)" (keydown.enter)="alTerminarTrae()"
                       [attr.aria-invalid]="!!cap.errorTrae()" aria-describedby="bc-trae-pista bc-error" />
              </label>
              <p id="bc-trae-pista" class="bc-nota">Si no sabes, déjalo vacío: Prevención lo confirma antes de sumarlo.</p>
            }
            <p class="sr-only" aria-live="polite">{{ cap.anuncio() }}</p>
            @if (cap.cuenta(); as c) { <p class="bc-total">{{ c }}</p> }
            @if (cap.puedeAgregar() || cap.partes().length || !otras.abierto()) {
              <div class="bc-mixta">
                @if (cap.puedeAgregar()) {
                  <button pButton type="button" [text]="true" size="small" severity="secondary" (click)="agregarOtra()">
                    <span class="p-button-icon p-button-icon-left pi pi-plus" aria-hidden="true"></span><span class="p-button-label">Agregar otra unidad</span>
                  </button>
                }
                @if (cap.partes().length) {
                  <button pButton type="button" [text]="true" size="small" severity="secondary" (click)="quitarUltima()">
                    <span class="p-button-label">Quitar {{ cap.ultimaParte() }}</span>
                  </button>
                }
                @if (!otras.abierto()) {
                  <button #abrirOtraBtn pButton type="button" [text]="true" size="small" severity="secondary" [disabled]="enviando()" (click)="abrirOtra()">
                    <span class="p-button-icon p-button-icon-left pi pi-plus" aria-hidden="true"></span><span class="p-button-label">{{ s.bin ? 'Agregar otra ubicación' : 'Agregar ubicación' }}</span>
                  </button>
                }
              </div>
            }

            <!-- [ICR.SEG.31] La otra ubicación se anota aquí mismo y se guarda junto con ésta. -->
            @if (otras.abierto()) {
              <section class="bc-otra" role="group" [attr.aria-label]="s.bin ? 'Agregar otra ubicación' : 'Agregar ubicación'">
                <label class="bc-campo">
                  <span class="bc-campo-et">¿En qué ubicación?</span>
                  <input #otraCampo type="text" (focus)="alEnfocar($event)" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="next" class="bc-texto"
                         [ngModel]="otras.codigo()" (ngModelChange)="otras.codigo.set($event); otras.error.set(null)" (keydown.enter)="pasarACuanto($event)"
                         [attr.aria-invalid]="!!otras.error()" aria-describedby="bc-otra-pista bc-otra-error" />
                </label>
                <p id="bc-otra-pista" class="bc-nota">Escanea la etiqueta del anaquel o escribe su código.</p>
                @if (otras.sugeridas().length) {
                  <div class="bc-chips" role="group" aria-label="Ubicaciones que coinciden">
                    @for (l of otras.sugeridas(); track l.code) {
                      <button type="button" class="bc-chip" (click)="escoger(l.code)"><b class="bc-cod">{{ l.code }}</b>@if (l.zone) { {{ zona(l.zone) }} }</button>
                    }
                  </div>
                }
                <label class="bc-campo">
                  <span class="bc-campo-et">{{ otras.cap.partes().length ? otras.cap.pregunta() : '¿Cuánto hay ahí?' }}</span>
                  <input #otraCuanto type="text" (focus)="alEnfocar($event)" inputmode="decimal" enterkeyhint="done" autocomplete="off" class="bc-num"
                         [ngModel]="otras.cap.texto()" (ngModelChange)="otras.cap.texto.set($event); otras.error.set(null)" (keydown.enter)="alTerminarOtra()"
                         [attr.aria-invalid]="!!otras.cap.errorNumero()" aria-describedby="bc-otra-error" />
                </label>
                <div class="bc-chips" role="group" aria-label="En qué unidad contaste ahí">
                  @for (u of otras.cap.botones(); track u.unit) {
                    <button type="button" class="bc-chip bc-chip--unidad" [class.bc-chip--sel]="u.unit === otras.cap.unidad()" [attr.aria-pressed]="u.unit === otras.cap.unidad()"
                            [attr.aria-label]="u.texto" (click)="escogerUnidad(otras.cap, u.unit)">{{ corto(u.unit) }}</button>
                  }
                  @if (otras.cap.hayMas()) { <button type="button" class="bc-chip bc-chip--mas" (click)="verMasUnidades(otras.cap, $event)">Más unidades</button> }
                </div>
                @if (otras.cap.preguntaTrae(); as p) {
                  <label class="bc-campo">
                    <span class="bc-campo-et">{{ p }}</span>
                    <input #otraTrae type="text" (focus)="alEnfocar($event)" inputmode="decimal" enterkeyhint="done" autocomplete="off" class="bc-num"
                           [ngModel]="otras.cap.textoTrae()" (ngModelChange)="otras.cap.ponerTrae($event); otras.error.set(null)" (keydown.enter)="alTerminarOtraTrae()"
                           [attr.aria-invalid]="!!otras.cap.errorTrae()" aria-describedby="bc-otra-trae bc-otra-error" />
                  </label>
                  <p id="bc-otra-trae" class="bc-nota">Si no sabes, déjalo vacío: Prevención lo confirma.</p>
                }
                <p class="sr-only" aria-live="polite">{{ otras.cap.anuncio() }}</p>
                @if (otras.cap.cuenta(); as c) { <p class="bc-total">{{ c }}</p> }
                @if (otras.error() || otras.cap.errorNumero() || otras.cap.errorTrae(); as e) { <p id="bc-otra-error" class="bc-error" role="alert">{{ e }}</p> }
                <div class="bc-otra-pie">
                  <button #agregarBtn pButton type="button" severity="secondary" [outlined]="true" (click)="agregarUbicacion()"><span class="p-button-label">Agregar</span></button>
                  @if (otras.cap.puedeAgregar()) {
                    <button pButton type="button" [text]="true" severity="secondary" (click)="agregarOtraAhi()"><span class="p-button-label">Otra unidad</span></button>
                  }
                  <button pButton type="button" [text]="true" severity="secondary" (click)="cancelarOtra()"><span class="p-button-label">Cancelar</span></button>
                </div>
              </section>
            }

            @if (otras.lista().length) {
              <section class="bc-suma" aria-label="Lo que se va a guardar">
                <ul>
                  @if (s.bin || cap.lectura()) {
                    <li><span class="bc-suma-lugar"><b class="bc-cod">{{ s.bin || 'Sin ubicación' }}</b>@if (zona(s.paso.zone); as z) { @if (s.bin) { {{ z }} } }</span>
                      <span class="bc-suma-cant">{{ cap.lectura()?.dicho ?? 'falta contar' }}</span></li>
                  }
                  @for (o of otras.lista(); track o.bin) {
                    <li><span class="bc-suma-lugar"><b class="bc-cod">{{ o.bin }}</b>&ngsp;{{ o.zona }}</span>&ngsp;
                      <span class="bc-suma-cant">{{ o.dicho }}</span>
                      <button pButton type="button" [text]="true" severity="secondary" [disabled]="enviando()" (click)="quitarUbicacion(o.bin)" [attr.aria-label]="'Quitar ' + o.bin">
                        <span class="p-button-icon pi pi-times" aria-hidden="true"></span></button></li>
                  }
                </ul>
                @if (sumaTotal(); as t) { <p class="bc-total" role="status">Total: {{ t }}</p> }
                @else if (cap.sinEquivalencia() || otras.sinEquivalencia()) { <p class="bc-nota" role="status">Sin total: Prevención confirma cuánto trae la unidad.</p> }
              </section>
            }
          }

          @if (error() || cap.errorNumero() || (otras.abierto() ? null : cap.errorTrae()); as e) { <p id="bc-error" class="bc-error" role="alert">{{ e }}</p> }

          <div #barra class="bc-barra">
            @if (cap.unidades().length) {
              <button #guardarBtn pButton type="button" class="bc-listo" [disabled]="enviando() || !puedeGuardar()" [loading]="enviando()" (click)="guardar()">
                <span class="p-button-label">Guardar conteo</span>
              </button>
            }
            @if (confirmarNoHay()) {
              <div class="bc-confirmar" role="alert">
                <p>¿No hay aquí? Se guarda como cero.</p>
                <button pButton type="button" severity="secondary" [disabled]="enviando()" (click)="noHay()"><span class="p-button-label">Sí, no hay</span></button>
                <button pButton type="button" [text]="true" severity="secondary" (click)="confirmarNoHay.set(false)"><span class="p-button-label">Volver</span></button>
              </div>
            } @else {
              <div class="bc-otras">
                @if (cap.unidades().length && !cap.partes().length && !(otras.lista().length && !s.bin)) {
                  <button pButton type="button" [text]="true" size="small" severity="secondary" [disabled]="enviando()" (click)="confirmarNoHay.set(true)">
                    <span class="p-button-label">No hay aquí</span>
                  </button>
                }
                @if (!cap.unidades().length) {
                  <button pButton type="button" size="small" severity="secondary" (click)="saltar()">
                    <span class="p-button-label">Seguir con otro</span>
                  </button>
                }
              </div>
            }
          </div>
        }
      </app-load-state>
    </div>
  `,
  styles: [`
    :host { display: block; }
    .bc-page { max-width: 35rem; margin: 0 auto; padding: var(--sp-3) var(--sp-4) 0; min-height: 100dvh; display: flex; flex-direction: column; gap: var(--sp-3);
      container-type: inline-size; }
    .bc-cuerpo { flex: 1; display: flex; flex-direction: column; gap: var(--sp-3); }
    @container (max-width: 22rem) {
      .bc-producto { font-size: var(--fs-h3); }
      .bc-bin { font-size: var(--fs-h2); }
      .bc-tarea, .bc-lugar { padding: var(--sp-3); }
    }
    .bc-head { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-2); }
    .bc-head h1 { margin: 0; font-size: var(--fs-h3); font-weight: 700; color: var(--text-main); }
    .bc-sub { display: block; font-size: var(--fs-sm); color: var(--text-muted); }
    .bc-hecho { margin: 0; font-size: var(--fs-sm); color: var(--ok-fg); }
    .bc-lugar { border: 1px solid var(--border-color); border-radius: var(--r-lg); background: var(--card-bg); padding: var(--sp-4); }
    .bc-paso { margin: 0; font-size: var(--fs-lg); font-weight: 600; color: var(--text-muted); }
    .bc-paso.bc-cambio { font-weight: 700; color: var(--text-main); }
    .bc-bin { margin: var(--sp-1) 0 0; font-family: var(--font-mono); font-size: var(--fs-h1); font-weight: 700; line-height: 1.1; color: var(--text-main);
      font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
    .bc-sin-lugar { margin: var(--sp-1) 0 0; font-size: var(--fs-lg); font-weight: 600; color: var(--text-main); }
    .bc-resto { margin: var(--sp-2) 0 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .bc-tarea { padding: 0 var(--sp-1); }
    .bc-tipo { margin: 0 0 var(--sp-1); font-size: var(--fs-xs); font-weight: 600; letter-spacing: .04em; text-transform: uppercase; color: var(--text-muted); }
    .bc-producto { margin: 0; font-size: var(--fs-h2); font-weight: 700; line-height: 1.2; color: var(--text-main); }
    .bc-sku { margin: var(--sp-1) 0 0; font-family: var(--font-mono); font-size: var(--fs-sm); color: var(--text-muted); }
    .bc-aviso { margin: 0; padding: var(--sp-2) var(--sp-3); border-radius: var(--r-md); font-size: var(--fs-sm);
      background: var(--warn-soft-bg); color: var(--warn-soft-fg); border: 1px solid var(--warn-border); }
    .bc-campo { display: flex; flex-direction: column; gap: var(--sp-1); }
    .bc-campo-et { font-size: var(--fs-body); font-weight: 600; color: var(--text-main); }
    .bc-num, .bc-texto { width: 100%; min-height: 3rem; padding: var(--sp-2) var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md);
      background: var(--card-bg); color: var(--text-main); font-size: var(--fs-lg); }
    .bc-num { font-family: var(--font-mono); font-variant-numeric: tabular-nums; font-size: var(--fs-h2); }
    .bc-texto { font-family: var(--font-mono); }
    .bc-num:focus-visible, .bc-texto:focus-visible, .bc-chip:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .bc-chips { display: flex; flex-wrap: wrap; gap: var(--sp-2); }
    .bc-chip { min-height: 2.75rem; padding: 0 var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md);
      background: var(--card-bg); color: var(--text-main); font-size: var(--fs-body); cursor: pointer; }
    .bc-chip--sel { border-color: var(--action); box-shadow: inset 0 0 0 1px var(--action); font-weight: 700; }
    .bc-chip--mas { color: var(--text-muted); border-style: dashed; }
    .bc-chip--unidad { min-width: 4.5rem; font-weight: 700; font-family: var(--font-mono); letter-spacing: .02em; }
    .bc-total { margin: 0; font-size: var(--fs-body); font-weight: 600; color: var(--text-main); font-variant-numeric: tabular-nums; }
    .bc-mixta, .bc-otras { display: flex; flex-wrap: wrap; gap: var(--sp-2); }
    .bc-mixta button, .bc-otras button { min-height: 2.75rem; }
    .bc-nota { margin: 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .bc-cod { font-family: var(--font-mono); font-weight: 700; }
    .bc-otra, .bc-suma { display: flex; flex-direction: column; gap: var(--sp-2); padding: var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-lg); background: var(--card-bg); }
    .bc-otra-pie { display: flex; flex-wrap: wrap; gap: var(--sp-2); }
    .bc-otra-pie button { min-height: 2.75rem; }
    .bc-suma ul { list-style: none; margin: 0; padding: 0; }
    .bc-suma li { display: flex; align-items: center; gap: var(--sp-2); min-height: 2.75rem; font-size: var(--fs-body); color: var(--text-main); }
    .bc-suma-lugar { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    .bc-suma-cant { text-align: right; font-variant-numeric: tabular-nums; }
    .bc-suma li button { min-width: 2.75rem; min-height: 2.75rem; }
    .bc-suma .bc-total { padding-top: var(--sp-2); border-top: 1px solid var(--border-color); }
    .bc-error { margin: 0; color: var(--bad-fg); font-size: var(--fs-sm); }
    .bc-barra { position: sticky; bottom: 0; margin-top: auto; display: flex; flex-direction: column; gap: var(--sp-1);
      padding: var(--sp-3) 0 calc(var(--sp-3) + env(safe-area-inset-bottom)); background: var(--surface-ground); }
    .bc-listo { width: 100%; min-height: 3rem; justify-content: center; font-size: var(--fs-lg); }
    .bc-barra button, .bc-head button { min-height: 2.75rem; }
    .bc-confirmar { display: flex; flex-wrap: wrap; gap: var(--sp-2); padding: var(--sp-2); border: 1px solid var(--warn-border);
      border-radius: var(--r-md); background: var(--warn-soft-bg); color: var(--warn-soft-fg); }
    .bc-confirmar p { flex-basis: 100%; margin: 0; }
    .bc-confirmar button { min-height: 2.75rem; }
  `],
})
export class AlmacenSeguimientoRecorridoComponent {
  private readonly api = inject(SeguimientoApi);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  /**
   * Pantalla de foco SIN marco (`[ICR.M22]`, como el contador): ni barra de arriba, ni migas, ni barra de abajo. Medido
   * el 21-dic en prod a 390 px: el marco se comía unos 150 px y, con el teclado abierto, la ubicación se salía por arriba.
   * `salir()` SIEMPRE al destruir: si no, la suite entera se queda sin navegación.
   */
  private readonly foco = inject(CountFocusService);
  /** `[ICR.SEG.16]` El mismo cliente que usa el monitor del 13+13, en su cuarto propio (ley 9). */
  private readonly socket = inject(InventoryMonitorSocketService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly auth = inject(AuthService);

  @ViewChild('campo') private campo?: ElementRef<HTMLInputElement>;
  @ViewChild('otraCampo') private otraCampo?: ElementRef<HTMLInputElement>;
  @ViewChild('otraCuanto') private otraCuanto?: ElementRef<HTMLInputElement>;
  @ViewChild('traeCampo') private traeCampo?: ElementRef<HTMLInputElement>;
  @ViewChild('otraTrae') private otraTrae?: ElementRef<HTMLInputElement>;
  @ViewChild('agregarBtn', { read: ElementRef }) private agregarBtn?: ElementRef<HTMLButtonElement>;
  @ViewChild('abrirOtraBtn', { read: ElementRef }) private abrirOtraBtn?: ElementRef<HTMLButtonElement>;
  @ViewChild('guardarBtn', { read: ElementRef }) private guardarBtn?: ElementRef<HTMLButtonElement>;
  @ViewChild('barra') private barra?: ElementRef<HTMLElement>;

  /** `null` = todavía no se sabe; nunca se pinta «no tienes» antes de saberlo. */
  readonly ruta = signal<MyFollowUpRoute | null>(null);
  readonly errorCarga = signal<string | null>(null);
  /** Productos sin unidad en Kepler que la persona dejó para después en esta sesión: no se quedan atorando el recorrido. */
  private readonly saltadas = signal<ReadonlySet<string>>(new Set());
  readonly sigue = computed(() => {
    const r = this.ruta();
    const fuera = this.saltadas();
    return r ? loQueSigue({ ...r, tasks: r.tasks.filter((t) => !fuera.has(t.task_id)) }) : null;
  });
  /** Productos con algo por contar. Uno con todos sus lugares contados sigue vivo hasta el final del recorrido (DS19): no falta. */
  readonly productos = computed(() => new Set((this.ruta()?.steps ?? []).flatMap((p) => p.stops.flatMap((s) => s.task_ids))).size);
  readonly resto = computed(() => {
    const s = this.sigue();
    if (!s) return '';
    const aqui = s.enEstePaso > 1 ? `Aquí te faltan ${s.enEstePaso}` : 'Es el último aquí';
    return s.despues ? `${aqui} · después: ${s.despues}` : aqui;
  });

  /** `[ICR.SEG.16]` El folio que ya se está oyendo, para no suscribirse en cada recarga. */
  private oyendo: string | null = null;
  /** `[ICR.SEG.16]` Llegó un aviso mientras la persona tecleaba: se aplica cuando termina, nunca encima. */
  private pendiente = false;
  /** `[ICR.SEG.31]` Las otras ubicaciones de este producto, que se guardan junto con la de aquí. */
  readonly otras = new OtrasUbicaciones(() => this.sigue()?.tarea ?? null, () => this.sigue()?.bin ?? null,
    () => (this.ruta()?.counted ?? []).filter((c) => c.task_id === this.sigue()?.tarea.task_id && !!c.bin_code).map((c) => c.bin_code as string));
  readonly cap = new CapturaMixta(() => this.sigue()?.tarea ?? null, this.otras.trae);
  /** Lo escrito que se recuperó de este teléfono: se dice, para que nadie lo guarde sin mirarlo. */
  readonly recuperado = signal(false);
  /** «52 piezas»: la de aquí más las otras. Sin contar la de aquí todavía no hay total que decir. */
  readonly sumaTotal = computed(() => {
    const s = this.sigue();
    if (!s || !this.otras.lista().length || (s.bin && !this.cap.lectura())) return null;
    const n = this.otras.total(this.cap.todas());
    return n === null ? null : enPalabras(n, s.tarea.unit_base);
  });
  readonly enviando = signal(false);
  readonly error = signal<string | null>(null);
  readonly hecho = signal<string | null>(null);
  /** «Ahora: Bodega · pasillo A», cuando el paso cambia respecto al producto anterior. */
  readonly cambio = signal<string | null>(null);
  readonly confirmarNoHay = signal(false);
  readonly terminada = signal(false);
  readonly vacio = computed(() => vacioDeLaLista(!!this.hecho(), this.terminada()));
  /** Sin lugar en el mapa basta con la ubicación donde apareció; con lugar, falta decir cuánto hay aquí (o «No hay aquí»). */
  readonly puedeGuardar = computed(() => this.cap.puedeGuardar()
    || (!this.sigue()?.bin && !!this.cap.unidades().length && !this.cap.texto().trim() && (this.otras.lista().length > 0 || this.otras.aMedias())));

  readonly titulo = tituloDeTarea;
  readonly dia = diaCorto;
  readonly corto = rotuloCorto;
  readonly zona = nombreDeZona;

  /** La llave del paso y la tarea que se mostraban, para saber si el pasillo o el producto cambiaron. */
  private antes: { paso: string; tarea: string; bin: string | null } | null = null;

  /** `[ICR.SEG.21]` La tarea que ya se pidió apartar, para no pedirla dos veces por el mismo producto. */
  private apartando: string | null = null;

  /** `[ICR.SEG.21]` Cuántas veces perdió el producto contra otra persona. Tope: el recorrido no gira sin fin. */
  private perdidas = 0;

  constructor() {
    this.foco.entrar();
    this.destroyRef.onDestroy(() => this.foco.salir());
    limpiarBorradoresViejos();
    effect(() => {
      const s = this.sigue();
      const b = { texto: this.cap.texto(), unidad: this.cap.unidad(), partes: this.cap.partes(), otras: this.otras.lista(), trae: this.otras.trae() };
      if (s) guardarBorrador(this.yo(), s.tarea.task_id, s.bin, b);
    });
    window.addEventListener('resize', this.alCambiarDeTamano);
    window.visualViewport?.addEventListener('resize', this.alCambiarDeTamano);
    this.destroyRef.onDestroy(() => {
      window.removeEventListener('resize', this.alCambiarDeTamano);
      window.visualViewport?.removeEventListener('resize', this.alCambiarDeTamano);
    });
    this.cargar();
  }

  cargar(): void {
    this.errorCarga.set(null);
    this.api.miRecorrido().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => this.mostrar(r),
      error: (e) => {
        this.ruta.set(null);
        this.errorCarga.set(motivoHttp(e, 'leer tu lista'));
      },
    });
  }

  /**
   * `[ICR.SEG.16]` **Oír lo que toman los demás** (R2, 2026-12-28). Con DS20 la lista es de toda la sucursal, así
   * que varias personas la trabajan a la vez; sin esto, dos caminan al mismo producto y la segunda se entera recién
   * al llegar.
   *
   * ⛔⛔ **Nunca recarga mientras la persona está tecleando.** Recargar llama a `mostrar()`, que vacía la captura
   * cuando cambia el producto: un aviso ajeno le borraría lo que acaba de contar. Si está capturando, el aviso
   * queda pendiente y se aplica en cuanto guarda. Es el mismo defecto que en el conteo costó capturas perdidas.
   */
  private oirALosDemas(countId: string): void {
    if (this.oyendo === countId) return;
    this.oyendo = countId;
    this.socket.watchFollowUp(countId);
    this.socket.followUp$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      if (this.capturando()) this.pendiente = true;
      else this.cargar();
    });
  }

  /** ¿Hay algo tecleado que se perdería al recargar? */
  private capturando(): boolean {
    return !!this.cap.texto().trim() || this.cap.partes().length > 0 || this.otras.lista().length > 0 || this.otras.aMedias();
  }

  private yo(): string | null {
    return this.auth.user()?.sub ?? null;
  }

  /** Pinta el recorrido; si cambió el producto o el lugar, vacía la captura, y si el pasillo cambió, lo anuncia. */
  private mostrar(r: MyFollowUpRoute | null): void {
    this.ruta.set(r ?? { tasks: [], steps: [], counted: [] });
    // `[ICR.SEG.16]` El folio sale de la propia lista: una persona trabaja la de su sucursal.
    const countId = r?.tasks[0]?.count_id;
    if (countId) this.oirALosDemas(countId);
    const s = this.sigue();
    const ahora = s ? { paso: s.paso.key, tarea: s.tarea.task_id, bin: s.bin } : null;
    this.cambio.set(this.antes && s && this.antes.paso !== s.paso.key ? `Ahora: ${s.donde}` : null);
    if (!ahora || !this.antes || ahora.tarea !== this.antes.tarea || ahora.bin !== this.antes.bin) this.limpiar();
    this.antes = ahora;
    if (ahora) this.apartar(ahora.tarea);
  }

  /**
   * ⛔⛔ `[ICR.SEG.21]` **Aparta el producto que se acaba de mostrar** (DS21, Edgar 27-dic).
   *
   * Medido en 8 Esquinas con gente esperando: cuatro personas abrían la pantalla y las cuatro veían el MISMO
   * producto (TA014, CHOC ROMPOPE), porque el recorrido ordena igual para todas y **nadie apartaba**. El endpoint
   * existía desde `[ICR.SEG.15]` y la pantalla no lo llamaba.
   *
   * Si otra persona ganó el producto, el servidor responde 409 y se recarga la lista para saltar al
   * siguiente. Con tope de 25 choques SEGUIDOS (apartar uno lo reinicia): sin tope sería un bucle, y es
   * preferible mostrar el producto de más que colgar el teléfono de quien está contando.
   */
  private apartar(taskId: string): void {
    if (this.apartando === taskId) return;
    this.apartando = taskId;
    this.api.tomar(taskId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      // Ya es suyo: la pantalla no cambia. El servidor es el que decide, no esta pantalla.
      next: () => { this.perdidas = 0; },
      error: (e) => {
        // ⛔ Sólo el choque recarga. Un error de red NO: recargar ahí borraría el producto que tiene enfrente.
        if (Number(e?.status) === 409 && this.perdidas < 25 && !this.capturando()) {
          this.perdidas++;
          this.cargar();
        }
      },
    });
  }

  private limpiar(): void {
    this.cap.reiniciar();
    const s = this.sigue();
    const b = s ? leerBorrador(this.yo(), s.tarea.task_id, s.bin) : null;
    if (b) this.cap.poner(b.texto, b.unidad, b.partes);
    this.otras.reiniciar(b?.otras, b?.trae);
    this.recuperado.set(!!b);
    this.confirmarNoHay.set(false);
    setTimeout(() => this.campo?.nativeElement.focus(), 0);
    // `[ICR.SEG.16]` Ya no hay nada tecleado que perder: se aplica el aviso que llegó mientras capturaba.
    if (this.pendiente) {
      this.pendiente = false;
      this.cargar();
    }
  }

  /**
   * Que la barra de «Guardar conteo» (pegada abajo) nunca tape el campo donde se escribe. Visto el 21-dic en prod a
   * 390 × 490 (teclado abierto): sin el marco, todo «cabe» y el navegador no desplaza al enfocar, pero la barra fija
   * queda encima del campo y la persona no ve lo que teclea. Se desplaza lo justo para dejarlo arriba de la barra.
   */
  alEnfocar(ev: FocusEvent): void {
    const campo = ev.target as HTMLElement | null;
    setTimeout(() => this.destapar(campo), 0);
  }

  /**
   * El teclado sube DESPUÉS del foco y encoge la pantalla: es entonces cuando la barra tapa el campo (visto en prod el
   * 21-dic con `07a1f99b7`, que sólo medía al enfocar). Con un campo de la pantalla enfocado, se vuelve a medir.
   */
  private alCambiarDeTamano = (): void => {
    const activo = document.activeElement as HTMLElement | null;
    if (activo && this.host.nativeElement.contains(activo) && activo.matches('input.bc-num, input.bc-texto')) setTimeout(() => this.destapar(activo), 0);
  };

  private destapar(campo: HTMLElement | null): void {
    const barra = this.barra?.nativeElement;
    if (!campo || !barra) return;
    const c = campo.getBoundingClientRect();
    if (!c.height) return; // sin diseño (pruebas): nada que medir
    const caja = this.contenedorQueSeDesplaza(campo);
    // [ICR.SEG.31] El código de la otra ubicación sube hasta arriba: la pista y los códigos sugeridos van DEBAJO del campo, y a
    // 393 × 407 (PDA) la barra los tapaba enteros.
    if (campo.matches('input.bc-texto')) {
      const techo = caja instanceof HTMLElement ? caja.getBoundingClientRect().top : 0;
      const sobra = (campo.closest('label') ?? campo).getBoundingClientRect().top - techo - 8;
      if (sobra > 0) caja.scrollBy({ top: sobra });
      return;
    }
    // Con el número, también los botones de la unidad (DS17): con el teclado abierto hay que poder elegirla. Y con «¿cuántas trae?», su
    // pista: sin leer «Si no sabes, déjalo vacío», quien no sabe inventa un número.
    const junto = campo.closest('.bc-chips') ?? (campo.matches('input.bc-num') ? campo.closest('label')?.nextElementSibling : null);
    const u = junto?.matches('.bc-chips, .bc-nota') ? junto.getBoundingClientRect() : undefined;
    // En el panel, además «Agregar», que va después de las unidades.
    const pie = campo.closest('.bc-otra')?.querySelector('.bc-otra-pie')?.getBoundingClientRect();
    const abajo = Math.max(c.bottom, u?.height ? u.bottom : 0, pie?.height ? pie.bottom : 0);
    const tapado = abajo + 8 - barra.getBoundingClientRect().top;
    // [ICR.SEG.32] Con los botones en dos renglones y la pregunta de cuánto trae no todo cabe: el campo donde se escribe nunca se va por arriba.
    const techo = caja instanceof HTMLElement ? caja.getBoundingClientRect().top : 0;
    const sube = Math.min(tapado, Math.max(c.top - techo - 8, 0));
    if (sube > 0) caja.scrollBy({ top: sube });
  }

  /**
   * Quién se desplaza de verdad: el layout pone la pantalla dentro de un `section.pane` con su propio desplazamiento
   * (medido en prod el 21-dic: la ventana mide 490 de 490 y no se mueve, el `section` mide 587 de 490). Con
   * `window.scrollBy` (`31aa0a661`) el campo se detectaba tapado y no se movía nada.
   */
  private contenedorQueSeDesplaza(desde: HTMLElement): Pick<Window, 'scrollBy'> {
    for (let e = desde.parentElement; e; e = e.parentElement) {
      if (/(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight) return e;
    }
    return window;
  }

  /** `[ICR.SEG.32]` Escoge la unidad y sigue con lo que falta: el número, o cuánto trae. Si no falta nada, el teclado no se vuelve a abrir. */
  escogerUnidad(cap: CapturaMixta, unidad: string): void {
    cap.escoger(unidad);
    const aqui = cap === this.cap;
    if (!cap.texto().trim()) this.enfocar(() => (aqui ? this.campo : this.otraCuanto));
    else if (cap.preguntaTrae()) this.enfocar(() => (aqui ? this.traeCampo : this.otraTrae));
  }

  /** El botón desaparece al desplegar: el foco pasa a la primera unidad nueva, para quien va con teclado. */
  verMasUnidades(cap: CapturaMixta, ev: Event): void {
    const grupo = (ev.currentTarget as HTMLElement).parentElement;
    const antes = cap.botones().length;
    cap.todasLasUnidades.set(true);
    setTimeout(() => {
      const primera = grupo?.querySelectorAll<HTMLElement>('.bc-chip--unidad')[antes];
      primera?.focus();
      this.destapar(primera ?? null);
    }, 0);
  }

  alTerminarTrae(): void {
    this.guardarBtn?.nativeElement.focus();
  }

  alTerminarOtraTrae(): void {
    this.agregarBtn?.nativeElement.focus();
  }

  /** Con una sola unidad, «Listo» del teclado guarda; con varias, el foco va a «Guardar conteo» (puede seguir con otra). */
  alTerminar(): void {
    if (this.cap.preguntaTrae()) {
      this.enfocar(() => this.traeCampo);
      return;
    }
    if (this.cap.unidades().length > 1) {
      this.guardarBtn?.nativeElement.focus();
      return;
    }
    this.guardar();
  }

  agregarOtra(): void {
    if (this.cap.agregarOtra()) setTimeout(() => this.campo?.nativeElement.focus(), 0);
  }

  quitarUltima(): void {
    this.cap.quitarUltima();
    setTimeout(() => this.campo?.nativeElement.focus(), 0);
  }

  /** `[ICR.SEG.31]` Abre el panel. Las ubicaciones se piden una vez; si no llegan, se escribe el código y valida el servidor. */
  abrirOtra(): void {
    const s = this.sigue();
    if (!s) return;
    this.otras.abrir();
    this.confirmarNoHay.set(false);
    this.error.set(null);
    this.enfocar(() => this.otraCampo);
    if (this.otras.lugares() === null)
      this.api.lugares(s.tarea.task_id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: (l) => this.otras.lugares.set(l), error: () => undefined });
  }

  /** El lector manda Enter al terminar el código: la persona pasa derecho a la cantidad. */
  pasarACuanto(ev: Event): void {
    ev.preventDefault();
    this.enfocar(() => this.otraCuanto);
  }

  escoger(codigo: string): void {
    this.otras.codigo.set(codigo);
    this.otras.error.set(null);
    this.enfocar(() => this.otraCuanto);
  }

  alTerminarOtra(): void {
    if (this.otras.cap.preguntaTrae()) this.enfocar(() => this.otraTrae);
    else if (this.otras.cap.unidades().length > 1) this.agregarBtn?.nativeElement.focus();
    else this.agregarUbicacion();
  }

  agregarOtraAhi(): void {
    if (this.otras.cap.agregarOtra()) this.enfocar(() => this.otraCuanto);
  }

  agregarUbicacion(): void {
    this.error.set(null);
    if (this.otras.agregar()) this.alCerrarPanel();
  }

  cancelarOtra(): void {
    this.otras.cerrar();
    this.alCerrarPanel();
  }

  quitarUbicacion(bin: string): void {
    this.otras.quitar(bin);
    this.error.set(null);
    this.enfocar(() => this.abrirOtraBtn);
  }

  /** Si falta la cantidad de aquí, el foco va a su campo; si ya está, a «Guardar conteo». */
  private alCerrarPanel(): void {
    this.enfocar(() => (this.puedeGuardar() ? this.guardarBtn : this.campo));
  }

  private enfocar(cual: () => ElementRef<HTMLElement> | undefined): void {
    setTimeout(() => cual()?.nativeElement.focus(), 0);
  }

  saltar(): void {
    const s = this.sigue();
    if (!s) return;
    this.saltadas.update((x) => new Set([...x, s.tarea.task_id]));
    this.error.set(null);
    this.mostrar(this.ruta());
  }

  guardar(): void {
    const s = this.sigue();
    if (!s || !this.puedeGuardar() || !this.panelListo()) return;
    const l = this.cap.lectura();
    this.enviar({ bin_code: s.bin, ...(l ? this.cap.conLoQueTrae(l.cuerpo) : { quantity: 0, unit: this.cap.unidad() ?? undefined }) }, l?.dicho ?? null, s.bin);
  }

  /** ⛔ Lo que se quedó a medias en el panel nunca se pierde en silencio: si está completo entra, y si no, se dice qué le falta. */
  private panelListo(): boolean {
    if (!this.otras.aMedias() || this.otras.agregar()) return true;
    this.enfocar(() => this.otraCampo);
    return false;
  }

  noHay(): void {
    const s = this.sigue();
    if (!s || !this.panelListo()) return;
    this.enviar({ bin_code: s.bin, quantity: 0, unit: this.cap.unidad() ?? undefined }, null, s.bin);
  }

  /** `dicho` = lo contado en palabras para «Listo: …»; `null` = «no hay». */
  private enviar(cuerpo: CountFollowUpStop, dicho: string | null, bin: string | null): void {
    const s = this.sigue();
    if (!s || this.enviando()) return;
    const t = s.tarea;
    const otras = this.otras.lista();
    this.enviando.set(true);
    this.error.set(null);
    this.api.contarParada(t.task_id, otras.length ? { ...cuerpo, also: otras.map((o) => ({ bin_code: o.bin, ...this.cap.conLoQueTrae(o.cuerpo) })) } : cuerpo)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.enviando.set(false);
          this.hecho.set(dichoDeLaParada(t.name || t.sku || 'el producto', dicho, bin, otras));
          guardarBorrador(this.yo(), t.task_id, s.bin, null);
          if (r.list.status !== 'abierta') {
            if (r.list.close_reason === 'vencio_el_plazo') this.terminada.set(true);
            this.mostrar({ tasks: [], steps: [], counted: [] });
            return;
          }
          this.mostrar(r.route);
        },
        error: (e) => {
          this.enviando.set(false);
          this.confirmarNoHay.set(false);
          const codigo = (e as { error?: { code?: string } })?.error?.code;
          this.error.set(motivoHttp(e, 'guardar el conteo'));
          if (codigo === 'LISTA_TERMINADA') this.terminada.set(true);
          // Lo de aquí ya no se puede contar (otra persona, otro teléfono, la tarea cambió): se pide el recorrido otra vez,
          // sin borrar el aviso. Lo escrito se conserva sólo si sigue el mismo producto.
          if (['PARADA_YA_CONTADA', 'TAREA_YA_HECHA', 'TAREA_NO_ES_TUYA', 'TAREA_CANCELADA', 'LISTA_TERMINADA', 'PARADA_CON_LUGAR'].includes(codigo ?? '')) {
            this.api.miRecorrido().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: (r) => this.mostrar(r) });
          }
        },
      });
  }

  salir(): void {
    // «Mi trabajo» vive en /projects, y con `stay` no la regresa sola a esta lista.
    void this.router.navigate(['/projects'], { state: { stay: true } });
  }
}
