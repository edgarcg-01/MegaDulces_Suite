import { ChangeDetectionStrategy, Component, computed, effect, input, output, signal, untracked } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { CheckboxModule } from 'primeng/checkbox';
import { DialogModule } from 'primeng/dialog';
import { InputNumberModule } from 'primeng/inputnumber';
import type { CobroAllocationDto, CobroClienteDto, OpenInvoiceDto } from '@megadulces/contracts';

import { diaCorto } from '../pages/bancos/bancos-cobros-clientes';
import { cambiarMonto, cuentaDelReparto, iniciarReparto, marcarFactura, repartoParaEnviar, sinComplemento, type LineaDeReparto } from './cartera-reparto';

/**
 * `[CAU.4.5]` Crédito › detalle del cliente › **repartir un depósito entre sus facturas**. La persona marca las facturas
 * que paga el depósito; el monto de cada una se llena con lo que falta (hasta su saldo) y se puede corregir. El botón
 * se enciende sólo cuando la suma es el depósito al centavo. Este diálogo ES la confirmación: Kepler timbra un solo
 * cobro con esas facturas, y eso no se deshace desde aquí. La llamada la hace el detalle (`registrar`), que dice el
 * resultado en su renglón.
 */
@Component({
  selector: 'app-cartera-reparto-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CurrencyPipe, FormsModule, ButtonModule, CheckboxModule, DialogModule, InputNumberModule],
  template: `
    <p-dialog [visible]="!!deposito()" (visibleChange)="!$event && cerrar.emit()" [modal]="true" [draggable]="false"
              header="Repartir el depósito entre sus facturas" [style]="{ width: '40rem', maxWidth: 'calc(100vw - 2rem)' }">
      @if (deposito(); as x) {
        <p class="rp-dep"><b>{{ x.importe | currency:'MXN':'symbol-narrow':'1.2-2' }}</b> con impuestos · {{ dia(x.fecha_banco) }}</p>
        <p class="rp-cuenta" role="status" aria-live="polite" [class.rp-cuenta--ok]="cuenta().listo">
          @if (cuenta().listo) { <i class="pi pi-check" aria-hidden="true"></i> }
          {{ cuenta().texto }}
        </p>
        @if (!lineas().length) {
          <p class="rp-nota">Este cliente no tiene facturas fiscales con saldo de antes del depósito. Regístralo en Kepler.</p>
        } @else {
          <ul class="rp-lista" aria-label="Facturas con saldo, de la más vieja a la más nueva">
            @for (l of lineas(); track l.f.docto) {
              @let fuera = sinComplemento(l.f);
              <li class="rp-fila" [class.rp-fila--on]="l.monto !== null" [class.rp-fila--fuera]="fuera">
                <p-checkbox [binary]="true" [inputId]="'rp-' + l.f.docto" [ngModel]="l.monto !== null" (ngModelChange)="marcar(l, $event)" [disabled]="!!fuera" />
                <label class="rp-fac" [for]="'rp-' + l.f.docto">
                  <span class="rp-folio">Factura {{ l.f.folio }}</span>
                  <span class="rp-meta">{{ dia(l.f.date) }}@if (l.f.due_date) { · vence {{ dia(l.f.due_date) }} } · le quedan {{ l.f.balance | currency:'MXN':'symbol-narrow':'1.2-2' }}</span>
                  @if (fuera) { <span class="rp-fuera"><i class="pi pi-ban" aria-hidden="true"></i> {{ fuera }}</span> }
                </label>
                <p-inputnumber class="rp-monto" mode="currency" currency="MXN" locale="es-MX" [min]="0" [max]="l.f.balance"
                               [ngModel]="l.monto" (ngModelChange)="monto(l, $event)" [disabled]="l.monto === null"
                               [inputStyle]="{ width: '100%', 'text-align': 'right' }" [ariaLabel]="'Monto a la factura ' + l.f.folio" />
              </li>
            }
          </ul>
        }
        @if (cuenta().error; as e) { <p class="rp-error" role="alert"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ e }}</p> }
        <p class="rp-nota">Kepler timbra un solo cobro con estas facturas; no se deshace desde aquí.</p>
      }
      <ng-template #footer>
        <button pButton type="button" class="p-button-text" (click)="cerrar.emit()"><span class="p-button-label">Cancelar</span></button>
        <button pButton type="button" [disabled]="!cuenta().listo || enviado()" (click)="enviar()">
          <span class="p-button-label">Registrar en Kepler</span>
        </button>
      </ng-template>
    </p-dialog>
  `,
  styles: [`
    :host { display: contents; }
    .rp-dep { margin: 0 0 var(--sp-1); font-size: var(--fs-sm); color: var(--text-main); font-variant-numeric: tabular-nums; }
    .rp-cuenta { margin: 0 0 var(--sp-3); font-size: var(--fs-body); font-weight: 600; color: var(--text-main); font-variant-numeric: tabular-nums; }
    .rp-cuenta--ok .pi { color: var(--ok-fg); }
    .rp-lista { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-2); max-height: 50vh; overflow: auto; }
    .rp-fila { display: grid; grid-template-columns: auto 1fr 10rem; align-items: center; gap: var(--sp-2) var(--sp-3);
               padding: var(--sp-1) var(--sp-2); border: 1px solid var(--border-color); border-radius: var(--r-sm); }
    .rp-fila--on { border-color: var(--action); }
    .rp-fila--fuera .rp-fac { cursor: default; }
    .rp-fila--fuera .rp-folio { color: var(--text-muted); }
    .rp-fuera { font-size: var(--fs-xs); color: var(--text-main); }
    .rp-fac { display: flex; flex-direction: column; cursor: pointer; min-width: 0; }
    .rp-folio { font-size: var(--fs-sm); font-weight: 600; color: var(--text-main); }
    .rp-meta { font-size: var(--fs-xs); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .rp-monto { display: flex; width: 100%; min-width: 0; }
    .rp-error { margin: var(--sp-2) 0 0; font-size: var(--fs-sm); color: var(--bad-fg); }
    .rp-nota { margin: var(--sp-2) 0 0; font-size: var(--fs-xs); color: var(--text-muted); }
    @media (max-width: 40rem) { .rp-fila { grid-template-columns: auto 1fr; } .rp-monto { grid-column: 1 / -1; } }
  `],
})
export class CarteraRepartoDialogComponent {
  /** El depósito a repartir; `null` = cerrado. */
  readonly deposito = input<CobroClienteDto | null>(null);
  readonly facturas = input<readonly OpenInvoiceDto[]>([]);
  readonly sucursal = input.required<string>();
  readonly cliente = input.required<string>();
  readonly repartir = output<{ x: CobroClienteDto; allocation: CobroAllocationDto }>();
  readonly cerrar = output<void>();

  readonly lineas = signal<LineaDeReparto[]>([]);
  /** El botón se apaga en el mismo clic: el doble clic no manda dos. */
  readonly enviado = signal(false);
  readonly cuenta = computed(() => cuentaDelReparto(this.lineas(), this.deposito()?.importe ?? 0));
  readonly dia = diaCorto;
  readonly sinComplemento = sinComplemento;

  constructor() {
    // Cada vez que se abre: las facturas de antes del depósito (una factura posterior no la pudo pagar), sin marcar.
    effect(() => {
      const x = this.deposito();
      const fs = this.facturas();
      untracked(() => {
        this.enviado.set(false);
        this.lineas.set(x ? iniciarReparto(fs.filter((f) => f.date <= x.fecha_banco)) : []);
      });
    });
  }

  marcar(l: LineaDeReparto, on: boolean): void {
    this.lineas.set(marcarFactura(this.lineas(), l.f.docto, on, this.deposito()?.importe ?? 0));
  }

  monto(l: LineaDeReparto, v: number | null): void {
    this.lineas.set(cambiarMonto(this.lineas(), l.f.docto, v));
  }

  enviar(): void {
    const x = this.deposito();
    if (!x || !this.cuenta().listo || this.enviado()) return;
    this.enviado.set(true);
    this.repartir.emit({ x, allocation: repartoParaEnviar(this.lineas(), this.sucursal(), this.cliente()) });
  }
}
