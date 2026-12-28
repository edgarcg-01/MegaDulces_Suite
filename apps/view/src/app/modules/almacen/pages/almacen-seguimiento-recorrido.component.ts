import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, ViewChild, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { CountFocusService } from '../../../core/services/count-focus.service';
import { InventoryMonitorSocketService } from '../../comercial/inventory-monitor-socket.service';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { motivoHttp } from '../shared/http-motivo';
import { CapturaMixta } from '../seguimiento/captura-mixta';
import { dichoDeLaParada, loQueSigue } from '../seguimiento/recorrido.logic';
import { SeguimientoApi, type CountFollowUpStop, type MyFollowUpRoute } from '../seguimiento/seguimiento.api';
import { diaCorto, leerUbicacion, rotuloCorto, tituloDeTarea, vacioDeLaLista } from '../seguimiento/seguimiento.logic';

/**
 * ⭐⭐ `[ICR.SEG.14]` **«Buscar y recontar» por recorrido** (C3; tipo `piso`: «¿qué sigue aquí?»). Reemplaza al conteo de
 * uno por uno (`[ICR.SEG.4]`) en la misma ruta.
 *
 * Propósito: contar lo que hay en el lugar donde la persona está parada, y caminar al siguiente. Toda la tienda primero,
 * luego la bodega, pasillo por pasillo, y al final «Lo que no tiene lugar» (DS14, DS15). El orden lo decide el servidor;
 * el sistema suma los lugares de cada producto (DS13). Arriba y grande: el pasillo y la ubicación; el cambio de pasillo
 * se anuncia. La cantidad, en las unidades de la ficha, mezcladas si hace falta (DS17).
 *
 * ⛔ Ciega: ni Kepler, ni lo que contó el inventario, ni si cuadró. ⛔ En línea: sin red no se guarda, y lo escrito se
 * queda en el campo.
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
            @if (otro()) {
              <label class="bc-campo">
                <span class="bc-campo-et">¿Dónde lo viste?</span>
                <input #otroCampo type="text" (focus)="alEnfocar($event)" autocomplete="off" autocapitalize="characters" enterkeyhint="next" class="bc-texto" placeholder="Ubicación"
                       [ngModel]="otroBin()" (ngModelChange)="otroBin.set($event); error.set(null)" />
              </label>
            }
            <label class="bc-campo">
              <span class="bc-campo-et">{{ otro() && !cap.partes().length ? '¿Cuánto hay ahí?' : cap.pregunta() }}</span>
              <input #campo type="text" (focus)="alEnfocar($event)" inputmode="decimal" enterkeyhint="done" autocomplete="off" class="bc-num"
                     [ngModel]="cap.texto()" (ngModelChange)="cap.texto.set($event); error.set(null)" (keydown.enter)="alTerminar()"
                     [attr.aria-invalid]="!!cap.errorNumero()" aria-describedby="bc-error" />
            </label>
            @if (cap.unidades().length > 1) {
              <div #unidadesEl class="bc-chips" role="group" aria-label="En qué unidad contaste">
                @for (u of cap.unidades(); track u.unit) {
                  <button type="button" class="bc-chip bc-chip--unidad" [class.bc-chip--sel]="u.unit === cap.unidad()" [attr.aria-pressed]="u.unit === cap.unidad()"
                          [attr.aria-label]="u.texto" (click)="cap.unidad.set(u.unit)">{{ corto(u.unit) }}</button>
                }
              </div>
            }
            <p class="sr-only" aria-live="polite">{{ cap.anuncio() }}</p>
            @if (cap.cuenta(); as c) { <p class="bc-total">{{ c }}</p> }
            @if (cap.puedeAgregar() || cap.partes().length) {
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
              </div>
            }
          }

          @if (error() || cap.errorNumero(); as e) { <p id="bc-error" class="bc-error" role="alert">{{ e }}</p> }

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
                @if (cap.unidades().length && !cap.partes().length && !otro()) {
                  <button pButton type="button" [text]="true" size="small" severity="secondary" [disabled]="enviando()" (click)="confirmarNoHay.set(true)">
                    <span class="p-button-label">No hay aquí</span>
                  </button>
                }
                @if (cap.unidades().length && s.bin) {
                  <button pButton type="button" [text]="true" size="small" severity="secondary" [disabled]="enviando()" (click)="alternarOtro()">
                    <span class="p-button-label">{{ otro() ? 'Volver a ' + s.bin : 'Lo vi en otro lugar' }}</span>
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
    .bc-chip--unidad { min-width: 4.5rem; font-weight: 700; font-family: var(--font-mono); letter-spacing: .02em; }
    .bc-total { margin: 0; font-size: var(--fs-body); font-weight: 600; color: var(--text-main); font-variant-numeric: tabular-nums; }
    .bc-mixta, .bc-otras { display: flex; flex-wrap: wrap; gap: var(--sp-2); }
    .bc-mixta button, .bc-otras button { min-height: 2.75rem; }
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

  @ViewChild('campo') private campo?: ElementRef<HTMLInputElement>;
  @ViewChild('otroCampo') private otroCampo?: ElementRef<HTMLInputElement>;
  @ViewChild('guardarBtn', { read: ElementRef }) private guardarBtn?: ElementRef<HTMLButtonElement>;
  @ViewChild('barra') private barra?: ElementRef<HTMLElement>;
  @ViewChild('unidadesEl') private unidadesEl?: ElementRef<HTMLElement>;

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

  readonly cap = new CapturaMixta(() => this.sigue()?.tarea ?? null);
  /** `[ICR.SEG.16]` El folio que ya se está oyendo, para no suscribirse en cada recarga. */
  private oyendo: string | null = null;
  /** `[ICR.SEG.16]` Llegó un aviso mientras la persona tecleaba: se aplica cuando termina, nunca encima. */
  private pendiente = false;
  readonly otro = signal(false);
  readonly otroBin = signal('');
  readonly enviando = signal(false);
  readonly error = signal<string | null>(null);
  readonly hecho = signal<string | null>(null);
  /** «Ahora: Bodega · pasillo A», cuando el paso cambia respecto al producto anterior. */
  readonly cambio = signal<string | null>(null);
  readonly confirmarNoHay = signal(false);
  readonly terminada = signal(false);
  readonly vacio = computed(() => vacioDeLaLista(!!this.hecho(), this.terminada()));
  readonly puedeGuardar = computed(() => this.cap.puedeGuardar() && (!this.otro() || !!leerUbicacion(this.otroBin())));

  readonly titulo = tituloDeTarea;
  readonly dia = diaCorto;
  readonly corto = rotuloCorto;

  /** La llave del paso y la tarea que se mostraban, para saber si el pasillo o el producto cambiaron. */
  private antes: { paso: string; tarea: string; bin: string | null } | null = null;

  /** `[ICR.SEG.21]` La tarea que ya se pidió apartar, para no pedirla dos veces por el mismo producto. */
  private apartando: string | null = null;

  /** `[ICR.SEG.21]` Cuántas veces perdió el producto contra otra persona. Tope: el recorrido no gira sin fin. */
  private perdidas = 0;

  constructor() {
    this.foco.entrar();
    this.destroyRef.onDestroy(() => this.foco.salir());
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
    return !!this.cap.texto().trim() || this.cap.partes().length > 0;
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
    this.otro.set(false);
    this.otroBin.set('');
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
    // Con el número, también los botones de la unidad (DS17): con el teclado abierto hay que poder elegirla.
    const u = campo.matches('input.bc-num') ? this.unidadesEl?.nativeElement.getBoundingClientRect() : undefined;
    const abajo = Math.max(c.bottom, u?.height ? u.bottom : 0);
    const tapado = abajo + 8 - barra.getBoundingClientRect().top;
    if (tapado > 0) this.contenedorQueSeDesplaza(campo).scrollBy({ top: tapado });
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

  /** Con una sola unidad, «Listo» del teclado guarda; con varias, el foco va a «Guardar conteo» (puede seguir con otra). */
  alTerminar(): void {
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

  /** «Lo vi en otro lugar»: se cuenta en la ubicación que la persona escribe; la de aquí sigue pendiente. */
  alternarOtro(): void {
    const abre = !this.otro();
    this.otro.set(abre);
    this.otroBin.set('');
    this.error.set(null);
    setTimeout(() => (abre ? this.otroCampo : this.campo)?.nativeElement.focus(), 0);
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
    const l = this.cap.lectura();
    if (!s || !l || !this.puedeGuardar()) return;
    const bin = this.otro() ? leerUbicacion(this.otroBin()) : s.bin;
    this.enviar({ bin_code: bin, ...l.cuerpo }, l.dicho, bin);
  }

  noHay(): void {
    const s = this.sigue();
    if (!s) return;
    this.enviar({ bin_code: s.bin, quantity: 0, unit: this.cap.unidad() ?? undefined }, null, s.bin);
  }

  /** `dicho` = lo contado en palabras para «Listo: …»; `null` = «no hay». */
  private enviar(cuerpo: CountFollowUpStop, dicho: string | null, bin: string | null): void {
    const s = this.sigue();
    if (!s || this.enviando()) return;
    const t = s.tarea;
    this.enviando.set(true);
    this.error.set(null);
    this.api.contarParada(t.task_id, cuerpo)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.enviando.set(false);
          this.hecho.set(dichoDeLaParada(t.name || t.sku || 'el producto', dicho, bin));
          // «Lo vi en otro lugar» no cambia de producto: la captura se vacía para el lugar de aquí.
          if (this.otro()) this.limpiar();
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
