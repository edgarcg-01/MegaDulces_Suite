import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import type { HrPersonaAsistencia } from '@megadulces/contracts';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { RhAsistenciaEstado } from '../rh-asistencia.estado';
import { type SinComer, departamentoDe, diaLargo, horasTexto } from '../reporte-formato';

/**
 * Fase RH · `[RH.34.1]` — Trabajó sin comer y nadie lo ha confirmado (`/rh/asistencia?ver=sincomer`). Opción B, con el «sí» de
 * Edgar (2026-12-22): el sistema los encuentra y RH los confirma; no cuentan solos, porque quien olvidó checar la comida no
 * debe cobrar una hora extra.
 *
 * Las cinco preguntas (`diseno` §0b):
 *  1. Qué ve: quién checó sólo entrada y salida un día que su horario trae comida, y cuántas horas extra le daría confirmarlo;
 *     primero lo que más le daría.
 *  2. Qué no ve: lo que ya tiene «Comida distinta», lo que espera calificación, el día de hoy y los días en que confirmarlo no
 *     cambia nada (salió a su hora menos la comida).
 *  3. Accesibilidad: «Confirmar» abre el mismo globo del día con «Comida distinta» en 0 y el motivo puesto; RH pone quién lo
 *     autorizó y guarda. Otra persona la califica, como siempre.
 *  4. Ligada a: `[RH.19.1]` (la comida que no tomó cuenta como trabajo) y al banco de horas extra.
 *  5. Le toca: a quien captura incidencias. Sólo hay «sin comer» con horario asignado: sin él no se sabe cuánto dura su comida.
 */
@Component({
  selector: 'app-rh-sin-comer',
  standalone: true,
  imports: [ButtonModule, LoadStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-load-state [loading]="est.loading() && !est.datos()" [error]="est.error()" (retry)="est.asegurar(true)">
      <section class="sc-card" aria-label="Trabajaron sin comer, sin confirmar">
        <p class="sc-nota">Checaron <b>sólo entrada y salida</b> un día que su horario trae comida. Si de verdad no salieron a comer,
          confírmalo y esa comida cuenta como trabajo: <b>nada cuenta solo</b>, porque quien olvidó checar la comida no debe cobrarla.
          @if (est.puedeVerIncidencias() && est.pendientesError()) { <span class="sc-mal">No se pudo leer lo que espera calificación: alguno puede estar ya capturado.</span> }
        </p>
        @if (est.modoHoy()) {
          <p class="sc-vacio">Hoy todavía no termina: se ve por semana. <button type="button" class="sc-link" (click)="est.irA('esta')">Ver esta semana</button></p>
        } @else if (est.puedeVerIncidencias() && est.pendientes() === null && !est.pendientesError()) {
          <p class="sc-vacio" role="status">Leyendo lo que espera calificación…</p>
        } @else if (!est.sinComer().length) {
          <p class="sc-vacio">Nadie trabajó sin comer sin confirmar en este periodo.</p>
        } @else {
          <div class="sc-scroll dt-scope">
            <table class="sc-tabla dt-stack">
              <thead><tr><th scope="col">Clv</th><th scope="col">Nombre</th><th scope="col">Departamento</th><th scope="col">Día</th><th scope="col">Checó</th>
                <th scope="col" class="num">Comida de su horario</th><th scope="col" class="num">Horas extra si se confirma</th><th scope="col"><span class="sr-only">Acción</span></th></tr></thead>
              <tbody>
                @for (s of est.sinComer(); track s.persona.codigo + s.dia.fecha) {
                  <tr>
                    <td class="mono" role="cell" data-label="Clv">{{ s.persona.codigo }}</td>
                    <td class="dt-id" role="cell" data-label="Nombre"><button type="button" class="sc-nom" (click)="abrir.emit(s.persona)">{{ s.persona.nombreCompleto || s.persona.nombre }}</button></td>
                    <td role="cell" data-label="Departamento">{{ depto(s.persona) }}</td>
                    <td class="mono" role="cell" data-label="Día">{{ dia(s.dia.fecha) }}</td>
                    <td class="mono" role="cell" data-label="Checó">{{ s.dia.entrada }} a {{ s.dia.salida }}</td>
                    <td class="num" role="cell" data-label="Comida de su horario">{{ horas(s.comidaMin) }}</td>
                    <td class="num sc-si" role="cell" data-label="Horas extra si se confirma">+{{ horas(s.extraMin) }}</td>
                    <td class="sc-acc" role="cell">
                      @if (capturable()) {
                        <p-button label="Confirmar" severity="secondary" [outlined]="true" size="small" [style]="{ 'min-height': 'var(--tap-min)' }"
                                  [ariaLabel]="'Confirmar que ' + (s.persona.nombreCompleto || s.persona.nombre) + ' trabajó sin comer el ' + dia(s.dia.fecha)" (onClick)="confirmar($event, s)" />
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>
    </app-load-state>
  `,
  styles: [`
    :host { display: block; }
    .sc-card { background: var(--card-bg); border: 1px solid var(--border-color); border-radius: var(--r-md); min-width: 0; padding-bottom: var(--sp-2); }
    .sc-nota { margin: 0; padding: var(--sp-3); font-size: var(--fs-sm); color: var(--text-muted); max-width: 90ch; line-height: 1.5; }
    .sc-nota b { color: var(--text-main); }
    .sc-mal { color: var(--bad-soft-fg); }
    .sc-link { border: 0; background: none; padding: 0; font: inherit; color: var(--text-main); font-weight: 700; text-decoration: underline; cursor: pointer; min-height: var(--tap-min); }
    .sc-link:focus-visible { outline: 2px solid var(--focus-ring); }
    .sc-vacio { margin: 0; padding: var(--sp-4) var(--sp-3); color: var(--text-muted); font-size: var(--fs-sm); }
    .sc-scroll { overflow-x: auto; }
    .sc-tabla { border-collapse: collapse; width: 100%; font-size: var(--fs-sm); }
    .sc-tabla th { text-align: left; font-size: var(--fs-micro); font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: var(--text-muted);
      background: var(--surface-2); padding: var(--sp-2) var(--sp-3); white-space: nowrap; }
    .sc-tabla td { padding: var(--sp-2) var(--sp-3); border-top: 1px solid var(--border-color); color: var(--text-main); vertical-align: middle; }
    .sc-tabla .num { text-align: right; font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
    .sc-nom { border: 0; background: none; padding: 0; font: inherit; font-weight: 700; color: var(--text-main); cursor: pointer; text-align: left; min-height: var(--tap-min); }
    .sc-nom:hover { text-decoration: underline; }
    .sc-nom:focus-visible { outline: 2px solid var(--focus-ring); }
    .sc-tabla td.sc-si { color: var(--ok-soft-fg); font-weight: 700; }
    .sc-acc { text-align: right; white-space: nowrap; }
    .mono { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
  `],
})
export class RhSinComerComponent {
  readonly est = inject(RhAsistenciaEstado);
  readonly capturable = input(false);
  readonly abrir = output<HrPersonaAsistencia>();
  readonly confirmarDia = output<{ persona: HrPersonaAsistencia; fecha: string; ancla: HTMLElement; sinComer: true }>();

  readonly horas = horasTexto;
  readonly dia = diaLargo;
  readonly depto = departamentoDe;

  confirmar(e: Event, s: SinComer): void {
    const ancla = (e.target as HTMLElement).closest('td') ?? (e.target as HTMLElement);
    this.confirmarDia.emit({ persona: s.persona, fecha: s.dia.fecha, ancla, sinComer: true });
  }
}
