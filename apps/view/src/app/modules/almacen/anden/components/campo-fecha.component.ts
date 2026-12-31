import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, effect, inject, input, linkedSignal, output, viewChild } from '@angular/core';
import { diaMxDeInstante } from '@megadulces/contracts';
import { conDiagonales, leerFecha, mesTecleado } from '../fecha-tecleada';
import { MS_ENTRE_TECLAS, RafagaDelLector } from '../rafaga-del-lector';
import { esEquipoDeMano } from '../equipo-tactil';
import { MesTactilComponent } from './mes-tactil.component';

/**
 * El campo de la caducidad: se teclea (`08/27`) y con el último número queda anotada, sin otro toque. «Sin caducidad», para el
 * producto que no trae. Lo usan la captura y la corrección de «Recibir compra».
 *
 * Mientras lo escrito no sea una fecha, `pendiente` lo dice: quien guarda no debe usar la anterior como si fuera la que se
 * ve. Y si el lector dispara con el foco aquí, el código sale por `leido` y la fecha queda como estaba.
 *
 * En el equipo de mano el mes se toca (`app-mes-tactil`): el teclado de Android tapa lo que se está recibiendo.
 */
@Component({
  selector: 'app-campo-fecha',
  standalone: true,
  imports: [MesTactilComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (mano) {
      <app-mes-tactil [mes]="mes()" [etiqueta]="etiqueta()" [de]="de()" (anotado)="anotado.emit($event)" />
    } @else {
    <div class="cf">
      <label class="cf-r" [attr.for]="id">{{ etiqueta() }}</label>
      <div class="cf-fila">
        <input #campo class="cf-in" [id]="id" type="text" inputmode="numeric" autocomplete="off" enterkeyhint="done" placeholder="mes/año"
          [value]="visible()" [attr.aria-invalid]="!!error()" [attr.aria-describedby]="error() ? id + '-e' : null"
          (focus)="alEnfocar($any($event.target))" (beforeinput)="porEntrar($any($event))"
          (input)="teclear($any($event.target))" (keydown.enter)="alEnter($any($event.target)); $event.preventDefault()" (blur)="terminar()" />
        <button type="button" class="cf-no" [class.cf-no-on]="mes() === null" [attr.aria-pressed]="mes() === null"
          (mousedown)="$event.preventDefault()" (click)="noTrae()">Sin caducidad</button>
      </div>
      @if (error(); as e) { <p class="cf-e" role="alert" [id]="id + '-e'">{{ e }}</p> }
    </div>
    }
  `,
  styles: [`
    :host { display: block; }
    .cf { display: flex; flex-direction: column; gap: var(--sp-1); }
    .cf-r { font-size: var(--fs-sm); color: var(--text-muted); }
    .cf-fila { display: flex; gap: var(--sp-2); }
    .cf-in {
      flex: 1 1 auto; min-width: 0; min-height: max(2.75rem, var(--tap-min)); padding: 0 var(--sp-3); font: inherit; font-size: var(--fs-lg);
      font-variant-numeric: tabular-nums; color: var(--text-main); background: var(--card-bg);
      border: 1px solid var(--border-color); border-radius: var(--r-md);
    }
    .cf-in::placeholder { color: var(--text-muted); opacity: 1; }
    .cf-no {
      min-height: max(2.75rem, var(--tap-min)); padding: 0 var(--sp-3); font: inherit; font-size: var(--fs-sm); cursor: pointer;
      background: var(--card-bg); color: var(--text-main); border: 1px solid var(--border-color); border-radius: var(--r-md);
    }
    .cf-no-on { border: 2px solid var(--text-main); font-weight: var(--fw-bold); }
    .cf-in:focus-visible, .cf-no:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .cf-e { margin: 0; font-size: var(--fs-sm); font-weight: var(--fw-bold); color: var(--bad-fg); }
  `],
})
export class CampoFechaComponent {
  private static n = 0;
  readonly id = `cf-${++CampoFechaComponent.n}`;
  readonly mano = esEquipoDeMano();

  /** El mes anotado (`AAAA-MM`), `null` si no trae, `undefined` si falta. */
  readonly mes = input.required<string | null | undefined>();
  readonly etiqueta = input('Caducidad');
  /** De qué es la fecha (el producto, la caja): al cambiar, lo que estaba a medio escribir se quita. */
  readonly de = input<string>('');
  /** Al cambiar (y no ser 0), el cursor entra aquí: la cantidad ya está puesta y lo que sigue es la fecha. */
  readonly foco = input(0);
  readonly anotado = output<string | null>();
  /** Hay algo escrito que todavía no es la fecha anotada. */
  readonly pendiente = output<boolean>();
  /** El código que el lector disparó con el foco en este campo. */
  readonly leido = output<string>();

  /** Lo que está a medio escribir; `null` cuando el campo muestra lo anotado. */
  private readonly borrador = linkedSignal<string, string | null>({ source: () => `${this.de()}|${this.mes()}`, computation: () => null });
  readonly visible = computed(() => this.borrador() ?? mesTecleado(this.mes()));
  readonly error = linkedSignal<string, string | null>({ source: () => `${this.de()}|${this.mes()}`, computation: () => null });
  private readonly campo = viewChild<ElementRef<HTMLInputElement>>('campo');
  private readonly rafaga = new RafagaDelLector();
  private aVelocidadDeLector = false;
  private espera: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    let antes = false;
    effect(() => {
      const hay = !!this.borrador()?.trim();
      if (hay !== antes) { antes = hay; this.pendiente.emit(hay); }
    });
    effect(() => { if (this.foco()) setTimeout(() => this.campo()?.nativeElement.focus(), 0); });
    inject(DestroyRef).onDestroy(() => clearTimeout(this.espera));
  }

  /** Lo anotado queda seleccionado: escribir otra fecha la reemplaza, sin borrar antes. */
  alEnfocar(el: HTMLInputElement): void {
    setTimeout(() => { if (document.activeElement === el && this.borrador() == null) el.select(); }, 0);
  }

  porEntrar(e: InputEvent): void {
    this.aVelocidadDeLector = this.rafaga.entra(e.data, this.visible());
  }

  alEnter(el: HTMLInputElement): void {
    const r = this.rafaga.enter();
    if (!r) { this.terminar(); return; }
    clearTimeout(this.espera);
    this.borrador.set(null);
    this.error.set(null);
    // La pantalla no alcanzó a pintarse entre tecla y tecla: el código se quita a mano.
    el.value = mesTecleado(this.mes());
    this.leido.emit(r.codigo);
  }

  teclear(el: HTMLInputElement): void {
    clearTimeout(this.espera);
    const antes = this.visible();
    const borra = el.value.length < antes.length && antes.startsWith(el.value);
    // Al borrar no se vuelve a poner la diagonal: si no, nunca se podría quitar.
    const t = borra ? el.value : conDiagonales(el.value);
    el.value = t;
    this.borrador.set(t);
    const r = leerFecha(t, this.hoy());
    this.error.set(r.ok || r.sigue || borra ? null : r.motivo);
    if (!r.ok || borra) return;
    // Un código que empieza como una fecha (0827…) no la anota: se espera a ver si siguen llegando números.
    if (this.aVelocidadDeLector) this.espera = setTimeout(() => this.anotar(r.mes), MS_ENTRE_TECLAS * 3);
    else this.anotar(r.mes);
  }

  /** Al salir del campo o con Enter: lo que quedó a medias se dice; lo completo se anota. */
  terminar(): void {
    const t = this.borrador();
    if (t == null) return;
    if (!t.trim()) { this.borrador.set(null); this.error.set(null); return; }
    const r = leerFecha(t, this.hoy());
    if (r.ok) this.anotar(r.mes);
    else this.error.set(r.motivo);
  }

  noTrae(): void {
    this.anotar(null);
  }

  private anotar(mes: string | null): void {
    clearTimeout(this.espera);
    this.borrador.set(null);
    this.error.set(null);
    this.anotado.emit(mes);
  }

  private hoy(): string {
    return diaMxDeInstante(new Date()) ?? new Date().toISOString().slice(0, 10);
  }
}
