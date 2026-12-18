import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { ButtonModule } from 'primeng/button';
import { TextareaModule } from 'primeng/textarea';
import { AgenteSuiteService, Turno } from '../agente-suite.service';
import { mdAHtml } from '../../../shared/markdown/md-a-html';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { irConservandoPanel } from '../../../core/panel/ir-conservando-panel';

const MAX_CARACTERES = 4_000;

/**
 * `[PAS.3.1]` Pregúntale a la Suite (ADR-137). Tipo `captura`: se registra una pregunta y la respuesta llega
 * abajo, con los pasos que dio el agente mientras trabajaba. La pantalla es sólo la vista: el historial y la
 * pregunta en curso viven en `AgenteSuiteService`, así que salir y volver no pierde nada.
 */
@Component({
  selector: 'app-agente-suite',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, ButtonModule, TextareaModule, LoadStateComponent],
  template: `
    <div class="surf-page">
      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <h1>Pregúntale a la Suite</h1>
          <p class="surf-page-sub">Responde con los datos y documentos; no cambia nada.</p>
        </div>
      </header>

      <form class="pq-composer" (ngSubmit)="enviar()">
        <label for="pq-pregunta" class="pq-label">Tu pregunta</label>
        <p id="pq-memoria" class="pq-ayuda">No recuerda tus preguntas anteriores: incluye todo en cada una.</p>
        <textarea
          #campo
          id="pq-pregunta"
          name="pregunta"
          pTextarea
          rows="3"
          autocomplete="off"
          enterkeyhint="send"
          aria-describedby="pq-memoria"
          [maxlength]="max"
          [ngModel]="texto()"
          (ngModelChange)="texto.set($event)"
          (keydown.enter)="alEnter($event)"
          placeholder="¿Cuántos pedidos entraron hoy por sucursal?"
        ></textarea>
        <div class="pq-composer-pie">
          <span class="pq-ayuda pq-atajo">Enter envía · Mayús + Enter, otro renglón</span>
          @if (pensando()) {
            <p-button type="button" label="Detener" icon="pi pi-stop" severity="secondary" [outlined]="true" (onClick)="servicio.detener()" />
          } @else {
            <p-button type="submit" label="Preguntar" icon="pi pi-send" [disabled]="!puedeEnviar()" />
          }
        </div>
      </form>

      <!-- Una sola línea para el lector de pantalla: el estado, sin el contador ni los pasos. -->
      <p class="pq-sr" role="status">{{ anuncio() }}</p>

      <app-load-state
        [isEmpty]="turnos().length === 0"
        emptyIcon="pi-comments"
        emptyTitle="Sin preguntas en esta visita"
        emptyHint="La respuesta sale de la base y los documentos de la Suite."
      >
        <section class="pq-hilo">
          @for (t of turnos(); track t.id) {
            <article class="pq-turno">
              <p class="pq-pregunta">{{ t.pregunta }}</p>

              @if (t.estado === 'pensando') {
                <p class="pq-estado"><i class="pi pi-spin pi-spinner" aria-hidden="true"></i> Trabajando <span aria-hidden="true">· {{ segundos(t) }} s</span></p>
                @if (t.pasos.length) {
                  <ol class="pq-pasos">
                    @for (p of t.pasos; track $index) { <li>{{ p }}</li> }
                  </ol>
                }
              } @else {
                <app-load-state
                  [error]="t.estado === 'fallo' ? t.motivo : null"
                  errorTitle="No se pudo responder"
                  (retry)="servicio.reintentar(t)"
                >
                  @if (t.estado === 'detenida') {
                    <p class="pq-estado"><i class="pi pi-stop-circle" aria-hidden="true"></i> Detenida a los {{ segundos(t) }} s.</p>
                  } @else {
                    <div class="md-respuesta" [innerHTML]="html(t.respuesta?.respuesta ?? '')" (click)="alClicLiga($event)"></div>
                  }
                </app-load-state>
                <p class="pq-meta">
                  @if (t.estado === 'lista') { Tardó {{ duracion(t.respuesta?.ms) }} · }
                  {{ costo(t) }}
                </p>
                @if (t.pasos.length) {
                  <details class="pq-detalle">
                    <summary>{{ t.pasos.length }} {{ t.pasos.length === 1 ? 'paso' : 'pasos' }}</summary>
                    <ol class="pq-pasos">
                      @for (p of t.pasos; track $index) { <li>{{ p }}</li> }
                    </ol>
                  </details>
                }
              }
            </article>
          }
        </section>
      </app-load-state>
    </div>
  `,
  styles: [`
    :host { display: block; container-type: inline-size; }
    @container (max-width: 34rem) {
      .pq-composer-pie { justify-content: flex-end; }
      .pq-atajo { display: none; }
    }
    .pq-sr { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
    .pq-composer { display: flex; flex-direction: column; gap: var(--sp-2); max-width: 72rem; }
    .pq-label { font-size: var(--fs-sm); font-weight: var(--fw-medium); color: var(--text-main); }
    .pq-composer textarea { width: 100%; resize: vertical; font-size: var(--fs-body); }
    .pq-composer-pie { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3); flex-wrap: wrap; }
    .pq-ayuda { margin: 0; font-size: var(--fs-xs); color: var(--text-muted); }

    .pq-hilo { display: flex; flex-direction: column; gap: var(--sp-6); margin-top: var(--sp-6); max-width: 72rem; }
    .pq-turno { display: flex; flex-direction: column; gap: var(--sp-3); padding-top: var(--sp-4); border-top: 1px solid var(--border-color); }
    .pq-pregunta { margin: 0; font-size: var(--fs-body); font-weight: var(--fw-medium); color: var(--text-muted); white-space: pre-wrap; }
    .pq-estado { margin: 0; font-size: var(--fs-sm); color: var(--text-muted); display: flex; align-items: center; gap: var(--sp-2); }
    .pq-meta { margin: 0; font-size: var(--fs-xs); color: var(--text-faint); font-variant-numeric: tabular-nums; }
    .pq-pasos { margin: 0; padding-left: var(--sp-6); font-size: var(--fs-xs); color: var(--text-muted); display: flex; flex-direction: column; gap: var(--sp-1); overflow-wrap: anywhere; }
    .pq-detalle summary { cursor: pointer; font-size: var(--fs-xs); color: var(--text-muted); min-height: 2rem; display: flex; align-items: center; }
    .pq-detalle summary:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; }
    @media (pointer: coarse) { .pq-detalle summary { min-height: 44px; } }

  `],
})
export class AgenteSuiteComponent {
  readonly servicio = inject(AgenteSuiteService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly router = inject(Router);
  private readonly campo = viewChild<ElementRef<HTMLTextAreaElement>>('campo');

  readonly max = MAX_CARACTERES;
  /** Lo que se escribe no se borra con «Reintentar» ni se bloquea mientras el agente trabaja. */
  readonly texto = signal('');
  readonly turnos = this.servicio.turnos;
  readonly pensando = this.servicio.pensando;
  private readonly cache = new Map<string, SafeHtml>();

  readonly puedeEnviar = computed(() => {
    const t = this.texto().trim();
    return t.length > 0 && t.length <= MAX_CARACTERES && !this.pensando();
  });

  readonly anuncio = computed(() => {
    const ultimo = this.turnos()[0];
    if (!ultimo) return '';
    if (ultimo.estado === 'pensando') return 'Trabajando en tu pregunta';
    if (ultimo.estado === 'lista') return 'Respuesta lista';
    if (ultimo.estado === 'detenida') return 'Pregunta detenida';
    return 'No se pudo responder';
  });

  constructor() {
    queueMicrotask(() => this.campo()?.nativeElement.focus());
  }

  alEnter(ev: Event): void {
    const k = ev as KeyboardEvent;
    if (k.shiftKey || k.isComposing) return;
    k.preventDefault();
    this.enviar();
  }

  enviar(): void {
    if (!this.puedeEnviar()) return;
    if (this.servicio.preguntar(this.texto())) this.texto.set('');
  }

  segundos(t: Turno): number {
    const hasta = t.fin ?? this.servicio.ahora();
    return Math.max(0, Math.round((hasta - t.inicio) / 1000));
  }

  duracion(ms: number | undefined): string {
    const s = Math.round((ms ?? 0) / 1000);
    return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
  }

  /** Lo que gastó la pregunta, también si falló o se detuvo; lo que no se sabe se dice. */
  costo(t: Turno): string {
    const usd = t.respuesta?.costo_usd;
    if (usd == null) return 'Costo: sin dato';
    if (usd < 0.01) return 'Menos de US$ 0.01 de uso, sin impuestos';
    return `US$ ${usd.toFixed(2)} de uso, sin impuestos`;
  }

  html(md: string): SafeHtml {
    const hit = this.cache.get(md);
    if (hit) return hit;
    // `mdAHtml` escapa todo (también comillas) antes de armar etiquetas, y no deja pasar `//dominio` como
    // liga interna: lo que sale es nuestro HTML.
    const safe = this.sanitizer.bypassSecurityTrustHtml(mdAHtml(md));
    this.cache.set(md, safe);
    return safe;
  }

  /** Las ligas internas navegan por el router; Ctrl, Cmd, Mayús o el botón medio abren pestaña como siempre. */
  alClicLiga(ev: MouseEvent): void {
    if (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.button !== 0) return;
    const a = (ev.target as HTMLElement | null)?.closest('a[data-internal]') as HTMLAnchorElement | null;
    if (!a) return;
    ev.preventDefault();
    void irConservandoPanel(this.router, a.getAttribute('href') ?? '/');
  }
}
