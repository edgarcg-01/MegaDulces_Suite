import { ChangeDetectionStrategy, Component, computed, input, linkedSignal, output } from '@angular/core';
import { diaMxDeInstante } from '@megadulces/contracts';
import { hayMasSemestres, mesEnPalabras, paginaDelMes, semestres } from '../meses-para-tocar';

/** La caducidad con un toque, en el equipo de mano: el mes con su año a la vista, sin abrir el teclado de Android. */
@Component({
  selector: 'app-mes-tactil',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="mt" role="group" [attr.aria-label]="etiqueta()" (mousedown)="$event.preventDefault()">
      <div class="mt-p">
        <span class="mt-r" aria-hidden="true">{{ etiqueta() }}</span>
        @if (pagina() > 0) { <button type="button" class="mt-m" (click)="pagina.set(pagina() - 1)">Años antes</button> }
        @if (hayMas()) { <button type="button" class="mt-m" (click)="pagina.set(pagina() + 1)">Años después</button> }
        <button type="button" class="mt-m" [class.mt-on]="mes() === null" [attr.aria-pressed]="mes() === null" (click)="anotado.emit(null)">Sin caducidad</button>
      </div>
      @for (s of filas(); track s.llave) {
        <div class="mt-f">
          <span class="mt-a" aria-hidden="true">{{ s.anio }}</span>
          @for (m of s.meses; track m.mes) {
            <button type="button" class="mt-m" [class.mt-on]="mes() === m.mes" [disabled]="m.paso" [attr.aria-pressed]="mes() === m.mes"
              [attr.aria-label]="enPalabras(m.mes)" (click)="anotado.emit(m.mes)">{{ m.texto }}</button>
          }
        </div>
      }
    </div>
  `,
  styles: [`
    :host { display: block; }
    .mt { display: flex; flex-direction: column; gap: var(--sp-1); }
    .mt-r { flex: 1 1 auto; font-size: var(--fs-sm); color: var(--text-muted); }
    .mt-f { display: grid; grid-template-columns: 2.5rem repeat(6, minmax(0, 1fr)); gap: var(--sp-1); align-items: center; }
    .mt-a { font-size: var(--fs-sm); font-weight: var(--fw-bold); font-variant-numeric: tabular-nums; color: var(--text-main); }
    .mt-m {
      min-width: 0; min-height: 44px; padding: 0 var(--sp-1); font: inherit; font-size: var(--fs-body); cursor: pointer; touch-action: manipulation;
      background: var(--card-bg); color: var(--text-main); border: 1px solid var(--border-color); border-radius: var(--r-sm);
    }
    .mt-m:disabled { color: var(--text-faint); background: none; border-color: transparent; cursor: default; }
    .mt-on { border: 2px solid var(--text-main); font-weight: var(--fw-black); }
    .mt-m:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
    .mt-p { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-1); }
    .mt-p .mt-m { padding: 0 var(--sp-2); font-size: var(--fs-sm); }
  `],
})
export class MesTactilComponent {
  /** El mes anotado (`AAAA-MM`), `null` si no trae, `undefined` si falta. */
  readonly mes = input.required<string | null | undefined>();
  readonly etiqueta = input('Caducidad');
  /** De qué es la fecha (el producto, la caja): al cambiar, se vuelve a los años de hoy. */
  readonly de = input<string>('');
  readonly anotado = output<string | null>();

  readonly enPalabras = mesEnPalabras;
  private readonly hoy = diaMxDeInstante(new Date()) ?? new Date().toISOString().slice(0, 10);
  readonly pagina = linkedSignal<string, number>({ source: () => this.de(), computation: () => paginaDelMes(this.hoy, this.mes()) });
  readonly filas = computed(() => semestres(this.hoy, this.pagina()));
  readonly hayMas = computed(() => hayMasSemestres(this.pagina()));
}
