import { ChangeDetectionStrategy, Component, ElementRef, HostListener, OnDestroy, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SelectModule } from 'primeng/select';
import { InputTextModule } from 'primeng/inputtext';
import { ButtonModule } from 'primeng/button';
import { CheckboxModule } from 'primeng/checkbox';
import {
  HR_ESTILOS_LIDERAZGO, hrResultadoLiderazgo, type HrAptitudesEvalGuardada, type HrPedirDocumentosResultadoDto,
  type HrCandidatoEdicion, type HrCandidatoFichaDto, type HrCasilleroDto, type HrDocumentoDto, type HrLigaCreadaDto, type HrTalentCanal,
  type HrTalentEtapa, type HrTalentTipoEvento,
  HR_INTEGRITEST, HR_NO_APTO_PREFIJO, HR_STABILITEST, hrDeclaroQueSi, hrDetalleRespuesta, hrInterpretarHrAvatar, hrPsicoCapturada,
  hrRiesgoPsicometrico, type HrConversacionBotDto, type HrIntegritest, type HrPsicometricasBody, type HrPsicoTests, type HrStabilitest,
} from '@megadulces/contracts';
import { ReclutamientoService, motivosSinMinimos } from '../reclutamiento.service';
import { rhError } from '../rh.service';
import {
  CANALES, ETAPAS, ETAPAS_DEL_FLUJO, MAX_DOCUMENTO_BYTES, TIPOS_EVENTO, etapaLabel, fechaHoraMx, fechaMx, leerComoDataUri,
  ligaLlamar, ligaWhatsapp, siguienteEtapa, telefono,
} from '../reclutamiento-formato';
import { HORAS_ENTREVISTA, MOTIVOS_CIERRE, diasParaAgendar, planDe, respuestasDe, sinAvanzar, type Paso, type RespuestaId } from '../hoy-formato';
import { FalloDePlan, GuardadoDiferido, ejecutarPlan } from '../guardado-diferido';

/**
 * `[RH.17.7]` Lo que dice cada respuesta de «¿Qué pasó?» en la ficha. Los TÍTULOS son los de «Hoy» (`respuestasDe`), la
 * misma palabra en las dos pantallas; la ayuda cambia porque aquí NO mueven de etapa: para eso está «Pasar a», arriba
 * (un solo botón que cambia la etapa, y el freno de lo mínimo de [RH.27.1] se queda en un solo camino).
 */
const AYUDA_FICHA: Partial<Record<RespuestaId, string>> = {
  interesa: 'Se anota el contacto', no_contesto: 'Cuenta como intento en «Hoy»', agendo: 'Eliges el día y la hora',
};
/** Lo que se guarda a los 5 s, salvo «Deshacer». Lleva el id: la ficha se reusa al cambiar de persona. */
interface PorGuardarFicha { id: string; nombre: string; plan: Paso[] }

/** Un renglón de la historia: los eventos y los cambios de etapa, juntos y en orden. */
export interface RenglonHistoria { cuando: string; texto: string; quien: string | null; tipo: 'etapa' | 'evento'; detalle: string | null; deOtroRegistro: boolean }

/** Junta eventos y pasos de etapa en una sola línea de tiempo, del más reciente al más viejo. */
export function historiaDe(f: HrCandidatoFichaDto): RenglonHistoria[] {
  const pasos: RenglonHistoria[] = f.transiciones.map((t) => ({
    cuando: t.changed_at, tipo: 'etapa', quien: t.changed_by_name,
    texto: `${etapaLabel(t.stage_from)} → ${etapaLabel(t.stage_to)}`,
    detalle: t.hours_in_from != null ? `${Math.round(t.hours_in_from * 10) / 10} h en la etapa anterior` : null,
    deOtroRegistro: t.candidate_id !== f.id,
  }));
  const eventos: RenglonHistoria[] = f.eventos.map((e) => ({
    cuando: e.occurred_at, tipo: 'evento', quien: e.actor_name,
    texto: TIPOS_EVENTO.find((x) => x.value === e.event_type)?.label ?? e.event_type,
    detalle: [CANALES.find((c) => c.value === e.channel)?.label ?? e.channel, e.note].filter(Boolean).join(' · ') || null,
    deOtroRegistro: e.candidate_id !== f.id,
  }));
  return [...pasos, ...eventos].sort((a, b) => (a.cuando < b.cuando ? 1 : a.cuando > b.cuando ? -1 : 0));
}

/** El expediente por casillero: lo vigente de cada uno, si falta, y lo que no cae en ningún casillero. */
export function expedienteDe(docs: HrDocumentoDto[], casilleros: HrCasilleroDto[], faltantes: string[]):
  { filas: Array<{ casillero: HrCasilleroDto; docs: HrDocumentoDto[]; falta: boolean }>; otros: HrDocumentoDto[]; retirados: HrDocumentoDto[] } {
  const vigentes = docs.filter((d) => d.vigente);
  const conocidos = new Set(casilleros.map((c) => c.key));
  return {
    filas: casilleros.map((c) => ({ casillero: c, docs: vigentes.filter((d) => d.slot === c.key), falta: faltantes.includes(c.key) })),
    otros: vigentes.filter((d) => !d.slot || !conocidos.has(d.slot)),
    retirados: docs.filter((d) => !d.vigente),
  };
}

/**
 * `[RH.3.3.4b]` Lo que se le puede pedir por WhatsApp: todo el expediente menos el CV (ya lo mandó al postularse) y el
 * reporte de la prueba (lo manda el proveedor, no el candidato).
 */
export function pediblesDe(casilleros: HrCasilleroDto[]): HrCasilleroDto[] {
  return casilleros.filter((c) => c.key !== 'cv' && c.key !== 'midot');
}

/**
 * `[RH.3.3.4b]` El texto para pedírselos por otro medio cuando no se le puede escribir por WhatsApp: no dice «envíalos
 * aquí» (se pega en otro chat), le dice a qué número escribir para que el bot los reciba.
 */
export function listaParaCopiar(etiquetas: string[]): string {
  return `Para continuar con tu proceso necesitamos estos documentos: ${etiquetas.join(', ')}. `
    + 'Mándalos como foto o PDF al WhatsApp de reclutamiento de MegaDulces (escríbenos «hola» y te digo cuáles faltan).';
}

type Accion = null | 'no_rehire' | 'spam' | 'papelera' | 'retirar' | 'fusionar' | 'editar' | 'pedir_docs' | 'no_apto' | 'psico';

/** `[RH.28.5]` El formulario de psicométricas: HR Avatar como texto para validarlo al guardar. */
export interface FormPsico { integritest: HrIntegritest | null; stabilitest: HrStabilitest | null; hrAvatar: string }

/**
 * `[RH.28.5]` Lo que se manda: sólo lo que cambió contra lo guardado (el servidor no toca lo que no viene). HR Avatar
 * vacío = borrarlo; fuera de 0–100 o que no es número → `error`, y no se manda nada.
 */
export function cambiosPsico(antes: HrPsicoTests | null, f: FormPsico): { body: HrPsicometricasBody } | { error: string } {
  const body: HrPsicometricasBody = {};
  if ((f.integritest || null) !== (antes?.integritest || null)) body.integritest = f.integritest || null;
  if ((f.stabilitest || null) !== (antes?.stabilitest || null)) body.stabilitest = f.stabilitest || null;
  const t = String(f.hrAvatar ?? '').trim().replace(',', '.');
  const n = t === '' ? null : Number(t);
  if (n !== null && (!Number.isFinite(n) || n < 0 || n > 100)) return { error: 'HR Avatar es un número de 0 a 100.' };
  if (n !== (typeof antes?.hrAvatar === 'number' ? antes.hrAvatar : null)) body.hr_avatar = n;
  return Object.keys(body).length ? { body } : { error: 'No cambiaste nada.' };
}

/**
 * Fase RH · `[RH.2.3]` — la FICHA de un candidato, dentro del panel lateral de Candidatos. Todo lo que RH hace con
 * una persona sale de aquí: mover de etapa, registrar un contacto, marcarla, mandarla a la papelera, completar
 * su expediente y fusionar registros duplicados.
 *
 * Reglas que se ven en pantalla porque el servidor las exige: la lista negra pide motivo; retirar un documento
 * pide motivo y no lo borra; fusionar sólo rellena lo que falta (nunca pisa un dato).
 */
@Component({
  selector: 'app-rh-candidato-ficha',
  standalone: true,
  imports: [FormsModule, SelectModule, InputTextModule, ButtonModule, CheckboxModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let f = ficha();
    <div class="cf">
      <!-- [RH.17.7] R2 · D4: llamar o escribirle sin copiar el número, como en «Hoy». En la ficha, no en el encabezado del panel (compartido). -->
      @if (f.phone) {
        <div class="cf-contacto">
          <a class="cf-tel" [href]="ligaLlamar(f.phone)"><i class="pi pi-phone" aria-hidden="true"></i> Llamar · <span class="mono">{{ telefono(f.phone) }}</span></a>
          <a class="cf-tel" [href]="ligaWhatsapp(f.phone)" target="_blank" rel="noopener"><i class="pi pi-whatsapp" aria-hidden="true"></i> WhatsApp</a>
        </div>
      }
      <div class="cf-marcas">
        <span class="pill" data-t="etapa">{{ etapaLabel(f.stage) }}</span>
        @if (noApto()) { <span class="pill" data-t="mal">No apto</span> }
        @else if (f.no_rehire) { <span class="pill" data-t="mal" title="{{ f.no_rehire_reason }}">No recontratable</span> }
        @if (reingreso()) { <span class="pill" data-t="aviso">Ya trabajó aquí</span> }
        @if (familiar()) { <span class="pill" data-t="aviso">Familiar en la empresa</span> }
        @if (f.is_spam) { <span class="pill" data-t="aviso">Spam</span> }
        @if (f.deleted_at) { <span class="pill" data-t="gris">En la papelera</span> }
        @if (!f.has_cv) { <span class="pill" data-t="aviso">Sin CV</span> }
      </div>

      @if (aviso(); as a) {
        <p class="cf-banner" [class.bad]="a.mal" role="status">{{ a.texto }}
          @if (a.deshacer) { <button type="button" class="cf-deshacer" (click)="deshacer()">Deshacer</button> }</p>
      }

      @if (f.no_rehire) {
        @if (noApto()) {
          <p class="cf-alerta" role="note"><b>No apto para el puesto.</b> {{ motivoNoApto() }}
            <small>— {{ f.no_rehire_by_name || 'RH' }}, {{ fechaMx(f.no_rehire_at) }} · no vuelve a entrar al proceso</small></p>
        } @else {
          <p class="cf-alerta" role="note"><b>No vuelve a entrar.</b> {{ f.no_rehire_reason }}
            <small>— {{ f.no_rehire_by_name || 'RH' }}, {{ fechaMx(f.no_rehire_at) }}</small></p>
        }
      }
      <!-- [RH.28.4] Lo que pedía Mega Talento: que se vea sin buscarlo. Con la regla de allá («no», «ninguno»… es no;
           vacío es «no se le preguntó»). -->
      @if (reingreso() || familiar()) {
        <div class="cf-avisos" role="note" aria-label="Avisos de la postulación">
          @if (reingreso()) { <p><b>Ya trabajó aquí:</b> {{ detalle(f.rehire_note) }}</p> }
          @if (familiar()) { <p><b>Familiar o pareja en la empresa:</b> {{ detalle(f.relative_in_company) }}</p> }
        </div>
      }
      @if (f.mismo_telefono.length) {
        <section class="cf-sec" aria-label="Otros registros con el mismo teléfono">
          <h3>Mismo teléfono</h3>
          <p class="cf-nota">Puede ser la misma persona registrada dos veces (el bot y el portal la abren por separado).</p>
          <ul class="cf-lista">
            @for (m of f.mismo_telefono; track m.id) {
              <li>
                <span>{{ m.full_name || 'Sin nombre' }} <small>· alta {{ fechaMx(m.created_at) }}</small>
                  @if (m.no_rehire) { <span class="pill" data-t="mal">No recontratable</span> }</span>
                @if (gestiona() && !f.deleted_at) {
                  @if (accion() === 'fusionar' && objetivo() === m.id) {
                    <span class="cf-confirma">¿Fusionar en esta ficha? Sólo se rellenan los datos que aquí faltan.
                      <p-button label="Sí, fusionar" size="small" [loading]="ocupado()" (onClick)="fusionar(m.id)" />
                      <p-button label="No" size="small" [text]="true" severity="secondary" (onClick)="cerrarAccion()" /></span>
                  } @else {
                    <p-button label="Fusionar aquí" size="small" [text]="true" (onClick)="abrirAccion('fusionar', m.id)" />
                  }
                }
              </li>
            }
          </ul>
        </section>
      }

      <section class="cf-sec" aria-label="Etapa">
        <h3>Etapa</h3>
        <ol class="cf-pasos">
          @for (e of flujo; track e.id; let i = $index) {
            <li [attr.data-estado]="estadoPaso(e.id)">{{ i + 1 }}. {{ e.corto }}</li>
          }
        </ol>
        @if (gestiona() && !f.deleted_at) {
          <div class="cf-fila">
            @if (siguiente(); as s) {
              <p-button [label]="'Pasar a ' + etapaLabel(s)" size="small" [loading]="ocupado()" (onClick)="mover(s)" />
            }
            <!-- [RH.17.7] R2 · D1: «Rechazar…» con motivos de un clic (puede volver a postularse) y, aparte, «No apto» (no vuelve a
                 entrar). Un solo control destructivo junto al principal; <details> nativo para que todo siga en el DOM. -->
            @if (f.stage !== 'rechazado' || !noApto()) {
              <details class="cf-desp" #rech [open]="rechazarAbierto()" (toggle)="rechazarAbierto.set(rech.open)">
                <summary class="cf-sum">{{ f.stage === 'rechazado' ? 'Marcar no apto…' : 'Rechazar…' }}</summary>
                <div class="cf-panel" role="group" aria-label="Rechazar">
                  @if (f.stage !== 'rechazado') {
                    <p class="cf-nota">¿Por qué? Un clic y queda en su historia. Puede volver a postularse.</p>
                    <div class="cf-fila cf-motivos">
                      @for (m of motivos; track m) { <p-button [label]="m" size="small" severity="secondary" [outlined]="true" [disabled]="bloqueado()" (onClick)="rechazar(m)" /> }
                    </div>
                    <div class="cf-fila">
                      <input pInputText class="cf-otro" [ngModel]="otroMotivo()" (ngModelChange)="otroMotivo.set($event)" placeholder="Otro motivo" aria-label="Otro motivo" />
                      <p-button label="Rechazar con este motivo" size="small" severity="secondary" [disabled]="otroMotivo().trim().length < 3 || bloqueado()" (onClick)="rechazar(otroMotivo().trim())" />
                    </div>
                  }
                  <!-- [RH.28.6] (RH, 24-nov) Descartado del todo, con su motivo. -->
                  @if (!noApto() && accion() !== 'no_apto') {
                    <p class="cf-nota">Si no debe volver a entrar al proceso:</p>
                    <div class="cf-fila"><p-button label="No apto para el puesto" icon="pi pi-ban" size="small" severity="danger" [outlined]="true" (onClick)="abrirAccion('no_apto')" /></div>
                  }
                </div>
              </details>
            }
            <details class="cf-desp" #mas [open]="masAbierto() || accionEnMas()" (toggle)="masAbierto.set(mas.open)">
              <summary class="cf-sum">Más</summary>
              <div class="cf-panel" role="group" aria-label="Más acciones">
                <div class="cf-fila">
                  <p-select [options]="opcionesEtapa()" optionLabel="label" optionValue="id" [ngModel]="etapaElegida()" (ngModelChange)="etapaElegida.set($event)"
                            placeholder="Otra etapa…" appendTo="body" ariaLabel="Mover a otra etapa" />
                  <p-button label="Mover" size="small" severity="secondary" [outlined]="true" [disabled]="!etapaElegida()" [loading]="ocupado()"
                            (onClick)="mover(etapaElegida()!)" />
                </div>
                @if (accion() === 'no_rehire' || accion() === 'spam') {
                  <div class="cf-form" role="group" [attr.aria-label]="accion() === 'spam' ? 'Spam' : 'No recontratable'">
                    <label>{{ textoMotivo() }} <input pInputText [ngModel]="motivo()" (ngModelChange)="motivo.set($event)" /></label>
                    <div class="cf-fila">
                      <p-button [label]="textoConfirmar()" size="small" [severity]="marcando() ? 'danger' : 'secondary'"
                                [disabled]="marcando() && accion() === 'no_rehire' && motivo().trim().length < 3" [loading]="ocupado()" (onClick)="marcar()" />
                      <p-button label="Cancelar" size="small" [text]="true" severity="secondary" (onClick)="cerrarAccion()" />
                    </div>
                  </div>
                } @else if (accion() === 'papelera') {
                  <div class="cf-fila" role="group" aria-label="Mandar a la papelera">
                    <p-button label="Cerrar seguimiento" size="small" severity="secondary" [loading]="ocupado()" (onClick)="papelera('cierre_seguimiento')" />
                    <p-button label="Mandar a la papelera" size="small" severity="secondary" [outlined]="true" [loading]="ocupado()" (onClick)="papelera('manual')" />
                    <p-button label="Cancelar" size="small" [text]="true" severity="secondary" (onClick)="cerrarAccion()" />
                  </div>
                } @else {
                  <div class="cf-fila">
                    <p-button [label]="noApto() ? 'Quitar «no apto»' : f.no_rehire ? 'Quitar no recontratable' : 'No recontratable'" size="small" severity="secondary" [outlined]="true" (onClick)="abrirAccion('no_rehire')" />
                    <p-button [label]="f.is_spam ? 'Sacar de spam' : 'Spam'" size="small" severity="secondary" [outlined]="true" (onClick)="abrirAccion('spam')" />
                    <p-button label="Papelera" size="small" severity="secondary" [text]="true" (onClick)="abrirAccion('papelera')" />
                  </div>
                }
              </div>
            </details>
          </div>
          <!-- [RH.27.1] (RH, 2026-12-04: «No dejar filtrar sin CV») El servidor frena el avance sin lo mínimo; aquí se dice qué
               falta y RH decide. Pasarlo de todos modos deja una nota con su nombre (puede traer el CV impreso). -->
          @if (pideConfirmar(); as p) {
            <div class="cf-form" role="group" aria-label="Le falta lo mínimo para avanzar">
              <p class="cf-alerta" role="alert"><b>Le falta lo mínimo para pasar a {{ etapaLabel(p.stage) }}:</b> {{ p.motivos.join(' ') }}</p>
              <p class="cf-nota">Si tienes una razón (por ejemplo, trajo su CV impreso), puedes pasarlo de todos modos: queda anotado en su historia con tu nombre.</p>
              <div class="cf-fila">
                <p-button label="Pasarlo de todos modos" size="small" severity="secondary" [outlined]="true" [loading]="ocupado()" (onClick)="mover(p.stage, true)" />
                <p-button label="Cancelar" size="small" [text]="true" severity="secondary" (onClick)="cancelarAvance()" />
              </div>
            </div>
          }
          @if (accion() === 'no_apto') {
            <div class="cf-form" role="group" aria-label="No apto para el puesto">
              <label>¿Por qué no es apto? (obligatorio) <input pInputText [ngModel]="motivo()" (ngModelChange)="motivo.set($event)"
                     placeholder="Ej. no cumple con la experiencia, no pasó la entrevista" /></label>
              <p class="cf-nota">Pasa a Rechazado y no vuelve a entrar al proceso. Queda en su historia, con tu nombre.</p>
              <div class="cf-fila">
                <p-button label="Marcar como no apto" size="small" severity="danger" [disabled]="motivo().trim().length < 3" [loading]="ocupado()" (onClick)="marcarNoApto()" />
                <p-button label="Cancelar" size="small" [text]="true" severity="secondary" (onClick)="cerrarAccion()" />
              </div>
            </div>
          }
        }
      </section>

      <!-- [RH.17.7] R2 · «¿Qué pasó?»: lo que más se usa, a un clic y justo debajo de la etapa (antes era el bloque 11 de 13).
           Guarda a los 5 s con «Deshacer», con la misma pieza que «Hoy» (guardado-diferido.ts) y las mismas notas (planDe). -->
      @if (gestiona() && !f.deleted_at) {
        <section class="cf-sec" aria-label="Qué pasó">
          <h3>¿Qué pasó?</h3>
          <div class="cf-resp">
            @for (r of respuestas(); track r.id) {
              <button type="button" class="cf-r" [disabled]="bloqueado()" (click)="responder(r.id)"><b>{{ r.titulo }}</b><small>{{ r.ayuda }}</small></button>
            }
          </div>
          @if (agendando()) {
            <div class="cf-form" role="group" aria-label="Cuándo es la entrevista">
              <div class="cf-fila">
                <p-select [options]="dias" optionLabel="label" optionValue="value" [ngModel]="dia()" (ngModelChange)="dia.set($event)" appendTo="body" ariaLabel="Día" />
                <p-select [options]="horas" [ngModel]="hora()" (ngModelChange)="hora.set($event)" appendTo="body" ariaLabel="Hora" />
                <p-button label="Agendar" size="small" severity="secondary" [disabled]="!dia()" (onClick)="agendar()" />
                <p-button label="Cancelar" size="small" [text]="true" severity="secondary" (onClick)="agendando.set(false)" />
              </div>
            </div>
          }
          <details class="cf-nota-mas">
            <summary class="cf-sum">+ Nota</summary>
            <form class="cf-form cf-evento" (ngSubmit)="registrar()" aria-label="Registrar contacto, entrevista o nota">
              <p-select [options]="tipos" optionLabel="label" optionValue="value" name="tipo" [(ngModel)]="nuevoEvento.event_type" appendTo="body" ariaLabel="Qué pasó" />
              <p-select [options]="canales" optionLabel="label" optionValue="value" name="canal" [(ngModel)]="nuevoEvento.channel" [showClear]="true"
                        placeholder="Por dónde" appendTo="body" ariaLabel="Canal" />
              <input pInputText name="nota" [(ngModel)]="nuevoEvento.note" placeholder="Nota (obligatoria si es una nota)" aria-label="Nota" />
              <p-button type="submit" label="Registrar" size="small" [loading]="ocupado()" />
            </form>
          </details>
        </section>
      }

      <!-- [RH.17.7] R2 · «Le falta»: arriba la respuesta (qué le falta), abajo la evidencia (el detalle plegado). -->
      @if (!f.deleted_at && f.stage !== 'rechazado') {
        <section class="cf-sec" aria-label="Le falta">
          <h3>Le falta</h3>
          @if (leFalta().length) {
            <ul class="cf-lista cf-falta">
              @for (x of leFalta(); track x.k) {
                <li><span>{{ x.texto }}</span>
                  @if (gestiona()) { <p-button [label]="x.boton" size="small" severity="secondary" [outlined]="true" [loading]="ocupado()" (onClick)="accionFalta(x.k)" /> }</li>
              }
            </ul>
          } @else {
            <p class="cf-nota">Nada: tiene sus documentos, el cuestionario, la entrevista STAR y las psicométricas.</p>
          }
        </section>
      }

      <section class="cf-sec" aria-label="Datos">
        <div class="cf-sec-head">
          <h3>Para la llamada</h3>
          @if (gestiona() && !f.deleted_at && accion() !== 'editar') { <p-button label="Corregir" size="small" [text]="true" (onClick)="abrirEdicion()" /> }
        </div>
        @if (accion() === 'editar') {
          <form class="cf-form" (ngSubmit)="guardarEdicion()" aria-label="Corregir datos">
            <label>Nombre <input pInputText name="n" [(ngModel)]="edicion.full_name" /></label>
            <label>Teléfono <input pInputText name="t" [(ngModel)]="edicion.phone" /></label>
            <label>Correo <input pInputText name="c" [(ngModel)]="edicion.email" /></label>
            <label>Plaza <input pInputText name="p" [(ngModel)]="edicion.city_branch" /></label>
            <label>Puesto que busca <input pInputText name="pu" [(ngModel)]="edicion.position_interest" /></label>
            <div class="cf-fila">
              <p-button type="submit" label="Guardar" size="small" [loading]="ocupado()" />
              <p-button label="Cancelar" size="small" [text]="true" severity="secondary" (onClick)="cerrarAccion()" />
            </div>
          </form>
        } @else {
          <!-- [RH.17.7] R2 · D3: lo que se pregunta al llamar, a la vista; el resto, plegado. «¿Ya trabajó aquí?» ya sale arriba como aviso. -->
          <dl class="cf-datos">
            <dt>Teléfono</dt><dd class="mono">{{ telefono(f.phone) }}</dd>
            <dt>Disponibilidad</dt><dd>{{ f.availability || '—' }}</dd>
            <dt>Tiempo de traslado</dt><dd>{{ f.commute_time || '—' }}</dd>
            <dt>Sueldo que pide</dt><dd>{{ f.desired_salary || '—' }}</dd>
            <dt>Empresa anterior</dt><dd>{{ f.previous_employer || '—' }}</dd>
          </dl>
          <details class="cf-mas-datos">
            <summary>Ver todos sus datos (10 más)</summary>
            <dl class="cf-datos">
              <dt>Correo</dt><dd>{{ f.email || '—' }}</dd>
              <dt>Plaza</dt><dd>{{ f.city_branch || '—' }}</dd>
              <dt>Puesto que busca</dt><dd>{{ f.position_interest || '—' }}</dd>
              <dt>Se enteró por</dt><dd>{{ f.source || '—' }}</dd>
              <dt>Entró por</dt><dd>{{ f.origin === 'web' ? 'La página web' : f.origin === 'whatsapp' ? 'WhatsApp' : (f.origin || '—') }}</dd>
              <dt>Alta</dt><dd>{{ fechaHoraMx(f.created_at) }}</dd>
              <dt>RFC</dt><dd class="mono">{{ f.rfc || '—' }}</dd>
              <dt>NSS</dt><dd class="mono">{{ f.nss || '—' }}</dd>
              <dt>Familiar en la empresa</dt><dd>{{ f.relative_in_company ? detalle(f.relative_in_company) : 'No se le preguntó' }}</dd>
              <dt>¿Ya trabajó aquí?</dt><dd>{{ f.rehire_note ? detalle(f.rehire_note) : 'No se le preguntó' }}</dd>
            </dl>
          </details>
        }
      </section>

      <!-- [RH.17.7] R2 · el detalle, plegado (se abre solo desde «Le falta»). Su contenido no cambia. -->
      <details class="cf-sec cf-pleg" data-k="expediente" #dExp [open]="abierta('expediente')" (toggle)="alternar('expediente', dExp.open)" aria-label="Expediente">
        <summary><h3>Expediente</h3></summary>
        @if (f.documentos_faltantes.length) {
          <p class="cf-nota">Faltan {{ f.documentos_faltantes.length }} documento(s) obligatorio(s).</p>
        }
        <ul class="cf-lista cf-exp">
          @for (r of expediente().filas; track r.casillero.key) {
            <li [class.falta]="r.falta">
              <span>{{ r.casillero.label }}@if (r.falta) { <small> · falta</small> }@if (!r.casillero.obligatorio && !r.docs.length) { <small> · opcional</small> }</span>
              <span class="cf-docs">
                @for (d of r.docs; track d.llave) {
                  @if (d.url) { <a [href]="d.url" target="_blank" rel="noopener">{{ d.file_name || 'Ver' }}</a> } @else { <span>{{ d.file_name || 'sin archivo' }}</span> }
                  @if (gestiona() && !f.deleted_at) { <button type="button" class="cf-x" (click)="abrirAccion('retirar', d.llave)" [attr.aria-label]="'Retirar ' + (d.file_name || 'documento')">Retirar</button> }
                }
              </span>
            </li>
          }
          @for (d of expediente().otros; track d.llave) {
            <li><span>Otro documento</span><span class="cf-docs">
              @if (d.url) { <a [href]="d.url" target="_blank" rel="noopener">{{ d.file_name || 'Ver' }}</a> } @else { <span>{{ d.file_name || 'sin archivo' }}</span> }
              @if (gestiona() && !f.deleted_at) { <button type="button" class="cf-x" (click)="abrirAccion('retirar', d.llave)">Retirar</button> }
            </span></li>
          }
        </ul>
        @if (accion() === 'retirar') {
          <div class="cf-form" role="group" aria-label="Retirar documento">
            <label>¿Por qué se retira? <input pInputText [ngModel]="motivo()" (ngModelChange)="motivo.set($event)" placeholder="Ilegible, de otra persona, equivocado…" /></label>
            <div class="cf-fila">
              <p-button label="Retirar documento" size="small" severity="danger" [disabled]="motivo().trim().length < 3" [loading]="ocupado()" (onClick)="retirar()" />
              <p-button label="Cancelar" size="small" [text]="true" severity="secondary" (onClick)="cerrarAccion()" />
            </div>
          </div>
        }
        @if (gestiona() && !f.deleted_at) {
          <div class="cf-fila cf-subir">
            <p-select [options]="opcionesCasillero()" optionLabel="label" optionValue="key" [ngModel]="casillero()" (ngModelChange)="casillero.set($event)"
                      placeholder="¿Qué documento es?" appendTo="body" ariaLabel="Casillero del documento" />
            <label class="cf-archivo">
              <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp,image/heic" (change)="subir($event)" [disabled]="!casillero() || ocupado()" />
              <span>{{ ocupado() ? 'Subiendo…' : 'Subir archivo' }}</span>
            </label>
            <small class="cf-nota">PDF o imagen, hasta 10 MB.</small>
          </div>
        }
        @if (gestiona() && !f.deleted_at) {
          <div class="cf-liga" role="group" aria-label="Liga para que suba su CV">
            @if (liga(); as l) {
              <p class="cf-nota">Liga lista (vence {{ fechaMx(l.expires_at) }}). Es personal: sólo sirve para subir el CV de esta persona.</p>
              <input class="cf-liga-url" readonly [value]="l.url" aria-label="Liga para subir el CV" />
              <div class="cf-fila">
                @if (l.whatsapp_url) { <a class="cf-wa" [href]="l.whatsapp_url" target="_blank" rel="noopener">Mandar por WhatsApp</a> }
                <p-button label="Copiar" size="small" severity="secondary" [outlined]="true" (onClick)="copiarLiga(l)" />
              </div>
            } @else {
              <p-button label="Mandar liga para subir su CV" size="small" severity="secondary" [outlined]="true" [loading]="ocupado()" (onClick)="pedirLiga('cv')" />
            }
          </div>
          <div class="cf-liga" role="group" aria-label="Pedir documentos por WhatsApp">
            @if (accion() === 'pedir_docs') {
              <p class="cf-nota">Elige qué pedirle. Lo que mande al WhatsApp de reclutamiento se acomoda solo en su casillero.</p>
              <div class="cf-checks">
                @for (c of pedibles(); track c.key) {
                  <label class="cf-check">
                    <p-checkbox [binary]="true" [ngModel]="pedidos().has(c.key)" (ngModelChange)="alternarPedido(c.key, $event)" [inputId]="'pd-' + c.key" />
                    <span>{{ c.label }}@if (!c.obligatorio) { <small> · opcional</small> }</span>
                  </label>
                }
              </div>
              <div class="cf-fila">
                <p-button label="Pedir documentos" icon="pi pi-whatsapp" size="small" [disabled]="!pedidos().size" [loading]="ocupado()" (onClick)="pedirDocumentos()" />
                <p-button label="Cancelar" size="small" [text]="true" severity="secondary" (onClick)="cerrarAccion()" />
              </div>
            } @else if (peticion(); as p) {
              <p class="cf-nota" role="status">
                <i class="pi pi-exclamation-circle" aria-hidden="true"></i>
                La lista quedó registrada: lo que mande se acomodará solo. Pero no se le pudo escribir por WhatsApp:
                @if (p.motivo === 'fuera_de_ventana') {
                  no ha escrito al número de reclutamiento en las últimas 24 horas, y WhatsApp no deja escribirle primero.
                  Pídele por llamada o mensaje que escriba «hola» a ese número: el bot le contestará con la lista.
                } @else {
                  el WhatsApp de reclutamiento no está disponible en este servidor. Pídeselos por otro medio.
                }
              </p>
              <div class="cf-fila">
                <p-button label="Copiar la lista" icon="pi pi-copy" size="small" severity="secondary" [outlined]="true" (onClick)="copiarListaDocumentos(p)" />
                <p-button label="Listo" size="small" [text]="true" severity="secondary" (onClick)="cerrarPeticion()" />
              </div>
            } @else {
              <p-button label="Pedir documentos por WhatsApp" icon="pi pi-whatsapp" size="small" severity="secondary" [outlined]="true" (onClick)="abrirPedirDocumentos()" />
            }
          </div>
        }
        @if (expediente().retirados.length) {
          <details class="cf-ret"><summary>{{ expediente().retirados.length }} retirado(s)</summary>
            <ul class="cf-lista">
              @for (d of expediente().retirados; track d.llave) {
                <li><span>{{ d.file_name || d.slot }}</span><small>{{ d.retire_reason }} — {{ d.retired_by_name || 'RH' }}, {{ fechaMx(d.retired_at) }}</small></li>
              }
            </ul>
          </details>
        }
      </details>

      <details class="cf-sec cf-pleg" data-k="liderazgo" #dLid [open]="abierta('liderazgo')" (toggle)="alternar('liderazgo', dLid.open)" aria-label="Cuestionario de liderazgo">
        <summary><h3>Cuestionario de liderazgo</h3></summary>
        @let l = liderazgo();
        @if (!l.contestadas) {
          <p class="cf-nota">No lo ha contestado.</p>
        } @else if (l.contestadas < l.total) {
          <p class="cf-nota">Lleva {{ l.contestadas }} de {{ l.total }} preguntas.@if (contestandoAhora()) { <b> Contestando ahora.</b>}</p>
        } @else {
          <p><b class="mono">{{ l.porcentaje }}%</b> · {{ l.interpretacion }}</p>
          <p class="cf-nota">{{ estiloNombre(l.estilo) }} · tarea {{ l.puntajeTarea }}/30 · relaciones {{ l.puntajeRelaciones }}/30
            @if (l.porcentaje >= 66) { · <span class="pill" data-t="etapa">califica</span> } @else { · no llega al 66% }</p>
        }
        @if (gestiona() && !f.deleted_at && l.contestadas < l.total) {
          @if (ligaLiderazgo(); as ll) {
            <input class="cf-liga-url" readonly [value]="ll.url" aria-label="Liga del cuestionario" />
            <div class="cf-fila">
              @if (ll.whatsapp_url) { <a class="cf-wa" [href]="ll.whatsapp_url" target="_blank" rel="noopener">Mandar por WhatsApp</a> }
              <p-button label="Copiar" size="small" severity="secondary" [outlined]="true" (onClick)="copiarLiga(ll)" />
            </div>
          } @else {
            <p-button label="Mandar liga del cuestionario" size="small" severity="secondary" [outlined]="true" [loading]="ocupado()" (onClick)="pedirLiga('liderazgo')" />
          }
        }
      </details>

      <!-- [RH.28.3] (RH, 24-nov) Es la entrevista STAR de Mega Talento: la contesta el ENCARGADO de la sucursal mientras
           entrevista, desde una liga (sin entrar a la Suite), y el resultado cae aquí. Se llama como RH la conoce. -->
      <details class="cf-sec cf-pleg" data-k="star" #dStar [open]="abierta('star')" (toggle)="alternar('star', dStar.open)" aria-label="Entrevista STAR">
        <summary><h3>Entrevista STAR (la contesta el encargado)</h3></summary>
        @if (aptitudes(); as a) {
          <p><b class="mono">{{ a.puntaje }}/{{ a.max }}</b> · {{ a.pct }}% · {{ a.banda }}
            @if (a.aprobado) { · <span class="pill" data-t="etapa">aprobado</span> }</p>
          <p class="cf-nota">Evaluó {{ a.evaluador }}@if (a.cargoEvaluador) { ({{ a.cargoEvaluador }})}@if (a.tiempo) { · {{ a.tiempo }}} · {{ fechaHoraMx(a.completadaEn) }}</p>
          @if (a.observaciones) { <p class="cf-nota">{{ a.observaciones }}</p> }
        } @else {
          <p class="cf-nota">El encargado todavía no la contesta.</p>
        }
        @if (gestiona() && !f.deleted_at) {
          @if (ligaAptitudes(); as la) {
            <p class="cf-nota">Mándasela al encargado que hará la entrevista (no al candidato). La contesta mientras entrevista y el resultado llega a este expediente. Vence {{ fechaMx(la.expires_at) }}.</p>
            <input class="cf-liga-url" readonly [value]="la.url" aria-label="Liga de la entrevista STAR" />
            <div class="cf-fila">
              @if (la.whatsapp_url) { <a class="cf-wa" [href]="la.whatsapp_url" target="_blank" rel="noopener">Mandar al encargado por WhatsApp</a> }
              <p-button label="Copiar" size="small" severity="secondary" [outlined]="true" (onClick)="copiarLiga(la)" />
            </div>
          } @else {
            <p-button label="Mandar entrevista STAR al encargado" size="small" severity="secondary" [outlined]="true" [loading]="ocupado()" (onClick)="pedirLiga('aptitudes')" />
          }
        }
      </details>

      <!-- [RH.28.5] (RH, 24-nov: «no deja entrar a las evaluaciones psicométricas para ver cómo le fue») Las que RH captura
           de los proveedores, como en Mega Talento; lo capturado allá ya vive en portal_data.psicoTests y se ve aquí. -->
      <details class="cf-sec cf-pleg" data-k="psico" #dPsi [open]="abierta('psico') || accion() === 'psico'" (toggle)="alternar('psico', dPsi.open)" aria-label="Psicométricas">
        <summary><h3>Psicométricas</h3></summary>
        @if (gestiona() && !f.deleted_at && accion() !== 'psico') {
          <div class="cf-fila"><p-button [label]="psicoCapturada() ? 'Corregir' : 'Capturar resultados'" size="small" [text]="true" (onClick)="abrirPsico()" /></div>
        }
        @if (accion() === 'psico') {
          <form class="cf-form" (ngSubmit)="guardarPsico()" aria-label="Capturar psicométricas">
            <label>IntegriTEST
              <p-select [options]="integritest" optionLabel="label" optionValue="key" name="it" [(ngModel)]="psico.integritest" [showClear]="true"
                        placeholder="Sin capturar" appendTo="body" ariaLabel="IntegriTEST" /></label>
            <label>StabiliTEST
              <p-select [options]="stabilitest" optionLabel="label" optionValue="key" name="st" [(ngModel)]="psico.stabilitest" [showClear]="true"
                        placeholder="Sin capturar" appendTo="body" ariaLabel="StabiliTEST" /></label>
            <label>HR Avatar (0 a 100) <input pInputText name="hra" inputmode="decimal" [(ngModel)]="psico.hrAvatar" placeholder="Sin capturar" /></label>
            <div class="cf-fila">
              <p-button type="submit" label="Guardar" size="small" [loading]="ocupado()" />
              <p-button label="Cancelar" size="small" [text]="true" severity="secondary" (onClick)="cerrarAccion()" />
            </div>
          </form>
        } @else if (psicoCapturada()) {
          @let p = psicoTests()!;
          <dl class="cf-datos">
            <dt>IntegriTEST</dt><dd><span class="pill" [attr.data-t]="tonoPsico(etiquetaIntegritest(p.integritest).tono)">{{ etiquetaIntegritest(p.integritest).label }}</span></dd>
            <dt>StabiliTEST</dt><dd><span class="pill" [attr.data-t]="tonoPsico(etiquetaStabilitest(p.stabilitest).tono)">{{ etiquetaStabilitest(p.stabilitest).label }}</span></dd>
            <dt>HR Avatar</dt><dd>@if (p.hrAvatar != null) { <b class="mono">{{ p.hrAvatar }}</b> · } <span class="pill" [attr.data-t]="tonoPsico(hrAvatar().tono)">{{ hrAvatar().label }}</span></dd>
            <dt>Riesgo</dt><dd><b>{{ riesgoTexto() }}</b></dd>
          </dl>
          @if (p.capturadoPor) { <p class="cf-nota">Capturó {{ p.capturadoPor }}@if (p.capturadoEn) { · {{ fechaHoraMx(p.capturadoEn) }}}</p> }
        } @else {
          <p class="cf-nota">Sin resultados capturados.@if (reporteMidot().length) { Hay reporte de la prueba en el expediente.}</p>
        }
        @for (d of reporteMidot(); track d.llave) {
          <p class="cf-nota">Reporte de la prueba: @if (d.url) { <a [href]="d.url" target="_blank" rel="noopener">{{ d.file_name || 'Ver' }}</a>
            @if (!d.en_bucket) { <span> (abre el portal del proveedor; pide su propia sesión)</span> } } @else { {{ d.file_name || 'sin archivo' }} }</p>
        }
      </details>

      <!-- [RH.28.1] (RH, 24-nov) Lo que habló con el bot, como la pestaña «Conversación» de Mega Talento. Sólo quien gestiona
           (datos personales) y se carga al pedirla: son cientos de mensajes y la ficha abre en el acto. -->
      @if (gestiona()) {
        <details class="cf-sec cf-pleg" #dCon [open]="abierta('conversacion')" (toggle)="alternar('conversacion', dCon.open)" aria-label="Conversación con el bot">
          <summary><h3>Conversación con el bot</h3></summary>
          @if (!conversacion() && !cargandoConversacion()) {
            <div class="cf-fila"><p-button label="Ver conversación" icon="pi pi-comments" size="small" [text]="true" (onClick)="verConversacion()" /></div>
          }
          @if (cargandoConversacion()) { <p class="cf-nota" role="status">Cargando…</p> }
          @if (errorConversacion(); as e) { <p class="cf-nota cf-mal" role="alert">{{ e }}</p> }
          @if (conversacion(); as cv) {
            @if (cv.sin_telefono) {
              <p class="cf-nota">No tiene teléfono registrado: no hay con qué buscar su conversación.</p>
            } @else if (!cv.mensajes.length) {
              <p class="cf-nota">No hay mensajes con el bot desde su teléfono.</p>
            } @else {
              @if (cv.total > cv.mensajes.length) { <p class="cf-nota">Se ven los últimos {{ cv.mensajes.length }} de {{ cv.total }} mensajes.</p> }
              <ol class="cf-chat" aria-label="Mensajes, del más viejo al más nuevo">
                @for (m of cv.mensajes; track m.id) {
                  <li [attr.data-de]="m.direction">
                    <small>{{ m.direction === 'in' ? 'Postulante' : 'Bot' }} · {{ fechaHoraMx(m.created_at) }}</small>
                    <span>{{ m.body || '[' + nombreTipo(m.type) + ']' }}</span>
                  </li>
                }
              </ol>
            }
          }
        </details>
      }

      <section class="cf-sec" aria-label="Historia">
        <h3>Historia</h3>
        @if (!historia().length) { <p class="cf-nota">Sin movimientos todavía.</p> }
        <ol class="cf-historia">
          @for (h of historia(); track $index) {
            <li [attr.data-t]="h.tipo">
              <span class="cf-cuando mono">{{ fechaHoraMx(h.cuando) }}</span>
              <span><b>{{ h.texto }}</b>@if (h.detalle) { <span> · {{ h.detalle }}</span> }
                <small> — {{ h.quien || 'sin dato' }}@if (h.deOtroRegistro) { · del registro fusionado }</small></span>
            </li>
          }
        </ol>
      </section>

      @if (gestiona() && f.deleted_at) {
        <section class="cf-sec cf-acciones" aria-label="Acciones">
          <p class="cf-nota">En la papelera desde {{ fechaMx(f.deleted_at) }}@if (f.deletion_reason === 'fusionado') { (fusionado con otro registro)}.
            @if (f.deletion_reason === 'fusionado') { Restaurarlo lo vuelve su propio registro; lo que ya se copió al otro se queda allá. }</p>
          <p-button label="Restaurar" size="small" [loading]="ocupado()" (onClick)="restaurar()" />
        </section>
      }
    </div>
  `,
  styles: [`
    :host { display: block; }
    .cf { display: flex; flex-direction: column; gap: var(--sp-3); font-size: var(--fs-sm); color: var(--text-main); }
    .cf-marcas { display: flex; gap: var(--sp-1); flex-wrap: wrap; }
    .pill { display: inline-block; padding: 1px var(--sp-2); border-radius: var(--r-pill); font-size: var(--fs-xs); white-space: nowrap; background: var(--surface-2); color: var(--text-muted); }
    .pill[data-t='etapa'] { background: var(--info-soft-bg); color: var(--info-soft-fg); font-weight: 600; }
    .pill[data-t='mal'] { background: var(--bad-soft-bg); color: var(--bad-soft-fg); font-weight: 600; }
    .pill[data-t='aviso'] { background: var(--warn-soft-bg); color: var(--warn-soft-fg); }
    .pill[data-t='ok'] { background: var(--ok-soft-bg); color: var(--ok-soft-fg); font-weight: 600; }
    /* [RH.28.4] Los avisos de la postulación: a la vista, sin gritar (ámbar, no rojo: no descalifican solos). */
    .cf-avisos { display: flex; flex-direction: column; gap: var(--sp-1); padding: var(--sp-2) var(--sp-3); border-radius: var(--r-sm);
      background: var(--warn-soft-bg); color: var(--warn-soft-fg); }
    .cf-avisos p { margin: 0; overflow-wrap: anywhere; }
    .cf-mal { color: var(--bad-soft-fg); }
    /* [RH.28.1] La conversación: el postulante a la izquierda, el bot a la derecha; se desplaza dentro de su caja. */
    .cf-chat { margin: 0; padding: var(--sp-2); list-style: none; display: flex; flex-direction: column; gap: var(--sp-2);
      max-height: 28rem; overflow-y: auto; border: 1px solid var(--border-color); border-radius: var(--r-sm); background: var(--surface-2); }
    .cf-chat li { display: flex; flex-direction: column; gap: 2px; max-width: 85%; padding: var(--sp-1) var(--sp-2); border-radius: var(--r-sm);
      background: var(--card-bg); align-self: flex-start; white-space: pre-wrap; overflow-wrap: anywhere; }
    .cf-chat li[data-de='out'] { align-self: flex-end; background: var(--info-soft-bg); color: var(--info-soft-fg); }
    .cf-chat small { font-size: var(--fs-xs); color: var(--text-muted); }
    .cf-banner { margin: 0; padding: var(--sp-2) var(--sp-3); border-radius: var(--r-sm); background: var(--ok-soft-bg); color: var(--ok-soft-fg); }
    .cf-banner.bad { background: var(--bad-soft-bg); color: var(--bad-soft-fg); }
    .cf-alerta { margin: 0; padding: var(--sp-2) var(--sp-3); border-radius: var(--r-sm); background: var(--bad-soft-bg); color: var(--bad-soft-fg); }
    .cf-alerta small { display: block; opacity: .85; }
    .cf-sec { display: flex; flex-direction: column; gap: var(--sp-2); padding-top: var(--sp-3); border-top: 1px solid var(--border-color); }
    .cf-sec h3 { margin: 0; font-size: var(--fs-xs); font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: var(--text-muted); }
    .cf-sec-head { display: flex; justify-content: space-between; align-items: center; }
    .cf-nota { margin: 0; font-size: var(--fs-xs); color: var(--text-muted); }
    .cf-fila { display: flex; gap: var(--sp-2); flex-wrap: wrap; align-items: center; }
    .cf-pasos { margin: 0; padding: 0; list-style: none; display: flex; gap: var(--sp-1); flex-wrap: wrap; }
    .cf-pasos li { padding: 2px var(--sp-2); border-radius: var(--r-sm); font-size: var(--fs-xs); background: var(--surface-2); color: var(--text-muted); }
    .cf-pasos li[data-estado='hecho'] { background: var(--ok-soft-bg); color: var(--ok-soft-fg); }
    .cf-pasos li[data-estado='actual'] { background: var(--info-soft-bg); color: var(--info-soft-fg); font-weight: 700; }
    .cf-datos { margin: 0; display: grid; grid-template-columns: minmax(9rem, max-content) 1fr; gap: var(--sp-1) var(--sp-3); }
    .cf-datos dt { color: var(--text-muted); font-size: var(--fs-xs); }
    .cf-datos dd { margin: 0; overflow-wrap: anywhere; }
    .mono { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
    .cf-lista { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: var(--sp-1); }
    .cf-lista li { display: flex; justify-content: space-between; gap: var(--sp-2); flex-wrap: wrap; align-items: center; }
    .cf-lista small { color: var(--text-muted); font-size: var(--fs-xs); }
    .cf-exp li.falta > span:first-child { color: var(--bad-soft-fg); }
    .cf-docs { display: flex; gap: var(--sp-2); flex-wrap: wrap; align-items: center; }
    .cf-docs a { color: var(--action); }
    .cf-x { border: 0; background: none; padding: 0; font: inherit; font-size: var(--fs-xs); color: var(--text-muted); cursor: pointer; text-decoration: underline; }
    .cf-x:focus-visible { outline: 2px solid var(--focus-ring); }
    .cf-archivo { position: relative; display: inline-flex; align-items: center; padding: var(--sp-1) var(--sp-3); border: 1px solid var(--border-color);
      border-radius: var(--r-sm); cursor: pointer; font-size: var(--fs-xs); }
    .cf-archivo input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
    .cf-archivo:focus-within { outline: 2px solid var(--focus-ring); }
    .cf-ret summary { cursor: pointer; font-size: var(--fs-xs); color: var(--text-muted); }
    .cf-liga { display: flex; flex-direction: column; gap: var(--sp-2); padding: var(--sp-2) var(--sp-3); border: 1px dashed var(--border-color); border-radius: var(--r-sm); }
    .cf-liga-url { font-family: var(--font-mono); font-size: var(--fs-xs); padding: var(--sp-1) var(--sp-2); border: 1px solid var(--border-color);
      border-radius: var(--r-sm); background: var(--surface-2); color: var(--text-main); width: 100%; }
    .cf-wa { color: var(--action); font-weight: 600; }
    .cf-form { display: flex; flex-direction: column; gap: var(--sp-2); }
    .cf-checks { display: grid; grid-template-columns: repeat(auto-fill, minmax(12rem, 1fr)); gap: var(--sp-1) var(--sp-3); }
    .cf-check { display: flex; align-items: center; gap: var(--sp-2); font-size: var(--fs-sm); color: var(--text-main); cursor: pointer; }
    .cf-check small { color: var(--text-muted); }
    .cf-form label { display: flex; flex-direction: column; gap: var(--sp-1); font-size: var(--fs-xs); color: var(--text-muted); }
    .cf-evento { flex-direction: row; flex-wrap: wrap; align-items: center; }
    .cf-evento input { flex: 1 1 14rem; }
    .cf-confirma { display: flex; gap: var(--sp-2); align-items: center; flex-wrap: wrap; font-size: var(--fs-xs); }
    .cf-historia { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: var(--sp-2); }
    .cf-historia li { display: grid; grid-template-columns: 7.5rem 1fr; gap: var(--sp-2); }
    .cf-historia small { color: var(--text-muted); }
    .cf-cuando { color: var(--text-muted); font-size: var(--fs-xs); }
    .cf-acciones { padding-bottom: var(--sp-2); }
    /* [RH.17.7] R2 · contacto arriba, «¿Qué pasó?», los desplegables y el detalle plegado. */
    .cf-contacto { display: flex; gap: var(--sp-2); flex-wrap: wrap; }
    .cf-tel { display: inline-flex; align-items: center; gap: var(--sp-1); min-height: 2.25rem; padding: var(--sp-1) var(--sp-3); border-radius: var(--r-sm);
      border: 1px solid var(--border-color); background: var(--card-bg); color: var(--text-main); font-weight: 600; text-decoration: none; }
    .cf-tel:hover { background: var(--surface-hover-bg); }
    .cf-tel:focus-visible, .cf-sum:focus-visible, .cf-pleg > summary:focus-visible, .cf-mas-datos > summary:focus-visible,
    .cf-r:focus-visible, .cf-deshacer:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .cf-deshacer { margin-left: var(--sp-2); border: 1px solid currentColor; background: none; color: inherit; border-radius: var(--r-sm);
      padding: 0 var(--sp-2); font: inherit; font-weight: 700; cursor: pointer; }
    .cf-sum { display: inline-flex; align-items: center; min-height: 2rem; padding: 0 var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-sm);
      background: var(--card-bg); color: var(--text-main); font-size: var(--fs-sm); font-weight: 600; cursor: pointer; list-style: none; }
    .cf-sum::-webkit-details-marker, .cf-pleg > summary::-webkit-details-marker { display: none; }
    .cf-desp[open] { flex-basis: 100%; }
    .cf-panel { display: flex; flex-direction: column; gap: var(--sp-2); margin-top: var(--sp-2); padding: var(--sp-2) var(--sp-3);
      border: 1px solid var(--border-color); border-radius: var(--r-sm); background: var(--surface-2); }
    .cf-otro { flex: 1 1 12rem; }
    .cf-resp { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--sp-2); }
    .cf-r { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; min-height: 3rem; padding: var(--sp-2) var(--sp-3); text-align: left;
      border: 1px solid var(--border-color); border-radius: var(--r-sm); background: var(--card-bg); color: var(--text-main); font: inherit; cursor: pointer; }
    .cf-r:hover:not(:disabled) { background: var(--surface-hover-bg); }
    .cf-r:disabled { opacity: .5; cursor: not-allowed; }
    .cf-r small { font-size: var(--fs-xs); color: var(--text-muted); }
    .cf-nota-mas > form { margin-top: var(--sp-2); }
    .cf-falta li { padding: var(--sp-1) 0; }
    .cf-mas-datos > summary { cursor: pointer; font-size: var(--fs-xs); color: var(--text-muted); margin-top: var(--sp-1); }
    .cf-mas-datos > .cf-datos { margin-top: var(--sp-2); }
    .cf-pleg { display: block; }
    .cf-pleg > summary { display: flex; align-items: center; gap: var(--sp-2); cursor: pointer; list-style: none; }
    .cf-pleg > summary::before { content: '▸'; font-size: var(--fs-xs); color: var(--text-muted); }
    .cf-pleg[open] > summary::before { content: '▾'; }
    .cf-pleg > summary + * { margin-top: var(--sp-2); }
    .cf-pleg > * + * { margin-top: var(--sp-2); }
    @media (pointer: coarse) { .cf-sum, .cf-deshacer, .cf-tel { min-height: 44px; } .cf-deshacer { padding: 0 var(--sp-3); } }
    @media (max-width: 30rem) {
      .cf-resp { grid-template-columns: 1fr; }
      .cf-datos { grid-template-columns: 1fr; }
      .cf-historia li { grid-template-columns: 1fr; }
    }
  `],
})
export class RhCandidatoFichaComponent implements OnDestroy {
  private readonly api = inject(ReclutamientoService);

  readonly ficha = input.required<HrCandidatoFichaDto>();
  readonly casilleros = input<HrCasilleroDto[]>([]);
  readonly gestiona = input(false);
  /** La ficha cambió (devuelve la nueva). */
  readonly actualizada = output<HrCandidatoFichaDto>();
  /** Se fusionó otro registro en éste: la lista de afuera tiene que recargarse. */
  readonly fusionado = output<string>();

  readonly flujo = ETAPAS_DEL_FLUJO;
  readonly tipos = [...TIPOS_EVENTO];
  readonly canales = [...CANALES];
  readonly etapaLabel = etapaLabel;
  readonly fechaMx = fechaMx;
  readonly fechaHoraMx = fechaHoraMx;
  readonly telefono = telefono;

  readonly ligaLlamar = ligaLlamar;
  readonly ligaWhatsapp = ligaWhatsapp;

  readonly ocupado = signal(false);
  readonly aviso = signal<{ texto: string; mal: boolean; deshacer?: boolean } | null>(null);
  readonly accion = signal<Accion>(null);
  readonly objetivo = signal<string | null>(null);
  readonly motivo = signal('');
  readonly etapaElegida = signal<HrTalentEtapa | null>(null);
  readonly casillero = signal<string | null>(null);
  readonly liga = signal<HrLigaCreadaDto | null>(null);
  readonly ligaLiderazgo = signal<HrLigaCreadaDto | null>(null);
  readonly ligaAptitudes = signal<HrLigaCreadaDto | null>(null);
  /** `[RH.3.3.4b]` Los casilleros elegidos para pedirle, y lo que contestó el servidor cuando no se le pudo escribir. */
  readonly pedidos = signal<ReadonlySet<string>>(new Set());
  /** Con el id del candidato: la ficha se reusa al cambiar de persona y un resultado viejo no debe verse con otra. */
  private readonly peticionDe = signal<{ id: string; r: HrPedirDocumentosResultadoDto } | null>(null);
  readonly peticion = computed(() => { const p = this.peticionDe(); return p && p.id === this.ficha().id ? p.r : null; });
  readonly pedibles = computed(() => pediblesDe(this.casilleros()));
  /** La evaluación del jefe, como quedó guardada (`aptitude_eval`). */
  readonly aptitudes = computed(() => {
    const a = this.ficha().aptitude_eval as Partial<HrAptitudesEvalGuardada> | null;
    return a && typeof a.pct === 'number' ? (a as HrAptitudesEvalGuardada) : null;
  });
  /** El resultado del cuestionario, calculado con el mismo código que usa el servidor para decidir. */
  readonly liderazgo = computed(() => hrResultadoLiderazgo(
    (this.ficha().portal_data?.['cuestionarioLiderazgo'] ?? null) as Record<number, number> | null));
  /** ¿Lo está contestando ahora? (respondió hace menos de 30 s, como en Mega Talento). */
  readonly contestandoAhora = computed(() => {
    const t = this.ficha().portal_data?.['ultimaActividadCuestionario'];
    return typeof t === 'string' && Date.now() - new Date(t).getTime() < 30_000;
  });
  // ── [RH.28.4] Avisos · [RH.28.6] No apto ──
  readonly reingreso = computed(() => hrDeclaroQueSi(this.ficha().rehire_note));
  readonly familiar = computed(() => hrDeclaroQueSi(this.ficha().relative_in_company));
  readonly noApto = computed(() => !!this.ficha().no_rehire && String(this.ficha().no_rehire_reason ?? '').startsWith(HR_NO_APTO_PREFIJO));
  readonly motivoNoApto = computed(() => String(this.ficha().no_rehire_reason ?? '').slice(HR_NO_APTO_PREFIJO.length));
  readonly detalle = hrDetalleRespuesta;

  // ── [RH.28.5] Psicométricas ──
  readonly integritest = [...HR_INTEGRITEST];
  readonly stabilitest = [...HR_STABILITEST];
  readonly psicoTests = computed(() => {
    const p = this.ficha().portal_data?.['psicoTests'];
    return p && typeof p === 'object' ? (p as HrPsicoTests) : null;
  });
  readonly psicoCapturada = computed(() => hrPsicoCapturada(this.psicoTests()));
  readonly hrAvatar = computed(() => hrInterpretarHrAvatar(this.psicoTests()?.hrAvatar));
  /** ⛔ Sólo se pinta con alguna prueba capturada (la plantilla lo exige): sin ellas, «sin riesgo» sería inventado. */
  readonly riesgoTexto = computed(() => {
    const r = hrRiesgoPsicometrico(this.psicoTests());
    return r === 'alto_riesgo' ? 'Alto riesgo' : r === 'bajo_riesgo' ? 'Bajo riesgo (revisar)' : 'Sin riesgo';
  });
  /** El reporte del proveedor en el expediente (casillero `midot`): muchos migraron como liga a su portal. */
  readonly reporteMidot = computed(() => this.ficha().documents.filter((d) => d.vigente && d.slot === 'midot'));
  psico: FormPsico = { integritest: null, stabilitest: null, hrAvatar: '' };

  // ── [RH.28.1] Conversación con el bot (con el id: la ficha se reusa al cambiar de persona) ──
  private readonly conversacionDe = signal<{ id: string; c: HrConversacionBotDto } | null>(null);
  readonly conversacion = computed(() => { const x = this.conversacionDe(); return x && x.id === this.ficha().id ? x.c : null; });
  readonly cargandoConversacion = signal(false);
  private readonly errorConversacionDe = signal<{ id: string; e: string } | null>(null);
  readonly errorConversacion = computed(() => { const x = this.errorConversacionDe(); return x && x.id === this.ficha().id ? x.e : null; });

  // ── [RH.17.7] R2 · «¿Qué pasó?», «Rechazar…», «Más», «Le falta» y el detalle plegado ──
  readonly motivos = MOTIVOS_CIERRE;
  readonly dias = diasParaAgendar();
  readonly horas = HORAS_ENTREVISTA;
  readonly respuestas = computed(() => respuestasDe('seguimiento', { stage: this.ficha().stage, intentos_sin_respuesta: 0 })
    .filter((r) => r.id in AYUDA_FICHA).map((r) => ({ ...r, ayuda: AYUDA_FICHA[r.id] as string })));
  readonly bloqueado = signal(false);
  readonly agendando = signal(false);
  readonly dia = signal<string | null>(this.dias[0]?.value ?? null);
  readonly hora = signal<string>(HORAS_ENTREVISTA[1]);
  readonly rechazarAbierto = signal(false);
  readonly otroMotivo = signal('');
  readonly masAbierto = signal(false);
  /** Las acciones de «Más» abren su desplegable solas mientras se contestan. */
  readonly accionEnMas = computed(() => { const a = this.accion(); return a === 'no_rehire' || a === 'spam' || a === 'papelera'; });
  private readonly abiertas = signal<ReadonlySet<string>>(new Set());
  /** Lo que le falta, en renglones, cada uno con la acción que ya existe más abajo. */
  readonly leFalta = computed(() => {
    const f = this.ficha();
    const l = this.liderazgo();
    const out: Array<{ k: 'docs' | 'liderazgo' | 'star' | 'psico'; texto: string; boton: string }> = [];
    if (f.documentos_faltantes.length) out.push({ k: 'docs', texto: `Documentos: faltan ${f.documentos_faltantes.length} obligatorio(s)`, boton: 'Elegir documentos' });
    if (l.contestadas < l.total) {
      out.push({ k: 'liderazgo', texto: l.contestadas ? `Cuestionario: lleva ${l.contestadas} de ${l.total}` : 'Cuestionario: sin contestar',
        boton: this.ligaLiderazgo() ? 'Ver la liga' : 'Crear liga' });
    }
    if (!this.aptitudes()) out.push({ k: 'star', texto: 'Entrevista STAR: el encargado no la contesta', boton: this.ligaAptitudes() ? 'Ver la liga' : 'Crear liga' });
    if (!this.psicoCapturada()) out.push({ k: 'psico', texto: 'Psicométricas: sin capturar', boton: 'Capturar' });
    return out;
  });
  private readonly diferido = new GuardadoDiferido<PorGuardarFicha>(5000);

  constructor() {
    // Al cambiar de persona (la ficha se reusa), lo abierto de la anterior no se queda abierto con la nueva.
    effect(() => {
      void this.ficha().id;
      untracked(() => {
        this.abiertas.set(new Set()); this.rechazarAbierto.set(false); this.masAbierto.set(false); this.agendando.set(false); this.otroMotivo.set('');
      });
    });
  }

  ngOnDestroy(): void { void this.guardarYa(); }

  @HostListener('window:beforeunload', ['$event'])
  antesDeSalir(e: BeforeUnloadEvent): void {
    if (this.diferido.pendiente()) { void this.guardarYa(); e.preventDefault(); e.returnValue = ''; }
  }

  abierta(k: string): boolean { return this.abiertas().has(k); }
  alternar(k: string, abierto: boolean): void {
    if (abierto === this.abierta(k)) return;
    const s = new Set(this.abiertas());
    if (abierto) s.add(k); else s.delete(k);
    this.abiertas.set(s);
  }

  /** «Le interesa» y «No contestó» se guardan a los 5 s; «Agendé» pregunta antes el día y la hora. Ninguna mueve de etapa. */
  responder(r: RespuestaId): void {
    if (r === 'agendo') { this.agendando.set(true); return; }
    this.diferir(sinAvanzar(planDe(r, this.ficha())), r === 'interesa' ? 'Anotado: le interesa.' : 'Anotado: no contestó.');
  }

  agendar(): void {
    const d = this.dia();
    if (!d) return;
    const cuando = `${d} ${this.hora()}`;
    this.agendando.set(false);
    this.diferir(sinAvanzar(planDe('agendo', this.ficha(), { cuando })), `Entrevista agendada: ${cuando}.`);
  }

  /** Rechazar con su motivo: lo mismo que «Ya no le interesa» de «Hoy» (pasa a Rechazado y deja la nota). */
  rechazar(motivo: string): void {
    if (!motivo.trim()) return;
    this.rechazarAbierto.set(false);
    this.otroMotivo.set('');
    this.diferir(planDe('cerrar', this.ficha(), { motivo }), `Rechazado: ${motivo}.`);
    // El desplegable se cierra con el foco adentro: el foco vuelve a su resumen (no se pierde).
    this.enfocar('.cf-desp summary');
  }

  private readonly host = inject(ElementRef<HTMLElement>);
  /** Lleva el foco (y la vista) a un elemento de la ficha en cuanto se pinta. */
  private enfocar(selector: string, alInicio = false): void {
    setTimeout(() => {
      const el = (this.host.nativeElement as HTMLElement).querySelector<HTMLElement>(selector);
      if (alInicio) el?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
      el?.focus?.();
    });
  }

  deshacer(): void {
    if (this.diferido.tomar()) this.aviso.set({ texto: 'Deshecho: no se guardó nada.', mal: false });
  }

  /** Cada renglón de «Le falta» abre su sección y lleva ahí la vista y el foco: el resultado no queda lejos y sin aviso. */
  accionFalta(k: 'docs' | 'liderazgo' | 'star' | 'psico'): void {
    const seccion = k === 'docs' ? 'expediente' : k;
    this.alternar(seccion, true);
    this.enfocar(`details[data-k="${seccion}"] > summary`, true);
    if (k === 'docs') { this.abrirPedirDocumentos(); return; }
    if (k === 'psico') { this.abrirPsico(); return; }
    const form = k === 'liderazgo' ? 'liderazgo' : 'aptitudes';
    if (!(form === 'liderazgo' ? this.ligaLiderazgo() : this.ligaAptitudes())) this.pedirLiga(form);
  }

  private diferir(plan: Paso[], texto: string): void {
    const f = this.ficha();
    if (!this.gestiona() || f.deleted_at || this.bloqueado() || !plan.length) return;
    void this.guardarYa();
    this.diferido.programar({ id: f.id, nombre: f.full_name || 'esta persona', plan }, () => void this.guardarYa());
    this.aviso.set({ texto, mal: false, deshacer: true });
    this.bloqueado.set(true);
    setTimeout(() => this.bloqueado.set(false), 450);
  }

  /**
   * Manda lo pendiente. Al terminar relee la ficha y la entrega SÓLO si sigue abierta la misma persona. Con
   * `releer = false` no relee: lo usa la acción que va detrás, que ya devuelve la ficha nueva (así una lectura vieja no
   * llega después y la pisa).
   */
  async guardarYa(releer = true): Promise<void> {
    const g = this.diferido.tomar();
    if (!g) return;
    if (this.aviso()?.deshacer) this.aviso.set(null);
    try {
      await ejecutarPlan(this.api, g.id, g.plan);
      if (releer) this.api.ficha(g.id).subscribe({ next: (f) => { if (this.ficha().id === g.id) this.actualizada.emit(f); }, error: () => undefined });
    } catch (x) {
      const hechos = x instanceof FalloDePlan ? x.hechos : 0;
      const motivo = rhError(x instanceof FalloDePlan ? x.causa : x, 'el servidor no respondió');
      this.aviso.set({ texto: `No se guardó lo de ${g.nombre}: ${motivo}.${hechos ? ' Una parte sí quedó: revisa su historia antes de repetirlo.' : ''}`, mal: true });
    }
  }

  edicion: HrCandidatoEdicion = {};
  nuevoEvento: { event_type: HrTalentTipoEvento; channel: HrTalentCanal | null; note: string } = { event_type: 'contacto', channel: null, note: '' };

  readonly historia = computed(() => historiaDe(this.ficha()));
  readonly expediente = computed(() => expedienteDe(this.ficha().documents, this.casilleros(), this.ficha().documentos_faltantes));
  readonly siguiente = computed(() => siguienteEtapa(this.ficha().stage));
  readonly opcionesEtapa = computed(() => ETAPAS.filter((e) => e.id !== this.ficha().stage));
  readonly opcionesCasillero = computed(() => [...this.casilleros(), { key: 'otro', label: 'Otro', obligatorio: false }]);
  /** ¿La acción abierta MARCA (o quita la marca)? */
  readonly marcando = computed(() => (this.accion() === 'spam' ? !this.ficha().is_spam : !this.ficha().no_rehire));
  readonly textoMotivo = computed(() => {
    if (!this.marcando()) return 'Nota (opcional)';
    return this.accion() === 'spam' ? 'Motivo (opcional)' : '¿Por qué no debe volver a entrar? (obligatorio)';
  });
  readonly textoConfirmar = computed(() => {
    if (this.accion() === 'spam') return this.marcando() ? 'Enviar a spam' : 'Sacar de spam';
    return this.marcando() ? 'Marcar como no recontratable' : 'Quitar la marca';
  });

  estadoPaso(id: HrTalentEtapa): 'hecho' | 'actual' | 'pendiente' {
    const actual = this.ficha().stage;
    const i = ETAPAS_DEL_FLUJO.findIndex((e) => e.id === id);
    const j = ETAPAS_DEL_FLUJO.findIndex((e) => e.id === actual);
    if (id === actual) return 'actual';
    if (actual === 'contratado' || (j >= 0 && i < j)) return 'hecho';
    return 'pendiente';
  }

  abrirAccion(a: Accion, objetivo: string | null = null): void {
    this.accion.set(a);
    this.objetivo.set(objetivo);
    this.motivo.set('');
    this.aviso.set(null);
    // «No apto» sale de su desplegable y su formulario se pinta más abajo: el foco va a su campo.
    if (a === 'no_apto') this.enfocar('[aria-label="No apto para el puesto"] input');
  }

  cerrarAccion(): void { this.abrirAccion(null); }

  abrirEdicion(): void {
    const f = this.ficha();
    this.edicion = { full_name: f.full_name, phone: f.phone, email: f.email, city_branch: f.city_branch, position_interest: f.position_interest };
    this.abrirAccion('editar');
  }

  private correr(obs: ReturnType<ReclutamientoService['ficha']>, ok: string, fallback: string): void {
    // Lo que espera su «Deshacer» se manda ANTES: si no, un rechazo pendiente llegaría después y ganaría.
    if (this.diferido.pendiente()) { void this.guardarYa(false).then(() => this.correr(obs, ok, fallback)); return; }
    this.ocupado.set(true);
    obs.subscribe({
      next: (f) => { this.ocupado.set(false); this.accion.set(null); this.aviso.set({ texto: ok, mal: false }); this.actualizada.emit(f); },
      error: (e) => { this.ocupado.set(false); this.aviso.set({ texto: rhError(e, fallback), mal: true }); },
    });
  }

  // ── [RH.27.1] Avanzar sin lo mínimo: el 409 del servidor se vuelve una pregunta (con el id: la ficha se reusa) ──
  private readonly pideConfirmarDe = signal<{ id: string; stage: HrTalentEtapa; motivos: string[] } | null>(null);
  readonly pideConfirmar = computed(() => { const x = this.pideConfirmarDe(); return x && x.id === this.ficha().id ? x : null; });

  mover(stage: HrTalentEtapa, confirm = false): void {
    // Lo que espera su «Deshacer» se manda ANTES (rechazar y luego «Pasar a» dentro de los 5 s: gana lo último).
    if (this.diferido.pendiente()) { void this.guardarYa(false).then(() => this.mover(stage, confirm)); return; }
    const id = this.ficha().id;
    this.etapaElegida.set(null);
    this.pideConfirmarDe.set(null);
    this.ocupado.set(true);
    this.api.moverEtapa(id, stage, confirm).subscribe({
      next: (f) => {
        this.ocupado.set(false); this.accion.set(null);
        this.aviso.set({ texto: confirm ? `Pasó a ${etapaLabel(stage)}; quedó anotado que lo decidiste tú.` : `Pasó a ${etapaLabel(stage)}.`, mal: false });
        this.actualizada.emit(f);
      },
      error: (e) => {
        this.ocupado.set(false);
        const motivos = motivosSinMinimos(e);
        if (motivos && !confirm) { this.pideConfirmarDe.set({ id, stage, motivos }); this.aviso.set(null); return; }
        this.aviso.set({ texto: rhError(e, 'No se pudo mover de etapa.'), mal: true });
      },
    });
  }

  cancelarAvance(): void { this.pideConfirmarDe.set(null); }

  guardarEdicion(): void {
    this.correr(this.api.editar(this.ficha().id, this.edicion), 'Datos corregidos.', 'No se pudieron guardar los datos.');
  }

  marcar(): void {
    const id = this.ficha().id;
    const obs = this.accion() === 'spam'
      ? this.api.spam(id, this.marcando(), this.motivo())
      : this.api.noRecontratable(id, this.marcando(), this.motivo());
    this.correr(obs, 'Listo.', 'No se pudo guardar la marca.');
  }

  /** `[RH.28.6]` Descartado del todo, con su motivo (el servidor lo exige igual). */
  marcarNoApto(): void {
    const m = this.motivo().trim();
    if (m.length < 3) { this.aviso.set({ texto: 'Escribe por qué no es apto.', mal: true }); return; }
    this.correr(this.api.noApto(this.ficha().id, m), 'Marcado como no apto: pasó a Rechazado.', 'No se pudo marcar como no apto.');
  }

  abrirPsico(): void {
    const p = this.psicoTests();
    this.psico = {
      integritest: (p?.integritest || null) as HrIntegritest | null, stabilitest: (p?.stabilitest || null) as HrStabilitest | null,
      hrAvatar: typeof p?.hrAvatar === 'number' ? String(p.hrAvatar) : '',
    };
    this.abrirAccion('psico');
  }

  guardarPsico(): void {
    const r = cambiosPsico(this.psicoTests(), this.psico);
    if ('error' in r) { this.aviso.set({ texto: r.error, mal: r.error !== 'No cambiaste nada.' }); return; }
    this.correr(this.api.psicometricas(this.ficha().id, r.body), 'Psicométricas guardadas.', 'No se pudieron guardar las psicométricas.');
  }

  etiquetaIntegritest(k: string | null | undefined): { label: string; tono: string } {
    return HR_INTEGRITEST.find((x) => x.key === k) ?? { label: 'Sin capturar', tono: 'gris' };
  }

  etiquetaStabilitest(k: string | null | undefined): { label: string; tono: string } {
    return HR_STABILITEST.find((x) => x.key === k) ?? { label: 'Sin capturar', tono: 'gris' };
  }

  /** El tono de la prueba en las marcas que ya usa la ficha (rojo «mal», ámbar «aviso», verde «etapa»). */
  tonoPsico(t: string): string { return t === 'mal' ? 'mal' : t === 'aviso' ? 'aviso' : t === 'ok' ? 'ok' : 'gris'; }

  verConversacion(): void {
    const id = this.ficha().id;
    this.cargandoConversacion.set(true);
    this.errorConversacionDe.set(null);
    this.api.conversacion(id).subscribe({
      next: (c) => { this.cargandoConversacion.set(false); this.conversacionDe.set({ id, c }); },
      error: (e) => { this.cargandoConversacion.set(false); this.errorConversacionDe.set({ id, e: rhError(e, 'No se pudo leer la conversación.') }); },
    });
  }

  nombreTipo(t: string): string {
    return ({ image: 'foto', document: 'documento', audio: 'audio', video: 'video', sticker: 'sticker', location: 'ubicación', interactive: 'botón', button: 'botón', template: 'plantilla' } as Record<string, string>)[t] ?? t;
  }

  papelera(reason: 'manual' | 'cierre_seguimiento'): void {
    this.correr(this.api.aPapelera(this.ficha().id, reason), 'Enviado a la papelera.', 'No se pudo mandar a la papelera.');
  }

  restaurar(): void {
    this.correr(this.api.restaurar(this.ficha().id), 'Restaurado.', 'No se pudo restaurar.');
  }

  retirar(): void {
    const llave = this.objetivo();
    if (!llave) return;
    this.correr(this.api.retirarDocumento(this.ficha().id, llave, this.motivo()), 'Documento retirado.', 'No se pudo retirar el documento.');
  }

  registrar(): void {
    const e = this.nuevoEvento;
    if (e.event_type === 'nota' && !e.note.trim()) { this.aviso.set({ texto: 'Una nota sin texto no dice nada.', mal: true }); return; }
    this.ocupado.set(true);
    this.api.evento(this.ficha().id, { event_type: e.event_type, channel: e.channel, note: e.note.trim() || null }).subscribe({
      next: () => {
        this.nuevoEvento = { event_type: 'contacto', channel: null, note: '' };
        this.api.ficha(this.ficha().id).subscribe({
          next: (f) => { this.ocupado.set(false); this.aviso.set({ texto: 'Registrado.', mal: false }); this.actualizada.emit(f); },
          error: () => { this.ocupado.set(false); this.aviso.set({ texto: 'Registrado. Recarga para verlo.', mal: false }); },
        });
      },
      error: (err) => { this.ocupado.set(false); this.aviso.set({ texto: rhError(err, 'No se pudo registrar.'), mal: true }); },
    });
  }

  async subir(ev: Event): Promise<void> {
    const input = ev.target as HTMLInputElement;
    const archivo = input.files?.[0];
    input.value = '';
    const slot = this.casillero();
    if (!archivo || !slot) return;
    if (archivo.size > MAX_DOCUMENTO_BYTES) { this.aviso.set({ texto: 'El archivo pasa de 10 MB.', mal: true }); return; }
    this.ocupado.set(true);
    try {
      const file_base64 = await leerComoDataUri(archivo);
      this.ocupado.set(false);
      this.casillero.set(null);
      this.correr(this.api.subirDocumento(this.ficha().id, { slot, file_name: archivo.name, file_base64 }), 'Documento subido.', 'No se pudo subir el documento.');
    } catch {
      this.ocupado.set(false);
      this.aviso.set({ texto: 'No se pudo leer el archivo.', mal: true });
    }
  }

  estiloNombre(e: keyof typeof HR_ESTILOS_LIDERAZGO): string {
    return HR_ESTILOS_LIDERAZGO[e].nombre;
  }

  /** `[RH.2.4]` Genera una liga personal (subir el CV o el cuestionario de liderazgo; vence en 7 días). */
  pedirLiga(form: 'cv' | 'liderazgo' | 'aptitudes'): void {
    this.ocupado.set(true);
    this.api.crearLiga(this.ficha().id, form).subscribe({
      next: (l) => {
        this.ocupado.set(false);
        (form === 'cv' ? this.liga : form === 'liderazgo' ? this.ligaLiderazgo : this.ligaAptitudes).set(l);
        this.aviso.set(null);
      },
      error: (e) => { this.ocupado.set(false); this.aviso.set({ texto: rhError(e, 'No se pudo generar la liga.'), mal: true }); },
    });
  }

  copiarLiga(l: HrLigaCreadaDto): void {
    const ok = () => this.aviso.set({ texto: 'Mensaje con la liga copiado: pégalo en WhatsApp.', mal: false });
    const mal = () => this.aviso.set({ texto: 'No se pudo copiar: selecciona la liga y cópiala a mano.', mal: true });
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(l.mensaje).then(ok, mal); else mal();
  }

  /** `[RH.3.3.4b]` Abre la petición con lo obligatorio que le falta ya marcado. */
  abrirPedirDocumentos(): void {
    const pedibles = new Set(this.pedibles().map((c) => c.key));
    this.pedidos.set(new Set(this.ficha().documentos_faltantes.filter((k) => pedibles.has(k))));
    this.peticionDe.set(null);
    this.abrirAccion('pedir_docs');
  }

  cerrarPeticion(): void { this.peticionDe.set(null); }

  alternarPedido(key: string, marcado: boolean): void {
    const s = new Set(this.pedidos());
    if (marcado) s.add(key); else s.delete(key);
    this.pedidos.set(s);
  }

  /**
   * `[RH.3.3.4b]` La lista siempre queda registrada en el servidor. Si se le pudo escribir, basta el aviso; si no (fuera
   * de la ventana de 24 h, o sin WhatsApp), se queda a la vista el porqué y cómo pedírselos por otro medio.
   */
  pedirDocumentos(): void {
    const id = this.ficha().id;
    const orden = this.pedibles().map((c) => c.key).filter((k) => this.pedidos().has(k));
    this.ocupado.set(true);
    this.api.pedirDocumentos(id, orden).subscribe({
      next: (r) => {
        this.ocupado.set(false);
        this.accion.set(null);
        if (r.motivo === 'enviado') this.aviso.set({ texto: `Le mandé por WhatsApp la lista de ${r.solicitados.length} documento(s).`, mal: false });
        else if (r.motivo === 'nada_que_pedir') this.aviso.set({ texto: 'No hay nada que pedirle: ya tiene esos documentos.', mal: false });
        else this.peticionDe.set({ id, r });
        // La petición queda en su historia: se recarga la ficha.
        this.api.ficha(id).subscribe({ next: (f) => this.actualizada.emit(f), error: () => undefined });
      },
      error: (e) => { this.ocupado.set(false); this.aviso.set({ texto: rhError(e, 'No se pudieron pedir los documentos.'), mal: true }); },
    });
  }

  copiarListaDocumentos(p: HrPedirDocumentosResultadoDto): void {
    const etiqueta = (k: string) => this.casilleros().find((c) => c.key === k)?.label ?? k;
    const texto = listaParaCopiar(p.solicitados.map(etiqueta));
    const ok = () => this.aviso.set({ texto: 'Lista copiada: pégala en el medio por el que le escribas.', mal: false });
    const mal = () => this.aviso.set({ texto: 'No se pudo copiar.', mal: true });
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(texto).then(ok, mal); else mal();
  }

  fusionar(absorbId: string): void {
    this.ocupado.set(true);
    this.api.fusionar(this.ficha().id, absorbId).subscribe({
      next: (r) => {
        this.accion.set(null);
        const texto = r.rellenados.length ? `Fusionado. Se recuperaron: ${r.rellenados.join(', ')}.` : 'Fusionado. El otro registro no tenía datos que éste no tuviera.';
        this.api.ficha(this.ficha().id).subscribe({
          next: (f) => { this.ocupado.set(false); this.aviso.set({ texto, mal: false }); this.actualizada.emit(f); this.fusionado.emit(r.conservado); },
          error: () => { this.ocupado.set(false); this.aviso.set({ texto, mal: false }); this.fusionado.emit(r.conservado); },
        });
      },
      error: (e) => { this.ocupado.set(false); this.aviso.set({ texto: rhError(e, 'No se pudo fusionar.'), mal: true }); },
    });
  }
}
