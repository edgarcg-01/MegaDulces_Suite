import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import type { HrPersonaAsistencia } from '@megadulces/contracts';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { RhAsistenciaEstado } from '../rh-asistencia.estado';
import { type SalidaTemprana, departamentoDe, diaLargo, firmaHoras, horasTexto } from '../reporte-formato';

/**
 * Fase RH · `[RH.30.7]` — Salidas tempranas sin capturar (`/rh/asistencia?ver=salidas`). Nadie las capturaba y por eso el
 * saldo de horas extra no bajaba.
 *
 * Las cinco preguntas (`diseno` §0b):
 *  1. Qué ve: quién salió antes, qué día, cuánto le faltó y si tiene horas extra para cubrirlo; primero quien sí tiene.
 *  2. Qué no ve: lo ya justificado, lo que espera calificación y el día de hoy.
 *  3. Accesibilidad: «Capturar» abre el mismo globo del día, con las horas puestas; nada se descuenta solo.
 *  4. Ligada a: la captura y la calificación de siempre; el saldo es el de Horas extra.
 *  5. Le toca: a quien captura incidencias. Sólo hay salida temprana con horario asignado: sin él no se sabe a qué hora debía salir.
 */
@Component({
  selector: 'app-rh-salidas-tempranas',
  standalone: true,
  imports: [ButtonModule, LoadStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-load-state [loading]="est.loading() && !est.datos()" [error]="est.error()" (retry)="est.asegurar(true)">
      <section class="rt-card" aria-label="Salidas tempranas sin capturar">
        <p class="rt-nota">Salieron <b>30 min o más antes</b> de su hora y nadie lo ha capturado. Si usaron horas extra, captúralo para que
          bajen de su saldo: <b>nada se descuenta solo</b>. «A favor» ya resta lo capturado que espera calificación y lo de sus días anteriores de la lista.
          @if (sinHorario(); as n) { <span>{{ n }} persona(s) no tienen horario asignado: de ellas no se sabe si salieron antes.</span> }
          @if (est.puedeVerIncidencias() && est.pendientesError()) { <span class="rt-mal">No se pudo leer lo que espera calificación: alguna puede estar ya capturada.</span> }
        </p>
        <!-- [RH.30.8] «Hoy» no ha terminado: no hay salida temprana que medir (no es un cero). Y mientras llega lo que espera
             calificación no se lista nada: saldría lo que ya se capturó. -->
        @if (est.modoHoy()) {
          <p class="rt-vacio">Hoy todavía no termina: las salidas tempranas se ven por semana. <button type="button" class="rt-link" (click)="est.irA('esta')">Ver esta semana</button></p>
        } @else if (est.puedeVerIncidencias() && est.pendientes() === null && !est.pendientesError()) {
          <p class="rt-vacio" role="status">Leyendo lo que espera calificación…</p>
        } @else if (!est.salidas().length) {
          <p class="rt-vacio">Sin salidas tempranas por capturar en este periodo.</p>
        } @else {
          <div class="rt-scroll dt-scope">
            <table class="rt-tabla dt-stack">
              <thead><tr><th scope="col">Clv</th><th scope="col">Nombre</th><th scope="col">Departamento</th><th scope="col">Día</th><th scope="col">Salió</th>
                <th scope="col" class="num">Le faltó</th><th scope="col" class="num">Horas extra a favor</th><th scope="col"><span class="sr-only">Acción</span></th></tr></thead>
              <tbody>
                @for (s of est.salidas(); track s.persona.codigo + s.dia.fecha) {
                  <tr>
                    <td class="mono" role="cell" data-label="Clv">{{ s.persona.codigo }}</td>
                    <td class="dt-id" role="cell" data-label="Nombre"><button type="button" class="rt-nom" (click)="abrir.emit(s.persona)">{{ s.persona.nombreCompleto || s.persona.nombre }}</button></td>
                    <td role="cell" data-label="Departamento">{{ depto(s.persona) }}</td>
                    <td class="mono" role="cell" data-label="Día">{{ dia(s.dia.fecha) }}</td>
                    <td class="mono" role="cell" data-label="Salió">{{ s.dia.salida }}@if (s.dia.salidaEsperada) { <span class="rt-d">debía {{ s.dia.salidaEsperada }}</span> }</td>
                    <td class="num" role="cell" data-label="Le faltó">{{ horas(s.faltoMin) }}</td>
                    <td class="num" role="cell" data-label="Horas extra a favor" [class.rt-si]="(s.saldoMin ?? 0) > 0">{{ saldo(s) }}</td>
                    <td class="rt-acc" role="cell">
                      @if (capturable()) {
                        <p-button label="Capturar" severity="secondary" [outlined]="true" size="small"
                                  [ariaLabel]="'Capturar la salida de ' + (s.persona.nombreCompleto || s.persona.nombre) + ' el ' + dia(s.dia.fecha)" (onClick)="capturar($event, s)" />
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
    .rt-card { background: var(--card-bg); border: 1px solid var(--border-color); border-radius: var(--r-md); min-width: 0; padding-bottom: var(--sp-2); }
    .rt-nota { margin: 0; padding: var(--sp-3); font-size: var(--fs-sm); color: var(--text-muted); max-width: 90ch; line-height: 1.5; }
    .rt-nota b { color: var(--text-main); }
    .rt-mal { color: var(--bad-soft-fg); }
    .rt-link { border: 0; background: none; padding: 0; font: inherit; color: var(--text-main); font-weight: 700; text-decoration: underline; cursor: pointer; min-height: var(--tap-min); }
    .rt-link:focus-visible { outline: 2px solid var(--focus-ring); }
    .rt-vacio { margin: 0; padding: var(--sp-4) var(--sp-3); color: var(--text-muted); font-size: var(--fs-sm); }
    .rt-scroll { overflow-x: auto; }
    .rt-tabla { border-collapse: collapse; width: 100%; font-size: var(--fs-sm); }
    .rt-tabla th { text-align: left; font-size: var(--fs-micro); font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: var(--text-muted);
      background: var(--surface-2); padding: var(--sp-2) var(--sp-3); white-space: nowrap; }
    .rt-tabla td { padding: var(--sp-2) var(--sp-3); border-top: 1px solid var(--border-color); color: var(--text-main); vertical-align: middle; }
    .rt-tabla .num { text-align: right; font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
    .rt-nom { border: 0; background: none; padding: 0; font: inherit; font-weight: 700; color: var(--text-main); cursor: pointer; text-align: left; min-height: var(--tap-min); }
    .rt-nom:hover { text-decoration: underline; }
    .rt-nom:focus-visible { outline: 2px solid var(--focus-ring); }
    .rt-d { color: var(--text-muted); font-size: var(--fs-xs); margin-inline-start: var(--sp-1); }
    .rt-tabla td.rt-si { color: var(--ok-soft-fg); font-weight: 700; }
    .rt-acc { text-align: right; white-space: nowrap; }
    .mono { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
    :host ::ng-deep .p-button { min-height: var(--tap-min); }
  `],
})
export class RhSalidasTempranasComponent {
  readonly est = inject(RhAsistenciaEstado);
  readonly capturable = input(false);
  readonly abrir = output<HrPersonaAsistencia>();
  readonly capturarDia = output<{ persona: HrPersonaAsistencia; fecha: string; ancla: HTMLElement }>();

  readonly horas = horasTexto;
  readonly dia = diaLargo;
  readonly depto = departamentoDe;
  readonly sinHorario = computed(() => (this.est.datos()?.personas ?? []).filter((p) => p.registrado && p.activo !== false && !p.horarioAsignado).length);

  /** Sin leer no es cero: se dice. */
  saldo(s: SalidaTemprana): string { return s.saldoMin === null ? 'sin leer' : firmaHoras(s.saldoMin) || '0h 00m'; }
  capturar(e: Event, s: SalidaTemprana): void {
    const ancla = (e.target as HTMLElement).closest('td') ?? (e.target as HTMLElement);
    this.capturarDia.emit({ persona: s.persona, fecha: s.dia.fecha, ancla });
  }
}
