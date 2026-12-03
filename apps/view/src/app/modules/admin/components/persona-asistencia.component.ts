import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import type { HrEstadoIncidencia, HrHorarioAsignado, HrIncidenciaDto, HrResumenDePersonaDto, HrTipoIncidenciaDto } from '@megadulces/contracts';

import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { RhService } from '../../rh/rh.service';
import { RhExpedienteFirmasComponent } from '../../rh/components/rh-expediente-firmas.component';
import { RhCapturaIncidenciaComponent } from '../../rh/components/rh-captura-incidencia.component';
import { formNuevo, type FormCaptura } from '../../rh/incidencia-captura';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';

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
  imports: [RouterLink, FormsModule, ButtonModule, SelectModule, LoadStateComponent, RhExpedienteFirmasComponent, RhCapturaIncidenciaComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="pa">
      <!-- [AU.44] Horario y jornada: el que RH le asignó en cada plaza. Se EDITA en RH › Asistencia (una sola fuente). -->
      @if (resumen(); as r) {
        @if (r.plazas.length) {
          @for (p of r.plazas; track p.site_code + p.person_code) {
            <div class="pa-blk">
              <header class="pa-h">
                <h3>Horario <span class="pa-sub">· {{ p.site_name || p.site_code }} · reloj {{ p.person_code }}</span></h3>
                <a class="pa-link" routerLink="/rh/asistencia">Editar en RH <i class="pi pi-arrow-right" aria-hidden="true"></i></a>
              </header>
              @if (p.horario; as h) {
                <dl class="pa-dl">
                  <dt>Labora</dt>
                  <dd>Lun a vie {{ turnos(h) }}@if (h.sabado) { · sáb {{ h.sabadoEntrada || h.entrada }}–{{ h.sabadoSalida || h.salida }} }</dd>
                  <dt>Comida</dt>
                  <dd>{{ h.comidaMin ? h.comidaMin + ' min' : 'sin comida asignada' }}</dd>
                  <dt>Descansa</dt>
                  <dd>{{ h.sabado ? 'Domingo' : 'Sábado y domingo' }}</dd>
                </dl>
              } @else {
                <p class="pa-aviso" role="status"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
                  Le falta el horario en esta plaza: RH no se lo ha asignado. Sin él, sus retardos se miden contra el que se deduce de sus checadas.</p>
              }
            </div>
          }
          <p class="pa-sub">Jornada legal {{ r.jornada_legal.anio }}: {{ r.jornada_legal.horas_semana }} h a la semana y hasta {{ r.jornada_legal.extra_max_horas }} h extra.</p>

          <div class="pa-blk">
            <header class="pa-h"><h3>Últimos 7 días <span class="pa-sub">· {{ corta(r.semana.desde) }} a hoy</span></h3></header>
            <div class="pa-sem" role="list" aria-label="Checadas de la semana">
              @for (d of r.semana.dias; track d.fecha) {
                <div class="pa-dia" role="listitem" [class.pa-dia-ok]="d.marcas > 0" [class.pa-dia-sin]="d.marcas === 0"
                     [attr.aria-label]="nombreDia(d.fecha) + ': ' + (d.marcas ? d.primera + ' a ' + d.ultima : 'sin checada')">
                  <span class="pa-dn">{{ nombreDia(d.fecha) }}</span>
                  <span class="pa-dv">{{ d.marcas ? d.primera : 'sin' }}</span>
                  <span class="pa-dv">{{ d.marcas ? (d.marcas > 1 ? d.ultima : '—') : 'checada' }}</span>
                </div>
              }
            </div>
            <p class="pa-sub">Retardos y faltas los califica RH con sus tolerancias: aquí sólo se ve a qué hora checó.</p>
          </div>

          <p class="pa-cruce">
            <i class="pi pi-arrow-right-arrow-left" aria-hidden="true"></i>
            @if (r.cruces.dias) {
              Checó en otra plaza <b>{{ r.cruces.dias }} {{ r.cruces.dias === 1 ? 'día' : 'días' }}</b> en los últimos 30
              @if (r.cruces.traslapes) { ({{ r.cruces.traslapes }} con horas encimadas) }.
              <a class="pa-link" routerLink="/rh/asistencia/cruces">Ver cruces <i class="pi pi-arrow-right" aria-hidden="true"></i></a>
            } @else {
              Sin cruces de plaza en los últimos 30 días.
            }
          </p>
        }
      } @else if (errorResumen()) {
        <p class="pa-aviso" role="alert">{{ errorResumen() }}</p>
      }

      <header class="pa-h">
        <h3>Incidencias <span class="pa-sub">· últimos 6 meses</span></h3>
        <span class="pa-acc">
          @if (puedeCapturar() && plazas().length && !form()) {
            <button pButton type="button" class="p-button-sm p-button-text" (click)="capturar()">
              <span class="pi pi-plus" aria-hidden="true"></span><span class="p-button-label">Capturar</span>
            </button>
          }
          <a class="pa-link" routerLink="/rh/incidencias">Ver en RH <i class="pi pi-arrow-right" aria-hidden="true"></i></a>
        </span>
      </header>

      <!-- [AU.44] El MISMO formulario de RH (no uno nuevo). Lo capturado no cuenta hasta que otra persona lo califica. -->
      @if (form()) {
        @if (plazas().length > 1) {
          <label class="pa-sub" for="pa-plaza">Plaza</label>
          <p-select inputId="pa-plaza" [options]="plazaOpts()" [ngModel]="plazaCaptura()" (ngModelChange)="cambiarPlaza($event)"
                    optionLabel="label" optionValue="value" appendTo="body"></p-select>
        }
        <app-rh-captura-incidencia [(form)]="form" [site]="plazaCaptura()" [tipos]="tiposLista()" [puedeCalificar]="puedeCalificar()"
                                   [persona]="nombre()" (guardada)="capturada()" (cancelada)="form.set(null)" />
      }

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
    .pa-blk { display: flex; flex-direction: column; gap: var(--sp-2); }
    .pa-acc { display: inline-flex; align-items: center; gap: var(--sp-2); }
    .pa-dl { display: grid; grid-template-columns: 6.5rem 1fr; gap: var(--sp-1) var(--sp-3); margin: 0; font-size: var(--fs-sm); }
    .pa-dl dt { color: var(--fg-2); }
    .pa-dl dd { margin: 0; font-variant-numeric: tabular-nums; }
    .pa-aviso { display: flex; gap: var(--sp-2); align-items: flex-start; margin: 0; padding: var(--sp-2) var(--sp-3); border-radius: var(--r-sm);
                background: var(--warn-soft-bg); color: var(--warn-soft-fg); font-size: var(--fs-xs); }
    .pa-sem { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: var(--sp-1); }
    .pa-dia { display: flex; flex-direction: column; align-items: center; gap: 2px; padding: var(--sp-2) 0; border-radius: var(--r-sm);
              border: 1px solid var(--border-color); font-size: var(--fs-xs); }
    .pa-dia-ok { background: var(--ok-soft-bg); border-color: transparent; }
    .pa-dia-sin { color: var(--fg-2); }
    .pa-dn { font-weight: var(--fw-bold); text-transform: capitalize; }
    .pa-dv { font-variant-numeric: tabular-nums; }
    .pa-cruce { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--sp-1) var(--sp-2); margin: 0; font-size: var(--fs-sm); }
    .pa-cruce .pi { color: var(--fg-2); font-size: var(--fs-xs); }
  `],
})
export class PersonaAsistenciaComponent {
  private readonly rh = inject(RhService);
  private readonly destroyRef = inject(DestroyRef);

  readonly userId = input.required<string>();
  /** El nombre de la persona: lo muestra el formulario de captura. */
  readonly nombre = input<string | null>(null);

  private readonly perms = inject(PermissionsService);
  /** `[AU.44]` Capturar pide la MISMA llave que el POST (attendance.controller.ts · incidents). */
  readonly puedeCapturar = this.perms.has$(Permission.HR_INCIDENTS_CAPTURAR);
  readonly puedeCalificar = this.perms.has$(Permission.HR_INCIDENTS_CALIFICAR);

  readonly resumen = signal<HrResumenDePersonaDto | null>(null);
  readonly errorResumen = signal<string | null>(null);
  readonly form = signal<FormCaptura | null>(null);
  readonly plazaCaptura = signal<string | null>(null);
  readonly tiposLista = signal<HrTipoIncidenciaDto[]>([]);
  readonly plazaOpts = computed(() => (this.resumen()?.plazas ?? []).map((p) => ({ label: p.site_name || p.site_code, value: p.site_code })));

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
      next: (ts: HrTipoIncidenciaDto[]) => { this.tipos.set(new Map(ts.map((t) => [t.tipo, t.etiqueta]))); this.tiposLista.set(ts); },
      // Sin catálogo se muestra el tipo crudo: se ve, no se inventa una etiqueta.
      error: () => this.tipos.set(new Map()),
    });
    effect(() => {
      // Leído incondicional: es la dependencia del effect.
      const id = this.userId();
      if (id) { this.cargar(); this.cargarResumen(id); }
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

  cargarResumen(id: string): void {
    this.errorResumen.set(null);
    this.rh.resumenDePersona(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => this.resumen.set(r),
      // Sin el permiso de ver asistencia (403) o con la API caída: se dice, no se pinta un horario vacío.
      error: (e) => this.errorResumen.set(e?.status === 403 ? 'Ver su horario y su semana pide el permiso de ver asistencia.' : (e?.error?.message ?? 'No se pudo leer su horario ni su semana.')),
    });
  }

  /** «09:00–18:00» (o los varios turnos que RH le guardó). */
  turnos(h: HrHorarioAsignado): string {
    const ts = h.horarios?.length ? h.horarios : [h];
    return ts.map((t) => `${t.entrada}–${t.salida}`).join(' y ');
  }

  /** «jue», «vie»… del yyyy-MM-dd (la semana de RH va de jueves a miércoles). */
  nombreDia(f: string): string {
    return ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'][new Date(`${f}T12:00:00Z`).getUTCDay()];
  }

  corta(f: string): string {
    return `${this.nombreDia(f)} ${f.slice(8, 10)}/${f.slice(5, 7)}`;
  }

  capturar(): void {
    const p = this.resumen()?.plazas ?? [];
    if (!p.length) return;
    this.plazaCaptura.set(p[0].site_code);
    this.form.set(formNuevo(p[0].person_code));
  }

  cambiarPlaza(site: string): void {
    const p = (this.resumen()?.plazas ?? []).find((x) => x.site_code === site);
    if (!p) return;
    this.plazaCaptura.set(site);
    this.form.update((f) => (f ? { ...f, person_code: p.person_code } : f));
  }

  capturada(): void {
    this.form.set(null);
    this.cargar();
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
