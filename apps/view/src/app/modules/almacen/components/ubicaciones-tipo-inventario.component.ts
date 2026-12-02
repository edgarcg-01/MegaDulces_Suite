import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { INVENTORY_CLASSES, inventoryClassLabel, type InventoryClass, type LocationZone, type WarehouseLocationRow } from '@megadulces/contracts';
import { AlmacenUbicacionesCatalogoService } from '../almacen-ubicaciones-catalogo.service';
import { cuantasCambian, cuerpoDelCambio, opcionesDeDonde, quePasa, resumenDelRack, type Donde } from './ubicaciones-tipo-inventario.logica';

/**
 * `[ICR.Z0.2]` + `[ICR.Z1.7]` — **Qué es este rack para el inventario**, dentro del panel del rack
 * del mapa (`/almacen/ubicaciones`).
 *
 * Para quién: el capitán o el encargado que prepara el mapa antes del conteo total. La pregunta que
 * contesta, en una frase: «¿lo que se cuente en este rack entra al inventario normal?».
 *
 * Qué ve, en orden: (1) el tipo actual en palabras y qué le pasa a lo que se cuente ahí; (2) si tiene
 * permiso, «Cambiar a» + «Dónde» (todo el rack por omisión, un nivel, o todo el pasillo) y un botón
 * que dice cuántas ubicaciones cambia. No se guarda al elegir: el cambio decide qué entra al ajuste,
 * así que se confirma con el botón.
 *
 * Lo que no ve: el uso para surtir (`tipo`), que ya dice cada nivel arriba; quién lo cambió (queda en
 * la base para el capitán y el cierre, `inventory_class_set_by/at`).
 */
@Component({
  selector: 'app-ubicaciones-tipo-inventario',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, ButtonModule, SelectModule],
  template: `
    <section class="ti" [attr.aria-labelledby]="idH">
      <h4 class="ti-h" [id]="idH">Para el inventario</h4>
      @switch (resumen().estado) {
        @case ('sin_dato') {
          <p class="ti-sub" role="status">Sin dato todavía: falta actualizar el sistema para guardar el tipo de cada rack.</p>
        }
        @case ('vacio') {
          <p class="ti-sub">Este rack no tiene niveles vivos.</p>
        }
        @case ('uno') {
          <p class="ti-actual">{{ texto() }}</p>
          <p class="ti-sub">{{ quePasaActual() }}</p>
        }
        @case ('mixto') {
          <p class="ti-actual">{{ texto() }}</p>
          <ul class="ti-niveles">
            @for (p of partes(); track p.code) {
              <li><span class="ti-code">{{ p.code }}</span> {{ p.texto }}</li>
            }
          </ul>
        }
      }

      @if (puedeGestionar() && (resumen().estado === 'uno' || resumen().estado === 'mixto')) {
        <form class="ti-form" (ngSubmit)="guardar()" [attr.aria-labelledby]="idH">
          <label class="ti-field" [for]="idClase">Cambiar a</label>
          <p-select [inputId]="idClase" name="clase" [options]="clases" optionLabel="label" optionValue="key"
                    [ngModel]="clase()" (onChange)="elegirClase($event.value)" appendTo="body" placeholder="Elige qué es" />
          <label class="ti-field" [for]="idDonde">Dónde</label>
          <p-select [inputId]="idDonde" name="donde" [options]="opciones()" optionLabel="label" optionValue="value"
                    [ngModel]="donde()" (onChange)="elegirDonde($event.value)" appendTo="body" />
          @if (clase(); as c) { <p class="ti-sub" [id]="idAyuda">{{ quePasaDe(c) }}</p> }
          <button pButton type="submit" class="p-button-sm" [disabled]="!clase() || cambian() === 0 || guardando()" [loading]="guardando()" [attr.aria-describedby]="clase() ? idAyuda : null">
            <span class="p-button-label">{{ textoBoton() }}</span>
          </button>
          <p class="ti-sub" [class.ti-bad]="!!error()" aria-live="polite">{{ error() ?? hecho() ?? '' }}</p>
        </form>
      }
    </section>
  `,
  styles: [`
    :host { display: block; }
    .ti { display: flex; flex-direction: column; gap: var(--sp-2); }
    .ti-h { font-size: var(--fs-xs); font-weight: 700; margin: 0; color: var(--text-muted); }
    .ti-actual { font-size: var(--fs-sm); font-weight: 700; margin: 0; color: var(--text-main); }
    .ti-sub { font-size: var(--fs-xs); color: var(--text-muted); margin: 0; }
    .ti-sub.ti-bad { color: var(--bad-fg); }
    .ti-niveles { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-1); font-size: var(--fs-xs); color: var(--text-main); }
    .ti-code { font-family: var(--font-mono); font-variant-numeric: tabular-nums; color: var(--text-muted); }
    .ti-form { display: flex; flex-direction: column; gap: var(--sp-1); margin-top: var(--sp-1); }
    .ti-field { font-size: var(--fs-xs); color: var(--text-muted); margin-top: var(--sp-1); }
    .ti-form button { align-self: flex-start; margin-top: var(--sp-2); }
  `],
})
export class UbicacionesTipoInventarioComponent {
  private readonly api = inject(AlmacenUbicacionesCatalogoService);
  private readonly destroyRef = inject(DestroyRef);

  readonly warehouseId = input.required<string>();
  readonly zona = input.required<LocationZone>();
  readonly pasillo = input.required<string>();
  readonly rack = input.required<number>();
  /** Los niveles del rack (de la lista del mapa, con `inventory_class`). */
  readonly niveles = input.required<WarehouseLocationRow[]>();
  /** Las ubicaciones del almacén (para «todo el pasillo»). */
  readonly ubicaciones = input.required<WarehouseLocationRow[]>();
  readonly puedeGestionar = input<boolean>(false);
  /** Se guardó: el mapa vuelve a leer. */
  readonly cambio = output<void>();

  private static n = 0;
  private readonly uid = ++UbicacionesTipoInventarioComponent.n;
  readonly idH = `ti-h-${this.uid}`;
  readonly idClase = `ti-clase-${this.uid}`;
  readonly idDonde = `ti-donde-${this.uid}`;
  readonly idAyuda = `ti-ayuda-${this.uid}`;

  readonly clases = [...INVENTORY_CLASSES];
  readonly clase = signal<InventoryClass | null>(null);
  readonly donde = signal<Donde>('rack');
  readonly guardando = signal(false);
  readonly error = signal<string | null>(null);
  readonly hecho = signal<string | null>(null);

  readonly resumen = computed(() => resumenDelRack(this.niveles()));
  readonly texto = computed(() => {
    const r = this.resumen();
    return r.estado === 'uno' || r.estado === 'mixto' ? r.texto : '';
  });
  readonly quePasaActual = computed(() => {
    const r = this.resumen();
    return r.estado === 'uno' ? r.que_pasa : '';
  });
  readonly partes = computed(() => {
    const r = this.resumen();
    return r.estado === 'mixto' ? r.partes : [];
  });
  readonly opciones = computed(() => opcionesDeDonde(this.zona(), this.pasillo(), this.rack(), this.niveles(), this.ubicaciones()));
  readonly cambian = computed(() => {
    const c = this.clase();
    return c ? cuantasCambian(c, this.donde(), this.niveles(), this.ubicaciones(), this.zona(), this.pasillo()) : 0;
  });
  readonly textoBoton = computed(() => {
    const c = this.clase();
    const n = this.cambian();
    if (!c) return 'Guardar';
    if (n === 0) return `Ya es ${inventoryClassLabel(c)}`;
    return `Guardar (${n} ${n === 1 ? 'ubicación' : 'ubicaciones'})`;
  });

  constructor() {
    // Al cambiar de rack, el formulario arranca en lo que el rack ya es y en «todo el rack».
    effect(() => {
      const r = this.resumen();
      this.rack();
      this.pasillo();
      this.clase.set(r.estado === 'uno' ? r.clase : null);
      this.donde.set('rack');
      this.error.set(null);
    });
  }

  quePasaDe(c: InventoryClass): string { return quePasa(c); }
  elegirClase(c: InventoryClass | null): void { this.clase.set(c); this.hecho.set(null); this.error.set(null); }
  elegirDonde(d: Donde): void { this.donde.set(d); this.hecho.set(null); this.error.set(null); }

  guardar(): void {
    const c = this.clase();
    if (!c || this.guardando() || this.cambian() === 0) return;
    // Idempotencia visual: el botón se apaga en el mismo clic, antes de la respuesta.
    this.guardando.set(true);
    this.error.set(null);
    const body = cuerpoDelCambio(this.warehouseId(), c, this.donde(), this.zona(), this.pasillo(), this.rack(), this.ubicaciones());
    this.api.setInventoryClass(body).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.guardando.set(false);
        this.hecho.set(`Listo: ${r.cambiadas} ${r.cambiadas === 1 ? 'ubicación quedó' : 'ubicaciones quedaron'} como ${inventoryClassLabel(r.inventory_class)}.`);
        this.cambio.emit();
      },
      error: (e: HttpErrorResponse) => {
        this.guardando.set(false);
        const m = e.error?.message;
        this.error.set(typeof m === 'string' ? `No se guardó: ${m}` : 'No se guardó el tipo. Intenta de nuevo.');
      },
    });
  }
}
