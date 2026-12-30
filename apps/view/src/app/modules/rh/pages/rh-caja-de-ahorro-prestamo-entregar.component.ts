import { ChangeDetectionStrategy, Component, computed, inject, signal, viewChild } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { rxResource } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { RadioButtonModule } from 'primeng/radiobutton';
import { SelectModule } from 'primeng/select';
import { TableModule } from 'primeng/table';
import type { BandejaDeEntregaHttp, PrestamoHttp, ResultadoDeEntregaHttp } from '@megadulces/contracts';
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
import { sumaDeImportes, venceEnPalabras } from '../caja-de-ahorro-autorizar-formato';
import {
  type FilaDeTransferencia, REFERENCIA_MAXIMA, cifrasDeEntrega, cuentaPropuesta, faltaEnLaReferencia, filasConfirmadas, filasSinConfirmar,
  normalizarReferencia, porQueNoSeEntrega,
} from '../caja-de-ahorro-entregar-formato';
import { cifraDeLaCaja, tieneEfectivo } from '../caja-de-ahorro-efectivo-formato';
import { RhCajaDeAhorroCajaEfectivoComponent } from '../components/rh-caja-de-ahorro-caja-efectivo.component';

/** Las filas: el préstamo y lo que la tabla ordena, ya calculado (ordenar el texto de un importe no sirve). */
interface FilaPorEntregar { p: PrestamoHttp; nombre: string; importe: number; vence: string; razon: string | null; efectivo: boolean }
interface FilaVencida { p: PrestamoHttp; nombre: string; importe: number; vence: string }

/** Dónde se recuerda la última cuenta de la empresa que usó esta persona: lo que ya se sabe no se pide otra vez. */
const LLAVE_CUENTA = 'cah.entrega.cuenta';

/**
 * `[CAH.1.4b]` **Entregar préstamos** de la caja de ahorro.
 *
 * Tipo de pantalla: **`bandeja`** (`docs/TIPOS_DE_PANTALLA.md`). La pregunta que cierra, en una
 * oración: **«¿qué entregas de préstamos tengo pendientes?»** — marcar la transferencia y confirmarla
 * en el banco son el mismo acto, entregar, en dos tiempos (opción A, Edgar 2026-12-27).
 *
 * ── Las cinco preguntas (skill `diseno` §0b), contestadas ANTES de la plantilla ──────────────
 *
 * 1. **Ve, en orden:** cuántos esperan entrega y cuándo vence el primero, cuántas transferencias faltan
 *    por confirmar en el banco (en rojo si alguna no aparece) y cuántos vencieron; luego los préstamos
 *    por entregar, el que vence primero arriba, con Entregar en la fila; luego las transferencias sin
 *    confirmar, lo que no aparece primero; luego los vencidos; al final lo confirmado del último mes.
 * 2. **No ve:** la cuenta de nómina de la persona (la Suite no guarda CLABE), la firma del aval, el
 *    interés por semana; los préstamos por autorizar (son de Finanzas, en su bandeja).
 * 3. **Alcance:** Entregar abre un resumen con la cuenta de la empresa (propone la última que usó quien
 *    entrega) y la referencia del banco; Confirmar muestra la transferencia junto a los movimientos que
 *    la pueden ser y se escoge uno; Marcar vencido pide confirmación. Cada fila que no se puede entregar
 *    dice por qué. Las tablas se ordenan por importe y fecha y suman su importe. Al resolver una, el foco
 *    pasa a la siguiente. Celular: las tablas se apilan.
 * 4. **Ligas:** viene de «Préstamos por autorizar» (el folio en la fila); el movimiento del banco es el
 *    del estado de cuenta de Finanzas (fecha y concepto en la fila); va al cobro por nómina.
 * 5. **Le toca:** sí, a Tesorería con `HR_CAJA_AHORRO_PRESTAMO_ENTREGAR`. Sin la llave, la pantalla
 *    lo dice y no lee nada.
 *
 * ⛔ El servidor revisa todo otra vez (quién, la vigencia, que la cuenta sea de la empresa, que el
 * movimiento sea de esa cuenta, de salida, por ese importe y en esas fechas) y la base lo vuelve a frenar.
 * `[CAH.1.4e]` En efectivo, con motivo, desde la caja de la caja de ahorro (aparte de Caja General): la
 * sección «Caja de efectivo» cobra el cheque, regresa lo que sobra y arquea; la fila del préstamo cuyo
 * efectivo ya está en la caja cambia «Entregar» por «En efectivo».
 * `[CAH.1.8]` «Sin confirmar» y «Confirmadas» traen también las transferencias de las bajas y de cada socio
 * en el cierre: la misma confirmación, con la misma regla y el mismo diálogo. La fila dice qué es (préstamo,
 * baja o cierre) junto al folio. Un movimiento del banco atestigua UNA sola cosa: el que ya es de un préstamo,
 * de una baja, de un cierre o de un envío al fondo no se ofrece otra vez.
 */
@Component({
  selector: 'app-rh-caja-de-ahorro-prestamo-entregar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule, RouterLink, ButtonModule, DialogModule, InputTextModule, RadioButtonModule, SelectModule, TableModule,
    LoadStateComponent, FreshnessPillComponent, MetricStripComponent, RhCajaDeAhorroCajaEfectivoComponent,
  ],
  template: `
    <section class="surf-page pe-page">
      <header class="surf-page-head">
        <div>
          <h1 id="pe-titulo" tabindex="-1">Entregar préstamos</h1>
          <p class="pe-sub">Caja de ahorro. Marca la transferencia al hacerla; se confirma con el estado de cuenta cuando llega.
            Aquí se confirman también las transferencias de las bajas y de los cierres.</p>
        </div>
        @if (puede) {
          <app-freshness-pill measures="fetch" [since]="cargadoEl()" [staleAfterSec]="900" />
        }
      </header>

      @if (!puede) {
        <p class="pe-aviso" role="status">
          <i class="pi pi-lock" aria-hidden="true"></i>
          <span>No tienes la llave para entregar préstamos. Los entrega Tesorería.
            Para ver los que esperan autorización, ve a <a routerLink="/rh/caja-de-ahorro/prestamos/autorizar">Préstamos por autorizar</a>.</span>
        </p>
      } @else {
        @if (hecho(); as h) {
          <p id="pe-hecho" class="pe-hecho" role="status" tabindex="-1">
            <i class="pi pi-check-circle" aria-hidden="true"></i><span>{{ h }}</span>
          </p>
        }

        <app-metric-strip [items]="cifras()" ariaLabel="Entregas de préstamos" />

        <app-load-state [loading]="res.isLoading() && !bandeja()" [error]="error()" [isEmpty]="false" (retry)="res.reload()">
          @if (bandeja(); as b) {
            <section class="dt-scope pe-bloque" aria-labelledby="pe-h-por">
              <h2 id="pe-h-por" class="pe-h2">Por entregar <span class="pe-n">{{ porEntregar().length }}</span></h2>
              @if (!porEntregar().length) {
                <p class="pe-vacio">Nada por entregar. Lo que Finanzas autoriza aparece aquí.</p>
              } @else {
                <p-table [value]="porEntregar()" dataKey="p.folio" size="small"
                         class="surf-table surf-table--plain dt-stack" [tableStyle]="{ 'min-width': '48rem' }">
                  <ng-template #header>
                    <tr>
                      <th scope="col" pSortableColumn="nombre">Para quién <p-sort-icon field="nombre" /></th>
                      <th scope="col" class="comm-num" pSortableColumn="importe">Se le transfiere <p-sort-icon field="importe" /></th>
                      <th scope="col">Autorizó</th>
                      <th scope="col" pSortableColumn="vence">Hasta cuándo vale <p-sort-icon field="vence" /></th>
                      <th scope="col" class="pe-acc"><span class="sr-only">Acciones</span></th>
                    </tr>
                  </ng-template>
                  <ng-template #body let-f>
                    <tr>
                      <td role="cell" class="dt-id">
                        <span class="pe-nombre">{{ f.p.nombre }}</span>
                        <span class="pe-de">{{ f.p.employeeCode }} · {{ f.p.folio }}</span>
                      </td>
                      <td role="cell" data-label="Se le transfiere" class="comm-num">{{ pesos(f.p.importeMinor) }}</td>
                      <td role="cell" data-label="Autorizó">{{ f.p.autorizadoPor ?? 'Usuario que ya no existe' }}</td>
                      <td role="cell" data-label="Hasta cuándo vale">{{ venceEnPalabras(f.p.autorizacionVence) }}</td>
                      <td role="cell" class="pe-acc dt-actions">
                        @if (f.efectivo) {
                          <button pButton type="button" size="small" [id]="'pe-ent-' + f.p.folio"
                                  [disabled]="!!f.razon || guardando()" (click)="cajaEfectivo()?.abrirEfectivo(f.p)"
                                  [attr.aria-describedby]="f.razon ? 'pe-razon-' + f.p.folio : null">En efectivo</button>
                          <span class="pe-de">Su efectivo ya está en la caja.</span>
                        } @else {
                        <button pButton type="button" size="small" [id]="'pe-ent-' + f.p.folio"
                                [disabled]="!!f.razon || guardando()" (click)="abrirEntregar(f.p)"
                                [attr.aria-describedby]="f.razon ? 'pe-razon-' + f.p.folio : null">Entregar</button>
                        <button pButton type="button" size="small" [text]="true" [id]="'pe-efe-' + f.p.folio"
                                [disabled]="!!f.razon || guardando() || !hayTestigo()" (click)="cajaEfectivo()?.abrirCheque(f.p.folio)"
                                [attr.aria-describedby]="f.razon ? 'pe-razon-' + f.p.folio : null">En efectivo…</button>
                        }
                        @if (f.razon) { <span class="pe-razon" [id]="'pe-razon-' + f.p.folio">{{ f.razon }}</span> }
                      </td>
                    </tr>
                  </ng-template>
                  <ng-template #footer>
                    <tr class="pe-total dt-total">
                      <td role="cell"><span class="pe-nombre">Total</span></td>
                      <td role="cell" data-label="Se le transfiere" class="comm-num">{{ pesos(totalPor().minor) }}</td>
                      <td role="cell" colspan="3"></td>
                    </tr>
                  </ng-template>
                </p-table>
              }
            </section>

            <app-rh-caja-de-ahorro-caja-efectivo [bandeja]="b" (resuelto)="resuelto($event)" (fallo)="releer()" />

            <section class="dt-scope pe-bloque" aria-labelledby="pe-h-sin">
              <h2 id="pe-h-sin" class="pe-h2">Sin confirmar en el banco <span class="pe-n">{{ sinConfirmar().length }}</span></h2>
              @if (!sinConfirmar().length) {
                <p class="pe-vacio">Ninguna. Una transferencia marcada espera aquí hasta que se confirma con su movimiento.</p>
              } @else {
                <p-table [value]="sinConfirmar()" dataKey="id" size="small"
                         class="surf-table surf-table--plain dt-stack" [tableStyle]="{ 'min-width': '56rem' }">
                  <ng-template #header>
                    <tr>
                      <th scope="col" pSortableColumn="nombre">Para quién <p-sort-icon field="nombre" /></th>
                      <th scope="col" class="comm-num" pSortableColumn="importe">Importe sin IVA <p-sort-icon field="importe" /></th>
                      <th scope="col" pSortableColumn="entregadoEl">Transferencia <p-sort-icon field="entregadoEl" /></th>
                      <th scope="col">En el banco</th>
                      <th scope="col" class="pe-acc"><span class="sr-only">Acciones</span></th>
                    </tr>
                  </ng-template>
                  <ng-template #body let-f>
                    <tr>
                      <td role="cell" class="dt-id">
                        <span class="pe-nombre">{{ f.e.nombre }}</span>
                        <span class="pe-de">{{ f.e.employeeCode }} · {{ f.que }} {{ f.e.folio }}</span>
                      </td>
                      <td role="cell" data-label="Importe sin IVA" class="comm-num">{{ pesos(f.e.importeMinor) }}</td>
                      <td role="cell" data-label="Transferencia">
                        {{ f.e.cuentaNombre ?? 'Cuenta que ya no existe' }} · {{ f.e.referencia }}
                        <span class="pe-de">{{ diaMesHoraMx(f.e.entregadoEl) }} · {{ f.e.entregadoPor ?? 'Usuario que ya no existe' }}</span>
                      </td>
                      <td role="cell" data-label="En el banco" [class]="'pe-liga pe-liga--' + f.liga.tono">
                        @if (f.liga.tono === 'alarma') { <i class="pi pi-exclamation-triangle" aria-hidden="true"></i> }
                        {{ f.liga.texto }}
                      </td>
                      <td role="cell" class="pe-acc dt-actions">
                        @if (f.e.candidatos.length) {
                          <button pButton type="button" size="small" [id]="'pe-lig-' + f.domId"
                                  [disabled]="guardando()" (click)="abrirLigar(f)">Confirmar</button>
                        }
                      </td>
                    </tr>
                  </ng-template>
                  <ng-template #footer>
                    <tr class="pe-total dt-total">
                      <td role="cell"><span class="pe-nombre">Total</span></td>
                      <td role="cell" data-label="Importe sin IVA" class="comm-num">{{ pesos(totalSin().minor) }}</td>
                      <td role="cell" colspan="3"></td>
                    </tr>
                  </ng-template>
                </p-table>
              }
            </section>

            @if (vencidos().length) {
              <section class="dt-scope pe-bloque" aria-labelledby="pe-h-ven">
                <h2 id="pe-h-ven" class="pe-h2">Vencidos sin entregar <span class="pe-n">{{ vencidos().length }}</span></h2>
                <p-table [value]="vencidos()" dataKey="p.folio" size="small"
                         class="surf-table surf-table--plain dt-stack" [tableStyle]="{ 'min-width': '40rem' }">
                  <ng-template #header>
                    <tr>
                      <th scope="col" pSortableColumn="nombre">Para quién <p-sort-icon field="nombre" /></th>
                      <th scope="col" class="comm-num" pSortableColumn="importe">Importe sin IVA <p-sort-icon field="importe" /></th>
                      <th scope="col" pSortableColumn="vence">Venció <p-sort-icon field="vence" /></th>
                      <th scope="col" class="pe-acc"><span class="sr-only">Acciones</span></th>
                    </tr>
                  </ng-template>
                  <ng-template #body let-f>
                    <tr>
                      <td role="cell" class="dt-id">
                        <span class="pe-nombre">{{ f.p.nombre }}</span>
                        <span class="pe-de">{{ f.p.employeeCode }} · {{ f.p.folio }}</span>
                      </td>
                      <td role="cell" data-label="Importe sin IVA" class="comm-num">{{ pesos(f.p.importeMinor) }}</td>
                      <td role="cell" data-label="Venció">{{ venceEnPalabras(f.p.autorizacionVence) }}</td>
                      <td role="cell" class="pe-acc dt-actions">
                        <button pButton type="button" size="small" severity="secondary" [id]="'pe-ven-' + f.p.folio"
                                [disabled]="guardando()" (click)="abrirVencer(f.p)">Marcar vencido</button>
                      </td>
                    </tr>
                  </ng-template>
                  <ng-template #footer>
                    <tr class="pe-total dt-total">
                      <td role="cell"><span class="pe-nombre">Total</span></td>
                      <td role="cell" data-label="Importe sin IVA" class="comm-num">{{ pesos(totalVen().minor) }}</td>
                      <td role="cell" colspan="2"></td>
                    </tr>
                  </ng-template>
                </p-table>
              </section>
            }

            <section class="dt-scope pe-bloque" aria-labelledby="pe-h-con">
              <h2 id="pe-h-con" class="pe-h2">Confirmadas en los últimos {{ b.diasDeRecientes }} días <span class="pe-n">{{ confirmados().length }}</span></h2>
              @if (!confirmados().length) {
                <p class="pe-vacio">Ninguna todavía.</p>
              } @else {
                <p-table [value]="confirmados()" dataKey="id" size="small"
                         class="surf-table surf-table--plain dt-stack" [tableStyle]="{ 'min-width': '52rem' }">
                  <ng-template #header>
                    <tr>
                      <th scope="col" pSortableColumn="nombre">Para quién <p-sort-icon field="nombre" /></th>
                      <th scope="col" class="comm-num" pSortableColumn="importe">Importe sin IVA <p-sort-icon field="importe" /></th>
                      <th scope="col" pSortableColumn="entregadoEl">Transferencia <p-sort-icon field="entregadoEl" /></th>
                      <th scope="col">Movimiento del banco</th>
                    </tr>
                  </ng-template>
                  <ng-template #body let-f>
                    <tr>
                      <td role="cell" class="dt-id">
                        <span class="pe-nombre">{{ f.e.nombre }}</span>
                        <span class="pe-de">{{ f.e.employeeCode }} · {{ f.que }} {{ f.e.folio }}</span>
                      </td>
                      <td role="cell" data-label="Importe sin IVA" class="comm-num">{{ pesos(f.e.importeMinor) }}</td>
                      <td role="cell" data-label="Transferencia">
                        {{ f.e.cuentaNombre ?? 'Cuenta que ya no existe' }} · {{ f.e.referencia }}
                        <span class="pe-de">{{ diaMesHoraMx(f.e.entregadoEl) }} · {{ f.e.entregadoPor ?? 'Usuario que ya no existe' }}</span>
                      </td>
                      <td role="cell" data-label="Movimiento del banco">
                        {{ f.e.movimiento ? fechaLarga(f.e.movimiento.fecha) + ' · ' + f.e.movimiento.concepto : 'Confirmada' }}
                        <span class="pe-de">confirmó {{ f.e.ligadoPor ?? 'un usuario que ya no existe' }}</span>
                      </td>
                    </tr>
                  </ng-template>
                  <ng-template #footer>
                    <tr class="pe-total dt-total">
                      <td role="cell"><span class="pe-nombre">Total</span></td>
                      <td role="cell" data-label="Importe sin IVA" class="comm-num">{{ pesos(totalCon().minor) }}</td>
                      <td role="cell" colspan="2"></td>
                    </tr>
                  </ng-template>
                </p-table>
              }
              <p class="pe-nota">Se transfiere a la cuenta de nómina de la persona, desde una cuenta de la empresa; en efectivo sólo con
                motivo, desde la caja de la caja de ahorro. Los importes no llevan impuestos.</p>
            </section>

            <section class="dt-scope pe-bloque" aria-labelledby="pe-h-efe">
              <h2 id="pe-h-efe" class="pe-h2">Entregados en efectivo en los últimos {{ b.diasDeRecientes }} días <span class="pe-n">{{ enEfectivo().length }}</span></h2>
              @if (!enEfectivo().length) {
                <p class="pe-vacio">Ninguno.</p>
              } @else {
                <p-table [value]="enEfectivo()" dataKey="e.folio" size="small"
                         class="surf-table surf-table--plain dt-stack" [tableStyle]="{ 'min-width': '52rem' }">
                  <ng-template #header>
                    <tr>
                      <th scope="col" pSortableColumn="nombre">Para quién <p-sort-icon field="nombre" /></th>
                      <th scope="col" class="comm-num" pSortableColumn="importe">Importe sin IVA <p-sort-icon field="importe" /></th>
                      <th scope="col" pSortableColumn="entregadoEl">Entregó <p-sort-icon field="entregadoEl" /></th>
                      <th scope="col">Por qué en efectivo</th>
                    </tr>
                  </ng-template>
                  <ng-template #body let-f>
                    <tr>
                      <td role="cell" class="dt-id">
                        <span class="pe-nombre">{{ f.e.nombre }}</span>
                        <span class="pe-de">{{ f.e.employeeCode }} · {{ f.e.folio }}</span>
                      </td>
                      <td role="cell" data-label="Importe sin IVA" class="comm-num">{{ pesos(f.e.importeMinor) }}</td>
                      <td role="cell" data-label="Entregó">
                        {{ f.e.entregadoPor ?? 'Usuario que ya no existe' }}
                        <span class="pe-de">{{ diaMesHoraMx(f.e.entregadoEl) }} · testigo {{ f.e.testigo ?? 'que ya no existe' }}</span>
                      </td>
                      <td role="cell" data-label="Por qué en efectivo">{{ f.e.motivo }}</td>
                    </tr>
                  </ng-template>
                  <ng-template #footer>
                    <tr class="pe-total dt-total">
                      <td role="cell"><span class="pe-nombre">Total</span></td>
                      <td role="cell" data-label="Importe sin IVA" class="comm-num">{{ pesos(totalEfe()) }}</td>
                      <td role="cell" colspan="2"></td>
                    </tr>
                  </ng-template>
                </p-table>
              }
            </section>
          }
        </app-load-state>
      }

      <p-dialog [visible]="dlg() === 'entregar'" (visibleChange)="!$event && cerrarDialogo()" [modal]="true"
                [header]="'Entregar ' + (elegido()?.folio ?? '')" [style]="{ width: '32rem' }" [draggable]="false"
                [closeOnEscape]="!guardando()" (onShow)="enfocar(cuenta() ? 'pe-ref' : 'pe-cuenta')">
        @if (elegido(); as p) {
          <div class="pe-dlg">
            <dl class="pe-cuenta">
              <div class="pe-renglon"><dt>Para</dt><dd>{{ p.nombre }} · {{ p.employeeCode }}</dd></div>
              <div class="pe-renglon pe-fuerte"><dt>Se le transfiere</dt><dd>{{ pesos(p.importeMinor) }}</dd></div>
              <div class="pe-renglon"><dt>A</dt><dd>su cuenta de nómina</dd></div>
              <div class="pe-renglon"><dt>La autorización</dt><dd>{{ venceEnPalabras(p.autorizacionVence) }}</dd></div>
            </dl>
            <label for="pe-cuenta">De qué cuenta de la empresa salió</label>
            <p-select inputId="pe-cuenta" [options]="cuentas()" optionLabel="nombre" optionValue="id" appendTo="body"
                      placeholder="Escoge la cuenta" [ngModel]="cuenta()" (ngModelChange)="cuenta.set($event)" />
            <label for="pe-ref">Referencia del banco</label>
            <input pInputText id="pe-ref" type="text" autocomplete="off" enterkeyhint="done" [attr.maxlength]="referenciaMaxima + 20"
                   [ngModel]="referencia()" (ngModelChange)="referencia.set($event)" (keydown.enter)="entregar()"
                   aria-describedby="pe-ref-ayuda" />
            <span id="pe-ref-ayuda" class="pe-nota">La que da el banco al transferir (clave de rastreo o número de operación). Con ella se busca en el estado de cuenta.</span>
            <p class="pe-nota">Marca la entrega sólo después de transferir: desde ese momento el préstamo cuenta como entregado.</p>
            @if (errorDlg(); as e) { <p class="pe-error" role="alert">{{ e }}</p> }
          </div>
        }
        <ng-template #footer>
          <span class="pe-porque">{{ faltaParaEntregar() ?? '' }}</span>
          <button pButton type="button" [text]="true" severity="secondary" [disabled]="guardando()" (click)="cerrarDialogo()">Volver</button>
          <button pButton type="button" [disabled]="!!faltaParaEntregar() || guardando()" [loading]="guardando()" (click)="entregar()">Ya transferí</button>
        </ng-template>
      </p-dialog>

      <p-dialog [visible]="dlg() === 'ligar'" (visibleChange)="!$event && cerrarDialogo()" [modal]="true"
                [header]="'Confirmar en el banco · ' + (filaElegida()?.que ?? '') + ' ' + (filaElegida()?.e.folio ?? '')"
                [style]="{ width: '34rem' }" [draggable]="false" [closeOnEscape]="!guardando()">
        @if (filaElegida()?.e; as e) {
          <div class="pe-dlg">
            <dl class="pe-cuenta">
              <div class="pe-renglon"><dt>Se marcó</dt><dd>{{ pesos(e.importeMinor) }} a {{ e.nombre }}</dd></div>
              <div class="pe-renglon"><dt>Desde</dt><dd>{{ e.cuentaNombre }} · {{ e.referencia }}</dd></div>
              <div class="pe-renglon"><dt>El</dt><dd>{{ diaMesHoraMx(e.entregadoEl) }}</dd></div>
            </dl>
            <fieldset class="pe-opciones">
              <legend>Cuál movimiento del estado de cuenta es</legend>
              @for (m of e.candidatos; track m.movimientoId) {
                <div class="pe-opcion">
                  <p-radiobutton [inputId]="'pe-m-' + m.movimientoId" name="pe-mov" [value]="m.movimientoId"
                                 [ngModel]="movimiento()" (ngModelChange)="movimiento.set($event)" />
                  <label [for]="'pe-m-' + m.movimientoId">
                    {{ fechaLarga(m.fecha) }} · {{ pesos(m.centavos) }}
                    <span class="pe-de">{{ m.concepto || 'Sin concepto' }}</span>
                  </label>
                </div>
              }
            </fieldset>
            <p class="pe-nota">Compara el concepto con la referencia. Se confirma una vez y no se cambia.</p>
            @if (errorDlg(); as err) { <p class="pe-error" role="alert">{{ err }}</p> }
          </div>
        }
        <ng-template #footer>
          <button pButton type="button" [text]="true" severity="secondary" [disabled]="guardando()" (click)="cerrarDialogo()">Volver</button>
          <button pButton type="button" [disabled]="!movimiento() || guardando()" [loading]="guardando()" (click)="ligar()">Es éste</button>
        </ng-template>
      </p-dialog>

      <p-dialog [visible]="dlg() === 'vencer'" (visibleChange)="!$event && cerrarDialogo()" [modal]="true"
                [header]="'Marcar vencido ' + (elegido()?.folio ?? '')" [style]="{ width: '28rem' }" [draggable]="false"
                [closeOnEscape]="!guardando()">
        @if (elegido(); as p) {
          <div class="pe-dlg">
            <p class="pe-texto">La autorización del préstamo de {{ p.nombre }} por {{ pesos(p.importeMinor) }}
              {{ venceEnPalabras(p.autorizacionVence).toLowerCase() }} y no salió dinero.</p>
            <p class="pe-nota">Queda vencido con tu nombre y el fondo lo vuelve a contar como disponible. Si todavía lo necesita, se pide otra vez.</p>
            @if (errorDlg(); as e) { <p class="pe-error" role="alert">{{ e }}</p> }
          </div>
        }
        <ng-template #footer>
          <button pButton type="button" [text]="true" severity="secondary" [disabled]="guardando()" (click)="cerrarDialogo()">Volver</button>
          <button pButton type="button" [disabled]="guardando()" [loading]="guardando()" (click)="vencer()">Marcar vencido</button>
        </ng-template>
      </p-dialog>
    </section>
  `,
  styles: [`
    :host { display: block; container-type: inline-size; }
    .pe-page { display: flex; flex-direction: column; gap: var(--sp-4); min-height: 0; }
    .pe-sub { margin: var(--sp-1) 0 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .pe-aviso { display: flex; gap: var(--sp-2); align-items: flex-start; margin: 0; padding: var(--sp-3); max-width: 44rem;
                border: 1px solid var(--border-color); border-radius: var(--r-md); font-size: var(--fs-sm); color: var(--fg-1); }
    .pe-hecho { display: flex; gap: var(--sp-2); align-items: flex-start; margin: 0; padding: var(--sp-3);
                border: 1px solid var(--border-color); border-radius: var(--r-md); font-size: var(--fs-sm);
                background: var(--ok-soft-bg); color: var(--ok-soft-fg); }
    .pe-bloque { display: flex; flex-direction: column; gap: var(--sp-2); min-width: 0; }
    .pe-h2 { margin: var(--sp-2) 0 0; font-size: var(--fs-h3); font-weight: var(--fw-medium); color: var(--fg-1); }
    .pe-n { margin-left: var(--sp-1); font-size: var(--fs-sm); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .pe-vacio { margin: 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .pe-nombre { display: block; font-weight: var(--fw-medium); color: var(--fg-1); }
    .pe-de { display: block; font-size: var(--fs-xs); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .pe-acc { width: 11rem; }
    .pe-razon { display: block; margin-top: var(--sp-1); font-size: var(--fs-xs); color: var(--bad-fg); }
    .pe-liga { font-size: var(--fs-sm); max-width: 24rem; }
    .pe-liga--ok { color: var(--fg-2); }
    .pe-liga--espera { color: var(--text-muted); }
    .pe-liga--accion { color: var(--fg-1); font-weight: var(--fw-medium); }
    .pe-liga--alarma { color: var(--bad-fg); font-weight: var(--fw-medium); }
    .pe-nota { margin: 0; font-size: var(--fs-xs); color: var(--text-muted); max-width: 60rem; }
    .pe-texto { margin: 0; font-size: var(--fs-sm); color: var(--fg-1); }
    .pe-dlg { display: flex; flex-direction: column; gap: var(--sp-2); }
    .pe-dlg label { font-size: var(--fs-sm); color: var(--fg-2); }
    .pe-dlg input, .pe-dlg p-select { width: 100%; }
    .pe-cuenta { margin: 0 0 var(--sp-2); display: flex; flex-direction: column; gap: var(--sp-1); }
    .pe-renglon { display: flex; justify-content: space-between; gap: var(--sp-3); font-size: var(--fs-sm); color: var(--fg-2); }
    .pe-renglon dt { margin: 0; }
    .pe-renglon dd { margin: 0; text-align: right; font-variant-numeric: tabular-nums; color: var(--fg-1); }
    .pe-fuerte { font-weight: var(--fw-medium); }
    .pe-opciones { margin: 0; padding: 0; border: 0; display: flex; flex-direction: column; gap: var(--sp-2); }
    .pe-opciones legend { margin-bottom: var(--sp-1); font-size: var(--fs-sm); color: var(--fg-2); }
    .pe-opcion { display: flex; gap: var(--sp-2); align-items: flex-start; }
    .pe-opcion label { color: var(--fg-1); font-variant-numeric: tabular-nums; }
    .pe-error { margin: 0; font-size: var(--fs-xs); color: var(--bad-fg); }
    .pe-porque { font-size: var(--fs-sm); color: var(--text-muted); }
  `],
})
export class RhCajaDeAhorroPrestamoEntregarComponent {
  private readonly svc = inject(CajaDeAhorroService);
  private readonly perms = inject(PermissionsService);
  private readonly doc = inject(DOCUMENT);

  readonly puede = this.perms.has(Permission.HR_CAJA_AHORRO_PRESTAMO_ENTREGAR);
  /** Cuándo se leyó lo que se ve (hora del navegador): la bandeja cambia cuando Finanzas autoriza o llega el banco. */
  readonly cargadoEl = signal<string | null>(null);

  readonly res = rxResource({
    // Sin la llave no se lee: el servidor contestaría 403 y la pantalla ya dice por qué.
    params: () => (this.puede ? true : undefined),
    stream: () => this.svc.bandejaDeEntrega().pipe(tap(() => this.cargadoEl.set(new Date().toISOString()))),
  });
  /** Lo que devolvió la última acción: así no hace falta volver a leer. */
  private readonly despues = signal<BandejaDeEntregaHttp | null>(null);
  readonly bandeja = computed<BandejaDeEntregaHttp | null>(() => {
    const d = this.despues();
    const leida = this.res.hasValue() ? this.res.value() ?? null : null;   // se lee SIEMPRE: si no, no recalcula
    return d ?? leida;
  });
  readonly error = computed(() => {
    const e = this.res.error() as HttpErrorResponse | undefined;
    return e ? motivoHttp(e, 'leer los préstamos por entregar') : null;
  });

  readonly cifras = computed(() => [...cifrasDeEntrega(this.bandeja()), ...cifraDeLaCaja(this.bandeja()?.caja)]);
  /** Sin testigo con llave no se empieza un efectivo: el dinero se quedaría en la caja. */
  readonly hayTestigo = computed(() => (this.bandeja()?.caja?.testigos.length ?? 0) > 0);
  readonly enEfectivo = computed(() =>
    (this.bandeja()?.enEfectivo ?? []).map((e) => ({ e, nombre: e.nombre, importe: Number(e.importeMinor), entregadoEl: e.entregadoEl })));
  readonly totalEfe = computed(() => String(this.enEfectivo().reduce((s, f) => s + f.importe, 0)));
  readonly porEntregar = computed<FilaPorEntregar[]>(() =>
    (this.bandeja()?.porEntregar ?? []).map((p) => ({
      p, nombre: p.nombre, importe: Number(p.importeMinor), vence: p.autorizacionVence ?? '', razon: porQueNoSeEntrega(p),
      efectivo: tieneEfectivo(p.folio, this.bandeja()?.caja),
    })));
  readonly cajaEfectivo = viewChild(RhCajaDeAhorroCajaEfectivoComponent);
  // [CAH.1.8] Préstamos y liquidaciones (bajas y cierres) juntos: es la misma confirmación.
  readonly sinConfirmar = computed<FilaDeTransferencia[]>(() => filasSinConfirmar(this.bandeja()));
  readonly confirmados = computed<FilaDeTransferencia[]>(() => filasConfirmadas(this.bandeja()));
  readonly vencidos = computed<FilaVencida[]>(() =>
    (this.bandeja()?.vencidos ?? []).map((p) => ({ p, nombre: p.nombre, importe: Number(p.importeMinor), vence: p.autorizacionVence ?? '' })));
  readonly cuentas = computed(() => [...(this.bandeja()?.cuentas ?? [])]);
  readonly totalPor = computed(() => sumaDeImportes(this.porEntregar().map((f) => f.p)));
  readonly totalSin = computed(() => sumaDeImportes(this.sinConfirmar().map((f) => f.e)));
  readonly totalVen = computed(() => sumaDeImportes(this.vencidos().map((f) => f.p)));
  readonly totalCon = computed(() => sumaDeImportes(this.confirmados().map((f) => f.e)));

  // ── Los diálogos ──
  readonly dlg = signal<'entregar' | 'ligar' | 'vencer' | null>(null);
  readonly elegido = signal<PrestamoHttp | null>(null);
  readonly filaElegida = signal<FilaDeTransferencia | null>(null);
  readonly cuenta = signal<string | null>(null);
  readonly referencia = signal('');
  readonly movimiento = signal<string | null>(null);
  readonly errorDlg = signal('');
  readonly guardando = signal(false);
  readonly hecho = signal('');
  readonly referenciaMaxima = REFERENCIA_MAXIMA;

  /** Qué falta para poder marcar la entrega, o `null` si ya se puede. */
  readonly faltaParaEntregar = computed(() => {
    const falta = faltaEnLaReferencia(this.referencia());   // se lee SIEMPRE, antes del corto
    return this.cuenta() ? falta : 'Escoge la cuenta de la empresa.';
  });

  abrirEntregar(p: PrestamoHttp): void {
    this.elegido.set(p);
    this.cuenta.set(cuentaPropuesta(this.cuentas(), this.ultimaCuenta()));
    this.referencia.set('');
    this.errorDlg.set('');
    this.dlg.set('entregar');
  }

  abrirLigar(f: FilaDeTransferencia): void {
    this.filaElegida.set(f);
    this.movimiento.set(f.e.candidatos.length === 1 ? f.e.candidatos[0].movimientoId : null);
    this.errorDlg.set('');
    this.dlg.set('ligar');
  }

  abrirVencer(p: PrestamoHttp): void {
    this.elegido.set(p);
    this.errorDlg.set('');
    this.dlg.set('vencer');
  }

  cerrarDialogo(): void {
    if (this.guardando()) return;
    this.dlg.set(null);
  }

  entregar(): void {
    const p = this.elegido();
    const cuenta = this.cuenta();
    if (!p || !cuenta || this.faltaParaEntregar() || this.guardando()) return;
    this.guardando.set(true);   // síncrono: el doble clic no manda dos
    this.svc.entregarPrestamo(p.folio, cuenta, normalizarReferencia(this.referencia())).subscribe({
      next: (r) => { this.recordarCuenta(cuenta); this.resuelto(r); },
      error: (e: HttpErrorResponse) => this.fallo(e, 'marcar la entrega'),
    });
  }

  ligar(): void {
    const f = this.filaElegida();
    const m = this.movimiento();
    if (!f || !m || this.guardando()) return;
    this.guardando.set(true);
    const pide = f.confirmar.tipo === 'prestamo'
      ? this.svc.ligarPrestamo(f.confirmar.folio, m)
      : this.svc.confirmarTransferencia(f.confirmar.clave, m);
    pide.subscribe({
      next: (r) => this.resuelto(r),
      error: (x: HttpErrorResponse) => this.fallo(x, 'confirmar la transferencia'),
    });
  }

  vencer(): void {
    const p = this.elegido();
    if (!p || this.guardando()) return;
    this.guardando.set(true);
    this.svc.vencerPrestamo(p.folio).subscribe({
      next: (r) => this.resuelto(r),
      error: (e: HttpErrorResponse) => this.fallo(e, 'marcar vencido el préstamo'),
    });
  }

  resuelto(r: ResultadoDeEntregaHttp): void {
    this.guardando.set(false);
    this.despues.set(r.bandeja);
    this.cargadoEl.set(new Date().toISOString());
    this.hecho.set(r.hecho);
    this.dlg.set(null);
    this.elegido.set(null);   // un Enter tardío ya no tiene a quién: no se manda dos veces
    this.filaElegida.set(null);
    // Al resolver uno, el foco pasa al siguiente con trabajo; si no queda ninguno, al aviso.
    const entregar = this.porEntregar().find((f) => !f.razon);
    const confirmar = this.sinConfirmar().find((f) => f.e.candidatos.length);
    const vencido = this.vencidos()[0];
    const id = entregar ? 'pe-ent-' + entregar.p.folio
      : confirmar ? 'pe-lig-' + confirmar.domId
        : vencido ? 'pe-ven-' + vencido.p.folio : 'pe-hecho';
    setTimeout(() => this.enfocar(id));
  }

  private fallo(e: HttpErrorResponse, que: string): void {
    this.guardando.set(false);
    this.errorDlg.set(motivoHttp(e, que));
    this.releer();
  }

  /** Lo más probable tras un error es que algo cambió (otra persona lo entregó, venció): se vuelve a leer. */
  releer(): void {
    this.despues.set(null);
    this.res.reload();
  }

  private ultimaCuenta(): string | null {
    try { return this.doc.defaultView?.localStorage.getItem(LLAVE_CUENTA) ?? null; } catch { return null; }
  }

  private recordarCuenta(id: string): void {
    try { this.doc.defaultView?.localStorage.setItem(LLAVE_CUENTA, id); } catch { /* sin almacenamiento: se escoge cada vez */ }
  }

  enfocar(id: string): void { this.doc.getElementById(id)?.focus(); }

  // Para la plantilla.
  readonly pesos = pesos;
  readonly fechaLarga = fechaLarga;
  readonly diaMesHoraMx = diaMesHoraMx;
  readonly venceEnPalabras = venceEnPalabras;
}
