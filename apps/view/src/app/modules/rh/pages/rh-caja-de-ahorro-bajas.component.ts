import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { rxResource } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { TableModule } from 'primeng/table';
import { TextareaModule } from 'primeng/textarea';
import type { BajaHttp, BandejaDeBajasHttp, ResultadoDeBajaHttp } from '@megadulces/contracts';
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
import { REFERENCIA_MAXIMA, cuentaPropuesta, faltaEnLaReferencia, normalizarReferencia } from '../caja-de-ahorro-entregar-formato';
import {
  accionDeLaBaja, aEntregar, bajaEnPalabras, cifrasDeBajas, desenlaceDeLaBaja, liquidacionEnPalabras, porQueNoSeEntregaLaBaja, saleDinero,
} from '../caja-de-ahorro-bajas-formato';

/** Las filas, con lo que la tabla ordena ya calculado (ordenar el texto de un importe no sirve). */
interface FilaPorEntregar { b: BajaHttp; nombre: string; leftOn: string; ahorro: number; transfiere: number; falta: number; razon: string | null }
interface FilaReciente { b: BajaHttp; nombre: string; cuando: string; transfiere: number }

/** La misma llave que «Entregar préstamos»: la cuenta que ya usó esta persona se propone sola. */
const LLAVE_CUENTA = 'cah.entrega.cuenta';

/**
 * `[CAH.1.1c]` **Bajas por entregar** de la caja de ahorro.
 *
 * Tipo de pantalla: **`bandeja`** (`docs/TIPOS_DE_PANTALLA.md`). La pregunta que cierra, en una
 * oración: **«¿qué ahorros de socios que se dieron de baja tengo que entregar?»**
 *
 * ── Las cinco preguntas (skill `diseno` §0b), contestadas ANTES de la plantilla ──────────────
 *
 * 1. **Ve, en orden:** cuántas bajas esperan, cuánto se les transfiere en total y cuántas dejan deuda
 *    que su ahorro no cubre; luego cada baja, la más vieja arriba, con su liquidación en una frase
 *    (ahorro, lo que paga de su préstamo, lo que se le transfiere y lo que falta con el aval) y la
 *    acción en la fila; al final lo entregado o cancelado en el último mes.
 * 2. **No ve:** intereses (quien sale antes del cierre recibe sólo lo ahorrado), la cuenta de nómina de
 *    la persona (la Suite no guarda CLABE), el calendario de su préstamo (está en Cobro de préstamos).
 * 3. **Alcance:** «Entregar» abre la liquidación con la cuenta de la empresa (propone la última usada)
 *    y la referencia; si no sale dinero, el botón dice «Registrar liquidación». Cada fila que no se
 *    puede entregar dice por qué (la nómina de su última semana no llega, una semana sin registrar,
 *    un préstamo por entregar, o la registró la misma persona). Cancelar está aparte y pide motivo.
 *    Las tablas se ordenan por nombre, fecha e importe y suman lo que se transfiere. Celular: se apilan.
 * 4. **Ligas:** viene de Socios (la baja la registra Servicios al Personal) y del préstamo (folio y
 *    aval en la frase); va al libro (lo transferido queda como deuda del fondo y se descuenta del envío)
 *    y a Cobro de préstamos (lo que falta lo cobra Nóminas).
 * 5. **Le toca:** sí, a Tesorería con `HR_CAJA_AHORRO_PRESTAMO_ENTREGAR` (dar dinero de la cuenta de
 *    la empresa a la cuenta de nómina de alguien es el mismo acto que entregar un préstamo).
 *
 * `[CAH.1.7]` A quien no cobra por banco se le entrega en efectivo desde la caja de efectivo de «Entregar
 * préstamos» (la de la caja de ahorro, aparte de Caja General): esta pantalla remite allá, y mientras su
 * efectivo está en la caja, la fila no deja transferir ni cancelar.
 *
 * ⛔ Todavía no: confirmar la transferencia con el estado de cuenta, ni seguir el cobro al aval. Se dice en la pantalla.
 */
@Component({
  selector: 'app-rh-caja-de-ahorro-bajas',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule, RouterLink, ButtonModule, DialogModule, InputTextModule, SelectModule, TableModule, TextareaModule,
    LoadStateComponent, FreshnessPillComponent, MetricStripComponent,
  ],
  template: `
    <section class="surf-page bj-page">
      <header class="surf-page-head">
        <div>
          <h1 id="bj-titulo" tabindex="-1">Bajas por entregar</h1>
          <p class="bj-sub">Caja de ahorro. Lo ahorrado de quien se dio de baja, sin intereses: primero paga su préstamo y el resto se le transfiere.</p>
        </div>
        @if (puede) {
          <app-freshness-pill measures="fetch" [since]="cargadoEl()" [staleAfterSec]="900" />
        }
      </header>

      @if (!puede) {
        <p class="bj-aviso" role="status">
          <i class="pi pi-lock" aria-hidden="true"></i>
          <span>No tienes la llave para entregar dinero de la caja de ahorro. Lo entrega Tesorería.
            La baja se registra en <a routerLink="/rh/caja-de-ahorro/socios">Socios de caja de ahorro</a>.</span>
        </p>
      } @else {
        @if (hecho(); as h) {
          <p id="bj-hecho" class="bj-hecho" role="status" tabindex="-1">
            <i class="pi pi-check-circle" aria-hidden="true"></i><span>{{ h }}</span>
          </p>
        }

        <app-metric-strip [items]="cifras()" ariaLabel="Bajas por entregar" />

        <app-load-state [loading]="res.isLoading() && !bandeja()" [error]="error()" [isEmpty]="false" (retry)="res.reload()">
          @if (bandeja(); as b) {
            <section class="dt-scope bj-bloque" aria-labelledby="bj-h-por">
              <h2 id="bj-h-por" class="bj-h2">Por entregar <span class="bj-n">{{ porEntregar().length }}</span></h2>
              @if (!porEntregar().length) {
                <p class="bj-vacio">Nada por entregar. Cuando Servicios al Personal da de baja a un socio, su ahorro aparece aquí.</p>
              } @else {
                <p-table [value]="porEntregar()" dataKey="b.folio" size="small"
                         class="surf-table surf-table--plain dt-stack" [tableStyle]="{ 'min-width': '52rem' }">
                  <ng-template #header>
                    <tr>
                      <th scope="col" pSortableColumn="nombre">Quién <p-sort-icon field="nombre" /></th>
                      <th scope="col" pSortableColumn="leftOn">Baja <p-sort-icon field="leftOn" /></th>
                      <th scope="col" class="comm-num" pSortableColumn="ahorro">Ahorró <p-sort-icon field="ahorro" /></th>
                      <th scope="col" class="comm-num" pSortableColumn="transfiere">Se le transfiere <p-sort-icon field="transfiere" /></th>
                      <th scope="col" class="comm-num" pSortableColumn="falta">Falta <p-sort-icon field="falta" /></th>
                      <th scope="col" class="bj-acc"><span class="sr-only">Acciones</span></th>
                    </tr>
                  </ng-template>
                  <ng-template #body let-f>
                    <tr>
                      <td role="cell" class="dt-id">
                        <span class="bj-nombre">{{ f.b.nombre }}</span>
                        <span class="bj-de">{{ f.b.employeeCode }} · {{ f.b.folio }}</span>
                        <span class="bj-frase">{{ liquidacionEnPalabras(f.b) }}</span>
                      </td>
                      <td role="cell" data-label="Baja">{{ bajaEnPalabras(f.b) }}
                        @if (f.b.motivoDeLaBaja) { <span class="bj-de">{{ f.b.motivoDeLaBaja }}</span> }
                      </td>
                      <td role="cell" data-label="Ahorró" class="comm-num">{{ pesos(f.b.liquidacion?.ahorroMinor) }}</td>
                      <td role="cell" data-label="Se le transfiere" class="comm-num bj-fuerte">{{ pesos(aEntregar(f.b)) }}</td>
                      <td role="cell" data-label="Falta" class="comm-num">{{ pesos(f.b.liquidacion?.faltaMinor) }}</td>
                      <td role="cell" class="bj-acc dt-actions">
                        <button pButton type="button" size="small" [id]="'bj-ent-' + f.b.folio"
                                [disabled]="!!f.razon || guardando()" (click)="abrirEntregar(f.b)"
                                [attr.aria-describedby]="f.razon ? 'bj-razon-' + f.b.folio : null">{{ accionDeLaBaja(f.b) }}</button>
                        @if (f.razon) { <span class="bj-razon" [id]="'bj-razon-' + f.b.folio">{{ f.razon }}</span> }
                        <button pButton type="button" size="small" [text]="true" severity="danger" class="bj-cancelar"
                                [id]="'bj-can-' + f.b.folio" [disabled]="guardando() || f.b.efectivoEnLaCaja" (click)="abrirCancelar(f.b)">Cancelar…</button>
                      </td>
                    </tr>
                  </ng-template>
                  <ng-template #footer>
                    <tr class="bj-total dt-total">
                      <td role="cell"><span class="bj-nombre">Total</span></td>
                      <td role="cell"></td>
                      <td role="cell" data-label="Ahorró" class="comm-num">{{ pesos(totalAhorro()) }}</td>
                      <td role="cell" data-label="Se le transfiere" class="comm-num bj-fuerte">{{ pesos(totalTransfiere()) }}</td>
                      <td role="cell" data-label="Falta" class="comm-num">{{ pesos(totalFalta()) }}</td>
                      <td role="cell"></td>
                    </tr>
                  </ng-template>
                </p-table>
              }
              <p class="bj-nota">Lo que se transfiere sale de la cuenta de la empresa: el fondo le queda debiendo ese importe y se descuenta de su siguiente envío.
                A quien no cobra por banco se le entrega en efectivo desde la caja de efectivo de <a routerLink="/rh/caja-de-ahorro/prestamos/entregar">Entregar préstamos</a>.
                Todavía no se confirma con el estado de cuenta, y lo que falta lo cobra Nóminas en <a routerLink="/rh/caja-de-ahorro/prestamos/cobro">Cobro de préstamos</a>.</p>
            </section>

            <section class="dt-scope bj-bloque" aria-labelledby="bj-h-rec">
              <h2 id="bj-h-rec" class="bj-h2">Últimos {{ b.diasDeRecientes }} días <span class="bj-n">{{ recientes().length }}</span></h2>
              @if (!recientes().length) {
                <p class="bj-vacio">Ninguna baja entregada ni cancelada en los últimos {{ b.diasDeRecientes }} días.</p>
              } @else {
                <p-table [value]="recientes()" dataKey="b.folio" size="small" sortField="cuando" [sortOrder]="-1"
                         class="surf-table surf-table--plain dt-stack" [tableStyle]="{ 'min-width': '44rem' }">
                  <ng-template #header>
                    <tr>
                      <th scope="col" pSortableColumn="nombre">Quién <p-sort-icon field="nombre" /></th>
                      <th scope="col" pSortableColumn="cuando">Cuándo <p-sort-icon field="cuando" /></th>
                      <th scope="col" class="comm-num" pSortableColumn="transfiere">Se le transfirió <p-sort-icon field="transfiere" /></th>
                      <th scope="col">Cómo</th>
                    </tr>
                  </ng-template>
                  <ng-template #body let-f>
                    <tr>
                      <td role="cell" class="dt-id">
                        <span class="bj-nombre">{{ f.b.nombre }}</span>
                        <span class="bj-de">{{ f.b.employeeCode }} · {{ f.b.folio }}</span>
                      </td>
                      <td role="cell" data-label="Cuándo">{{ f.cuando ? diaMesHoraMx(f.cuando) : '—' }}
                        <span class="bj-de">{{ f.b.estado === 'cancelado' ? 'canceló' : 'entregó' }} {{ (f.b.entregadaPor ?? f.b.canceladaPor) ?? 'usuario que ya no existe' }}</span>
                      </td>
                      <td role="cell" data-label="Se le transfirió" class="comm-num">{{ f.b.estado === 'cancelado' ? '—' : pesos(aEntregar(f.b)) }}</td>
                      <td role="cell" data-label="Cómo">{{ desenlaceDeLaBaja(f.b) }}</td>
                    </tr>
                  </ng-template>
                  <ng-template #footer>
                    <tr class="bj-total dt-total">
                      <td role="cell"><span class="bj-nombre">Total</span></td>
                      <td role="cell"></td>
                      <td role="cell" data-label="Se le transfirió" class="comm-num">{{ pesos(totalRecientes()) }}</td>
                      <td role="cell"></td>
                    </tr>
                  </ng-template>
                </p-table>
              }
            </section>
          }
        </app-load-state>
      }

      <p-dialog [visible]="dlg() === 'entregar'" (visibleChange)="!$event && cerrarDialogo()" [modal]="true"
                [header]="'Entregar ' + (elegida()?.folio ?? '')" [style]="{ width: '34rem' }" [draggable]="false"
                [closeOnEscape]="!guardando()" (onShow)="enfocarDialogo()">
        @if (elegida(); as b) {
          <div class="bj-dlg">
            <dl class="bj-cuenta">
              <div class="bj-renglon"><dt>Para</dt><dd>{{ b.nombre }} · {{ b.employeeCode }}</dd></div>
              <div class="bj-renglon"><dt>Ahorró (sin intereses)</dt><dd>{{ pesos(b.liquidacion?.ahorroMinor) }}</dd></div>
              @if (b.prestamo) {
                <div class="bj-renglon"><dt>Paga de su préstamo {{ b.prestamo.folio }}</dt><dd>{{ pesos(b.liquidacion?.compensadoMinor) }}</dd></div>
              }
              <div class="bj-renglon bj-fuerte"><dt>Se le transfiere</dt><dd>{{ pesos(b.liquidacion?.aEntregarMinor) }}</dd></div>
              @if (b.prestamo && b.liquidacion?.faltaMinor !== '0') {
                <div class="bj-renglon"><dt>Falta (finiquito y aval)</dt><dd>{{ pesos(b.liquidacion?.faltaMinor) }}</dd></div>
              }
            </dl>
            @if (saleDinero(b)) {
              <label for="bj-cuenta">De qué cuenta de la empresa salió</label>
              <p-select inputId="bj-cuenta" [options]="cuentas()" optionLabel="nombre" optionValue="id" appendTo="body"
                        placeholder="Escoge la cuenta" [ngModel]="cuenta()" (ngModelChange)="cuenta.set($event)" />
              <label for="bj-ref">Referencia del banco</label>
              <input pInputText id="bj-ref" type="text" autocomplete="off" enterkeyhint="done" [attr.maxlength]="referenciaMaxima + 20"
                     [ngModel]="referencia()" (ngModelChange)="referencia.set($event)" (keydown.enter)="entregar()"
                     aria-describedby="bj-ref-ayuda" />
              <span id="bj-ref-ayuda" class="bj-nota">La que da el banco al transferir (clave de rastreo o número de operación).</span>
              <p class="bj-nota">Márcala sólo después de transferir. Lo transferido queda como deuda del fondo con la empresa.</p>
            } @else {
              <p class="bj-texto">No sale dinero: su ahorro se aplica a su préstamo. Se registra la liquidación con tu nombre.</p>
            }
            @if (errorDlg(); as e) { <p class="bj-error" role="alert">{{ e }}</p> }
          </div>
        }
        <ng-template #footer>
          <span class="bj-porque">{{ faltaParaEntregar() ?? '' }}</span>
          <button pButton type="button" [text]="true" severity="secondary" [disabled]="guardando()" (click)="cerrarDialogo()">Volver</button>
          <button pButton type="button" [disabled]="!!faltaParaEntregar() || guardando()" [loading]="guardando()" (click)="entregar()">
            {{ elegida() && saleDinero(elegida()!) ? 'Ya transferí' : 'Registrar liquidación' }}</button>
        </ng-template>
      </p-dialog>

      <p-dialog [visible]="dlg() === 'cancelar'" (visibleChange)="!$event && cerrarDialogo()" [modal]="true"
                [header]="'Cancelar ' + (elegida()?.folio ?? '')" [style]="{ width: '30rem' }" [draggable]="false"
                [closeOnEscape]="!guardando()" (onShow)="enfocar('bj-motivo')">
        @if (elegida(); as b) {
          <div class="bj-dlg">
            <p class="bj-texto">La liquidación de {{ b.nombre }} se cancela y no sale dinero. Su ahorro sigue en su cuenta.</p>
            <label for="bj-motivo">Por qué se cancela</label>
            <textarea pTextarea id="bj-motivo" rows="3" [ngModel]="motivo()" (ngModelChange)="motivo.set($event)"></textarea>
            @if (errorDlg(); as e) { <p class="bj-error" role="alert">{{ e }}</p> }
          </div>
        }
        <ng-template #footer>
          <button pButton type="button" [text]="true" severity="secondary" [disabled]="guardando()" (click)="cerrarDialogo()">Volver</button>
          <button pButton type="button" severity="danger" [disabled]="!motivo().trim() || guardando()" [loading]="guardando()" (click)="cancelar()">Cancelar la liquidación</button>
        </ng-template>
      </p-dialog>
    </section>
  `,
  styles: [`
    :host { display: block; container-type: inline-size; }
    .bj-page { display: flex; flex-direction: column; gap: var(--sp-4); min-height: 0; }
    .bj-sub { margin: var(--sp-1) 0 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .bj-aviso { display: flex; gap: var(--sp-2); align-items: flex-start; margin: 0; padding: var(--sp-3); max-width: 44rem;
                border: 1px solid var(--border-color); border-radius: var(--r-md); font-size: var(--fs-sm); color: var(--fg-1); }
    .bj-hecho { display: flex; gap: var(--sp-2); align-items: flex-start; margin: 0; padding: var(--sp-3);
                border: 1px solid var(--border-color); border-radius: var(--r-md); font-size: var(--fs-sm);
                background: var(--ok-soft-bg); color: var(--ok-soft-fg); }
    .bj-bloque { display: flex; flex-direction: column; gap: var(--sp-2); min-width: 0; }
    .bj-h2 { margin: var(--sp-2) 0 0; font-size: var(--fs-h3); font-weight: var(--fw-medium); color: var(--fg-1); }
    .bj-n { margin-left: var(--sp-1); font-size: var(--fs-sm); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .bj-vacio { margin: 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .bj-nombre { display: block; font-weight: var(--fw-medium); color: var(--fg-1); }
    .bj-de { display: block; font-size: var(--fs-xs); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .bj-frase { display: block; margin-top: var(--sp-1); font-size: var(--fs-sm); color: var(--fg-2); max-width: 32rem; }
    .bj-fuerte { font-weight: var(--fw-medium); color: var(--fg-1); }
    .bj-acc { width: 13rem; }
    .bj-razon { display: block; margin-top: var(--sp-1); font-size: var(--fs-xs); color: var(--bad-fg); }
    .bj-cancelar { display: block; margin-top: var(--sp-3); }
    .bj-nota { margin: 0; font-size: var(--fs-xs); color: var(--text-muted); max-width: 60rem; }
    .bj-texto { margin: 0; font-size: var(--fs-sm); color: var(--fg-1); }
    .bj-dlg { display: flex; flex-direction: column; gap: var(--sp-2); }
    .bj-dlg label { font-size: var(--fs-sm); color: var(--fg-2); }
    .bj-dlg input, .bj-dlg p-select, .bj-dlg textarea { width: 100%; }
    .bj-cuenta { margin: 0 0 var(--sp-2); display: flex; flex-direction: column; gap: var(--sp-1); }
    .bj-renglon { display: flex; justify-content: space-between; gap: var(--sp-3); font-size: var(--fs-sm); color: var(--fg-2); }
    .bj-renglon dt { margin: 0; }
    .bj-renglon dd { margin: 0; text-align: right; font-variant-numeric: tabular-nums; color: var(--fg-1); }
    .bj-error { margin: 0; font-size: var(--fs-xs); color: var(--bad-fg); }
    .bj-porque { font-size: var(--fs-sm); color: var(--text-muted); }
  `],
})
export class RhCajaDeAhorroBajasComponent {
  private readonly svc = inject(CajaDeAhorroService);
  private readonly perms = inject(PermissionsService);
  private readonly doc = inject(DOCUMENT);

  readonly puede = this.perms.has(Permission.HR_CAJA_AHORRO_PRESTAMO_ENTREGAR);
  readonly cargadoEl = signal<string | null>(null);

  readonly res = rxResource({
    params: () => (this.puede ? true : undefined),
    stream: () => this.svc.bandejaDeBajas().pipe(tap(() => this.cargadoEl.set(new Date().toISOString()))),
  });
  /** Lo que devolvió la última acción: así no hace falta volver a leer. */
  private readonly despues = signal<BandejaDeBajasHttp | null>(null);
  readonly bandeja = computed<BandejaDeBajasHttp | null>(() => {
    const d = this.despues();
    const leida = this.res.hasValue() ? this.res.value() ?? null : null;   // se lee SIEMPRE: si no, no recalcula
    return d ?? leida;
  });
  readonly error = computed(() => {
    const e = this.res.error() as HttpErrorResponse | undefined;
    return e ? motivoHttp(e, 'leer las bajas por entregar') : null;
  });

  readonly cifras = computed(() => cifrasDeBajas(this.bandeja()));
  readonly porEntregar = computed<FilaPorEntregar[]>(() =>
    (this.bandeja()?.porEntregar ?? []).map((b) => ({
      b, nombre: b.nombre, leftOn: b.leftOn,
      ahorro: Number(b.liquidacion?.ahorroMinor ?? 0), transfiere: Number(b.liquidacion?.aEntregarMinor ?? 0),
      falta: Number(b.liquidacion?.faltaMinor ?? 0), razon: porQueNoSeEntregaLaBaja(b),
    })));
  readonly recientes = computed<FilaReciente[]>(() =>
    (this.bandeja()?.recientes ?? []).map((b) => ({
      b, nombre: b.nombre, cuando: b.entregadaEl ?? b.canceladaEl ?? '',
      transfiere: b.estado === 'cancelado' ? 0 : Number(b.liquidacion?.aEntregarMinor ?? 0),
    })));
  readonly cuentas = computed(() => [...(this.bandeja()?.cuentas ?? [])]);
  private readonly suma = (xs: readonly (string | null | undefined)[]) =>
    xs.reduce((s, x) => s + (x ? BigInt(x) : 0n), 0n).toString();
  readonly totalAhorro = computed(() => this.suma(this.porEntregar().map((f) => f.b.liquidacion?.ahorroMinor)));
  readonly totalTransfiere = computed(() => this.suma(this.porEntregar().map((f) => f.b.liquidacion?.aEntregarMinor)));
  readonly totalFalta = computed(() => this.suma(this.porEntregar().map((f) => f.b.liquidacion?.faltaMinor)));
  readonly totalRecientes = computed(() =>
    this.suma(this.recientes().filter((f) => f.b.estado !== 'cancelado').map((f) => f.b.liquidacion?.aEntregarMinor)));

  readonly dlg = signal<'entregar' | 'cancelar' | null>(null);
  readonly elegida = signal<BajaHttp | null>(null);
  readonly cuenta = signal<string | null>(null);
  readonly referencia = signal('');
  readonly motivo = signal('');
  readonly errorDlg = signal('');
  readonly guardando = signal(false);
  readonly hecho = signal('');
  readonly referenciaMaxima = REFERENCIA_MAXIMA;

  /** Qué falta para poder entregar, o `null` si ya se puede. Sin dinero no pide cuenta ni referencia. */
  readonly faltaParaEntregar = computed(() => {
    const b = this.elegida();
    const falta = faltaEnLaReferencia(this.referencia());   // se lee SIEMPRE, antes del corto
    const cuenta = this.cuenta();
    if (!b || !saleDinero(b)) return null;
    return cuenta ? falta : 'Escoge la cuenta de la empresa.';
  });

  readonly pesos = pesos;
  readonly aEntregar = aEntregar;
  readonly saleDinero = saleDinero;
  readonly accionDeLaBaja = accionDeLaBaja;
  readonly liquidacionEnPalabras = liquidacionEnPalabras;
  readonly bajaEnPalabras = bajaEnPalabras;
  readonly desenlaceDeLaBaja = desenlaceDeLaBaja;
  readonly diaMesHoraMx = diaMesHoraMx;

  abrirEntregar(b: BajaHttp): void {
    this.elegida.set(b);
    this.cuenta.set(cuentaPropuesta(this.cuentas(), this.ultimaCuenta()));
    this.referencia.set('');
    this.errorDlg.set('');
    this.dlg.set('entregar');
  }

  abrirCancelar(b: BajaHttp): void {
    this.elegida.set(b);
    this.motivo.set('');
    this.errorDlg.set('');
    this.dlg.set('cancelar');
  }

  cerrarDialogo(): void {
    if (this.guardando()) return;
    this.dlg.set(null);
  }

  entregar(): void {
    const b = this.elegida();
    if (!b || this.faltaParaEntregar() || this.guardando()) return;
    const dinero = saleDinero(b);
    const cuenta = dinero ? this.cuenta() : null;
    this.guardando.set(true);   // síncrono: el doble clic no manda dos
    this.svc.entregarBaja(b.folio, cuenta, dinero ? normalizarReferencia(this.referencia()) : '').subscribe({
      next: (r) => { if (cuenta) this.recordarCuenta(cuenta); this.resuelto(r); },
      error: (e: HttpErrorResponse) => this.fallo(e, 'entregar la liquidación'),
    });
  }

  cancelar(): void {
    const b = this.elegida();
    const motivo = this.motivo().trim();
    if (!b || !motivo || this.guardando()) return;
    this.guardando.set(true);
    this.svc.cancelarBaja(b.folio, motivo).subscribe({
      next: (r) => this.resuelto(r),
      error: (e: HttpErrorResponse) => this.fallo(e, 'cancelar la liquidación'),
    });
  }

  resuelto(r: ResultadoDeBajaHttp): void {
    this.guardando.set(false);
    this.despues.set(r.bandeja);
    this.cargadoEl.set(new Date().toISOString());
    this.hecho.set(r.hecho);
    this.dlg.set(null);
    this.elegida.set(null);   // un Enter tardío ya no tiene a quién: no se manda dos veces
    const siguiente = this.porEntregar().find((f) => !f.razon);
    setTimeout(() => this.enfocar(siguiente ? 'bj-ent-' + siguiente.b.folio : 'bj-hecho'));
  }

  private fallo(e: HttpErrorResponse, que: string): void {
    this.guardando.set(false);
    this.errorDlg.set(motivoHttp(e, que));
    this.despues.set(null);
    this.res.reload();
  }

  enfocarDialogo(): void {
    const b = this.elegida();
    if (b && saleDinero(b)) this.enfocar(this.cuenta() ? 'bj-ref' : 'bj-cuenta');
  }

  private ultimaCuenta(): string | null {
    try { return this.doc.defaultView?.localStorage.getItem(LLAVE_CUENTA) ?? null; } catch { return null; }
  }

  private recordarCuenta(id: string): void {
    try { this.doc.defaultView?.localStorage.setItem(LLAVE_CUENTA, id); } catch { /* sin almacenamiento: se escoge cada vez */ }
  }

  enfocar(id: string): void { this.doc.getElementById(id)?.focus(); }
}
