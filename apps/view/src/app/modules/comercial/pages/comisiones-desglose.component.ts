import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { ContextHelpComponent } from '../../../shared/context-help/context-help.component';
import { motivoComisiones } from './comisiones-comun';
import {
  ComercialService,
  type CommissionDesglose,
  type CommissionDesgloseTicket,
  type CommissionLine,
} from '../comercial.service';

/**
 * `[RD.111]` **Por qué este chofer cobra lo que cobra**, del total al renglón del ticket.
 *
 * Edgar, 2026-11-04: *«al darle clic a cada vendedor me pueda desglosar por qué esa comisión,
 * o sea absolutamente de todo: el desglose del desglose del desglose»*.
 *
 * La escalera, en el orden en que la decide el motor:
 *   venta del periodo → escalón del tabulador → % sobre la base → parte del chofer
 *   → bonos (los que cumplió y los que no) → nómina de banco → a pagar
 * y abajo la venta día por día → los tickets del día → los renglones del ticket.
 *
 * ⭐ Nada se recalcula con una regla propia: el escalón sale de los escalones que guardó el
 * motor y la cuenta se COMPRUEBA contra la línea congelada. Si la suma de los días no es la venta
 * de la corrida (llegó venta después de calcular) o la cuenta no da la comisión, se dice en
 * pantalla — un desglose que no suma a lo que explica manda a buscar una diferencia que no existe.
 *
 * Lo que no se puede mostrar se declara: el cliente llega con su clave (el envío desde la
 * camioneta no trae nombre), y el subtotal sin impuestos existe por día, no por renglón.
 */
@Component({
  selector: 'app-comisiones-desglose',
  standalone: true,
  imports: [ButtonModule, TableModule, LoadStateComponent, MetricStripComponent, FreshnessPillComponent, ContextHelpComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="dg">
      <!-- Nivel 0: la respuesta -->
      <section class="dg-answer" aria-label="Lo que se paga">
        <app-metric-strip [items]="tira()" [instant]="true" ariaLabel="Lo que cobra este chofer" />
        <p class="dg-frase">{{ frase() }}</p>
        <div class="dg-meta">
          <app-freshness-pill measures="data" [since]="ventaMedida()" label="Venta medida" [staleAfterSec]="172800" />
          <app-context-help topic="comisiones-rd" />
        </div>
      </section>

      <app-load-state [loading]="cargando()" [error]="error()" [skeletonRows]="4">
        @if (d(); as d) {
          <!-- Nivel 1: la escalera -->
          <section class="dg-sec" aria-labelledby="dg-escalera">
            <h3 id="dg-escalera" class="dg-h">Cómo se llega a la cifra</h3>
            <p-table [value]="escalera()" dataKey="rotulo" size="small" class="surf-table surf-table--plain dg-escalera">
              <ng-template #body let-f>
                <tr [class.dg-off]="f.apagado" [class.dg-total]="f.total">
                  <th scope="row">{{ f.rotulo }}</th>
                  <td class="comm-num">{{ f.valor }}</td>
                  <td class="dg-nota">{{ f.nota }}@if (f.mal) { <strong class="dg-bad">{{ f.mal }}</strong> }</td>
                </tr>
              </ng-template>
            </p-table>
            @if (siguiente(); as s) {
              <p class="dg-nota dg-sig">Para el siguiente escalón ({{ pct(s.pct) }}%) le faltaron {{ cifraGate(s.falta) }}.</p>
            }
          </section>

          <!-- El tabulador completo, con el escalón marcado por texto y no sólo por color -->
          @if (d.escala; as esc) {
            <section class="dg-sec dt-scope" aria-labelledby="dg-tab">
              <h3 id="dg-tab" class="dg-h">Tabulador {{ esc.gate_field === 'markup' ? 'vecinal' : 'de Ruta Directa' }}</h3>
              @if (esc.origen === 'vigente_al_cierre') {
                <p class="dg-nota">No quedó guardado con qué tabulador se calculó: se muestra el vigente al cierre de la catorcena.</p>
              }
              <p-table [value]="esc.escalones" size="small" class="surf-table surf-table--plain dt-stack">
                <ng-template #header>
                  <tr><th scope="col" class="comm-num">Desde</th><th scope="col" class="comm-num">Hasta</th><th scope="col" class="comm-num">Paga</th><th scope="col">Aquí cayó</th></tr>
                </ng-template>
                <ng-template #body let-t>
                  <tr [class.dg-sel]="t === escalon()">
                    <td role="cell" class="comm-num" data-label="Desde">{{ cifraGate(t.min_amount) }}</td>
                    <td role="cell" class="comm-num" data-label="Hasta">{{ t.max_amount == null ? 'sin tope' : cifraGate(t.max_amount) }}</td>
                    <td role="cell" class="comm-num" data-label="Paga">{{ pct(t.pct) }}%</td>
                    <td role="cell" data-label="Aquí cayó">@if (t === escalon()) { <i class="pi pi-check" aria-hidden="true"></i> Sí }</td>
                  </tr>
                </ng-template>
              </p-table>
            </section>
          }

          <!-- Nivel 2 y 3: los días, sus tickets y sus renglones -->
          <section class="dg-sec dt-scope" aria-labelledby="dg-dias">
            <h3 id="dg-dias" class="dg-h">Venta por día</h3>
            @if (!cuadraDias()) {
              <p class="dg-aviso" role="status">
                Se calculó con {{ money(linea().venta) }} y hoy la venta suma {{ money(sumaDias()) }}:
                llegó o cambió venta después. Hay que recalcular antes de autorizar.
              </p>
            }
            <p-table [value]="d.dias" dataKey="dia" size="small" class="surf-table surf-table--plain surf-table--sticky dt-stack dg-dias">
              <ng-template #header>
                <tr>
                  <th scope="col" pSortableColumn="dia">Día <p-sort-icon field="dia" /></th>
                  <th scope="col" class="comm-num" pSortableColumn="tickets">Tickets <p-sort-icon field="tickets" /></th>
                  <th scope="col" class="comm-num" pSortableColumn="venta">Venta con impuestos <p-sort-icon field="venta" /></th>
                  <th scope="col" class="comm-num" pSortableColumn="subtotal">Subtotal sin impuestos <p-sort-icon field="subtotal" /></th>
                  <th scope="col">De dónde sale</th>
                </tr>
              </ng-template>
              <ng-template #body let-x>
                  <tr>
                    <td role="cell" data-label="Día">
                      <button type="button" pButton severity="secondary" [text]="true" size="small" class="dg-tog" [attr.aria-expanded]="diaAbierto() === x.dia" (click)="toggleDia(x.dia)">
                        <i class="pi" [class.pi-chevron-right]="diaAbierto() !== x.dia" [class.pi-chevron-down]="diaAbierto() === x.dia" aria-hidden="true"></i>
                        {{ diaLargo(x.dia) }}
                      </button>
                    </td>
                    <td role="cell" class="comm-num" data-label="Tickets">{{ x.tickets ?? '—' }}</td>
                    <td role="cell" class="comm-num" data-label="Venta con impuestos">{{ money(x.venta) }}</td>
                    <td role="cell" class="comm-num" data-label="Subtotal sin impuestos">{{ money(x.subtotal) }}</td>
                    <td role="cell" class="dg-nota" data-label="De dónde sale">{{ fuente(x.fuentes_dia) }}</td>
                  </tr>
                  @if (diaAbierto() === x.dia) {
                    <tr class="dg-nested"><td colspan="5">
                      <app-load-state [loading]="cargandoTickets()" [error]="errorTickets()" [skeletonRows]="3"
                                      [isEmpty]="!tickets().length" emptyTitle="Sin tickets ese día">
                        @if (!cuadraTicketsDia(x.venta)) {
                          <p class="dg-aviso" role="status">Los tickets suman {{ money(sumaTickets()) }} y el día {{ money(x.venta) }}.</p>
                        }
                        <p-table [value]="tickets()" dataKey="clave" size="small" class="surf-table surf-table--plain">
                          <ng-template #header>
                            <tr>
                              <th scope="col" pSortableColumn="consecutivo">Folio <p-sort-icon field="consecutivo" /></th>
                              <th scope="col" pSortableColumn="cliente">Cliente <p-sort-icon field="cliente" /></th>
                              <th scope="col" class="comm-num">Renglones</th>
                              <th scope="col" class="comm-num" pSortableColumn="venta">Venta con impuestos <p-sort-icon field="venta" /></th>
                            </tr>
                          </ng-template>
                          <ng-template #body let-t>
                            <tr>
                              <td>
                                <button type="button" pButton severity="secondary" [text]="true" size="small" class="dg-tog" [attr.aria-expanded]="ticketAbierto() === t.clave" (click)="toggleTicket(t.clave)">
                                  <i class="pi" [class.pi-chevron-right]="ticketAbierto() !== t.clave" [class.pi-chevron-down]="ticketAbierto() === t.clave" aria-hidden="true"></i>
                                  <span class="dg-mono">{{ t.consecutivo }}</span>
                                </button>
                              </td>
                              <td>{{ t.cliente || 'sin clave' }}</td>
                              <td class="comm-num">{{ t.renglones.length }}</td>
                              <td class="comm-num">{{ money(t.venta) }}</td>
                            </tr>
                            @if (ticketAbierto() === t.clave) {
                              <tr class="dg-nested"><td colspan="4">
                                <p-table [value]="t.renglones" size="small" class="surf-table surf-table--plain">
                                  <ng-template #header>
                                    <tr>
                                      <th scope="col">SKU</th><th scope="col">Producto</th><th scope="col">Unidad</th>
                                      <th scope="col" class="comm-num" pSortableColumn="qty">Cantidad <p-sort-icon field="qty" /></th>
                                      <th scope="col" class="comm-num" pSortableColumn="precio_unitario">Precio con impuestos <p-sort-icon field="precio_unitario" /></th>
                                      <th scope="col" class="comm-num" pSortableColumn="venta">Venta con impuestos <p-sort-icon field="venta" /></th>
                                    </tr>
                                  </ng-template>
                                  <ng-template #body let-r>
                                    <tr>
                                      <td class="dg-mono">{{ r.sku }}</td>
                                      <td>{{ r.producto || '—' }}</td>
                                      <td>{{ r.unidad || '—' }}</td>
                                      <td class="comm-num">{{ r.qty }}</td>
                                      <td class="comm-num">{{ money(r.precio_unitario) }}</td>
                                      <td class="comm-num">{{ money(r.venta) }}</td>
                                    </tr>
                                  </ng-template>
                                  <ng-template #footer>
                                    <tr><td colspan="5">Total del ticket</td><td class="comm-num">{{ money(t.venta) }}</td></tr>
                                  </ng-template>
                                </p-table>
                              </td></tr>
                            }
                          </ng-template>
                          <ng-template #footer>
                            <tr><td colspan="3">Total · {{ tickets().length }} tickets</td><td class="comm-num">{{ money(sumaTickets()) }}</td></tr>
                          </ng-template>
                        </p-table>
                      </app-load-state>
                    </td></tr>
                  }
              </ng-template>
              <ng-template #footer>
                <tr>
                  <td>Total · {{ d.dias.length }} {{ d.dias.length === 1 ? 'día' : 'días' }}</td>
                  <td class="comm-num">{{ ticketsTotal() }}</td>
                  <td class="comm-num">{{ money(sumaDias()) }}</td>
                  <td class="comm-num">{{ money(sumaSubtotal()) }}</td>
                  <td class="dg-nota">{{ cuadraDias() ? 'igual a lo calculado' : 'distinto de lo calculado' }}</td>
                </tr>
              </ng-template>
            </p-table>
            <p class="dg-nota">La venta con impuestos decide el escalón; el porcentaje se paga sobre el subtotal. El cliente sale con su clave: la camioneta no manda el nombre.</p>
          </section>
        }
      </app-load-state>
    </div>
  `,
  styles: [`
    :host { display: block; }
    .dg { display: flex; flex-direction: column; gap: var(--sp-6); min-width: 0; container: desglose / inline-size; }
    .dg-answer { display: flex; flex-direction: column; gap: var(--sp-2); }
    .dg-meta { display: flex; align-items: center; gap: var(--sp-3); }
    .dg-frase { margin: 0; font-size: var(--fs-body); color: var(--fg-2); max-width: 70ch; }
    .dg-sec { display: flex; flex-direction: column; gap: var(--sp-2); }
    .dg-h { margin: 0; font-size: var(--fs-h3); font-weight: 600; color: var(--fg-1); }
    .dg-nota { font-size: var(--fs-sm); color: var(--fg-3); }
    .dg-sig { margin: 0; }
    .dg-escalera th { text-align: left; border-bottom: 1px solid var(--border-color); font-weight: 500; color: var(--fg-2); white-space: nowrap; }
    .dg-escalera .dg-total th, .dg-escalera .dg-total td.comm-num { font-weight: 700; color: var(--fg-1); }
    .dg-off th, .dg-off td { color: var(--fg-3); }
    .dg-sel td { font-weight: 600; color: var(--fg-1); background: var(--overlay-selected); }
    .dg-bad { color: var(--bad-fg); }
    .dg-aviso { margin: 0; font-size: var(--fs-sm); color: var(--warn-soft-fg); }
    .dg-tog { padding-inline: var(--sp-1); }
    .dg th.comm-num, .dg td.comm-num { text-align: right; }
    .dg-sec + .dg-sec { margin-top: var(--sp-6); }
    .dg-tog .pi { font-size: var(--fs-xs); color: var(--fg-3); }
    .dg-nested > td { padding-left: var(--sp-6); background: var(--surface-ground); }
    .dg-mono { font-variant-numeric: tabular-nums; }
    .dg-dias tfoot td { font-weight: 600; }
    .dg-nested > td { overflow-x: auto; }
    /* En celular la explicación baja a su propio renglón: a un lado se salía del panel. */
    @container desglose (max-width: 34rem) {
      .dg-escalera tr { display: grid; grid-template-columns: 1fr auto; column-gap: var(--sp-3); padding: var(--sp-2) 0; border-bottom: 1px solid var(--border-color); }
      .dg-escalera tr > th, .dg .dg-escalera tr > td.comm-num, .dg .dg-escalera tr > td.dg-nota { border: 0; padding: 0; height: auto; }
      .dg-escalera th { white-space: normal; }
      .dg-escalera td.dg-nota { grid-column: 1 / -1; }
    }
  `],
})
export class ComisionesDesgloseComponent {
  private readonly svc = inject(ComercialService);

  readonly linea = input.required<CommissionLine>();
  readonly periodId = input.required<string>();
  /** El texto del motivo de no pago, con el mismo diccionario que la tabla de la que viene. */
  readonly motivoTexto = input('');
  /** Hasta cuándo llegaba la venta con la que se calculó la corrida (`data_as_of`). */
  readonly ventaMedida = input<string | null>(null);

  readonly d = signal<CommissionDesglose | null>(null);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly diaAbierto = signal<string | null>(null);
  readonly ticketAbierto = signal<string | null>(null);
  readonly tickets = signal<CommissionDesgloseTicket[]>([]);
  readonly cargandoTickets = signal(false);
  readonly errorTickets = signal<string | null>(null);

  constructor() {
    effect(() => {
      const l = this.linea();
      const p = this.periodId();
      this.cargar(l, p);
    });
  }

  private cargar(l: CommissionLine, periodId: string): void {
    this.d.set(null); this.error.set(null); this.cargando.set(true);
    this.diaAbierto.set(null); this.ticketAbierto.set(null); this.tickets.set([]);
    this.svc.commissionDesglose(l.route_code, periodId, l.scale_id).subscribe({
      next: (d) => { this.d.set(d); this.cargando.set(false); },
      error: (e) => { this.error.set(motivoComisiones(e, 'leer el desglose')); this.cargando.set(false); },
    });
  }

  toggleDia(dia: string): void {
    if (this.diaAbierto() === dia) { this.diaAbierto.set(null); return; }
    this.diaAbierto.set(dia); this.ticketAbierto.set(null); this.tickets.set([]);
    this.errorTickets.set(null); this.cargandoTickets.set(true);
    this.svc.commissionDesgloseTickets(this.linea().route_code, dia).subscribe({
      next: (r) => { if (this.diaAbierto() === dia) { this.tickets.set(r.tickets); this.cargandoTickets.set(false); } },
      error: (e) => { this.errorTickets.set(motivoComisiones(e, 'leer los tickets de ese día')); this.cargandoTickets.set(false); },
    });
  }

  toggleTicket(clave: string): void {
    this.ticketAbierto.set(this.ticketAbierto() === clave ? null : clave);
  }

  /** Nivel 0: lo que cobra, primero; después con qué venta y en cuántos días. */
  readonly tira = computed<MetricStripItem[]>(() => {
    const l = this.linea();
    const e = this.escalon();
    const share = Number(this.d()?.escala?.share_supervisor_pct) || 0;
    return [
      { label: 'A pagar, sin impuestos', value: l.motivo_no_pago ? 0 : Number(l.a_pagar) || 0, format: 'currency2' },
      { label: 'Venta con impuestos', value: this.money(l.venta), format: 'text' },
      { label: '% del chofer', value: e ? `${this.pct(e.pct * (1 - share / 100))}%` : '—', format: 'text',
        sub: e ? `de ${this.pct(e.pct)}% del tabulador` : undefined },
      { label: 'Días con venta', value: `${l.dias_con_venta ?? '—'} de ${l.dias_esperados ?? '?'}`, format: 'text' },
    ];
  });

  // ── La escalera ──────────────────────────────────────────────────────────────────────
  /** El valor con el que se elige el escalón: venta en Ruta Directa, markup en la vecinal. */
  readonly valorGate = computed(() => {
    const e = this.d()?.escala;
    const l = this.linea();
    if (!e) return null;
    if (e.gate_field === 'markup') return l.markup_sobre_costo_pct;
    return e.gate_field === 'subtotal' ? l.subtotal : l.venta;
  });

  readonly escalon = computed(() => {
    const e = this.d()?.escala;
    const v = this.valorGate();
    if (!e || v == null) return null;
    return e.escalones.find((t) => v >= t.min_amount && (t.max_amount == null || v < t.max_amount)) ?? null;
  });

  readonly siguiente = computed(() => {
    const e = this.d()?.escala;
    const v = this.valorGate();
    if (!e || v == null) return null;
    const s = e.escalones.find((t) => t.min_amount > v);
    return s ? { pct: s.pct, falta: s.min_amount - v } : null;
  });

  readonly base = computed(() => {
    const l = this.linea();
    return this.d()?.escala?.base_field === 'venta' ? l.venta : l.subtotal;
  });
  readonly comisionRuta = computed(() => (Number(this.base()) || 0) * (Number(this.escalon()?.pct) || 0) / 100);
  readonly parteChofer = computed(() =>
    this.comisionRuta() * (1 - (Number(this.d()?.escala?.share_supervisor_pct) || 0) / 100));
  readonly cuadraComision = computed(() => Math.abs(this.parteChofer() - (Number(this.linea().comision) || 0)) <= 0.05);

  readonly bonosEval = computed(() => {
    const l = this.linea();
    const cumplidos = new Set((l.bonos_detalle ?? []).map((b) => b.nombre));
    return (this.d()?.bonos ?? []).map((b) => {
      const valor = b.metrica === 'markup' ? l.markup_sobre_costo_pct : l.venta;
      const falta = b.metrica === 'venta' && valor != null && valor < b.umbral ? b.umbral - valor : null;
      return { ...b, cumplio: cumplidos.has(b.nombre), falta };
    });
  });

  /** La escalera, renglón por renglón, en el orden en que se decide. `mal` = la cuenta no da lo guardado. */
  readonly escalera = computed(() => {
    const l = this.linea();
    const d = this.d();
    const filas: { rotulo: string; valor: string; nota: string; mal?: string; apagado?: boolean; total?: boolean }[] = [];
    if (!d) return filas;
    filas.push({ rotulo: 'Venta con impuestos', valor: this.money(l.venta),
      nota: `${l.dias_con_venta ?? '—'} días con venta; en su plaza hubo ${l.dias_esperados ?? '—'} · ${this.ticketsTotal()} tickets` });
    const esc = d.escala;
    if (esc?.gate_field === 'markup') {
      filas.push({ rotulo: 'Markup sobre costo', valor: `${this.pct(l.markup_sobre_costo_pct)}%`, nota: 'en las vecinales el escalón lo decide el markup, no la venta' });
    }
    const e = this.escalon();
    filas.push({ rotulo: 'Escalón del tabulador', valor: e ? `${this.pct(e.pct)}%` : 'ninguno',
      nota: e ? `de ${this.cifraGate(e.min_amount)} a ${e.max_amount == null ? 'sin tope' : this.cifraGate(e.max_amount)}`
        : esc ? `no alcanzó el primero, que empieza en ${this.cifraGate(esc.escalones[0]?.min_amount)}` : 'no hay tabulador vigente para este tipo de ruta' });
    if (e) {
      const sup = Number(esc?.share_supervisor_pct) || 0;
      filas.push({ rotulo: 'Comisión de la ruta', valor: this.money(this.comisionRuta()), nota: `${this.pct(e.pct)}% ${this.nombreBase() === 'el subtotal' ? 'del subtotal' : 'de la venta'}, ${this.money(this.base())}` });
      filas.push({ rotulo: 'Parte del chofer', valor: this.money(l.comision), nota: `${this.pct(100 - sup)}% de la comisión; el ${this.pct(sup)}% es del supervisor`,
        ...(this.cuadraComision() ? {} : { mal: ` · la cuenta da ${this.money(this.parteChofer())}` }) });
    }
    for (const b of this.bonosEval()) {
      const meta = b.metrica === 'markup' ? `${this.pct(b.umbral)}% de markup` : `${this.money(b.umbral)} de venta`;
      filas.push({ rotulo: `${b.cumplio ? '+ ' : ''}Bono «${b.nombre}»`, valor: b.cumplio ? this.money(b.monto) : '—', apagado: !b.cumplio,
        nota: `${b.cumplio ? 'cumplió' : 'no cumplió'}: pide ${b.comparador === 'gte' || b.comparador === '>=' ? 'al menos' : 'más de'} ${meta}`
          + (!b.cumplio && b.falta != null ? ` · le faltaron ${this.money(b.falta)}` : '') + (b.solo_esta_ruta ? ' · sólo de esta ruta' : '') });
    }
    if (l.nomina_banco) filas.push({ rotulo: '− Nómina de banco', valor: `−${this.money(l.nomina_banco)}`, nota: 'lo que ya se le deposita se descuenta de la comisión' });
    filas.push({ rotulo: '= A pagar', valor: l.motivo_no_pago ? this.money(0) : this.money(l.a_pagar), total: true,
      nota: l.motivo_no_pago ? `no cobra: ${this.motivoTexto()}` : '',
      ...(!l.motivo_no_pago && !this.cuadraTotal() ? { mal: `la suma de arriba da ${this.money(this.totalEscalera())}` } : {}) });
    return filas;
  });

  readonly totalEscalera = computed(() => {
    const l = this.linea();
    return (Number(l.comision) || 0) + (Number(l.bonos) || 0) - (Number(l.nomina_banco) || 0);
  });
  readonly cuadraTotal = computed(() => Math.abs(this.totalEscalera() - (Number(this.linea().a_pagar) || 0)) <= 0.05);

  // ── Los días ─────────────────────────────────────────────────────────────────────────
  readonly sumaDias = computed(() => (this.d()?.dias ?? []).reduce((s, x) => s + x.venta, 0));
  readonly sumaSubtotal = computed(() => (this.d()?.dias ?? []).reduce((s, x) => s + x.subtotal, 0));
  readonly ticketsTotal = computed(() => (this.d()?.dias ?? []).reduce((s, x) => s + (x.tickets ?? 0), 0));
  readonly cuadraDias = computed(() => Math.abs(this.sumaDias() - (Number(this.linea().venta) || 0)) <= 1);
  readonly sumaTickets = computed(() => this.tickets().reduce((s, t) => s + t.venta, 0));
  cuadraTicketsDia(ventaDia: number): boolean { return Math.abs(this.sumaTickets() - ventaDia) <= 0.05; }

  readonly frase = computed(() => {
    const l = this.linea();
    const e = this.escalon();
    if (l.motivo_no_pago) return `No cobra esta catorcena: ${this.motivoTexto() || l.motivo_no_pago}.`;
    if (!e) return 'Vendió ' + this.money(l.venta) + ' con impuestos.';
    const bonos = Number(l.bonos) ? `, más ${this.money(l.bonos)} de bonos` : '';
    const nomina = Number(l.nomina_banco) ? `, menos ${this.money(l.nomina_banco)} de nómina de banco` : '';
    return `Vendió ${this.money(l.venta)} con impuestos: el tabulador le da ${this.pct(e.pct)}% sobre ${this.nombreBase()} y al chofer le tocan `
      + `${this.money(l.comision)}${bonos}${nomina}.`;
  });

  nombreBase(): string { return this.d()?.escala?.base_field === 'venta' ? 'la venta' : 'el subtotal'; }

  cifraGate(n: number | null | undefined): string {
    if (n == null) return '—';
    return this.d()?.escala?.gate_field === 'markup' ? `${this.pct(n)}%` : this.money(n);
  }

  fuente(f: string | null): string {
    if (!f) return '—';
    const nombres: Record<string, string> = {
      push: 'envío desde la camioneta', wincaja: 'Wincaja', kepler_vecinal: 'Kepler (vecinal)',
    };
    return f.split('+').map((x) => nombres[x] ?? x).join(' + ');
  }

  diaLargo(iso: string): string {
    const d = new Date(`${iso}T12:00:00`);
    return new Intl.DateTimeFormat('es-MX', { weekday: 'short', day: 'numeric', month: 'short' }).format(d);
  }

  pct(n: number | null | undefined): string {
    if (n == null) return '—';
    return String(Math.round(Number(n) * 1000) / 1000);
  }

  money(n: number | string | null | undefined): string {
    if (n == null) return '—';
    return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 2 }).format(Number(n));
  }
}
