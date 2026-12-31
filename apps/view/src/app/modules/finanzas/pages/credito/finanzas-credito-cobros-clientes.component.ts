import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { Location } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { SelectModule } from 'primeng/select';
import { ContextHelpComponent } from '../../../../shared/context-help/context-help.component';
import { BancosCobrosClientesComponent } from '../bancos/bancos-cobros-clientes.component';
import { mesDeHoy, mesDeParametros, mesesHasta } from './credito-cobros-clientes';

/**
 * `[CAU.8.6]` **Crédito › Cobros de clientes** (versión 5, Edgar 2026-12-24/26): el módulo de Kepler «Cobros · Factura de
 * recepción de pago» en la Suite. Es la MISMA pieza que la pestaña de Bancos (`bancos-cobros-clientes`, ley 9): arriba el
 * control de lo que la Suite escribió en Kepler, luego los depósitos que se registran solos y los que van a mano, cada uno
 * con su marca de Kepler. Aquí sólo vive el mes, en la dirección.
 *
 * Por qué una ruta propia: la lista principal sólo la abrió superadmin en 30 días (37 llamadas, 4 días; telemetría del
 * 2026-12-26) porque vivía escondida entre las vistas de Bancos, y Crédito es quien la usa. La llave es la misma que piden
 * sus datos (`FINANCE_BANK_VER`): nadie que la abría desde Bancos se queda sin puerta.
 */
@Component({
  selector: 'app-finanzas-credito-cobros-clientes',
  standalone: true,
  imports: [FormsModule, SelectModule, ContextHelpComponent, BancosCobrosClientesComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="surf-page">
      <header class="surf-page-head cc-page-head">
        <div>
          <h1>Cobros de clientes <app-context-help topic="bancos_cobros_clientes" /></h1>
          <p class="surf-page-sub">Los depósitos de clientes de crédito: cuáles ya están en Kepler, quién los escribió y cuáles faltan.</p>
        </div>
        <label class="cc-mes">
          <span>Mes</span>
          <p-select [options]="meses" optionLabel="label" optionValue="value" [ngModel]="mes()" (ngModelChange)="ponerMes($event)"
                    appendTo="body" ariaLabel="Mes de los depósitos" [style]="{ minWidth: '11rem' }" />
        </label>
      </header>
      <bancos-cobros-clientes [periodo]="mes()" [conTitulo]="false" />
    </section>
  `,
  styles: [`
    :host { display: block; }
    .cc-page-head { display: flex; flex-wrap: wrap; gap: var(--sp-3); align-items: flex-end; justify-content: space-between; }
    .cc-mes { display: flex; flex-direction: column; gap: var(--sp-1); font-size: var(--fs-sm); color: var(--text-muted); }
  `],
})
export class FinanzasCreditoCobrosClientesComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);

  private readonly hoy = mesDeHoy();
  readonly meses = mesesHasta(this.hoy);
  readonly mes = signal(this.hoy);

  ngOnInit(): void {
    this.mes.set(mesDeParametros(this.route.snapshot.queryParamMap, this.hoy));
  }

  /** El mes va a la dirección (T.5): un enlace compartido abre el mismo mes. El de hoy no se escribe. */
  ponerMes(m: string): void {
    if (!m || m === this.mes()) return;
    this.mes.set(m);
    const p = new URLSearchParams(m === this.hoy ? {} : { period: m });
    this.location.replaceState(this.location.path().split('?')[0], p.toString());
  }
}
