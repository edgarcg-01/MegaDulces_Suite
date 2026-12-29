import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';

/** Por qué: se elige uno con un toque. Sin elegir, el botón de abajo no se prende. */
@Component({
  selector: 'app-ruta-motivos',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="cr-motivos" role="group" [attr.aria-label]="pregunta()">
      <p class="cr-et">{{ pregunta() }}</p>
      @for (m of motivos(); track m) { <button type="button" class="cr-sec cr-motivo" [attr.aria-pressed]="elegido() === m" (click)="elegido.set(m)">{{ m }}</button> }
    </div>`,
})
export class RutaMotivosComponent {
  readonly pregunta = input.required<string>();
  readonly motivos = input.required<readonly string[]>();
  readonly elegido = model('');
}
