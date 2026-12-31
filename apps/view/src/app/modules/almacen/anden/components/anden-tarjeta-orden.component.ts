import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import type { OcParaRecibir } from '@megadulces/contracts';
import { datoDeLaOrden, desdeCuando, motivoEnPalabras, porQueSalio, proveedorCorto, queSigue, quienSigue, type AlAbrir } from '../ordenes-del-control';
import { ESTILOS_DE_RECIBIR } from '../estilos-de-recibir';

/**
 * `[PQ.112.23]` Una orden que espera algo (DR46): de quién es, qué pasó, desde cuándo, a quién le toca y su botón. La misma en el
 * equipo de mano y en la PC; en la PC el botón va a la derecha.
 */
@Component({
  selector: 'app-anden-tarjeta-orden',
  standalone: true,
  imports: [ButtonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <article class="tj" [class.tj-pc]="ancha()" [attr.data-folio]="o().folio" [attr.aria-label]="nombre() + ', OC ' + o().folio">
      <div class="tj-a">
        <span><b>{{ nombre() }}</b>&ngsp;<span class="tj-oc">OC {{ o().folio }}</span></span>
        @if (dato(); as d) { <span class="tj-d">{{ d }}</span> }
      </div>
      <div class="tj-m">
        @if (motivo(); as m) { <p [class.tj-mal]="o().estado === 'detenida'">@if (o().estado === 'detenida') { <i class="pi pi-exclamation-circle" aria-hidden="true"></i> }{{ m }}</p> }
        @if (sinGuardar()) { <p><b>Tiene productos sin guardar en este equipo.</b></p> }
        @if (salio(); as s) { <p><i class="pi pi-search" aria-hidden="true"></i> {{ s.antes }}<b>{{ s.documento }}</b>{{ s.despues }}</p> }
      </div>
      <div class="tj-s">
        @if (desde(); as d) { <span [class.tj-vieja]="d.vieja">@if (d.vieja) { <i class="pi pi-clock" aria-hidden="true"></i> }{{ d.texto }}</span> }
        @if (quien(); as q) { <b>{{ q }}</b> }
      </div>
      <button pButton type="button" class="rc-bt tj-b" severity="secondary" [outlined]="true" (click)="abrir.emit(sigue().va)">{{ sigue().boton }}</button>
    </article>
  `,
  styles: [ESTILOS_DE_RECIBIR, `
    :host { display: block; }
    .tj {
      display: grid; grid-template-columns: 1fr auto; gap: var(--sp-1) var(--sp-3); align-items: center; padding: var(--sp-2) var(--sp-3); font-size: var(--fs-body); line-height: 1.35;
      background: var(--card-bg); border: 1px solid var(--border-color); border-radius: var(--r-md);
    }
    .tj-a { grid-column: 1 / -1; display: flex; justify-content: space-between; align-items: baseline; gap: var(--sp-3); overflow-wrap: anywhere; }
    .tj-oc { font-size: var(--fs-sm); color: var(--text-muted); white-space: nowrap; }
    .tj-d { flex: none; font-weight: var(--fw-bold); font-variant-numeric: tabular-nums; }
    .tj-m { grid-column: 1 / -1; font-size: var(--fs-sm); }
    .tj-m p { margin: 0; }
    .tj-m .pi, .tj-s .pi { margin-right: var(--sp-1); font-size: var(--fs-xs); }
    .tj-mal { color: var(--bad-soft-fg); font-weight: var(--fw-bold); }
    .tj-s { display: flex; flex-direction: column; font-size: var(--fs-sm); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .tj-s b, .tj-vieja { color: var(--text-main); font-weight: var(--fw-bold); }
    .tj-pc .tj-a, .tj-pc .tj-m, .tj-pc .tj-s { grid-column: 1; }
    .tj-pc .tj-a { justify-content: flex-start; }
    .tj-pc .tj-d { font-weight: var(--fw-regular); color: var(--text-muted); }
    .tj-pc .tj-s { flex-direction: row; flex-wrap: wrap; gap: 0 var(--sp-3); }
    .tj-pc .tj-b { grid-column: 2; grid-row: 1 / 4; }
  `],
})
export class AndenTarjetaOrdenComponent {
  readonly o = input.required<OcParaRecibir>();
  readonly sinGuardar = input(false);
  /** En la PC: el botón a la derecha. */
  readonly ancha = input(false);
  readonly abrir = output<AlAbrir>();

  readonly nombre = computed(() => proveedorCorto(this.o().proveedor_nombre));
  readonly dato = computed(() => datoDeLaOrden(this.o()));
  readonly motivo = computed(() => motivoEnPalabras(this.o()));
  readonly desde = computed(() => desdeCuando(this.o()));
  readonly quien = computed(() => quienSigue(this.o().le_toca, this.o().avisada));
  readonly salio = computed(() => porQueSalio(this.o()));
  readonly sigue = computed(() => queSigue(this.o(), this.sinGuardar()));
}
