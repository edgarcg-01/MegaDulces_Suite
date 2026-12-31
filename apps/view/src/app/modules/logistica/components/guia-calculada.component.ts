import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  AYUDANTES_EXTRA_GUIA, AyudanteExtraGuia, COMIDAS_VIATICO, ComidaViatico, ETIQUETA_COMIDA, PersonaGuia, TarifasViatico,
  ViaticoPersona, ViaticosDeLaGuia,
} from '@megadulces/contracts';

export interface ComisionesDeLaGuia {
  driver_commission: number;
  helper1_commission: number;
  helper2_commission: number;
}

export interface PersonaDeLaGuia {
  /** Su llave en la guía; `[EMB.MAS-AYUDANTES]` del ayudante 3 al 6, `helper3`…`helper6`. */
  key: PersonaGuia | AyudanteExtraGuia;
  /** «Chofer», «Ayudante 1»… */
  rol: string;
  /** El nombre de quien va, si ya se eligió. */
  nombre: string | null;
}

const LLAVE_COMISION: Record<PersonaGuia, keyof ComisionesDeLaGuia> = {
  driver: 'driver_commission', helper1: 'helper1_commission', helper2: 'helper2_commission',
};

const esAyudanteExtra = (k: PersonaDeLaGuia['key']): k is AyudanteExtraGuia =>
  (AYUDANTES_EXTRA_GUIA as readonly string[]).includes(k);

/**
 * EMB.19 — Comisión y viáticos de la guía, CALCULADOS y de sólo lectura: una fila por persona
 * que va. No hay nada que teclear aquí — la comisión sale de la tarifa de la ruta y los viáticos
 * del horario (regla de la beta). Mientras falte algo para calcular, se pinta «—», nunca un $0
 * que parezca un monto real: lo que falta lo dice la lista de faltantes de quien lo usa.
 *
 * `[EMB.MAS-AYUDANTES]` Los ayudantes del 3 al 6 van en su propia fila, igual que el 1 y el 2: su comisión
 * llega en `comisionesExtra` y su viático en `viaticos.helper3`…`helper6`.
 */
@Component({
  selector: 'app-guia-calculada',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let v = viaticos();
    @let tc = totalComision();
    <div class="gc dt-scope">
      <table class="gc-table dt-stack">
        <caption class="sr-only">Comisión y viáticos calculados por persona</caption>
        <thead>
          <tr>
            <th scope="col">Persona</th>
            <th scope="col" class="num">Comisión</th>
            @for (m of comidas; track m) {
              <th scope="col" class="gc-c">{{ etiqueta(m) }}@if (tarifa(m) > 0) {<span class="gc-rate">{{ tarifa(m) | currency:'MXN':'symbol-narrow':'1.2-2' }}</span>}</th>
            }
            <th scope="col" class="num">Viáticos</th>
          </tr>
        </thead>
        <tbody>
          @for (p of personas(); track p.key) {
            @let c = comisionDe(p);
            @let vp = viaticoDe(p);
            <tr>
              <th scope="row" role="rowheader" data-label="Persona" class="dt-id">
                {{ p.rol }} @if (p.nombre) {<span class="gc-sub">{{ p.nombre }}</span>}
              </th>
              <td data-label="Comisión" role="cell" class="num dt-num">{{ c !== null ? (c | currency:'MXN':'symbol-narrow':'1.2-2') : '—' }}</td>
              @for (m of comidas; track m) {
                <td [attr.data-label]="etiqueta(m)" role="cell" class="gc-c">
                  @if (!vp) { — }
                  @else if (vp[m]) { <i class="pi pi-check" aria-hidden="true"></i><span class="sr-only">Sí</span> }
                  @else { <span aria-hidden="true">—</span><span class="sr-only">No</span> }
                </td>
              }
              <td data-label="Viáticos" role="cell" class="num dt-num">{{ vp ? (vp.subtotal | currency:'MXN':'symbol-narrow':'1.2-2') : '—' }}</td>
            </tr>
          }
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">Total</th>
            <td class="num">{{ tc !== null ? (tc | currency:'MXN':'symbol-narrow':'1.2-2') : '—' }}</td>
            <td [attr.colspan]="comidas.length"></td>
            <td class="num">{{ v ? (v.total | currency:'MXN':'symbol-narrow':'1.2-2') : '—' }}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  `,
  styles: [`
    :host { display: block; }
    .gc { overflow-x: auto; border-radius: var(--r-sm); background: var(--c-surface-2); }
    .gc-table { width: 100%; border-collapse: collapse; font-size: var(--fs-sm); }
    .gc-table th, .gc-table td { padding: .4rem .6rem; text-align: left; }
    .gc-table thead th { font-size: var(--fs-micro); font-weight: var(--fw-medium); text-transform: uppercase; letter-spacing: .04em; color: var(--c-text-2); border-bottom: 1px solid var(--c-divider); }
    .gc-table tbody th { font-weight: var(--fw-medium); }
    .gc-table td { border-bottom: 1px solid var(--c-divider); color: var(--c-text-1); }
    .gc-table .num { text-align: right; font-family: var(--font-mono); font-variant-numeric: tabular-nums; white-space: nowrap; }
    .gc-table .gc-c { text-align: center; }
    .gc-table tfoot th, .gc-table tfoot td { font-weight: var(--fw-bold); border-bottom: 0; }
    .gc-rate { display: block; font-family: var(--font-mono); text-transform: none; letter-spacing: 0; }
    .gc-sub { display: block; font-size: var(--fs-xs); font-weight: var(--fw-regular); color: var(--c-text-2); }
  `],
})
export class GuiaCalculadaComponent {
  /** Quién va, en orden. Las que no van no se pintan. */
  readonly personas = input.required<PersonaDeLaGuia[]>();
  /** null = falta algo para calcular la comisión. */
  readonly comisiones = input<ComisionesDeLaGuia | null>(null);
  /**
   * `[EMB.MAS-AYUDANTES]` La comisión de cada ayudante del 3 en adelante, en el orden de `personas`.
   * null = no se puede calcular (su fila dice «—»).
   */
  readonly comisionesExtra = input<readonly number[] | null>(null);
  /** null = falta algo para calcular los viáticos. */
  readonly viaticos = input<ViaticosDeLaGuia | null>(null);
  readonly tarifas = input<TarifasViatico | null>(null);

  readonly comidas = COMIDAS_VIATICO;

  /** La suma de la comisión de quien va. null si alguna falta: un total a medias no se pinta como total. */
  readonly totalComision = computed((): number | null => {
    if (!this.comisiones()) return null;
    const cs = this.personas().map((p) => this.comisionDe(p));
    if (cs.some((c) => c === null)) return null;
    return cs.reduce<number>((t, c) => t + Math.round((c ?? 0) * 100), 0) / 100;
  });

  etiqueta(m: ComidaViatico): string { return ETIQUETA_COMIDA[m]; }

  /** La comisión de quien va. null = todavía no se puede calcular: se pinta «—», nunca $0. */
  comisionDe(p: PersonaDeLaGuia): number | null {
    const k = this.comisiones();
    if (!k) return null;
    if (esAyudanteExtra(p.key)) return this.comisionesExtra()?.[AYUDANTES_EXTRA_GUIA.indexOf(p.key)] ?? null;
    return k[LLAVE_COMISION[p.key]];
  }

  /** Las comidas y el viático de quien va. null = falta algo para calcularlos. */
  viaticoDe(p: PersonaDeLaGuia): ViaticoPersona | null {
    return this.viaticos()?.[p.key] ?? null;
  }

  /** La tarifa de la comida; 0 = no configurada (si toca, lo dice la lista de faltantes, no el encabezado). */
  tarifa(m: ComidaViatico): number { return this.tarifas()?.[m] ?? 0; }
}
