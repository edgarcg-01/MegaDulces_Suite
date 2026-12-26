import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { InputNumberModule } from 'primeng/inputnumber';
import { SelectModule } from 'primeng/select';
import { SucursalPipe } from '../../shared/pipes/sucursal.pipe';
import type { GrupoProveedores, ResumenComprarA } from './pedido-comprar-a';

/** `[PQ.203]` «Se le compra a» de un producto: quién, con qué costo y de qué entrada sale. Sólo presenta. */
@Component({
  selector: 'app-pedido-comprar-a',
  standalone: true,
  imports: [DatePipe, FormsModule, InputNumberModule, SelectModule, SucursalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ca">
      @if (resumen().estado === 'error') {
        <span class="ca-falta" role="alert"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> No se pudo cargar a quién se le compra.
          <button type="button" class="ca-lnk" (click)="reintentar.emit()">Reintentar</button></span>
      } @else if (resumen().estado === 'cargando') {
        <span class="ca-nota" aria-busy="true"><i class="pi pi-spin pi-spinner" aria-hidden="true"></i> Cargando proveedores…</span>
      } @else {
        <label class="ca-f" [attr.for]="idCampo()">Se le compra a</label>
        <p-select class="ca-sel" [inputId]="idCampo()" [options]="opciones()" [group]="true" optionLabel="label" optionValue="value"
                  optionGroupLabel="label" optionGroupChildren="items" optionDisabled="disabled" [filter]="true" filterBy="label" appendTo="body"
                  placeholder="Elige proveedor" emptyFilterMessage="Ningún proveedor con ese nombre"
                  [ngModel]="proveedorId()" (ngModelChange)="elegir.emit($event)" [ariaLabel]="'Se le compra a, ' + producto()"></p-select>
        @if (resumen().motivo; as motivo) {
          <span class="ca-par"><label class="ca-f" [attr.for]="idCampo() + '-c'">Costo por caja sin impuestos</label>
          <p-inputnumber [inputId]="idCampo() + '-c'" mode="currency" currency="MXN" locale="es-MX" [min]="0" [maxFractionDigits]="4"
                         inputmode="decimal" [inputStyle]="estiloCosto" [ngModel]="capturado()" (ngModelChange)="capturar.emit($event)"
                         [ariaLabel]="'Costo por caja sin impuestos, ' + producto()"></p-inputnumber></span>
          <span [class]="resumen().estado === 'falta' ? 'ca-falta' : 'ca-nota'">
            @if (resumen().estado === 'falta') { <i class="pi pi-exclamation-triangle" aria-hidden="true"></i> Captura el costo: } @else { Capturado: }
            {{ motivo }}</span>
        } @else if (resumen().estado === 'ok') {
          <span class="ca-nota"><strong class="ca-m">{{ costo() }}</strong> por caja sin impuestos
            @if (resumen().recibo; as e) { · entrada del {{ e.date | date:'dd/MM/yy' }} en {{ e.branch | sucursal }} }
            @if (!resumen().confirmado) { · sin otra entrada que lo confirme }</span>
        }
      }
    </div>
  `,
  styles: [`
    :host { display: block; white-space: normal; }
    .ca { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-1) var(--sp-2); font-size: var(--fs-sm); }
    .ca-par { display: inline-flex; flex-wrap: wrap; align-items: center; gap: var(--sp-1) var(--sp-2); }
    .ca-f { color: var(--text-muted); }
    .ca-sel { min-width: 12rem; max-width: 100%; }
    .ca-nota { color: var(--text-muted); font-size: var(--fs-xs); }
    .ca-falta { color: var(--warn-soft-fg); font-size: var(--fs-xs); }
    .ca-m { color: var(--text-main); font-variant-numeric: tabular-nums; }
    .ca-lnk { background: none; border: 0; padding: 0; color: var(--action); font: inherit; cursor: pointer; text-decoration: underline; }
    .ca-lnk:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; }
    @media (pointer: coarse) { .ca-lnk { min-height: 44px; } }
  `],
})
export class PedidoComprarAComponent {
  readonly producto = input.required<string>();
  /** Único en la página: el mismo producto puede verse a la vez en el desglose y en la requisición. */
  readonly idCampo = input.required<string>();
  readonly opciones = input.required<GrupoProveedores[]>();
  readonly proveedorId = input<string | null>(null);
  readonly capturado = input<number | null>(null);
  readonly resumen = input.required<ResumenComprarA>();
  readonly elegir = output<string>();
  readonly capturar = output<number | null>();
  readonly reintentar = output<void>();
  /** El campo interno de `p-inputnumber` se estila por su entrada, no con `::ng-deep` (DESIGN §S). */
  readonly estiloCosto = { width: '8rem', 'text-align': 'right', 'font-variant-numeric': 'tabular-nums' };

  costo(): string {
    const { min, max } = this.resumen(), f = (v: number) => v.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
    if (min == null || max == null) return '—';
    return max - min < 0.005 ? f(min) : `${f(min)} a ${f(max)}`;
  }
}
