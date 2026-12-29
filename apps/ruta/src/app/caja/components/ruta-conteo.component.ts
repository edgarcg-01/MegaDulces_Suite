import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, model, signal } from '@angular/core';
import { BILLETES_MXN, MONEDAS_MXN, totalDenominaciones } from '@megadulces/contracts';
import { pesos, type Piezas } from '@megadulces/ui-web/caja';
import { TecladoNumComponent } from './teclado-num.component';

type Denominacion = (typeof BILLETES_MXN)[number] | (typeof MONEDAS_MXN)[number];

/** Contar dinero pieza por pieza: con «−» y «+», o tocando el número para escribirlo. Lo usa el corte. */
@Component({
  selector: 'app-ruta-conteo',
  standalone: true,
  imports: [TecladoNumComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="cr-cuerpo">
      <ng-content />
      <ul class="cr-lista">
        @for (d of denominaciones; track d.key) {
          <li class="cr-denom" [attr.data-d]="d.key">
            <span class="cr-denom-n">{{ nombre(d) }}</span>
            <button type="button" class="cr-paso" [disabled]="!n(d.key)" [attr.aria-label]="'Quitar uno de ' + cual(d)" (click)="poner(d.key, n(d.key) - 1)"><i class="pi pi-minus" aria-hidden="true"></i></button>
            <button type="button" class="cr-paso cr-denom-c" [attr.aria-pressed]="sel()?.key === d.key" [attr.aria-label]="n(d.key) + ' de ' + cual(d) + '. Escribir cuántas'" (click)="escribir(d)">{{ n(d.key) }}</button>
            <button type="button" class="cr-paso" [attr.aria-label]="'Agregar uno de ' + cual(d)" (click)="poner(d.key, n(d.key) + 1)"><i class="pi pi-plus" aria-hidden="true"></i></button>
          </li>
        }
      </ul>
    </div>
    @if (sel(); as d) {
      <div class="cr-pie">
        <div class="cr-entre"><span><b>{{ nombre(d) }}, ¿cuántas piezas?</b><small>Llevas {{ total() }} contados</small></span><output class="cr-total" aria-live="polite">{{ n(d.key) }}</output></div>
        <app-teclado-num [valor]="texto()" (cambia)="teclear(d.key, $event)" />
        <button type="button" class="cr-sec cr-ancho" (click)="sel.set(null)">Listo</button>
      </div>
    } @else { <ng-content select="[pie]" /> }`,
})
export class RutaConteoComponent {
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly piezas = model.required<Piezas>();
  readonly denominaciones: readonly Denominacion[] = [...BILLETES_MXN, ...MONEDAS_MXN];
  readonly sel = signal<Denominacion | null>(null);
  /** Hay billete y moneda de $20: sin decir cuál, los dos botones se llaman igual para quien no los ve. */
  protected cual(d: Denominacion): string { return d.key === '20m' ? 'moneda de ' + d.label : d.label; }
  readonly texto = signal('');
  readonly total = computed(() => pesos(totalDenominaciones(this.piezas()).total));
  n(k: string): number { return this.piezas()[k] ?? 0; }
  nombre(d: Denominacion): string { return (d.familia === 'billete' ? 'Billete' : 'Moneda') + ' de ' + d.label; }
  poner(k: string, n: number): void { this.texto.set(''); this.piezas.set({ ...this.piezas(), [k]: Math.max(n, 0) }); }
  teclear(k: string, t: string): void { this.texto.set(t); this.piezas.set({ ...this.piezas(), [k]: Number(t) || 0 }); }
  /** Lo primero que se teclea reemplaza lo que había. El renglón se deja a la vista: el teclado tapa los de abajo. */
  escribir(d: Denominacion): void {
    this.texto.set('');
    this.sel.set(d);
    setTimeout(() => this.el.nativeElement.querySelector('[data-d="' + d.key + '"]')?.scrollIntoView?.({ block: 'nearest' }));
  }
}
