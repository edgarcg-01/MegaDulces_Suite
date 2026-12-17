import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { SelectModule } from 'primeng/select';
import { InputTextModule } from 'primeng/inputtext';
import { ButtonModule } from 'primeng/button';
import type {
  HrAccionIncidencia, HrCapturaIncidenciaBody, HrCierreDto, HrIncidenciaDto, HrPasoIncidenciaDto, HrSinIdentificarDto, HrSiteDto,
  HrTipoIncidenciaDto,
} from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { RhMarcoComponent } from '../components/rh-marco.component';
import { RhFirmasSemanaComponent } from '../components/rh-firmas-semana.component';
import { RhCapturaIncidenciaComponent } from '../components/rh-captura-incidencia.component';
import { RhAsistenciaEstado } from '../rh-asistencia.estado';
import {
  CASOS_IMSS, type FormCaptura, conAutorizacion, cuerpoCaptura, deUnDia, etiquetaNota, formNuevo, llevaFolioImss, notaObligatoria,
} from '../incidencia-captura';
import {
  BANDERA_LABEL, ESTADO_INCIDENCIA_LABEL, RhService, etiquetaSemana, fechaCorta, hoyEnMexico, juevesDeLaSemana, rhError,
  sinIdentificarDe, sumarDias,
} from '../rh.service';

/** `[RH.1.6b]` Cuántos nombres se listan antes de «y N más». */
const SIN_ID_VISIBLES = 8;
/** El mínimo de letras del motivo: el servidor exige lo mismo (`MOTIVO_MINIMO`). */
const MOTIVO_SIN_ID_MINIMO = 5;

/**
 * Fase RH · `[RH.1.7]` — Incidencias y cierre de semana (`/rh/incidencias`). Antes: `incidencias-bandeja` y los
 * cierres de Mega Talento.
 *
 * El flujo lo decide el SERVIDOR (estados, quién puede qué, separación de funciones, semana cerrada); aquí sólo
 * se ofrecen los botones que pueden servir y se muestra su respuesta tal cual, 409 incluido. Una incidencia es
 * el único mecanismo para justificar un día (ver `[RH.1.5]` en la fase).
 */
type FiltroEstado = 'por_calificar' | 'vigentes' | 'rechazadas' | 'anuladas' | 'todas';
const FILTROS: Array<{ value: FiltroEstado; label: string; statuses: string }> = [
  { value: 'por_calificar', label: 'Por calificar', statuses: 'capturada' },
  { value: 'vigentes', label: 'Cuentan', statuses: 'calificada,cerrada,auditada' },
  { value: 'rechazadas', label: 'Rechazadas', statuses: 'rechazada' },
  { value: 'anuladas', label: 'Anuladas', statuses: 'anulada' },
  { value: 'todas', label: 'Todas', statuses: 'todas' },
];

/** `[RH.18.1]` El formulario de captura y sus reglas por tipo viven en `incidencia-captura.ts` (los comparte la ficha). */

@Component({
  selector: 'app-rh-incidencias',
  standalone: true,
  imports: [CommonModule, FormsModule, SelectModule, InputTextModule, ButtonModule, LoadStateComponent, RhMarcoComponent, RhFirmasSemanaComponent, RhCapturaIncidenciaComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ri-page" [class.con-ficha]="!!sel()" [class.emb]="embebido()">
      <ng-template #botonesCabecera>
        <!-- [RH.13.5] Un solo primario: con la semana lista para cerrar, cerrar es el paso; capturar queda al lado. -->
        @if (puede.capturar()) {
          <p-button icon="pi pi-plus" label="Capturar incidencia" [outlined]="tocaCerrar()" [severity]="tocaCerrar() ? 'secondary' : null" (onClick)="abrirCaptura()" />
        }
        <p-button icon="pi pi-refresh" label="Actualizar" severity="secondary" [outlined]="true" [loading]="loading()" (onClick)="cargar()" />
      </ng-template>
      @if (embebido()) {
        <div class="ri-head-btns ri-emb-btns"><ng-container *ngTemplateOutlet="botonesCabecera" /></div>
      } @else {
        <app-rh-marco [barra]="false">
          <div acciones class="ri-head-btns"><ng-container *ngTemplateOutlet="botonesCabecera" /></div>
        </app-rh-marco>
      }
      <p class="ri-intro">Vacaciones, permisos, incapacidades, horas extra… Lo capturado no cuenta hasta que lo califica otra persona;
        al cerrar la semana para prenómina ya no se puede cambiar sin reabrirla.</p>

      <section class="ri-ctl" aria-label="Qué ver">
        <p-select [options]="sitios()" optionLabel="name" optionValue="code" [ngModel]="sitio()" (ngModelChange)="setSitio($event)"
                  placeholder="Sitio de checado" appendTo="body" ariaLabel="Sitio de checado" class="ri-sitio" />
        <div class="ri-semana" role="group" aria-label="Semana de nómina">
          <p-button icon="pi pi-chevron-left" [text]="true" severity="secondary" ariaLabel="Semana anterior" (onClick)="moverSemana(-7)" />
          <span class="mono">{{ etiqueta() }}</span>
          <p-button icon="pi pi-chevron-right" [text]="true" severity="secondary" ariaLabel="Semana siguiente" (onClick)="moverSemana(7)" />
        </div>
        @for (f of filtros; track f.value) {
          <button type="button" class="ri-chip" [class.on]="filtro() === f.value" (click)="setFiltro(f.value)">{{ f.label }}</button>
        }
      </section>

      <section class="ri-cierre" aria-label="Cierre de la semana">
        @if (cierreVigente(); as c) {
          <p><i class="pi pi-lock" aria-hidden="true"></i> Semana cerrada para prenómina@if (c.closed_by_name) { por {{ c.closed_by_name }} }
            · {{ c.summary?.incidencias ?? 0 }} incidencias · {{ c.summary?.faltas ?? 0 }} faltas.</p>
          @if (puede.cerrar()) {
            @if (modoReabrir()) {
              <input pInputText type="text" [ngModel]="motivo()" (ngModelChange)="motivo.set($event)" placeholder="Por qué se reabre (queda en el registro)" aria-label="Motivo para reabrir" />
              <p-button label="Reabrir" severity="danger" size="small" [disabled]="!motivo().trim()" [loading]="ocupado()" (onClick)="reabrir(c)" />
              <p-button label="Cancelar" [text]="true" size="small" (onClick)="modoReabrir.set(false)" />
            } @else {
              <p-button label="Reabrir semana" icon="pi pi-lock-open" [text]="true" size="small" (onClick)="modoReabrir.set(true); motivo.set('')" />
            }
          }
        } @else {
          <p><i class="pi pi-lock-open" aria-hidden="true"></i> Semana abierta.@if (!semanaTerminada()) { Se puede cerrar a partir del jueves siguiente. }</p>
          @if (puede.cerrar() && semanaTerminada()) {
            <p-button label="Cerrar semana para prenómina" icon="pi pi-lock" size="small" [loading]="ocupado()" (onClick)="cerrarSemana()" />
          }
        }
      </section>

      <!-- [RH.15.5] Con la semana cerrada, lo que sigue: que cada departamento y su jefe firmen la hoja (LFT 132-XXXIV). -->
      @if (cierreVigente(); as c) {
        @if (sitio(); as s) { <app-rh-firmas-semana [site]="s" [plaza]="nombreDe(s)" [semana]="jueves()" [cierre]="c.id" [puedeRegistrar]="puede.cerrar()" /> }
      }

      @if (sinId(); as lista) {
        <section class="ri-sinid" role="alert" aria-label="Gente sin identificar en la semana">
          <p><strong>{{ lista.length }} {{ lista.length === 1 ? 'persona checó' : 'personas checaron' }} esta semana sin estar identificada.</strong>
            Lo mejor es completarlas (ligar el número a su persona, con nombre completo y departamento) y volver a cerrar.</p>
          <ul>
            @for (p of lista.slice(0, visiblesSinId); track p.codigo) {
              <li><span class="mono">#{{ p.codigo }}</span> {{ p.nombre }} · {{ motivoDe(p) }} · {{ p.checadas }} checadas</li>
            }
            @if (lista.length > visiblesSinId) { <li>y {{ lista.length - visiblesSinId }} más</li> }
          </ul>
          <div class="ri-sinid-acc">
            <input pInputText type="text" [ngModel]="motivoSinId()" (ngModelChange)="motivoSinId.set($event)"
                   placeholder="Si hay que cerrar ya, escribe por qué (queda en el cierre)" aria-label="Por qué se cierra con gente sin identificar" />
            <p-button label="Cerrar de todos modos" severity="danger" size="small" [disabled]="motivoSinId().trim().length < motivoMinimo" [loading]="ocupado()" (onClick)="cerrarDeTodosModos()" />
            <p-button label="Cancelar" [text]="true" size="small" (onClick)="sinId.set(null)" />
          </div>
        </section>
      }

      @if (aviso(); as a) { <p class="ri-banner" [class.bad]="a.mal" role="status">{{ a.texto }}</p> }

      <app-rh-captura-incidencia [(form)]="form" [site]="sitio()" [tipos]="tipos()" [puedeCalificar]="puede.calificar()" (guardada)="capturada($event)" />

      <app-load-state [loading]="loading() && !lista().length" [error]="error()" [isEmpty]="!loading() && !error() && !lista().length"
                      emptyIcon="pi-file-edit" emptyTitle="No hay incidencias con este filtro" emptyHint="Prueba otra semana u otro estado." (retry)="cargar()">
        <div class="ri-body" [class.has-detail]="!!sel()">
          <section class="ri-list" aria-label="Incidencias">
            <div class="ri-wrap dt-scope">
              <table class="ri-table dt-stack">
                <thead><tr><th>Persona</th><th>Tipo</th><th>Periodo</th><th>Estado</th><th class="opc">Banderas</th><th class="opc">Capturó</th></tr></thead>
                <tbody>
                  @for (i of lista(); track i.id) {
                    <tr [class.sel]="sel()?.id === i.id" (click)="abrir(i)" tabindex="0" (keydown.enter)="abrir(i)">
                      <td class="dt-id" role="cell" data-label="Persona">
                        @if (i.person_name) { {{ i.person_name }} <span class="mono ri-cod">#{{ i.person_code }}</span> }
                        @else { <span class="mono">#{{ i.person_code }}</span> }
                      </td>
                      <td role="cell" data-label="Tipo"><b class="mono">{{ tipoDe(i)?.codigo ?? 'OTR' }}</b> {{ tipoDe(i)?.etiqueta ?? i.incident_type }}</td>
                      <td class="mono" role="cell" data-label="Periodo">{{ periodo(i) }}</td>
                      <td role="cell" data-label="Estado"><span class="pill" [attr.data-s]="i.status">{{ estadoLabel[i.status] }}</span></td>
                      <td class="opc" role="cell" data-label="Banderas">@for (b of i.banderas ?? []; track b) { <span class="flag" [title]="banderaLabel[b]">{{ banderaLabel[b] }}</span> }</td>
                      <td class="opc" role="cell" data-label="Capturó">{{ i.created_by_name || '—' }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </section>

          @if (sel(); as i) {
            <section class="ri-detail" aria-label="Ficha de la incidencia">
              <header class="ri-dhead">
                <div>
                  <h2>{{ tipoDe(i)?.etiqueta ?? i.incident_type }} · {{ i.person_name || '#' + i.person_code }}</h2>
                  <p class="mono">@if (i.person_name) { #{{ i.person_code }} · }{{ periodo(i) }} · <span class="pill" [attr.data-s]="i.status">{{ estadoLabel[i.status] }}</span></p>
                </div>
                <p-button icon="pi pi-times" [text]="true" severity="secondary" ariaLabel="Cerrar ficha" (onClick)="cerrar()" />
              </header>
              <dl class="ri-dl">
                @if (i.note) { <dt>Nota</dt><dd>{{ i.note }}</dd> }
                @if (i.minutes !== null) { <dt>{{ i.incident_type === 'horario_distinto' ? 'Entró a las' : 'Minutos' }}</dt><dd class="mono">{{ i.incident_type === 'horario_distinto' ? hhmm(i.minutes) : i.minutes }}</dd> }
                @if (i.incident_type === 'horario_distinto' && i.end_minutes != null) { <dt>Salió a las</dt><dd class="mono">{{ hhmm(i.end_minutes) }}</dd> }
                @if (i.incident_type === 'horario_distinto' && i.break_minutes != null) { <dt>Comida</dt><dd class="mono">{{ i.break_minutes }} min</dd> }
                @if (i.authorized_by_name) { <dt>Autorizó</dt><dd>{{ i.authorized_by_name }}</dd> }
                @if (llevaFolioImss(i.incident_type)) {
                  <dt>Folio del IMSS</dt>
                  <dd class="ri-folio">
                    @if (i.imss_folio) { <span class="mono">{{ i.imss_folio }}</span>@if (i.imss_case) { · {{ i.imss_case }} } }
                    @else { <span class="ri-falta">Falta para mandarla a NomiPAQ</span> }
                    @if (puedeFolio(i) && !folioForm()) {
                      <p-button [label]="i.imss_folio ? 'Corregir folio' : 'Agregar folio'" [text]="true" severity="secondary" size="small" (onClick)="abrirFolio(i)" />
                    }
                  </dd>
                }
                <dt>Capturó</dt><dd>{{ i.created_by_name || '—' }}</dd>
                @if (i.rated_by_name) { <dt>{{ i.status === 'rechazada' ? 'Rechazó' : 'Calificó' }}</dt><dd>{{ i.rated_by_name }}</dd> }
                @if (i.rejection_reason) { <dt>Motivo del rechazo</dt><dd>{{ i.rejection_reason }}</dd> }
                @if (i.audited_by_name) { <dt>Auditó</dt><dd>{{ i.audited_by_name }}@if (i.audit_note) { — {{ i.audit_note }} }</dd> }
                @if (i.voided_by_name) { <dt>Anuló</dt><dd>{{ i.voided_by_name }} — {{ i.void_reason }}</dd> }
              </dl>
              @if (folioForm(); as ff) {
                <div class="ri-motivo">
                  <label>Folio del IMSS <input pInputText [ngModel]="ff.folio" (ngModelChange)="folioForm.set({ folio: $event, caso: ff.caso })" placeholder="AB123456" autocomplete="off" maxlength="12" id="ri-folio" /></label>
                  <label>Incapacidad
                    <p-select [options]="casosImss" optionLabel="label" optionValue="value" [ngModel]="ff.caso" (ngModelChange)="folioForm.set({ folio: ff.folio, caso: $event })"
                              placeholder="Inicial o subsecuente" appendTo="body" ariaLabel="Incapacidad inicial o subsecuente" /></label>
                  <p-button label="Guardar folio" size="small" [disabled]="!ff.folio.trim() || !ff.caso" [loading]="ocupado()" (onClick)="guardarFolio(i)" />
                  <p-button label="Cancelar" [text]="true" size="small" [disabled]="ocupado()" (onClick)="folioForm.set(null)" />
                </div>
              }
              @if ((i.banderas ?? []).length) {
                <ul class="ri-flags">@for (b of i.banderas ?? []; track b) { <li>{{ banderaLabel[b] }}</li> }</ul>
              }

              @if (acciones(i).length) {
                <div class="ri-acciones">
                  @for (a of acciones(i); track a.accion) {
                    <p-button [label]="a.label" [severity]="a.peligro ? 'danger' : 'primary'" [outlined]="a.peligro" size="small"
                              [loading]="ocupado()" (onClick)="elegir(i, a.accion, a.motivo)" />
                  }
                </div>
              }
              @if (pendiente(); as p) {
                <div class="ri-motivo">
                  <label>{{ p.accion === 'auditar' ? 'Nota de auditoría (opcional)' : 'Motivo (queda en el registro)' }}
                    <input pInputText [ngModel]="motivo()" (ngModelChange)="motivo.set($event)" aria-label="Motivo" />
                  </label>
                  <p-button label="Confirmar" size="small" [disabled]="p.accion !== 'auditar' && !motivo().trim()" [loading]="ocupado()" (onClick)="ejecutar(i, p.accion)" />
                  <p-button label="Cancelar" [text]="true" size="small" (onClick)="pendiente.set(null)" />
                </div>
              }

              <h3>Bitácora</h3>
              <ol class="ri-log">
                @for (l of bitacora(); track $index) {
                  <li><span class="mono">{{ l.acted_at | date: 'd MMM HH:mm' }}</span> {{ l.action }}@if (l.actor_name) { · {{ l.actor_name }} }@if (l.detail) { — {{ l.detail }} }</li>
                } @empty { <li class="muted">Sin pasos registrados.</li> }
              </ol>
            </section>
          }
        </div>
      </app-load-state>
    </div>
  `,
  styles: [`
    :host { display: block; }
    .ri-page { display: flex; flex-direction: column; gap: var(--sp-4); padding: var(--sp-4); }
    .ri-page.emb { padding: 0; }
    .ri-emb-btns { display: flex; justify-content: flex-end; gap: var(--sp-2); flex-wrap: wrap; }
    .ri-intro { margin: 0; color: var(--text-muted); font-size: var(--fs-sm); max-width: 90ch; }
    .ri-head-btns { display: flex; gap: var(--sp-2); flex-wrap: wrap; }
    .ri-ctl { display: flex; gap: var(--sp-2); flex-wrap: wrap; align-items: center; }
    .ri-sitio { min-width: 200px; }
    .ri-semana { display: inline-flex; align-items: center; gap: var(--sp-1); border: 1px solid var(--border-color); border-radius: var(--r-md); padding: 0 var(--sp-1); background: var(--card-bg); }
    .ri-semana span { font-size: var(--fs-sm); color: var(--text-main); min-width: 12rem; text-align: center; }
    .ri-chip { border: 1px solid var(--border-color); background: var(--card-bg); color: var(--text-muted); border-radius: var(--r-pill); padding: 4px var(--sp-3); font-size: var(--fs-sm); cursor: pointer; }
    .ri-chip.on { border-color: var(--action); color: var(--text-main); background: var(--surface-selected-bg); }
    .ri-chip:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .ri-cierre { display: flex; flex-wrap: wrap; gap: var(--sp-2); align-items: center; padding: var(--sp-2) var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md); background: var(--surface-2); font-size: var(--fs-sm); }
    .ri-cierre p { margin: 0; color: var(--text-main); }
    .ri-cierre input { min-width: 18rem; }
    .ri-sinid { display: flex; flex-direction: column; gap: var(--sp-2); padding: var(--sp-2) var(--sp-3); border-radius: var(--r-md); background: var(--warn-soft-bg); color: var(--warn-soft-fg); font-size: var(--fs-sm); }
    .ri-sinid p, .ri-sinid ul { margin: 0; }
    .ri-sinid ul { padding-left: var(--sp-4); }
    .ri-sinid-acc { display: flex; flex-wrap: wrap; gap: var(--sp-2); align-items: center; }
    .ri-sinid-acc input { min-width: 22rem; flex: 1 1 22rem; }
    .ri-banner { margin: 0; padding: var(--sp-2) var(--sp-3); border-radius: var(--r-sm); font-size: var(--fs-sm); background: var(--ok-soft-bg); color: var(--ok-soft-fg); }
    .ri-banner.bad { background: var(--bad-soft-bg); color: var(--bad-soft-fg); }
    .ri-body { display: grid; grid-template-columns: 1fr; gap: var(--sp-4); align-items: start; }
    .ri-body.has-detail { grid-template-columns: minmax(0, 1.2fr) minmax(380px, 1fr); }
    .ri-list, .ri-detail { background: var(--card-bg); border: 1px solid var(--border-color); border-radius: var(--r-md); min-width: 0; }
    .ri-wrap { overflow: auto; max-height: calc(100vh - 360px); }
    .ri-table { width: 100%; border-collapse: collapse; font-size: var(--fs-sm); }
    .ri-table th { position: sticky; top: 0; background: var(--surface-2); text-align: left; font-weight: 600; color: var(--text-muted); font-size: var(--fs-micro); padding: var(--sp-2) var(--sp-3); white-space: nowrap; }
    .ri-table td { padding: var(--sp-2) var(--sp-3); border-top: 1px solid var(--border-color); color: var(--text-main); vertical-align: top; }
    .ri-table tbody tr { cursor: pointer; }
    .ri-table tbody tr:hover { background: var(--surface-hover-bg); }
    .ri-table tbody tr.sel { background: var(--surface-selected-bg); }
    .ri-table tbody tr:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
    .mono { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
    .ri-cod { color: var(--text-muted); font-size: var(--fs-xs); }
    .pill { display: inline-block; padding: 1px var(--sp-2); border-radius: var(--r-pill); font-size: var(--fs-xs); white-space: nowrap; background: var(--surface-2); color: var(--text-muted); }
    .pill[data-s='capturada'] { background: var(--warn-soft-bg); color: var(--warn-soft-fg); }
    .pill[data-s='calificada'], .pill[data-s='cerrada'], .pill[data-s='auditada'] { background: var(--ok-soft-bg); color: var(--ok-soft-fg); }
    .pill[data-s='rechazada'], .pill[data-s='anulada'] { background: var(--bad-soft-bg); color: var(--bad-soft-fg); }
    .flag { display: inline-block; margin: 0 var(--sp-1) var(--sp-1) 0; padding: 1px var(--sp-2); border-radius: var(--r-sm); font-size: var(--fs-xs); background: var(--warn-soft-bg); color: var(--warn-soft-fg); }
    .ri-detail { padding: var(--sp-4); position: sticky; top: var(--sp-4); max-height: calc(100vh - 2 * var(--sp-4)); overflow: auto; display: flex; flex-direction: column; gap: var(--sp-3); }
    .ri-dhead { display: flex; justify-content: space-between; gap: var(--sp-3); }
    .ri-dhead h2 { margin: 0; font: 700 var(--fs-h3)/1.25 var(--font-body); color: var(--text-main); }
    .ri-dhead p { margin: var(--sp-1) 0 0; font-size: var(--fs-xs); color: var(--text-muted); }
    .ri-dl { display: grid; grid-template-columns: max-content 1fr; gap: var(--sp-1) var(--sp-3); margin: 0; font-size: var(--fs-sm); }
    .ri-dl dt { color: var(--text-muted); }
    .ri-dl dd { margin: 0; color: var(--text-main); overflow-wrap: anywhere; }
    .ri-folio { display: flex; gap: var(--sp-2); align-items: center; flex-wrap: wrap; }
    .ri-falta { color: var(--text-main); font-weight: 600; }
    .ri-flags { margin: 0; padding-left: var(--sp-4); font-size: var(--fs-sm); color: var(--warn-soft-fg); }
    .ri-acciones { display: flex; gap: var(--sp-2); flex-wrap: wrap; }
    .ri-motivo { display: flex; gap: var(--sp-2); align-items: flex-end; flex-wrap: wrap; }
    .ri-motivo label { display: flex; flex-direction: column; gap: var(--sp-1); font-size: var(--fs-xs); color: var(--text-muted); flex: 1 1 16rem; }
    .ri-detail h3 { margin: 0; font-size: var(--fs-sm); font-weight: 700; color: var(--text-main); }
    .ri-log { margin: 0; padding-left: var(--sp-4); font-size: var(--fs-xs); color: var(--text-main); display: flex; flex-direction: column; gap: var(--sp-1); }
    .muted { color: var(--text-muted); }
    .ri-body.has-detail .opc { display: none; }
    @media (max-width: 68.75rem) {
      .ri-body.has-detail { grid-template-columns: 1fr; }
      .ri-body.has-detail .ri-list { display: none; }
      .ri-detail { position: static; max-height: none; }
    }
    @media (max-width: 40rem) {
      .ri-page { padding: var(--sp-3); }
      .ri-cierre input { min-width: 0; flex: 1 1 100%; }
      .ri-sinid-acc input { min-width: 0; flex: 1 1 100%; }
      .ri-wrap { max-height: none; }
    }
  `],
})
export class RhIncidenciasComponent implements OnInit {
  /**
   * `[RH.13.5]` Dentro del panel de Asistencia: sin el encabezado ni las pestañas (ya están detrás del panel) y sin el
   * margen de página. Su ruta propia (`/rh/incidencias`) sólo queda para quien no ve Asistencia.
   */
  readonly embebido = input(false);
  private readonly api = inject(RhService);
  private readonly perms = inject(PermissionsService);
  private readonly route = inject(ActivatedRoute);
  /** `[RH.1.7c]` La plaza y la semana que se estaban viendo en las otras pestañas. */
  private readonly est = inject(RhAsistenciaEstado);

  readonly filtros = FILTROS;
  readonly estadoLabel = ESTADO_INCIDENCIA_LABEL;
  readonly banderaLabel = BANDERA_LABEL;

  readonly sitios = signal<HrSiteDto[]>([]);
  /** `[RH.15.11]` La plaza se NOMBRA (la hoja de QR que se imprime la lleva). Sin nombre conocido, el código tal cual. */
  nombreDe(code: string): string { return this.sitios().find((x) => x.code === code)?.name || code; }
  readonly sitio = signal<string | null>(null);
  readonly jueves = signal(juevesDeLaSemana(hoyEnMexico()));
  readonly filtro = signal<FiltroEstado>('por_calificar');
  readonly tipos = signal<HrTipoIncidenciaDto[]>([]);
  readonly lista = signal<HrIncidenciaDto[]>([]);
  readonly cierres = signal<HrCierreDto[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly sel = signal<HrIncidenciaDto | null>(null);
  readonly bitacora = signal<HrPasoIncidenciaDto[]>([]);
  readonly form = signal<FormCaptura | null>(null);
  readonly ocupado = signal(false);
  readonly aviso = signal<{ texto: string; mal: boolean } | null>(null);
  readonly pendiente = signal<{ accion: HrAccionIncidencia } | null>(null);
  /** `[NE.4.3]` El folio del IMSS que se está escribiendo (null = cerrado). */
  readonly folioForm = signal<{ folio: string; caso: '' | 'inicial' | 'subsecuente' } | null>(null);
  readonly llevaFolioImss = llevaFolioImss;
  readonly casosImss = CASOS_IMSS;
  readonly motivo = signal('');
  readonly modoReabrir = signal(false);
  /** `[RH.1.6b]` La gente sin identificar que frenó el cierre (del 409), y el motivo para cerrar igual. */
  readonly sinId = signal<HrSinIdentificarDto[] | null>(null);
  readonly motivoSinId = signal('');
  readonly visiblesSinId = SIN_ID_VISIBLES;
  readonly motivoMinimo = MOTIVO_SIN_ID_MINIMO;

  readonly puede = {
    capturar: computed(() => this.perms.has(Permission.HR_INCIDENTS_CAPTURAR)),
    calificar: computed(() => this.perms.has(Permission.HR_INCIDENTS_CALIFICAR)),
    auditar: computed(() => this.perms.has(Permission.HR_INCIDENTS_AUDITAR)),
    cerrar: computed(() => this.perms.has(Permission.HR_PERIOD_CLOSE)),
  };

  readonly etiqueta = computed(() => etiquetaSemana(this.jueves()));
  /** Sólo se cierra lo que ya pasó: el miércoles que cierra la semana tiene que ser antes de hoy. */
  readonly semanaTerminada = computed(() => sumarDias(this.jueves(), 6) < hoyEnMexico());
  readonly cierreVigente = computed(() => this.cierres().find((c) => c.vigente && c.period_start === this.jueves()) ?? null);
  /** `[RH.13.5]` La semana ya terminó, sigue abierta y quien ve puede cerrarla: ése es el paso que toca. */
  readonly tocaCerrar = computed(() => this.puede.cerrar() && this.semanaTerminada() && !this.cierreVigente());
  private readonly tiposPorClave = computed(() => new Map(this.tipos().map((t) => [t.tipo, t])));

  ngOnInit(): void {
    const q = this.route.snapshot?.queryParamMap;
    const siteQ = q?.get('site');
    const desdeQ = q?.get('desde');
    // `[NE.4.3]` Desde el lote para NomiPAQ: abre la incidencia que pide su folio. Lo del lote ya cuenta.
    this.abrirId = q?.get('abrir') || null;
    if (this.abrirId) this.filtro.set('vigentes');
    // `[RH.13.5]` Si llega con otra semana (una liga vieja, la captura de un día), el fondo de Asistencia también va a
    // esa semana: el panel y lo que hay detrás hablan de la misma.
    if (desdeQ) { this.jueves.set(juevesDeLaSemana(desdeQ)); this.est.irASemana(this.jueves()); }
    else if (this.est.sitio()) this.jueves.set(this.est.modoHoy() ? juevesDeLaSemana(this.est.hoy()) : this.est.jueves());
    this.api.tiposIncidencia().subscribe({ next: (t) => this.tipos.set(t), error: () => this.tipos.set([]) });
    this.api.sitios().subscribe({
      next: (s) => {
        const activos = s.filter((x) => x.is_active);
        this.sitios.set(activos);
        const previo = this.est.sitio();
        const inicial = siteQ && activos.some((x) => x.code === siteQ) ? siteQ
          : previo && activos.some((x) => x.code === previo) ? previo : activos[0]?.code ?? null;
        this.sitio.set(inicial);
        if (inicial) this.cargar();
        if (q?.get('nueva') === '1') this.abrirCaptura(q.get('persona') ?? '', desdeQ ?? '');
      },
      error: (e) => this.error.set(rhError(e, 'No se pudieron leer los sitios de checado.')),
    });
  }

  private seq = 0;
  /** La incidencia que pidió abrir la liga (`?abrir=`), una sola vez. */
  private abrirId: string | null = null;
  cargar(): void {
    const site = this.sitio();
    if (!site) return;
    this.sinId.set(null);
    const mi = ++this.seq;
    const statuses = FILTROS.find((f) => f.value === this.filtro())?.statuses;
    this.loading.set(true);
    this.error.set(null);
    this.api.incidencias({ site_code: site, date_from: this.jueves(), date_to: sumarDias(this.jueves(), 6), statuses }).subscribe({
      next: (l) => {
        if (mi !== this.seq) return;
        this.lista.set(l);
        this.loading.set(false);
        this.est.refrescarIncidencias();
        const s = this.sel();
        if (s) this.sel.set(l.find((x) => x.id === s.id) ?? null);
        if (this.abrirId) {
          const pedida = l.find((x) => x.id === this.abrirId);
          this.abrirId = null;
          if (pedida) this.abrir(pedida);
        }
      },
      error: (e) => { if (mi !== this.seq) return; this.error.set(rhError(e, 'No se pudieron leer las incidencias.')); this.loading.set(false); },
    });
    this.api.cierres(site).subscribe({ next: (c) => this.cierres.set(c), error: () => this.cierres.set([]) });
  }

  setSitio(s: string): void { this.sitio.set(s); this.sel.set(null); this.est.setSitio(s); this.cargar(); }
  setFiltro(f: FiltroEstado): void { this.filtro.set(f); this.cargar(); }
  moverSemana(d: number): void { this.jueves.set(sumarDias(this.jueves(), d)); this.sel.set(null); this.est.irASemana(this.jueves()); this.cargar(); }

  abrir(i: HrIncidenciaDto): void {
    this.sel.set(i);
    this.pendiente.set(null);
    this.folioForm.set(null);
    this.bitacora.set([]);
    this.api.bitacora(i.id).subscribe({ next: (b) => this.bitacora.set(b), error: () => this.bitacora.set([]) });
  }
  cerrar(): void { this.sel.set(null); this.pendiente.set(null); this.folioForm.set(null); }

  /** `[NE.4.3]` El folio se agrega o corrige aunque la semana esté cerrada (no cambia la asistencia); no en una quitada. */
  puedeFolio(i: HrIncidenciaDto): boolean {
    return (this.puede.capturar() || this.puede.calificar()) && i.status !== 'anulada' && i.status !== 'rechazada';
  }
  abrirFolio(i: HrIncidenciaDto): void {
    this.folioForm.set({ folio: i.imss_folio ?? '', caso: i.imss_case ?? '' });
    setTimeout(() => document.getElementById('ri-folio')?.focus());
  }
  guardarFolio(i: HrIncidenciaDto): void {
    const ff = this.folioForm();
    if (!ff || !ff.caso || this.ocupado()) return;
    this.ocupado.set(true);
    this.aviso.set(null);
    this.api.completarFolio(i.id, { imss_folio: ff.folio, imss_case: ff.caso }).subscribe({
      next: (n) => {
        this.ocupado.set(false);
        this.folioForm.set(null);
        this.aviso.set({ texto: 'Folio del IMSS guardado.', mal: false });
        this.abrir(n);
        this.cargar();
      },
      error: (e) => { this.ocupado.set(false); this.aviso.set({ texto: rhError(e, 'No se pudo guardar el folio. Nada cambió.'), mal: true }); },
    });
  }

  tipoDe(i: HrIncidenciaDto): HrTipoIncidenciaDto | undefined { return this.tiposPorClave().get(i.incident_type); }
  periodo(i: HrIncidenciaDto): string { return i.date_from === i.date_to ? fechaCorta(i.date_from) : `${fechaCorta(i.date_from)} – ${fechaCorta(i.date_to)}`; }
  hhmm(min: number | null): string { return min == null ? '—' : `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`; }

  /**
   * Los botones que PUEDEN servir. El servidor vuelve a decidir (y responde con su motivo): esto sólo evita
   * ofrecer lo que de seguro rebota. Auditar no se ofrece a quien capturó o calificó — el servidor y la base
   * lo impiden igual, pero un botón que siempre falla enseña a desconfiar de todos.
   */
  acciones(i: HrIncidenciaDto): Array<{ accion: HrAccionIncidencia; label: string; motivo: boolean; peligro: boolean }> {
    const out: Array<{ accion: HrAccionIncidencia; label: string; motivo: boolean; peligro: boolean }> = [];
    const califica = this.puede.calificar();
    if (i.status === 'capturada' && califica) {
      out.push({ accion: 'calificar', label: 'Calificar', motivo: false, peligro: false });
      out.push({ accion: 'rechazar', label: 'Rechazar', motivo: true, peligro: true });
    }
    if ((i.status === 'capturada' && (califica || this.puede.capturar())) || (i.status === 'calificada' && califica)) {
      out.push({ accion: 'anular', label: 'Quitar', motivo: true, peligro: true });
    }
    if (i.status === 'cerrada' && this.puede.auditar()) out.push({ accion: 'auditar', label: 'Auditar', motivo: true, peligro: false });
    return out;
  }

  elegir(i: HrIncidenciaDto, accion: HrAccionIncidencia, conMotivo: boolean): void {
    this.motivo.set('');
    if (conMotivo) { this.pendiente.set({ accion }); return; }
    this.ejecutar(i, accion);
  }

  ejecutar(i: HrIncidenciaDto, accion: HrAccionIncidencia): void {
    this.ocupado.set(true);
    this.aviso.set(null);
    this.api.paso(i.id, accion, this.motivo().trim()).subscribe({
      next: (n) => {
        this.ocupado.set(false);
        this.pendiente.set(null);
        this.sel.set(n);
        this.aviso.set({ texto: `Listo: la incidencia quedó ${this.estadoLabel[n.status].toLowerCase()}.`, mal: false });
        this.abrir(n);
        this.cargar();
      },
      error: (e) => { this.ocupado.set(false); this.aviso.set({ texto: rhError(e, 'No se pudo completar el paso.'), mal: true }); },
    });
  }

  abrirCaptura(persona = '', desde = ''): void {
    this.aviso.set(null);
    this.form.set(formNuevo(persona, desde));
  }

  /** Lo que se manda al servidor; público para que la prueba verifique QUÉ se envía (vive en `incidencia-captura.ts`). */
  cuerpoCaptura(f: FormCaptura, site: string): HrCapturaIncidenciaBody { return cuerpoCaptura(f, site); }

  deUnDia(tipo: string): boolean { return deUnDia(tipo); }
  notaObligatoria(tipo: string): boolean { return notaObligatoria(tipo); }
  etiquetaNota(tipo: string): string { return etiquetaNota(tipo); }
  conAutorizacion(tipo: string): boolean { return conAutorizacion(tipo); }

  /** `[RH.18.1]` La captura compartida guardó: se dice si ya cuenta y se vuelve a leer la lista. */
  capturada(n: HrIncidenciaDto): void {
    this.aviso.set({ texto: n.status === 'calificada' ? 'Guardada y calificada: ya cuenta en la asistencia.' : 'Guardada. Cuenta cuando otra persona la califique.', mal: false });
    this.cargar();
  }

  cerrarSemana(): void {
    const site = this.sitio();
    if (!site) return;
    this.ocupado.set(true);
    this.aviso.set(null);
    this.api.cerrarSemana(site, this.jueves()).subscribe({
      next: () => { this.ocupado.set(false); this.aviso.set({ texto: 'Semana cerrada: se guardó la foto para prenómina.', mal: false }); this.cargar(); },
      error: (e) => {
        this.ocupado.set(false);
        // Gente que checó sin estar identificada: se dice quién, y sólo se cierra con motivo.
        const lista = sinIdentificarDe(e);
        if (lista) { this.sinId.set(lista); this.motivoSinId.set(''); return; }
        this.aviso.set({ texto: rhError(e, 'No se pudo cerrar la semana.'), mal: true });
      },
    });
  }

  cerrarDeTodosModos(): void {
    const site = this.sitio();
    const lista = this.sinId();
    const motivo = this.motivoSinId().trim();
    if (!site || !lista || motivo.length < MOTIVO_SIN_ID_MINIMO) return;
    this.ocupado.set(true);
    this.aviso.set(null);
    this.api.cerrarSemana(site, this.jueves(), { motivo }).subscribe({
      next: () => {
        this.ocupado.set(false);
        this.aviso.set({ texto: `Semana cerrada, con ${lista.length} sin identificar anotados en el cierre.`, mal: false });
        this.cargar();
      },
      error: (e) => { this.ocupado.set(false); this.aviso.set({ texto: rhError(e, 'No se pudo cerrar la semana.'), mal: true }); },
    });
  }

  /** Por qué no está identificada, en palabras. */
  motivoDe(p: HrSinIdentificarDto): string {
    if (p.sinFicha) return 'sin ficha';
    return [p.sinNombre ? 'sin nombre completo' : '', p.sinDepartamento ? 'sin departamento' : ''].filter(Boolean).join(', ');
  }

  reabrir(c: HrCierreDto): void {
    this.ocupado.set(true);
    this.aviso.set(null);
    this.api.reabrirSemana(c.id, this.motivo().trim()).subscribe({
      next: () => { this.ocupado.set(false); this.modoReabrir.set(false); this.aviso.set({ texto: 'Semana reabierta. La foto anterior se conserva.', mal: false }); this.cargar(); },
      error: (e) => { this.ocupado.set(false); this.aviso.set({ texto: rhError(e, 'No se pudo reabrir la semana.'), mal: true }); },
    });
  }
}
