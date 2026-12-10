import { ChangeDetectionStrategy, Component, ElementRef, ViewChild, computed, input, model, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { botonesDeLaPieza, equivalencia, presentacionDeLaUnidad, type UnidadContable } from './cantidad-contada.logic';

/**
 * ⭐ `[ICR.R2a]` **La cantidad contada: una sola pieza** para Recontar, Contar y la bandeja de unidades (ley 9).
 *
 * Lleva el campo del número, la unidad en botones (con el rótulo de Contar) y el equivalente en la unidad del
 * producto («= 48 pza»), con el factor que el servidor va a aplicar. Quien la usa pone la pregunta y decide qué hacer
 * al terminar (`listo`); la pieza no envía nada.
 *
 * - Teclado numérico (`inputmode`), y decimal sólo si la unidad lo admite (`admiteDecimales`, el kg).
 * - Al enfocar se selecciona lo escrito: corregir 75 por 3 no deja 753 (el defecto F8 de Contar).
 * - Es un campo de texto, no `p-inputnumber`: no hay flechas que cambien el número (F9).
 * - La unidad elegida se anuncia por su botón (`aria-pressed`) y el equivalente es la descripción del campo: el lector
 *   lo lee al enfocar, sin hablar en cada tecla.
 * - ⛔ Un número que no se puede guardar (2.5 en una unidad sin decimales) no muestra equivalente: nunca se dice una
 *   cifra que el servidor no va a guardar.
 */
@Component({
  selector: 'app-cantidad-contada',
  standalone: true,
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <label class="cc-campo">
      <span class="cc-et">{{ etiqueta() }}</span>
      <input #campo type="text" [attr.inputmode]="admiteDecimales() ? 'decimal' : 'numeric'"
             [attr.pattern]="admiteDecimales() ? null : '[0-9]*'" enterkeyhint="done" autocomplete="off"
             [class]="'cc-num ' + claseDelCampo()" [ngModel]="cantidad()" (ngModelChange)="cantidad.set($event)"
             (focus)="seleccionar()" (click)="seleccionar()" (keydown.enter)="listo.emit()"
             [attr.aria-invalid]="invalido() || null" [attr.aria-describedby]="descripcion()" />
    </label>
    @if (botones().length) {
      <div class="cc-unidades" role="group" aria-label="Unidad en que cuentas">
        @for (b of botones(); track b.unit) {
          <button type="button" class="cc-unidad" [class.cc-unidad--sel]="b.unit === elegida()"
                  [attr.aria-pressed]="b.unit === elegida()" [attr.aria-label]="b.completa" (click)="elegir(b.unit)">@if (b.unit === elegida()) {<i class="pi pi-check" aria-hidden="true"></i> }{{ b.etiqueta }}</button>
        }
      </div>
    }
    <p class="cc-equivale" [id]="idEquivale">{{ textoEquivalente() }}</p>
  `,
  styles: [
    `
      :host { display: block; }
      .cc-campo { display: flex; flex-direction: column; gap: var(--sp-1); }
      .cc-et { font-size: var(--fs-body); font-weight: 600; color: var(--text-main); }
      .cc-num {
        width: 100%; min-height: 3rem; padding: var(--sp-2) var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md);
        background: var(--card-bg); color: var(--text-main); font-family: var(--font-mono); font-variant-numeric: tabular-nums; font-size: var(--fs-h2);
      }
      .cc-num:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
      .cc-unidades { display: flex; flex-wrap: wrap; gap: var(--sp-2); margin-top: var(--sp-2); }
      .cc-unidad {
        min-height: 44px; min-width: 44px; padding: 0 var(--sp-3); display: inline-flex; align-items: center; gap: var(--sp-1); border: 1px solid var(--border-color); border-radius: var(--r-md);
        background: transparent; color: var(--text-main); font-size: var(--fs-body); cursor: pointer;
      }
      .cc-unidad--sel { border: 2px solid var(--text-main); font-weight: 600; }
      .cc-unidad:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
      .cc-equivale { min-height: 1.4em; margin: var(--sp-1) 0 0; font-size: var(--fs-body); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    `,
  ],
})
export class CantidadContadaComponent {
  /** La pregunta del campo («¿Cuántas cajas hay?»). */
  readonly etiqueta = input.required<string>();
  /** Las unidades en que se puede contar; la primera es la nativa (factor 1). Con una sola no hay botones. */
  readonly unidades = input<readonly UnidadContable[]>([]);
  readonly admiteDecimales = input(false);
  /** Clase extra del campo (los estilos viven en la pieza: los de la pantalla no la alcanzan). */
  readonly claseDelCampo = input('');
  readonly invalido = input(false);
  readonly describedBy = input<string | null>(null);
  /** Lo tecleado, tal cual (lo lee la pantalla con su propia regla). */
  readonly cantidad = model('');
  /** La unidad elegida; `null` = la nativa. */
  readonly unidad = model<string | null>(null);
  readonly listo = output<void>();

  @ViewChild('campo') private campo?: ElementRef<HTMLInputElement>;

  readonly botones = computed(() => botonesDeLaPieza(this.unidades()));
  readonly elegida = computed(() => this.unidad() ?? this.unidades()[0]?.unidad ?? null);
  readonly textoEquivalente = computed(() => {
    const t = String(this.cantidad() ?? '').trim().replace(/\s+/g, '').replace(/,(?=\d{3}(\D|$))/g, '');
    if (!t) return presentacionDeLaUnidad(this.elegida(), this.unidades()) ?? '';
    const valido = this.admiteDecimales() ? /^\d+(\.\d+)?$/ : /^\d+$/;
    return valido.test(t) ? equivalencia(Number(t), this.elegida(), this.unidades()) ?? '' : '';
  });
  /** El contador de ids, ANTES del campo que lo usa: al revés tiró el build de R2a (TS2729, 5078faac5). */
  private static n = 0;
  /** El id de la línea del equivalente, único por pieza. */
  readonly idEquivale = `cc-equivale-${++CantidadContadaComponent.n}`;
  readonly descripcion = computed(() => [this.describedBy(), this.textoEquivalente() ? this.idEquivale : null].filter(Boolean).join(' ') || null);

  /** Al elegir unidad el foco vuelve al campo sólo si está vacío: si ya hay número, reabrir el teclado taparía la cuenta. */
  elegir(unidad: string): void {
    this.unidad.set(unidad === this.unidades()[0]?.unidad ? null : unidad);
    if (!String(this.cantidad() ?? '').trim()) this.enfocar();
  }

  enfocar(): void {
    this.campo?.nativeElement.focus();
  }

  seleccionar(): void {
    this.campo?.nativeElement.select();
  }
}
