import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, ViewChild, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { motivoHttp } from '../shared/http-motivo';
import { SeguimientoApi, type CountFollowUpTask, type MyFollowUpTask } from '../seguimiento/seguimiento.api';
import {
  agregarParte, cuentaDeLasPartes, diaCorto, leerNumero, leerUbicacion, nombreDeUnidad, PREGUNTA_DE_LO_DEMAS, preguntaDeCantidad, rotuloCorto, siguienteUnidad,
  textoDePartes,
  tituloDeTarea, totalEnBase, unidadInicial, unidadesParaContar, vacioDeLaLista, yaEstabaGuardado, type ParteContada,
} from '../seguimiento/seguimiento.logic';

/**
 * ⭐⭐ `[ICR.SEG.4]` **«Buscar y recontar»: el teléfono de la sucursal en el seguimiento del inventario** (C3; tipo
 * `piso`: «¿qué sigue aquí?»).
 *
 * Propósito: cerrar UN producto de la lista que Prevención le designó a la persona: búscalo (el inventario no lo
 * encontró) o recuéntalo (se contó distinto a Kepler). Un producto a la vez; el DÓNDE va primero y grande; la cantidad en
 * la unidad que la persona elija, de las que la ficha de Kepler de la sucursal tiene con factor verificado; un solo
 * botón. La respuesta del servidor trae el siguiente.
 *
 * ⛔ Ciega: el contrato no trae el teórico ni lo que contó el inventario, y la pantalla no dice si cuadró.
 * ⛔ En línea: sin red no se guarda, y lo escrito se queda en el campo.
 */
@Component({
  selector: 'app-almacen-seguimiento-contar',
  standalone: true,
  imports: [FormsModule, ButtonModule, LoadStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="bc-page">
      <header class="bc-head">
        <div>
          <h1>Buscar y recontar</h1>
          @if (tarea(); as t) {
            <span class="bc-sub">{{ t.folio }}@if (t.warehouse) { · {{ t.warehouse }} } · te faltan {{ tareas()!.length }} · vence el {{ dia(t.due_at) }}</span>
          }
        </div>
        <button pButton type="button" [text]="true" severity="secondary" size="small" (click)="salir()" aria-label="Salir de Buscar y recontar">
          <span class="p-button-icon p-button-icon-left pi pi-arrow-left" aria-hidden="true"></span><span class="p-button-label">Salir</span>
        </button>
      </header>

      @if (!tarea() && error(); as e) { <p class="bc-error" role="alert">{{ e }}</p> }

      <app-load-state class="bc-cuerpo" [loading]="tareas() === null && !errorCarga()" [error]="errorCarga()" [isEmpty]="!!tareas() && !tareas()!.length"
                      [skeletonRows]="3" errorTitle="No se pudo leer tu lista" emptyIcon="pi-check-circle"
                      [emptyTitle]="vacio().titulo" [emptyHint]="vacio().pista" (retry)="cargar()">
        @if (hecho(); as h) { <p class="bc-hecho" role="status"><i class="pi pi-check" aria-hidden="true"></i> Listo: {{ h }}.</p> }

        @if (tarea(); as t) {
          <section class="bc-tarea" [attr.aria-label]="titulo(t)">
            <p class="bc-tipo">{{ titulo(t) }}</p>
            <div class="bc-ir" aria-live="polite">
              @if (t.map_bins.length) {
                <p class="bc-ir-et" id="bc-ir-et"><i class="pi pi-map-marker" aria-hidden="true"></i> Dónde buscar</p>
                <ol class="bc-paradas" aria-labelledby="bc-ir-et">
                  @for (b of t.map_bins; track $index) { <li class="bc-parada" [class.bc-parada--primera]="$first">{{ b }}</li> }
                </ol>
              } @else {
                <p class="bc-sin-lugar"><i class="pi pi-map-marker" aria-hidden="true"></i> Sin ubicación en el mapa: búscalo en tienda y bodega</p>
              }
            </div>
            <h2 class="bc-producto">{{ t.name || 'Producto sin nombre' }}</h2>
            @if (t.sku) { <p class="bc-sku">{{ t.sku }}</p> }
          </section>

          @if (!unidades().length) {
            <p class="bc-aviso" role="note">Este producto no tiene unidad en Kepler para esta sucursal. Avisa a Prevención antes de contarlo.</p>
          } @else {
            <label class="bc-campo">
              <span class="bc-campo-et">{{ pregunta() }}</span>
              <input #campo type="text" inputmode="decimal" enterkeyhint="done" autocomplete="off" class="bc-num"
                     [ngModel]="texto()" (ngModelChange)="texto.set($event); error.set(null)" (keydown.enter)="alTerminar()"
                     [attr.aria-invalid]="!!errorNumero()" aria-describedby="bc-error" />
            </label>
            @if (unidades().length > 1) {
              <div class="bc-chips" role="group" aria-label="En qué unidad contaste">
                @for (u of unidades(); track u.unit) {
                  <!-- [ICR.SEG.13] Rótulo corto (Edgar, 18-dic: «solo PZA, PAQ, CJA»); el lector oye «Cajas de 320 pz». -->
                  <button type="button" class="bc-chip bc-chip--unidad" [class.bc-chip--sel]="u.unit === unidad()" [attr.aria-pressed]="u.unit === unidad()"
                          [attr.aria-label]="u.texto" (click)="unidad.set(u.unit)">{{ corto(u.unit) }}</button>
                }
              </div>
            }
            <!-- [ICR.SEG.13] Varias unidades en una captura: «1 caja + 2 paquetes = 352 piezas». La suma no se anuncia en
                 cada tecla: al agregar o quitar una parte lo dice la región de abajo. -->
            <p class="sr-only" aria-live="polite">{{ anuncio() }}</p>
            @if (cuenta(); as s) { <p class="bc-total">{{ s }}</p> }
            @if (puedeAgregar() || partes().length) {
              <div class="bc-mixta">
                @if (puedeAgregar()) {
                  <button pButton type="button" [text]="true" size="small" severity="secondary" (click)="agregarOtra()">
                    <span class="p-button-icon p-button-icon-left pi pi-plus" aria-hidden="true"></span><span class="p-button-label">Agregar otra unidad</span>
                  </button>
                }
                @if (partes().length) {
                  <button pButton type="button" [text]="true" size="small" severity="secondary" (click)="quitarUltima()">
                    <span class="p-button-label">Quitar {{ ultimaParte() }}</span>
                  </button>
                }
              </div>
            }

            <div class="bc-campo">
              <label class="bc-campo-et" for="bc-donde">¿Dónde estaba? <span class="bc-opc">(si lo sabes)</span></label>
              @if (t.map_bins.length) {
                <div class="bc-chips" role="group" aria-label="Ubicaciones del mapa">
                  @for (b of t.map_bins; track $index) {
                    <button type="button" class="bc-chip" [class.bc-chip--sel]="ubicacion() === b" [attr.aria-pressed]="ubicacion() === b"
                            (click)="ubicacion.set(ubicacion() === b ? '' : b)">{{ b }}</button>
                  }
                </div>
              }
              <input id="bc-donde" type="text" autocomplete="off" autocapitalize="characters" class="bc-texto" placeholder="Otra ubicación"
                     [ngModel]="ubicacion()" (ngModelChange)="ubicacion.set($event)" />
            </div>
          }

          @if (error() || errorNumero(); as e) { <p id="bc-error" class="bc-error" role="alert">{{ e }}</p> }

          <div class="bc-barra">
            <button #guardarBtn pButton type="button" class="bc-listo" [disabled]="enviando() || !puedeGuardar()" [loading]="enviando()" (click)="guardar()">
              <span class="p-button-label">Guardar conteo</span>
            </button>
            @if (confirmarNoEsta()) {
              <div class="bc-confirmar" role="alert">
                <p>¿No está en ningún lado? Se guarda como cero.</p>
                <button pButton type="button" severity="secondary" [disabled]="enviando()" (click)="noEsta()"><span class="p-button-label">Sí, no está</span></button>
                <button pButton type="button" [text]="true" severity="secondary" (click)="confirmarNoEsta.set(false)"><span class="p-button-label">Volver</span></button>
              </div>
            } @else if (unidades().length && !partes().length) {
              <button pButton type="button" [text]="true" size="small" severity="secondary" [disabled]="enviando()" (click)="confirmarNoEsta.set(true)">
                <span class="p-button-label">No está</span>
              </button>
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
      .bc-tarea { padding: var(--sp-3); }
    }
    .bc-head { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-2); }
    .bc-head h1 { margin: 0; font-size: var(--fs-h3); font-weight: 700; color: var(--text-main); }
    .bc-sub { display: block; font-size: var(--fs-sm); color: var(--text-muted); }
    .bc-hecho { margin: 0; font-size: var(--fs-sm); color: var(--ok-fg); }
    .bc-tarea { border: 1px solid var(--border-color); border-radius: var(--r-lg); background: var(--card-bg); padding: var(--sp-4); }
    .bc-tipo { margin: 0 0 var(--sp-1); font-size: var(--fs-xs); font-weight: 600; letter-spacing: .04em; text-transform: uppercase; color: var(--text-muted); }
    .bc-ir { margin: 0 0 var(--sp-3); }
    .bc-ir-et { margin: 0; font-size: var(--fs-sm); font-weight: 600; color: var(--text-muted); }
    .bc-paradas { list-style: none; margin: var(--sp-1) 0 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-1); }
    .bc-parada { font-size: var(--fs-lg); font-weight: 600; line-height: 1.25; color: var(--text-main); font-variant-numeric: tabular-nums; }
    .bc-parada--primera { font-size: var(--fs-h2); font-weight: 700; }
    .bc-sin-lugar { margin: 0; font-size: var(--fs-body); color: var(--text-muted); }
    .bc-producto { margin: 0; font-size: var(--fs-h2); font-weight: 700; line-height: 1.2; color: var(--text-main); }
    .bc-sku { margin: var(--sp-1) 0 0; font-family: var(--font-mono); font-size: var(--fs-sm); color: var(--text-muted); }
    .bc-aviso { margin: 0; padding: var(--sp-2) var(--sp-3); border-radius: var(--r-md); font-size: var(--fs-sm);
      background: var(--warn-soft-bg); color: var(--warn-soft-fg); border: 1px solid var(--warn-border); }
    .bc-campo { display: flex; flex-direction: column; gap: var(--sp-1); }
    .bc-campo-et { font-size: var(--fs-body); font-weight: 600; color: var(--text-main); }
    .bc-opc { font-weight: 400; color: var(--text-muted); }
    .bc-num, .bc-texto { width: 100%; min-height: 3rem; padding: var(--sp-2) var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md);
      background: var(--card-bg); color: var(--text-main); font-size: var(--fs-lg); }
    .bc-num { font-family: var(--font-mono); font-variant-numeric: tabular-nums; font-size: var(--fs-h2); }
    .bc-num:focus-visible, .bc-texto:focus-visible, .bc-chip:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .bc-chips { display: flex; flex-wrap: wrap; gap: var(--sp-2); }
    .bc-chip { min-height: 2.75rem; padding: 0 var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md);
      background: var(--card-bg); color: var(--text-main); font-size: var(--fs-body); cursor: pointer; }
    .bc-chip--sel { border-color: var(--action); box-shadow: inset 0 0 0 1px var(--action); font-weight: 700; }
    .bc-chip--unidad { min-width: 4.5rem; font-weight: 700; font-family: var(--font-mono); letter-spacing: .02em; }
    .bc-total { margin: 0; font-size: var(--fs-body); font-weight: 600; color: var(--text-main); font-variant-numeric: tabular-nums; }
    .bc-mixta { display: flex; flex-wrap: wrap; gap: var(--sp-2); }
    .bc-mixta button { min-height: 2.75rem; }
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
export class AlmacenSeguimientoContarComponent {
  private readonly api = inject(SeguimientoApi);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  @ViewChild('campo') private campo?: ElementRef<HTMLInputElement>;
  @ViewChild('guardarBtn', { read: ElementRef }) private guardarBtn?: ElementRef<HTMLButtonElement>;

  /** `null` = todavía no se sabe; nunca se pinta «no tienes» antes de saberlo. */
  readonly tareas = signal<MyFollowUpTask[] | null>(null);
  readonly errorCarga = signal<string | null>(null);
  readonly tarea = computed(() => this.tareas()?.[0] ?? null);

  readonly texto = signal('');
  readonly unidad = signal<string | null>(null);
  readonly ubicacion = signal('');
  readonly enviando = signal(false);
  readonly error = signal<string | null>(null);
  readonly hecho = signal<string | null>(null);
  readonly confirmarNoEsta = signal(false);
  /** `[ICR.SEG.12]` La lista terminó (venció o se contó todo) mientras la persona la tenía abierta. */
  readonly terminada = signal(false);
  readonly vacio = computed(() => vacioDeLaLista(!!this.hecho(), this.terminada()));

  readonly unidades = computed(() => {
    const t = this.tarea();
    return t ? unidadesParaContar(t) : [];
  });
  /** El error del número se dice al teclear, no al guardar. */
  readonly errorNumero = computed(() => leerNumero(this.texto()).error);
  /** `[ICR.SEG.8]` «¿Cuántos kg…?», «¿Cuántas cajas…?»: la pregunta con el género de la unidad. */
  readonly pregunta = computed(() => (this.partes().length ? PREGUNTA_DE_LO_DEMAS : preguntaDeCantidad(this.unidad())));
  readonly corto = rotuloCorto;
  /** `[ICR.SEG.13]` Lo que oye el lector al agregar o quitar una parte («Agregaste 1 caja. Ahora paquetes.»). */
  readonly anuncio = signal('');
  readonly total = computed(() => {
    const t = this.tarea();
    return t ? totalEnBase(leerNumero(this.texto()).valor, this.unidad(), t) : null;
  });
  // ── `[ICR.SEG.13]` Varias unidades en una captura ──
  /** Lo ya puesto con «Agregar otra unidad» («1 caja»), antes de lo que se está tecleando. */
  readonly partes = signal<ParteContada[]>([]);
  /** Todas las partes, con la que se está tecleando (si tiene número). */
  readonly todas = computed(() => agregarParte(this.partes(), this.unidad(), leerNumero(this.texto()).valor));
  /** Con partes, la cuenta de todas («1 caja + 2 paquetes = 352 piezas»); si no, la de una unidad. */
  readonly cuenta = computed(() => {
    const t = this.tarea();
    if (!t) return null;
    return this.partes().length ? cuentaDeLasPartes(this.todas(), t) : this.total();
  });
  /** Se agrega otra unidad con un número válido tecleado y otra unidad de la ficha sin usar. */
  readonly puedeAgregar = computed(
    () => this.unidades().length > 1 && (leerNumero(this.texto()).valor ?? 0) > 0 && !this.errorNumero() && !!siguienteUnidad(this.unidades(), this.todas()),
  );
  readonly ultimaParte = computed(() => textoDePartes(this.partes().slice(-1)));
  readonly puedeGuardar = computed(() => {
    if (!this.unidades().length || this.errorNumero()) return false;
    if (this.partes().length) return this.todas().length > 0;
    return leerNumero(this.texto()).valor != null;
  });

  readonly titulo = tituloDeTarea;
  readonly dia = diaCorto;

  constructor() {
    this.cargar();
  }

  cargar(): void {
    this.errorCarga.set(null);
    this.api.misTareas().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (ts) => this.mostrar(ts ?? []),
      error: (e) => {
        this.tareas.set(null);
        this.errorCarga.set(motivoHttp(e, 'leer tu lista'));
      },
    });
  }

  private mostrar(ts: MyFollowUpTask[]): void {
    this.tareas.set(ts);
    this.limpiar();
  }

  private limpiar(): void {
    const t = this.tarea();
    this.texto.set('');
    this.ubicacion.set('');
    this.confirmarNoEsta.set(false);
    this.partes.set([]);
    this.anuncio.set('');
    this.unidad.set(t ? unidadInicial(t) : null);
    setTimeout(() => this.campo?.nativeElement.focus(), 0);
  }

  /**
   * `[ICR.SEG.13]` La tecla «Listo» del teclado. Con una sola unidad, guarda. Con varias, NO guarda: quien teclea «1» en
   * cajas puede seguir con los paquetes; el foco va a «Guardar conteo», que se toca para guardar.
   */
  alTerminar(): void {
    if (this.unidades().length > 1) {
      this.guardarBtn?.nativeElement.focus();
      return;
    }
    this.guardar();
  }

  /** `[ICR.SEG.13]` Guarda lo tecleado como una parte y propone la unidad que sigue; el foco vuelve al número. */
  agregarOtra(): void {
    if (!this.puedeAgregar()) return;
    const todas = this.todas();
    const agregada = textoDePartes(agregarParte([], this.unidad(), leerNumero(this.texto()).valor));
    this.partes.set(todas);
    this.texto.set('');
    const sig = siguienteUnidad(this.unidades(), todas);
    if (sig) this.unidad.set(sig);
    this.anuncio.set(`Agregaste ${agregada}.${sig ? ` Ahora ${nombreDeUnidad(sig)}.` : ''}`);
    setTimeout(() => this.campo?.nativeElement.focus(), 0);
  }

  quitarUltima(): void {
    const quitada = this.ultimaParte();
    this.partes.update((p) => p.slice(0, -1));
    this.anuncio.set(`Quitaste ${quitada}.`);
    setTimeout(() => this.campo?.nativeElement.focus(), 0);
  }

  guardar(): void {
    if (!this.puedeGuardar()) return;
    const todas = this.todas();
    if (this.partes().length && todas.length > 1) {
      this.enviar({ parts: todas.map((p) => ({ unit: p.unit, quantity: p.quantity })) }, textoDePartes(todas));
      return;
    }
    // Una sola parte (o ninguna agregada): la captura de siempre, con su unidad.
    const una = this.partes().length ? todas[0] : { unit: this.unidad(), quantity: leerNumero(this.texto()).valor };
    if (!una || una.quantity == null) return;
    this.enviar({ quantity: una.quantity, unit: una.unit ?? undefined }, `${una.quantity} ${nombreDeUnidad(una.unit, una.quantity !== 1)}`);
  }

  noEsta(): void {
    this.enviar({ quantity: 0, unit: this.unidad() ?? undefined }, null);
  }

  /** `dicho` = lo que se contó en palabras para «Listo: …»; `null` = «no está». */
  private enviar(cuerpo: CountFollowUpTask, dicho: string | null): void {
    const t = this.tarea();
    if (!t || this.enviando()) return;
    this.enviando.set(true);
    this.error.set(null);
    const noEsta = dicho === null;
    const bin = noEsta ? null : leerUbicacion(this.ubicacion());
    this.api.contar(t.task_id, { ...cuerpo, ...(bin ? { bin_code: bin } : {}) })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.enviando.set(false);
          const nombre = t.name || t.sku || 'el producto';
          this.hecho.set(noEsta ? `${nombre}, no está` : `${nombre}, ${dicho}`);
          const resto = (this.tareas() ?? []).filter((x) => x.task_id !== t.task_id);
          if (r.list.status !== 'abierta') {
            this.mostrar([]);
            return;
          }
          const sigue = r.next ? [r.next, ...resto.filter((x) => x.task_id !== r.next!.task_id)] : resto;
          this.mostrar(sigue);
        },
        error: (e) => {
          this.enviando.set(false);
          this.confirmarNoEsta.set(false);
          const codigo = (e as { error?: { code?: string } })?.error?.code;
          this.error.set(motivoHttp(e, 'guardar el conteo'));
          // `[ICR.SEG.12]` Ya estaba guardado (la respuesta anterior no llegó y tecleó otro número): no se queda atorada
          // en un producto que ya no puede cambiar; se dice qué pasó y sigue con el siguiente.
          if (codigo === 'TAREA_YA_HECHA') {
            this.error.set(null);
            this.hecho.set(yaEstabaGuardado(t.name || t.sku || 'el producto'));
            this.api.misTareas().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: (ts) => this.mostrar(ts ?? []) });
            return;
          }
          if (codigo === 'LISTA_TERMINADA') this.terminada.set(true);
          // La tarea dejó de ser suya o ya no existe: se pide la lista otra vez, sin borrar el aviso.
          if (codigo === 'TAREA_NO_ES_TUYA' || codigo === 'TAREA_CANCELADA' || codigo === 'LISTA_TERMINADA') {
            // `[ICR.SEG.13]` Con `mostrar`, el producto que llega no hereda el número, la unidad ni las partes del anterior
            // (con `tareas.set` a secas se quedaban y «Guardar conteo» las mandaba a otro producto). El aviso se conserva.
            this.api.misTareas().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: (ts) => this.mostrar(ts ?? []) });
          }
        },
      });
  }

  salir(): void {
    // `[ICR.SEG.8]` «Mi trabajo» vive en /projects (/mi-trabajo daba 404), y con `stay` no la regresa sola a esta lista.
    void this.router.navigate(['/projects'], { state: { stay: true } });
  }
}
