import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpClient } from '@angular/common/http';
import type { RastroDelRenglon } from '@megadulces/contracts';
import { environment } from '../../../../environments/environment';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { cantidadConUnidad, pasosDelRastro } from './inventory-trail.logic';

/**
 * ⭐ `[ICR.Z.A3]` **El rastro de UN renglón del folio** (contrato de G:
 * `GET commercial/inventory/counts/:id/items/:itemId/trail`), para incrustar en un side-peek.
 *
 * ── Las cinco preguntas (skill `diseno` §0b) ────────────────────────────────────────────────
 *  1. **Qué ve y en qué orden**: el producto y su diferencia (libro al corte → contado), luego los
 *     pasos de dónde viene, y al final la causa y qué se hace.
 *  2. **Qué no ve**: costo y valor (viven en el reporte final); nada que el servidor no midió se
 *     dibuja como dato: sale atenuado con su motivo.
 *  3. **Accesibilidad**: un clic desde la fila (detalle del folio o panel del supervisor); se lee de
 *     arriba abajo, sin pestañas; cantidades con su unidad.
 *  4. **Ligas**: cada documento de Kepler por su folio (el que se busca en Kepler).
 *  5. **¿Le toca?** Sí: es la misma pregunta («¿de dónde salió esta diferencia?») en tres pantallas;
 *     el texto es uno (`inventory-trail.logic.ts`).
 */
@Component({
  selector: 'app-inventory-trail',
  standalone: true,
  imports: [LoadStateComponent, FreshnessPillComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-load-state [loading]="cargando()" [error]="error()" [isEmpty]="false" [skeletonRows]="4"
                    errorTitle="No se pudo leer el rastro" (retry)="cargar()">
      @if (rastro(); as r) {
        @if (r.lectura.ok) { <app-freshness-pill measures="fetch" [since]="r.lectura.leido_en" label="Leído" /> }
        @if (r.item; as it) {
          <p class="tr-prod"><b>{{ it.nombre || it.sku || 'Producto sin ficha' }}</b>
            @if (it.sku) { <span class="tr-sub">SKU {{ it.sku }}</span> }</p>
          <p class="tr-dif">
            Libro al corte {{ cant(it.libro_al_corte, it.unidad) }} ·
            contado {{ it.contado == null ? 'sin contar' : cant(it.contado, it.unidad) }}
            @if (it.diferencia != null) { · <b>diferencia {{ it.diferencia > 0 ? '+' : '' }}{{ cant(it.diferencia, it.unidad) }}</b> }
          </p>
        }
        <h3 class="tr-h">De dónde viene</h3>
        <ul class="tr-pasos">
          @for (s of pasos(); track $index) { <li [class.tr-clave]="s.clave" [class.tr-nm]="s.nm">{{ s.texto }}</li> }
        </ul>
        <h3 class="tr-h">Qué se hace</h3>
        <p class="tr-todo">
          <b>Causa: {{ r.item?.causa || 'sin causa asignada' }}.</b>
          {{ r.que_se_hace?.texto || 'Todavía no se sabe: falta la causa.' }}
        </p>
      }
    </app-load-state>
  `,
  styles: [
    `
      :host { display: block; }
      .tr-prod { margin: 0 0 var(--sp-1); }
      .tr-sub { color: var(--text-muted); margin-left: var(--sp-2); font-variant-numeric: tabular-nums; }
      .tr-dif { margin: 0 0 var(--sp-4); font-variant-numeric: tabular-nums; }
      .tr-h { font-size: var(--fs-sm); font-weight: 600; margin: var(--sp-4) 0 var(--sp-2); }
      .tr-pasos { margin: 0; padding-left: var(--sp-5); display: grid; gap: var(--sp-1); }
      .tr-clave { font-weight: 600; }
      .tr-nm { color: var(--text-muted); }
      .tr-todo { margin: 0; }
    `,
  ],
})
export class InventoryTrailComponent {
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly base = `${environment.apiUrl}/commercial/inventory/counts`;

  readonly countId = input.required<string>();
  readonly itemId = input.required<string>();

  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly rastro = signal<RastroDelRenglon | null>(null);
  readonly pasos = computed(() => {
    const r = this.rastro();
    return r ? pasosDelRastro(r) : [];
  });
  readonly cant = cantidadConUnidad;

  constructor() {
    // Cada renglón nuevo se lee una vez; leer los dos inputs incondicionalmente (reactividad).
    effect(() => {
      const c = this.countId();
      const i = this.itemId();
      if (c && i) this.cargar();
    });
  }

  cargar(): void {
    const c = this.countId();
    const i = this.itemId();
    if (!c || !i) return;
    this.cargando.set(true);
    this.error.set(null);
    this.rastro.set(null);
    this.http
      .get<RastroDelRenglon>(`${this.base}/${c}/items/${i}/trail`)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          if (r.lectura.ok) this.rastro.set(r);
          else this.error.set(r.lectura.error);
          this.cargando.set(false);
        },
        error: (e: { error?: { message?: string }; message?: string }) => {
          this.error.set(e?.error?.message ?? e?.message ?? 'Error al leer el rastro');
          this.cargando.set(false);
        },
      });
  }
}
