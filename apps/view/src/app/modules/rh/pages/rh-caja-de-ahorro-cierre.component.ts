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
import type { RenglonDelCierreHttp, ResultadoDelCierreHttp, VistaDelCierreHttp } from '@megadulces/contracts';
import { filtrarPorBusqueda } from '@megadulces/ui-web';
import { tap } from 'rxjs';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { Permission } from '../../../core/constants/permissions';
import { PermissionsService } from '../../../core/services/permissions.service';
import { diaMesHoraMx } from '../../../core/utils/mx-date';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { CajaDeAhorroService } from '../caja-de-ahorro.service';
import { pesos } from '../caja-de-ahorro-formato';
import { aCentavos } from '../sueldo-formato';
import { fechaLarga } from '../caja-de-ahorro-reglas-formato';
import { REFERENCIA_MAXIMA, cuentaPropuesta, faltaEnLaReferencia, normalizarReferencia } from '../caja-de-ahorro-entregar-formato';
import {
  accionDelRenglon, cuentaDelRendimiento, entregaEnPalabras, faltaParaAbrir, faltaParaRegreso, loQueSigue,
  rendimientoExplicado, renglonEnPalabras, saleDineroAlSocio,
} from '../caja-de-ahorro-cierre-formato';

/** Las filas, con lo que la tabla ordena ya calculado (ordenar el texto de un importe no sirve). */
interface FilaDelSocio {
  r: RenglonDelCierreHttp; nombre: string; ahorro: number; parte: number; compensado: number; entrega: number; falta: number;
  /** 0 por entregar, 1 entregado, 2 sin autorizar: lo pendiente arriba. */
  orden: number;
}

/** La misma llave que «Entregar préstamos» y «Bajas por entregar»: la cuenta que ya usó esta persona se propone sola. */
const LLAVE_CUENTA = 'cah.entrega.cuenta';

/**
 * `[CAH.1.5]` **Cierre del ciclo** de la caja de ahorro.
 *
 * Tipo de pantalla: **`detalle`** (`docs/TIPOS_DE_PANTALLA.md`): un solo objeto, el cierre del ciclo. La
 * pregunta que cierra, en una oración: **«¿en qué va el cierre de este ciclo y qué me toca hacer?»**
 *
 * ── Las cinco preguntas (skill `diseno` §0b), contestadas ANTES de la plantilla ──────────────
 *
 * 1. **Ve, en orden:** el folio y su estado en una frase, con lo que sigue y quién lo hace (una sola
 *    acción principal, la de su llave); luego la cuenta del rendimiento renglón por renglón, como se hace a
 *    mano (banco + retenido − deuda + cobrable = lo que el fondo tiene; − ahorrado = rendimiento) y de
 *    dónde sale (lo que explican los préstamos y lo que puso o cobró el banco); al final cada socio: lo
 *    ahorrado, su parte, lo que paga de su préstamo, lo que se le entrega y lo que falta, con su total.
 * 2. **No ve:** el detalle de cada semana (está en Caja de ahorro), el calendario de cada préstamo (Cobro de
 *    préstamos), la cuenta de nómina de nadie (la Suite no guarda CLABE), ni los asientos del libro.
 * 3. **Alcance:** la tabla busca por nombre o número, se ordena por cada importe y suma lo que se ve. Lo
 *    pendiente sale arriba. «Entregar» va en la fila sólo cuando el fondo ya regresó el dinero. Cada paso
 *    dice por qué no se puede si no se puede (la misma persona, un cambio desde que se abrió, una semana
 *    sin registrar). Los cierres cancelados se abren con un clic. Celular: la tabla se apila.
 * 4. **Ligas:** viene de Caja de ahorro (las semanas), de Envíos al fondo (lo retenido), de los préstamos y
 *    de las bajas (lo que el fondo le debe a la empresa); va al libro (el reparto y la entrega se asientan)
 *    y a Cobro de préstamos (lo que su ahorro no cubrió lo cobran Nóminas y el aval).
 * 5. **Le toca:** sí. Abrir, registrar el regreso y entregar, a Tesorería (`HR_CAJA_AHORRO_PRESTAMO_ENTREGAR`:
 *    es dar dinero de la cuenta de la empresa); autorizar, a Finanzas (`HR_CAJA_AHORRO_PRESTAMO_AUTORIZAR`),
 *    y no la misma persona que abrió.
 *
 * `[CAH.1.7]` A quien no cobra por banco, lo suyo se le entrega en efectivo desde la caja de efectivo de
 * «Entregar préstamos»: el renglón remite allá, y mientras su efectivo está en la caja no deja transferir.
 *
 * ⛔ Todavía no: confirmar las transferencias contra el estado de cuenta. Se dice en la pantalla.
 */
@Component({
  selector: 'app-rh-caja-de-ahorro-cierre',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule, RouterLink, ButtonModule, DialogModule, InputTextModule, SelectModule, TableModule, TextareaModule,
    LoadStateComponent, FreshnessPillComponent,
  ],
  template: `
    <section class="surf-page cc-page">
      <header class="surf-page-head">
        <div>
          <h1 id="cc-titulo" tabindex="-1">Cierre del ciclo{{ vista()?.ciclo ? ' ' + vista()!.ciclo!.anio : '' }}</h1>
          <p class="cc-sub">Caja de ahorro. Lo que rindió el fondo se reparte entre los socios según lo que ahorró cada uno; primero se cobra su préstamo y el resto se le entrega.</p>
        </div>
        <app-freshness-pill measures="fetch" [since]="cargadoEl()" [staleAfterSec]="900" />
      </header>

      @if (hecho(); as h) {
        <p id="cc-hecho" class="cc-hecho" role="status" tabindex="-1">
          <i class="pi pi-check-circle" aria-hidden="true"></i><span>{{ h }}</span>
        </p>
      }

      <app-load-state [loading]="res.isLoading() && !vista()" [error]="error()" [isEmpty]="false" (retry)="res.reload()">
        @if (vista(); as v) {
          <section class="cc-estado" [class.cc-alarma]="sigue().tono === 'alarma'" aria-labelledby="cc-h-estado">
            <h2 id="cc-h-estado" class="cc-estado-t">{{ sigue().estado }}</h2>
            <p class="cc-estado-x">{{ sigue().texto }}</p>
            @if (v.cierre; as c) {
              <p class="cc-de">
                Estado de cuenta del {{ fechaLarga(c.fechaDelEstadoDeCuenta) }} · {{ c.referenciaDelEstadoDeCuenta }}
                @if (c.abiertoEl) { · abrió {{ c.abiertoPor ?? 'usuario que ya no existe' }} el {{ diaMesHoraMx(c.abiertoEl) }} }
                @if (c.autorizadoEl) { · autorizó {{ c.autorizadoPor ?? 'usuario que ya no existe' }} el {{ diaMesHoraMx(c.autorizadoEl) }} }
                @if (c.regresoEl) { · el fondo regresó {{ pesos(c.regresoMinor) }} a {{ c.regresoCuentaNombre ?? 'una cuenta que ya no existe' }}, ref. {{ c.regresoReferencia ?? '—' }} }
              </p>
            }
            <div class="cc-acciones">
              @switch (sigue().accion) {
                @case ('abrir') { <button pButton type="button" id="cc-accion" [disabled]="guardando()" (click)="abrirDialogo('abrir')">Abrir el cierre…</button> }
                @case ('autorizar') { <button pButton type="button" id="cc-accion" [disabled]="guardando()" (click)="abrirDialogo('autorizar')">Autorizar…</button> }
                @case ('regreso') { <button pButton type="button" id="cc-accion" [disabled]="guardando()" (click)="abrirDialogo('regreso')">Registrar el regreso del fondo…</button> }
              }
              @if (v.cierre?.estado === 'por_autorizar') {
                <button pButton type="button" id="cc-cancelar" [text]="true" severity="danger" [disabled]="guardando()" (click)="abrirDialogo('cancelar')">Cancelar el cierre…</button>
              }
            </div>
          </section>

          <section class="cc-bloque" aria-labelledby="cc-h-rend">
            <h2 id="cc-h-rend" class="cc-h2">{{ v.cierre ? 'Cuánto rindió el fondo' : 'Lo que ya se sabe, antes del banco' }}</h2>
            <dl class="cc-cuenta">
              @for (p of cuenta(); track p.id) {
                <div class="cc-renglon" [class.cc-fuerte]="p.fuerte" [class.cc-igual]="p.signo === '='">
                  <dt>{{ p.etiqueta }}</dt>
                  <dd><span class="cc-signo" aria-hidden="true">{{ p.signo }}</span>{{ pesos(p.minor) }}</dd>
                </div>
              }
            </dl>
            @if (v.cierre; as c) {
              <p class="cc-texto">{{ rendimientoExplicado(c) }}</p>
            } @else {
              <p class="cc-nota">Falta el saldo del estado de cuenta del fondo al corte: con él se sabe lo que el fondo tiene y cuánto rindió.
                {{ v.antesDelBanco.socios }} {{ v.antesDelBanco.socios === 1 ? 'socio' : 'socios' }}. Los préstamos del ciclo explican {{ pesos(v.antesDelBanco.explicadoMinor) }} de interés y cargos.</p>
            }
          </section>

          @if (v.cierre; as c) {
            <section class="dt-scope cc-bloque" aria-labelledby="cc-h-socios">
              <div class="cc-cabeza">
                <h2 id="cc-h-socios" class="cc-h2">Socios
                  <span class="cc-n">{{ filas().length === todas().length ? todas().length : filas().length + ' de ' + todas().length }}</span>
                  @if (c.estado === 'regresado') { <span class="cc-n">· {{ c.porEntregar }} por entregar</span> }
                </h2>
                <input pInputText type="search" id="cc-buscar" class="cc-buscar" placeholder="Buscar por nombre o número" autocomplete="off"
                       enterkeyhint="search" aria-label="Buscar socio" [ngModel]="buscar()" (ngModelChange)="buscar.set($event)" />
              </div>
              @if (c.estado === 'por_autorizar') {
                <p class="cc-nota">Vista previa: así se reparte si se autoriza hoy. Nada se ha asentado.</p>
              }
              @if (!filas().length) {
                <p class="cc-vacio">Ningún socio coincide con «{{ buscar() }}».</p>
              } @else {
                <p-table [value]="filas()" dataKey="r.employeeCode" size="small" sortField="orden" [sortOrder]="1"
                         class="surf-table surf-table--plain dt-stack" [tableStyle]="{ 'min-width': '60rem' }">
                  <ng-template #header>
                    <tr>
                      <th scope="col" pSortableColumn="nombre">Socio <p-sort-icon field="nombre" /></th>
                      <th scope="col" class="comm-num" pSortableColumn="ahorro">Ahorró <p-sort-icon field="ahorro" /></th>
                      <th scope="col" class="comm-num" pSortableColumn="parte">Su parte <p-sort-icon field="parte" /></th>
                      <th scope="col" class="comm-num" pSortableColumn="compensado">Paga de su préstamo <p-sort-icon field="compensado" /></th>
                      <th scope="col" class="comm-num" pSortableColumn="entrega">Se le entrega <p-sort-icon field="entrega" /></th>
                      <th scope="col" class="comm-num" pSortableColumn="falta">Falta <p-sort-icon field="falta" /></th>
                      <th scope="col" class="cc-acc" pSortableColumn="orden">Entrega <p-sort-icon field="orden" /></th>
                    </tr>
                  </ng-template>
                  <ng-template #body let-f>
                    <tr>
                      <td role="cell" class="dt-id">
                        <span class="cc-nombre">{{ f.r.nombre }}</span>
                        <span class="cc-de">{{ f.r.employeeCode }}@if (f.r.prestamo) { · préstamo {{ f.r.prestamo.folio }} }</span>
                        <span class="cc-frase">{{ renglonEnPalabras(f.r) }}</span>
                      </td>
                      <td role="cell" data-label="Ahorró" class="comm-num">{{ pesos(f.r.ahorroMinor) }}</td>
                      <td role="cell" data-label="Su parte" class="comm-num">{{ pesos(f.r.parteMinor) }}</td>
                      <td role="cell" data-label="Paga de su préstamo" class="comm-num">{{ pesos(f.r.compensadoMinor) }}</td>
                      <td role="cell" data-label="Se le entrega" class="comm-num cc-fuerte">{{ pesos(f.r.aEntregarMinor) }}</td>
                      <td role="cell" data-label="Falta" class="comm-num">{{ pesos(f.r.faltaMinor) }}</td>
                      <td role="cell" class="cc-acc dt-actions" data-label="Entrega">
                        @if (f.r.estado === 'entregado') {
                          <span class="cc-ok"><i class="pi pi-check" aria-hidden="true"></i> Entregado</span>
                          <span class="cc-de">{{ entregaEnPalabras(f.r) }}</span>
                          @if (f.r.entregadoEl) { <span class="cc-de">{{ f.r.entregadoPor ?? 'usuario que ya no existe' }} · {{ diaMesHoraMx(f.r.entregadoEl) }}</span> }
                        } @else if (f.r.estado === 'por_entregar') {
                          @if (f.r.efectivoEnLaCaja) {
                            <span class="cc-de">Su efectivo está en la caja: se entrega desde la caja de efectivo de
                              <a routerLink="/rh/caja-de-ahorro/prestamos/entregar">Entregar préstamos</a>.</span>
                          } @else if (c.estado === 'regresado' && puedeEntregar && c.puedoEntregar) {
                            <button pButton type="button" size="small" [id]="'cc-ent-' + f.r.employeeCode"
                                    [disabled]="guardando()" (click)="abrirEntregar(f.r)">{{ accionDelRenglon(f.r) }}</button>
                          } @else {
                            <span class="cc-de">{{ c.estado === 'autorizado' ? 'Espera el regreso del fondo' : 'Por entregar' }}</span>
                          }
                        } @else {
                          <span class="cc-de">Al autorizar</span>
                        }
                        @if (f.r.noCobraPorBanco && f.r.estado !== 'entregado' && !f.r.efectivoEnLaCaja && saleDineroAlSocio(f.r)) {
                          <span class="cc-aviso-fila">No cobra su nómina por banco: entrégale en efectivo desde la caja de efectivo de
                            <a routerLink="/rh/caja-de-ahorro/prestamos/entregar">Entregar préstamos</a>.</span>
                        }
                      </td>
                    </tr>
                  </ng-template>
                  <ng-template #footer>
                    <tr class="cc-total dt-total">
                      <td role="cell"><span class="cc-nombre">Total{{ filas().length === todas().length ? '' : ' de lo que se ve' }}</span></td>
                      <td role="cell" data-label="Ahorró" class="comm-num">{{ pesos(total().ahorro) }}</td>
                      <td role="cell" data-label="Su parte" class="comm-num">{{ pesos(total().parte) }}</td>
                      <td role="cell" data-label="Paga de su préstamo" class="comm-num">{{ pesos(total().compensado) }}</td>
                      <td role="cell" data-label="Se le entrega" class="comm-num cc-fuerte">{{ pesos(total().entrega) }}</td>
                      <td role="cell" data-label="Falta" class="comm-num">{{ pesos(total().falta) }}</td>
                      <td role="cell"></td>
                    </tr>
                  </ng-template>
                </p-table>
              }
              <p class="cc-nota">Lo que se entrega sale de la cuenta de la empresa, a la que el fondo regresó el dinero en una sola transferencia.
                Lo que su ahorro no cubrió lo cobra Nóminas en <a routerLink="/rh/caja-de-ahorro/prestamos/cobro">Cobro de préstamos</a>, y después su aval.
                A quien no cobra por banco se le entrega en efectivo desde la caja de efectivo de
                <a routerLink="/rh/caja-de-ahorro/prestamos/entregar">Entregar préstamos</a>. Todavía no se confirma con el estado de cuenta.</p>
            </section>
          }

          @if (v.cancelados.length) {
            <details class="cc-cancelados">
              <summary>{{ v.cancelados.length }} {{ v.cancelados.length === 1 ? 'cierre cancelado' : 'cierres cancelados' }} de este ciclo</summary>
              <ul>
                @for (x of v.cancelados; track x.folio) {
                  <li><span class="cc-nombre">{{ x.folio }}</span>
                    <span class="cc-de">rendía {{ pesos(x.rendimiento.rendimientoMinor) }} · canceló {{ x.canceladoPor ?? 'usuario que ya no existe' }}{{ x.canceladoEl ? ' el ' + diaMesHoraMx(x.canceladoEl) : '' }}</span>
                    <span class="cc-frase">{{ x.motivoDeCancelacion }}</span></li>
                }
              </ul>
            </details>
          }
        }
      </app-load-state>

      <!-- Abrir: el saldo del estado de cuenta del fondo -->
      <p-dialog [visible]="dlg() === 'abrir'" (visibleChange)="!$event && cerrarDialogo()" [modal]="true" header="Abrir el cierre"
                [style]="{ width: '34rem' }" [draggable]="false" [closeOnEscape]="!guardando()" (onShow)="enfocar('cc-saldo')">
        <div class="cc-dlg">
          <p class="cc-texto">Con el saldo del estado de cuenta del fondo al corte, la Suite calcula cuánto rindió y lo de cada socio.
            Lo autoriza otra persona de Finanzas.</p>
          <label for="cc-saldo">Saldo del estado de cuenta del fondo</label>
          <input pInputText id="cc-saldo" type="text" inputmode="decimal" autocomplete="off" placeholder="0.00"
                 [ngModel]="saldo()" (ngModelChange)="saldo.set($event)" />
          <label for="cc-fecha">Fecha del estado de cuenta</label>
          <input pInputText id="cc-fecha" type="date" [max]="vista()?.hoy ?? ''" [ngModel]="fecha()" (ngModelChange)="fecha.set($event)" />
          <label for="cc-refec">De qué estado de cuenta sale</label>
          <input pInputText id="cc-refec" type="text" autocomplete="off" placeholder="Banco, cuenta y periodo" maxlength="120"
                 [ngModel]="refEstado()" (ngModelChange)="refEstado.set($event)" (keydown.enter)="abrir()" />
          @if (errorDlg(); as e) { <p class="cc-error" role="alert">{{ e }}</p> }
        </div>
        <ng-template #footer>
          <span class="cc-porque">{{ faltaAbrir() ?? '' }}</span>
          <button pButton type="button" [text]="true" severity="secondary" [disabled]="guardando()" (click)="cerrarDialogo()">Volver</button>
          <button pButton type="button" [disabled]="!!faltaAbrir() || guardando()" [loading]="guardando()" (click)="abrir()">Abrir el cierre</button>
        </ng-template>
      </p-dialog>

      <!-- Autorizar -->
      <p-dialog [visible]="dlg() === 'autorizar'" (visibleChange)="!$event && cerrarDialogo()" [modal]="true"
                [header]="'Autorizar ' + (vista()?.cierre?.folio ?? '')" [style]="{ width: '32rem' }" [draggable]="false"
                [closeOnEscape]="!guardando()">
        @if (vista()?.cierre; as c) {
          <div class="cc-dlg">
            <dl class="cc-cuenta">
              <div class="cc-renglon"><dt>Rendimiento que se reparte</dt><dd>{{ pesos(c.rendimiento.rendimientoMinor) }}</dd></div>
              <div class="cc-renglon"><dt>Socios</dt><dd>{{ c.socios }}</dd></div>
              <div class="cc-renglon"><dt>Se cobra de préstamos</dt><dd>{{ pesos(c.compensadoMinor) }}</dd></div>
              <div class="cc-renglon"><dt>Se entrega a los socios</dt><dd>{{ pesos(c.aEntregarMinor) }}</dd></div>
              <div class="cc-renglon cc-fuerte"><dt>El fondo regresa a la empresa</dt><dd>{{ pesos(c.regresoMinor) }}</dd></div>
            </dl>
            <p class="cc-texto">Al autorizar se asienta el reparto en el libro y ya no se cancela. Si algo cambió desde que se abrió, la Suite no lo autoriza.</p>
            @if (errorDlg(); as e) { <p class="cc-error" role="alert">{{ e }}</p> }
          </div>
        }
        <ng-template #footer>
          <button pButton type="button" [text]="true" severity="secondary" [disabled]="guardando()" (click)="cerrarDialogo()">Volver</button>
          <button pButton type="button" id="cc-autorizar" [disabled]="guardando()" [loading]="guardando()" (click)="autorizar()">Autorizar el cierre</button>
        </ng-template>
      </p-dialog>

      <!-- El regreso del fondo -->
      <p-dialog [visible]="dlg() === 'regreso'" (visibleChange)="!$event && cerrarDialogo()" [modal]="true" header="El regreso del fondo"
                [style]="{ width: '34rem' }" [draggable]="false" [closeOnEscape]="!guardando()" (onShow)="enfocar(regresoSinDinero() ? 'cc-regreso-ok' : 'cc-importe')">
        @if (vista()?.cierre; as c) {
          <div class="cc-dlg">
            @if (regresoSinDinero()) {
              <p class="cc-texto">El fondo no tiene que regresar dinero: lo que la empresa le retuvo cubre lo que se entrega y lo que le debe. Se registra con tu nombre.</p>
            } @else {
              <p class="cc-texto">El fondo tiene que regresar exactamente <strong>{{ pesos(c.regresoMinor) }}</strong> a la cuenta de la empresa:
                lo que se entrega a los socios ({{ pesos(c.aEntregarMinor) }}) más lo que le debe ({{ pesos(c.rendimiento.deudaDelFondoMinor) }}),
                menos lo que la empresa le retuvo ({{ pesos(c.rendimiento.retenidoMinor) }}).</p>
              <label for="cc-importe">Cuánto llegó</label>
              <input pInputText id="cc-importe" type="text" inputmode="decimal" autocomplete="off" placeholder="0.00"
                     [ngModel]="importe()" (ngModelChange)="importe.set($event)" />
              <label for="cc-cuenta-r">A qué cuenta de la empresa llegó</label>
              <p-select inputId="cc-cuenta-r" [options]="cuentas()" optionLabel="nombre" optionValue="id" appendTo="body"
                        placeholder="Escoge la cuenta" [ngModel]="cuentaSel()" (ngModelChange)="cuentaSel.set($event)" />
              <label for="cc-ref-r">Referencia del banco</label>
              <input pInputText id="cc-ref-r" type="text" autocomplete="off" enterkeyhint="done" [attr.maxlength]="referenciaMaxima + 20"
                     [ngModel]="referencia()" (ngModelChange)="referencia.set($event)" (keydown.enter)="registrarRegreso()" />
            }
            @if (errorDlg(); as e) { <p class="cc-error" role="alert">{{ e }}</p> }
          </div>
        }
        <ng-template #footer>
          <span class="cc-porque">{{ faltaRegreso() ?? '' }}</span>
          <button pButton type="button" [text]="true" severity="secondary" [disabled]="guardando()" (click)="cerrarDialogo()">Volver</button>
          <button pButton type="button" id="cc-regreso-ok" [disabled]="!!faltaRegreso() || guardando()" [loading]="guardando()" (click)="registrarRegreso()">
            {{ regresoSinDinero() ? 'Registrar' : 'Ya llegó' }}</button>
        </ng-template>
      </p-dialog>

      <!-- Entregar a un socio -->
      <p-dialog [visible]="dlg() === 'entregar'" (visibleChange)="!$event && cerrarDialogo()" [modal]="true"
                [header]="'Entregar a ' + (elegido()?.nombre ?? '')" [style]="{ width: '34rem' }" [draggable]="false"
                [closeOnEscape]="!guardando()" (onShow)="enfocarEntrega()">
        @if (elegido(); as r) {
          <div class="cc-dlg">
            <dl class="cc-cuenta">
              <div class="cc-renglon"><dt>Para</dt><dd>{{ r.nombre }} · {{ r.employeeCode }}</dd></div>
              <div class="cc-renglon"><dt>Ahorró</dt><dd>{{ pesos(r.ahorroMinor) }}</dd></div>
              <div class="cc-renglon"><dt>Su parte del rendimiento</dt><dd>{{ pesos(r.parteMinor) }}</dd></div>
              @if (r.prestamo) {
                <div class="cc-renglon"><dt>Paga de su préstamo {{ r.prestamo.folio }}</dt><dd>{{ pesos(r.compensadoMinor) }}</dd></div>
              }
              <div class="cc-renglon cc-fuerte"><dt>Se le entrega</dt><dd>{{ pesos(r.aEntregarMinor) }}</dd></div>
            </dl>
            @if (saleDineroAlSocio(r)) {
              @if (r.noCobraPorBanco) {
                <p class="cc-aviso-fila">No cobra su nómina por banco. Transfiere sólo si ya te dio una cuenta a su nombre; si no, entrégale en efectivo desde la caja de efectivo de Entregar préstamos.</p>
              }
              <label for="cc-cuenta-e">De qué cuenta de la empresa salió</label>
              <p-select inputId="cc-cuenta-e" [options]="cuentas()" optionLabel="nombre" optionValue="id" appendTo="body"
                        placeholder="Escoge la cuenta" [ngModel]="cuentaSel()" (ngModelChange)="cuentaSel.set($event)" />
              <label for="cc-ref-e">Referencia del banco</label>
              <input pInputText id="cc-ref-e" type="text" autocomplete="off" enterkeyhint="done" [attr.maxlength]="referenciaMaxima + 20"
                     [ngModel]="referencia()" (ngModelChange)="referencia.set($event)" (keydown.enter)="entregar()" aria-describedby="cc-ref-e-ayuda" />
              <span id="cc-ref-e-ayuda" class="cc-nota">La que da el banco al transferir (clave de rastreo o número de operación). Márcala sólo después de transferir.</span>
            } @else {
              <p class="cc-texto">No sale dinero: su ahorro y su parte se aplican a su préstamo. Se registra con tu nombre.</p>
            }
            @if (errorDlg(); as e) { <p class="cc-error" role="alert">{{ e }}</p> }
          </div>
        }
        <ng-template #footer>
          <span class="cc-porque">{{ faltaEntregar() ?? '' }}</span>
          <button pButton type="button" [text]="true" severity="secondary" [disabled]="guardando()" (click)="cerrarDialogo()">Volver</button>
          <button pButton type="button" id="cc-entregar-ok" [disabled]="!!faltaEntregar() || guardando()" [loading]="guardando()" (click)="entregar()">
            {{ elegido() && saleDineroAlSocio(elegido()!) ? 'Ya transferí' : 'Registrar' }}</button>
        </ng-template>
      </p-dialog>

      <!-- Cancelar -->
      <p-dialog [visible]="dlg() === 'cancelar'" (visibleChange)="!$event && cerrarDialogo()" [modal]="true"
                [header]="'Cancelar ' + (vista()?.cierre?.folio ?? '')" [style]="{ width: '30rem' }" [draggable]="false"
                [closeOnEscape]="!guardando()" (onShow)="enfocar('cc-motivo')">
        <div class="cc-dlg">
          <p class="cc-texto">El cierre se cancela y no se asienta nada. Después se puede abrir otro con los números de hoy.</p>
          <label for="cc-motivo">Por qué se cancela</label>
          <textarea pTextarea id="cc-motivo" rows="3" [ngModel]="motivo()" (ngModelChange)="motivo.set($event)"></textarea>
          @if (errorDlg(); as e) { <p class="cc-error" role="alert">{{ e }}</p> }
        </div>
        <ng-template #footer>
          <button pButton type="button" [text]="true" severity="secondary" [disabled]="guardando()" (click)="cerrarDialogo()">Volver</button>
          <button pButton type="button" severity="danger" [disabled]="!motivo().trim() || guardando()" [loading]="guardando()" (click)="cancelar()">Cancelar el cierre</button>
        </ng-template>
      </p-dialog>
    </section>
  `,
  styles: [`
    :host { display: block; container-type: inline-size; }
    .cc-page { display: flex; flex-direction: column; gap: var(--sp-4); min-height: 0; }
    .cc-sub { margin: var(--sp-1) 0 0; font-size: var(--fs-sm); color: var(--text-muted); max-width: 60rem; }
    .cc-hecho { display: flex; gap: var(--sp-2); align-items: flex-start; margin: 0; padding: var(--sp-3);
                border: 1px solid var(--border-color); border-radius: var(--r-md); font-size: var(--fs-sm);
                background: var(--ok-soft-bg); color: var(--ok-soft-fg); }
    .cc-estado { display: flex; flex-direction: column; gap: var(--sp-2); padding: var(--sp-4);
                 border: 1px solid var(--border-color); border-radius: var(--r-md); max-width: 60rem; }
    .cc-alarma { border-color: var(--bad-fg); }
    .cc-estado-t { margin: 0; font-size: var(--fs-h2); font-weight: var(--fw-medium); color: var(--fg-1); }
    .cc-estado-x { margin: 0; font-size: var(--fs-sm); color: var(--fg-1); }
    .cc-acciones { display: flex; flex-wrap: wrap; gap: var(--sp-3); align-items: center; }
    .cc-bloque { display: flex; flex-direction: column; gap: var(--sp-2); min-width: 0; }
    .cc-cabeza { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: var(--sp-2); }
    .cc-buscar { width: 18rem; max-width: 100%; }
    .cc-h2 { margin: var(--sp-2) 0 0; font-size: var(--fs-h3); font-weight: var(--fw-medium); color: var(--fg-1); }
    .cc-n { margin-left: var(--sp-1); font-size: var(--fs-sm); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .cc-vacio { margin: 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .cc-cuenta { margin: 0; display: flex; flex-direction: column; gap: var(--sp-1); max-width: 40rem; }
    .cc-renglon { display: flex; justify-content: space-between; gap: var(--sp-3); font-size: var(--fs-sm); color: var(--fg-2); }
    .cc-renglon dt { margin: 0; }
    .cc-renglon dd { margin: 0; text-align: right; font-variant-numeric: tabular-nums; color: var(--fg-1); white-space: nowrap; }
    .cc-igual { border-top: 1px solid var(--border-color); padding-top: var(--sp-1); }
    .cc-signo { display: inline-block; width: 1.25em; color: var(--text-muted); }
    .cc-fuerte { font-weight: var(--fw-medium); color: var(--fg-1); }
    .cc-renglon.cc-fuerte { font-size: var(--fs-body); }
    .cc-nombre { display: block; font-weight: var(--fw-medium); color: var(--fg-1); }
    .cc-de { display: block; font-size: var(--fs-xs); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .cc-frase { display: block; margin-top: var(--sp-1); font-size: var(--fs-sm); color: var(--fg-2); max-width: 32rem; }
    .cc-acc { width: 14rem; }
    .cc-ok { display: inline-flex; gap: var(--sp-1); align-items: center; font-size: var(--fs-sm); color: var(--ok-soft-fg); }
    .cc-aviso-fila { display: block; margin: var(--sp-1) 0 0; font-size: var(--fs-xs); color: var(--warn-fg); }
    .cc-nota { margin: 0; font-size: var(--fs-xs); color: var(--text-muted); max-width: 60rem; }
    .cc-texto { margin: 0; font-size: var(--fs-sm); color: var(--fg-1); max-width: 60rem; }
    .cc-cancelados summary { cursor: pointer; font-size: var(--fs-sm); color: var(--fg-2); }
    .cc-cancelados ul { margin: var(--sp-2) 0 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: var(--sp-2); }
    .cc-dlg { display: flex; flex-direction: column; gap: var(--sp-2); }
    .cc-dlg label { font-size: var(--fs-sm); color: var(--fg-2); }
    .cc-dlg input, .cc-dlg p-select, .cc-dlg textarea { width: 100%; }
    .cc-error { margin: 0; font-size: var(--fs-xs); color: var(--bad-fg); }
    .cc-porque { font-size: var(--fs-sm); color: var(--text-muted); }
  `],
})
export class RhCajaDeAhorroCierreComponent {
  private readonly svc = inject(CajaDeAhorroService);
  private readonly perms = inject(PermissionsService);
  private readonly doc = inject(DOCUMENT);

  readonly puedeEntregar = this.perms.has(Permission.HR_CAJA_AHORRO_PRESTAMO_ENTREGAR);
  readonly puedeAutorizar = this.perms.has(Permission.HR_CAJA_AHORRO_PRESTAMO_AUTORIZAR);
  readonly cargadoEl = signal<string | null>(null);

  readonly res = rxResource({
    params: () => true,
    stream: () => this.svc.verCierre().pipe(tap(() => this.cargadoEl.set(new Date().toISOString()))),
  });
  /** Lo que devolvió la última acción: así no hace falta volver a leer. */
  private readonly despues = signal<VistaDelCierreHttp | null>(null);
  readonly vista = computed<VistaDelCierreHttp | null>(() => {
    const d = this.despues();
    const leida = this.res.hasValue() ? this.res.value() ?? null : null;   // se lee SIEMPRE: si no, no recalcula
    return d ?? leida;
  });
  readonly error = computed(() => {
    const e = this.res.error() as HttpErrorResponse | undefined;
    return e ? motivoHttp(e, 'leer el cierre del ciclo') : null;
  });

  readonly sigue = computed(() => loQueSigue(this.vista(), { entregar: this.puedeEntregar, autorizar: this.puedeAutorizar }));
  readonly cuenta = computed(() => cuentaDelRendimiento(this.vista()));
  readonly cuentas = computed(() => [...(this.vista()?.cuentas ?? [])]);

  readonly buscar = signal('');
  readonly todas = computed<FilaDelSocio[]>(() =>
    (this.vista()?.cierre?.renglones ?? []).map((r) => ({
      r, nombre: r.nombre,
      ahorro: Number(r.ahorroMinor), parte: Number(r.parteMinor), compensado: Number(r.compensadoMinor),
      entrega: Number(r.aEntregarMinor), falta: Number(r.faltaMinor),
      orden: r.estado === 'por_entregar' ? 0 : r.estado === 'entregado' ? 1 : 2,
    })));
  readonly filas = computed(() => filtrarPorBusqueda(this.todas(), this.buscar(), (f) => [f.r.nombre, f.r.employeeCode]));
  /** Suma lo que se ve (con la búsqueda), en centavos. */
  readonly total = computed(() => {
    const s = (k: (r: RenglonDelCierreHttp) => string) => this.filas().reduce((a, f) => a + BigInt(k(f.r)), 0n).toString();
    return {
      ahorro: s((r) => r.ahorroMinor), parte: s((r) => r.parteMinor), compensado: s((r) => r.compensadoMinor),
      entrega: s((r) => r.aEntregarMinor), falta: s((r) => r.faltaMinor),
    };
  });

  readonly dlg = signal<'abrir' | 'autorizar' | 'regreso' | 'entregar' | 'cancelar' | null>(null);
  readonly elegido = signal<RenglonDelCierreHttp | null>(null);
  readonly saldo = signal('');
  readonly fecha = signal('');
  readonly refEstado = signal('');
  readonly importe = signal('');
  readonly cuentaSel = signal<string | null>(null);
  readonly referencia = signal('');
  readonly motivo = signal('');
  readonly errorDlg = signal('');
  readonly guardando = signal(false);
  readonly hecho = signal('');
  readonly referenciaMaxima = REFERENCIA_MAXIMA;

  readonly faltaAbrir = computed(() => {
    const v = this.vista();
    return faltaParaAbrir(this.saldo(), this.fecha(), this.refEstado(), v?.ciclo?.ultimaSemana ?? null, v?.hoy ?? '');
  });
  readonly regresoSinDinero = computed(() => BigInt(this.vista()?.cierre?.regresoMinor ?? '0') === 0n);
  readonly faltaRegreso = computed(() =>
    faltaParaRegreso(this.importe(), this.vista()?.cierre?.regresoMinor ?? '0', this.cuentaSel(), this.referencia()));
  /** Qué falta para entregar, o `null`. Sin dinero no pide cuenta ni referencia. */
  readonly faltaEntregar = computed(() => {
    const r = this.elegido();
    const falta = faltaEnLaReferencia(this.referencia());   // se lee SIEMPRE, antes del corto
    const cuenta = this.cuentaSel();
    if (!r || !saleDineroAlSocio(r)) return null;
    return cuenta ? falta : 'Escoge la cuenta de la empresa.';
  });

  readonly pesos = pesos;
  readonly fechaLarga = fechaLarga;
  readonly diaMesHoraMx = diaMesHoraMx;
  readonly rendimientoExplicado = rendimientoExplicado;
  readonly renglonEnPalabras = renglonEnPalabras;
  readonly accionDelRenglon = accionDelRenglon;
  readonly entregaEnPalabras = entregaEnPalabras;
  readonly saleDineroAlSocio = saleDineroAlSocio;

  abrirDialogo(d: 'abrir' | 'autorizar' | 'regreso' | 'cancelar'): void {
    this.errorDlg.set('');
    if (d === 'abrir') { this.saldo.set(''); this.fecha.set(''); this.refEstado.set(''); }
    if (d === 'regreso') { this.importe.set(''); this.referencia.set(''); this.cuentaSel.set(cuentaPropuesta(this.cuentas(), this.ultimaCuenta())); }
    if (d === 'cancelar') this.motivo.set('');
    this.dlg.set(d);
  }

  abrirEntregar(r: RenglonDelCierreHttp): void {
    this.elegido.set(r);
    this.cuentaSel.set(cuentaPropuesta(this.cuentas(), this.ultimaCuenta()));
    this.referencia.set('');
    this.errorDlg.set('');
    this.dlg.set('entregar');
  }

  cerrarDialogo(): void {
    if (this.guardando()) return;
    this.dlg.set(null);
  }

  abrir(): void {
    const c = aCentavos(this.saldo());
    if (this.faltaAbrir() || c === null || this.guardando()) return;
    this.guardando.set(true);   // síncrono: el doble clic no manda dos
    this.svc.abrirCierre(c, this.fecha(), this.refEstado().trim()).subscribe({
      next: (r) => this.resuelto(r),
      error: (e: HttpErrorResponse) => this.fallo(e, 'abrir el cierre'),
    });
  }

  autorizar(): void {
    const c = this.vista()?.cierre;
    if (!c || this.guardando()) return;
    this.guardando.set(true);
    this.svc.autorizarCierre(c.folio).subscribe({
      next: (r) => this.resuelto(r),
      error: (e: HttpErrorResponse) => this.fallo(e, 'autorizar el cierre'),
    });
  }

  registrarRegreso(): void {
    const c = this.vista()?.cierre;
    if (!c || this.faltaRegreso() || this.guardando()) return;
    const sinDinero = this.regresoSinDinero();
    const cuenta = sinDinero ? null : this.cuentaSel();
    this.guardando.set(true);
    this.svc.regresoDelCierre(c.folio, cuenta, sinDinero ? '' : normalizarReferencia(this.referencia()), c.regresoMinor).subscribe({
      next: (r) => { if (cuenta) this.recordarCuenta(cuenta); this.resuelto(r); },
      error: (e: HttpErrorResponse) => this.fallo(e, 'registrar el regreso del fondo'),
    });
  }

  entregar(): void {
    const c = this.vista()?.cierre;
    const r = this.elegido();
    if (!c || !r || this.faltaEntregar() || this.guardando()) return;
    const dinero = saleDineroAlSocio(r);
    const cuenta = dinero ? this.cuentaSel() : null;
    this.guardando.set(true);
    this.svc.entregarEnCierre(c.folio, r.employeeCode, cuenta, dinero ? normalizarReferencia(this.referencia()) : '').subscribe({
      next: (x) => { if (cuenta) this.recordarCuenta(cuenta); this.resuelto(x); },
      error: (e: HttpErrorResponse) => this.fallo(e, 'entregar al socio'),
    });
  }

  cancelar(): void {
    const c = this.vista()?.cierre;
    const motivo = this.motivo().trim();
    if (!c || !motivo || this.guardando()) return;
    this.guardando.set(true);
    this.svc.cancelarCierre(c.folio, motivo).subscribe({
      next: (r) => this.resuelto(r),
      error: (e: HttpErrorResponse) => this.fallo(e, 'cancelar el cierre'),
    });
  }

  resuelto(r: ResultadoDelCierreHttp): void {
    const eraEntrega = this.dlg() === 'entregar';
    this.guardando.set(false);
    this.despues.set(r.vista);
    this.cargadoEl.set(new Date().toISOString());
    this.hecho.set(r.hecho);
    this.dlg.set(null);
    this.elegido.set(null);   // un Enter tardío ya no tiene a quién entregar: no se manda dos veces
    // Al entregar, el foco pasa al siguiente socio por entregar: se entrega uno tras otro sin buscarlo.
    const siguiente = eraEntrega ? this.filas().find((f) => f.r.estado === 'por_entregar') : undefined;
    setTimeout(() => this.enfocar(siguiente ? 'cc-ent-' + siguiente.r.employeeCode : 'cc-hecho'));
  }

  private fallo(e: HttpErrorResponse, que: string): void {
    this.guardando.set(false);
    this.errorDlg.set(motivoHttp(e, que));
    this.despues.set(null);
    this.res.reload();
  }

  enfocarEntrega(): void {
    const r = this.elegido();
    this.enfocar(r && saleDineroAlSocio(r) ? (this.cuentaSel() ? 'cc-ref-e' : 'cc-cuenta-e') : 'cc-entregar-ok');
  }

  private ultimaCuenta(): string | null {
    try { return this.doc.defaultView?.localStorage.getItem(LLAVE_CUENTA) ?? null; } catch { return null; }
  }

  private recordarCuenta(id: string): void {
    try { this.doc.defaultView?.localStorage.setItem(LLAVE_CUENTA, id); } catch { /* sin almacenamiento: se escoge cada vez */ }
  }

  enfocar(id: string): void { this.doc.getElementById(id)?.focus(); }
}
