import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, model, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { TextareaModule } from 'primeng/textarea';
import { MOTIVO_BORRADO_MINIMO, faltaMotivoDeBorrado } from '@megadulces/contracts';
import { ComprobacionesService, type ValeGasto } from '../comprobaciones.service';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { money } from '../../../shared/util';

/**
 * `[GX.115]` **Borrar un vale repetido — con su porqué.**
 *
 * Lo abren Aprobación de gastos y Mis gastos desde el panel del vale. El vale no se borra de la base: pasa a
 * «Borrados», de donde se puede restaurar. Por eso el texto dice lo que pasa de verdad, y el motivo es obligatorio:
 * quien revise el historial lo lee.
 *
 * Es destructivo, así que pide confirmación escrita (el motivo) y el botón no usa el color de acción.
 */
@Component({
  selector: 'app-borrar-vale-dialog',
  standalone: true,
  imports: [FormsModule, ButtonModule, DialogModule, TextareaModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog [visible]="open()" (visibleChange)="$event || cerrar()" [modal]="true" [draggable]="false"
              [style]="{ width: '30rem', maxWidth: '95vw' }" header="Borrar vale repetido">
      @if (vale(); as v) {
        <div class="bv-form">
          <!-- Cuál se borra, para no borrar el de al lado. -->
          <p class="bv-vale">
            <span class="bv-mono">{{ v.folio_solicitud || 'Sin folio' }}</span>
            · {{ v.proveedor || 'Sin proveedor' }} · <span class="bv-mono">{{ money(v.importe) }}</span>
          </p>
          <p class="bv-hint">Sale de todas las listas y queda en «Borrados», de donde se puede restaurar.</p>
          <div class="bv-f">
            <label class="bv-lbl" for="bv-motivo">¿Por qué lo borras? <b class="bv-req" aria-hidden="true">*</b><span class="sr-only">(obligatorio)</span></label>
            <textarea pTextarea id="bv-motivo" [(ngModel)]="motivoV" (ngModelChange)="motivo.set($event)" rows="2" class="bv-txt"
                      autocomplete="off" placeholder="Ej. está repetido con el vale del mismo folio"></textarea>
          </div>
          @if (error()) { <div class="bv-err" role="alert">{{ error() }}</div> }
        </div>
      }
      <ng-template #footer>
        <button pButton type="button" text [disabled]="saving()" (click)="cerrar()"><span class="p-button-label">Cancelar</span></button>
        <!-- Poka-yoke: deshabilitado hasta que haya motivo; el porqué de lo que falta en el title. -->
        <button pButton type="button" severity="danger" outlined [loading]="saving()" [disabled]="!!falta() || saving()"
                (click)="borrar()" [title]="falta() || 'Borrar vale'">
          <span class="p-button-icon p-button-icon-left pi pi-trash" aria-hidden="true"></span>
          <span class="p-button-label">Borrar vale</span></button>
      </ng-template>
    </p-dialog>
  `,
  styles: [`
    :host { display: block; }
    .bv-form { display: flex; flex-direction: column; gap: var(--sp-3); }
    .bv-vale { margin: 0; font-size: var(--fs-sm); color: var(--fg-1); }
    .bv-mono { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
    .bv-hint { margin: 0; font-size: var(--fs-xs); color: var(--fg-3); }
    .bv-f { display: flex; flex-direction: column; gap: var(--sp-1); }
    .bv-lbl { display: flex; align-items: baseline; gap: var(--sp-1); font-size: var(--fs-micro);
      font-weight: var(--fw-medium); text-transform: uppercase; letter-spacing: .06em; color: var(--fg-3); }
    .bv-req { color: var(--bad-fg); }
    .bv-txt { width: 100%; font-size: var(--fs-sm); }
    .bv-err { padding: var(--sp-2) var(--sp-3); font-size: var(--fs-sm); color: var(--bad-fg);
      border: 1px solid var(--bad-border, var(--border-color)); border-radius: var(--r-sm); }
  `],
})
export class BorrarValeDialogComponent {
  private readonly svc = inject(ComprobacionesService);
  private readonly destroyRef = inject(DestroyRef);

  readonly open = model(false);
  /** El vale que se borra. `null` = no hay nada que mostrar. */
  readonly vale = input<Pick<ValeGasto, 'id' | 'folio_solicitud' | 'proveedor' | 'importe'> | null>(null);
  /** Se borró: viaja su id para que la página lo quite de la vista y recargue. */
  readonly borrado = output<string>();

  readonly minimo = MOTIVO_BORRADO_MINIMO;
  readonly money = money;
  readonly motivo = signal('');
  motivoV = '';
  readonly error = signal('');
  readonly saving = signal(false);

  /** La MISMA regla que aplica el servidor: lo que la pantalla deja pasar, el servidor no lo rechaza por el motivo. */
  readonly falta = computed<string | null>(() => faltaMotivoDeBorrado(this.motivo()));

  constructor() {
    effect(() => { this.vale(); this.reset(); });
  }

  cerrar(): void {
    if (this.saving()) return;
    this.open.set(false);
    this.reset();
  }

  private reset(): void {
    this.motivo.set(''); this.motivoV = ''; this.error.set(''); this.saving.set(false);
  }

  borrar(): void {
    const v = this.vale();
    if (!v || this.saving() || this.falta()) return;
    this.error.set('');
    this.saving.set(true); // síncrono, antes de esperar: el doble clic no manda dos
    this.svc.borrar(v.id, this.motivo()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.saving.set(false);
        this.open.set(false);
        this.borrado.emit(v.id);
        this.reset();
      },
      error: (e) => {
        this.saving.set(false);
        this.error.set(motivoHttp(e, 'borrar el vale'));
      },
    });
  }
}
