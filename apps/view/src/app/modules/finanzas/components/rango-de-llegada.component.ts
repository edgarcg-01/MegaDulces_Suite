import { ChangeDetectionStrategy, Component, input, linkedSignal, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DatePickerModule } from 'primeng/datepicker';
import { MAX_DIAS_DE_DEPOSITOS } from '@megadulces/contracts';

import { aFecha, deFecha } from '../pages/depositos/depositos.ui';

export interface RangoDeLlegada { desde: string; hasta: string }

/** `[CSU.51]` R1 — **Llegaron**: los días en que el depósito entró al banco. Lo llevan las dos pantallas de depósitos. */
@Component({
  selector: 'app-rango-de-llegada',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, DatePickerModule],
  template: `
    <label for="rl-rango">Llegaron</label>
    <p-datepicker inputId="rl-rango" selectionMode="range" [ngModel]="elegido()" (ngModelChange)="cambiar($event)" (onClose)="alCerrar()" [maxDate]="hoy" dateFormat="dd/mm/y" [readonlyInput]="true"
                  [showIcon]="true" appendTo="body" placeholder="Días" [attr.aria-describedby]="aviso() ? 'rl-aviso' : null" />
    @if (aviso(); as a) { <span id="rl-aviso" class="rl-aviso" role="alert">{{ a }}</span> }
  `,
  styles: [`
    :host { display:flex; flex-direction:column; gap:var(--sp-1); min-width:0; }
    label { font-size:var(--fs-xs); font-weight:var(--fw-medium); color:var(--text-muted); }
    p-datepicker { width:13.5rem; max-width:100%; min-height:var(--tap-min); }
    .rl-aviso { font-size:var(--fs-xs); color:var(--bad-soft-fg); }
  `],
})
export class RangoDeLlegadaComponent {
  readonly rango = input<RangoDeLlegada | null>(null);
  readonly cambio = output<RangoDeLlegada>();

  readonly hoy = new Date();
  readonly aviso = signal('');
  readonly elegido = linkedSignal<Date[] | null>(() => { const r = this.rango(); return r && [aFecha(r.desde), aFecha(r.hasta)]; });

  cambiar(r: Date[] | null): void {
    this.aviso.set('');
    if (!r?.[0]) return;
    this.elegido.set(r);
    if (r[1]) this.pedir(r[0], r[1]);
  }

  /** Con un solo día tocado, el rango es ese día. */
  alCerrar(): void { const r = this.elegido(); if (r?.[0] && !r[1]) this.pedir(r[0], r[0]); }

  private pedir(a: Date, b: Date): void {
    // Los dos días cuentan: del 1 al 1 es un día. Así lo cuenta el servidor.
    if (Math.round((b.getTime() - a.getTime()) / 86_400_000) + 1 > MAX_DIAS_DE_DEPOSITOS) { this.aviso.set(`Escoge ${MAX_DIAS_DE_DEPOSITOS} días o menos.`); return; }
    const n = { desde: deFecha(a), hasta: deFecha(b) }, hoy = this.rango();
    if (hoy?.desde !== n.desde || hoy.hasta !== n.hasta) this.cambio.emit(n);
  }
}

/** El rango que trae la dirección (`from`, `to`), si es válido. */
export function rangoDeLaUrl(desde: string | null | undefined, hasta: string | null | undefined): RangoDeLlegada | null {
  const es = (x: string | null | undefined): x is string => !!x && /^\d{4}-\d\d-\d\d$/.test(x) && !Number.isNaN(Date.parse(x));
  return es(desde) && es(hasta) && desde <= hasta ? { desde, hasta } : null;
}
