import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, model, output, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { TableModule } from 'primeng/table';
import type { ValeBorrado } from '@megadulces/contracts';
import { ComprobacionesService } from '../comprobaciones.service';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { money } from '../../../shared/util';

/**
 * `[GX.115]` **Borrados: los vales repetidos que se quitaron, y restaurarlos.**
 *
 * Tipo `lista`: contesta «¿qué se borró, quién, cuándo y por qué?». Lo más reciente arriba. Quien aprueba ve todos; el
 * dueño, sólo los suyos (lo decide el servidor). Restaurar devuelve el vale a «Espera firma»; si ya hay otro vivo de la
 * misma solicitud, el servidor no deja y lo dice.
 *
 * Va en una ventana encima de Mis gastos y de Aprobación (regla 8: lo secundario encima, nunca arriba de la tarea).
 */
@Component({
  selector: 'app-vales-borrados-dialog',
  standalone: true,
  imports: [DatePipe, ButtonModule, DialogModule, TableModule, LoadStateComponent, SucursalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog [visible]="open()" (visibleChange)="open.set($event)" [modal]="true" [draggable]="false" [dismissableMask]="true"
              [style]="{ width: '60rem', maxWidth: '95vw' }" header="Vales borrados">
      <app-load-state [loading]="filas() === null && !error()" [error]="error()" [isEmpty]="filas()?.length === 0"
                      [skeletonRows]="4" emptyIcon="pi-trash" emptyTitle="No hay vales borrados"
                      errorTitle="No se pudieron cargar los borrados">
        @if (aviso(); as a) { <div class="vb-aviso" [class.vb-mal]="a.mal" role="status">{{ a.texto }}</div> }
        <p-table [value]="filas() ?? []" dataKey="id" class="surf-table surf-table--plain dt-stack" [tableStyle]="{ 'min-width': '100%' }">
          <ng-template #header>
            <tr>
              <th scope="col">Borrado</th>
              <th scope="col">Folio de solicitud</th>
              <th scope="col">Proveedor</th>
              <th scope="col" class="comm-num">Importe con impuestos</th>
              <th scope="col">Motivo</th>
              <th scope="col"><span class="sr-only">Acción</span></th>
            </tr>
          </ng-template>
          <ng-template #body let-v>
            <tr>
              <td data-label="Borrado">
                <span class="vb-mono">{{ v.deleted_at | date: 'dd/MM/yy HH:mm' }}</span>
                <div class="vb-sub">{{ v.deleted_by || '—' }}</div>
              </td>
              <td class="dt-id" data-label="Folio de solicitud">
                <span class="vb-mono">{{ v.folio_solicitud || 'Sin folio' }}</span>
                @if (v.sucursal) { <div class="vb-sub">{{ v.sucursal | sucursal }}</div> }
              </td>
              <td data-label="Proveedor">
                {{ v.proveedor || '—' }}
                <div class="vb-sub">Lo pidió {{ v.solicitante || v.created_by || '—' }}</div>
              </td>
              <td class="comm-num dt-num" data-label="Importe con impuestos">{{ money(v.importe) }}</td>
              <td data-label="Motivo" class="vb-motivo">{{ v.delete_reason || '—' }}</td>
              <td class="dt-actions">
                <button pButton type="button" class="p-button-sm p-button-outlined" [loading]="restaurando() === v.id"
                        [disabled]="!!restaurando()" (click)="restaurar(v)">
                  <span class="p-button-label">Restaurar</span><span class="sr-only"> el vale {{ v.folio_solicitud || 'sin folio' }}</span></button>
              </td>
            </tr>
          </ng-template>
        </p-table>
      </app-load-state>
    </p-dialog>
  `,
  styles: [`
    :host { display: block; }
    .vb-mono { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
    .vb-sub { font-size: var(--fs-xs); color: var(--fg-3); }
    .vb-motivo { font-size: var(--fs-sm); color: var(--fg-2); overflow-wrap: anywhere; }
    .vb-aviso { margin-bottom: var(--sp-3); padding: var(--sp-2) var(--sp-3); font-size: var(--fs-sm); color: var(--fg-1);
      border: 1px solid var(--border-color); border-radius: var(--r-sm); }
    .vb-aviso.vb-mal { color: var(--bad-fg); border-color: var(--bad-border, var(--border-color)); }
  `],
})
export class ValesBorradosDialogComponent {
  private readonly svc = inject(ComprobacionesService);
  private readonly destroyRef = inject(DestroyRef);

  readonly open = model(false);
  /** Se restauró un vale: la página recarga su lista para que vuelva a aparecer. */
  readonly restaurado = output<string>();

  readonly money = money;
  /** `null` = cargando. */
  readonly filas = signal<ValeBorrado[] | null>(null);
  readonly error = signal<string | null>(null);
  readonly restaurando = signal<string | null>(null);
  readonly aviso = signal<{ texto: string; mal: boolean } | null>(null);

  constructor() {
    // Se lee cada vez que se abre: lo borrado cambia desde otras pantallas.
    effect(() => { if (this.open()) this.cargar(); });
  }

  private cargar(): void {
    this.filas.set(null); this.error.set(null); this.aviso.set(null);
    this.svc.borrados().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (l) => this.filas.set(l ?? []),
      error: (e) => this.error.set(motivoHttp(e, 'cargar los vales borrados')),
    });
  }

  restaurar(v: ValeBorrado): void {
    if (this.restaurando()) return;
    this.restaurando.set(v.id); // síncrono: el doble clic no manda dos
    this.aviso.set(null);
    this.svc.restaurar(v.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.restaurando.set(null);
        this.filas.update((l) => (l ?? []).filter((f) => f.id !== v.id));
        this.aviso.set({ texto: `Se restauró ${v.folio_solicitud || 'el vale sin folio'}: vuelve a esperar firma.`, mal: false });
        this.restaurado.emit(v.id);
      },
      error: (e) => {
        this.restaurando.set(null);
        this.aviso.set({ texto: motivoHttp(e, 'restaurar el vale'), mal: true });
      },
    });
  }
}
