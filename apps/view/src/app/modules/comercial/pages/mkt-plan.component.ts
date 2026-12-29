import { ChangeDetectionStrategy, Component, DestroyRef, HostListener, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { ConfirmationService, MessageService, type SortEvent } from 'primeng/api';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { TableModule } from 'primeng/table';
import { TextareaModule } from 'primeng/textarea';
import { ToastModule } from 'primeng/toast';
import type { AcuerdoLigadoAlPlan, CatalogosDelPlan, DetalleDelPlan, EvidenciaDelPlan, RenglonDelPlan } from '@megadulces/contracts';

import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { diaMesHoraMx, todayMx } from '../../../core/utils/mx-date';
import type { HasUnsavedChanges } from '../../../core/guards/unsaved-changes.guard';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { DocViewerComponent, DocViewerFile } from '../../../shared/components/doc-viewer/doc-viewer.component';
import type { ErrorHttpLike } from '../../almacen/shared/http-motivo';
import { ACEPTA_ARCHIVOS, MAX_ARCHIVO_BYTES, tamano } from '../mkt-acuerdos-ciclo';
import { PlanesProveedorService } from '../planes-proveedor.service';
import {
  ETIQUETA_APOYO,
  ETIQUETA_CANAL,
  ETIQUETA_ESTADO_ACUERDO,
  motivoDelPlan,
  ETIQUETA_ESTADO_PLAN,
  aDto,
  compararCaptura,
  conDinero,
  desdeRenglon,
  fechaCorta,
  firmaDelBorrador,
  valorParejo,
  llaveDeAjuste,
  mesesDelPlan,
  pesos,
  porcentaje,
  rangoDelPlan,
  renglonNuevo,
  revisarRenglon,
  sumarCentavos,
  totalDelBorrador,
  type RenglonEditable,
} from '../mkt-planes';

interface Opcion { value: string; label: string }

/** Un acuerdo cuenta como firmado para cancelar el renglón (la regla del servidor): autorizado, vigente, cerrado o «no cumplió». */
const IMPIDEN_CANCELAR = new Set(['autorizado', 'vigente', 'cerrado', 'no_cumplio']);

/**
 * `[PAM.1.7]` R1.3 · C3 — **El plan de un proveedor.** Tipo `detalle`.
 *
 * ── Qué contesta ─────────────────────────────────────────────────────────────────────────────
 * «¿Cómo va el plan de este proveedor y qué le falta?». Arriba, quién es, el año y su estado en palabras, con lo que
 * define ese estado: en borrador, lo capturado y lo que falta para comprometerlo; comprometido, lo firmado y lo cumplido
 * contra lo comprometido. Abajo, los renglones por mes con su avance y sus acuerdos; en borrador, ahí mismo se capturan.
 * Una sola acción principal según el estado: «Guardar borrador» si hay cambios, «Marcar comprometido» (jefatura); ya
 * comprometido, «Nuevo acuerdo» desde cada renglón activo (C3b), que abre la alta con el proveedor, el origen y el renglón.
 * Ficha: `FASE_PAM_PLAN_ANUAL_MERCADOTECNIA.md` §R1.3.
 *
 * ── Lo que NO está, y se dice ────────────────────────────────────────────────────────────────
 * Lo ejecutado en sucursal (R2) y lo cobrado (R4). Quien sólo ve Acuerdos recibe conteos y porcentajes: sin montos, sin
 * la lista de acuerdos y sin la evidencia del proveedor (lo recorta el servidor, no esta pantalla).
 */
@Component({
  selector: 'app-mkt-plan',
  standalone: true,
  imports: [
    FormsModule, RouterLink, ButtonModule, ConfirmDialogModule, DialogModule, InputTextModule, SelectModule, TableModule,
    TextareaModule, ToastModule, LoadStateComponent, FreshnessPillComponent, DocViewerComponent,
  ],
  providers: [MessageService, ConfirmationService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-toast />
    <p-confirmdialog />
    <div class="surf-page in">
      <nav class="pd-migas" aria-label="Ruta">
        <a [routerLink]="['/mkt/planes']" [queryParams]="d() ? { anio: d()!.plan_year } : {}">Planes de proveedor</a>
        <span aria-hidden="true">›</span>
        <span>{{ d() ? 'Plan ' + d()!.plan_year : 'Plan' }}</span>
      </nav>

      <app-load-state [loading]="cargando() && !d()" [error]="errorCarga()" [isEmpty]="false"
                      errorTitle="No se pudo cargar el plan" (retry)="cargar()">
        @if (d(); as p) {
          <header class="surf-page-head">
            <div class="surf-page-head-text">
              <h1 class="pd-titulo">{{ p.supplier.name }} <code class="pd-code">{{ p.supplier.code }}</code></h1>
              <p class="surf-page-sub">Plan {{ p.plan_year }}, {{ rango() }}</p>
              <p class="pd-estado">
                <strong>{{ estadoTexto() }}</strong>
                @if (p.status === 'comprometido' && p.committed_at) { <span> el {{ cuando(p.committed_at) }}@if (p.committed_by_username) { por {{ p.committed_by_username }} }</span> }
                @if (p.status === 'cerrado' && p.closed_at) { <span> el {{ cuando(p.closed_at) }}@if (p.closed_by_username) { por {{ p.closed_by_username }} }</span> }
                @if (p.status === 'cancelado') { <span> el {{ cuando(p.cancelled_at) }}@if (p.cancel_reason) {: {{ p.cancel_reason }} }</span> }
              </p>
            </div>
            <div class="pd-head-actions">
              <app-freshness-pill measures="fetch" [since]="cargadoAt()" [staleAfterSec]="900" />
              @if (accion() === 'guardar') {
                <button pButton type="button" (click)="guardar()" [disabled]="ocupado()" [loading]="guardando()">Guardar borrador</button>
              } @else if (accion() === 'comprometer') {
                <button pButton type="button" (click)="comprometer()" [disabled]="ocupado() || !!faltaParaComprometer()">Marcar comprometido</button>
              }
              @if (puedeCerrar()) {
                <button pButton type="button" [outlined]="true" severity="secondary" (click)="cerrarPlan()" [disabled]="ocupado()">Cerrar plan</button>
              }
            </div>
          </header>

          @if (choque()) {
            <div class="pd-aviso" role="alert">
              <span class="pi pi-exclamation-circle" aria-hidden="true"></span>
              <span>{{ choque() }}</span>
              <button pButton type="button" size="small" [outlined]="true" severity="secondary" (click)="recargarDescartando()">Recargar</button>
            </div>
          }

          <!-- Lo que define el estado, sin clic. -->
          <section class="pd-avance" aria-label="Avance del plan">
            @if (p.status === 'borrador') {
              <dl class="pd-cifras">
                <div><dt>Capturado, sin IVA</dt><dd>{{ veDinero() ? pesos(totalCapturado()) : '—' }}</dd></div>
                <div><dt>Renglones</dt><dd>{{ renglonesActivos() }}</dd></div>
                <div><dt>Aceptación del proveedor</dt><dd>{{ tieneAceptacion() === null ? '—' : tieneAceptacion() ? 'Subida' : 'Falta' }}</dd></div>
              </dl>
              @if (faltaParaComprometer(); as falta) {
                <p class="pd-falta"><span class="pi pi-info-circle" aria-hidden="true"></span> {{ falta }}</p>
              } @else if (!autoriza()) {
                <p class="pd-falta"><span class="pi pi-check" aria-hidden="true"></span> Listo para que la jefatura lo marque comprometido.</p>
              }
            } @else if (dinero(); as c) {
              <dl class="pd-cifras">
                <div><dt>Comprometido, sin IVA</dt><dd>{{ pesos(c.committed_cents) }}</dd></div>
                <div><dt>Firmado, sin IVA</dt><dd>{{ pesos(c.signed_cents) }} <small>{{ pct(c.signed_pct) }} de lo comprometido@if (c.agreements_signed_without_amount) { · {{ c.agreements_signed_without_amount }} sin monto }</small></dd></div>
                <div><dt>Cumplido por el proveedor, sin IVA</dt><dd>{{ pesos(c.fulfilled_cents) }} <small>{{ pct(c.fulfilled_pct) }} de lo comprometido</small></dd></div>
                @if (c.agreements_not_fulfilled) {
                  <div><dt>No cumplió, sin IVA</dt><dd>{{ pesos(c.not_fulfilled_cents) }} <small>{{ c.agreements_not_fulfilled }} {{ c.agreements_not_fulfilled === 1 ? 'acuerdo' : 'acuerdos' }}</small></dd></div>
                }
              </dl>
            } @else {
              <dl class="pd-cifras">
                <div><dt>Firmado</dt><dd>{{ pct(p.progress.signed_pct) }} <small>de lo comprometido · {{ p.progress.agreements_signed }} {{ p.progress.agreements_signed === 1 ? 'acuerdo' : 'acuerdos' }}</small></dd></div>
                <div><dt>Cumplido por el proveedor</dt><dd>{{ pct(p.progress.fulfilled_pct) }} <small>de lo comprometido · {{ p.progress.agreements_fulfilled }} {{ p.progress.agreements_fulfilled === 1 ? 'acuerdo' : 'acuerdos' }}</small></dd></div>
                <div><dt>Renglones</dt><dd>{{ p.progress.lines_active }}</dd></div>
              </dl>
            }
          </section>

          <!-- Los renglones -->
          <section class="pd-seccion" aria-labelledby="pd-r-t">
            <div class="pd-seccion-cab">
              <h2 id="pd-r-t">Renglones · {{ editando() ? filas().length : renglonesActivos() }}@if (!editando() && renglonesCancelados()) { <small class="pd-h-sub"> y {{ renglonesCancelados() }} {{ renglonesCancelados() === 1 ? 'cancelado' : 'cancelados' }}</small> }</h2>
              @if (editando()) { <span class="pd-nota">Enter en el valor agrega otro renglón</span> }
              @if (puedeAjustar()) {
                <button pButton type="button" [outlined]="true" severity="secondary" size="small" (click)="abrirAjuste()">
                  <span class="p-button-icon p-button-icon-left pi pi-plus" aria-hidden="true"></span>
                  <span class="p-button-label">Agregar renglón</span>
                </button>
              }
            </div>

            @if (editando()) {
              @if (!catalogos()) {
                <app-load-state [loading]="!errorCatalogos()" [error]="errorCatalogos()" [isEmpty]="false"
                                errorTitle="No se pudieron cargar las listas para capturar" (retry)="cargarCatalogos()" />
              } @else {
                <div class="dt-scope">
                  <p-table [value]="filas()" class="dt-stack" styleClass="p-datatable-sm surf-table pd-captura" dataKey="key" [rowTrackBy]="porLlave"
                           [customSort]="true" (sortFunction)="ordenarCaptura($event)">
                    <ng-template #header>
                      <tr>
                        <th scope="col" pSortableColumn="month">Mes <p-sort-icon field="month" /></th>
                        <th scope="col">Temporada o campaña</th>
                        <th scope="col">Activación</th>
                        <th scope="col">Canal</th>
                        <th scope="col">Apoyo</th>
                        <th scope="col">Descripción</th>
                        <th scope="col" class="pd-num" pSortableColumn="valor">Valor sin IVA <p-sort-icon field="valor" /></th>
                        <th scope="col"><span class="pd-sr">Quitar</span></th>
                      </tr>
                    </ng-template>
                    <ng-template #body let-r let-i="rowIndex">
                      <tr [class.pd-mal]="!!errores()[r.key]" [attr.id]="'pd-fila-' + r.key">
                        <td data-label="Mes">
                          <p-select [inputId]="'pd-mes-' + r.key" [options]="meses()" optionLabel="label" optionValue="value" [ngModel]="r.month"
                                    (ngModelChange)="cambiar(r, { month: $event })" [fluid]="true" appendTo="body" [ariaLabel]="'Mes del renglón ' + (i + 1)" />
                        </td>
                        <td data-label="Temporada o campaña">
                          <p-select [options]="enQueOpciones()" optionLabel="label" optionValue="value" [ngModel]="r.enQue"
                                    (ngModelChange)="cambiar(r, { enQue: $event ?? '' })" [showClear]="!!r.enQue" placeholder="Ninguna"
                                    [fluid]="true" appendTo="body" [ariaLabel]="'Temporada o campaña del renglón ' + (i + 1)" />
                        </td>
                        <td data-label="Activación">
                          <p-select [options]="catalogos()!.activities" optionLabel="label" optionValue="id" [ngModel]="r.activity_id"
                                    (ngModelChange)="cambiar(r, { activity_id: $event ?? '' })" placeholder="Elige" [filter]="catalogos()!.activities.length > 8"
                                    filterBy="label" [fluid]="true" appendTo="body" [ariaLabel]="'Activación del renglón ' + (i + 1)" />
                        </td>
                        <td data-label="Canal">
                          <p-select [options]="canales" optionLabel="label" optionValue="value" [ngModel]="r.channel"
                                    (ngModelChange)="cambiar(r, { channel: $event })" [fluid]="true" appendTo="body" [ariaLabel]="'Canal del renglón ' + (i + 1)" />
                        </td>
                        <td data-label="Apoyo">
                          <p-select [options]="apoyos" optionLabel="label" optionValue="value" [ngModel]="r.support_type"
                                    (ngModelChange)="cambiar(r, { support_type: $event })" [fluid]="true" appendTo="body" [ariaLabel]="'Apoyo del renglón ' + (i + 1)" />
                        </td>
                        <td data-label="Descripción">
                          <input pInputText type="text" class="pd-campo" [ngModel]="r.description" (ngModelChange)="cambiar(r, { description: $event })"
                                 (blur)="revisar(r)" maxlength="300" [placeholder]="r.support_type === 'dinero' ? 'Opcional' : 'Qué da el proveedor'"
                                 [attr.aria-label]="'Descripción del renglón ' + (i + 1)" />
                        </td>
                        <td data-label="Valor sin IVA" class="pd-num">
                          <input pInputText type="text" inputmode="decimal" class="pd-campo pd-valor" [ngModel]="r.valor" [ngModelOptions]="{ updateOn: 'blur' }"
                                 (ngModelChange)="cambiar(r, { valor: $event }); revisar(r)" (keydown.enter)="enterEnValor($event, i)"
                                 placeholder="0.00" autocomplete="off" [attr.aria-label]="'Valor sin IVA del renglón ' + (i + 1)"
                                 [attr.aria-invalid]="!!errores()[r.key]" [attr.aria-describedby]="errores()[r.key] ? 'pd-err-' + r.key : null" />
                          @if (errores()[r.key]) { <small class="pd-err" [attr.id]="'pd-err-' + r.key">{{ errores()[r.key] }}</small> }
                        </td>
                        <td data-label="Quitar">
                          <button pButton type="button" [text]="true" severity="secondary" (click)="quitar(r)" [attr.aria-label]="'Quitar el renglón ' + (i + 1)">
                            <span class="p-button-icon pi pi-times" aria-hidden="true"></span>
                          </button>
                        </td>
                      </tr>
                    </ng-template>
                    <ng-template #footer>
                      <tr class="pd-total">
                        <td colspan="6">{{ filas().length }} {{ filas().length === 1 ? 'renglón' : 'renglones' }}@if (totalBorrador().sinValor) { · {{ totalBorrador().sinValor }} sin valor }</td>
                        <td class="pd-num">{{ pesos(totalBorrador().centavos.toString()) }}</td>
                        <td></td>
                      </tr>
                    </ng-template>
                  </p-table>
                </div>
                <button pButton type="button" [outlined]="true" severity="secondary" size="small" class="pd-agregar" (click)="agregar()">
                  <span class="p-button-icon p-button-icon-left pi pi-plus" aria-hidden="true"></span>
                  <span class="p-button-label">Agregar renglón</span>
                </button>
              }
            } @else {
              <app-load-state [loading]="false" [error]="null" [isEmpty]="!p.lines.length"
                              [emptyTitle]="p.status === 'borrador' ? 'Sin renglones capturados' : 'Sin renglones'" emptyIcon="pi-list">
                <div class="dt-scope">
                  <p-table [value]="lineas()" class="dt-stack" styleClass="p-datatable-sm surf-table" [rowHover]="true">
                    <ng-template #header>
                      <tr>
                        <th scope="col" pSortableColumn="month">Mes <p-sort-icon field="month" /></th>
                        <th scope="col" pSortableColumn="activity_label">Activación <p-sort-icon field="activity_label" /></th>
                        <th scope="col">Temporada o campaña</th>
                        <th scope="col" pSortableColumn="channel">Canal <p-sort-icon field="channel" /></th>
                        <th scope="col">Descripción</th>
                        @if (veDinero()) {
                          <th scope="col" class="pd-num" pSortableColumn="valor">Valor sin IVA <p-sort-icon field="valor" /></th>
                          <th scope="col" class="pd-num" pSortableColumn="firmado">Firmado sin IVA <p-sort-icon field="firmado" /></th>
                          <th scope="col" class="pd-num" pSortableColumn="cumplido">Cumplido sin IVA <p-sort-icon field="cumplido" /></th>
                          <th scope="col">Acuerdos</th>
                        } @else {
                          <th scope="col" class="pd-num" pSortableColumn="pct">% firmado <p-sort-icon field="pct" /></th>
                          <th scope="col" class="pd-num" pSortableColumn="firmados">Acuerdos firmados <p-sort-icon field="firmados" /></th>
                        }
                        @if (puedeAjustar()) { <th scope="col"><span class="pd-sr">Ajuste</span></th> }
                      </tr>
                    </ng-template>
                    <ng-template #body let-l>
                      <tr [class.pd-cancelado]="l.r.status === 'cancelado'">
                        <td data-label="Mes">{{ l.r.month_label }}</td>
                        <td data-label="Activación">{{ l.r.activity_label || '—' }}<small class="pd-sub">{{ apoyo(l.r.support_type) }}</small></td>
                        <td data-label="Temporada o campaña">{{ l.r.season_name || l.r.campaign_name || '—' }}</td>
                        <td data-label="Canal">{{ canal(l.r.channel) }}</td>
                        <td data-label="Descripción">
                          {{ l.r.description || '—' }}
                          @if (l.r.status === 'cancelado') { <small class="pd-sub">{{ textoCancelado(l.r) }}</small> }
                          @else if (l.r.adjust_reason) { <small class="pd-sub">Agregado en un ajuste: {{ l.r.adjust_reason }}</small> }
                        </td>
                        @if (veDinero()) {
                          <td class="pd-num" data-label="Valor sin IVA">{{ pesos(l.r.amount_cents) }}</td>
                          <td class="pd-num" data-label="Firmado sin IVA">{{ l.r.status === 'cancelado' ? '—' : pesos(l.r.progress?.signed_cents) }}@if (l.r.progress?.agreements_signed_without_amount) { <small class="pd-sub">{{ l.r.progress.agreements_signed_without_amount }} sin monto</small> }</td>
                          <td class="pd-num" data-label="Cumplido sin IVA">{{ l.r.status === 'cancelado' ? '—' : pesos(l.r.progress?.fulfilled_cents) }}</td>
                          <td data-label="Acuerdos">
                            @for (a of l.r.agreements ?? []; track a.id) {
                              <a class="pd-acuerdo" [routerLink]="['/mkt/acuerdos', a.id]" [attr.aria-label]="'Abrir el acuerdo ' + (a.folio || 'borrador') + ', ' + estadoAcuerdo(a.status)">
                                <span class="pd-mono">{{ a.folio || 'sin folio' }}</span><small> {{ estadoAcuerdo(a.status) }}</small>
                              </a>
                            } @empty { <span class="pd-sin-dato">—</span> }
                            @if (p.status === 'comprometido' && l.r.status === 'activo') {
                              <a pButton class="pd-nuevo" [text]="true" size="small" severity="secondary" [routerLink]="['/mkt/acuerdos/nueva']"
                                 [queryParams]="{ plan: p.id, renglon: l.r.id }" [attr.aria-label]="'Nuevo acuerdo para el renglón de ' + l.r.month_label">
                                <i class="pi pi-plus" aria-hidden="true"></i> Nuevo acuerdo
                              </a>
                            }
                          </td>
                        } @else {
                          <td class="pd-num" data-label="% firmado">{{ pct(l.r.progress?.signed_pct ?? null) }}</td>
                          <td class="pd-num" data-label="Acuerdos firmados">{{ l.r.progress?.agreements_signed ?? 0 }}</td>
                        }
                        @if (puedeAjustar()) {
                          <td data-label="Ajuste">
                            @if (l.r.status === 'activo' && !l.conFirmados) {
                              <button pButton type="button" [text]="true" severity="secondary" size="small" (click)="abrirCancelarRenglon(l.r)">Cancelar renglón</button>
                            } @else if (l.r.status === 'activo') {
                              <span class="pd-sin-dato">Con acuerdos firmados</span>
                            }
                          </td>
                        }
                      </tr>
                    </ng-template>
                    <ng-template #footer>
                      <tr class="pd-total">
                        <td colspan="5">{{ renglonesActivos() }} {{ renglonesActivos() === 1 ? 'renglón activo' : 'renglones activos' }}</td>
                        @if (veDinero()) {
                          <td class="pd-num">{{ pesos(sumaLineas('amount_cents')) }}</td>
                          <td class="pd-num">{{ pesos(sumaLineas('signed_cents')) }}</td>
                          <td class="pd-num">{{ pesos(sumaLineas('fulfilled_cents')) }}</td>
                          <td></td>
                        } @else { <td></td><td></td> }
                        @if (puedeAjustar()) { <td></td> }
                      </tr>
                    </ng-template>
                  </p-table>
                </div>
              </app-load-state>
            }
          </section>

          <!-- Los acuerdos del plan que no tienen renglón -->
          @if (p.agreements_without_line_count) {
            <section class="pd-seccion" aria-labelledby="pd-sr-t">
              <div class="pd-seccion-cab"><h2 id="pd-sr-t">Acuerdos del plan sin renglón · {{ p.agreements_without_line_count }}</h2></div>
              @if (p.agreements_without_line; as sin) {
                <ul class="pd-lista">
                  @for (a of sin; track a.id) {
                    <li>
                      <a [routerLink]="['/mkt/acuerdos', a.id]"><span class="pd-mono">{{ a.folio || 'Borrador' }}</span></a>
                      · arranca {{ fecha(a.vigencia_desde) }} · {{ estadoAcuerdo(a.status) }}
                      · @if (a.amount_cents === null) { <span class="pd-sin-dato">sin monto pactado</span> } @else { {{ pesos(a.amount_cents) }} sin IVA }
                    </li>
                  }
                </ul>
                <p class="pd-nota">Se ligan a su renglón desde el acuerdo.</p>
              }
            </section>
          }

          <!-- La evidencia del proveedor (sólo quien gestiona Acuerdos) -->
          @if (p.files; as archivos) {
            <section class="pd-seccion" aria-labelledby="pd-ev-t">
              <div class="pd-seccion-cab">
                <h2 id="pd-ev-t">Evidencia del proveedor · {{ archivos.length }}</h2>
                @if (p.status === 'borrador' && gestiona()) {
                  <label class="pd-subir">
                    <input type="file" [accept]="acepta" (change)="subir($event, 'aceptacion')" [disabled]="subiendo()" />
                    <span class="pi pi-upload" aria-hidden="true"></span> {{ subiendo() ? 'Subiendo…' : 'Subir aceptación' }}
                  </label>
                }
              </div>
              @if (archivos.length) {
                <ul class="pd-lista">
                  @for (f of archivos; track f.id) {
                    <li>
                      <button pButton type="button" [text]="true" size="small" (click)="ver(f)">{{ f.file_name }}</button>
                      · {{ f.kind === 'aceptacion' ? 'Aceptación del proveedor' : 'Respaldo de un ajuste' }} · {{ tamano(f.size_bytes) }}
                      @if (f.uploaded_by_username) { · {{ f.uploaded_by_username }} } · {{ cuando(f.uploaded_at) }}
                      @if (f.note) { <small class="pd-sub">{{ f.note }}</small> }
                    </li>
                  }
                </ul>
              } @else {
                <p class="pd-sin-dato">Sin archivos. La aceptación del proveedor (su correo) se sube aquí antes de comprometer.</p>
              }
            </section>
          }

          <!-- El historial del estado -->
          @if (p.history.cambios.length) {
            <section class="pd-seccion" aria-labelledby="pd-hi-t">
              <div class="pd-seccion-cab"><h2 id="pd-hi-t">Historial</h2></div>
              <ol class="pd-historial">
                @for (c of p.history.cambios; track $index) {
                  <li>
                    <span class="pd-hi-cuando">{{ cuando(c.en) }}</span>
                    {{ c.de ? estadoPlan(c.de) + ' → ' : '' }}{{ estadoPlan(c.a) }}@if (c.quien) { · {{ c.quien }} }@if (c.motivo) { · {{ c.motivo }} }
                  </li>
                }
              </ol>
              @if (!p.history.completo) { <p class="pd-sin-dato">El historial anterior no está completo.</p> }
            </section>
          }

          @if (puedeCancelarPlan()) {
            <section class="pd-peligro" aria-label="Cancelar el plan">
              <button pButton type="button" [text]="true" severity="danger" size="small" (click)="abrirCancelarPlan()" [disabled]="ocupado()">Cancelar plan</button>
              <small class="pd-sub">Sólo si ningún acuerdo firmado va contra sus renglones. Deja libre el lugar del proveedor en el año.</small>
            </section>
          }
        }
      </app-load-state>
    </div>

    <!-- Ajuste: agregar un renglón a un plan comprometido (jefatura) -->
    <p-dialog [(visible)]="ajusteAbierto" [modal]="true" header="Agregar renglón" [style]="{ width: 'min(40rem, 96vw)' }" [draggable]="false">
      @if (ajuste(); as r) {
        <form class="pd-form" (ngSubmit)="guardarAjuste()">
          <div class="pd-form-rejilla">
            <label>Mes
              <p-select [options]="meses()" optionLabel="label" optionValue="value" [ngModel]="r.month" (ngModelChange)="cambiarAjuste({ month: $event })"
                        name="mes" [fluid]="true" appendTo="body" />
            </label>
            <label>Temporada o campaña
              <p-select [options]="enQueOpciones()" optionLabel="label" optionValue="value" [ngModel]="r.enQue" (ngModelChange)="cambiarAjuste({ enQue: $event ?? '' })"
                        name="enque" [showClear]="!!r.enQue" placeholder="Ninguna" [fluid]="true" appendTo="body" />
            </label>
            <label>Activación
              <p-select [options]="catalogos()?.activities ?? []" optionLabel="label" optionValue="id" [ngModel]="r.activity_id"
                        (ngModelChange)="cambiarAjuste({ activity_id: $event ?? '' })" name="act" placeholder="Elige" [fluid]="true" appendTo="body" />
            </label>
            <label>Canal
              <p-select [options]="canales" optionLabel="label" optionValue="value" [ngModel]="r.channel" (ngModelChange)="cambiarAjuste({ channel: $event })"
                        name="canal" [fluid]="true" appendTo="body" />
            </label>
            <label>Apoyo
              <p-select [options]="apoyos" optionLabel="label" optionValue="value" [ngModel]="r.support_type" (ngModelChange)="cambiarAjuste({ support_type: $event })"
                        name="apoyo" [fluid]="true" appendTo="body" />
            </label>
            <label>Valor sin IVA
              <input pInputText type="text" inputmode="decimal" name="valor" [ngModel]="r.valor" (ngModelChange)="cambiarAjuste({ valor: $event })"
                     placeholder="0.00" autocomplete="off" />
            </label>
          </div>
          <label>Descripción
            <input pInputText type="text" name="desc" [ngModel]="r.description" (ngModelChange)="cambiarAjuste({ description: $event })" maxlength="300"
                   [placeholder]="r.support_type === 'dinero' ? 'Opcional' : 'Qué da el proveedor'" />
          </label>
          <label>Motivo del ajuste
            <textarea pTextarea name="motivo" rows="2" maxlength="300" [(ngModel)]="motivoAjuste" placeholder="Por qué se agrega"></textarea>
          </label>
          <label class="pd-subir">
            <input type="file" [accept]="acepta" (change)="elegirArchivoAjuste($event)" />
            <span class="pi pi-paperclip" aria-hidden="true"></span> {{ archivoAjuste()?.name || 'Adjuntar respaldo (opcional)' }}
          </label>
          @if (errorAjuste()) { <small class="pd-err" role="alert">{{ errorAjuste() }}</small> }
          <div class="pd-form-pie">
            <button pButton type="button" [text]="true" severity="secondary" (click)="ajusteAbierto = false">Volver</button>
            <button pButton type="submit" [disabled]="ocupado()" [loading]="ocupado()">Agregar renglón</button>
          </div>
        </form>
      }
    </p-dialog>

    <!-- Motivo: cancelar un renglón o el plan (jefatura) -->
    <p-dialog [(visible)]="motivoAbierto" [modal]="true" [header]="motivoTitulo()" [style]="{ width: 'min(30rem, 96vw)' }" [draggable]="false">
      <form class="pd-form" (ngSubmit)="confirmarMotivo()">
        <label>Motivo
          <textarea pTextarea name="motivo" rows="3" maxlength="300" [(ngModel)]="motivoTexto" placeholder="Por qué se cancela"></textarea>
        </label>
        @if (errorMotivo()) { <small class="pd-err" role="alert">{{ errorMotivo() }}</small> }
        <div class="pd-form-pie">
          <button pButton type="button" [text]="true" severity="secondary" (click)="motivoAbierto = false">Volver</button>
          <button pButton type="submit" severity="danger" [disabled]="ocupado() || !motivoTexto.trim()" [loading]="ocupado()">{{ motivoBoton() }}</button>
        </div>
      </form>
    </p-dialog>

    <p-dialog [(visible)]="visorAbierto" [modal]="true" [style]="{ width: 'min(64rem, 96vw)' }" [header]="visorTitulo()" [maximizable]="true">
      <app-doc-viewer [files]="visor()" />
    </p-dialog>
  `,
  styles: [`
    :host { display: block; }
    .pd-migas { display: flex; gap: var(--sp-2); font-size: var(--fs-sm); color: var(--fg-2); margin-bottom: var(--sp-2); }
    .pd-migas a { color: inherit; }
    .pd-titulo { display: flex; align-items: baseline; gap: var(--sp-2); flex-wrap: wrap; }
    .pd-code, .pd-mono { font-family: var(--font-mono, monospace); }
    .pd-code { font-size: var(--fs-sm); font-weight: 500; color: var(--fg-2); }
    .pd-estado { margin: var(--sp-1) 0 0; font-size: var(--fs-sm); color: var(--fg-2); }
    .pd-estado strong { color: var(--fg-1); }
    .pd-head-actions { display: flex; align-items: center; gap: var(--sp-2); flex-wrap: wrap; }
    .pd-aviso { display: flex; align-items: center; gap: var(--sp-2); flex-wrap: wrap; margin: 0 0 var(--sp-3); padding: var(--sp-2) var(--sp-3);
      border: 1px solid var(--bad-fg); border-radius: var(--r-md); font-size: var(--fs-sm); color: var(--fg-1); }
    .pd-aviso .pi { color: var(--bad-fg); }
    .pd-avance { margin: var(--sp-3) 0 var(--sp-5); }
    .pd-cifras { display: flex; flex-wrap: wrap; gap: var(--sp-3) var(--sp-6); margin: 0; }
    .pd-cifras dt { font-size: var(--fs-xs); color: var(--fg-2); }
    .pd-cifras dd { margin: 0; font-size: var(--fs-xl); font-weight: 700; color: var(--fg-1); font-variant-numeric: tabular-nums; }
    .pd-cifras dd small { display: block; font-size: var(--fs-xs); font-weight: 500; color: var(--fg-2); }
    .pd-falta { display: flex; align-items: center; gap: var(--sp-2); margin: var(--sp-3) 0 0; font-size: var(--fs-sm); color: var(--fg-1); }
    .pd-seccion { margin: 0 0 var(--sp-5); }
    .pd-seccion-cab { display: flex; align-items: center; gap: var(--sp-3); flex-wrap: wrap; margin: 0 0 var(--sp-2); }
    .pd-seccion-cab h2 { margin: 0; font-size: var(--fs-md); font-weight: 700; color: var(--fg-1); }
    .pd-nota { font-size: var(--fs-xs); color: var(--fg-2); }
    .pd-num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .pd-sub { display: block; font-size: var(--fs-xs); color: var(--fg-2); }
    .pd-sin-dato { color: var(--fg-3, var(--text-faint)); }
    .pd-campo { width: 100%; min-width: 7rem; }
    .pd-valor { text-align: right; font-variant-numeric: tabular-nums; }
    .pd-err { display: block; font-size: var(--fs-xs); color: var(--bad-soft-fg, var(--bad-fg)); text-align: left; white-space: normal; }
    .pd-mal td { background: var(--bad-soft-bg, transparent); }
    .pd-cancelado td { color: var(--fg-3, var(--text-faint)); }
    .pd-total td { font-weight: 700; color: var(--fg-1); }
    .pd-agregar { margin-top: var(--sp-2); }
    .pd-acuerdo { display: block; white-space: nowrap; }
    .pd-nuevo { margin-top: var(--sp-1); white-space: nowrap; }
    .pd-acuerdo small { color: var(--fg-2); }
    .pd-h-sub { font-size: var(--fs-sm); font-weight: var(--fw-regular); color: var(--fg-2); }
    /* El título se queda con su renglón: con un nombre largo, las acciones bajan en vez de partirlo palabra por palabra. */
    .surf-page-head-text { flex: 1 1 18rem; }
    .pd-lista { margin: 0; padding-left: var(--sp-4); font-size: var(--fs-sm); }
    .pd-lista li { margin: 0 0 var(--sp-1); }
    .pd-historial { margin: 0; padding-left: var(--sp-4); font-size: var(--fs-sm); color: var(--fg-1); }
    .pd-hi-cuando { color: var(--fg-2); font-variant-numeric: tabular-nums; }
    .pd-subir { display: inline-flex; align-items: center; gap: var(--sp-1); font-size: var(--fs-sm); cursor: pointer; color: var(--fg-1); }
    .pd-subir input[type=file] { position: absolute; width: 1px; height: 1px; opacity: 0; }
    .pd-subir:focus-within { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .pd-peligro { display: flex; align-items: center; gap: var(--sp-3); flex-wrap: wrap; margin-top: var(--sp-8); padding-top: var(--sp-3);
      border-top: 1px solid var(--border-color); }
    .pd-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    .pd-form { display: flex; flex-direction: column; gap: var(--sp-3); }
    .pd-form label { display: flex; flex-direction: column; gap: var(--sp-1); font-size: var(--fs-sm); font-weight: 600; color: var(--fg-1); }
    .pd-form .pd-subir { flex-direction: row; font-weight: 500; }
    .pd-form-rejilla { display: grid; grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr)); gap: var(--sp-3); }
    .pd-form-pie { display: flex; justify-content: flex-end; gap: var(--sp-2); }
  `],
})
export class MktPlanComponent implements OnInit, HasUnsavedChanges {
  private readonly svc = inject(PlanesProveedorService);
  private readonly perms = inject(PermissionsService);
  private readonly route = inject(ActivatedRoute);
  private readonly toast = inject(MessageService);
  private readonly confirm = inject(ConfirmationService);
  private readonly destroyRef = inject(DestroyRef);

  readonly hoy = todayMx();
  /** La fila no se vuelve a pintar al teclear: se conserva el foco del campo. */
  readonly porLlave = (_: number, r: RenglonEditable): string => r.key;
  readonly acepta = ACEPTA_ARCHIVOS;
  readonly canales: Opcion[] = (Object.keys(ETIQUETA_CANAL) as Array<keyof typeof ETIQUETA_CANAL>).map((k) => ({ value: k, label: ETIQUETA_CANAL[k] }));
  readonly apoyos: Opcion[] = (Object.keys(ETIQUETA_APOYO) as Array<keyof typeof ETIQUETA_APOYO>).map((k) => ({ value: k, label: ETIQUETA_APOYO[k] }));

  private id = '';
  readonly d = signal<DetalleDelPlan | null>(null);
  readonly cargando = signal(false);
  readonly errorCarga = signal<string | null>(null);
  readonly cargadoAt = signal<Date | null>(null);
  readonly catalogos = signal<CatalogosDelPlan | null>(null);
  readonly errorCatalogos = signal<string | null>(null);
  readonly filas = signal<RenglonEditable[]>([]);
  private readonly firmaGuardada = signal('[]');
  readonly errores = signal<Record<string, string>>({});
  readonly choque = signal<string | null>(null);
  readonly guardando = signal(false);
  readonly ocupado = signal(false);
  readonly subiendo = signal(false);

  readonly gestiona = computed(() => this.perms.has(Permission.MKT_AGREEMENTS_GESTIONAR));
  readonly autoriza = computed(() => this.perms.has(Permission.MKT_SUPPLIER_PLANS_AUTORIZAR));
  /** El dinero lo decide el servidor (`money`), no la llave que cree tener la pantalla. */
  readonly veDinero = computed(() => !!this.d()?.money);
  readonly editando = computed(() => this.d()?.status === 'borrador' && this.gestiona());
  readonly sucio = computed(() => this.editando() && firmaDelBorrador(this.filas()) !== this.firmaGuardada());
  readonly rango = computed(() => { const p = this.d(); return p ? rangoDelPlan(p.plan_year) : ''; });
  readonly meses = computed(() => { const p = this.d(); return p ? mesesDelPlan(p.plan_year) : []; });
  readonly dinero = computed(() => {
    const p = this.d()?.progress;
    return conDinero(p) ? p : null;
  });

  ngOnInit(): void {
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((m) => {
      this.id = m.get('id') ?? '';
      void this.cargar();
    });
  }

  @HostListener('window:beforeunload', ['$event'])
  alSalir(e: BeforeUnloadEvent): void {
    if (this.hasUnsavedChanges()) e.preventDefault();
  }

  hasUnsavedChanges(): boolean { return this.sucio(); }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    this.errorCarga.set(null);
    try {
      const d = await firstValueFrom(this.svc.obtener(this.id));
      this.d.set(d);
      this.cargadoAt.set(new Date());
      this.choque.set(null);
      this.errores.set({});
      const filas = d.lines.filter((l) => l.status === 'activo').map(desdeRenglon);
      this.filas.set(filas);
      this.firmaGuardada.set(firmaDelBorrador(filas));
      if (this.gestiona() && !this.catalogos() && (d.status === 'borrador' || d.status === 'comprometido')) void this.cargarCatalogos();
    } catch (e) {
      this.errorCarga.set(motivoDelPlan(e as ErrorHttpLike, 'cargar el plan'));
    } finally {
      this.cargando.set(false);
    }
  }

  async cargarCatalogos(): Promise<void> {
    this.errorCatalogos.set(null);
    try {
      this.catalogos.set(await firstValueFrom(this.svc.catalogos()));
    } catch (e) {
      this.errorCatalogos.set(motivoDelPlan(e as ErrorHttpLike, 'cargar las listas del plan'));
    }
  }

  // ── El estado ─────────────────────────────────────────────────────────────
  readonly estadoTexto = computed(() => {
    const p = this.d();
    if (!p) return '';
    if (p.status === 'borrador') return this.sucio() ? 'En borrador, con cambios sin guardar' : 'En borrador';
    return ETIQUETA_ESTADO_PLAN[p.status];
  });

  readonly renglonesCancelados = computed(() => this.d()?.lines.filter((l) => l.status === 'cancelado').length ?? 0);
  readonly renglonesActivos = computed(() => (this.editando() ? this.filas().length : (this.d()?.lines.filter((l) => l.status === 'activo').length ?? 0)));
  readonly totalBorrador = computed(() => totalDelBorrador(this.filas()));
  readonly totalCapturado = computed(() => (this.editando() ? this.totalBorrador().centavos.toString() : sumarCentavos(this.d()?.lines.filter((l) => l.status === 'activo') ?? [], (l) => l.amount_cents).toString()));
  /** `null` si no se puede saber (sin la llave, la evidencia no viaja). */
  readonly tieneAceptacion = computed<boolean | null>(() => {
    const f = this.d()?.files;
    return f ? f.some((x) => x.kind === 'aceptacion') : null;
  });

  /** Lo que le falta al borrador para comprometerlo, en una línea; `null` si nada. */
  readonly faltaParaComprometer = computed<string | null>(() => {
    const p = this.d();
    if (!p || p.status !== 'borrador') return null;
    if (this.sucio()) return 'Guarda el borrador antes de marcarlo comprometido.';
    const activos = p.lines.filter((l) => l.status === 'activo').length;
    if (!activos) return 'Falta capturar al menos un renglón.';
    if (this.tieneAceptacion() === false) return 'Falta subir la aceptación del proveedor (su correo).';
    return null;
  });

  /** La única acción principal de la pantalla, según el estado y la llave. */
  readonly accion = computed<'guardar' | 'comprometer' | null>(() => {
    const p = this.d();
    if (!p || p.status !== 'borrador') return null;
    if (this.sucio()) return 'guardar';
    if (this.autoriza()) return 'comprometer';
    return null;
  });

  readonly puedeAjustar = computed(() => this.d()?.status === 'comprometido' && this.autoriza() && this.veDinero());
  readonly puedeCerrar = computed(() => {
    const p = this.d();
    return !!p && p.status === 'comprometido' && this.autoriza() && this.hoy >= `${p.plan_year + 1}-02-01`;
  });
  readonly puedeCancelarPlan = computed(() => {
    const p = this.d();
    if (!p || !this.autoriza() || (p.status !== 'borrador' && p.status !== 'comprometido')) return false;
    return p.progress.agreements_signed + p.progress.agreements_not_fulfilled === 0;
  });

  // ── Las filas de lectura ──────────────────────────────────────────────────
  readonly lineas = computed(() => (this.d()?.lines ?? []).map((r) => ({
    r,
    valor: r.amount_cents === undefined ? null : Number(r.amount_cents),
    firmado: conDinero(r.progress) ? Number(r.progress.signed_cents) : null,
    cumplido: conDinero(r.progress) ? Number(r.progress.fulfilled_cents) : null,
    pct: r.progress?.signed_pct ?? null,
    firmados: r.progress?.agreements_signed ?? 0,
    activity_label: r.activity_label ?? '',
    month: r.month,
    channel: r.channel,
    conFirmados: (r.agreements ?? []).some((a) => IMPIDEN_CANCELAR.has(a.status))
      || (r.progress ? r.progress.agreements_signed + r.progress.agreements_not_fulfilled > 0 : false),
  })));

  sumaLineas(campo: 'amount_cents' | 'signed_cents' | 'fulfilled_cents'): string {
    const activas = (this.d()?.lines ?? []).filter((l) => l.status === 'activo');
    if (campo === 'amount_cents') return sumarCentavos(activas, (l) => l.amount_cents).toString();
    return sumarCentavos(activas, (l) => (conDinero(l.progress) ? l.progress[campo] : null)).toString();
  }

  readonly enQueOpciones = computed<Opcion[]>(() => {
    const c = this.catalogos();
    if (!c) return [];
    return [
      ...c.seasons.map((s) => ({ value: `temporada:${s.id}`, label: `Temporada: ${s.name}` })),
      ...c.campaigns.map((x) => ({ value: `campana:${x.id}`, label: `Campaña: ${x.name}` })),
    ];
  });

  // ── Captura del borrador ──────────────────────────────────────────────────
  cambiar(r: RenglonEditable, cambio: Partial<RenglonEditable>): void {
    this.filas.update((fs) => fs.map((f) => (f.key === r.key ? { ...f, ...cambio } : f)));
    if (this.errores()[r.key]) {
      const nueva = this.filas().find((f) => f.key === r.key);
      if (nueva && !revisarRenglon(nueva)) this.quitarError(r.key);
    }
  }

  revisar(r: RenglonEditable): void {
    let actual = this.filas().find((f) => f.key === r.key);
    if (!actual) return;
    const parejo = valorParejo(actual.valor);
    if (parejo !== actual.valor) {
      this.filas.update((fs) => fs.map((f) => (f.key === r.key ? { ...f, valor: parejo } : f)));
      actual = { ...actual, valor: parejo };
    }
    const m = revisarRenglon(actual);
    if (m) this.errores.update((e) => ({ ...e, [r.key]: m }));
    else this.quitarError(r.key);
  }

  private quitarError(key: string): void {
    this.errores.update((e) => {
      const resto = { ...e };
      delete resto[key];
      return resto;
    });
  }

  agregar(): void {
    const p = this.d();
    if (!p) return;
    const fs = this.filas();
    const nueva = renglonNuevo(p.plan_year, fs[fs.length - 1] ?? null);
    this.filas.set([...fs, nueva]);
    setTimeout(() => document.getElementById(`pd-mes-${nueva.key}`)?.focus());
  }

  /**
   * Ordenar la captura por mes o por valor. PrimeNG ordena el mismo arreglo en su lugar y lo vuelve a ordenar cuando
   * cambia una fila; el valor entra a la fila al salir del campo, así que el renglón no se mueve mientras se teclea.
   */
  ordenarCaptura(e: SortEvent): void {
    const campo = e.field ?? '';
    const orden = e.order ?? 1;
    e.data?.sort((a: RenglonEditable, b: RenglonEditable) => orden * compararCaptura(a, b, campo));
  }

  enterEnValor(ev: Event, i: number): void {
    ev.preventDefault();
    if (i === this.filas().length - 1) this.agregar();
  }

  quitar(r: RenglonEditable): void {
    this.filas.update((fs) => fs.filter((f) => f.key !== r.key));
    this.quitarError(r.key);
  }

  async guardar(): Promise<void> {
    const p = this.d();
    if (!p || this.ocupado()) return;
    const malos: Record<string, string> = {};
    for (const f of this.filas()) {
      const m = revisarRenglon(f);
      if (m) malos[f.key] = m;
    }
    this.errores.set(malos);
    const primero = Object.keys(malos)[0];
    if (primero) {
      document.getElementById(`pd-fila-${primero}`)?.scrollIntoView({ block: 'center' });
      this.toast.add({ severity: 'warn', summary: 'No se guardó el borrador', detail: 'Revisa los renglones marcados.' });
      return;
    }
    this.ocupado.set(true);
    this.guardando.set(true);
    try {
      const r = await firstValueFrom(this.svc.guardarRenglones(p.id, p.version, this.filas().map(aDto)));
      this.toast.add({ severity: 'success', summary: 'Borrador guardado', detail: this.resumenGuardado(r.lines_added, r.lines_updated, r.lines_removed) });
      await this.cargar();
    } catch (e) {
      this.alFallarGuardado(e as ErrorHttpLike & { error?: { codigo?: string; indice?: number } });
    } finally {
      this.ocupado.set(false);
      this.guardando.set(false);
    }
  }

  private resumenGuardado(a: number, c: number, q: number): string {
    const partes = [a ? `${a} ${a === 1 ? 'nuevo' : 'nuevos'}` : '', c ? `${c} ${c === 1 ? 'cambiado' : 'cambiados'}` : '', q ? `${q} ${q === 1 ? 'quitado' : 'quitados'}` : ''].filter(Boolean);
    return partes.length ? partes.join(', ') : 'Sin cambios en los renglones';
  }

  private alFallarGuardado(e: ErrorHttpLike & { error?: { codigo?: string; indice?: number } | string | null }): void {
    const cuerpo = typeof e?.error === 'object' && e.error ? (e.error as { codigo?: string; indice?: number }) : {};
    const msg = motivoDelPlan(e, 'guardar el borrador');
    // Otra persona guardó (versión) o el plan ya no está en borrador (estado): lo de la pantalla ya no es lo vivo.
    if (e?.status === 409 && (cuerpo.codigo === 'version' || cuerpo.codigo === 'estado')) {
      this.choque.set(`${msg} Al recargar se pierde lo que no se guardó.`);
      return;
    }
    if (typeof cuerpo.indice === 'number') {
      const fila = this.filas()[cuerpo.indice];
      if (fila) {
        this.errores.update((x) => ({ ...x, [fila.key]: msg.replace(/^Renglón \d+: /, '') }));
        document.getElementById(`pd-fila-${fila.key}`)?.scrollIntoView({ block: 'center' });
      }
    }
    this.toast.add({ severity: 'error', summary: 'No se guardó el borrador', detail: msg });
  }

  recargarDescartando(): void {
    this.firmaGuardada.set(firmaDelBorrador(this.filas()));
    void this.cargar();
  }

  // ── Comprometer, cerrar (jefatura) ────────────────────────────────────────
  comprometer(): void {
    const p = this.d();
    if (!p || this.faltaParaComprometer()) return;
    this.confirm.confirm({
      header: 'Marcar comprometido',
      message: `El plan ${p.plan_year} de ${p.supplier.name} queda comprometido por ${pesos(this.totalCapturado())} sin IVA. Desde ahí sólo cambia con ajustes, con motivo.`,
      acceptLabel: 'Marcar comprometido', rejectLabel: 'Volver',
      rejectButtonProps: { severity: 'secondary', text: true },
      accept: () => void this.correr(() => firstValueFrom(this.svc.comprometer(p.id)), 'Plan comprometido', 'marcar el plan comprometido'),
    });
  }

  cerrarPlan(): void {
    const p = this.d();
    if (!p) return;
    this.confirm.confirm({
      header: 'Cerrar plan',
      message: `El plan ${p.plan_year} terminó su año. Al cerrarlo conserva lo comprometido y ya no recibe ajustes.`,
      acceptLabel: 'Cerrar plan', rejectLabel: 'Volver',
      rejectButtonProps: { severity: 'secondary', text: true },
      accept: () => void this.correr(() => firstValueFrom(this.svc.cerrar(p.id)), 'Plan cerrado', 'cerrar el plan'),
    });
  }

  private async correr(fn: () => Promise<unknown>, exito: string, accion: string): Promise<boolean> {
    if (this.ocupado()) return false;
    this.ocupado.set(true);
    try {
      await fn();
      this.toast.add({ severity: 'success', summary: exito });
      await this.cargar();
      return true;
    } catch (e) {
      this.toast.add({ severity: 'error', summary: `No se pudo ${accion}`, detail: motivoDelPlan(e as ErrorHttpLike, accion) });
      return false;
    } finally {
      this.ocupado.set(false);
    }
  }

  // ── Ajuste: agregar un renglón (jefatura) ─────────────────────────────────
  ajusteAbierto = false;
  motivoAjuste = '';
  readonly ajuste = signal<RenglonEditable | null>(null);
  readonly archivoAjuste = signal<File | null>(null);
  readonly errorAjuste = signal<string | null>(null);
  /** Una llave por ajuste abierto: si se manda dos veces (doble clic, reintento), el servidor devuelve el mismo renglón. */
  private llaveAjuste = '';

  abrirAjuste(): void {
    const p = this.d();
    if (!p) return;
    if (!this.catalogos()) void this.cargarCatalogos();
    this.ajuste.set(renglonNuevo(p.plan_year, null));
    this.motivoAjuste = '';
    this.archivoAjuste.set(null);
    this.errorAjuste.set(null);
    this.llaveAjuste = llaveDeAjuste();
    this.ajusteAbierto = true;
  }

  cambiarAjuste(c: Partial<RenglonEditable>): void {
    this.ajuste.update((r) => (r ? { ...r, ...c } : r));
  }

  elegirArchivoAjuste(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    input.value = '';
    if (file && file.size > MAX_ARCHIVO_BYTES) {
      this.errorAjuste.set(`${file.name} pesa ${tamano(file.size)}: el máximo es 15 MB.`);
      return;
    }
    this.archivoAjuste.set(file);
  }

  async guardarAjuste(): Promise<void> {
    const p = this.d();
    const r = this.ajuste();
    if (!p || !r || this.ocupado()) return;
    const m = revisarRenglon(r);
    if (m) { this.errorAjuste.set(m); return; }
    if (!this.motivoAjuste.trim()) { this.errorAjuste.set('Escribe el motivo del ajuste.'); return; }
    this.ocupado.set(true);
    this.errorAjuste.set(null);
    try {
      const hecho = await firstValueFrom(this.svc.agregarEnAjuste(p.id, aDto(r), this.motivoAjuste.trim(), this.llaveAjuste));
      const archivo = this.archivoAjuste();
      if (archivo) {
        try {
          await firstValueFrom(this.svc.subirEvidencia(p.id, archivo, 'ajuste', { line_id: hecho.line_id, note: this.motivoAjuste.trim() }));
        } catch (e) {
          this.toast.add({ severity: 'warn', summary: 'El renglón se agregó; el respaldo no se subió', detail: motivoDelPlan(e as ErrorHttpLike, 'subir el respaldo') });
        }
      }
      this.ajusteAbierto = false;
      this.toast.add({ severity: 'success', summary: hecho.created ? 'Renglón agregado' : 'Ese renglón ya se había agregado' });
      await this.cargar();
    } catch (e) {
      this.errorAjuste.set(motivoDelPlan(e as ErrorHttpLike, 'agregar el renglón'));
    } finally {
      this.ocupado.set(false);
    }
  }

  // ── Cancelar un renglón o el plan (jefatura, con motivo) ──────────────────
  motivoAbierto = false;
  motivoTexto = '';
  readonly errorMotivo = signal<string | null>(null);
  private readonly motivoDe = signal<{ tipo: 'renglon'; renglon: RenglonDelPlan } | { tipo: 'plan' } | null>(null);
  readonly motivoTitulo = computed(() => {
    const m = this.motivoDe();
    return m?.tipo === 'renglon' ? `Cancelar el renglón de ${m.renglon.month_label}` : 'Cancelar el plan';
  });
  readonly motivoBoton = computed(() => (this.motivoDe()?.tipo === 'renglon' ? 'Cancelar renglón' : 'Cancelar plan'));

  abrirCancelarRenglon(r: RenglonDelPlan): void {
    this.motivoDe.set({ tipo: 'renglon', renglon: r });
    this.motivoTexto = '';
    this.errorMotivo.set(null);
    this.motivoAbierto = true;
  }

  abrirCancelarPlan(): void {
    this.motivoDe.set({ tipo: 'plan' });
    this.motivoTexto = '';
    this.errorMotivo.set(null);
    this.motivoAbierto = true;
  }

  async confirmarMotivo(): Promise<void> {
    const p = this.d();
    const m = this.motivoDe();
    const motivo = this.motivoTexto.trim();
    if (!p || !m || !motivo || this.ocupado()) return;
    this.ocupado.set(true);
    this.errorMotivo.set(null);
    try {
      if (m.tipo === 'renglon') await firstValueFrom(this.svc.cancelarRenglon(p.id, m.renglon.id, motivo));
      else await firstValueFrom(this.svc.cancelar(p.id, motivo));
      this.motivoAbierto = false;
      this.toast.add({ severity: 'success', summary: m.tipo === 'renglon' ? 'Renglón cancelado' : 'Plan cancelado' });
      await this.cargar();
    } catch (e) {
      this.errorMotivo.set(motivoDelPlan(e as ErrorHttpLike, m.tipo === 'renglon' ? 'cancelar el renglón' : 'cancelar el plan'));
    } finally {
      this.ocupado.set(false);
    }
  }

  // ── La evidencia ──────────────────────────────────────────────────────────
  async subir(ev: Event, kind: 'aceptacion'): Promise<void> {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    const p = this.d();
    if (!file || !p) return;
    if (file.size > MAX_ARCHIVO_BYTES) {
      this.toast.add({ severity: 'warn', summary: file.name, detail: `Pesa ${tamano(file.size)}: el máximo es 15 MB` });
      return;
    }
    this.subiendo.set(true);
    try {
      const f = await firstValueFrom(this.svc.subirEvidencia(p.id, file, kind));
      this.toast.add({ severity: 'success', summary: 'Aceptación subida', detail: file.name });
      // Subir no cambia la versión del plan: se agrega lo que devolvió el servidor y lo tecleado no se pierde.
      this.d.update((d) => (d ? { ...d, files: [...(d.files ?? []), f] } : d));
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se subió la aceptación', detail: motivoDelPlan(e as ErrorHttpLike, 'subir la aceptación') });
    } finally {
      this.subiendo.set(false);
    }
  }

  visorAbierto = false;
  readonly visor = signal<DocViewerFile[]>([]);
  readonly visorTitulo = signal('');

  async ver(f: EvidenciaDelPlan): Promise<void> {
    try {
      const { url } = await firstValueFrom(this.svc.urlEvidencia(f.id));
      const mime = f.mime_type || '';
      const visible = mime.includes('pdf') || mime.startsWith('image/') || /\.(pdf|jpe?g|png|webp|gif)$/i.test(f.file_name);
      if (!visible) { window.open(url, '_blank', 'noopener'); return; }
      this.visor.set([{ url, name: f.file_name, kind: mime || null }]);
      this.visorTitulo.set(f.file_name);
      this.visorAbierto = true;
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo abrir el archivo', detail: motivoDelPlan(e as ErrorHttpLike, 'abrir el archivo') });
    }
  }

  // ── Textos ────────────────────────────────────────────────────────────────
  pesos(c: string | null | undefined): string { return pesos(c); }
  pct(p: number | null): string { return porcentaje(p); }
  fecha(f: string | null): string { return fechaCorta(f); }
  cuando(iso: string | null | undefined): string { return diaMesHoraMx(iso ?? null) || '—'; }
  canal(c: keyof typeof ETIQUETA_CANAL): string { return ETIQUETA_CANAL[c] ?? c; }
  apoyo(a: keyof typeof ETIQUETA_APOYO): string { return ETIQUETA_APOYO[a] ?? a; }
  /** «Cancelado por quien: motivo», sin espacio antes de los dos puntos. */
  textoCancelado(r: RenglonDelPlan): string {
    return `Cancelado${r.cancelled_by_username ? ` por ${r.cancelled_by_username}` : ''}${r.cancel_reason ? `: ${r.cancel_reason}` : ''}`;
  }

  estadoAcuerdo(s: AcuerdoLigadoAlPlan['status']): string { return ETIQUETA_ESTADO_ACUERDO[s] ?? s; }
  estadoPlan(s: string): string { return (ETIQUETA_ESTADO_PLAN as Record<string, string>)[s] ?? s; }
  tamano(b: number): string { return tamano(b); }

}
