import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DOCUMENT, Location } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { TableModule } from 'primeng/table';
import type { BandejaDeAbonosHttp, PrestamoEnCobroHttp, ResultadoDeAbonosHttp } from '@megadulces/contracts';
import { tap } from 'rxjs';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { MetricStripComponent } from '../../../shared/components/metric-strip/metric-strip.component';
import { Permission } from '../../../core/constants/permissions';
import { PermissionsService } from '../../../core/services/permissions.service';
import { diaMesHoraMx } from '../../../core/utils/mx-date';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { CajaDeAhorroService } from '../caja-de-ahorro.service';
import { pesos } from '../caja-de-ahorro-formato';
import { fechaLarga } from '../caja-de-ahorro-reglas-formato';
import {
  cifrasDeAbonos, cobroEnPalabras, hastaDondeLlegaElRecibo, semanaEnPalabras, semanaMas, sumaDe, sumaDeDescuentos, type TonoDelCobro,
} from '../caja-de-ahorro-abonos-formato';

/** Las filas: el préstamo y lo que la tabla ordena, ya calculado (ordenar el texto de un importe no sirve). */
interface FilaEnCobro {
  folio: string; p: PrestamoEnCobroHttp; nombre: string; total: number; cobrado: number; falta: number;
  cobro: { texto: string; tono: TonoDelCobro; puedeSaldar: boolean };
}
interface FilaSaldada { folio: string; p: PrestamoEnCobroHttp; nombre: string; total: number; saldadoEl: string }

/**
 * `[CAH.1.4d]` **Cobro de préstamos** de la caja de ahorro.
 *
 * Tipo de pantalla: **`bandeja`** (`docs/TIPOS_DE_PANTALLA.md`). La pregunta que cierra, en una
 * oración: **«¿en qué va el cobro de cada préstamo?»** — lo que Nóminas captura esta semana y dar por
 * saldado lo que el recibo ya cubrió son las dos caras del mismo acto, cobrar.
 *
 * ── Las cinco preguntas (skill `diseno` §0b), contestadas ANTES de la plantilla ──────────────
 *
 * 1. **Ve, en orden:** cuántos abonos se capturan la semana y por cuánto, cuántos préstamos ya se pueden
 *    dar por saldados y cuántos van atrasados (y cuánto); hasta qué semana llega el recibo; luego los
 *    préstamos que se cobran, los que se pueden saldar primero, luego los atrasados, con «Dar por saldado»
 *    en la fila; luego los abonos de la semana para Nóminas, con flechas a la semana anterior y siguiente;
 *    al final lo saldado del último mes.
 * 2. **No ve:** la firma del aval, la cuenta de nómina, el interés por semana, la tasa; los préstamos por
 *    autorizar o por entregar (tienen su bandeja).
 * 3. **Alcance:** cada préstamo abre su cobro semana por semana (lo que esperaba el calendario contra lo
 *    que cobró el recibo, y lo descontado antes del primer abono, que no es de él). Las tablas se ordenan
 *    por nombre e importes y suman sus importes. «Dar por saldado» pide confirmación (no se deshace).
 *    La semana va en la dirección. Celular: las tablas se apilan.
 * 4. **Ligas:** viene de «Entregar préstamos» (el folio en la fila); el abono sale del recibo de nómina
 *    de ContPAQi (concepto 057), que también alimenta la semana de ahorro.
 * 5. **Le toca:** sí, a quien cobra con `HR_CAJA_AHORRO_PRESTAMO_COBRAR`. Sin la llave, la pantalla
 *    lo dice y no lee nada.
 *
 * ⛔ El servidor vuelve a medir el recibo al saldar y la base exige la semana con que se saldó.
 * ⚠️ Saldar antes de tiempo en efectivo y cobrar un atraso los decide Dirección: la pantalla lo dice.
 */
@Component({
  selector: 'app-rh-caja-de-ahorro-prestamo-abonos',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, ButtonModule, DialogModule, TableModule, LoadStateComponent, FreshnessPillComponent, MetricStripComponent],
  template: `
    <section class="surf-page pa-page">
      <header class="surf-page-head">
        <div>
          <h1 id="pa-titulo" tabindex="-1">Cobro de préstamos</h1>
          <p class="pa-sub">Caja de ahorro. Descuentos de Nóminas contra el recibo.</p>
        </div>
        @if (puede) {
          <app-freshness-pill measures="data" [since]="bandeja()?.datoRecibidoEl ?? null"
                              label="Recibo de nómina" [staleAfterSec]="604800" />
        }
      </header>

      @if (!puede) {
        <p class="pa-aviso" role="status">
          <i class="pi pi-lock" aria-hidden="true"></i>
          <span>No tienes la llave para cobrar préstamos.
            Para ver los que esperan entrega, ve a <a routerLink="/rh/caja-de-ahorro/prestamos/entregar">Entregar préstamos</a>.</span>
        </p>
      } @else {
        @if (hecho(); as h) {
          <p id="pa-hecho" class="pa-hecho" role="status" tabindex="-1">
            <i class="pi pi-check-circle" aria-hidden="true"></i><span>{{ h }}</span>
          </p>
        }

        <app-metric-strip [items]="cifras()" ariaLabel="Cobro de préstamos" />

        <app-load-state [loading]="res.isLoading() && !bandeja()" [error]="error()" [isEmpty]="false" (retry)="res.reload()">
          @if (bandeja(); as b) {
            <p class="pa-recibo">{{ hastaDondeLlegaElRecibo(b) }} Los importes no llevan impuestos.</p>

            <section class="dt-scope pa-bloque" aria-labelledby="pa-h-cob">
              <h2 id="pa-h-cob" class="pa-h2">Se están cobrando <span class="pa-n">{{ enCobro().length }}</span></h2>
              @if (!enCobro().length) {
                <p class="pa-vacio">Ninguno.</p>
              } @else {
                <p-table [value]="enCobro()" dataKey="folio" size="small" [expandedRowKeys]="abiertos()"
                         class="surf-table surf-table--plain dt-stack" [tableStyle]="{ 'min-width': '60rem' }">
                  <ng-template #header>
                    <tr>
                      <th scope="col" class="pa-abre"><span class="sr-only">Semanas</span></th>
                      <th scope="col" pSortableColumn="nombre">Quién <p-sort-icon field="nombre" /></th>
                      <th scope="col" class="comm-num" pSortableColumn="total">Total del préstamo, sin IVA <p-sort-icon field="total" /></th>
                      <th scope="col" class="comm-num" pSortableColumn="cobrado">Cobró el recibo <p-sort-icon field="cobrado" /></th>
                      <th scope="col" class="comm-num" pSortableColumn="falta">Falta <p-sort-icon field="falta" /></th>
                      <th scope="col">En qué va</th>
                      <th scope="col" class="pa-acc"><span class="sr-only">Acciones</span></th>
                    </tr>
                  </ng-template>
                  <ng-template #body let-f let-abierto="expanded">
                    <tr>
                      <td role="cell" class="pa-abre dt-actions">
                        <button pButton type="button" size="small" [text]="true" severity="secondary" [iconOnly]="true"
                                [attr.aria-expanded]="abierto"
                                [attr.aria-label]="(abierto ? 'Cerrar' : 'Ver') + ' las semanas de ' + f.nombre" (click)="alternar(f.folio)">
                          <i [class]="abierto ? 'pi pi-chevron-down' : 'pi pi-chevron-right'" aria-hidden="true"></i>
                        </button>
                      </td>
                      <td role="cell" class="dt-id">
                        <span class="pa-nombre">{{ f.nombre }}</span>
                        <span class="pa-de">{{ f.p.employeeCode }} · {{ f.folio }} · {{ f.p.semanas }} abonos desde el {{ fechaLarga(f.p.primerAbono) }}</span>
                      </td>
                      <td role="cell" data-label="Total del préstamo, sin IVA" class="comm-num">{{ pesos(f.p.totalMinor) }}</td>
                      <td role="cell" data-label="Cobró el recibo" class="comm-num">{{ pesos(f.p.abonadoMinor) }}</td>
                      <td role="cell" data-label="Falta" class="comm-num">{{ pesos(f.p.pendienteMinor) }}</td>
                      <td role="cell" data-label="En qué va" [class]="'pa-va pa-va--' + f.cobro.tono">
                        @if (f.cobro.tono === 'atraso' || f.cobro.tono === 'conflicto') { <i class="pi pi-exclamation-triangle" aria-hidden="true"></i> }
                        {{ f.cobro.texto }}
                      </td>
                      <td role="cell" class="pa-acc dt-actions">
                        @if (f.cobro.puedeSaldar) {
                          <button pButton type="button" size="small" [id]="'pa-sal-' + f.folio"
                                  [disabled]="guardando()" (click)="abrirSaldar(f.p)">Dar por saldado</button>
                        }
                      </td>
                    </tr>
                  </ng-template>
                  <ng-template #expandedrow let-f>
                    <tr class="pa-detalle">
                      <td role="cell" colspan="7">
                        <table class="pa-semanas" [attr.aria-label]="'Cobro semana por semana de ' + f.nombre">
                          <thead>
                            <tr>
                              <th scope="col">Semana del</th>
                              <th scope="col" class="comm-num">Esperaba</th><th scope="col" class="comm-num">Cobró</th><th scope="col">Qué pasó</th>
                            </tr>
                          </thead>
                          <tbody>
                            @for (s of f.p.cobroPorSemana; track s.sabado) {
                              <tr [class]="'pa-s pa-s--' + s.senal">
                                <td>{{ fechaLarga(s.sabado) }}
                                  <span class="pa-de">{{ s.n === null ? 'sin abono en el calendario' : 'abono ' + s.n + ' de ' + f.p.semanas }}</span></td>
                                <td data-label="Esperaba" class="comm-num">{{ pesos(s.esperadoMinor) }}</td>
                                <td data-label="Cobró" class="comm-num">{{ pesos(s.cobradoMinor) }}</td>
                                <td data-label="Qué pasó">{{ semanaEnPalabras(s) }}</td>
                              </tr>
                            }
                          </tbody>
                        </table>
                        @if (f.p.antesDelPrimerAbono.length) {
                          <p class="pa-nota">Antes del primer abono el recibo descontó
                            @for (a of f.p.antesDelPrimerAbono; track a.sabado; let ultimo = $last) {
                              {{ pesos(a.cobradoMinor) }} la semana del {{ fechaLarga(a.sabado) }}{{ ultimo ? '' : ',' }}
                            }: no es de este préstamo. Pregunta a Nóminas de qué es.</p>
                        }
                        @if (f.p.sobrepagoMinor !== '0') {
                          <p class="pa-nota pa-nota--ojo">El recibo cobró {{ pesos(f.p.sobrepagoMinor) }} de más: avisa a Nóminas que deje de descontar.</p>
                        }
                      </td>
                    </tr>
                  </ng-template>
                  <ng-template #footer>
                    <tr class="pa-total dt-total">
                      <td role="cell"></td>
                      <td role="cell"><span class="pa-nombre">Total</span></td>
                      <td role="cell" data-label="Total del préstamo, sin IVA" class="comm-num">{{ pesos(totalCobro().total) }}</td>
                      <td role="cell" data-label="Cobró el recibo" class="comm-num">{{ pesos(totalCobro().cobrado) }}</td>
                      <td role="cell" data-label="Falta" class="comm-num">{{ pesos(totalCobro().falta) }}</td>
                      <td role="cell" colspan="2"></td>
                    </tr>
                  </ng-template>
                </p-table>
              }
            </section>

            <section class="dt-scope pa-bloque" aria-labelledby="pa-h-cap">
              <div class="pa-cab">
                <h2 id="pa-h-cap" class="pa-h2" aria-live="polite">Para capturar en la nómina de la semana del {{ fechaLarga(b.semana) }}
                  <span class="pa-n">{{ b.descuentos.length }}</span>
                  @if (res.isLoading()) { <span class="pa-n">Cargando…</span> }</h2>
                <div class="pa-semana" role="group" aria-label="Cambiar de semana">
                  <button pButton type="button" size="small" [text]="true" severity="secondary" icon="pi pi-chevron-left"
                          aria-label="Semana anterior" (click)="irASemana(-1)"></button>
                  <button pButton type="button" size="small" [text]="true" severity="secondary" icon="pi pi-chevron-right"
                          aria-label="Semana siguiente" (click)="irASemana(1)"></button>
                </div>
              </div>
              @if (!b.descuentos.length) {
                <p class="pa-vacio">Esa semana no hay abonos que capturar.</p>
              } @else {
                <p-table [value]="descuentos()" dataKey="folio" size="small"
                         class="surf-table surf-table--plain dt-stack" [tableStyle]="{ 'min-width': '36rem' }">
                  <ng-template #header>
                    <tr>
                      <th scope="col" pSortableColumn="nombre">Quién <p-sort-icon field="nombre" /></th>
                      <th scope="col" pSortableColumn="n">Abono <p-sort-icon field="n" /></th>
                      <th scope="col" class="comm-num" pSortableColumn="importe">Se le descuenta <p-sort-icon field="importe" /></th>
                    </tr>
                  </ng-template>
                  <ng-template #body let-d>
                    <tr>
                      <td role="cell" class="dt-id">
                        <span class="pa-nombre">{{ d.nombre }}</span>
                        <span class="pa-de">{{ d.employeeCode }} · {{ d.folio }}</span>
                      </td>
                      <td role="cell" data-label="Abono">{{ d.n }} de {{ d.de }}</td>
                      <td role="cell" data-label="Se le descuenta" class="comm-num">{{ pesos(d.importeMinor) }}</td>
                    </tr>
                  </ng-template>
                  <ng-template #footer>
                    <tr class="pa-total dt-total">
                      <td role="cell"><span class="pa-nombre">Total</span></td>
                      <td role="cell"></td>
                      <td role="cell" data-label="Se le descuenta" class="comm-num">{{ pesos(totalDescuentos()) }}</td>
                    </tr>
                  </ng-template>
                </p-table>
              }
              <p class="pa-nota">Se capturan en ContPAQi con el concepto 057.</p>
            </section>

            <section class="dt-scope pa-bloque" aria-labelledby="pa-h-sal">
              <h2 id="pa-h-sal" class="pa-h2">Saldados en los últimos {{ b.diasDeRecientes }} días <span class="pa-n">{{ saldados().length }}</span></h2>
              @if (!saldados().length) {
                <p class="pa-vacio">Ninguno todavía.</p>
              } @else {
                <p-table [value]="saldados()" dataKey="folio" size="small"
                         class="surf-table surf-table--plain dt-stack" [tableStyle]="{ 'min-width': '44rem' }">
                  <ng-template #header>
                    <tr>
                      <th scope="col" pSortableColumn="nombre">Quién <p-sort-icon field="nombre" /></th>
                      <th scope="col" class="comm-num" pSortableColumn="total">Pagó <p-sort-icon field="total" /></th>
                      <th scope="col" pSortableColumn="saldadoEl">Saldado <p-sort-icon field="saldadoEl" /></th>
                    </tr>
                  </ng-template>
                  <ng-template #body let-f>
                    <tr>
                      <td role="cell" class="dt-id">
                        <span class="pa-nombre">{{ f.nombre }}</span>
                        <span class="pa-de">{{ f.p.employeeCode }} · {{ f.folio }}</span>
                      </td>
                      <td role="cell" data-label="Pagó" class="comm-num">{{ pesos(f.p.abonadoMinor) }}</td>
                      <td role="cell" data-label="Saldado">
                        con el recibo de la semana del {{ fechaLarga(f.p.semanaSaldada) }}
                        <span class="pa-de">{{ diaMesHoraMx(f.p.saldadoEl) }} · {{ f.p.saldadoPor ?? 'Usuario que ya no existe' }}</span>
                        @if (f.p.sobrepagoMinor !== '0') {
                          <span class="pa-de pa-ojo">El recibo siguió cobrando: {{ pesos(f.p.sobrepagoMinor) }} de más.</span>
                        }
                      </td>
                    </tr>
                  </ng-template>
                  <ng-template #footer>
                    <tr class="pa-total dt-total">
                      <td role="cell"><span class="pa-nombre">Total</span></td>
                      <td role="cell" data-label="Pagó" class="comm-num">{{ pesos(totalSaldados()) }}</td>
                      <td role="cell"></td>
                    </tr>
                  </ng-template>
                </p-table>
              }
              <p class="pa-nota">Saldar antes de tiempo en efectivo y cobrar un atraso los decide Dirección.</p>
            </section>
          }
        </app-load-state>
      }

      <p-dialog [visible]="!!elegido()" (visibleChange)="!$event && cerrarDialogo()" [modal]="true"
                [header]="'Dar por saldado ' + (elegido()?.folio ?? '')" [style]="{ width: '30rem' }" [draggable]="false"
                [closeOnEscape]="!guardando()">
        @if (elegido(); as p) {
          <div class="pa-dlg">
            <dl class="pa-cuenta">
              <div class="pa-renglon"><dt>De</dt><dd>{{ p.nombre }} · {{ p.employeeCode }}</dd></div>
              <div class="pa-renglon"><dt>Total del préstamo</dt><dd>{{ pesos(p.totalMinor) }}</dd></div>
              <div class="pa-renglon pa-fuerte"><dt>Cobró el recibo</dt><dd>{{ pesos(p.abonadoMinor) }}</dd></div>
              <div class="pa-renglon"><dt>Completó el total</dt><dd>la semana del {{ fechaLarga(p.saldadoEnLaSemana) }}</dd></div>
              @if (p.sobrepagoMinor !== '0') {
                <div class="pa-renglon pa-ojo"><dt>Cobró de más</dt><dd>{{ pesos(p.sobrepagoMinor) }}</dd></div>
              }
            </dl>
            <p class="pa-nota">Queda saldado con tu nombre y no se deshace. Avisa a Nóminas que ya no descuente este préstamo.</p>
            @if (errorDlg(); as e) { <p class="pa-error" role="alert">{{ e }}</p> }
          </div>
        }
        <ng-template #footer>
          <button pButton type="button" [text]="true" severity="secondary" [disabled]="guardando()" (click)="cerrarDialogo()">Volver</button>
          <button pButton type="button" [disabled]="guardando() || !elegidoSigueSaldable()" [loading]="guardando()" (click)="saldar()">Dar por saldado</button>
        </ng-template>
      </p-dialog>
    </section>
  `,
  styles: [`
    :host { display: block; container-type: inline-size; }
    .pa-page { display: flex; flex-direction: column; gap: var(--sp-4); min-height: 0; }
    .pa-sub { margin: var(--sp-1) 0 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .pa-aviso { display: flex; gap: var(--sp-2); align-items: flex-start; margin: 0; padding: var(--sp-3); max-width: 44rem;
                border: 1px solid var(--border-color); border-radius: var(--r-md); font-size: var(--fs-sm); color: var(--fg-1); }
    .pa-hecho { display: flex; gap: var(--sp-2); align-items: flex-start; margin: 0; padding: var(--sp-3);
                border: 1px solid var(--border-color); border-radius: var(--r-md); font-size: var(--fs-sm);
                background: var(--ok-soft-bg); color: var(--ok-soft-fg); }
    .pa-recibo { margin: 0; font-size: var(--fs-sm); color: var(--fg-2); }
    .pa-bloque { display: flex; flex-direction: column; gap: var(--sp-2); min-width: 0; }
    .pa-cab { display: flex; align-items: flex-end; justify-content: space-between; gap: var(--sp-3); flex-wrap: wrap; }
    .pa-semana { display: flex; gap: var(--sp-1); }
    .pa-h2 { margin: var(--sp-2) 0 0; font-size: var(--fs-h3); font-weight: var(--fw-medium); color: var(--fg-1); }
    .pa-n { margin-left: var(--sp-1); font-size: var(--fs-sm); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .pa-vacio { margin: 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .pa-nombre { display: block; font-weight: var(--fw-medium); color: var(--fg-1); }
    .pa-de { display: block; font-size: var(--fs-xs); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .pa-ojo { color: var(--bad-fg); }
    .pa-abre { width: 3rem; }
    .pa-acc { width: 11rem; }
    .pa-va { font-size: var(--fs-sm); max-width: 24rem; }
    .pa-va--saldar { color: var(--fg-1); font-weight: var(--fw-medium); }
    .pa-va--atraso, .pa-va--conflicto { color: var(--bad-fg); font-weight: var(--fw-medium); }
    .pa-va--al_corriente { color: var(--text-muted); }
    .pa-detalle > td { padding: var(--sp-2) var(--sp-3) var(--sp-3); }
    .pa-semanas { width: 100%; max-width: 48rem; border-collapse: collapse; font-size: var(--fs-sm); }
    .pa-semanas th { text-align: left; font-weight: var(--fw-medium); color: var(--fg-2); padding: var(--sp-1) var(--sp-2);
                     border-bottom: 1px solid var(--border-color); }
    .pa-semanas td { padding: var(--sp-1) var(--sp-2); color: var(--fg-1); font-variant-numeric: tabular-nums; }
    .pa-semanas .comm-num { text-align: right; }
    .pa-s--no_cobrado td, .pa-s--de_menos td, .pa-s--conflicto td { color: var(--bad-fg); }
    .pa-s--sin_dato td { color: var(--text-muted); }
    .pa-nota { margin: 0; font-size: var(--fs-xs); color: var(--text-muted); max-width: 60rem; }
    .pa-nota--ojo { color: var(--bad-fg); }
    .pa-dlg { display: flex; flex-direction: column; gap: var(--sp-2); }
    .pa-cuenta { margin: 0 0 var(--sp-2); display: flex; flex-direction: column; gap: var(--sp-1); }
    .pa-renglon { display: flex; justify-content: space-between; gap: var(--sp-3); font-size: var(--fs-sm); color: var(--fg-2); }
    .pa-renglon dt { margin: 0; }
    .pa-renglon dd { margin: 0; text-align: right; font-variant-numeric: tabular-nums; color: var(--fg-1); }
    .pa-fuerte { font-weight: var(--fw-medium); }
    .pa-error { margin: 0; font-size: var(--fs-xs); color: var(--bad-fg); }
  `],
})
export class RhCajaDeAhorroPrestamoAbonosComponent {
  private readonly svc = inject(CajaDeAhorroService);
  private readonly perms = inject(PermissionsService);
  private readonly doc = inject(DOCUMENT);
  private readonly location = inject(Location);

  readonly puede = this.perms.has(Permission.HR_CAJA_AHORRO_PRESTAMO_COBRAR);
  /** La semana pedida; `null` es «la de hoy», que decide el servidor. La dirección la recuerda. */
  readonly semana = signal<string | null>(this.semanaDeLaDireccion());

  readonly res = rxResource({
    // Sin la llave no se lee: el servidor contestaría 403 y la pantalla ya dice por qué.
    params: () => (this.puede ? { semana: this.semana() } : undefined),
    stream: ({ params }) => this.svc.bandejaDeAbonos(params.semana ?? undefined).pipe(tap((b) => this.previa.set(b))),
  });
  /** La última bandeja leída: al cambiar de semana se sigue viendo mientras carga la nueva (no se vacía la pantalla ni se pierde el foco). */
  private readonly previa = signal<BandejaDeAbonosHttp | null>(null);
  /** Lo que devolvió la última acción: así no hace falta volver a leer. */
  private readonly despues = signal<BandejaDeAbonosHttp | null>(null);
  readonly bandeja = computed<BandejaDeAbonosHttp | null>(() => {
    const d = this.despues();
    const leida = this.res.hasValue() ? this.res.value() ?? null : null;   // se lee SIEMPRE: si no, no recalcula
    const previa = this.previa();
    return d ?? leida ?? previa;
  });
  readonly error = computed(() => {
    const e = this.res.error() as HttpErrorResponse | undefined;
    return e ? motivoHttp(e, 'leer el cobro de los préstamos') : null;
  });

  readonly cifras = computed(() => cifrasDeAbonos(this.bandeja()));
  readonly enCobro = computed<FilaEnCobro[]>(() =>
    (this.bandeja()?.enCobro ?? []).map((p) => ({
      folio: p.folio, p, nombre: p.nombre, total: Number(p.totalMinor), cobrado: Number(p.abonadoMinor), falta: Number(p.pendienteMinor),
      cobro: cobroEnPalabras(p),
    })));
  readonly descuentos = computed(() => (this.bandeja()?.descuentos ?? []).map((d) => ({ ...d, importe: Number(d.importeMinor) })));
  readonly saldados = computed<FilaSaldada[]>(() =>
    (this.bandeja()?.saldados ?? []).map((p) => ({ folio: p.folio, p, nombre: p.nombre, total: Number(p.abonadoMinor), saldadoEl: p.saldadoEl ?? '' })));
  readonly totalCobro = computed(() => {
    const l = this.enCobro().map((f) => f.p);
    return { total: sumaDe(l, 'totalMinor'), cobrado: sumaDe(l, 'abonadoMinor'), falta: sumaDe(l, 'pendienteMinor') };
  });
  readonly totalDescuentos = computed(() => sumaDeDescuentos(this.bandeja()?.descuentos ?? []));
  readonly totalSaldados = computed(() => sumaDe(this.saldados().map((f) => f.p), 'abonadoMinor'));

  // ── Ver semana por semana ──
  readonly abiertos = signal<Record<string, boolean>>({});
  alternar(folio: string): void {
    this.abiertos.update((a) => { const n = { ...a }; if (n[folio]) delete n[folio]; else n[folio] = true; return n; });
  }

  irASemana(n: number): void {
    const actual = this.bandeja()?.semana;
    if (!actual) return;
    const s = semanaMas(actual, n);
    this.despues.set(null);
    this.semana.set(s);
    this.ponerEnLaDireccion(s);
  }

  // ── Dar por saldado ──
  readonly elegido = signal<PrestamoEnCobroHttp | null>(null);
  readonly errorDlg = signal('');
  readonly guardando = signal(false);
  readonly hecho = signal('');

  /** Si lo que se va a saldar sigue saldable en la bandeja que se ve: si otra persona ya lo saldó, se apaga. */
  readonly elegidoSigueSaldable = computed(() => {
    const folio = this.elegido()?.folio;
    return this.enCobro().some((f) => f.folio === folio && f.cobro.puedeSaldar);
  });

  abrirSaldar(p: PrestamoEnCobroHttp): void {
    this.elegido.set(p);
    this.errorDlg.set('');
  }

  cerrarDialogo(): void {
    if (this.guardando()) return;
    this.elegido.set(null);
  }

  saldar(): void {
    const p = this.elegido();
    if (!p || this.guardando() || !this.elegidoSigueSaldable()) return;
    this.guardando.set(true);   // síncrono: el doble clic no manda dos
    this.svc.saldarPrestamo(p.folio).subscribe({
      next: (r) => this.resuelto(r),
      error: (e: HttpErrorResponse) => this.fallo(e),
    });
  }

  private resuelto(r: ResultadoDeAbonosHttp): void {
    this.guardando.set(false);
    // El servidor contesta con la semana de hoy: si se miraba otra, se vuelve a ella.
    this.semana.set(null);
    this.ponerEnLaDireccion(null);
    this.despues.set(r.bandeja);
    this.hecho.set(r.hecho);
    this.elegido.set(null);
    // Al resolver uno, el foco pasa al siguiente que se puede saldar; si no queda ninguno, al aviso.
    const siguiente = this.enCobro().find((f) => f.cobro.puedeSaldar);
    setTimeout(() => this.enfocar(siguiente ? 'pa-sal-' + siguiente.folio : 'pa-hecho'));
  }

  private fallo(e: HttpErrorResponse): void {
    this.guardando.set(false);
    this.errorDlg.set(motivoHttp(e, 'dar por saldado el préstamo'));
    // Lo más probable es que algo cambió (otra persona lo saldó, llegó otro recibo): se vuelve a leer.
    this.despues.set(null);
    this.res.reload();
  }

  private semanaDeLaDireccion(): string | null {
    const consulta = this.location.path().split('?')[1] ?? '';
    const s = new URLSearchParams(consulta).get('semana');
    return s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
  }

  /** La semana va en la dirección: un enlace compartido abre la misma. */
  private ponerEnLaDireccion(s: string | null): void {
    const ruta = this.location.path().split('?')[0];
    this.location.replaceState(ruta, s ? 'semana=' + s : '');
  }

  enfocar(id: string): void { this.doc.getElementById(id)?.focus(); }

  // Para la plantilla.
  readonly pesos = pesos;
  readonly fechaLarga = fechaLarga;
  readonly diaMesHoraMx = diaMesHoraMx;
  readonly semanaEnPalabras = semanaEnPalabras;
  readonly hastaDondeLlegaElRecibo = hastaDondeLlegaElRecibo;
}
