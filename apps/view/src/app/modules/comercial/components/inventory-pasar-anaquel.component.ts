import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { InventoryGateApi } from './inventory-gate.api';
import type { QuienPuedeRecibir } from './pasar-anaquel.logic';

/**
 * `[ICR.8E.8]` **Pasar un anaquel a otra persona**, o mandarle a ayudar con la mitad de los niveles que faltan. Lo contado
 * se queda. Quién puede recibirlo lo decide el servidor; la lista ya viene sin quien trae otra cosa en la mano.
 */
@Component({
  selector: 'app-inventory-pasar-anaquel',
  standalone: true,
  imports: [FormsModule, ButtonModule, SelectModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (personas().length) {
      <label class="pa-et" [for]="'pa-' + aisleId()">¿A quién le pasas {{ code() }}? Lo contado se conserva.</label>
      <p-select [inputId]="'pa-' + aisleId()" [options]="$any(personas())" optionLabel="texto" optionValue="user_id" placeholder="Elige a la persona" appendTo="body"
                [filter]="personas().length > 8" filterBy="texto" [ngModel]="persona()" (ngModelChange)="persona.set($event); error.set(null)" class="pa-quien" />
      <span class="pa-acc">
        <p-button label="Todo el anaquel" size="small" [outlined]="true" severity="secondary" [loading]="pasando() === 'todo'" [disabled]="!persona() || !!pasando()" (onClick)="pasar('todo')" />
        <p-button label="La mitad de lo que falta" size="small" [outlined]="true" severity="secondary" [loading]="pasando() === 'mitad'" [disabled]="!persona() || !!pasando()" (onClick)="pasar('mitad')" />
        <p-button label="Cancelar" size="small" [text]="true" [disabled]="!!pasando()" (onClick)="cancelar.emit()" />
      </span>
    } @else {
      <p class="pa-et">Nadie está libre: todos tienen anaquel, ayudan o recuentan.</p>
      <p-button label="Cerrar" size="small" [text]="true" (onClick)="cancelar.emit()" />
    }
    @if (error(); as e) { <p class="pa-error" role="alert">{{ e }}</p> }
  `,
  styles: [`
    :host { display: flex; flex-direction: column; gap: var(--sp-2); flex-basis: 100%; }
    .pa-et { margin: 0; color: var(--text-muted); font-size: var(--fs-sm); }
    .pa-quien { max-width: 24rem; width: 100%; }
    .pa-acc { display: flex; flex-wrap: wrap; gap: var(--sp-2); }
    .pa-error { margin: 0; color: var(--bad-fg); font-size: var(--fs-sm); }
  `],
})
export class InventoryPasarAnaquelComponent {
  private readonly gate = inject(InventoryGateApi);
  private readonly destroyRef = inject(DestroyRef);

  readonly countId = input.required<string>();
  readonly aisleId = input.required<string | null>();
  readonly code = input.required<string>();
  readonly pass = input.required<number>();
  readonly personas = input.required<readonly QuienPuedeRecibir[]>();
  /** Ya se pasó: lo que hay que decirle a quien lo recibe. */
  readonly pasado = output<{ summary: string; detail: string }>();
  readonly cancelar = output<void>();

  readonly persona = signal<string | null>(null);
  readonly pasando = signal<'todo' | 'mitad' | null>(null);
  readonly error = signal<string | null>(null);

  pasar(parte: 'todo' | 'mitad'): void {
    const a = this.persona();
    if (!a || this.pasando()) return;
    this.pasando.set(parte);
    this.error.set(null);
    this.gate
      .handOver(this.countId(), this.aisleId(), this.pass(), a, parte)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.pasando.set(null);
          this.pasado.emit({
            summary: r.niveles?.length ? `${r.a.nombre} ayuda en ${this.code()}` : `${this.code()} pasó a ${r.a.nombre}`,
            detail: `${r.niveles?.length ? `Le tocan ${r.niveles.join(', ')}. ` : ''}Dile que toque «Dame el siguiente» en su teléfono.`,
          });
        },
        error: (e) => {
          this.pasando.set(null);
          this.error.set(motivoHttp(e, 'pasar el anaquel'));
        },
      });
  }
}
