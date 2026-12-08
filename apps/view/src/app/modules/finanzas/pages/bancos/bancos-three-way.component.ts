import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TableModule } from 'primeng/table';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { BankService, ThreeWay, ThreeWayRow, ThreeWayAccount, ThreeWaySource, ChequesTransito, ThreeWayDetail, ThreeWayDaily, BankMovDetail, BankMovSource, type QuienEscribioEnKepler } from '../../bank.service';

/** [CB.120.1] Quién escribió el documento de Kepler, en la columna del Excel. */
function escribioTxt(q: QuienEscribioEnKepler | null | undefined): string {
  return q === 'suite' ? 'Suite' : q === 'persona' ? 'A mano' : '';
}
import { money, dmShort } from './bancos-shared';
import { SortState, toggleSort, sortIcon, ariaSort, sortRows } from '../../../../shared/util';
import { exportXlsx, XlsxSheet } from '../../../../shared/export/xlsx-export';
import { BANCOS_STYLES } from './bancos.styles';
import { FINANZAS_SHARED_STYLES } from '../finanzas-shared.styles';
import { ExplainAccount, ExplainMovement, PAIR_META, TwPair, TwRow,
         explainAccounts, explainMovements, totalDelta } from './three-way-explain';

/**
 * CB.24 — Cuadre 3 vías. Enfrenta las TRES fuentes de verdad del banco en el periodo:
 *   • Workbook  = el estado de cuenta (lo que realmente movió el banco).
 *   • Kepler 102 = las pólizas de banco del ERP operativo.
 *   • ContPAQi  = los libros fiscales (con folio de póliza).
 * Nivel 1 (control-total): 2 filas Ingresos/Egresos × 3 fuentes + deltas por par + semáforo.
 * Nivel 2 (por cuenta): las 3 fuentes por banco (Kepler sale de tesorería kdm1, que sí
 * desglosa; el 102 contable estaba lumped). El veredicto y el orden de la tabla miran las
 * fuentes DISPONIBLES de cada cuenta — no sólo ContPAQi — y publican la peor desviación
 * contra el banco como cifra, no como tinte.
 * Presentacional: recibe el payload de threeWay(); sin estado propio.
 */
@Component({
  selector: 'bancos-three-way',
  standalone: true,
  imports: [CommonModule, FormsModule, TableModule, DialogModule, ButtonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (data(); as d) {
      <!-- Veredicto answer-first -->
      <div class="tw-verdict" [class.ok]="d.cuadra" [class.bad]="!d.cuadra">
        <i [class]="d.cuadra ? 'pi pi-check-circle' : (capturaPendiente(d) ? 'pi pi-clock' : 'pi pi-exclamation-triangle')" aria-hidden="true"></i>
        <div>
          <h3>{{ verdict(d) }}</h3>
          <!-- [CB.82] Qué días se compararon. Sin esta línea, lo que Kepler y ContPAQi registran
               después del último día del banco se leía como descuadre. -->
          @if (ventanaDe(d); as v) {
            <p class="tw-ventana">
              <!-- [CB.85] El «Banco» es la descarga del banco donde su cuadre por saldos va de punta a punta; si no, el libro. -->
              @if (v.nDescarga) {
                Banco: la descarga del banco en {{ v.nDescarga }} {{ v.nDescarga === 1 ? 'cuenta' : 'cuentas' }}@if (v.nLibro) {; el libro de Tesorería en {{ v.nLibro }}{{ v.nLibroMotivo ? ' (' + v.nLibroMotivo + ' porque su descarga no cuadra)' : '' }}}.
              }
              @if (v.n && v.hasta && v.todas) {
                Se compara del {{ dmShort(v.desde) }} al {{ dmShort(v.hasta) }}: el estado de cuenta del banco llega hasta ese día
                ({{ v.dias_atras }} días antes de lo esperado).
              } @else if (v.n) {
                {{ v.n }} {{ v.n === 1 ? 'cuenta se compara' : 'cuentas se comparan' }} sólo hasta el último día que trae su banco; la más atrasada llega al {{ dmShort(v.corte_min) }}.
              }
              @if (v.dia_parcial) { Ese último día se cargó el mismo día y puede venir incompleto. }
              @if (v.fuera; as f) {
                @if (f.kepler.movs) {
                  Fuera de la comparación, por ser posterior al último día del banco: Kepler {{ f.kepler.in | currency:'MXN':'symbol-narrow':'1.0-0' }} de entradas y {{ f.kepler.out | currency:'MXN':'symbol-narrow':'1.0-0' }} de salidas.
                }
                @if (f.contpaqi.movs) {
                  ContPAQi sin pareja en el banco cargado, fuera del cuadre: {{ f.contpaqi.in | currency:'MXN':'symbol-narrow':'1.0-0' }} de depósitos y {{ f.contpaqi.out | currency:'MXN':'symbol-narrow':'1.0-0' }} de retiros{{ v.mesCerrado ? '' : ' (el mes no ha cerrado: su abono puede llegar después)' }}.
                }
              }
            </p>
          }
          <p class="muted">{{ d.nota }}</p>
        </div>
      </div>

      <!-- CB.32 — Cobertura/frescura por fuente: captura pendiente ≠ descuadre.
           La barra mide DÍAS del periodo capturados, no cuántos movimientos trae cada fuente:
           el banco registra en bulto lo que Kepler parte por venta, así que comparar conteos
           entre fuentes marcaba atraso donde sólo había granularidad distinta.
           Va colapsada cuando las 3 van al día: es metadato de confianza, no la conclusión, y
           así ocupaba una card entera con tres barras llenas por encima del cuadre. Se abre
           sola cuando hay atraso — ahí sí es lo que explica el descuadre.
           CP.8.89 — ContPAQi no se mide en días sino en DINERO del banco con póliza: sus pólizas
           agrupan (traspasos y cobranza por mes) y una fechada a fin de mes lo dejaba al día. -->
      <div class="tw-cov" [class.warn]="anyStale(d)" [class.tw-cov-shut]="!covOpen(d)">
        <button type="button" class="tw-cov-head" (click)="covToggled.set(!covOpen(d))"
                [attr.aria-expanded]="covOpen(d)">
          <i class="pi pi-database" aria-hidden="true"></i>
          <span>Cobertura del periodo <span class="tw-cov-sub">— días capturados · ContPAQi: dinero con póliza</span></span>
          @if (!covOpen(d)) { <span class="tw-cov-sum">{{ covSummary(d) }}</span> }
          @if (d.coverage.is_current_month) { <span class="tw-tag muted-tag">mes en curso</span> }
          <i class="tw-cov-chev pi" [class.pi-chevron-down]="!covOpen(d)" [class.pi-chevron-up]="covOpen(d)" aria-hidden="true"></i>
        </button>
        @if (covOpen(d)) {
        <div class="tw-cov-sources">
          @for (s of covSources(d); track s.key) {
            <div class="tw-cov-src" [class.stale]="s.stale || s.sin_datos">
              <div class="tw-cov-lbl">{{ s.label }}
                @if (s.sin_datos) { <span class="tw-tag warn-tag">sin datos</span> }
                @else if (s.stale) { <span class="tw-tag warn-tag">{{ covTag(s) }}</span> }
              </div>
              <div class="tw-cov-bar" role="img" [attr.aria-label]="covAria(s)">
                <div class="tw-cov-fill" [style.width.%]="s.pct"></div>
              </div>
              <div class="tw-cov-meta muted" [attr.title]="covAria(s)">
                @if (s.sin_datos) { sin movimientos del periodo }
                @else { {{ covMeta(s) }} }
              </div>
            </div>
          }
        </div>
        @if (anyStale(d)) {
          <p class="tw-cov-note muted"><i class="pi pi-info-circle"></i> Una fuente va rezagada en captura: sus diferencias son <b>captura pendiente</b>, no descuadre. Se cierran cuando esa fuente se pone al día.@if (!d.coverage.workbook.stale) { El banco va al día.}</p>
        }
        }
      </div>

      <!-- Nivel 1 — control-total: aquí cuadran las 3 -->
      <div class="card-premium card-flat tw-card">
        <h3 class="tw-card-title">Totales del periodo <span class="muted">— las 3 fuentes {{ rangoTxt(d) }} (tolerancia ±{{ d.tolerance | currency:'MXN':'symbol-narrow':'1.2-2' }})</span></h3>
        <div class="tw-wrap" tabindex="0" role="region" aria-labelledby="tw-tot-cap">
          <table class="tw-tbl">
            <caption id="tw-tot-cap" class="sr-only">Totales del periodo por fuente</caption>
            <thead>
              <tr>
                <th scope="col"><span class="sr-only">Concepto</span></th>
                <th scope="col" class="ta-r"><i class="pi pi-building" aria-hidden="true"></i> Banco</th>
                <th scope="col" class="ta-r"><i class="pi pi-database" aria-hidden="true"></i> Kepler</th>
                <th scope="col" class="ta-r"><i class="pi pi-book" aria-hidden="true"></i> ContPAQi</th>
                <th scope="col" class="ta-r">Banco − Kepler</th>
                <th scope="col" class="ta-r">Banco − ContPAQi</th>
                <th scope="col" class="ta-r">Kepler − ContPAQi</th>
                <th scope="col" class="ta-c">Estado</th>
              </tr>
            </thead>
            <tbody>
              @for (row of rows(d); track row.label) {
                <tr>
                  <th scope="row">{{ row.label }}</th>
                  <td class="ta-r mono">{{ row.workbook | currency:'MXN':'symbol-narrow':'1.2-2' }}</td>
                  <td class="ta-r mono">{{ row.kepler | currency:'MXN':'symbol-narrow':'1.2-2' }}</td>
                  <td class="ta-r mono">{{ row.contpaqi | currency:'MXN':'symbol-narrow':'1.2-2' }}</td>
                  <td class="ta-r mono" [class.tw-info]="!cuad(row.delta_wk)" [class.ok]="cuad(row.delta_wk)">
                    @if (cuad(row.delta_wk)) { {{ row.delta_wk | currency:'MXN':'symbol-narrow':'1.2-2' }} }
                    @else {
                      <button type="button" class="tw-dlink" (click)="explain(d, row, 'wk')"
                              [attr.aria-label]="'Ver qué explica la diferencia de ' + row.label + ' entre ' + PAIR_META.wk.a + ' y ' + PAIR_META.wk.b">
                        {{ row.delta_wk | currency:'MXN':'symbol-narrow':'1.2-2' }}<i class="pi pi-search-plus" aria-hidden="true"></i>
                      </button>
                    }
                  </td>
                  <td class="ta-r mono" [class.bad]="!cuad(row.delta_wc)" [class.ok]="cuad(row.delta_wc)">
                    @if (cuad(row.delta_wc)) { {{ row.delta_wc | currency:'MXN':'symbol-narrow':'1.2-2' }} }
                    @else {
                      <button type="button" class="tw-dlink" (click)="explain(d, row, 'wc')"
                              [attr.aria-label]="'Ver qué explica el descuadre de ' + row.label + ' entre ' + PAIR_META.wc.a + ' y ' + PAIR_META.wc.b">
                        {{ row.delta_wc | currency:'MXN':'symbol-narrow':'1.2-2' }}<i class="pi pi-search-plus" aria-hidden="true"></i>
                      </button>
                    }
                  </td>
                  <td class="ta-r mono" [class.tw-info]="!cuad(row.delta_kc)" [class.ok]="cuad(row.delta_kc)">
                    @if (cuad(row.delta_kc)) { {{ row.delta_kc | currency:'MXN':'symbol-narrow':'1.2-2' }} }
                    @else {
                      <button type="button" class="tw-dlink" (click)="explain(d, row, 'kc')"
                              [attr.aria-label]="'Ver qué explica la diferencia de ' + row.label + ' entre ' + PAIR_META.kc.a + ' y ' + PAIR_META.kc.b">
                        {{ row.delta_kc | currency:'MXN':'symbol-narrow':'1.2-2' }}<i class="pi pi-search-plus" aria-hidden="true"></i>
                      </button>
                    }
                  </td>
                  <td class="ta-c">
                    @if (row.cuadra) { <span class="ok tw-est"><i class="pi pi-check-circle" aria-hidden="true"></i> Cuadra</span> }
                    @else { <span class="bad tw-est"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> No cuadra</span> }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <p class="tw-note muted"><i class="pi pi-info-circle"></i>
          El cuadre es <b>banco contra ContPAQi</b>: el estado de cuenta del banco contra los libros fiscales ({{ d.kepler_linked }} cuentas enlazadas); el estado mira sólo ese par.
          <b>Kepler</b> ({{ d.kepler_movs }} movimientos de su tesorería) es <b>de consulta</b>: no trae las ventas de tienda que van directo a contabilidad, así que su diferencia es esperada y no es descuadre.
          Una cuenta que ContPAQi tiene y el banco no cargó sale <b>«sin cargar»</b>, no en rojo.
        </p>
      </div>

      <!-- Nivel 2 — por cuenta: las 3 fuentes (Kepler desde tesorería kdm1) -->
      <div class="card-premium card-flat tw-tablewrap">
        <h3 class="tw-card-title tw-pnl-title">Por cuenta
          <span class="muted">— {{ d.kepler_por_cuenta ? 'las 3 fuentes por cuenta' : 'banco contra ContPAQi (Kepler aún sin datos del periodo)' }}</span>
          <button type="button" class="tw-xls tw-xls-head" [disabled]="exporting()" (click)="exportCuadre(d)"
                  title="Descarga el control-total y el detalle por cuenta">
            <i class="pi" [class.pi-file-excel]="!exporting()" [class.pi-spin]="exporting()" [class.pi-spinner]="exporting()" aria-hidden="true"></i> Excel
          </button></h3>
        <div class="tw-wrap">
          <p-table [value]="d.por_cuenta" styleClass="p-datatable-sm" [rowHover]="true" [scrollable]="true" scrollHeight="46vh">
            <ng-template #header>
              <tr>
                <th rowspan="2" pSortableColumn="bank" title="Banco y número de cuenta">Cuenta <p-sorticon field="bank" /></th>
                <th colspan="3" class="ta-c tw-grp"><i class="pi pi-arrow-down-left" aria-hidden="true"></i> Depósitos</th>
                <th colspan="3" class="ta-c tw-grp"><i class="pi pi-arrow-up-right" aria-hidden="true"></i> Retiros</th>
                <th rowspan="2" class="ta-r tw-col-dif" pSortableColumn="worst_abs"
                    title="Banco − ContPAQi">Diferencia <p-sorticon field="worst_abs" /></th>
              </tr>
              <tr>
                <th class="ta-r" pSortableColumn="wb_in" title="La descarga del banco donde cuadra por saldos; si no, el libro de Tesorería">Banco <p-sorticon field="wb_in" /></th>
                <th class="ta-r tw-kep" pSortableColumn="kep_in" title="La tesorería de Kepler, por cuenta">Kepler <p-sorticon field="kep_in" /></th>
                <th class="ta-r" pSortableColumn="cp_in" title="Libros ContPAQi">ContPAQi <p-sorticon field="cp_in" /></th>
                <th class="ta-r" pSortableColumn="wb_out" title="La descarga del banco donde cuadra por saldos; si no, el libro de Tesorería">Banco <p-sorticon field="wb_out" /></th>
                <th class="ta-r tw-kep" pSortableColumn="kep_out" title="La tesorería de Kepler, por cuenta">Kepler <p-sorticon field="kep_out" /></th>
                <th class="ta-r" pSortableColumn="cp_out" title="Libros ContPAQi">ContPAQi <p-sorticon field="cp_out" /></th>
              </tr>
            </ng-template>
            <ng-template #body let-r>
              <tr class="tw-clickable" [attr.data-acct]="r.account_label" [class.tw-hl]="hlAcct() === r.account_label"
                  tabindex="0" (click)="openDrill(d.period, r)" (keydown.enter)="openDrill(d.period, r)" (keydown.space)="$event.preventDefault(); openDrill(d.period, r)">
                <td><span class="tw-strong">{{ r.bank }}</span> <span class="muted mono">{{ r.account_label }}</span>
                  @if (!r.linked) { <span class="tw-tag muted-tag" title="La cuenta no está enlazada a una cuenta de ContPAQi: se compara sólo contra Kepler">sin enlazar</span> }
                  @if (fuenteExcepcion(d, r); as fx) { <span class="tw-tag muted-tag" [attr.title]="fx.porque">{{ fx.txt }}</span><span class="sr-only"> — {{ fx.porque }}</span> }
                  <i class="pi pi-search-plus tw-drill-ico" aria-hidden="true"></i><span class="sr-only">, abre el detalle de la cuenta</span></td>
                <td class="ta-r mono">{{ r.wb_in | currency:'MXN':'symbol-narrow':'1.2-2' }}</td>
                <td class="ta-r mono tw-kep" [class.warn]="r.kep_has && !cuad(r.delta_wk_in)" title="Kepler tesorería (informativo — parcial, no incluye ventas de tienda del 102)">{{ r.kep_has ? (r.kep_in | currency:'MXN':'symbol-narrow':'1.2-2') : '—' }}</td>
                <td class="ta-r mono" [class.bad]="r.linked && !cuad(r.delta_in)">{{ r.cp_in | currency:'MXN':'symbol-narrow':'1.2-2' }}</td>
                <td class="ta-r mono">{{ r.wb_out | currency:'MXN':'symbol-narrow':'1.2-2' }}</td>
                <td class="ta-r mono tw-kep" [class.warn]="r.kep_has && !cuad(r.delta_wk_out)" title="Kepler tesorería (informativo — parcial, no incluye ventas de tienda del 102)">{{ r.kep_has ? (r.kep_out | currency:'MXN':'symbol-narrow':'1.2-2') : '—' }}</td>
                <td class="ta-r mono" [class.bad]="r.linked && !cuad(r.delta_out)">{{ r.cp_out | currency:'MXN':'symbol-narrow':'1.2-2' }}</td>
                <!-- La diferencia se muestra como CIFRA, no sólo como tinte: antes había que
                     restar mentalmente entre columnas separadas para saber cuánto faltaba, y
                     el color era el único portador del problema (§Q.2 / §Q.6). -->
                <td class="ta-r tw-col-dif">
                  @switch (r.estado) {
                    @case ('sin_cargar') {
                      <span class="tw-tag muted-tag" title="ContPAQi tiene esta cuenta, pero su banco no está cargado este mes: falta la descarga o el libro de Tesorería. No es descuadre.">sin cargar</span>
                    }
                    @case ('sin_comparar') {
                      <span class="tw-tag muted-tag" [attr.title]="sinCompararMotivo(r)">sin comparar</span><span class="sr-only"> — {{ sinCompararMotivo(r) }}</span>
                    }
                    @case ('cuadra') {
                      <span class="ok tw-est"><i class="pi pi-check-circle" aria-hidden="true"></i> Cuadra</span>
                    }
                    @default {
                      <span class="tw-dif">
                        <span class="mono bad">{{ r.worst_delta | currency:'MXN':'symbol-narrow':'1.2-2' }}</span>
                        <span class="tw-tag muted-tag">vs ContPAQi</span>
                      </span>
                    }
                  }
                </td>
              </tr>
            </ng-template>
            <ng-template #emptymessage><tr><td colspan="8"><div class="surf-empty"><i class="pi pi-inbox"></i><p>Sin cuentas para {{ d.period }}.</p></div></td></tr></ng-template>
          </p-table>
        </div>
      </div>
      <!-- CB.30 — Cheques en tránsito: el gap de timing banco↔Kepler -->
      @if (cheques(); as ch) {
        @if (ch.total.cheques_n > 0) {
          <div class="card-premium card-flat tw-card" id="tw-cheques">
            <h3 class="tw-card-title tw-pnl-title" id="tw-cheques-tit" tabindex="-1">Cheques en tránsito <span class="muted">— Kepler los registra al emitir; el banco, al cobrarse</span></h3>
            <div class="tw-chq-kpis">
              <div class="tw-chq-kpi"><span class="tw-chq-v">{{ ch.total.en_transito_monto | currency:'MXN':'symbol-narrow':'1.2-2' }}</span><span class="tw-chq-l">en tránsito · {{ ch.total.en_transito_n }} cheques</span></div>
              <div class="tw-chq-kpi ok"><span class="tw-chq-v">{{ ch.total.cobrado_monto | currency:'MXN':'symbol-narrow':'1.2-2' }}</span><span class="tw-chq-l">ya cobrados · {{ ch.total.cobrado_n }}</span></div>
            </div>
            <p class="tw-note muted"><i class="pi pi-info-circle"></i> Lo <b>en tránsito</b> explica por qué Kepler puede mostrar más salida que el banco: el cheque ya salió en Kepler pero el banco aún no lo cobra. No es descuadre.</p>
            @if (ch.total.en_transito_n > 0) {
              <div class="tw-wrap" tabindex="0" role="region" aria-labelledby="tw-chq-cap">
                <table class="tw-tbl tw-chq-tbl">
                  <caption id="tw-chq-cap" class="sr-only">Cheques en tránsito</caption>
                  <thead><tr><th scope="col">Cuenta</th><th scope="col">Doc</th><th scope="col">Beneficiario</th><th scope="col" class="ta-r">Importe</th><th scope="col">Emitido</th></tr></thead>
                  <tbody>
                    @for (q of transito(ch); track q.account_label + q.doc_tipo + q.folio) {
                      <tr><td class="mono">{{ q.account_label }}</td><td class="mono muted">{{ q.doc_tipo }} {{ q.folio }}</td>
                        <td class="tw-concept">{{ q.beneficiario || '—' }}</td>
                        <td class="ta-r mono">{{ q.importe | currency:'MXN':'symbol-narrow':'1.2-2' }}</td>
                        <td class="mono muted">{{ dmShort(q.fecha) }}</td></tr>
                    }
                  </tbody>
                </table>
              </div>
              <!-- [CB.86] La lista llega a los N del encabezado: antes se cortaba en 50 sin decirlo (Cruce 1). -->
              @if (ch.total.en_transito_n > CHEQUES_VISIBLES && !chequesTodos()) {
                <button type=button class=tw-exp-go (click)="chequesTodos.set(true)">
                  Ver los {{ ch.total.en_transito_n - CHEQUES_VISIBLES }} restantes (se muestran los {{ CHEQUES_VISIBLES }} de mayor importe)
                </button>
              }
            }
          </div>
        }
      }
    } @else {
      <div class="surf-empty"><i class="pi pi-inbox"></i><p>Sin datos de cuadre para {{ period() }}.</p></div>
    }

    <!-- CB.38 — Qué explica un descuadre del control-total.
         Dos niveles, y el orden importa: primero el reparto POR CUENTA, que suma
         el total exacto, y recién después los movimientos, que ilustran pero no
         cuadran solos (un movimiento casado con importe distinto también mueve
         el Δ). Presentarlos al revés haría creer que la lista de movimientos ES
         el descuadre. -->
    <p-dialog [visible]="expOpen()" (visibleChange)="expOpen.set($event)" [modal]="true" [dismissableMask]="true"
              [style]="{ width: '58rem', maxWidth: '96vw' }" [draggable]="false" [header]="expTitle()">
      @if (expCtx(); as ctx) {
        <p class="dlg-lead">
          Faltan <b class="bad mono">{{ ctx.delta | currency:'MXN':'symbol-narrow':'1.2-2' }}</b> entre
          <b>{{ ctx.a }}</b> y <b>{{ ctx.b }}</b> en {{ ctx.rowLabel | lowercase }} de {{ period() }}.
          Se reparte así entre las cuentas.
          @if (!expResidual()) { <b>Las contribuciones suman el total exacto.</b> }
        </p>

        <!-- Los cheques en tránsito son LA explicación estructural del Δ Workbook−Kepler en
             egresos, y vivían al final de la pantalla, después de una tabla con scroll propio.
             Acá aparecen donde se hace la pregunta. -->
        @if (chequesHint(); as h) {
          <p class="tw-exp-hint">
            <i class="pi pi-info-circle" aria-hidden="true"></i>
            <span><b class="mono">{{ h.monto | currency:'MXN':'symbol-narrow':'1.2-2' }}</b> de esta diferencia
            son <b>{{ h.n }} cheques emitidos y todavía no cobrados</b>: Kepler los descuenta al
            emitirlos, el banco cuando se presentan. No es descuadre.
            <button type="button" class="tw-exp-go tw-hint-go" (click)="goToCheques()">Ver cheques <i class="pi pi-arrow-right" aria-hidden="true"></i></button></span>
          </p>
        }

        @if (expResidual(); as resto) {
          <p class="tw-exp-resid">
            <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
            <span><b class="mono">{{ resto | currency:'MXN':'symbol-narrow':'1.2-2' }}</b> del descuadre
            no cae en ninguna cuenta del desglose: alguna fuente tiene movimientos en una cuenta
            que no está en el catálogo de bancos. Revisa el enlace de cuentas en Configuración.</span>
          </p>
        }

        @if (expAccounts().length) {
          <ol class="tw-exp">
            @for (a of expAccounts(); track a.account_label) {
              <li class="tw-exp-acct">
                <div class="tw-exp-head">
                  <span class="tw-exp-name">
                    <span class="tw-strong">{{ a.bank }}</span>
                    <span class="muted mono">{{ a.account_label }}</span>
                    @if (a.falta_en) { <span class="tw-tag warn-tag">sin datos en {{ a.falta_en }}</span> }
                  </span>
                  <span class="tw-exp-d mono bad">{{ a.delta | currency:'MXN':'symbol-narrow':'1.2-2' }}</span>
                  <span class="tw-exp-pct muted">{{ a.pct }}%</span>
                  <button type="button" class="tw-exp-go" (click)="goToAccount(a.account_label)"
                          [attr.aria-label]="'Ir a la cuenta ' + a.account_label + ' en Por cuenta'">
                    Ver en Por cuenta <i class="pi pi-arrow-right" aria-hidden="true"></i>
                  </button>
                </div>

                @if (expMovs()[a.account_label]; as movs) {
                  @if (movs.length) {
                    <table class="tw-tbl tw-exp-tbl">
                      <tbody>
                        @for (m of movs; track $index) {
                          <tr class="tw-clickable" (click)="goToAccount(a.account_label)"
                              [attr.title]="'Ir a ' + a.account_label + ' en Por cuenta y abrir su detalle'">
                            <td class="mono muted nowrap">{{ dmShort(m.fecha) }}</td>
                            <td class="ta-r mono">{{ m.importe | currency:'MXN':'symbol-narrow':'1.2-2' }}</td>
                            <td><span class="tw-tag muted-tag">falta en {{ m.falta_en }}</span></td>
                            <td class="tw-concept">{{ m.concepto }}</td>
                            <td class="ta-r"><i class="pi pi-arrow-right tw-drill-ico" aria-hidden="true"></i></td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  } @else {
                    <p class="tw-exp-none muted">
                      Ningún movimiento falta por completo en una fuente: la diferencia
                      viene de importes que no coinciden. Se ven en el Detalle 3 vías.
                    </p>
                  }
                } @else if (expLoading()) {
                  <p class="tw-exp-none muted"><i class="pi pi-spin pi-spinner"></i> Cargando movimientos…</p>
                }
              </li>
            }
          </ol>
          @if (expRest() > 0) {
            <p class="tw-exp-rest muted">
              Se muestran las {{ expAccounts().length }} cuentas de mayor aporte
              (cubren el {{ expShownPct() }}% de la diferencia bruta). Quedan {{ expRest() }} con aportes menores.
            </p>
          }
          <p class="tw-note muted"><i class="pi pi-info-circle"></i>
            Los movimientos listados son los que <b>faltan por completo</b> en una de las dos fuentes
            ({{ ctx.hint }}). No suman el Δ por sí solos: un movimiento presente en ambas con importe
            distinto también lo mueve, y ese aparece marcado en el Detalle 3 vías de la cuenta.
          </p>
        } @else {
          <div class="surf-empty"><i class="pi pi-inbox"></i><p>Ninguna cuenta aporta al descuadre por encima de un centavo.</p></div>
        }
      }
    </p-dialog>

    <!-- CB.33 — Drill por cuenta a nivel movimiento -->
    <p-dialog [visible]="drillOpen()" (visibleChange)="drillOpen.set($event)" [modal]="true" [dismissableMask]="true"
              [style]="{ width: '64rem', maxWidth: '96vw' }" [draggable]="false" [header]="drillTitle()">
      @if (drillLoading()) { <div class="surf-empty"><i class="pi pi-spin pi-spinner"></i><p>Cargando movimientos…</p></div> }
      @else if (drillErr()) { <div class="surf-empty"><i class="pi pi-exclamation-triangle bad"></i><p>{{ drillErr() }}</p></div> }
      @else if (drill(); as dd) {
        <div class="tw-drillmode" role="group" aria-label="Vista del detalle">
          <button type="button" [attr.aria-pressed]="drillMode()==='movimientos'" [class.on]="drillMode()==='movimientos'" (click)="setDrillMode('movimientos')">Movimientos (1:1)</button>
          <button type="button" [attr.aria-pressed]="drillMode()==='dia'" [class.on]="drillMode()==='dia'" (click)="setDrillMode('dia')">Por día</button>
        </div>
        @if (drillMode() === 'movimientos') {
        <p class="dlg-lead">Cada movimiento del <b>banco</b> marca si <b>Kepler</b> (tesorería) y <b>ContPAQi</b> (libros) lo tienen, por monto+dirección. Abajo, lo que Kepler o ContPAQi registran y el banco no movió (huérfanos).@if (dfDay(); as dy) { <span class="tw-dayfilter">· filtrado al día <b>{{ dy }}</b> <button type="button" class="tw-daychip" (click)="dfDay.set('')">quitar ✕</button></span> }@if (dfQuien(); as qn) { <span class="tw-dayfilter">· sólo lo escrito {{ qn === 'suite' ? 'por la Suite' : 'a mano' }} <button type="button" class="tw-daychip" (click)="dfQuien.set('')">quitar ✕</button></span> }</p>
        <div class="tw-drill-kpis">
          <span><b>{{ dd.totals.excel_n }}</b> movs banco</span>
          <span class="ok"><b>{{ dd.totals.excel_en_kepler }}</b> en Kepler</span>
          @if (dd.autoria; as au) {
            @if (au.medida) {
              @if (au.suite + au.persona) {
                <span class="tw-kpi-sep">De ellos, <button type="button" class="tw-dlink" [attr.aria-pressed]="dfQuien() === 'suite'" (click)="filtrarQuien('suite')"><b>{{ au.suite }}</b> los escribió la Suite</button> y <button type="button" class="tw-dlink" [attr.aria-pressed]="dfQuien() === 'persona'" (click)="filtrarQuien('persona')"><b>{{ au.persona }}</b> a mano</button></span>
              }
            } @else { <span class="tw-kpi-sep muted">Quién los escribió: sin dato</span> }
          }
          <span class="ok"><b>{{ dd.totals.excel_en_contpaqi }}</b> en ContPAQi</span>
          @if (dd.totals.kepler_only_n) { <span class="warn"><b>{{ dd.totals.kepler_only_n }}</b> solo Kepler ({{ dd.totals.kepler_only_monto | currency:'MXN':'symbol-narrow':'1.2-2' }})</span> }
          @if (dd.totals.contpaqi_only_n) { <span class="warn"><b>{{ dd.totals.contpaqi_only_n }}</b> solo ContPAQi ({{ dd.totals.contpaqi_only_monto | currency:'MXN':'symbol-narrow':'1.2-2' }})</span> }
        </div>
        <!-- CB.41 — Partición EXHAUSTIVA: cada movimiento del banco cae en UN estado; sólo "Revisar" es faltante real. -->
        <div class="tw-recon-strip" aria-label="Estado de conciliación de cada movimiento del banco">
          @for (s of RECON_KEYS; track s) {
            @if (dd.recon_totals[s].n) {
              <span [class]="reconClass(s)" [title]="reconTitle(s)">{{ reconLabel(s) }} <b>{{ dd.recon_totals[s].n }}</b> · {{ dd.recon_totals[s].monto | currency:'MXN':'symbol-narrow':'1.0-0' }}</span>
            }
          }
        </div>
        <p class="tw-recon-note">Cada movimiento del banco queda clasificado — <b>ninguno se reporta como "no existe" sin razón</b>. Sólo <b class="bad">Revisar</b> es excepción real; <b>Traspaso</b> (traslado entre cuentas), <b>Factoraje</b> (financiamiento) y <b>Partido por venta</b> (Kepler lo asienta partido) están en Kepler, sólo que no 1:1; <b>Sin categoría</b> es dato por categorizar (una regla por concepto en Config lo resuelve, no es faltante de dinero). Δ agregado banco − Kepler: depósitos {{ dd.agg.delta_in | currency:'MXN':'symbol-narrow':'1.0-0' }}, retiros {{ dd.agg.delta_out | currency:'MXN':'symbol-narrow':'1.0-0' }}.</p>
        <div class="tw-drill-filters">
          <div class="tw-fg" role="group" aria-label="Dirección">
            <button type="button" [class.on]="dfDir()===''" [attr.aria-pressed]="dfDir()===''" (click)="dfDir.set('')">Todos</button>
            <button type="button" [class.on]="dfDir()==='in'" [attr.aria-pressed]="dfDir()==='in'" (click)="dfDir.set('in')">Depósitos</button>
            <button type="button" [class.on]="dfDir()==='out'" [attr.aria-pressed]="dfDir()==='out'" (click)="dfDir.set('out')">Retiros</button>
          </div>
          <div class="tw-fg" role="group" aria-label="Estado">
            <button type="button" [class.on]="dfEstado()===''" [attr.aria-pressed]="dfEstado()===''" (click)="dfEstado.set('')">Todos</button>
            <button type="button" [class.on]="dfEstado()==='casado'" [attr.aria-pressed]="dfEstado()==='casado'" (click)="dfEstado.set('casado')">En las 3</button>
            <button type="button" [class.on]="dfEstado()==='descuadre'" [attr.aria-pressed]="dfEstado()==='descuadre'" (click)="dfEstado.set('descuadre')">Revisar</button>
          </div>
          <input type="text" class="tw-fsearch" [ngModel]="dfSearchTxt()" (ngModelChange)="buscar($event)" placeholder="Buscar concepto / monto…" aria-label="Buscar en los movimientos" />
          <span class="muted tw-fcount" role="status">{{ drillRows().length }} de {{ dd.excel.length }}</span>
          <button type="button" class="tw-xls" [disabled]="exporting()" (click)="exportDrill(dd)"
                  title="Descarga lo que estas viendo: con los filtros y el orden puestos">
            <i class="pi" [class.pi-file-excel]="!exporting()" [class.pi-spin]="exporting()" [class.pi-spinner]="exporting()" aria-hidden="true"></i> Excel
          </button>
        </div>
        <div class="tw-wrap" tabindex="0" role="region" aria-labelledby="tw-drill-cap">
          <table class="tw-tbl tw-drill-tbl">
            <caption id="tw-drill-cap" class="sr-only">Movimientos del banco de la cuenta y si Kepler y ContPAQi los tienen</caption>
            <thead><tr>
              @for (c of DRILL_COLS; track c.field) {
                <th scope="col" [class]="c.cls" [attr.aria-sort]="ariaSort(drillSort(), c.field)">
                  <button type="button" class="surf-sort" (click)="sortDrill(c.field)"
                          [attr.aria-label]="'Ordenar por ' + c.label">
                    {{ c.label }}<i [class]="sortIcon(drillSort(), c.field)" aria-hidden="true"></i>
                  </button>
                </th>
              }
            </tr></thead>
            <tbody>
              @for (e of drillRows(); track e.id) {
                <tr>
                  <td class="mono muted nowrap">{{ dmShort(e.fecha) }}</td>
                  <td class="ta-c"><i [class]="e.dir === 'in' ? 'pi pi-arrow-down-left tw-in-ico' : 'pi pi-arrow-up-right tw-out-ico'" aria-hidden="true"></i><span class="sr-only">{{ e.dir === 'in' ? 'Depósito' : 'Retiro' }}</span></td>
                  <td class="ta-r mono"><button type="button" class="tw-dlink" (click)="openMov('workbook', e.key)" title="Ver detalle (estado de cuenta)">{{ e.importe | currency:'MXN':'symbol-narrow':'1.2-2' }}</button></td>
                  <td class="ta-r mono">@if (e.kepler) { <button type="button" class="tw-dlink" [title]="'Ver detalle (Kepler) · ' + (e.kepler_doc || '') + autoriaTxt(e.kepler_escribio, e.kepler_capturado, e.fecha)" [class.tw-cent]="e.kepler_importe !== e.importe" (click)="openMov('kepler', e.kepler_key)">{{ e.kepler_importe | currency:'MXN':'symbol-narrow':'1.2-2' }}@if (e.kepler_importe !== e.importe) {<span class="sr-only"> (distinto del banco)</span>}@if (e.kepler_escribio === 'persona') {<span class="sr-only"> · capturado a mano</span>}</button>@if (e.kepler_escribio === 'suite') { <span class="tw-suite">Suite</span> } } @else { <i class="pi pi-minus tw-faint" aria-hidden="true"></i><span class="sr-only">no está</span> }</td>
                  <td class="ta-r mono">@if (e.contpaqi) { <button type="button" class="tw-dlink" [title]="'Ver detalle (ContPAQi) · ' + (e.contpaqi_poliza || '')" [class.tw-cent]="e.contpaqi_importe !== e.importe" (click)="openMov('contpaqi', e.contpaqi_key)">{{ e.contpaqi_importe | currency:'MXN':'symbol-narrow':'1.2-2' }}@if (e.contpaqi_importe !== e.importe) {<span class="sr-only"> (distinto del banco)</span>}</button> } @else { <i class="pi pi-minus tw-faint" aria-hidden="true"></i><span class="sr-only">no está</span> }</td>
                  <td class="tw-concept">{{ e.concepto || '—' }}</td>
                  <td><span [class]="reconClass(e.recon)" [title]="reconTitle(e.recon)">{{ reconLabel(e.recon) }}</span></td>
                </tr>
              }
              @if (!drillRows().length) { <tr><td colspan="7" class="ta-c muted tw-empty">Sin movimientos con estos filtros.</td></tr> }
            </tbody>
          </table>
        </div>
        @if (keplerOnlyRows().length || contpaqiOnlyRows().length || contpaqiDespues().length) {
          <div class="tw-orphans">
            <!-- CB.50 — TRES poblaciones, no una. Antes iban mezcladas bajo «En Kepler, sin
                 banco» y sólo una llevaba aclaración al final del renglón: en julio-2026 eso era
                 una lista de ~120 donde la mayoría YA estaba explicada, y la excepción real
                 quedaba enterrada. Una bandeja con mayoría de falsos se deja de mirar.
                 El orden es el de la acción: lo que hay que investigar primero. -->
            @if (keplerOnlyGrupos(); as g) { @if (g.total) {
              <div class="tw-orphan">
                <h4><i class="pi pi-database"></i> En Kepler, sin casar 1:1 en el banco ({{ g.total }}<span class="tw-orphan-tot"> · {{ g.totalMonto | currency:'MXN':'symbol-narrow':'1.0-0' }}</span>)</h4>

                @for (grupo of g.grupos; track grupo.key) {
                  @if (grupo.rows.length) {
                    <div class="tw-grp" [class.tw-grp-real]="grupo.key === 'sin_casar'">
                      <button type="button" class="tw-grp-head" (click)="toggleGrupo(grupo.key)"
                              [attr.aria-expanded]="grupoAbierto()[grupo.key] !== false">
                        <i class="pi" [class.pi-chevron-down]="grupoAbierto()[grupo.key] !== false" [class.pi-chevron-right]="grupoAbierto()[grupo.key] === false"></i>
                        <span class="tw-grp-tit">{{ grupo.titulo }}</span>
                        <span class="tw-grp-n mono">{{ grupo.rows.length }}</span>
                        <span class="tw-grp-monto mono">{{ grupoTotal(grupo.rows) | currency:'MXN':'symbol-narrow':'1.0-0' }}</span>
                      </button>
                      <p class="tw-grp-sub muted">{{ grupo.explica }}</p>
                      @if (grupoAbierto()[grupo.key] !== false) {
                        <table class="tw-tbl"><tbody>
                          @for (k of grupo.rows; track k.key) { <tr class="tw-clickable" tabindex="0" (click)="openMov('kepler', k.key)" (keydown.enter)="openMov('kepler', k.key)" (keydown.space)="$event.preventDefault(); openMov('kepler', k.key)" title="Ver detalle (Kepler)"><td class="mono muted nowrap">{{ dmShort(k.fecha) }}</td><td class="ta-c"><i [class]="k.dir === 'in' ? 'pi pi-arrow-down-left tw-in-ico' : 'pi pi-arrow-up-right tw-out-ico'" [attr.title]="k.dir === 'in' ? 'Ingreso' : 'Egreso'" aria-hidden="true"></i><span class="sr-only">{{ k.dir === 'in' ? 'Depósito' : 'Retiro' }}</span></td><td class="ta-r mono">{{ k.importe | currency:'MXN':'symbol-narrow':'1.2-2' }}</td><td class="tw-concept">{{ k.concepto || k.doc }}@if (k.escribio === 'suite') { <span class="tw-suite" [title]="'Lo escribió la Suite' + (k.capturado ? ' el ' + dmShort(k.capturado) : '')">Suite</span> }@if (k.casado_otro_periodo; as cp) { <span class="tw-otro-per" [title]="'Casado con un movimiento del banco del ' + cp.period + ' (' + dmShort(cp.fecha_banco) + ')'">cobrado en {{ cp.period }}</span> }<i class="pi pi-search-plus tw-drill-ico" aria-hidden="true"></i></td></tr> }
                        </tbody></table>
                      }
                    </div>
                  }
                }
              </div>
            } }
            @if (contpaqiOnlyRows(); as co) { @if (co.length) {
              <div class="tw-orphan">
                <h4><i class="pi pi-book"></i> En ContPAQi, sin banco ({{ co.length }}<span class="tw-orphan-tot"> · {{ orphanTotal(co) | currency:'MXN':'symbol-narrow':'1.0-0' }}</span>)</h4>
                <table class="tw-tbl"><tbody>
                  @for (c of co; track c.key) { <tr class="tw-clickable" tabindex="0" (click)="openMov('contpaqi', c.key)" (keydown.enter)="openMov('contpaqi', c.key)" (keydown.space)="$event.preventDefault(); openMov('contpaqi', c.key)" title="Ver detalle (ContPAQi)"><td class="mono muted nowrap">{{ dmShort(c.fecha) }}</td><td class="ta-c"><i [class]="c.dir === 'in' ? 'pi pi-arrow-down-left tw-in-ico' : 'pi pi-arrow-up-right tw-out-ico'" [attr.title]="c.dir === 'in' ? 'Ingreso' : 'Egreso'" aria-hidden="true"></i><span class="sr-only">{{ c.dir === 'in' ? 'Depósito' : 'Retiro' }}</span></td><td class="ta-r mono">{{ c.importe | currency:'MXN':'symbol-narrow':'1.2-2' }}</td><td class="tw-concept">{{ c.concepto || c.poliza }}<i class="pi pi-search-plus tw-drill-ico" aria-hidden="true"></i></td></tr> }
                </tbody></table>
              </div>
            } }
            @if (contpaqiDespues(); as cd) { @if (cd.length) {
              <div class="tw-orphan">
                <div class="tw-grp">
                  <button type="button" class="tw-grp-head" (click)="contpaqiDespuesAbierto.set(!contpaqiDespuesAbierto())"
                          [attr.aria-expanded]="contpaqiDespuesAbierto()">
                    <i class="pi" [class.pi-chevron-down]="contpaqiDespuesAbierto()" [class.pi-chevron-right]="!contpaqiDespuesAbierto()" aria-hidden="true"></i>
                    <span class="tw-grp-tit">En ContPAQi, sin pareja en el banco cargado</span>
                    <span class="tw-grp-n mono">{{ cd.length }}</span>
                    <span class="tw-grp-monto mono">{{ orphanTotal(cd) | currency:'MXN':'symbol-narrow':'1.0-0' }}</span>
                  </button>
                  <p class="tw-grp-sub muted">El banco de esta cuenta todavía no cubre el mes y ContPAQi fecha el depósito antes que el abono: su pareja puede llegar después. Quedan fuera del cuadre; todavía no son pólizas sin banco.</p>
                  @if (contpaqiDespuesAbierto()) {
                    <table class="tw-tbl"><tbody>
                      @for (c of cd; track c.key) { <tr class="tw-clickable" tabindex="0" (click)="openMov('contpaqi', c.key)" (keydown.enter)="openMov('contpaqi', c.key)" (keydown.space)="$event.preventDefault(); openMov('contpaqi', c.key)"><td class="mono muted nowrap">{{ dmShort(c.fecha) }}</td><td class="ta-r mono">{{ c.importe | currency:'MXN':'symbol-narrow':'1.2-2' }}</td><td class="tw-concept">{{ c.concepto || c.poliza }}</td></tr> }
                    </tbody></table>
                  }
                </div>
              </div>
            } }
          </div>
          @if (dfDir() || dfDay() || dfSearch().trim() || dfQuien()) { <p class="tw-orphan-note muted">Huérfanos filtrados igual que la tabla (dirección · día · búsqueda · quién lo escribió).</p> }
        }
        }
        @if (drillMode() === 'dia') {
          @if (dailyLoading()) { <div class="surf-empty"><i class="pi pi-spin pi-spinner"></i><p>Cargando por día…</p></div> }
          @else if (daily(); as dy) {
            <p class="dlg-lead">Conciliación <b>por día</b>, <b>depósitos y retiros por separado</b>: banco vs Kepler (tesorería). Robusta al bulto-vs-partido — el <b>Δ acumulado</b> (abajo) es la deriva real; el Δ del día suelto puede ser <i>timing</i>. <b>dup</b> = duplicados de Kepler ese día = doble conteo, no faltante. <b>Clic en un día</b> → sus movimientos.</p>
            <div class="tw-drill-kpis">
              <span class="tw-kpi-grp">Depósitos:</span>
              <span>banco <b>{{ dy.totals.bank_in | currency:'MXN':'symbol-narrow':'1.0-0' }}</b></span>
              <span>Kepler <b>{{ dy.totals.kepler_in | currency:'MXN':'symbol-narrow':'1.0-0' }}</b></span>
              <span [class.warn]="!cuad(dy.totals.delta_in)">Δ acum <b>{{ dy.totals.delta_in | currency:'MXN':'symbol-narrow':'1.0-0' }}</b></span>
              <span class="tw-kpi-grp tw-kpi-sep">Retiros:</span>
              <span>banco <b>{{ dy.totals.bank_out | currency:'MXN':'symbol-narrow':'1.0-0' }}</b></span>
              <span>Kepler <b>{{ dy.totals.kepler_out | currency:'MXN':'symbol-narrow':'1.0-0' }}</b></span>
              <span [class.warn]="!cuad(dy.totals.delta_out)">Δ acum <b>{{ dy.totals.delta_out | currency:'MXN':'symbol-narrow':'1.0-0' }}</b></span>
              @if (dy.totals.dup_n) { <span class="warn tw-kpi-sep">dup Kepler <b>{{ dy.totals.dup_n }}</b> · {{ dy.totals.dup_monto | currency:'MXN':'symbol-narrow':'1.0-0' }}</span> }
            </div>
            <div class="tw-daily-scroll" tabindex="0" role="region" aria-labelledby="tw-daily-cap">
              <table class="tw-tbl tw-daily-tbl">
                <caption id="tw-daily-cap" class="sr-only">Conciliación por día, banco contra Kepler</caption>
                <thead>
                  <tr class="tw-daily-grp">
                    <th></th>
                    <th colspan="3" class="ta-c tw-grp-dep">Depósitos (ingresos)</th>
                    <th colspan="3" class="ta-c tw-grp-ret tw-coldiv">Retiros (egresos)</th>
                    <th></th>
                  </tr>
                  <tr>
                    <th>Día</th>
                    <th class="ta-r">Banco</th><th class="ta-r">Kepler</th><th class="ta-r">Δ acum</th>
                    <th class="ta-r tw-coldiv">Banco</th><th class="ta-r">Kepler</th><th class="ta-r">Δ acum</th>
                    <th class="ta-r">dup</th>
                  </tr>
                </thead>
                <tbody>
                  @for (r of dy.days; track r.dia) {
                    <tr class="tw-row-click" (click)="focusDay(r.dia)" tabindex="0" (keydown.enter)="focusDay(r.dia)" (keydown.space)="$event.preventDefault(); focusDay(r.dia)">
                      <td class="mono">{{ r.dia }}<span class="sr-only">, ver sus movimientos</span></td>
                      <td class="ta-r mono">{{ r.bank_in | currency:'MXN':'symbol-narrow':'1.0-0' }}</td>
                      <td class="ta-r mono" [class.tw-cent]="!cuad(r.delta_in)">{{ r.kepler_in | currency:'MXN':'symbol-narrow':'1.0-0' }}</td>
                      <td class="ta-r mono" [class.tw-cum-warn]="!cuad(r.cum_delta_in)">{{ r.cum_delta_in | currency:'MXN':'symbol-narrow':'1.0-0' }}</td>
                      <td class="ta-r mono tw-coldiv">{{ r.bank_out | currency:'MXN':'symbol-narrow':'1.0-0' }}</td>
                      <td class="ta-r mono" [class.tw-cent]="!cuad(r.delta_out)">{{ r.kepler_out | currency:'MXN':'symbol-narrow':'1.0-0' }}</td>
                      <td class="ta-r mono" [class.tw-cum-warn]="!cuad(r.cum_delta_out)">{{ r.cum_delta_out | currency:'MXN':'symbol-narrow':'1.0-0' }}</td>
                      <td class="ta-r mono">@if (r.dup_n) { <span class="tw-dup" [title]="r.dup_n + ' duplicados = ' + (r.dup_monto | currency:'MXN')">{{ r.dup_n }}</span> } @else { <i class="pi pi-minus tw-faint" aria-hidden="true"></i><span class="sr-only">sin duplicados</span> }</td>
                    </tr>
                  }
                  @if (!dy.days.length) { <tr><td colspan="8" class="ta-c muted tw-empty">Sin movimientos en el periodo.</td></tr> }
                </tbody>
              </table>
            </div>
          } @else { <div class="surf-empty"><i class="pi pi-exclamation-triangle bad"></i><p>No se pudo cargar la vista por día.</p></div> }
        }
      }
    </p-dialog>

    <!-- CB.40 — Detalle completo de un movimiento (click en cualquier vía del drill) -->
    <p-dialog [visible]="movOpen()" (visibleChange)="movOpen.set($event)" [modal]="true" [dismissableMask]="true"
              [style]="{ width: '34rem', maxWidth: '94vw' }" [draggable]="false" [header]="mov()?.title || 'Movimiento'">
      @if (movLoading()) { <div class="surf-empty"><i class="pi pi-spin pi-spinner"></i><p>Cargando detalle…</p></div> }
      @else if (movErr()) { <div class="surf-empty"><i class="pi pi-exclamation-triangle bad"></i><p>{{ movErr() }}</p></div> }
      @else if (mov(); as m) {
        <dl class="bmv">
          @for (f of m.fields; track f.label) {
            @if (f.value !== null && f.value !== '') { <div class="bmv-row"><dt>{{ f.label }}</dt><dd>{{ f.value }}</dd></div> }
          }
        </dl>
      }
    </p-dialog>
  `,
  styles: [BANCOS_STYLES, FINANZAS_SHARED_STYLES, `
    /* [CB.82] Contraste: como color de TEXTO en claro, --warn-fg da 2.15:1 y --ok-fg 3.30:1 (AA pide
       4.5). Para texto van los -soft-fg (7.09 y 7.13); en oscuro también pasan. Los -fg sueltos quedan
       para rellenos, barras e iconos. El ámbar de etiqueta sobre su propio fondo daba 1.89:1. */
    .ok { color: var(--ok-soft-fg); }
    .warn, .warn-tag { color: var(--warn-soft-fg); }
    /* La diferencia contra Kepler es de consulta: se lee, no alarma. El rojo queda para banco − ContPAQi. */
    .tw-info { color: var(--text-muted); }
    /* [CB.87] El importe que no coincide con el banco venía de los estilos compartidos con --warn-fg (2.15:1 en
       claro). Aquí va el -soft-fg; además se subraya, para que el color no sea lo único que lo marca. */
    .tw-cent { color: var(--warn-soft-fg); text-decoration: underline dotted; text-underline-offset: 3px; }
    .tw-fg button.on { color: var(--action-press); }
    .tw-est { display: inline-flex; align-items: center; gap: var(--sp-1); font-size: var(--fs-xs); font-weight: 600; white-space: nowrap; }
    .tw-ventana { font-size: var(--fs-sm); color: var(--text-main); margin: var(--sp-1) 0 0; line-height: 1.4; }
    /* Filas que abren algo: el foco se ve, por dentro para que no se corte en la tabla. */
    tr.tw-clickable:focus-visible, tr.tw-row-click:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
    .tw-wrap:focus-visible, .tw-daily-scroll:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    /* [CB.88] Alto Contraste de Windows: los fondos y box-shadow desaparecen, así que el estado elegido, el
       resalte de la cuenta y las barras de cobertura se dibujan con colores del sistema. */
    @media (forced-colors: active) {
      .tw-fg button.on, .tw-drillmode button.on { outline: 2px solid Highlight; outline-offset: -2px; }
      tr.tw-hl > td { box-shadow: none; border-block: 2px solid Highlight; }
      .tw-cov-bar { border: 1px solid CanvasText; }
      .tw-cov-fill { background: CanvasText; }
      .tw-cent { color: LinkText; }
    }
    /* CB.41 — chips/tags de estado de conciliación (partición exhaustiva) */
    .tw-recon-strip { display: flex; flex-wrap: wrap; gap: var(--sp-2); margin: var(--sp-2) 0 var(--sp-1); }
    .tw-recon { display: inline-flex; align-items: center; gap: 4px; font-size: var(--fs-xs); font-weight: 600; padding: 1px 8px; border-radius: var(--r-pill); border: 1px solid var(--border-color); background: var(--surface-2, color-mix(in srgb, var(--text-muted) 8%, transparent)); color: var(--text-muted); white-space: nowrap; }
    .tw-recon b { font-variant-numeric: tabular-nums; color: var(--text-main); }
    .tw-recon--casado { border-color: color-mix(in srgb, var(--ok-fg) 40%, transparent); color: var(--ok-soft-fg); }
    .tw-recon--casado b { color: var(--ok-soft-fg); }
    .tw-recon--traspaso, .tw-recon--factoraje, .tw-recon--fiscal, .tw-recon--partido { border-color: color-mix(in srgb, var(--text-muted) 30%, transparent); }
    .tw-recon--sin_categoria { border-color: color-mix(in srgb, var(--warn-fg) 45%, transparent); color: var(--warn-soft-fg); background: color-mix(in srgb, var(--warn-fg) 8%, transparent); }
    .tw-recon--sin_categoria b { color: var(--warn-soft-fg); }
    .tw-recon--sin_match { border-color: color-mix(in srgb, var(--bad-fg) 45%, transparent); color: var(--bad-soft-fg); background: color-mix(in srgb, var(--bad-fg) 8%, transparent); }
    .tw-recon--sin_match b { color: var(--bad-soft-fg); }
    .tw-recon-note { font-size: var(--fs-xs); color: var(--text-muted); margin: 0 0 var(--sp-3); line-height: 1.5; }
    .tw-recon-note .bad { color: var(--bad-fg); }
    /* CB.42 — toggle Movimientos ↔ Por día + tabla por día */
    .tw-drillmode { display: flex; gap: .3rem; margin: 0 0 var(--sp-3); border-bottom: 1px solid var(--border-color); }
    .tw-drillmode button { appearance: none; background: none; border: 0; border-bottom: 2px solid transparent; padding: .45rem .9rem; font: inherit; font-size: .84rem; color: var(--text-muted); cursor: pointer; }
    .tw-drillmode button:hover { color: var(--text-main); }
    .tw-drillmode button.on { color: var(--text-main); border-bottom-color: var(--action); font-weight: 600; }
    .tw-drillmode button:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; border-radius: var(--r-sm); }
    .tw-daily-scroll { overflow-x: auto; }
    .tw-daily-tbl { width: 100%; margin-top: var(--sp-2); min-width: 46rem; }
    .tw-daily-tbl .tw-cum-warn { color: var(--warn-soft-fg); font-weight: 700; }
    .tw-daily-tbl .tw-coldiv { border-left: 2px solid var(--border-color); }
    .tw-daily-grp th { font-size: var(--fs-xs); font-weight: 700; padding-bottom: 2px; }
    .tw-daily-grp .tw-grp-dep { color: var(--text-main); }
    .tw-daily-grp .tw-grp-ret { color: var(--text-main); }
    .tw-kpi-grp { font-weight: 700; color: var(--text-main); }
    .tw-kpi-sep { border-left: 1px solid var(--border-color); padding-left: var(--sp-2); margin-left: var(--sp-1); }
    .tw-otro-per { display: inline-block; margin-left: var(--sp-2); padding: 0 var(--sp-1);
      font-size: var(--fs-xs); color: var(--text-muted); border: 1px solid var(--border-color);
      border-radius: var(--r-pill); white-space: nowrap; }
    .tw-orphan-tot { color: var(--text-muted); font-weight: 400; font-family: var(--font-mono); }
    /* [CB.120.1] Lo que escribió la Suite: una palabra, neutra; quién lo escribió no es bien ni mal. */
    .tw-suite { display: inline-block; margin-left: var(--sp-1); padding: 0 var(--sp-1); font-size: var(--fs-xs);
      color: var(--text-muted); border: 1px solid var(--border-color); border-radius: var(--r-pill); white-space: nowrap; }
    .tw-orphan-note { font-size: var(--fs-xs); margin: var(--sp-1) 0 0; }
    /* CB.50 — los tres motivos. El que hay que investigar lleva la barra de aviso; los otros
       dos son informativos y se leen en gris: el color marca la ACCIÓN, no la categoría. */
    .tw-grp { margin-top: var(--sp-3); border-left: 2px solid var(--border-color); padding-left: var(--sp-3); }
    .tw-grp.tw-grp-real { border-left-color: var(--warn-fg); }
    .tw-grp-head { display: flex; align-items: center; gap: var(--sp-2); width: 100%; background: none;
      border: none; padding: 2px 0; cursor: pointer; color: var(--text-main); font: inherit; text-align: left; }
    .tw-grp-head:hover .tw-grp-tit { text-decoration: underline; }
    .tw-grp-head:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .tw-grp-head i { font-size: var(--fs-xs); color: var(--text-faint); }
    .tw-grp-tit { font-size: var(--fs-sm); font-weight: 600; }
    .tw-grp-real .tw-grp-tit { color: var(--warn-soft-fg); }
    .tw-grp-n { font-size: var(--fs-xs); color: var(--text-muted); background: var(--hover-bg);
      border-radius: var(--r-pill); padding: 0 var(--sp-2); }
    .tw-grp-monto { margin-left: auto; font-size: var(--fs-xs); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .tw-grp-sub { font-size: var(--fs-xs); color: var(--text-muted); margin: 2px 0 var(--sp-2); line-height: 1.4; }
    .tw-dup { display: inline-block; min-width: 1.4rem; padding: 0 .35rem; border-radius: var(--r-pill); background: color-mix(in srgb, var(--warn-fg) 15%, transparent); color: var(--warn-soft-fg); font-weight: 700; }
    .tw-dayfilter { color: var(--text-muted); margin-left: .3rem; }
    .tw-daychip { appearance: none; border: 1px solid var(--border-color); background: var(--card-bg); border-radius: var(--r-pill); padding: 0 .5rem; font: inherit; font-size: .7rem; cursor: pointer; color: var(--text-muted); }
    .tw-daychip:hover { color: var(--text-main); }
    .bmv { margin: 0; }
    .bmv-row { display: grid; grid-template-columns: 11rem 1fr; gap: var(--sp-2); padding: var(--sp-2) 2px; border-bottom: 1px solid var(--border-color); }
    .bmv-row:last-child { border-bottom: none; }
    .bmv-row dt { color: var(--text-muted); font-size: var(--fs-xs); }
    .bmv-row dd { margin: 0; font-weight: 600; font-variant-numeric: tabular-nums; word-break: break-word; }

    /* Columna Diferencia: cifra + fuente en una línea, alineadas a la derecha como el resto
       de los números. El ancho fijo evita que la tabla salte al cambiar de periodo. */
    .tw-col-dif { min-width: 12rem; }
    .tw-dif { display: inline-flex; align-items: center; gap: var(--sp-2); justify-content: flex-end; }
    /* CB.32 — barra de cobertura/frescura */
    .tw-cov { border: 1px solid var(--border-color); border-radius: var(--r-md); border-left-width: 3px; border-left-color: var(--ok-fg); padding: var(--sp-3) var(--sp-4); margin-bottom: var(--sp-3); }
    .tw-cov.warn { border-left-color: var(--warn-fg); }
    .tw-cov-head { display: flex; align-items: center; gap: var(--sp-2); width: 100%; background: none; border: none;
      font: inherit; font-size: var(--fs-xs); font-weight: 700; text-transform: uppercase; letter-spacing: .04em;
      color: var(--text-muted); margin-bottom: var(--sp-2); padding: 0; cursor: pointer; text-align: left; }
    .tw-cov-head:hover { color: var(--text-main); }
    .tw-cov-head:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: var(--r-sm); }
    /* Colapsada no lleva margen bajo el encabezado: la card queda de una línea. */
    .tw-cov-shut .tw-cov-head { margin-bottom: 0; }
    .tw-cov-chev { margin-left: auto; font-size: .7rem; opacity: .6; }
    /* Qué mide la barra, en el encabezado: sin esto "cobertura %" se lee como completitud. */
    .tw-cov-sub { font-weight: 500; text-transform: none; letter-spacing: 0; color: var(--text-faint); }
    /* Resumen que reemplaza a las 3 barras cuando todo va al día. */
    .tw-cov-sum { font-weight: 500; text-transform: none; letter-spacing: 0; color: var(--text-faint); min-width: 0;
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .tw-cov.warn .tw-cov-sum { color: var(--warn-soft-fg); }
    .tw-cov-sources { display: grid; grid-template-columns: repeat(auto-fit, minmax(13rem, 1fr)); gap: var(--sp-3); }
    .tw-cov-src { display: flex; flex-direction: column; gap: 3px; }
    .tw-cov-lbl { font-size: var(--fs-xs); font-weight: 600; color: var(--text-main); display: flex; align-items: center; gap: var(--sp-2); }
    .tw-cov-bar { height: 5px; border-radius: var(--r-pill); background: var(--hover-bg); overflow: hidden; }
    .tw-cov-fill { height: 100%; background: var(--ok-fg); border-radius: var(--r-pill); }
    .tw-cov-src.stale .tw-cov-fill { background: var(--warn-fg); }
    .tw-cov-meta { font-size: var(--fs-micro); font-variant-numeric: tabular-nums; }
    .tw-cov-note { font-size: var(--fs-xs); margin: var(--sp-2) 0 0; }
    /* CB.33 — filas clicables (drill) */
    /* CB.30 — cheques en tránsito */
    .tw-chq-kpis { display: flex; gap: var(--sp-4); flex-wrap: wrap; padding: 0 var(--sp-3) var(--sp-2); }
    .tw-chq-kpi { display: flex; flex-direction: column; gap: 1px; }
    .tw-chq-v { font-size: var(--fs-lg); font-weight: 700; font-variant-numeric: tabular-nums; }
    .tw-chq-kpi.ok .tw-chq-v { color: var(--ok-soft-fg); }
    .tw-chq-l { font-size: var(--fs-xs); color: var(--text-muted); }
    .tw-chq-tbl th, .tw-chq-tbl td { padding: var(--sp-1) var(--sp-3); }
    /* CB.33 — dialog drill */
    /* CB.38 — el Δ que no cuadra es un botón: el número que evidencia algo lleva a su arreglo */
    .tw-dlink { font: inherit; font-variant-numeric: tabular-nums; color: inherit; background: none; border: none; padding: 0; cursor: pointer; display: inline-flex; align-items: center; gap: var(--sp-1); text-decoration: underline; text-decoration-style: dotted; text-underline-offset: 3px; }
    .tw-dlink i { font-size: .7rem; opacity: 0; transition: opacity 120ms ease; }
    .tw-dlink:hover i, .tw-dlink:focus-visible i { opacity: .8; }
    .tw-dlink:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: var(--r-sm); }
    /* Resalte de la cuenta a la que se llegó desde el panel.
       Va como anillo y no como fondo a propósito: el fondo tendría que ganarle al
       hover de PrimeNG (specificity alta) y eso pedía !important, además de dejar
       la fila sin respuesta al mouse mientras dura el resalte. */
    tr.tw-hl > td { box-shadow: inset 0 1px 0 var(--action), inset 0 -1px 0 var(--action); }
    tr.tw-hl > td:first-child { box-shadow: inset 3px 0 0 var(--action), inset 0 1px 0 var(--action), inset 0 -1px 0 var(--action); }
    tr.tw-hl > td:last-child { box-shadow: inset -1px 0 0 var(--action), inset 0 1px 0 var(--action), inset 0 -1px 0 var(--action); }
    /* Panel de explicación */
    .tw-exp { list-style: none; margin: 0; padding: 0; counter-reset: acct; }
    .tw-exp-acct { border: 1px solid var(--border-color); border-radius: var(--r-md); margin-bottom: var(--sp-2); overflow: hidden; }
    .tw-exp-head { display: flex; align-items: center; gap: var(--sp-3); padding: var(--sp-2) var(--sp-3); background: var(--surface-ground); flex-wrap: wrap; }
    .tw-exp-name { display: inline-flex; align-items: center; gap: var(--sp-2); min-width: 0; }
    .tw-exp-d { font-weight: 700; margin-left: auto; }
    .tw-exp-pct { font-size: var(--fs-xs); font-variant-numeric: tabular-nums; min-width: 3rem; text-align: right; }
    .tw-exp-go { font: inherit; font-size: var(--fs-xs); color: var(--text-muted); background: none; border: 1px solid var(--border-color); border-radius: var(--r-md); padding: 2px var(--sp-2); cursor: pointer; white-space: nowrap; }
    .tw-exp-go:hover { color: var(--action); border-color: var(--action); }
    .tw-exp-go:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
    .tw-exp-tbl td { padding: 3px var(--sp-3); font-size: var(--fs-xs); }
    .tw-exp-none { font-size: var(--fs-xs); padding: var(--sp-2) var(--sp-3); margin: 0; }
    .tw-exp-rest { font-size: var(--fs-xs); margin: var(--sp-2) 0 0; }
    .tw-exp-resid { display: flex; gap: var(--sp-2); align-items: flex-start; font-size: var(--fs-xs); color: var(--text-muted); background: color-mix(in srgb, var(--warn-fg) 10%, transparent); border-radius: var(--r-md); padding: var(--sp-2) var(--sp-3); margin: 0 0 var(--sp-3); }
    .tw-exp-resid i { color: var(--warn-fg); margin-top: 2px; flex: none; }
    .tw-exp-resid b { color: var(--text-main); }
    /* Pista de cheques: informativa, no alarma — por eso neutra y no ámbar como el residuo. */
    .tw-exp-hint { display: flex; gap: var(--sp-2); align-items: flex-start; font-size: var(--fs-xs);
      color: var(--text-muted); background: var(--surface-ground); border-radius: var(--r-md);
      padding: var(--sp-2) var(--sp-3); margin: 0 0 var(--sp-3); }
    .tw-exp-hint i { color: var(--text-faint); margin-top: 2px; flex: none; }
    .tw-exp-hint b { color: var(--text-main); }
    .tw-hint-go { margin-left: var(--sp-2); vertical-align: baseline; }
  `],
})
export class BancosThreeWayComponent {
  readonly data = input.required<ThreeWay | null>();
  readonly period = input<string>('');
  /**
   * `[CB.62.23]` A qué cuenta y a qué día del banco llegó quien viene de otra pantalla (hoy,
   * Comisiones). `null` = nadie apuntó a nada y el cuadre abre como siempre, en el control-total.
   */
  readonly foco = input<{ cuenta: string; dia: string } | null>(null);

  private readonly api = inject(BankService);
  private readonly destroyRef = inject(DestroyRef);

  // CB.30 — cheques en tránsito (se traen al cambiar el periodo).
  readonly cheques = signal<ChequesTransito | null>(null);
  // CB.33 — drill por cuenta a nivel movimiento.
  readonly drillOpen = signal(false);
  readonly drillLoading = signal(false);
  readonly drillErr = signal<string | null>(null);
  readonly drill = signal<ThreeWayDetail | null>(null);
  // CB.42 — modo del drill: 'movimientos' (1:1, actual) | 'dia' (conciliación por día, robusta al bulto-vs-partido).
  readonly drillMode = signal<'movimientos' | 'dia'>('movimientos');
  readonly daily = signal<ThreeWayDaily | null>(null);
  readonly dailyLoading = signal(false);
  private drillPeriod = '';
  private drillAcctLabel = '';
  private drillAcct = '';
  // CB.40 — detalle completo de UN movimiento (click en cualquier vía del drill).
  readonly movOpen = signal(false);
  readonly movLoading = signal(false);
  readonly movErr = signal<string | null>(null);
  readonly mov = signal<BankMovDetail | null>(null);
  openMov(source: BankMovSource, key: string | null): void {
    if (!key) return;
    this.mov.set(null); this.movErr.set(null); this.movOpen.set(true); this.movLoading.set(true);
    this.api.bankMovement(source, key).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => { this.mov.set(d); this.movLoading.set(false); },
      error: (e) => { this.movErr.set(e?.status === 404 ? 'No se encontró el detalle de este movimiento.' : 'No se pudo cargar el detalle.'); this.movLoading.set(false); },
    });
  }
  // CB.37 — filtros del detalle 3 vías.
  readonly dfDir = signal<'' | 'in' | 'out'>('');
  readonly dfEstado = signal<'' | 'casado' | 'descuadre'>('');
  /** [CB.120.1] Sólo lo que escribió la Suite, o sólo lo capturado a mano. */
  readonly dfQuien = signal<'' | QuienEscribioEnKepler>('');
  filtrarQuien(q: QuienEscribioEnKepler): void { this.dfQuien.set(this.dfQuien() === q ? '' : q); }
  /** [CB.120.1] Quién escribió el documento de Kepler y cuántos días después del banco, para el título del importe. */
  autoriaTxt(quien: QuienEscribioEnKepler | null | undefined, capturado: string | null | undefined, fechaBanco: unknown): string {
    if (!quien) return '';
    const dias = capturado ? Math.round((Date.parse(capturado.slice(0, 10)) - Date.parse(String(fechaBanco ?? '').slice(0, 10))) / 86400000) : NaN;
    const cuando = capturado ? ` el ${this.dmShort(capturado)}${Number.isFinite(dias) && dias > 0 ? ` (${dias} ${dias === 1 ? 'día' : 'días'} después del banco)` : ''}` : '';
    return ` · ${quien === 'suite' ? 'lo escribió la Suite' : 'capturado a mano'}${cuando}`;
  }
  readonly dfSearch = signal('');
  /** [CB.88] Lo que se teclea; dfSearch (lo que filtra) lo toma 200 ms después de la última tecla. */
  readonly dfSearchTxt = signal('');
  private buscarTimer: ReturnType<typeof setTimeout> | null = null;
  buscar(v: string): void {
    this.dfSearchTxt.set(v);
    if (this.buscarTimer) clearTimeout(this.buscarTimer);
    this.buscarTimer = setTimeout(() => { this.buscarTimer = null; this.dfSearch.set(v); }, 200);
  }
  private limpiarBusqueda(): void {
    if (this.buscarTimer) { clearTimeout(this.buscarTimer); this.buscarTimer = null; }
    this.dfSearchTxt.set(''); this.dfSearch.set('');
  }
  /** Columnas del Detalle 3 vías: etiqueta + campo por el que ordena. */
  readonly DRILL_COLS = [
    { field: 'fecha',            label: 'Fecha',     cls: '' },
    { field: 'dir',              label: 'Dir',       cls: 'ta-c' },
    { field: 'importe',          label: 'Banco',     cls: 'ta-r' },
    { field: 'kepler_importe',   label: 'Kepler',    cls: 'ta-r' },
    { field: 'contpaqi_importe', label: 'ContPAQi',  cls: 'ta-r' },
    { field: 'concepto',         label: 'Concepto',  cls: '' },
    { field: 'recon',            label: 'Estado',    cls: '' },
  ];
  /** Orden de lectura de los estados de conciliación (CB.41). */
  readonly RECON_KEYS = ['casado', 'traspaso', 'factoraje', 'fiscal', 'partido', 'sin_categoria', 'sin_match'] as const;
  /** Etiqueta honesta por estado de conciliación (CB.41). */
  reconLabel(r: string): string {
    return r === 'casado' ? 'Casado' : r === 'traspaso' ? 'Traspaso' : r === 'factoraje' ? 'Factoraje'
      : r === 'fiscal' ? 'En ContPAQi' : r === 'partido' ? 'Partido por venta'
        : r === 'sin_categoria' ? 'Sin categoría' : 'Revisar';
  }
  reconClass(r: string): string { return `tw-recon tw-recon--${r}`; }
  reconTitle(r: string): string {
    return r === 'casado' ? 'Casa 1:1 con un movimiento de la tesorería de Kepler.'
      : r === 'traspaso' ? 'Traspaso entre cuentas propias: el banco lo ve como depósito, Kepler lo asienta como traslado con su contraparte (no es un pago faltante).'
      : r === 'factoraje' ? 'Financiamiento (factoraje): no es un abono normal al 102.'
      : r === 'fiscal' ? 'No casó con la tesorería de Kepler, pero SÍ está en los libros fiscales de ContPAQi.'
      : r === 'partido' ? 'Venta de ruta/tienda: el banco la deposita en bulto, Kepler la asienta partida por venta. La cuenta cuadra en agregado (ver Δ agregado).'
      : r === 'sin_categoria' ? 'Sin categoría asignada — una regla de clasificación por concepto (Config → reglas) lo resolvería. No es un faltante de dinero, es dato por categorizar.'
      : 'Sin conciliar en ninguna fuente: excepción real a investigar.';
  }
  readonly drillSort = signal<SortState | null>(null);
  readonly sortIcon = sortIcon;
  readonly ariaSort = ariaSort;
  sortDrill(field: string): void { this.drillSort.set(toggleSort(this.drillSort(), field)); }

  readonly drillRows = computed(() => {
    const dd = this.drill(); if (!dd) return [];
    const dir = this.dfDir(), est = this.dfEstado(), q = this.dfSearch().trim().toLowerCase(), day = this.dfDay(), quien = this.dfQuien();
    const filtered = dd.excel.filter((e) => {
      if (dir && e.dir !== dir) return false;
      if (quien && e.kepler_escribio !== quien) return false;
      if (day && String(e.fecha || '').slice(0, 10) !== day) return false;
      if (est === 'casado' && !(e.kepler && e.contpaqi)) return false;
      // "Falta en alguna" ahora = excepciones REALES (sin_match), no los traspasos/ventas partidas.
      if (est === 'descuadre' && e.recon !== 'sin_match') return false;
      if (q && !`${e.concepto || ''} ${e.importe}`.toLowerCase().includes(q)) return false;
      return true;
    });
    // Sin orden elegido se respeta el del backend (cronológico).
    return sortRows(filtered, this.drillSort(), (r, f) => (r as unknown as Record<string, unknown>)[f]);
  });

  /** Los huérfanos ("En Kepler/ContPAQi, sin banco") respetan los MISMOS filtros que la tabla
   *  (dirección · día · búsqueda). Antes mostraban SIEMPRE todo → al filtrar por día engañaban. */
  private orphanFilter<T extends { fecha: any; dir: string; importe: number; concepto: string | null; escribio?: QuienEscribioEnKepler | null }>(rows: T[] | undefined): T[] {
    const dir = this.dfDir(), day = this.dfDay(), q = this.dfSearch().trim().toLowerCase(), quien = this.dfQuien();
    return (rows || []).filter((r) => {
      if (dir && r.dir !== dir) return false;
      // [CB.120.1] Una póliza de ContPAQi no tiene autor en Kepler: con el filtro puesto, no entra.
      if (quien && r.escribio !== quien) return false;
      if (day && String(r.fecha || '').slice(0, 10) !== day) return false;
      if (q && !`${r.concepto || ''} ${r.importe}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }
  readonly keplerOnlyRows = computed(() => this.orphanFilter(this.drill()?.kepler_only));

  /** CB.45 — cuántos de los «sólo Kepler» ya tienen su movimiento de banco en otro mes. */
  otroPeriodoN(rows: any[]): number { return (rows || []).filter((r) => r?.casado_otro_periodo).length; }

  /**
   * CB.50 — parte los «sólo Kepler» en las tres razones por las que un cobro no casa 1:1, que
   * NO son la misma cosa y pedían acciones distintas:
   *
   *   · sin_casar     → el importe SÍ existe en el banco y aun así no pareó. Es la excepción
   *                     real, va primero y abierta.
   *   · banco_agrupa  → no hay ningún depósito de ese importe: el banco recibió el dinero en
   *                     otro corte (una transferencia por varias ventas). El dinero está.
   *   · otro_periodo  → el banco lo tiene, en otro mes. Desfase de corte, ya explicado.
   *
   * Los dos últimos nacen colapsados: son informativos y en julio-2026 eran ~9 de cada 10
   * renglones. Enterrar la excepción real bajo lo ya explicado es cómo una bandeja se vuelve
   * invisible. `motivo` lo decide el backend, no esta pantalla: si lo resolviera acá, el drill,
   * el resumen y la tabla podrían discrepar.
   */
  readonly grupoAbierto = signal<Record<string, boolean>>({ sin_casar: true, despues_del_banco: false, banco_agrupa: false, otro_periodo: false });
  toggleGrupo(k: string): void {
    const cur = this.grupoAbierto();
    this.grupoAbierto.set({ ...cur, [k]: cur[k] === false });
  }
  grupoTotal(rows: { importe: number }[]): number { return rows.reduce((s, r) => s + (Number(r.importe) || 0), 0); }
  readonly keplerOnlyGrupos = computed(() => {
    const rows = this.keplerOnlyRows();
    // `motivo` puede faltar si el backend todavía no está desplegado: se deriva de lo que sí
    // hay, en vez de dejar el renglón fuera de los tres grupos y perderlo de la pantalla.
    const motivoDe = (r: any): string => r?.motivo
      ?? (r?.casado_otro_periodo ? 'otro_periodo' : (r?.sin_importe_en_banco ? 'banco_agrupa' : 'sin_casar'));
    const def = [
      { key: 'sin_casar', titulo: 'Sin explicar — revisar',
        explica: 'El importe existe en el banco de esta cuenta y aun así no pareó. Son los únicos que hay que investigar.' },
      // [CB.82] Va antes que «agrupó» porque su causa es más simple: el banco no ha cargado ese día.
      { key: 'despues_del_banco', titulo: 'Posterior al último día del banco',
        explica: 'Kepler lo registró después del último día que trae el estado de cuenta de esta cuenta. No es un faltante: el banco todavía no carga esos días, y queda fuera del cuadre.' },
      { key: 'banco_agrupa', titulo: 'El banco lo agrupó',
        explica: 'No hay ningún depósito por ese importe: el banco recibió el dinero junto con otras ventas, en un solo movimiento. El dinero está, se parte distinto.' },
      { key: 'otro_periodo', titulo: 'Cobrado en otro mes',
        explica: 'El banco SÍ lo tiene, en otro periodo — se cobró antes o después de que Kepler lo capturara. No son faltantes: es desfase de corte.' },
    ];
    const grupos = def.map((d) => ({ ...d, rows: rows.filter((r: any) => motivoDe(r) === d.key) }));
    return { grupos, total: rows.length, totalMonto: this.grupoTotal(rows) };
  });
  /** [CB.82] ContPAQi sin banco DENTRO de la ventana: los únicos que son «sin banco» de verdad. */
  readonly contpaqiOnlyRows = computed(() => this.orphanFilter(this.drill()?.contpaqi_only).filter((c) => !c.sin_banco_cargado));
  /** [CB.85] Las pólizas sin pareja en el banco cargado (el banco no cubre el mes): aparte, y se pueden abrir. */
  readonly contpaqiDespues = computed(() => this.orphanFilter(this.drill()?.contpaqi_only).filter((c) => !!c.sin_banco_cargado));
  readonly contpaqiDespuesAbierto = signal(false);

  constructor() {
    this.destroyRef.onDestroy(() => { if (this.buscarTimer) clearTimeout(this.buscarTimer); });
    effect(() => {
      const d = this.data();
      this.cheques.set(null);
      this.chequesTodos.set(false);
      this.covToggled.set(null);   // periodo nuevo → la cobertura vuelve a decidir sola
      if (d?.period) {
        this.api.chequesTransito(d.period).pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe({ next: (c) => this.cheques.set(c), error: () => this.cheques.set(null) });
      }
    });

    /**
     * `[CB.62.23]` **Alguien llegó apuntando a una cuenta y un día** (desde Comisiones, Edgar
     * 2026-12-03). Se abre su detalle y se filtra a ese día, que es lo que el enlace prometió.
     * ⛔ Espera a que el periodo esté cargado: pedirlo antes abriría el drill de la cuenta
     * equivocada —la del periodo anterior— sin decirlo. Y sólo actúa una vez por foco: si no,
     * cada recarga del periodo volvería a abrir la ventana encima de lo que la persona esté viendo.
     */
    effect(() => {
      const f = this.foco(), d = this.data();
      if (!f || !d) return;
      const marca = `${d.period}|${f.cuenta}|${f.dia}`;
      if (this.ultimoFoco === marca) return;
      const acct = d.por_cuenta.find((a) => a.account_label === f.cuenta);
      if (!acct) return;   // la cuenta no está en este periodo: no se finge que se llegó
      this.ultimoFoco = marca;
      this.goToAccount(f.cuenta);
      // goToAccount abre el drill dentro de un timeout de 60 ms; el filtro del día va después.
      setTimeout(() => this.focusDay(f.dia), 120);
    });
  }

  /** La última cuenta+día ya atendidos: un foco se cumple UNA vez, no en cada recarga. */
  private ultimoFoco = '';

  // ── CB.38 — Qué explica un descuadre del control-total ────────────────────
  /** Cuántas cuentas se detallan. Más de seis deja de ser una explicación. */
  private readonly EXP_TOP = 6;

  readonly PAIR_META = PAIR_META;
  readonly expOpen = signal(false);
  readonly expLoading = signal(false);
  readonly expCtx = signal<{ row: TwRow; pair: TwPair; rowLabel: string; a: string; b: string; hint: string; delta: number } | null>(null);
  /** Reparto por cuenta: exacto, suma el Δ del control-total. */
  readonly expAccounts = signal<ExplainAccount[]>([]);
  /** Movimientos por cuenta; llegan después, en paralelo. */
  readonly expMovs = signal<Record<string, ExplainMovement[]>>({});
  /** Cuentas con aporte que quedaron fuera del top. */
  readonly expRest = signal(0);
  /** Qué parte de la diferencia BRUTA cubren las cuentas mostradas. */
  readonly expShownPct = signal(0);
  /**
   * Δ del control-total menos la suma de TODAS las cuentas.
   *
   * Debería ser cero: el total y el desglose salen del mismo periodo. Pero el
   * total de Kepler suma todas sus cuentas mientras `por_cuenta` sale del cruce
   * Workbook↔ContPAQi, así que una cuenta que exista en Kepler y no en nuestro
   * catálogo entraría al total sin caer en ninguna fila. No pude descartarlo con
   * datos (el feed de Kepler está vacío en local), así que en vez de confiar se
   * calcula y se muestra cuando aparece: el panel no puede afirmar de más.
   */
  readonly expResidual = signal(0);
  /** Cuenta a resaltar en "Por cuenta" al volver del panel. */
  readonly hlAcct = signal<string | null>(null);

  /**
   * Cheques en tránsito, sólo cuando son pertinentes al descuadre que se está mirando: el par
   * Workbook↔Kepler en egresos. En cualquier otro par no explican nada y ofrecerlos sería ruido.
   */
  readonly chequesHint = computed(() => {
    const c = this.expCtx(), ch = this.cheques();
    if (!c || c.pair !== 'wk' || c.row !== 'egresos') return null;
    if (!ch || !ch.total.en_transito_n) return null;
    return { n: ch.total.en_transito_n, monto: ch.total.en_transito_monto };
  });

  /** Del panel al bloque de cheques: cierra y lo trae a la vista. */
  goToCheques(): void {
    this.expOpen.set(false);
    // [CB.88] El foco acompaña a la vista: si no, quien usa teclado se queda en el diálogo cerrado.
    setTimeout(() => {
      document.getElementById('tw-cheques')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      document.getElementById('tw-cheques-tit')?.focus({ preventScroll: true });
    }, 60);
  }

  readonly expTitle = computed(() => {
    const c = this.expCtx();
    return c ? `Qué explica el descuadre — ${c.rowLabel} · ${c.a} vs ${c.b}` : 'Descuadre';
  });

  /** Abre el panel para un Δ del control-total. */
  explain(d: ThreeWay, row: ThreeWayRow, pair: TwPair): void {
    const key: TwRow = row.label.toLowerCase().startsWith('ing') ? 'ingresos' : 'egresos';
    const meta = PAIR_META[pair];
    const all = explainAccounts(d, key, pair);
    const top = all.slice(0, this.EXP_TOP);
    const totalAbs = all.reduce((s2, a) => s2 + Math.abs(a.delta), 0) || 1;
    const shown = top.reduce((s2, a) => s2 + Math.abs(a.delta), 0);
    const suma = all.reduce((s2, a) => s2 + a.delta, 0);
    this.expResidual.set(Math.round((totalDelta(row, pair) - suma) * 100) / 100);

    this.expCtx.set({ row: key, pair, rowLabel: row.label, a: meta.a, b: meta.b, hint: meta.hint, delta: totalDelta(row, pair) });
    this.expAccounts.set(top);
    this.expRest.set(all.length - top.length);
    this.expShownPct.set(Math.round((shown / totalAbs) * 100));
    this.expMovs.set({});
    this.expOpen.set(true);
    this.loadExpMovs(d.period, key, pair, top);
  }

  /**
   * Trae el detalle de cada cuenta en paralelo. Una cuenta que falle no tumba al
   * resto: queda sin lista y el reparto —que es lo que explica el número— sigue
   * en pie.
   */
  private loadExpMovs(period: string, row: TwRow, pair: TwPair, accts: ExplainAccount[]): void {
    if (!accts.length) return;
    this.expLoading.set(true);
    forkJoin(
      accts.map((a) =>
        this.api.threeWayDetail(period, a.account_label).pipe(catchError(() => of(null))),
      ),
    )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((res) => {
        const map: Record<string, ExplainMovement[]> = {};
        res.forEach((dd, i) => {
          if (dd) map[accts[i].account_label] = explainMovements(dd as ThreeWayDetail, row, pair);
        });
        this.expMovs.set(map);
        this.expLoading.set(false);
      });
  }

  /**
   * Del panel a la cuenta: cierra, resalta la fila en "Por cuenta", la trae a la
   * vista y abre su detalle a nivel movimiento. El resalte se apaga solo — dejarlo
   * fijo confundiría con un filtro puesto.
   */
  goToAccount(accountLabel: string): void {
    const d = this.data();
    const acct = d?.por_cuenta.find((a) => a.account_label === accountLabel);
    this.expOpen.set(false);
    this.hlAcct.set(accountLabel);
    setTimeout(() => {
      document.querySelector(`[data-acct="${CSS.escape(accountLabel)}"]`)
        ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      if (d && acct) this.openDrill(d.period, acct);
    }, 60);
    setTimeout(() => this.hlAcct.set(null), 4000);
  }

  /** [CB.86] Cuántos cheques en tránsito se ven antes de pedir el resto (vienen de mayor a menor importe). */
  readonly CHEQUES_VISIBLES = 50;
  readonly chequesTodos = signal(false);
  transito(ch: ChequesTransito) {
    const t = ch.cheques.filter((q) => !q.cobrado);
    return this.chequesTodos() ? t : t.slice(0, this.CHEQUES_VISIBLES);
  }

  // -- Export ---------------------------------------------------------------
  // Se exporta LO QUE SE VE: `drillRows()` ya trae filtros + orden aplicados.
  // Los importes van como numero con formato de moneda, no como texto: en Excel
  // se suman. El subtitulo deja escrito que filtros estaban puestos, para que la
  // hoja no mienta cuando alguien la abra fuera de contexto.
  readonly exporting = signal(false);

  private filterNote(dd: ThreeWayDetail): string {
    const f: string[] = [];
    if (this.dfDir()) f.push(this.dfDir() === 'in' ? 'solo depositos' : 'solo retiros');
    if (this.dfEstado()) f.push(this.dfEstado() === 'casado' ? 'solo los que estan en las 3' : 'solo los que faltan en alguna');
    if (this.dfQuien()) f.push(this.dfQuien() === 'suite' ? 'solo lo escrito por la Suite' : 'solo lo capturado a mano');
    if (this.dfSearch().trim()) f.push('busqueda "' + this.dfSearch().trim() + '"');
    const so = this.drillSort();
    if (so) f.push('orden ' + so.field + ' ' + (so.dir === 'asc' ? 'ascendente' : 'descendente'));
    const base = this.drillAcct + ' - ' + dd.period + ' - ' + this.drillRows().length + ' de ' + dd.excel.length + ' movimientos';
    return f.length ? base + ' - filtros: ' + f.join(', ') : base;
  }

  async exportDrill(dd: ThreeWayDetail): Promise<void> {
    this.exporting.set(true);
    try {
      const sheets: XlsxSheet<any>[] = [{
        name: 'Detalle 3 vias',
        subtitle: this.filterNote(dd),
        rows: this.drillRows(),
        cols: [
          { header: 'Fecha', get: (r: any) => r.fecha, type: 'date', width: 12 },
          { header: 'Direccion', get: (r: any) => (r.dir === 'in' ? 'Deposito' : 'Retiro'), width: 11 },
          { header: 'Banco', get: (r: any) => r.importe, type: 'money', total: true },
          { header: 'Kepler', get: (r: any) => r.kepler_importe, type: 'money', total: true },
          { header: 'Doc Kepler', get: (r: any) => r.kepler_doc, width: 16 },
          { header: 'Lo escribio', get: (r: any) => escribioTxt(r.kepler_escribio), width: 11 },
          { header: 'Capturado en Kepler', get: (r: any) => r.kepler_capturado, type: 'date', width: 12 },
          { header: 'ContPAQi', get: (r: any) => r.contpaqi_importe, type: 'money', total: true },
          { header: 'Poliza ContPAQi', get: (r: any) => r.contpaqi_poliza, width: 16 },
          { header: 'Concepto', get: (r: any) => r.concepto, width: 46 },
        ],
      }];
      // [CB.87] Las hojas de abajo llevan la MISMA población y los mismos filtros que la pantalla: antes
      // iban sin filtrar y la de ContPAQi mezclaba las pólizas sin banco con las que sólo esperan a que
      // el banco se cargue, que la pantalla separa.
      const kOnly = this.keplerOnlyRows();
      if (kOnly.length) {
        sheets.push({
          name: 'En Kepler sin banco', subtitle: this.filterNote(dd), rows: kOnly,
          cols: [
            { header: 'Fecha', get: (r: any) => r.fecha, type: 'date', width: 12 },
            { header: 'Doc', get: (r: any) => r.doc, width: 16 },
            { header: 'Importe', get: (r: any) => r.importe, type: 'money', total: true },
            { header: 'Metodo', get: (r: any) => r.metodo, width: 14 },
            { header: 'Lo escribio', get: (r: any) => escribioTxt(r.escribio), width: 11 },
            { header: 'Concepto', get: (r: any) => r.concepto, width: 46 },
          ],
        });
      }
      const colsCpq = [
        { header: 'Fecha', get: (r: any) => r.fecha, type: 'date' as const, width: 12 },
        { header: 'Poliza', get: (r: any) => r.poliza, width: 16 },
        { header: 'Importe', get: (r: any) => r.importe, type: 'money' as const, total: true },
        { header: 'Concepto', get: (r: any) => r.concepto, width: 46 },
      ];
      const cSin = this.contpaqiOnlyRows(), cEspera = this.contpaqiDespues();
      if (cSin.length) sheets.push({ name: 'En ContPAQi sin banco', subtitle: this.filterNote(dd), rows: cSin, cols: colsCpq });
      if (cEspera.length) {
        sheets.push({
          name: 'ContPAQi sin pareja aun',
          subtitle: 'El banco de esta cuenta todavia no cubre el mes: su pareja puede llegar despues. Fuera del cuadre. ' + this.filterNote(dd),
          rows: cEspera, cols: colsCpq,
        });
      }
      await exportXlsx('Detalle 3 vias ' + this.drillAcct + ' ' + dd.period, sheets);
    } finally { this.exporting.set(false); }
  }

  async exportCuadre(d: ThreeWay): Promise<void> {
    this.exporting.set(true);
    try {
      await exportXlsx('Cuadre 3 vias ' + d.period, [
        {
          name: 'Control-total', subtitle: d.period + ' - tolerancia +/-' + d.tolerance,
          rows: this.rows(d),
          cols: [
            { header: '', get: (r: any) => r.label, width: 18 },
            { header: 'Banco', get: (r: any) => r.workbook, type: 'money', total: true },
            { header: 'Kepler (tesoreria)', get: (r: any) => r.kepler, type: 'money', total: true },
            { header: 'ContPAQi', get: (r: any) => r.contpaqi, type: 'money', total: true },
            { header: 'Banco - Kepler', get: (r: any) => r.delta_wk, type: 'money', total: true },
            { header: 'Banco - ContPAQi', get: (r: any) => r.delta_wc, type: 'money', total: true },
            { header: 'Kepler - ContPAQi', get: (r: any) => r.delta_kc, type: 'money', total: true },
          ],
        },
        {
          name: 'Por cuenta', rows: d.por_cuenta,
          cols: [
            { header: 'Banco', get: (r: any) => r.bank, width: 20 },
            { header: 'Cuenta', get: (r: any) => r.account_label, width: 16 },
            { header: 'Dep. Banco', get: (r: any) => r.wb_in, type: 'money', total: true },
            { header: 'Dep. Kepler', get: (r: any) => (r.kep_has ? r.kep_in : null), type: 'money', total: true },
            { header: 'Dep. ContPAQi', get: (r: any) => r.cp_in, type: 'money', total: true },
            { header: 'Ret. Banco', get: (r: any) => r.wb_out, type: 'money', total: true },
            { header: 'Ret. Kepler', get: (r: any) => (r.kep_has ? r.kep_out : null), type: 'money', total: true },
            { header: 'Ret. ContPAQi', get: (r: any) => r.cp_out, type: 'money', total: true },
            { header: 'Diferencia', get: (r: any) => (r.comparable && !r.cuadra ? r.worst_delta : null), type: 'money', total: true },
            { header: 'Diferencia vs', get: (r: any) => (r.comparable && !r.cuadra ? (r.worst_src === 'K' ? 'Kepler' : 'ContPAQi') : ''), width: 14 },
            { header: 'Enlazada a ContPAQi', get: (r: any) => (r.linked ? 'Si' : 'No'), width: 18 },
          ],
        },
      ]);
    } finally { this.exporting.set(false); }
  }

  drillTitle(): string { return this.drillAcct ? `Detalle 3 vías — ${this.drillAcct}` : 'Detalle'; }
  openDrill(period: string, r: ThreeWayAccount): void {
    this.drillAcct = `${r.bank} ${r.account_label}`;
    this.drillPeriod = period; this.drillAcctLabel = r.account_label;
    this.drillMode.set('movimientos'); this.daily.set(null);
    this.dfDir.set(''); this.dfEstado.set(''); this.dfQuien.set(''); this.limpiarBusqueda(); this.drillSort.set(null);
    this.drill.set(null); this.drillErr.set(null); this.drillOpen.set(true); this.drillLoading.set(true);
    this.api.threeWayDetail(period, r.account_label).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (dd) => { this.drill.set(dd); this.drillLoading.set(false); },
      error: () => { this.drillErr.set('No se pudo cargar el detalle de la cuenta.'); this.drillLoading.set(false); },
    });
  }

  /** Cambia entre 'movimientos' (1:1) y 'dia' (por día). La vista por día se carga la 1ª vez. */
  setDrillMode(m: 'movimientos' | 'dia'): void {
    if (this.drillMode() === m) return;
    this.drillMode.set(m);
    if (m === 'dia' && !this.daily() && !this.dailyLoading() && this.drillAcctLabel) {
      this.dailyLoading.set(true);
      this.api.threeWayDaily(this.drillPeriod, this.drillAcctLabel).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (d) => { this.daily.set(d); this.dailyLoading.set(false); },
        error: () => { this.dailyLoading.set(false); },
      });
    }
  }
  /** Clic en un día → filtra la tabla de Movimientos a ese día (vuelve a 'movimientos'). */
  focusDay(dia: string): void { this.drillMode.set('movimientos'); this.limpiarBusqueda(); this.dfDir.set(''); this.dfEstado.set(''); this.dfQuien.set(''); this.dfDay.set(dia); }
  readonly dfDay = signal<string>('');

  /**
   * Tolerancia de cuadre: la manda el servidor. El encabezado imprimía `d.tolerance` mientras
   * las celdas semaforeaban con el 1000 hardcodeado de `cuadra()`; el día que el backend mueva
   * TOL, la pantalla decía "±$X" y pintaba con otro número. El fallback es el mismo valor.
   */
  tol(): number { return this.data()?.tolerance ?? 1000; }
  cuad(delta: number): boolean { return Math.abs(delta) < this.tol(); }
  money = money;
  dmShort = dmShort;
  /** Suma de importes de una lista de huérfanos (para el subtotal del encabezado, ya filtrado). */
  orphanTotal(rows: { importe: number }[]): number { return rows.reduce((s, r) => s + (Number(r.importe) || 0), 0); }

  rows(d: ThreeWay): ThreeWayRow[] { return [d.total.ingresos, d.total.egresos]; }

  /**
   * [CB.82] La ventana, sólo si hubo recorte. `hasta` es el día común (una sola carga); si las cuentas
   * recortadas tienen días distintos se dice cuántas y cuál es la más atrasada.
   */
  ventanaDe(d: ThreeWay) {
    const v = d.ventana;
    const n = v ? Object.keys(v.cortes || {}).length : 0;
    // [CB.85] Cuántas cuentas toman la descarga y cuántas el libro (de las que tienen movimientos este mes).
    const conDatos = d.por_cuenta.filter((r) => r.wb_in || r.wb_out || r.cp_in || r.cp_out || r.kep_in || r.kep_out);
    const nDescarga = conDatos.filter((r) => r.banco_fuente === 'descarga').length;
    const nLibro = nDescarga ? conDatos.length - nDescarga : 0;
    const nLibroMotivo = nDescarga ? conDatos.filter((r) => r.banco_fuente !== 'descarga' && r.banco_motivo).length : 0;
    if (!v || (!n && !nDescarga && !v.fuera)) return null;
    return { desde: v.desde, hasta: v.hasta, corte_min: v.corte_min, dias_atras: v.dias_atras, fuera: v.fuera, dia_parcial: !!v.dia_parcial, n,
      nDescarga, nLibro, nLibroMotivo, mesCerrado: !!v.mes_cerrado,
      // [CB.89] «Se compara del … al …» sólo si TODAS las cuentas con datos quedaron cortadas. El servidor da
      // `hasta` cuando las cortadas comparten fecha, aunque sea una sola: en nov-2026 una cuenta cortada al 10/11
      // hacía decir «el banco llega hasta el 10/11» mientras la cobertura decía «al 19/11».
      todas: n > 0 && conDatos.every((r) => !!v.cortes?.[r.account_label]) };
  }

  /**
   * [CB.85] La fuente del «Banco» de la fila, sólo cuando es la EXCEPCIÓN del periodo (la minoritaria): marcar las 18
   * filas con lo mismo no le dice nada a nadie. El porqué viaja en texto (title + sr-only), no sólo en el tono.
   */
  fuenteExcepcion(d: ThreeWay, r: ThreeWayAccount): { txt: string; porque: string } | null {
    if (!r.banco_fuente) return null;
    const conFuente = d.por_cuenta.filter((x) => x.banco_fuente);
    const nDesc = conFuente.filter((x) => x.banco_fuente === 'descarga').length;
    if (!nDesc) return null;
    const mayoriaDescarga = nDesc * 2 >= conFuente.length;
    if (mayoriaDescarga && r.banco_fuente === 'libro') {
      return { txt: 'libro', porque: r.banco_motivo
        ? `El banco de esta cuenta sale del libro de Tesorería: ${r.banco_motivo}.`
        : 'El banco de esta cuenta sale del libro de Tesorería: no hay descarga del banco este mes.' };
    }
    if (!mayoriaDescarga && r.banco_fuente === 'descarga') {
      return { txt: 'descarga', porque: `El banco de esta cuenta sale de la descarga del banco${r.banco_desde ? ' desde el ' + dmShort(r.banco_desde) : ''}.` };
    }
    return null;
  }

  /** El rango del título de los totales: «del 01/11 al 10/11» si hubo un corte común; si no, el periodo. */
  rangoTxt(d: ThreeWay): string {
    const v = this.ventanaDe(d);
    if (v?.hasta && v.todas) return `del ${dmShort(v.desde)} al ${dmShort(v.hasta)}`;
    if (v?.n) return `en ${d.period}; ${v.n === 1 ? 'una cuenta' : v.n + ' cuentas'} sólo hasta el último día de su banco`;
    return `en ${d.period}`;
  }

  /**
   * [CB.82] Por qué una cuenta queda «sin comparar», en sus palabras. Antes un solo texto decía «no está
   * enlazada ni tiene estado de cuenta» para todas, y SANTANDER 1621 (nov-2026) sí estaba enlazada y sí
   * tenía estado: lo que faltaba eran movimientos en ContPAQi.
   */
  sinCompararMotivo(r: ThreeWayAccount): string {
    const banco = (Number(r.wb_in) || 0) !== 0 || (Number(r.wb_out) || 0) !== 0;
    if (!r.linked) return banco
      ? 'La cuenta no está enlazada a una cuenta de ContPAQi: no hay libro contra el cual comparar el banco.'
      : 'La cuenta no está enlazada a ContPAQi y no tiene estado de cuenta en el periodo.';
    return banco
      ? 'ContPAQi no tiene movimientos de esta cuenta en el periodo: no hay contra qué comparar el banco.'
      : 'Ni el banco ni ContPAQi tienen movimientos de esta cuenta en el periodo.';
  }

  verdict(d: ThreeWay): string {
    if (d.cuadra) return `Las 3 fuentes cuadran en ${d.period} (dentro de ±${money(d.tolerance)}).`;
    // CP.8.89 — Si a ContPAQi le falta captura, la diferencia no se puede llamar descuadre todavía.
    const c = d.coverage.contpaqi;
    if (this.capturaPendiente(d) && c.sin_poliza) {
      return `Captura pendiente en ContPAQi: ${money(c.sin_poliza.monto)} del banco todavía sin póliza.`;
    }
    const gaps: string[] = [];
    const i = d.total.ingresos, e = d.total.egresos;
    if (!i.cuadra) gaps.push(`ingresos (mayor Δ ${money(this.maxDelta(i))})`);
    if (!e.cuadra) gaps.push(`egresos (mayor Δ ${money(this.maxDelta(e))})`);
    return `Descuadre en ${gaps.join(' y ')}. Revisa el detalle por cuenta abajo.`;
  }
  private maxDelta(r: ThreeWayRow): number {
    return Math.max(Math.abs(r.delta_wk), Math.abs(r.delta_wc), Math.abs(r.delta_kc));
  }

  // CB.32 — cobertura por fuente (para la barra de frescura).
  covSources(d: ThreeWay) {
    const c = d.coverage;
    return [
      { key: 'wb', label: 'Banco', ...c.workbook, cortes: Object.keys(d.ventana?.cortes || {}).length },
      { key: 'kep', label: 'Kepler (tesorería)', ...c.kepler },
      { key: 'cpq', label: 'ContPAQi (libros)', ...c.contpaqi },
    ];
  }

  /**
   * Estado abierto/cerrado del bloque de cobertura. `null` = como venga el periodo: cerrado
   * si las 3 fuentes van al día, abierto si alguna está atrasada. Un clic fija la decisión
   * hasta que cambie el periodo (el effect del constructor lo devuelve a `null`).
   */
  readonly covToggled = signal<boolean | null>(null);
  covOpen(d: ThreeWay): boolean { return this.covToggled() ?? this.anyStale(d); }

  /** Lo que reemplaza a las 3 barras cuando el bloque está cerrado. */
  covSummary(d: ThreeWay): string {
    const mal = this.covSources(d)
      .filter((s) => s.sin_datos || s.stale)
      .map((s) => `${s.label.split(' ')[0]} ${s.sin_datos ? 'sin datos' : this.covTag(s)}`);
    if (mal.length) return mal.join(' · ');
    const wb = d.coverage.workbook;
    return `las 3 fuentes al día${wb.last ? ` (al ${dmShort(wb.last)})` : ''}`;
  }

  /** CP.8.89 — ¿A ContPAQi le falta capturar dinero del banco? (se mide en pesos con póliza, no en días). */
  capturaPendiente(d: ThreeWay): boolean {
    const c = d.coverage.contpaqi;
    return c.casado_pct != null && c.stale;
  }

  /** La etiqueta corta del atraso de una fuente. */
  covTag(s: ThreeWaySource & { cortes?: number }): string {
    // [CB.89] El banco puede ir «atrasado» porque UNAS cuentas se cortaron, con la más adelantada al día:
    // la etiqueta decía «0 días atrás» en ámbar. Dice cuántas cuentas.
    if (s.cortes && s.days_target - s.days_covered <= 0) return `${s.cortes} ${s.cortes === 1 ? 'cuenta atrasada' : 'cuentas atrasadas'}`;
    if (s.casado_pct != null) return `${this.pctTxt(s.casado_pct)} % con póliza`;
    return `${s.days_target - s.days_covered} días atrás`;
  }

  /** La línea bajo la barra: en días (banco, Kepler) o en dinero con póliza (ContPAQi). */
  covMeta(s: ThreeWaySource): string {
    const al = s.last ? ` · al ${dmShort(s.last)}` : '';
    if (s.casado_pct == null) return `día ${s.days_covered} de ${s.days_target} · ${s.movs} movs${al}`;
    const falta = s.sin_poliza && s.sin_poliza.monto > 0
      ? ` · faltan ${money(s.sin_poliza.monto)} en ${s.sin_poliza.movs.toLocaleString('es-MX')} movs del banco` : '';
    return `${this.pctTxt(s.casado_pct)} % del banco con póliza${falta}${al}`;
  }

  /** Lectura en llano de la barra — también es su etiqueta accesible: sola no dice nada. */
  covAria(s: ThreeWaySource & { label: string }): string {
    if (s.sin_datos) return `${s.label}: sin movimientos capturados en el periodo.`;
    if (s.casado_pct != null) {
      const base = `${s.label}: el ${this.pctTxt(s.casado_pct)} % del dinero del banco ya tiene póliza (${s.movs} movimientos de ContPAQi)`;
      return s.sin_poliza && s.sin_poliza.monto > 0
        ? `${base}; faltan ${money(s.sin_poliza.monto)} en ${s.sin_poliza.movs.toLocaleString('es-MX')} movimientos del banco.`
        : `${base}; todo el banco tiene póliza.`;
    }
    const falta = s.days_target - s.days_covered;
    const cortes = (s as { cortes?: number }).cortes;
    const base = `${s.label}: capturado hasta el día ${s.days_covered} de ${s.days_target} esperados (${s.movs} movimientos)`;
    if (cortes && falta <= 0) return `${base}; ${cortes === 1 ? 'una cuenta va atrasada' : cortes + ' cuentas van atrasadas'} y se compara sólo hasta el último día de su banco.`;
    return falta > 0 ? `${base}; van ${falta} días sin captura.` : `${base}; al día.`;
  }

  private pctTxt(v: number): string {
    return v.toLocaleString('es-MX', { maximumFractionDigits: 1 });
  }
  anyStale(d: ThreeWay): boolean {
    const c = d.coverage;
    return !!(c.kepler.stale || c.contpaqi.stale || c.kepler.sin_datos || c.contpaqi.sin_datos);
  }
}
