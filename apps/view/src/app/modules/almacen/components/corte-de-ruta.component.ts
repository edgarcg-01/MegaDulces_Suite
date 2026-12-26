import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { PresaleRegisterCut } from '@megadulces/contracts';
import { encuestarVisible } from '../../../core/utils/poll-visible';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { AlmacenPreventaService } from '../almacen-preventa.service';
import { FORMAS, dinero, diferencia, errorDeCorte, horaDe, pagadoConNota, pasosDe, renglonesDe, totalDe, veredictoDe } from './corte-de-ruta.logica';

const CADA_MS = 300_000;

/**
 * `[MCP.71] F2b` — **Corte del turno**, antes de hacerlo (anexo TK de MCP, §22). Contesta una pregunta: «¿cuadra la caja?».
 * Lo esperado sale de los tickets del turno en Kepler y lo contado, del conteo ciego de la cajera en Arqueo. No escribe: el
 * corte se hace en Kepler (D-71.10), y la pantalla lo dice como el paso que sigue.
 *
 * Lo ve quien abre la caja; la cajera no tiene esa llave, así que su conteo sigue ciego.
 */
@Component({
  selector: 'app-corte-de-ruta',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LoadStateComponent, FreshnessPillComponent],
  template: `
    <section class="cc" aria-labelledby="cc-h">
      <header class="cc-top">
        <h3 class="cc-h" id="cc-h">Corte del turno @if (apertura()) { <span class="cc-ap">apertura {{ apertura() }}</span> }</h3>
        @if (leidoEn()) { <app-freshness-pill measures="fetch" [since]="leidoEn()" [staleAfterSec]="300"></app-freshness-pill> }
      </header>
      <app-load-state [loading]="cargando()" [error]="error()" [isEmpty]="false" [skeletonRows]="3"
                      errorTitle="No se pudo calcular el corte" (retry)="leer()">
        @if (corte(); as c) {
          @if (veredicto(); as v) {
            <div class="cc-ver" role="status" [class.cc-mal]="v.tono === 'mal'">
              <b class="cc-tit">
                <i class="pi" [class.pi-check-circle]="v.tono === 'ok'" [class.pi-times-circle]="v.tono === 'mal'" [class.pi-minus-circle]="v.tono === 'nota'" aria-hidden="true"></i>
                {{ v.titulo }}
              </b>
              @if (v.lectura) { <span class="cc-lec">{{ v.lectura }}</span> }
            </div>
          }

          @if (filas().length) {
            <div class="dt-scope">
              <table class="surf-table surf-table--plain dt-stack cc-tabla">
                <caption class="cc-cap">Cobrado en el turno, con impuestos</caption>
                <thead>
                  <tr>
                    <th scope="col">Forma de pago</th>
                    <th scope="col" class="comm-num" title="En pesos, con impuestos">Esperado ($)</th>
                    <th scope="col" class="comm-num" title="En pesos, con impuestos">Contado ($)</th>
                    <th scope="col" class="comm-num" title="En pesos, con impuestos">Diferencia ($)</th>
                  </tr>
                </thead>
                <tbody>
                  @for (l of filas(); track l.form) {
                    <tr>
                      <td data-label="Forma de pago" role="cell">{{ forma(l.form) }}</td>
                      <td class="comm-num" data-label="Esperado" role="cell">{{ dinero(l.expected) }}</td>
                      <td class="comm-num" data-label="Contado" role="cell" [class.cc-sin]="l.counted == null">{{ dinero(l.counted) }}</td>
                      <td class="comm-num" data-label="Diferencia" role="cell" [class.cc-sin]="l.difference == null"
                          [class.cc-mal]="l.difference != null && l.difference !== 0">{{ diferencia(l.difference) }}</td>
                    </tr>
                  }
                </tbody>
                @if (filas().length > 1) {
                  <tfoot>
                    <tr class="cc-total">
                      <td>Total</td>
                      <td class="comm-num" data-label="Esperado">{{ dinero(total().expected) }}</td>
                      <td class="comm-num" data-label="Contado" [class.cc-sin]="total().counted == null">{{ dinero(total().counted) }}</td>
                      <td class="comm-num" data-label="Diferencia" [class.cc-sin]="total().difference == null"
                          [class.cc-mal]="total().difference != null && total().difference !== 0">{{ diferencia(total().difference) }}</td>
                    </tr>
                  </tfoot>
                }
              </table>
            </div>
          }

          <ul class="cc-datos">
            @if (c.count && c.withdrawals; as w) {
              <li>
                Efectivo contado: {{ dinero(c.count.drawer) }} en el cajón + {{ dinero(w.counted) }} de retiros
                @if (contadoA(); as h) { <span class="cc-tenue">· contó a las {{ h }}</span> }
              </li>
            }
            @if (c.withdrawals && c.withdrawals.unverified > 0) {
              <li class="cc-mal"><i class="pi pi-exclamation-circle" aria-hidden="true"></i>
                Retiros sin contar en Arqueo: {{ dinero(c.withdrawals.unverified) }} de {{ dinero(c.withdrawals.kepler) }}</li>
            }
            @if (c.tickets; as t) { <li>{{ t.count }} {{ t.count === 1 ? 'ticket' : 'tickets' }} por {{ dinero(t.total) }}</li> }
            @if (nota() != null) { <li>Pagado con nota de crédito: {{ dinero(nota()) }}</li> }
            <li>{{ c.fund.source === 'opening' ? 'Fondo que entregaste al abrir' : 'Fondo de la sucursal' }}, aparte: <b>{{ dinero(c.fund.amount) }}</b></li>
          </ul>

          @if (pasos().length) {
            <ul class="cc-pasos" aria-label="Qué sigue">@for (m of pasos(); track m) { <li>{{ m }}</li> }</ul>
          }
          <button type="button" class="cc-btn" [disabled]="cargando()" (click)="leer()">
            <i class="pi pi-refresh" aria-hidden="true"></i> Actualizar corte
          </button>
        }
      </app-load-state>
    </section>
  `,
  styles: [`
    :host { display: block; }
    .cc { display: flex; flex-direction: column; gap: var(--sp-3); padding-top: var(--sp-3); border-top: 1px solid var(--border-color); }
    app-load-state { display: flex; flex-direction: column; gap: var(--sp-3); }
    .cc-top { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3); flex-wrap: wrap; }
    .cc-h { margin: 0; font-size: var(--fs-body); font-weight: 700; }
    .cc-ap { font-weight: 400; color: var(--text-muted); }
    .cc-ver { display: flex; flex-direction: column; gap: var(--sp-1); }
    .cc-tit { display: flex; align-items: center; gap: var(--sp-2); font-size: var(--fs-lg); font-variant-numeric: tabular-nums; }
    .cc-lec { color: var(--text-main); font-variant-numeric: tabular-nums; }
    .cc-mal, .cc-ver.cc-mal .cc-tit { color: var(--bad-fg); }
    .cc-sin { color: var(--text-muted); }
    .cc-tenue { color: var(--text-muted); }
    .cc-tabla { max-width: 44rem; }
    .cc-cap { caption-side: top; text-align: left; padding: 0 0 var(--sp-1); font-size: var(--fs-sm); color: var(--text-muted); }
    .cc-datos, .cc-pasos { margin: 0; padding-left: var(--sp-5); display: flex; flex-direction: column; gap: var(--sp-1); font-variant-numeric: tabular-nums; }
    .cc-datos .pi { margin-right: var(--sp-1); }
    .cc-pasos { font-weight: 600; }
    .cc-btn { display: inline-flex; align-items: center; gap: var(--sp-2); align-self: flex-start; min-height: 2.75rem; padding: 0 var(--sp-4);
      border: 1px solid var(--border-color); border-radius: var(--r-lg); background: var(--card-bg); color: var(--text-main); font-size: var(--fs-body); font-weight: 600; cursor: pointer; }
    .cc-btn:focus-visible { outline: 3px solid var(--focus-ring); outline-offset: 2px; }
    .cc-btn:disabled { cursor: not-allowed; opacity: .6; }
    /* Al apilarse en el teléfono, dense-table esconde el pie: el total vuelve como renglón de rótulo y monto.
       Sin perforar el encapsulado: la tabla es de esta plantilla, así que el estilo encapsulado la alcanza (Angular también
       encapsula dentro de @container) y su especificidad le gana a la regla global de dense-table.css. */
    @container densetable (max-width: 34rem) {
      .dt-stack tfoot { display: block; }
      .dt-stack tfoot > tr.cc-total { display: flex; flex-direction: column; gap: var(--sp-1); padding: var(--sp-2) 0; border-top: 2px solid var(--border-color); }
      .dt-stack tfoot > tr.cc-total > td { display: flex; justify-content: space-between; align-items: baseline; gap: var(--sp-3); border: 0; padding: 0 var(--sp-1); min-width: 0; }
      .dt-stack tfoot > tr.cc-total > td[data-label]::before { content: attr(data-label); color: var(--text-muted); font-size: var(--fs-xs); font-weight: 500; }
    }
  `],
})
export class CorteDeRutaComponent {
  private readonly api = inject(AlmacenPreventaService);
  private readonly destroyRef = inject(DestroyRef);

  /** La sucursal de la caja. */
  readonly branch = input<string | null>(null);
  /** El turno que se va a cortar: si cambia, se vuelve a calcular. */
  readonly apertura = input<number | null>(null);

  readonly corte = signal<PresaleRegisterCut | null>(null);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly leidoEn = signal<Date | null>(null);

  readonly veredicto = computed(() => { const c = this.corte(); return c ? veredictoDe(c) : null; });
  readonly filas = computed(() => { const c = this.corte(); return c ? renglonesDe(c) : []; });
  readonly total = computed(() => totalDe(this.filas()));
  readonly nota = computed(() => { const c = this.corte(); return c ? pagadoConNota(c) : null; });
  readonly pasos = computed(() => { const c = this.corte(); return c ? pasosDe(c) : []; });
  readonly contadoA = computed(() => horaDe(this.corte()?.count?.captured_at));

  readonly dinero = dinero;
  readonly diferencia = diferencia;
  forma(f: keyof typeof FORMAS): string { return FORMAS[f]; }

  private turno = 0;

  constructor() {
    // Se lee al abrirse y cada vez que cambia el turno o la sucursal.
    effect(() => {
      this.branch();
      this.apertura();
      untracked(() => this.leer());
    });
    // La cajera puede contar mientras la pantalla está abierta.
    encuestarVisible(CADA_MS, () => { if (!this.cargando()) this.leer(true); });
  }

  /** No escribe. `callada`: por detrás, sin esqueleto, y si falla queda lo que había con su edad. */
  leer(callada = false): void {
    const turno = ++this.turno;
    if (!callada) this.cargando.set(true);
    this.error.set(null);
    this.api.registerCut(this.branch()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (c) => {
        if (turno !== this.turno) return;
        this.corte.set(c);
        this.leidoEn.set(new Date());
        this.cargando.set(false);
      },
      error: (e) => {
        if (turno !== this.turno) return;
        this.cargando.set(false);
        if (!callada || !this.corte()) this.error.set(errorDeCorte(e));
      },
    });
  }
}
