import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/**
 * `[CAU.8.6]` Quién escribió un documento en Kepler, con la misma marca en todos los módulos de Crédito y cobranza
 * (Edgar, 2026-12-24: «respetar cada módulo pero llevando un control y siempre dejando claro lo que se escribió por
 * Kepler»). Una sola pieza para Cobros de clientes, Por autorizar, Cartera y Depósitos (ley 9).
 *
 * La diferencia nunca depende sólo del color: cada marca lo dice con palabras, la de captura a mano lleva borde
 * punteado y cada una su icono. «A mano» y no «Crédito»: Kepler no dice quién capturó, y no se inventa.
 */
export type QuienEnKepler = 'suite' | 'mano' | 'falta' | 'no_va';

export const TEXTO_MARCA_KEPLER: Readonly<Record<QuienEnKepler, string>> = Object.freeze({
  suite: 'En Kepler · lo escribió la Suite',
  mano: 'En Kepler · capturado a mano',
  falta: 'Falta en Kepler',
  no_va: 'No va a Kepler',
});

const ICONO: Readonly<Record<QuienEnKepler, string>> = Object.freeze({
  suite: 'pi-check-square',
  mano: 'pi-user',
  falta: 'pi-exclamation-circle',
  no_va: 'pi-minus-circle',
});

@Component({
  selector: 'app-marca-kepler',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span class="mk" [attr.data-quien]="quien()">
      <i [class]="'pi ' + icono()" aria-hidden="true"></i>
      <span>{{ texto() }}</span>
      @if (folio()) { <span class="mk-folio">{{ folio() }}</span> }
    </span>
  `,
  styles: [`
    :host { display: inline-block; max-width: 100%; }
    .mk {
      display: inline-flex; align-items: center; gap: var(--sp-1); max-width: 100%;
      padding: calc(var(--sp-1) / 2) var(--sp-2); border: 1px solid var(--border-color); border-radius: var(--r-sm);
      font-size: var(--fs-xs); font-weight: var(--fw-bold); line-height: 1.3; color: var(--text-main);
      /* [CAU.8.6] Baja de renglon si no cabe: con nowrap, a 390 px se cortaban las 19 marcas y el folio no se veia
         (medido en prod el 2026-12-30). En escritorio sigue en una sola linea. */
      flex-wrap: wrap;
    }
    .mk .pi { font-size: var(--fs-xs); }
    .mk-folio { font-variant-numeric: tabular-nums; font-weight: var(--fw-medium); white-space: nowrap; }
    .mk[data-quien='mano'] { border-style: dashed; }
    .mk[data-quien='falta'] { color: var(--bad-soft-fg); background: var(--bad-soft-bg); border-color: currentColor; }
    .mk[data-quien='no_va'] { color: var(--text-muted); font-weight: var(--fw-medium); }
  `],
})
export class MarcaKeplerComponent {
  readonly quien = input.required<QuienEnKepler>();
  /** El folio del documento en Kepler, si lo hay. */
  readonly folio = input<string | null>(null);

  readonly texto = computed(() => TEXTO_MARCA_KEPLER[this.quien()]);
  readonly icono = computed(() => ICONO[this.quien()]);
}
