import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, ViewChild, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { motivoHttp } from '../shared/http-motivo';
import { SeguimientoApi, type MyFollowUpTask } from '../seguimiento/seguimiento.api';
import {
  diaCorto, leerNumero, leerUbicacion, nombreDeUnidad, preguntaDeCantidad, tituloDeTarea, totalEnBase, unidadInicial, unidadesParaContar,
  vacioDeLaLista, yaEstabaGuardado,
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
                     [ngModel]="texto()" (ngModelChange)="texto.set($event); error.set(null)" (keydown.enter)="guardar()"
                     [attr.aria-invalid]="!!errorNumero()" aria-describedby="bc-error" />
            </label>
            @if (unidades().length > 1) {
              <div class="bc-chips" role="group" aria-label="En qué unidad contaste">
                @for (u of unidades(); track u.unit) {
                  <button type="button" class="bc-chip" [class.bc-chip--sel]="u.unit === unidad()" [attr.aria-pressed]="u.unit === unidad()"
                          (click)="unidad.set(u.unit)">{{ u.texto }}</button>
                }
              </div>
            }
            @if (total(); as s) { <p class="bc-total" aria-live="polite">{{ s }}</p> }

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
            <button pButton type="button" class="bc-listo" [disabled]="enviando() || !puedeGuardar()" [loading]="enviando()" (click)="guardar()">
              <span class="p-button-label">Guardar conteo</span>
            </button>
            @if (confirmarNoEsta()) {
              <div class="bc-confirmar" role="alert">
                <p>¿No está en ningún lado? Se guarda como cero.</p>
                <button pButton type="button" severity="secondary" [disabled]="enviando()" (click)="noEsta()"><span class="p-button-label">Sí, no está</span></button>
                <button pButton type="button" [text]="true" severity="secondary" (click)="confirmarNoEsta.set(false)"><span class="p-button-label">Volver</span></button>
              </div>
            } @else if (unidades().length) {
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
    .bc-total { margin: 0; font-size: var(--fs-body); font-weight: 600; color: var(--text-main); font-variant-numeric: tabular-nums; }
    .bc-error { margin: 0; color: var(--bad-fg); font-size: var(--fs-sm); }
    .bc-barra { position: sticky; bottom: 0; margin-top: auto; display: flex; flex-direction: column; gap: var(--sp-1);
      padding: var(--sp-3) 0 calc(var(--sp-3) + env(safe-area-inset-bottom)); background: var(--surface-ground); }
    .bc-listo { width: 100%; min-height: 3rem; justify-content: center; font-size: var(--fs-lg); }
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
  readonly pregunta = computed(() => preguntaDeCantidad(this.unidad()));
  readonly total = computed(() => {
    const t = this.tarea();
    return t ? totalEnBase(leerNumero(this.texto()).valor, this.unidad(), t) : null;
  });
  readonly puedeGuardar = computed(() => !!this.unidades().length && leerNumero(this.texto()).valor != null && !this.errorNumero());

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
    this.unidad.set(t ? unidadInicial(t) : null);
    setTimeout(() => this.campo?.nativeElement.focus(), 0);
  }

  guardar(): void {
    const valor = leerNumero(this.texto()).valor;
    if (valor == null || this.errorNumero() || !this.puedeGuardar()) return;
    this.enviar(valor);
  }

  noEsta(): void {
    this.enviar(0, true);
  }

  private enviar(cantidad: number, noEsta = false): void {
    const t = this.tarea();
    if (!t || this.enviando()) return;
    this.enviando.set(true);
    this.error.set(null);
    const bin = noEsta ? null : leerUbicacion(this.ubicacion());
    this.api.contar(t.task_id, { quantity: cantidad, unit: this.unidad() ?? undefined, ...(bin ? { bin_code: bin } : {}) })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.enviando.set(false);
          const nombre = t.name || t.sku || 'el producto';
          this.hecho.set(noEsta ? `${nombre}, no está` : `${nombre}, ${cantidad} ${nombreDeUnidad(this.unidad(), cantidad !== 1)}`);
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
            this.api.misTareas().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: (ts) => this.tareas.set(ts ?? []) });
          }
        },
      });
  }

  salir(): void {
    // `[ICR.SEG.8]` «Mi trabajo» vive en /projects (/mi-trabajo daba 404), y con `stay` no la regresa sola a esta lista.
    void this.router.navigate(['/projects'], { state: { stay: true } });
  }
}
