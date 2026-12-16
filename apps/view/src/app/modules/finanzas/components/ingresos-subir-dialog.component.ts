import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { TextareaModule } from 'primeng/textarea';
import type { IncomeUploadProblem, IncomeUploadRejected, IncomeUploadResult } from '@megadulces/contracts';
import { COLUMNAS_DEL_ESTIMADO, MAX_BYTES_ESTIMADO } from '@megadulces/contracts/http/budget-income-versions';
import { inhabilesEntreSemana } from '@megadulces/contracts/finance/inhabiles-bancarios';
import { todayMx } from '../../../core/utils/mx-date';
import { exportXlsx, type XlsxCol } from '../../../shared/export/xlsx-export';
import { diasDeLaPlantilla, periodoDeLaPlantilla } from '../pages/presupuesto/ingresos-versiones';
import { motivoDeFalla } from './cancelacion-solicitud.ayudas';

/** Cuántos errores del archivo se listan; el resto se cuenta. Con más, casi siempre es la misma columna. */
const ERRORES_A_LA_VISTA = 12;

/**
 * `[PU.22]` **Elegir el Excel del estimado y guardarlo como borrador.**
 *
 * Guardar no mueve nada: el servidor revisa el archivo completo y, si algo está mal, contesta cada error con su renglón y no
 * guarda nada. Se corrige en Excel y se vuelve a elegir aquí mismo, sin cerrar.
 */
@Component({
  selector: 'app-ingresos-subir-dialog',
  standalone: true,
  imports: [FormsModule, ButtonModule, DialogModule, TextareaModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog [visible]="visible()" (visibleChange)="$event || cerrar()" [modal]="true" [draggable]="false"
              [closable]="!ocupado()" [closeOnEscape]="!ocupado()" header="Subir estimado de ingresos" [style]="{ width: '34rem' }">
      <div class="is-form">
        <div class="is-arch">
          <input #elegir type="file" accept=".xlsx" hidden aria-label="Excel del estimado" (change)="alElegir($event)" />
          <button pButton type="button" class="p-button-sm p-button-outlined" [disabled]="ocupado()" (click)="elegir.click()">
            <i class="pi pi-file-excel" aria-hidden="true"></i>&nbsp;Elegir Excel</button>
          <span class="is-nombre">{{ archivo()?.name ?? 'Ningún archivo' }}</span>
          <button pButton type="button" class="p-button-sm p-button-text" (click)="plantilla()">Descargar plantilla</button>
        </div>
        <label class="is-lab" for="is-nota">Cómo se calculó (opcional)</label>
        <textarea pTextarea id="is-nota" rows="3" maxlength="1000" [disabled]="ocupado()" [ngModel]="nota()" (ngModelChange)="nota.set($event)"></textarea>
        @if (falla(); as f) {
          <div class="is-falla" role="alert">
            <p>{{ f.message }}</p>
            @if (aLaVista().length) {
              <ul>
                @for (p of aLaVista(); track $index) { <li>@if (p.fila) { <b>Renglón {{ p.fila }}:</b>&nbsp;}{{ p.motivo }}</li> }
              </ul>
              @if (ocultos()) { <p>y {{ ocultos() }} más</p> }
            }
          </div>
        }
      </div>
      <ng-template #footer>
        <button pButton type="button" class="is-pie p-button-text p-button-secondary" [disabled]="ocupado()" (click)="cerrar()">Cancelar</button>
        <button pButton type="button" class="is-pie" [disabled]="!archivo() || ocupado()" [loading]="ocupado()" (click)="guardar()">Guardar borrador</button>
      </ng-template>
    </p-dialog>
  `,
  styles: [`
    .is-form { display: flex; flex-direction: column; gap: var(--sp-2); }
    .is-arch { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); }
    .is-nombre { flex: 1 1 10rem; font-size: var(--fs-sm); color: var(--text-muted); overflow-wrap: anywhere; }
    .is-lab { font-size: var(--fs-sm); font-weight: 600; color: var(--text-main); }
    .is-form textarea { width: 100%; }
    .is-falla { font-size: var(--fs-sm); color: var(--bad-fg); }
    .is-falla p { margin: 0; font-weight: 600; }
    .is-falla ul { margin: var(--sp-1) 0 0; padding-inline-start: var(--sp-4); max-height: 15rem; overflow: auto; }
    @media (pointer: coarse) { .is-arch button, .is-pie { min-height: var(--tap-min); } }
  `],
})
export class IngresosSubirDialogComponent {
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);

  /** Hasta qué día llega el estimado vigente: la plantilla sigue de ahí. */
  readonly hastaVigente = input<string | null>(null);
  readonly subido = output<void>();

  readonly visible = signal(false);
  readonly archivo = signal<File | null>(null);
  readonly nota = signal('');
  readonly falla = signal<IncomeUploadRejected | null>(null);
  readonly ocupado = signal(false);
  readonly aLaVista = computed<IncomeUploadProblem[]>(() => (this.falla()?.problemas ?? []).slice(0, ERRORES_A_LA_VISTA));
  readonly ocultos = computed(() => (this.falla()?.problemas?.length ?? 0) - this.aLaVista().length);

  abrir(): void { this.archivo.set(null); this.nota.set(''); this.falla.set(null); this.visible.set(true); }
  cerrar(): void { if (!this.ocupado()) this.visible.set(false); }

  alElegir(ev: Event): void {
    const inp = ev.target as HTMLInputElement;
    const f = inp.files?.[0] ?? null;
    inp.value = ''; // permite volver a elegir el mismo archivo ya corregido
    if (!f) return;
    const grande = f.size > MAX_BYTES_ESTIMADO;
    this.falla.set(grande ? { message: 'El archivo pesa más de 1.4 MB. Sube un Excel con sólo la hoja del estimado.' } : null);
    this.archivo.set(grande ? null : f);
  }

  async guardar(): Promise<void> {
    const f = this.archivo();
    if (!f || this.ocupado()) return;
    this.ocupado.set(true);
    this.falla.set(null);
    let file_base64: string;
    try { file_base64 = await enBase64(f); } catch {
      this.ocupado.set(false);
      this.falla.set({ message: 'No se pudo leer el archivo. Ciérralo en Excel y vuelve a elegirlo.' });
      return;
    }
    this.http.post<IncomeUploadResult>('/api/finance/budget/income-forecast/drafts', { file_base64, file_name: f.name, note: this.nota().trim() || undefined })
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: () => { this.ocupado.set(false); this.visible.set(false); this.subido.emit(); },
        error: (e) => {
          this.ocupado.set(false);
          const problemas = (e?.error as IncomeUploadRejected | undefined)?.problemas;
          this.falla.set({ message: motivoDeFalla(e, 'subir el estimado'), problemas: Array.isArray(problemas) ? problemas : undefined });
        },
      });
  }

  /** La plantilla sigue donde acaba el estimado vigente, con los inhábiles del banco ya marcados. */
  async plantilla(): Promise<void> {
    const { desde, hasta } = periodoDeLaPlantilla(this.hastaVigente(), todayMx());
    const rows = diasDeLaPlantilla(desde, hasta, inhabilesEntreSemana(desde, hasta).map((x) => x.fecha));
    type F = (typeof rows)[number];
    const C = COLUMNAS_DEL_ESTIMADO;
    const monto = (header: string): XlsxCol<F> => ({ header, get: () => null, type: 'money', total: true, width: 18 });
    await exportXlsx(`estimado_ingresos_${desde}_a_${hasta}.xlsx`, [{
      name: 'Para subir', title: 'Estimado de ingresos', rows,
      subtitle: 'Pesos, con impuestos. Tope = la parte baja del rango, nunca mayor que lo estimado. Si un día no entra nada, escribe 0.',
      cols: [
        { header: C.fecha, get: (r: F) => r.fecha, type: 'date', width: 13 }, { header: 'Día', get: (r: F) => r.dia, width: 12 },
        monto(C.bancos), monto(C.caja_general), monto(C.tope_bancos), monto(C.tope_caja_general),
        { header: C.inhabil, get: (r: F) => r.inhabil, width: 10 },
      ],
    }]);
  }
}

/** El contenido del archivo en base64, sin el encabezado `data:`. */
function enBase64(f: File): Promise<string> {
  return new Promise((ok, mal) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = () => mal(r.error);
    r.readAsDataURL(f);
  });
}
