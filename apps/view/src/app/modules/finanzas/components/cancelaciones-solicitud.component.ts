import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { TextareaModule } from 'primeng/textarea';
import type { CancelacionEnLista, CancelacionesDeSolicitudes } from '@megadulces/contracts';
import { ComprobacionesService } from '../comprobaciones.service';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { money } from '../../../shared/util';
import { botonAutorizar, diaCorto, motivoDeFalla, sePuedeAutorizar, textoDelPlan } from './cancelacion-solicitud.ayudas';

/** Lo que se está haciendo con UNA fila: confirmar que se autoriza, o escribir por qué no. */
type Paso = { id: string; que: 'autorizar' | 'negar' } | null;

/**
 * `[PGP.122.23]` — **Aprobación › «Solicitudes · cancelaciones»** (pedido de Francisco, 2026-12-08). La pregunta: «¿qué
 * cancelaciones de solicitudes me toca autorizar?». Dos partes, como se pidió:
 *  1. **Las que ya estaban aprobadas**: la persona pidió cancelarlas y aquí se autoriza o no. Van primero porque son las
 *     que piden algo (la más vieja arriba); lo ya decidido, plegado con su conteo.
 *  2. **Las canceladas sin aprobar**: se cancelaron solas (nadie las había firmado). Sólo se ven, de los últimos días.
 *
 * Autorizar hace lo que el vale pide HOY (lo decide el servidor): cancelarla en Kepler, o sólo cerrarla aquí. Si no se
 * puede (el gasto vivo, se está escribiendo), no se ofrece el botón y se dice qué hacer.
 */
@Component({
  selector: 'app-cancelaciones-solicitud',
  standalone: true,
  imports: [ButtonModule, TableModule, TextareaModule, SucursalPipe, LoadStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- Cargando, error y lista no se pintan igual: el error dice qué hacer y ofrece reintentar. -->
    <app-load-state [loading]="!datos() && !error()" [error]="error()" [isEmpty]="false" [skeletonRows]="3"
                    errorTitle="No se pudieron cargar las cancelaciones" (retry)="reintentar.emit()">
    @if (datos(); as d) {
      <!-- Arriba, la respuesta: cuántas esperan tu decisión y cuánto suman. -->
      <h2 class="cn-tot">
        @if (d.por_autorizar.length) {
          {{ d.por_autorizar.length === 1 ? '1 cancelación' : d.por_autorizar.length + ' cancelaciones' }} por autorizar · {{ money(montoDe(d.por_autorizar)) }} con IVA
        } @else {
          Ninguna cancelación por autorizar
        }
      </h2>
      <div class="cn-sub" role="status" aria-live="polite">@if (aviso(); as a) { <span [class.cn-mal]="a.mal">{{ a.texto }}</span> }</div>

      <section class="cn-sec" aria-labelledby="cn-h-aprobadas">
        <h3 class="cn-h" id="cn-h-aprobadas">Ya estaban aprobadas
          <span class="cn-n">{{ d.por_autorizar.length }} por autorizar</span></h3>
        @if (!d.por_autorizar.length) {
          <p class="cn-muted">Nadie ha pedido cancelar una solicitud aprobada.</p>
        }
        @for (f of d.por_autorizar; track f.id) {
          <article class="cn-it" [attr.aria-busy]="actuando() === f.id || null">
            <div class="cn-head">
              <span class="cn-folio">{{ f.folio_solicitud || 'sin folio' }}</span>
              @if (f.sucursal) { <span class="cn-faint">{{ f.sucursal | sucursal }}</span> }
              <span class="cn-prov">{{ f.proveedor || 'sin proveedor' }}</span>
              <span class="cn-grow"></span>
              <span class="cn-imp">{{ money(f.importe) }} <span class="cn-faint">con IVA</span></span>
            </div>
            <p class="cn-pide">La pidió {{ f.pidio || 'quien levantó el gasto' }} el {{ dia(f.pedida_at) }}: <q>{{ f.motivo || 'sin motivo' }}</q></p>
            <p class="cn-plan" [class.cn-mal]="!sePuede(f)">{{ plan(f) }}</p>
            @if (f.nota) { <p class="cn-plan cn-mal">{{ f.nota }}</p> }

            @if (paso()?.id === f.id && paso()?.que === 'negar') {
              <div class="cn-negar">
                <label class="cn-lbl" [attr.for]="'cn-nota-' + f.id">Nota para quien la pidió (opcional)</label>
                <textarea pTextarea [id]="'cn-nota-' + f.id" rows="2" maxlength="500" class="cn-txt" [value]="nota()"
                          (input)="nota.set($any($event.target).value)"></textarea>
                <div class="cn-act">
                  <button pButton type="button" class="p-button-text p-button-sm" [disabled]="!!actuando()" (click)="paso.set(null)">Volver</button>
                  <button pButton type="button" class="p-button-outlined p-button-sm" [loading]="actuando() === f.id" [disabled]="!!actuando()"
                          (click)="decidir(f, false)">No autorizar<span class="cn-sr"> la cancelación de {{ f.folio_solicitud || 'sin folio' }}</span></button>
                </div>
              </div>
            } @else if (paso()?.id === f.id && paso()?.que === 'autorizar') {
              <!-- El segundo clic: «No» queda donde estaba el botón, para que un doble clic caiga en lo seguro. -->
              <div class="cn-act">
                <span class="cn-conf">{{ confirmacion(f) }}</span>
                <button pButton type="button" class="p-button-text p-button-sm" [disabled]="!!actuando()" (click)="paso.set(null)">No</button>
                <button pButton type="button" class="p-button-danger p-button-sm" [loading]="actuando() === f.id" [disabled]="!!actuando()"
                        (click)="decidir(f, true)">Sí, cancelar<span class="cn-sr"> {{ f.folio_solicitud || 'la solicitud' }}</span></button>
              </div>
            } @else {
              <div class="cn-act">
                <button pButton type="button" class="p-button-text p-button-sm" [disabled]="!!actuando()" (click)="negar(f)">No autorizar<span class="cn-sr"> la cancelación de {{ f.folio_solicitud || 'sin folio' }}</span></button>
                @if (sePuede(f)) {
                  <button pButton type="button" class="p-button-danger p-button-outlined p-button-sm" [disabled]="!!actuando()"
                          (click)="paso.set({ id: f.id, que: 'autorizar' })">{{ autorizarTexto(f) }}</button>
                }
              </div>
            }
          </article>
        }
        @if (d.decididas.length) {
          <details class="cn-pleg">
            <summary>Ya decididas <span class="cn-n">{{ d.decididas.length }} en los últimos {{ d.dias }} días</span></summary>
            <ul class="cn-lista">
              @for (f of d.decididas; track f.id) {
                <li>
                  <span class="cn-folio">{{ f.folio_solicitud || 'sin folio' }}</span>
                  <span>{{ f.proveedor || 'sin proveedor' }} · {{ money(f.importe) }} con IVA</span>
                  <span class="cn-faint">{{ f.estado === 'executed' ? 'Cancelada' : 'No autorizada' }} por {{ f.decidida_por || '—' }} el {{ dia(f.decidida_at) }}@if (f.nota) { · {{ f.nota }}}</span>
                  <!-- [PGP.122.23] DS76: la canceló quien autoriza sin que se la pidieran en la Suite: se dice, con su motivo. -->
                  @if (f.por_quien_autoriza) { <span class="cn-faint">sin que la pidieran: <q>{{ f.motivo || 'sin motivo' }}</q></span> }
                </li>
              }
            </ul>
          </details>
        }
      </section>

      <section class="cn-sec" aria-labelledby="cn-h-solas">
        <h3 class="cn-h" id="cn-h-solas">Canceladas sin aprobar
          <span class="cn-n">{{ d.sin_aprobar.length }} en los últimos {{ d.dias }} días · {{ money(montoDe(d.sin_aprobar)) }} con IVA</span></h3>
        @if (!d.sin_aprobar.length) {
          <p class="cn-muted">Nadie canceló una solicitud antes de que la firmaran en los últimos {{ d.dias }} días.</p>
        } @else {
          <p-table [value]="d.sin_aprobar" dataKey="id" size="small" class="surf-table surf-table--plain dt-stack cn-tabla">
            <ng-template #caption><span class="cn-sr">Solicitudes canceladas antes de firmarse</span></ng-template>
            <ng-template #header>
              <tr>
                <th scope="col">Folio de solicitud</th>
                <th scope="col">Proveedor</th>
                <th scope="col">Quién y cuándo</th>
                <th scope="col">Motivo</th>
                <th scope="col" class="comm-num">Importe con IVA</th>
              </tr>
            </ng-template>
            <ng-template #body let-f>
              <tr>
                <td class="dt-id" role="cell">
                  <span class="cn-folio">{{ f.folio_solicitud || 'sin folio' }}</span>
                  @if (f.sucursal) { <div class="cn-faint">{{ f.sucursal | sucursal }}</div> }
                </td>
                <td data-label="Proveedor" role="cell">{{ f.proveedor || '—' }}</td>
                <td data-label="Quién y cuándo" role="cell">{{ f.pidio || '—' }}@if (f.por_quien_autoriza) { <span class="cn-faint">(autoriza gastos)</span> } <span class="cn-faint">el {{ dia(f.decidida_at || f.pedida_at) }}</span></td>
                <td data-label="Motivo" role="cell">{{ f.motivo || '—' }}</td>
                <td class="comm-num dt-num" data-label="Importe con IVA" role="cell">{{ money(f.importe) }}</td>
              </tr>
            </ng-template>
          </p-table>
        }
      </section>
    }
    </app-load-state>
  `,
  styles: [`
    :host { display: block; }
    .cn-tot { margin: var(--sp-2) 0 0; font-size: var(--fs-lg); font-weight: var(--fw-bold); color: var(--fg-1); font-variant-numeric: tabular-nums; }
    .cn-sub { min-height: 1.2em; font-size: var(--fs-sm); color: var(--fg-2); }
    .cn-muted { margin: 0; font-size: var(--fs-sm); color: var(--fg-3); }
    .cn-sec { display: flex; flex-direction: column; gap: var(--sp-2); margin-top: var(--sp-4); }
    .cn-h { margin: 0; font-size: var(--fs-body); font-weight: var(--fw-bold); color: var(--fg-1); display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--sp-2); }
    .cn-n { font-size: var(--fs-sm); font-weight: var(--fw-regular); color: var(--fg-2); font-variant-numeric: tabular-nums; }
    .cn-it { display: flex; flex-direction: column; gap: var(--sp-1); padding: var(--sp-3) 0; border-top: 1px solid var(--border-color); }
    .cn-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--sp-2); }
    .cn-folio { font-family: var(--font-mono); font-weight: var(--fw-bold); font-size: var(--fs-sm); color: var(--fg-1); }
    .cn-prov { font-size: var(--fs-sm); color: var(--fg-1); }
    .cn-imp { font-family: var(--font-mono); font-variant-numeric: tabular-nums; font-weight: var(--fw-bold); color: var(--fg-1); }
    .cn-faint { font-size: var(--fs-xs); color: var(--fg-3); font-family: inherit; font-weight: var(--fw-regular); }
    .cn-grow { flex: 1 1 auto; }
    .cn-pide, .cn-plan { margin: 0; font-size: var(--fs-sm); color: var(--fg-2); }
    .cn-mal { color: var(--bad-fg); }
    .cn-act { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: var(--sp-2); }
    .cn-conf { margin-right: auto; font-size: var(--fs-sm); color: var(--fg-1); }
    .cn-negar { display: flex; flex-direction: column; gap: var(--sp-1); }
    .cn-lbl { font-size: var(--fs-sm); color: var(--fg-1); }
    .cn-txt { width: 100%; font-size: var(--fs-sm); }
    .cn-pleg summary { cursor: pointer; font-size: var(--fs-sm); color: var(--fg-2); padding: var(--sp-1) 0; }
    .cn-pleg summary:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .cn-lista { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-2); font-size: var(--fs-sm); color: var(--fg-1); }
    .cn-lista li { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--sp-2); }
    .cn-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  `],
})
export class CancelacionesSolicitudComponent {
  private readonly svc = inject(ComprobacionesService);
  private readonly destroyRef = inject(DestroyRef);

  /** Lo carga la página (cuenta para el selector de listas). `null` = todavía no llega. */
  readonly datos = input<CancelacionesDeSolicitudes | null>(null);
  readonly error = input<string | null>(null);
  /** Se decidió una: la página vuelve a pedir la lista. */
  readonly decidida = output<void>();
  /** Reintentar después de un error de carga: la página vuelve a pedirla. */
  readonly reintentar = output<void>();

  readonly paso = signal<Paso>(null);
  readonly nota = signal('');
  readonly actuando = signal<string | null>(null);
  readonly aviso = signal<{ texto: string; mal: boolean } | null>(null);

  readonly money = (v: number | null | undefined) => money(Number(v ?? 0) || 0);
  readonly dia = (iso: string | null | undefined) => diaCorto(iso) || '—';
  readonly plan = (f: CancelacionEnLista) => textoDelPlan(f.plan);
  readonly sePuede = (f: CancelacionEnLista) => sePuedeAutorizar(f.plan);
  readonly autorizarTexto = (f: CancelacionEnLista) => botonAutorizar(f, this.money(f.importe));
  readonly montoDe = (l: readonly CancelacionEnLista[]) => l.reduce((s, f) => s + (Number(f.importe) || 0), 0);
  readonly confirmacion = (f: CancelacionEnLista) => (f.plan.accion === 'cancelar_en_kepler'
    ? `¿Cancelar en Kepler la solicitud ${f.plan.folio}?`
    : `¿Cerrar la solicitud ${f.folio_solicitud || 'sin folio'}?`);

  /** Cuántas esperan decisión (lo lee la página para el selector). */
  readonly pendientes = computed(() => this.datos()?.por_autorizar.length ?? 0);

  negar(f: CancelacionEnLista): void {
    this.nota.set('');
    this.paso.set({ id: f.id, que: 'negar' });
  }

  decidir(f: CancelacionEnLista, autoriza: boolean): void {
    if (this.actuando()) return;
    // Idempotencia visual: se apaga en el primer clic.
    this.actuando.set(f.id);
    this.aviso.set(null);
    this.svc.decidirCancelacion(f.id, autoriza, autoriza ? undefined : this.nota().trim() || undefined)
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (r) => {
          this.actuando.set(null);
          this.paso.set(null);
          const folio = f.folio_solicitud || 'sin folio';
          this.aviso.set({ texto: autoriza ? (r.resultado.includes(folio) ? `${r.resultado}.` : `${folio}: ${r.resultado}.`) : `${folio}: no se autorizó; se le avisó a quien la pidió.`, mal: false });
          this.decidida.emit();
        },
        error: (e) => {
          this.actuando.set(null);
          this.paso.set(null);
          // Lo que no se pudo queda anotado en la fila (el servidor lo guarda): al recargar se ve con ella.
          this.aviso.set({ texto: motivoDeFalla(e, autoriza ? 'autorizar la cancelación' : 'guardar la decisión'), mal: true });
          this.decidida.emit();
        },
      });
  }
}
