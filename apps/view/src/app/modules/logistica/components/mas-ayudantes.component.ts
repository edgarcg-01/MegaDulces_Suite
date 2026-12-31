import {
  afterNextRender, ChangeDetectionStrategy, Component, computed, ElementRef, inject, Injector, input, output, viewChild, viewChildren,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { Select, SelectModule } from 'primeng/select';
import { EXTRAS_DE_MAS, EXTRAS_SIN_AYUDANTES_1_Y_2, MAX_AYUDANTES_EXTRA } from '@megadulces/contracts';
import {
  conAyudanteEn, conLugarNuevo, opcionesDelLugar, personasEnLugares, puedeAgregarAyudante, sinLugar,
  type LugarDeAyudante, type OpcionDeAyudante,
} from './mas-ayudantes.logic';

/**
 * `[EMB.MAS-AYUDANTES]` «Más ayudantes»: del ayudante 3 al 6, en orden, para el viaje que llevó más gente.
 * Cada uno cobra igual que Ayudante 1 y 2 (lo calcula la API al cerrar el viaje).
 *
 * La pieza no guarda nada: recibe los lugares y avisa cada cambio con `lugaresChange`; la pantalla manda los
 * ids en `extra_helper_ids`. Sólo se abre un lugar con los ayudantes 1 y 2 capturados (la API exige lo
 * mismo); sin ellos y sin extras, la pieza no se pinta. Un lugar abierto sin persona no se manda, y se llena antes
 * de abrir otro. Quien ya ocupa un lugar sale siempre en su lista, aunque la pantalla no lo ofrezca. La misma pieza
 * sirve en Pagos de viaje (Cerrar viajes) y en Embarques (completar la guía), para que el acto viva en un solo lugar.
 */
@Component({
  selector: 'app-mas-ayudantes',
  standalone: true,
  imports: [FormsModule, ButtonModule, SelectModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (visible()) {
      <div class="ma" role="group" aria-label="Más ayudantes">
        @for (lugar of lugares(); track $index; let i = $index) {
          <label class="ma-label" [id]="idRotulo(i)" [for]="idLista(i)">Ayudante {{ i + 3 }}</label>
          <div class="ma-fila">
            <p-select [inputId]="idLista(i)" [ariaLabelledBy]="idRotulo(i)" [options]="opcionesDe(i)" optionLabel="label" optionValue="value" [filter]="true"
                      [ngModel]="lugar" [ngModelOptions]="{ standalone: true }" (ngModelChange)="elegir(i, $event)" placeholder="Elige al ayudante" appendTo="body" class="ma-select">
              <ng-template #footer>
                @if (conAlta()) {
                  <div class="ma-alta-pie">
                    <button pButton type="button" size="small" [text]="true" (click)="alta.emit(i)"><span class="p-button-icon p-button-icon-left pi pi-user-plus" aria-hidden="true"></span><span class="p-button-label">Nuevo ayudante</span></button>
                  </div>
                }
              </ng-template>
            </p-select>
            <button pButton type="button" size="small" [text]="true" severity="secondary" (click)="quitar(i)"
                    [attr.aria-label]="'Quitar al ayudante ' + (i + 3)" title="Quitar"><span class="p-button-icon pi pi-times" aria-hidden="true"></span></button>
          </div>
        }
        <div class="ma-pie">
          <button #botonAgregar pButton type="button" size="small" [text]="true" [disabled]="!puedeAgregar()" (click)="agregar()"><span class="p-button-icon p-button-icon-left pi pi-plus" aria-hidden="true"></span><span class="p-button-label">Agregar otro ayudante</span></button>
          @if (aviso(); as a) { <span class="ma-nota" role="note">{{ a }}</span> }
        </div>
      </div>
    }
  `,
  styles: [`
    :host { display: block; }
    .ma { display: flex; flex-direction: column; gap: var(--sp-1); }
    .ma-label { font-size: var(--fs-sm); font-weight: var(--fw-medium); margin-top: var(--sp-2); }
    .ma-fila { display: flex; align-items: center; gap: var(--sp-1); }
    .ma-select { flex: 1 1 auto; min-width: 0; }
    .ma-pie { display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-2); }
    .ma-nota { font-size: var(--fs-sm); color: var(--text-muted); }
    .ma-alta-pie { padding: var(--sp-1) var(--sp-2); border-top: 1px solid var(--border-color); }
  `],
})
export class MasAyudantesComponent {
  /** Los lugares del ayudante 3 en adelante, en orden; `null` = renglón abierto sin persona. */
  readonly lugares = input<readonly LugarDeAyudante[]>([]);
  /** El padrón de ayudantes en forma de opción. */
  readonly opciones = input<readonly OpcionDeAyudante[]>([]);
  /**
   * Todo el padrón que la pantalla conoce, aunque no lo ofrezca en estos lugares (otro papel, el chofer): sólo para
   * nombrar a quien ya ocupa un lugar sin estar entre las `opciones`. Sin su nombre sale «Persona fuera del padrón activo».
   */
  readonly padron = input<readonly OpcionDeAyudante[]>([]);
  /** Los que ya van en el viaje (chofer, ayudantes 1 y 2): no se ofrecen en estos lugares. */
  readonly ocupados = input<readonly (string | null | undefined)[]>([]);
  /** Con los ayudantes 1 y 2 capturados: sin ellos no se abre otro lugar. */
  readonly conAyudantes1y2 = input(false);
  /** Muestra «Nuevo ayudante» al pie de cada lista (alta rápida para ese lugar). */
  readonly conAlta = input(false);
  /** Prefijo de los ids, para que dos piezas en la misma página no choquen. */
  readonly prefijo = input('ma');

  readonly lugaresChange = output<LugarDeAyudante[]>();
  /** Pide la alta rápida para el lugar `i` (sólo con `conAlta`). */
  readonly alta = output<number>();

  private readonly injector = inject(Injector);
  /** Las listas de los lugares, en orden: el foco va a la del lugar que se acaba de abrir. */
  private readonly listas = viewChildren(Select);
  private readonly botonAgregar = viewChild<ElementRef<HTMLButtonElement>>('botonAgregar');

  /** Sin los ayudantes 1 y 2 y sin extras no se pinta nada: el viaje común (hasta dos ayudantes) no ve más. */
  readonly visible = computed(() => this.conAyudantes1y2() || this.lugares().length > 0);
  readonly puedeAgregar = computed(() => puedeAgregarAyudante(this.lugares(), this.conAyudantes1y2()));
  readonly aviso = computed(() => {
    // El tope cuenta personas, no renglones: un lugar abierto sin persona no ocupa a nadie.
    if (personasEnLugares(this.lugares()) >= MAX_AYUDANTES_EXTRA) return EXTRAS_DE_MAS;
    // Con alguien elegido, la pantalla ya lo dice en sus errores, junto a «Guardar»: aquí no se repite.
    if (!this.conAyudantes1y2() && !this.lugares().some((l) => !!l)) return EXTRAS_SIN_AYUDANTES_1_Y_2;
    return null;
  });

  /** El id de la lista del lugar `i` y el de su rótulo, que le da su nombre («Ayudante 3») al lector de pantalla. */
  idLista(i: number): string {
    return `${this.prefijo()}-${i}`;
  }
  idRotulo(i: number): string {
    return `${this.prefijo()}-${i}-rotulo`;
  }

  opcionesDe(i: number): OpcionDeAyudante[] {
    return opcionesDelLugar(this.opciones(), this.lugares(), i, this.ocupados(), this.padron());
  }

  agregar(): void {
    if (!this.puedeAgregar()) return;
    const nuevo = this.lugares().length;
    this.lugaresChange.emit(conLugarNuevo(this.lugares()));
    // Lo siguiente es elegir a la persona: el foco va a la lista del lugar nuevo.
    this.despuesDePintar(() => this.listas()[nuevo]?.focus());
  }

  elegir(i: number, id: string | null): void {
    this.lugaresChange.emit(conAyudanteEn(this.lugares(), i, id));
  }

  quitar(i: number): void {
    this.lugaresChange.emit(sinLugar(this.lugares(), i));
    // Con `track $index` este botón pasa a ser el «Quitar» de la persona de abajo: el foco no se queda ahí (otro
    // Enter quitaría a alguien más) ni cae fuera de la pieza. Va a «Agregar otro ayudante» y, si está apagado, a la
    // lista del renglón que quedó en su lugar (Enter ahí abre la lista, no quita a nadie).
    this.despuesDePintar(() => {
      const agregar = this.botonAgregar()?.nativeElement;
      if (agregar && !agregar.disabled) {
        agregar.focus();
        return;
      }
      const listas = this.listas();
      listas[Math.min(i, listas.length - 1)]?.focus();
    });
  }

  /** Corre después de que la pantalla pinte la lista nueva (la pieza no la guarda: la recibe de vuelta). */
  private despuesDePintar(accion: () => void): void {
    afterNextRender(accion, { injector: this.injector });
  }
}
