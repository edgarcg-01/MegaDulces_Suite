import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import type { HrEstadoIncidencia, HrIncidenciaDto, HrTipoIncidenciaDto } from '@megadulces/contracts';

import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { RhService } from '../../rh/rh.service';
import { RhExpedienteFirmasComponent } from '../../rh/components/rh-expediente-firmas.component';

/** Lo que se lee de la persona: seis meses hacia atrás. Lo completo vive en RH › Incidencias. */
export const DIAS_DE_HISTORIA = 180;

/** Las tres lecturas de un estado, con las mismas palabras que RH › Incidencias (rh-incidencias.component.ts). */
export function lecturaDeEstado(s: HrEstadoIncidencia): { label: string; tono: 'ok' | 'warn' | 'bad' | 'mut' } {
  switch (s) {
    case 'capturada': return { label: 'Por calificar', tono: 'warn' };
    case 'calificada':
    case 'cerrada':
    case 'auditada': return { label: 'Cuenta', tono: 'ok' };
    case 'rechazada': return { label: 'Rechazada', tono: 'bad' };
    default: return { label: s, tono: 'mut' };
  }
}

/** Días naturales que cubre una incidencia (date_from..date_to, inclusive). */
export function diasDe(i: Pick<HrIncidenciaDto, 'date_from' | 'date_to'>): number {
  const a = Date.parse(`${i.date_from}T00:00:00Z`);
  const b = Date.parse(`${i.date_to}T00:00:00Z`);
  return Number.isFinite(a) && Number.isFinite(b) && b >= a ? Math.round((b - a) / 864e5) + 1 : 1;
}

/** yyyy-MM-dd en la fecha local de quien mira (la Suite opera en México). */
function fechaLocal(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * `[AU.41]` La pestaña «Asistencia» de la ficha en Personas: lo que RH pregunta de UNA persona sin ir a
 * otra pantalla — sus incidencias y si firmó sus semanas. Sólo LEE; capturar y calificar siguen en RH.
 *
 * Las cinco preguntas (`diseno` §0b):
 *  1. Qué ve, en orden: lo que está por calificar, las faltas y los días de vacaciones de estos seis meses;
 *     después la lista, la más nueva primero; al final, sus firmas.
 *  2. Qué no: montos, notas largas y la bitácora de cada paso (viven en RH › Incidencias, a un clic).
 *  3. Acceso: un clic a RH › Incidencias y a RH › Asistencia.
 *  4. Ligada a: las incidencias de RH (mismos estados y palabras) y a las firmas semanales.
 *  5. Le toca: sí — es la pregunta «¿cómo va esta persona?», sobre esa persona. Lo de toda la plaza vive en RH.
 *
 * ⛔ Sin reloj ligado NO es «sin incidencias»: se dice que no tiene reloj (ADR-056).
 */
@Component({
  selector: 'app-persona-asistencia',
  standalone: true,
  imports: [RouterLink, LoadStateComponent, RhExpedienteFirmasComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="pa">
      <header class="pa-h">
        <h3>Incidencias <span class="pa-sub">· últimos 6 meses</span></h3>
        <a class="pa-link" routerLink="/rh/incidencias">Ver en RH <i class="pi pi-arrow-right" aria-hidden="true"></i></a>
      </header>

      <app-load-state [loading]="cargando()" [error]="error()" [isEmpty]="!cargando() && !error() && !incidencias().length"
                      [skeletonRows]="3" emptyIcon="pi-calendar"
                      [emptyTitle]="sinReloj() ? 'No tiene reloj ligado' : 'Sin incidencias en estos 6 meses'"
                      [emptyHint]="sinReloj()
                        ? 'Sin un número de reloj ligado a su usuario no se pueden buscar sus incidencias. Se liga en RH › Relojes.'
                        : 'Ni vacaciones, ni permisos, ni faltas capturadas.'"
                      (retry)="cargar()">
        <div class="pa-chips" role="list" aria-label="Resumen de incidencias">
          <span role="listitem" [class.pa-warn]="porCalificar() > 0"><b>{{ porCalificar() }}</b> por calificar</span>
          <span role="listitem" [class.pa-bad]="faltas() > 0"><b>{{ faltas() }}</b> {{ faltas() === 1 ? 'falta injustificada' : 'faltas injustificadas' }}</span>
          <span role="listitem"><b>{{ diasVacaciones() }}</b> {{ diasVacaciones() === 1 ? 'día' : 'días' }} de vacaciones</span>
        </div>

        <table class="surf-table surf-table--plain is-dense pa-t">
          <thead><tr><th>Fecha</th><th>Tipo</th><th class="pa-r">Estado</th></tr></thead>
          <tbody>
            @for (i of incidencias(); track i.id) {
              <tr>
                <td class="comm-num pa-f">{{ rango(i) }}</td>
                <td>
                  {{ etiqueta(i.incident_type) }}
                  @if (diasDe(i) > 1) { <span class="pa-sub">· {{ diasDe(i) }} días</span> }
                </td>
                <td class="pa-r"><span class="pa-st" [attr.data-tono]="lectura(i.status).tono">{{ lectura(i.status).label }}</span></td>
              </tr>
            }
          </tbody>
        </table>
        @if (incidencias().length >= 200) {
          <p class="pa-sub">Se muestran las 200 más recientes. Las demás, en RH › Incidencias.</p>
        }
      </app-load-state>

      <app-rh-expediente-firmas [userId]="userId()" titulo="Firmas de su asistencia"></app-rh-expediente-firmas>

      <a class="pa-link" routerLink="/rh/asistencia">Ver su asistencia completa <i class="pi pi-arrow-right" aria-hidden="true"></i></a>
    </section>
  `,
  styles: [`
    :host { display: block; }
    .pa { display: flex; flex-direction: column; gap: var(--sp-3); }
    .pa-h { display: flex; justify-content: space-between; align-items: baseline; gap: var(--sp-2); }
    .pa-h h3 { margin: 0; font-size: var(--fs-sm); font-weight: var(--fw-bold); }
    .pa-sub { font-size: var(--fs-xs); color: var(--fg-2); font-weight: var(--fw-regular); }
    .pa-link { color: var(--action); font-weight: var(--fw-bold); font-size: var(--fs-xs); text-decoration: none; display: inline-flex; gap: var(--sp-1); align-items: center; }
    .pa-link .pi { font-size: var(--fs-micro); }
    .pa-chips { display: flex; flex-wrap: wrap; gap: var(--sp-1); margin-bottom: var(--sp-2); }
    .pa-chips span { font-size: var(--fs-xs); color: var(--fg-2); background: var(--surface-2); border-radius: var(--r-pill); padding: 2px var(--sp-2); }
    .pa-chips b { color: var(--fg-1); font-variant-numeric: tabular-nums; }
    .pa-chips .pa-warn { color: var(--warn-soft-fg); background: var(--warn-soft-bg); }
    .pa-chips .pa-bad { color: var(--bad-soft-fg); background: var(--bad-soft-bg); }
    .pa-chips .pa-warn b, .pa-chips .pa-bad b { color: inherit; }
    .pa-t { width: 100%; }
    .pa-f { white-space: nowrap; width: 1%; }
    .pa-r { text-align: right; }
    .pa-st { display: inline-flex; align-items: center; gap: var(--sp-1); font-size: var(--fs-xs); white-space: nowrap; }
    .pa-st::before { content: ''; width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
    .pa-st[data-tono='ok'] { color: var(--ok-soft-fg); }
    .pa-st[data-tono='warn'] { color: var(--warn-soft-fg); }
    .pa-st[data-tono='bad'] { color: var(--bad-soft-fg); }
    .pa-st[data-tono='mut'] { color: var(--fg-2); }
  `],
})
export class PersonaAsistenciaComponent {
  private readonly rh = inject(RhService);
  private readonly destroyRef = inject(DestroyRef);

  readonly userId = input.required<string>();

  readonly incidencias = signal<HrIncidenciaDto[]>([]);
  readonly plazas = signal<Array<{ site_code: string; person_code: string }>>([]);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  private readonly tipos = signal<Map<string, string>>(new Map());

  readonly diasDe = diasDe;
  readonly lectura = lecturaDeEstado;

  readonly sinReloj = computed(() => !this.cargando() && !this.error() && !this.plazas().length);
  readonly porCalificar = computed(() => this.incidencias().filter((i) => i.status === 'capturada').length);
  /** Sólo lo que CUENTA (calificada, cerrada, auditada): una capturada todavía no es una falta. */
  readonly faltas = computed(() =>
    this.incidencias().filter((i) => i.incident_type === 'falta_injustificada' && lecturaDeEstado(i.status).tono === 'ok')
      .reduce((s, i) => s + diasDe(i), 0));
  readonly diasVacaciones = computed(() =>
    this.incidencias().filter((i) => i.incident_type === 'vacaciones' && lecturaDeEstado(i.status).tono === 'ok')
      .reduce((s, i) => s + diasDe(i), 0));

  constructor() {
    this.rh.tiposIncidencia().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (ts: HrTipoIncidenciaDto[]) => this.tipos.set(new Map(ts.map((t) => [t.tipo, t.etiqueta]))),
      // Sin catálogo se muestra el tipo crudo: se ve, no se inventa una etiqueta.
      error: () => this.tipos.set(new Map()),
    });
    effect(() => {
      // Leído incondicional: es la dependencia del effect.
      const id = this.userId();
      if (id) this.cargar();
    });
  }

  cargar(): void {
    const hoy = new Date();
    const desde = new Date(hoy.getTime() - DIAS_DE_HISTORIA * 864e5);
    this.cargando.set(true);
    this.error.set(null);
    this.rh.incidenciasDePersona({ user_id: this.userId(), date_from: fechaLocal(desde), date_to: fechaLocal(hoy) })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.plazas.set(r.plazas);
          this.incidencias.set(r.incidencias);
          this.cargando.set(false);
        },
        error: (e) => {
          this.error.set(e?.error?.message ?? 'No se pudieron leer sus incidencias.');
          this.cargando.set(false);
        },
      });
  }

  etiqueta(tipo: string): string {
    return this.tipos().get(tipo) ?? tipo;
  }

  /** «03/12» o «17–21/11»: el rango que toca, sin el año (la lista es de seis meses). */
  rango(i: HrIncidenciaDto): string {
    const dm = (f: string) => `${f.slice(8, 10)}/${f.slice(5, 7)}`;
    if (i.date_from === i.date_to) return dm(i.date_from);
    if (i.date_from.slice(5, 7) === i.date_to.slice(5, 7)) return `${i.date_from.slice(8, 10)}–${dm(i.date_to)}`;
    return `${dm(i.date_from)}–${dm(i.date_to)}`;
  }
}
