import { ChangeDetectionStrategy, Component, effect, inject, input, output, signal, untracked } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import type { HrIncidenciaDelDia, HrIncidenciaDto, HrQuitarReabriendoDto, HrTipoIncidenciaDto } from '@megadulces/contracts';
import { RhService, rhError } from '../rh.service';

/**
 * `[RH.29.4]` Lo que ya tiene el día, dentro del globo de la celda de /rh/asistencia: cada incidencia con «Quitar»
 * (justificante obligatorio; se ANULA, no se borra: queda en su bitácora) y, abajo, las que se quitaron ese día con
 * quién y por qué. Antes, quitar sólo se podía desde Incidencias, buscando a la persona.
 *
 * Quitar es de quien califica (`HR_INCIDENTS_CALIFICAR`): el servidor lo vuelve a revisar (`rechazoDelPaso`).
 *
 * `[RH.29.6]` En una semana CERRADA para prenómina (opción A): «Reabrir y quitar» reabre la semana con el mismo
 * justificante y la quita en un paso; además pide el permiso de cerrar semanas (`HR_PERIOD_CLOSE`). Sin él, se dice
 * quién puede hacerlo en vez de ofrecer un botón que el servidor va a rechazar.
 */
@Component({
  selector: 'app-rh-incidencias-del-dia',
  standalone: true,
  imports: [DatePipe, FormsModule, ButtonModule, InputTextModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (incidencias().length || quitadas().length || errorQuitadas()) {
      <section class="id-caja" aria-label="Incidencias de este día">
        @if (incidencias().length) {
          <h4>Ya tiene</h4>
          <ul class="id-lista">
            @for (i of incidencias(); track i.id) {
              <li class="id-fila">
                <span class="id-et">{{ i.etiqueta }}@if (i.nota) { <span class="id-nota"> · {{ i.nota }}</span> }</span>
                @if (puedeQuitar() && (!semanaCerrada() || puedeReabrir())) {
                  @if (quitando() === i.id) {
                    <span class="id-quitar">
                      @if (semanaCerrada()) {
                        <span class="id-cerrada" role="note">La semana está cerrada para prenómina: se reabre con este justificante y hay que volver a cerrarla y firmarla.</span>
                      }
                      <input pInputText [ngModel]="motivo()" (ngModelChange)="motivo.set($event)" placeholder="¿Por qué se quita?"
                             aria-label="Justificante para quitar la incidencia" (keydown.enter)="$event.preventDefault(); quitar(i)" />
                      <span class="id-btns">
                        <p-button [label]="semanaCerrada() ? 'Reabrir y quitar' : 'Quitar incidencia'" severity="danger" size="small" [loading]="ocupado()" (onClick)="quitar(i)" />
                        <p-button label="Cancelar" [text]="true" size="small" severity="secondary" (onClick)="cancelar()" />
                      </span>
                    </span>
                  } @else {
                    <p-button label="Quitar" [text]="true" size="small" severity="secondary" (onClick)="empezar(i.id)"
                              [ariaLabel]="'Quitar ' + i.etiqueta" />
                  }
                }
              </li>
            }
          </ul>
          @if (puedeQuitar() && semanaCerrada() && !puedeReabrir()) {
            <p class="id-gris">Semana cerrada para prenómina: para quitar una, la reabre quien cierra semanas.</p>
          }
          @if (aviso(); as a) { <p class="id-aviso" role="alert">{{ a }}</p> }
        }
        @if (quitadas().length) {
          <h4>Quitadas</h4>
          <ul class="id-lista id-gris">
            @for (q of quitadas(); track q.id) {
              <li>{{ nombreTipo(q.incident_type) }} · la quitó {{ q.voided_by_name || 'Sin dato' }}@if (q.voided_at) { el {{ q.voided_at | date: 'd MMM HH:mm' }}}: {{ q.void_reason }}</li>
            }
          </ul>
        } @else if (errorQuitadas()) {
          <p class="id-gris">No se pudieron cargar las quitadas.</p>
        }
      </section>
    }
  `,
  styles: [`
    :host { display: block; }
    .id-caja { display: flex; flex-direction: column; gap: var(--sp-1); padding-bottom: var(--sp-3); margin-bottom: var(--sp-3); border-bottom: 1px solid var(--border-color); }
    h4 { margin: 0; font-size: var(--fs-xs); font-weight: 600; color: var(--text-muted); }
    .id-lista { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: var(--sp-1); font-size: var(--fs-sm); color: var(--text-main); }
    .id-fila { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--sp-2); }
    .id-nota { color: var(--text-muted); }
    .id-quitar { display: flex; flex-direction: column; gap: var(--sp-1); width: 100%; }
    .id-btns { display: flex; gap: var(--sp-2); }
    .id-aviso { margin: 0; font-size: var(--fs-xs); color: var(--bad-soft-fg); }
    .id-gris { color: var(--text-muted); font-size: var(--fs-xs); margin: 0; }
    .id-cerrada { font-size: var(--fs-xs); color: var(--warn-soft-fg); }
  `],
})
export class RhIncidenciasDelDiaComponent {
  private readonly api = inject(RhService);

  /** Las del día tal como las pinta la celda (vigentes y por calificar). */
  readonly incidencias = input<HrIncidenciaDelDia[]>([]);
  readonly site = input<string | null>(null);
  readonly codigo = input.required<string>();
  readonly fecha = input.required<string>();
  readonly tipos = input<HrTipoIncidenciaDto[]>([]);
  readonly puedeQuitar = input(false);
  /** `[RH.29.6]` El día cae en una semana cerrada para prenómina, y si quien la ve puede reabrirla. */
  readonly semanaCerrada = input(false);
  readonly puedeReabrir = input(false);
  /** Se quitó una: la página recalcula y lo dice. */
  readonly quitada = output<HrIncidenciaDto>();
  /** `[RH.29.6]` Para quitarla se reabrieron estas semanas (se emite antes de `quitada`). */
  readonly reabrioSemanas = output<HrQuitarReabriendoDto['reabiertas']>();

  readonly quitadas = signal<HrIncidenciaDto[]>([]);
  readonly errorQuitadas = signal(false);
  readonly quitando = signal<string | null>(null);
  readonly motivo = signal('');
  readonly aviso = signal<string | null>(null);
  readonly ocupado = signal(false);

  constructor() {
    // Las quitadas sólo le importan a quien puede quitar: a quien sólo captura no se le pide nada de más.
    effect(() => {
      const site = this.site();
      const codigo = this.codigo();
      const fecha = this.fecha();
      if (!site || !this.puedeQuitar()) return;
      untracked(() => this.cargarQuitadas(site, codigo, fecha));
    });
  }

  private cargarQuitadas(site: string, codigo: string, fecha: string): void {
    this.errorQuitadas.set(false);
    this.api.incidencias({ site_code: site, date_from: fecha, date_to: fecha, statuses: 'anulada', person_code: codigo }).subscribe({
      next: (r) => this.quitadas.set((r ?? []).filter((x) => x?.status === 'anulada')),
      error: () => { this.quitadas.set([]); this.errorQuitadas.set(true); },
    });
  }

  nombreTipo(tipo: string): string {
    return this.tipos().find((t) => t.tipo === tipo)?.etiqueta ?? tipo;
  }

  empezar(id: string): void { this.quitando.set(id); this.motivo.set(''); this.aviso.set(null); }
  cancelar(): void { this.quitando.set(null); this.motivo.set(''); this.aviso.set(null); }

  quitar(i: HrIncidenciaDelDia): void {
    const motivo = this.motivo().trim();
    if (!motivo) { this.aviso.set('Escribe por qué se quita: queda en el historial.'); return; }
    if (this.ocupado()) return;
    this.ocupado.set(true);
    this.aviso.set(null);
    const listo = (r: HrIncidenciaDto) => { this.ocupado.set(false); this.quitando.set(null); this.motivo.set(''); this.quitada.emit(r); };
    const fallo = (e: unknown) => { this.ocupado.set(false); this.aviso.set(rhError(e, 'No se quitó la incidencia.')); };
    if (this.semanaCerrada()) {
      this.api.quitarIncidenciaReabriendo(i.id, motivo).subscribe({
        next: (r) => { this.reabrioSemanas.emit(r.reabiertas); listo(r.incidencia); },
        error: fallo,
      });
      return;
    }
    this.api.paso(i.id, 'anular', motivo).subscribe({ next: listo, error: fallo });
  }
}
