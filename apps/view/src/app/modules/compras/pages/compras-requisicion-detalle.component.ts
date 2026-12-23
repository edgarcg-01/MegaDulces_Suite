import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import type { Subscription } from 'rxjs';
import {
  OC_CANCELAR_MOTIVO_MIN, REQUISICION_CANCELADA_EN_KEPLER, warehouseName,
  type RequisicionCancelacionDisponibleDto, type RequisicionCancelacionDto, type RequisicionDocYaEnKeplerDto,
} from '@megadulces/contracts';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { bannerKepler, cancelacionEnFicha, docFreno, type BannerKepler, type CancelacionFicha, type DocFreno, rechazoPorCorregir, sinSalidaDelFreno } from '../requisicion-en-kepler';
import { avisoVigencia, type AvisoVigencia } from '../requisicion-vigencia';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { generarReparticionPdf } from '../reparticion-pdf';
import type { ReparticionCompraDto } from '@megadulces/contracts';
import { cerradoPorNoSalir, estadoDeRecepcion, rotuloRecibida } from '@megadulces/contracts';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { ToastModule } from 'primeng/toast';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { TextareaModule } from 'primeng/textarea';
import { FormsModule } from '@angular/forms';
import { MessageService } from 'primeng/api';
import { PermissionsService } from '../../../core/services/permissions.service';
import { AuthService } from '../../../core/services/auth.service';
import { Permission } from '../../../core/constants/permissions';
import { ComprasService, RequisitionDetail, RequisitionEstado, saveXlsxResponse } from '../compras.service';
import { MetricStripComponent, MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';

type Sev = 'success' | 'info' | 'warn' | 'danger' | 'secondary' | 'contrast';

/** Fase RA (ADR-030) — detalle de requisición + aprobar/rechazar (HITL). */
@Component({
  selector: 'app-compras-requisicion-detalle',
  standalone: true,
  imports: [RouterLink, CommonModule, FormsModule, ButtonModule, TableModule, TagModule, ToastModule, DialogModule, InputTextModule, TextareaModule, MetricStripComponent, SucursalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [MessageService],
  template: `
    <div class="surf-page in rd-page">
      <p-toast></p-toast>
      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <a pButton class="p-button-text p-button-sm rd-back" [routerLink]="['/compras/requisiciones']" [queryParams]="{ tab: req()?.source_type === 'branch' ? 'branch' : 'supplier' }"><span class="p-button-icon p-button-icon-left pi pi-arrow-left" aria-hidden="true"></span><span class="p-button-label">Requisiciones</span></a>
          @if (req(); as r) {
            <h1>
              {{ r.folio }}
              @if (r.source_type === 'branch') {
                <p-tag value="Traspaso" severity="info"></p-tag>
              }
              <!-- [AB.29] La pidió una sucursal desde Autoabasto: rechazarla pide motivo. -->
              @if (r.requested_by_branch) {
                <p-tag value="Pedida por la sucursal" severity="info"></p-tag>
              }
              <p-tag [value]="estadoFicha(r)" [severity]="sevFicha(r)"></p-tag>
            </h1>
            <p class="surf-page-sub">
              @if (r.source_type === 'branch') {
                Traspaso: <strong>{{ r.source_warehouse_name || (r.source_warehouse_code | sucursal) || 'CEDIS' }}</strong> → <strong>{{ r.warehouse_name || (r.warehouse_code | sucursal) }}</strong> · {{ r.total_lines }} líneas · objetivo {{ basisLabel(r.target_basis) }}
              } @else {
                <!-- [RQ.8] La COMPRA dice DÓNDE ENTREGA, que no es lo mismo que para quién es.
                     Antes esta línea mostraba un solo almacén y las sucursales destino vivían en
                     notes como texto libre: 48 compras consolidadas por $7.42M se veían
                     idénticas a una entrega directa. -->
                Proveedor: <strong>{{ r.supplier_name || 'Varios' }}</strong> · entrega en
                <strong>{{ r.warehouse_name || (r.warehouse_code | sucursal) }}</strong> · {{ r.total_lines }} líneas · objetivo {{ basisLabel(r.target_basis) }}
              }
            </p>
          }
        </div>
        @if (req(); as r) {
          <div class="rd-actions">
            <button pButton type="button" class="p-button-sm p-button-outlined p-button-secondary" [loading]="exporting()" (click)="exportXlsx()"><span class="p-button-icon p-button-icon-left pi pi-file-excel" aria-hidden="true"></span><span class="p-button-label">Exportar Excel</span></button>
            <!-- [PQ.196] La hoja para quien reparte, sin precios (D51, D53). -->
            @if (seReparte(r) && reparto()?.estado !== 'cancelada') {
              <button pButton type="button" class="p-button-sm p-button-outlined p-button-secondary" [loading]="repartiendo()" [disabled]="repartiendo()" (click)="imprimirReparticion()"><span class="p-button-icon p-button-icon-left pi pi-sitemap" aria-hidden="true"></span><span class="p-button-label">PDF de repartición</span></button>
            }
            @if (canManage) {
              @if (r.estado === 'pending_approval' || r.estado === 'approved') {
                <!-- [RQ.1] La salida del freno, y de UN clic. Trae los costos de hoy sin tocar las
                     cantidades: cuánto pedir es decisión del comprador. -->
                <button pButton type="button" class="p-button-sm p-button-outlined" [loading]="recalc()" (click)="recalcular()"
                        [attr.title]="'Trae el costo de hoy a cada renglón. No cambia las cantidades.'"><span class="p-button-icon p-button-icon-left pi pi-refresh" aria-hidden="true"></span><span class="p-button-label">Recalcular costos</span></button>
              }
              @if (r.estado === 'pending_approval') {
                <button pButton type="button" class="p-button-sm p-button-outlined p-button-danger" [loading]="busy()" (click)="abrirRechazo()"><span class="p-button-icon p-button-icon-left pi pi-times" aria-hidden="true"></span><span class="p-button-label">Rechazar</span></button>
                <button pButton type="button" class="p-button-sm" [loading]="busy()" (click)="approve()"><span class="p-button-icon p-button-icon-left pi pi-check" aria-hidden="true"></span><span class="p-button-label">Aprobar</span></button>
              } @else if (r.estado === 'approved' && r.source_type === 'branch') {
                <!-- [PQ.16] El traspaso (U-D-40) todavía se captura a mano. La OC de compra ya no
                     (PQ.25): la escribe la Suite al aprobar o se asocia sola por la liga de Kepler. -->
                <button pButton type="button" class="p-button-sm" [loading]="busy()" (click)="abrirOc()"><span class="p-button-icon p-button-icon-left pi pi-send" aria-hidden="true"></span><span class="p-button-label">Capturar el traspaso de Kepler</span></button>
              } @else if (r.estado === 'ordered' || r.estado === 'received') {
                @if (r.oc_folio) {
                  <span class="rd-oc" [attr.aria-label]="'Documento en Kepler: ' + (r.oc_sucursal | sucursal) + ' folio ' + r.oc_folio">Kepler {{ r.oc_sucursal | sucursal }} · {{ r.oc_folio }}</span>
                } @else if (r.purchase_order_id) {
                  <button pButton type="button" class="p-button-sm p-button-outlined p-button-secondary" (click)="goToPO()"><span class="p-button-icon p-button-icon-left pi pi-history" aria-hidden="true"></span><span class="p-button-label">Ver documento interno (histórico)</span></button>
                } @else {
                  <span class="rd-oc rd-oc-sin" title="Se marcó como ordenada antes de que existiera la columna del folio. No se puede seguir hasta la entrada de mercancía.">sin folio de Kepler</span>
                }
              }
            }
          </div>
        }
      </header>

      @if (req(); as r) {
        <!-- [RQ.1] LA VIGENCIA, ANTES DE LA TABLA. Medido en prod el 2026-10-06 sobre las 610
             pendientes: el costo capturado ya se había movido en el 83.5 % de los renglones de
             31-60 días y en el 98.7 % de los de 60+. Aprobar eso es ordenar a un precio que no
             existe, y la ficha no lo decía en ningún lado. Las TRES salidas llevan rótulos
             distintos a propósito: "sin medir" no es "al día" (ADR-056). -->
        <!-- [PQ.110] D41 (Edgar, 2026-11-13): «se cancela sólo la OC». La requisición no cambia de
             estado cuando su OC se cancela desde la Suite: lo dice aquí, con quién, cuándo y por qué. -->
        @if (r.oc_cancelada; as c) {
          <div class="rd-ruta" role="status">
            <i class="pi pi-ban" aria-hidden="true"></i>
            <span>Su orden de compra <strong>{{ r.oc_folio }}</strong> de {{ r.oc_sucursal | sucursal }} <strong>se canceló en Kepler</strong>
              desde la Suite el {{ c.en | date:'dd/MM/yy HH:mm' }} por {{ c.por || 'alguien sin nombre registrado' }}: «{{ c.motivo }}».
              @if (c.requisicion_reabierta) { En Kepler, esta requisición volvió a pendiente; en la Suite se queda como está. }</span>
          </div>
        }
        <!-- [PQ.196] D52: si la orden de Kepler ya no suma lo que se repartió, se ve aquí, antes de imprimir. -->
        @if (seReparte(r) && reparto()?.cuadre?.cuadra === false) {
          <div class="rd-ruta" role="status">
            <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
            <span>La orden de Kepler <strong>no suma lo mismo</strong> que la repartición: la hoja imprime lo que se pidió.</span>
          </div>
        } @else if (seReparte(r) && reparto()?.cuadre?.edicion_sin_reflejar) {
          <div class="rd-ruta" role="status">
            <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
            <span>La orden se cambió y Kepler aún muestra la cantidad anterior: la hoja imprime lo que se pidió.</span>
          </div>
        }
        <!-- [RQ.8] DE DÓNDE VIENE Y A DÓNDE VA. Se DERIVA de la FK bajada→compra, no se copia:
             las sucursales destino de una compra consolidada SON los destinos de sus bajadas. -->
        @if (r.bajadas?.length) {
          <div class="rd-ruta" role="status">
            <i class="pi pi-sitemap" aria-hidden="true"></i>
            <span>Esta compra <strong>se consolida</strong>: entrega en <strong>{{ r.warehouse_code | sucursal }}</strong> y baja por traspaso a
              @for (b of r.bajadas; track b.id) {<a class="rd-ruta-l" [routerLink]="['/compras/requisiciones', b.id]">{{ b.name || (b.code | sucursal) }}</a>@if (!$last) {<span>, </span>}}
              — {{ r.bajadas.length }} traspaso(s) generado(s) con ella.</span>
          </div>
        }
        @if (r.origen; as o) {
          <div class="rd-ruta" role="status">
            <i class="pi pi-arrow-up-right" aria-hidden="true"></i>
            <span>Este traspaso <strong>baja una compra</strong>: <a class="rd-ruta-l" [routerLink]="['/compras/requisiciones', o.id]">{{ o.folio }}</a>
              @if (o.supplier_name) { a {{ o.supplier_name }} }({{ estadoLabel($any(o.estado)) }}).</span>
          </div>
        }
        <!-- [KR.8] DÓNDE ESTÁ ESTA REQUISICIÓN EN KEPLER. Cuatro salidas, no dos: medido el
             2026-10-13, el 73 % de las requisiciones son traspasos y Kepler NO tiene documento
             que los reciba (N-A-6 / N-D-6 están muertos en las nueve sucursales). Sin
             declararlo, alguien buscaría en el ERP pedidos que nunca estuvieron.
             SIN ACENTOS GRAVES ACÁ: esto vive dentro de un template literal y un backtick
             cierra la cadena. Van siete veces que rompe el build de este repo. -->
        @if (keplerBanner(r); as kb) {
          <div class="rd-ruta" [class.rd-ruta-tenue]="kb.tenue" role="status">
            <i class="pi" [ngClass]="kb.icono" aria-hidden="true"></i>
            <span>{{ kb.texto }}</span>
            @if (kb.reintentable && canManage) {
              <button pButton type="button" class="p-button-sm p-button-text" [loading]="pushing()" (click)="pushKepler()"><span class="p-button-icon p-button-icon-left pi pi-replay" aria-hidden="true"></span><span class="p-button-label">Reintentar</span></button>
            }
            <!-- [PQ.198] Traspaso frenado porque quien surte ya tiene sus productos: la salida que su motivo
                 nombra. Destructiva (puede pedir dos veces): danger, separada, y el diálogo dice antes qué se repite. -->
            @if (kb.forzable && canForzar) {
              <button pButton type="button" class="p-button-sm p-button-text p-button-danger rd-canc-btn" (click)="abrirForzar()">
                <span class="p-button-icon p-button-icon-left pi pi-send" aria-hidden="true"></span><span class="p-button-label">Mandar de todos modos</span>
              </button>
            } @else if (kb.forzable) {
              <span class="rd-muted">Lo manda quien tiene permiso de escribir en Kepler.</span>
            }
            <!-- [KR.7] C3: cancelarla en Kepler, junto al dato que dice que sigue viva (Q.4). Sólo si el
                 servidor dice que se puede; destructiva, en p-button-danger y lejos de Aprobar. -->
            @if (cancFicha(kb).boton) {
              <button pButton type="button" class="p-button-sm p-button-text p-button-danger rd-canc-btn" (click)="abrirCancelarRq()">
                <span class="p-button-icon p-button-icon-left pi pi-ban" aria-hidden="true"></span><span class="p-button-label">Cancelar en Kepler</span>
              </button>
            }
          </div>
          <!-- [PQ.174] Los documentos que la frenan, con lo necesario para decidir si es la misma compra
               (cuándo, quién, cuánto, cuántos productos comparte) y la salida en la misma fila. -->
          @if (kb.docs?.length) {
            <ul class="rd-docs" aria-label="Documentos de Kepler que detienen el envío">
              @for (d of kb.docs; track d.sucursal + d.folio) {
                @let f = docFrenoDe(r, d);
                <li class="rd-doc">
                  <span class="rd-doc-txt"><strong>{{ f.titulo }}</strong><span class="rd-doc-det">{{ f.detalle }}</span>
                    @if (f.nota) { <span class="rd-doc-det">{{ f.nota }}</span> }</span>
                  @if (f.ligable && canManage) {
                    <button pButton type="button" class="p-button-sm p-button-outlined" (click)="abrirLigar(d)"
                            [attr.aria-label]="'Ligar a la OC ' + d.folio"><span class="p-button-icon p-button-icon-left pi pi-link" aria-hidden="true"></span><span class="p-button-label">Ligar esta OC</span></button>
                  }
                </li>
              }
            </ul>
          }
          <!-- [PQ.202] El rechazo que ya traía antes del duplicado, junto a las salidas. No dice que siga mal: la ficha pudo corregirse después. -->
          @if (porCorregir(r); as motivo) {
            <div class="rd-ruta" role="status">
              <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
              <span><strong>Kepler ya la había rechazado.</strong> Antes de mandarla, revisa que esto ya esté corregido: {{ motivo }}</span>
            </div>
          }
          @if (kb.docs?.length) {
            <!-- [PQ.186] LA TERCERA SALIDA. Sale solo cuando NINGUN documento es ligable: si hay OC
                 que ligar, ligar es la salida correcta y esta no compite con ella. Destructiva de
                 verdad (puede comprar dos veces), asi que va en danger, separada, y el dialogo dice
                 ANTES que se repite. Von Restorff + poka-yoke. -->
            @if (sinSalida(r) && canForzar) {
              <div class="rd-ruta rd-ruta-tenue" role="status">
                <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
                <span>Ninguna de esas OC se puede ligar: ya son de otra requisición.</span>
                <button pButton type="button" class="p-button-sm p-button-text p-button-danger rd-canc-btn" (click)="abrirForzar()">
                  <span class="p-button-icon p-button-icon-left pi pi-send" aria-hidden="true"></span><span class="p-button-label">Mandar de todos modos</span>
                </button>
              </div>
            } @else if (sinSalida(r)) {
              <!-- [PQ.202] Sin la llave, la unica salida a la vista era Reintentar, que el freno vuelve a detener. -->
              <div class="rd-ruta rd-ruta-tenue" role="status">
                <i class="pi pi-info-circle" aria-hidden="true"></i>
                <span>Mientras Kepler tenga esos documentos, «Reintentar» no la manda. Si es una compra aparte, <strong>pídele a un administrador que la mande</strong>.</span>
              </div>
            }
          }
          @if (cancFicha(kb).nota; as nota) {
            <div class="rd-ruta rd-ruta-tenue" role="status">
              <i class="pi pi-info-circle" aria-hidden="true"></i>
              <span>{{ nota }}</span>
            </div>
          }
        }
        @if (r.lote; as l) {
          <div class="rd-ruta rd-ruta-tenue" role="status">
            <i class="pi pi-objects-column" aria-hidden="true"></i>
            <span>Salió del lote <strong>{{ l.folio || 'sin folio' }}</strong>, junto con otros <strong>{{ l.documentos - 1 }}</strong> documento(s).
              <a class="rd-ruta-l" routerLink="/compras/requisiciones">Ver el lote</a></span>
          </div>
        }
        @if (vigBanner(r); as b) {
          <div class="rd-vig" [ngClass]="'rd-vig-' + b.tono" role="status">
            <i class="pi" [ngClass]="b.icono" aria-hidden="true"></i>
            <span>{{ b.texto }}</span>
          </div>
        }
        <app-metric-strip [items]="kpiItems(r)" ariaLabel="Resumen de la requisición" />

        <p-table [value]="r.lines" styleClass="p-datatable-sm rd-table">
          <ng-template #header>
            <tr>
              <th>SKU</th><th>Producto</th>
              @if (conDestino(r)) { <th>Para</th> }
              @if (variosOrigenes(r)) { <th>Origen</th> }
              <!-- [PQ.167] La unidad: cajas. Medido el 2026-11-27 en las requisiciones de 60 días, por todos los caminos
                   (pedido, Autoabasto, sucursal): el costo del renglón es el de CAJA en 97 %+ y el de pieza en 0. -->
              <th class="rd-r" title="Existencia al armar la requisición, en cajas.">Existencia (cj)</th><th class="rd-r" title="En cajas.">Reorden (cj)</th><th class="rd-r" title="En cajas.">Sugerido (cj)</th>
              <th class="rd-r" title="Cajas que se piden: es la cantidad que va a Kepler, convertida a su unidad.">Pedir (cj)</th>
              @if (showRecibido()) { <th class="rd-r">Recibido</th> }
              <th class="rd-r" title="El costo que se escribe en el renglón de Kepler: sin impuestos.">Costo unit. sin IVA</th>
              @if (r.total_cost_ci != null) { <th class="rd-r" title="Importe más el IVA y el IEPS de la ficha de Kepler: lo que se va a pagar, como arma la OC su total.">Importe con impuestos</th> }
              @else { <th class="rd-r">Importe sin IVA</th> }
            </tr>
          </ng-template>
          <ng-template #body let-l>
            <tr>
              <td class="rd-mono">{{ l.sku }}</td>
              <td>{{ l.nombre }}</td>
              @if (conDestino(r)) {
                <td>@if (l.destination_warehouse_id) { {{ l.destination_warehouse_name || (l.destination_warehouse_code | sucursal) }} }
                  @else { <span class="rd-sinmedir" title="Renglón capturado antes del 19-oct-2026: no guardó su sucursal">sin dato</span> }</td>
              }
              @if (variosOrigenes(r)) {
                <td class="rd-muted">
                  @if (l.source_type === 'branch') { <span class="rd-src-branch">Traspaso</span> }
                  @else { {{ l.supplier_name || 'Proveedor' }} }
                </td>
              }
              <td class="rd-r rd-muted">{{ l.on_hand | number:'1.0-0' }}</td>
              <td class="rd-r rd-muted">{{ l.reorder_point | number:'1.0-0' }}</td>
              <td class="rd-r rd-muted">{{ l.suggested_qty | number:'1.0-0' }}</td>
              <td class="rd-r rd-strong">{{ l.final_qty | number:'1.0-0' }}</td>
              @if (showRecibido()) {
                <td class="rd-r">{{ l.received_qty != null ? (l.received_qty | number:'1.0-0') : '—' }}
                  @if (l.received_qty != null && l.final_qty > 0) { <span class="rd-fill">{{ (l.received_qty / l.final_qty) | percent:'1.0-0' }}</span> }
                </td>
              }
              <td class="rd-r" [class.rd-movido]="l.costo_movido === true">{{ money(l.unit_cost) }}
                <!-- [RQ.1] El costo de HOY al lado del capturado, y sólo cuando NO coinciden:
                     repetirlo en los 130 renglones sanos sería ruido. NULL se declara con
                     "sin medir", nunca con un cero (un cero acá diría "hoy no cuesta nada"). -->
                @if (l.costo_movido === true) { <span class="rd-hoy" title="Costo de hoy según el plan vigente">hoy {{ money(l.costo_hoy) }}</span> }
                @else if (l.costo_movido === null) { <span class="rd-sinmedir" title="Este producto no tiene costo comparable hoy en este almacén">sin medir</span> }
              </td>
              <td class="rd-r">@if (r.total_cost_ci != null) { {{ money(l.line_cost_ci ?? l.line_cost) }}@if (l.imp == null) { <span class="rd-sinmedir" title="Sin tasa de impuestos en la ficha de Kepler: va sin IVA ni IEPS.">sin tasa</span> } } @else { {{ money(l.line_cost) }} }</td>
            </tr>
          </ng-template>
        </p-table>
      } @else if (!loading()) {
        <p class="rd-empty">Requisición no encontrada.</p>
      }
      <!-- [AB.32] Rechazar: si la pidió una sucursal, el motivo es obligatorio y la sucursal lo ve. -->
      <p-dialog [visible]="rechazoAbierto()" (visibleChange)="rechazoAbierto.set($event)" [modal]="true" [style]="{ width: '32rem' }"
                [breakpoints]="{ '40rem': '95vw' }" header="Rechazar requisición" [dismissableMask]="!busy()">
        <p class="rd-rech-p">
          @if (req()?.requested_by_branch) {
            La pidió una sucursal desde Autoabasto: <strong>escribe el motivo</strong>. La sucursal lo va a ver para saber si volver a pedirlo.
          } @else {
            Puedes dejar el motivo; queda guardado con quién la rechazó y cuándo.
          }
        </p>
        <label class="rd-rech-lab" for="rd-rech-motivo">Motivo @if (!req()?.requested_by_branch) { <span class="rd-muted">(opcional)</span> }</label>
        <textarea pTextarea id="rd-rech-motivo" class="rd-rech-motivo" rows="3" maxlength="500"
                  [ngModel]="motivoRechazo()" (ngModelChange)="motivoRechazo.set($event)"
                  placeholder="Por ejemplo: la matriz no tiene existencia; se compra directo la otra semana"></textarea>
        <ng-template #footer>
          <button pButton type="button" class="p-button-sm p-button-text" (click)="rechazoAbierto.set(false)" [disabled]="busy()">
            <span class="p-button-label">Cancelar</span>
          </button>
          <button pButton type="button" class="p-button-sm p-button-danger" (click)="reject()"
                  [disabled]="busy() || (!!req()?.requested_by_branch && !motivoRechazo().trim())">
            <span class="p-button-icon p-button-icon-left pi pi-times" aria-hidden="true"></span>
            <span class="p-button-label">Rechazar</span>
          </button>
        </ng-template>
      </p-dialog>

      <!-- [KR.7] C3: confirmar la cancelación en Kepler. Dice ANTES qué pasa allá y aquí (D43). -->
      <p-dialog [visible]="rqCancAbierto()" (visibleChange)="$event ? null : cerrarCancelarRq()" [modal]="true"
                [style]="{ width: '32rem' }" [breakpoints]="{ '40rem': '95vw' }"
                [dismissableMask]="!rqCancEnviando()" [closable]="!rqCancEnviando()" [closeOnEscape]="!rqCancEnviando()"
                [header]="'Cancelar en Kepler · requisición ' + (req()?.kepler_folio || '')">
        @if (req(); as r) {
          @if (rqCancResultado(); as k) {
            @if (k.estado === 'cancelada') {
              <p class="rd-canc-ok" role="status">
                <span class="pi pi-check-circle" aria-hidden="true"></span>
                <span>La requisición {{ k.folio }} de {{ k.sucursal | sucursal }} quedó cancelada en Kepler.
                  @if (k.suite_cancelada) { En la Suite también quedó cancelada, con tu motivo. }
                  @else if (r.estado === 'cancelled') { En la Suite ya estaba cancelada y conserva su motivo. }
                  @else { En la Suite NO quedó cancelada: avísale a Sistemas. }</span>
              </p>
              <p class="rd-muted rd-canc-hint">Kepler la refleja en su réplica en uno o dos minutos.</p>
            } @else {
              <p class="rd-canc-err" role="alert">Kepler no la canceló: {{ k.rechazo }}</p>
              <p class="rd-muted rd-canc-hint">No se escribió nada en Kepler. El intento quedó registrado con tu motivo.</p>
            }
          } @else {
            <p class="rd-muted rd-oc-sub">{{ r.supplier_name || 'sin proveedor' }} · {{ r.kepler_sucursal | sucursal }} · {{ montoTxt(r) }}</p>
            <p class="rd-canc-que">
              La requisición queda <strong>cancelada en Kepler</strong> y se borran sus renglones, igual que si la cancelaras allá.
              @if (r.estado === 'cancelled') { En la Suite ya está cancelada y conserva su motivo. }
              @else { En la Suite también queda cancelada, con tu motivo y tu nombre. }
            </p>
            <label class="rd-rech-lab" for="rd-canc-motivo">Por qué se cancela <span class="rd-muted">(obligatorio)</span></label>
            <textarea pTextarea id="rd-canc-motivo" class="rd-rech-motivo" rows="3" maxlength="500" [disabled]="rqCancEnviando()"
                      [ngModel]="rqCancMotivo()" (ngModelChange)="rqCancMotivo.set($event)"
                      placeholder="Por ejemplo: el proveedor ya no surte y no se va a pedir."></textarea>
            <p class="rd-muted rd-canc-hint">Al menos {{ motivoMin }} letras. Queda en la Suite junto a la requisición, con tu nombre.</p>
            @if (rqCancError()) { <p class="rd-canc-err" role="alert">{{ rqCancError() }}</p> }
          }
        }
        <ng-template #footer>
          @if (rqCancResultado()) {
            <button pButton type="button" class="p-button-sm" (click)="cerrarCancelarRq()"><span class="p-button-label">Cerrar</span></button>
          } @else {
            <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" [disabled]="rqCancEnviando()" (click)="cerrarCancelarRq()">
              <span class="p-button-label">Volver</span>
            </button>
            <button pButton type="button" class="p-button-sm p-button-danger" [disabled]="rqCancEnviando() || !motivoRqOk()" (click)="confirmarCancelarRq()">
              <span class="p-button-label">{{ rqCancEnviando() ? 'Cancelando en Kepler…' : 'Cancelar en Kepler' }}</span>
            </button>
          }
        </ng-template>
      </p-dialog>

      <!-- [PQ.174] «Es la misma compra»: dice ANTES qué pasa aquí y qué se queda como está en Kepler.
           Mientras liga no se cierra: la respuesta tardía no tendría dónde decir qué pasó. -->
      <p-dialog [visible]="!!ligarDoc()" (visibleChange)="$event ? null : cerrarLigar()" [modal]="true"
                [style]="{ width: '32rem' }" [breakpoints]="{ '40rem': '95vw' }"
                [dismissableMask]="!ligando()" [closable]="!ligando()" [closeOnEscape]="!ligando()"
                [header]="'Ligar a la OC ' + (ligarDoc()?.folio || '')">
        @if (req(); as r) {
          @if (ligarDoc(); as d) {
            <p class="rd-muted rd-oc-sub">{{ docFrenoDe(r, d).detalle }}</p>
            <p class="rd-canc-que">
              La {{ r.folio }} ({{ montoTxt(r) }}) queda <strong>ordenada con la OC {{ d.folio }}</strong> de {{ d.sucursal | sucursal }}:
              no se escribe otra en Kepler y su entrada de mercancía se sigue en esa OC.
              @if (otrasLigables(r, d); as otras) { Las OC {{ otras }} se quedan en Kepler como están. }
            </p>
            @if (ligarError(); as err) { <p class="rd-canc-err" role="alert">{{ err }}</p> }
          }
        }
        <ng-template #footer>
          <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" [disabled]="ligando()" (click)="cerrarLigar()">
            <span class="p-button-label">Volver</span>
          </button>
          <button pButton type="button" class="p-button-sm" [disabled]="ligando()" (click)="confirmarLigar()">
            <span class="p-button-icon p-button-icon-left pi pi-link" aria-hidden="true"></span>
            <span class="p-button-label">{{ ligando() ? 'Ligando…' : 'Ligar a la OC' }}</span>
          </button>
        </ng-template>
      </p-dialog>

      <!-- [PQ.186] Mandarla igual. Dice ANTES, por SKU, que es lo que Kepler ya tiene: quien firma
           tiene que poder ver que se repite sin salir de aqui. No se cierra mientras manda. -->
      <p-dialog [visible]="forzarAbierto()" (visibleChange)="$event ? null : cerrarForzar()" [modal]="true"
                [style]="{ width: '34rem' }" [breakpoints]="{ '40rem': '95vw' }"
                [dismissableMask]="!forzando()" [closable]="!forzando()" [closeOnEscape]="!forzando()"
                header="Mandar a Kepler de todos modos">
        @if (req(); as r) {
          @if (r.source_type === 'branch') {
            <!-- [PQ.198] El traspaso no tiene documentos que ligar: lo que se repite lo dice su motivo. -->
            <p class="rd-canc-que">
              El traspaso {{ r.folio }} se escribe en Kepler <strong>completo</strong>, aunque {{ r.source_warehouse_name || (r.source_warehouse_code | sucursal) }}
              ya tenga un pedido con parte de estos productos. Lo que ya está pedido <strong>se vuelve a pedir</strong>.
            </p>
            <!-- El motivo es secundario y la nota terciaria: sin clase de tamaño salían más grandes que el aviso (prueba visual del 17-dic, 390 px). -->
            @if (r.kepler_error) { <p class="rd-muted rd-canc-que">{{ r.kepler_error }}</p> }
            <p class="rd-muted rd-canc-hint">Queda anotado en las notas del traspaso quién lo mandó y qué pedido se ignoró.</p>
          } @else {
          <p class="rd-canc-que">
            La {{ r.folio }} ({{ montoTxt(r) }}) se escribe en Kepler <strong>completa</strong>, aunque el ERP ya tenga
            parte de esta compra. Lo que ya está allá <strong>se vuelve a pedir</strong>.
          </p>
          @if (docsQueFrenan(r); as ds) {
            <ul class="rd-docs" aria-label="Lo que Kepler ya tiene de esta compra">
              @for (d of ds; track d.sucursal + d.folio) {
                <li class="rd-doc"><span class="rd-doc-txt"><strong>{{ docFrenoDe(r, d).titulo }}</strong>
                  <span class="rd-doc-det">{{ docFrenoDe(r, d).detalle }}</span></span></li>
              }
            </ul>
          }
          @if (porCorregir(r); as motivo) {
            <p class="rd-canc-que"><strong>Kepler ya la había rechazado.</strong> Antes de mandarla, revisa que esto ya esté corregido: {{ motivo }}</p>
          }
          <p class="rd-muted rd-canc-hint">Queda anotado en las notas de la requisición quién la mandó y qué documentos se ignoraron.</p>
          }
          @if (forzarError(); as err) { <p class="rd-canc-err" role="alert">{{ err }}</p> }
        }
        <ng-template #footer>
          <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" [disabled]="forzando()" (click)="cerrarForzar()">
            <span class="p-button-label">Volver</span>
          </button>
          <button pButton type="button" class="p-button-sm p-button-danger" [disabled]="forzando()" (click)="confirmarForzar()">
            <span class="p-button-icon p-button-icon-left pi pi-send" aria-hidden="true"></span>
            <span class="p-button-label">{{ forzando() ? 'Mandando…' : 'Mandar de todos modos' }}</span>
          </button>
        </ng-template>
      </p-dialog>

      <!-- [PQ.16] D21 / RQ.15: el documento de Kepler se captura con sus DOS coordenadas (el folio
           se repite entre sucursales). Mismo diálogo que la bandeja. -->
      <p-dialog [visible]="ocVisible()" (visibleChange)="ocVisible.set($event)" [modal]="true" [style]="{ width: '28rem' }"
                [header]="req()?.source_type === 'branch' ? '¿Con qué traspaso de Kepler salió?' : '¿Con qué orden de compra de Kepler se ordenó?'" [draggable]="false">
        @if (req(); as r) {
          <p class="rd-muted rd-oc-sub">{{ r.folio }} · {{ montoTxt(r) }} · {{ r.supplier_name || 'sin proveedor' }}</p>
          <div class="rd-oc-form">
            <label class="rd-oc-lbl" for="rdOcSuc">Sucursal donde se capturó en Kepler</label>
            <input id="rdOcSuc" pInputText type="text" [(ngModel)]="ocSucursal" class="rd-oc-in" placeholder="00" autocomplete="off" />
            <label class="rd-oc-lbl" for="rdOcFol">Folio en Kepler</label>
            <input id="rdOcFol" pInputText type="text" [(ngModel)]="ocFolio" class="rd-oc-in" placeholder="0007103" autocomplete="off" (keyup.enter)="guardarOc()" />
            <p class="rd-oc-hint">Es el folio con el que Kepler identifica el documento. Con él, la requisición se sigue hasta la entrada de mercancía (X-A-40) y la factura. La Suite ya no genera su propia orden (D21).</p>
          </div>
        }
        <ng-template #footer>
          <button pButton type="button" class="p-button-text" (click)="ocVisible.set(false)"><span class="p-button-label">Cancelar</span></button>
          <button pButton type="button" [disabled]="!ocSucursal.trim() || !ocFolio.trim() || busy()" (click)="guardarOc()"><span class="p-button-label">Marcar como ordenada</span></button>
        </ng-template>
      </p-dialog>
    </div>
  `,
  styles: [`
    /* [PQ.16] folio de Kepler en el detalle */
    .rd-oc { font-family: var(--font-mono); font-size: var(--fs-sm); color: var(--text-muted); align-self: center; }
    .rd-oc-sin { font-family: inherit; }
    .rd-oc-sub { margin: 0 0 .6rem; }
    .rd-oc-form { display: grid; gap: .35rem; }
    .rd-oc-lbl { font-size: var(--fs-xs); color: var(--text-muted); }
    .rd-oc-in { width: 100%; }
    .rd-oc-hint { margin: .5rem 0 0; font-size: var(--fs-xs); color: var(--text-muted); }
    /* [AB.32] Rechazar con motivo */
    .rd-rech-p { margin: 0 0 .6rem; font-size: var(--fs-sm); line-height: 1.45; }
    .rd-rech-lab { display: block; margin-bottom: .25rem; font-size: var(--fs-sm); font-weight: 600; }
    .rd-rech-motivo { width: 100%; }
    .rd-muted { color: var(--text-muted); font-weight: 400; }
    /* [KR.7] Cancelar en Kepler: destructiva (p-button-danger), nunca --action; empujada al final del renglón. */
    .rd-canc-btn { margin-left: auto; flex-shrink: 0; }
    .rd-canc-que { margin: 0 0 .6rem; font-size: var(--fs-sm); line-height: 1.5; }
    .rd-docs + .rd-canc-que { margin-top: .6rem; }
    .rd-canc-hint { margin: .35rem 0 0; font-size: var(--fs-xs); }
    .rd-canc-ok { display: flex; gap: .45rem; align-items: flex-start; margin: 0; font-size: var(--fs-sm); line-height: 1.5; }
    .rd-canc-ok .pi { color: var(--ok-fg); margin-top: .2rem; }
    .rd-canc-err { margin: .35rem 0 0; color: var(--bad-fg); font-size: var(--fs-sm); line-height: 1.45; }
    :host { display: block; }
    .rd-back { margin-bottom: .25rem; margin-left: -.5rem; }
    .surf-page-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 1rem; }
    .rd-actions { display: flex; flex-wrap: wrap; gap: .5rem; }
    app-metric-strip { display:block; margin: 1rem 0; }
    .rd-table { font-size: .84rem; }
    .rd-r { text-align: right; font-variant-numeric: tabular-nums; }
    .rd-mono { font-family: var(--font-mono, ui-monospace, monospace); font-size: .8rem; }
    .rd-muted { color: var(--text-muted); } .rd-strong { font-weight: 700; }
    .rd-src-branch { color: var(--action); font-weight: 600; }
    .rd-fill { margin-left: .35rem; font-size: .72rem; color: var(--text-muted); }
    /* [RQ.1] Vigencia: tres estados, tres lecturas. El gris NO es el verde — "no se midió" es su
       propio resultado y se ve distinto a propósito. */
    /* [RQ.8] De dónde viene y a dónde va. */
    .rd-ruta { display: flex; align-items: center; gap: .6rem; margin: .75rem 0 0;
               padding: .5rem .7rem; border-radius: var(--radius-md);
               border: 1px solid var(--surface-border); background: var(--surface-card); font-size: var(--fs-sm); }
    .rd-ruta i { color: var(--action); }
    /* [PQ.112.8] Con un motivo de varios renglones el boton se encogia y recortaba su rotulo
       ("Reintent" en escritorio, "einte" a 390 px; medido con la prueba visual del 2026-12-02).
       No se encoge, y al dedo mide lo que pide el token (44 px en pointer coarse, nada en raton). */
    .rd-ruta > button { flex-shrink: 0; min-height: var(--tap-min); }
    /* [PQ.198] A 390 px un boton ancho («Mandar de todos modos», 170 px) dejaba el motivo en una columna de 17
       renglones (prueba visual del 2026-12-17). En angosto el texto toma el renglon y las salidas bajan, como .rd-doc. */
    @media (max-width: 40rem) { .rd-ruta { flex-wrap: wrap; } .rd-ruta > i + span { flex: 1 1 calc(100% - 2rem); } .rd-ruta > button { margin-left: auto; } }
    /* [PQ.174] Los documentos que frenan el envío, debajo de su aviso: texto a la izquierda, su salida a la derecha. */
    .rd-docs { list-style: none; margin: .35rem 0 0; padding: 0; display: grid; gap: .35rem; }
    .rd-doc { display: flex; align-items: center; gap: .75rem; padding: .45rem .7rem;
              border: 1px solid var(--border-color); border-radius: var(--r-md); font-size: var(--fs-sm); }
    .rd-doc-txt { display: grid; gap: .1rem; min-width: 0; flex: 1 1 auto; }
    .rd-doc-det { color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .rd-doc > button { flex-shrink: 0; min-height: var(--tap-min); }
    @media (max-width: 40rem) { .rd-doc { flex-wrap: wrap; } .rd-doc > button { width: 100%; } }
    .rd-ruta-tenue { opacity: .85; }
    .rd-ruta-tenue i { color: var(--text-muted); }
    .rd-ruta-l { font-weight: 600; }
    .rd-vig { display: flex; align-items: center; gap: .6rem; margin: 1rem 0 0;
              padding: .6rem .8rem; border-radius: var(--radius-md); border: 1px solid; font-size: var(--fs-body); }
    .rd-vig-ok { border-color: var(--ok-border); background: var(--ok-soft-bg); }
    .rd-vig-ok i { color: var(--ok-soft-fg); }
    .rd-vig-mal { border-color: var(--warn-border); background: var(--warn-soft-bg); }
    .rd-vig-mal i { color: var(--warn-soft-fg); }
    .rd-vig-gris { border-color: var(--surface-border); background: var(--surface-card); }
    .rd-vig-gris i { color: var(--text-muted); }
    .rd-movido { color: var(--warn-soft-fg); font-weight: 700; }
    .rd-hoy, .rd-sinmedir { display: block; font-size: var(--fs-xs); font-weight: 500; color: var(--text-muted); }
    .rd-empty { color: var(--text-muted); padding: 2rem; text-align: center; }
  `],
})
export class ComprasRequisicionDetalleComponent implements OnInit {
  private readonly api = inject(ComprasService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly toast = inject(MessageService);
  private readonly perms = inject(PermissionsService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  req = signal<RequisitionDetail | null>(null);

  /** `[PQ.23]` Compra consolidada: el mismo SKU sale una vez por sucursal destino. */
  conDestino(r: RequisitionDetail): boolean {
    return (r.bajadas?.length ?? 0) > 0 || r.lines.some((l) => !!l.destination_warehouse_id);
  }
  /** `[PQ.23]` La columna Origen sólo informa si hay más de un origen; si no, repite el encabezado. */
  variosOrigenes(r: RequisitionDetail): boolean {
    const o = new Set(r.lines.map((l) => (l.source_type === 'branch' ? 'traspaso' : l.supplier_name || '')));
    if (o.size !== 1) return o.size > 1;
    return [...o][0] !== (r.supplier_name || '');
  }

  /** `[PQ.162]` El monto de la requisición con su base dicha: con impuestos si se midió, si no sin IVA. */
  montoTxt(r: RequisitionDetail): string {
    return r.total_cost_ci != null ? `${this.money(r.total_cost_ci)} con impuestos` : `${this.money(r.total_cost)} sin IVA`;
  }

  kpiItems(r: RequisitionDetail): MetricStripItem[] {
    const fmtDate = (d: any) => d ? new Date(d).toLocaleString('es-MX', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
    const items: MetricStripItem[] = [
      // [PQ.168] Son CAJAS: total_units = Σ final_qty, medido en 3,349 de 3,349 requisiciones de 60 días.
      { label: 'Cajas', value: r.total_units },
      // `[PQ.23]` Sin impuestos: Kepler suma IVA e IEPS al total del documento (RQ-2026-01601:
      // $787,585 aquí, $850,496.05 en Kepler). Sin decirlo, las dos cifras parecen no cuadrar.
      // `[PQ.162]` Una compra se paga con impuestos (Edgar, 2026-11-27): eso es lo que se aprueba. El
      // subtotal sin impuestos queda abajo porque es lo que Kepler escribe en los renglones.
      r.total_cost_ci != null
        ? { label: r.source_type === 'branch' ? 'Con impuestos' : 'A pagar', value: r.total_cost_ci, format: 'currency', tone: 'brand',
            sub: `con IVA e IEPS · ${this.money(r.total_cost)} sin impuestos`
              + (r.sin_tasa ? ` · ${r.sin_tasa} renglón(es) sin tasa en Kepler` : '') }
        : { label: 'Costo estimado', value: r.total_cost, format: 'currency', tone: 'brand',
            sub: r.source_type === 'branch' ? 'al costo, sin IVA' : 'sin IVA ni IEPS · no se pudo medir el impuesto' },
      { label: 'Creada', value: fmtDate(r.created_at), format: 'text' },
    ];
    if (r.notes) items.push({ label: 'Nota', value: r.notes, format: 'text' });
    // `[AB.32]` Por qué se rechazó, con la misma voz que la ve la sucursal.
    // `[KR.7]` Si se canceló en Kepler desde la Suite (D43), el renglón «En Kepler» ya dice cuándo, quién y por
    // qué: aquí se diría otra vez, y como «rechazo», que no fue.
    const canceladaAca = !!r.kepler_cancelacion && (r.rejection_reason ?? '').startsWith(REQUISICION_CANCELADA_EN_KEPLER);
    // `[PQ.198]` El cierre del sistema no es un rechazo: dice por qué no salió, sin el tono de algo que está mal.
    if (r.rejection_reason && !canceladaAca) {
      items.push(cerradoPorNoSalir(r)
        ? { label: 'Por qué no salió', value: r.rejection_reason, format: 'text' }
        : { label: 'Motivo del rechazo', value: r.rejection_reason, format: 'text', tone: 'bad' });
    }
    return items;
  }
  loading = signal(true);
  busy = signal(false);
  exporting = signal(false);
  canManage = this.perms.isAdmin() || !!this.auth.user()?.permissions?.[Permission.COMPRAS_REQUISICIONES_GESTIONAR];
  /**
   * `[PQ.186]` Forzar el envio NO es gestionar: puede comprar dos veces. `GESTIONAR` la tienen 169
   * personas en 28 puestos (medido en prod el 2026-12-11: cajeros, vendedores de ruta, surtidores);
   * esta es la llave de que se escribe en el ERP. Hoy nadie la tiene repartida, asi que en los
   * hechos la ejercen admin y superadmin hasta que se reparta.
   */
  canForzar = this.perms.isAdmin() || !!this.auth.user()?.permissions?.[Permission.COMPRAS_KEPLER_ESCRITURA];
  private id = '';

  /** Export XLSX con diseño (header + líneas + totales). Disponible en cualquier estado. */
  exportXlsx(): void {
    const r = this.req(); if (!r) return;
    this.exporting.set(true);
    this.api.exportRequisitionXlsx(r.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (resp) => { this.exporting.set(false); saveXlsxResponse(resp, `${r.folio}.xlsx`); },
      error: () => { this.exporting.set(false); this.toast.add({ severity: 'error', summary: 'Error', detail: 'No se pudo exportar.' }); },
    });
  }

  /**
   * `[PQ.196]` D53: la hoja de repartición también desde aquí, antes de que exista la orden y después de recibir.
   * Sólo si algún renglón va a otra sucursal que la que recibe (un destino igual al que recibe no se reparte).
   */
  seReparte(r: RequisitionDetail): boolean {
    // Cancelada (aquí, o su orden desde la Suite): no hay hoja que mandar al CEDIS.
    if (r.estado === 'cancelled' || r.oc_cancelada) return false;
    return r.lines.some((l) => !!l.destination_warehouse_code && l.destination_warehouse_code !== r.warehouse_code);
  }
  /** La repartición, leída al abrir la ficha para decir sin clic si la orden de Kepler ya no suma lo mismo. */
  readonly reparto = signal<ReparticionCompraDto | null>(null);
  private cargarReparto(r: RequisitionDetail): void {
    this.reparto.set(null);
    if (!this.seReparte(r)) return;
    this.api.requisicionReparticion(r.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => { if (this.req()?.id === r.id) this.reparto.set(d); },
      error: () => { /* El botón la vuelve a pedir y ahí se dice el error. */ },
    });
  }
  repartiendo = signal(false);
  imprimirReparticion(): void {
    const r = this.req();
    if (!r || this.repartiendo()) return;
    this.repartiendo.set(true);
    this.api.requisicionReparticion(r.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => {
        if (d.estado !== 'repartida') {
          this.toast.add({ severity: 'info', summary: 'Sin hoja de repartición', detail: d.motivo ?? 'Esta compra no se reparte.' });
          this.repartiendo.set(false);
          return;
        }
        this.reparto.set(d);
        generarReparticionPdf(d, this.auth.user()?.username || 'Compras', 'requisicion')
          .catch(() => this.toast.add({ severity: 'error', summary: 'No se generó el PDF de repartición', detail: 'Vuelve a intentar.' }))
          .finally(() => this.repartiendo.set(false));
      },
      error: (e) => {
        this.repartiendo.set(false);
        this.toast.add({ severity: 'error', summary: 'No se cargó la repartición', detail: motivoHttp(e, 'cargar la repartición') });
      },
    });
  }

  ngOnInit(): void {
    this.id = this.route.snapshot.paramMap.get('id') || '';
    this.load();
  }

  private load(): void {
    this.loading.set(true);
    this.api.getRequisition(this.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => { this.req.set(r); this.loading.set(false); this.revisarCancelacionRq(r); this.cargarReparto(r); },
      error: () => { this.loading.set(false); this.req.set(null); },
    });
  }

  // ── [KR.7] C3: cancelar la requisición en Kepler ─────────────────────────────────────────
  // La regla vive en el servidor (interruptor por sucursal, tope del día, regla de Kepler contra la réplica):
  // la ficha PREGUNTA si se puede antes de ofrecer el botón.
  readonly canCancelarRq = this.perms.has(Permission.COMPRAS_REQUISICION_CANCELAR);
  readonly motivoMin = OC_CANCELAR_MOTIVO_MIN;
  readonly rqCancInfo = signal<RequisicionCancelacionDisponibleDto | null>(null);
  readonly rqCancInfoError = signal(false);
  private rqCancInfoSub: Subscription | null = null;
  readonly rqCancAbierto = signal(false);
  readonly rqCancMotivo = signal('');
  readonly rqCancError = signal<string | null>(null);
  readonly rqCancEnviando = signal(false);
  readonly rqCancResultado = signal<RequisicionCancelacionDto | null>(null);
  /** La misma regla que el servidor (`motivoValido`): espacios colapsados, al menos N letras. */
  readonly motivoRqOk = computed(() => this.rqCancMotivo().replace(/\s+/g, ' ').trim().length >= OC_CANCELAR_MOTIVO_MIN);

  /** Botón o porqué, junto al renglón «En Kepler». La regla vive en `requisicion-en-kepler.ts` (pura). */
  cancFicha(kb: BannerKepler): CancelacionFicha {
    return cancelacionEnFicha(this.rqCancInfo(), this.rqCancInfoError(), kb);
  }

  private revisarCancelacionRq(r: RequisitionDetail): void {
    this.rqCancInfo.set(null);
    this.rqCancInfoError.set(false);
    this.rqCancInfoSub?.unsubscribe();
    // Sin llave, traspaso, sin folio de Kepler o ya cancelada desde aquí: no hay nada que preguntar.
    if (!this.canCancelarRq || r.source_type === 'branch' || !r.kepler_folio || r.kepler_cancelacion) return;
    this.rqCancInfoSub = this.api.requisicionCancelacion(r.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (info) => this.rqCancInfo.set(info),
      error: () => this.rqCancInfoError.set(true),
    });
  }

  abrirCancelarRq(): void {
    if (!this.rqCancInfo()?.disponible) return;
    this.rqCancMotivo.set('');
    this.rqCancError.set(null);
    this.rqCancResultado.set(null);
    this.rqCancAbierto.set(true);
    // Foco en el motivo: es lo único que falta para confirmar.
    setTimeout(() => (document.getElementById('rd-canc-motivo') as HTMLTextAreaElement | null)?.focus(), 0);
  }

  /** Mientras se envía no se cierra: la respuesta tardía no tendría dónde decir qué pasó en Kepler. */
  cerrarCancelarRq(): void {
    if (this.rqCancEnviando()) return;
    const cancelada = this.rqCancResultado()?.estado === 'cancelada';
    this.rqCancAbierto.set(false);
    this.rqCancResultado.set(null);
    // El estado de la Suite cambió (D43) y el renglón ya puede decir cuándo y quién.
    if (cancelada) this.load();
  }

  /** Ficha de la última petición: una respuesta vieja no pisa el diálogo actual. */
  private rqCancReq = 0;
  confirmarCancelarRq(): void {
    const r = this.req();
    if (!r || this.rqCancEnviando() || !this.motivoRqOk()) return;
    this.rqCancEnviando.set(true); // en el mismo clic: el doble clic no manda dos
    this.rqCancError.set(null);
    const req = ++this.rqCancReq;
    this.api.cancelarRequisicionKepler(r.id, this.rqCancMotivo()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (k) => {
        if (req !== this.rqCancReq) return;
        this.rqCancEnviando.set(false);
        this.rqCancResultado.set(k);
      },
      error: (e) => {
        if (req !== this.rqCancReq) return;
        this.rqCancEnviando.set(false);
        // Un 4xx/5xx del servidor trae su porqué. Sin respuesta NO se sabe si Kepler cambió: se dice así.
        this.rqCancError.set(e?.error?.message
          || 'No se pudo confirmar la cancelación. Vuelve a abrir la requisición para ver si quedó cancelada en Kepler.');
      },
    });
  }

  approve(): void {
    this.busy.set(true);
    this.api.approve(this.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      // `[KR.5]` Aprobar y "salió a Kepler" son DOS hechos: el primero siempre ocurre, el
      // segundo puede rebotar sin voltearlo. Un solo «Aprobada» los juntaría y dejaría creyendo
      // que el ERP ya la tiene.
      next: (r) => {
        this.busy.set(false);
        const k = r?.kepler;
        if (k?.estado === 'entregada') this.toast.add({ severity: 'success', summary: 'Aprobada', detail: `Escrita en Kepler con folio ${k.folio}.` });
        else if (k?.estado === 'no_salio') this.toast.add({ severity: 'warn', life: 14000, summary: 'Aprobada, pero NO salió a Kepler', detail: `${k.motivo} — se puede reintentar desde esta ficha.` });
        else this.toast.add({ severity: 'success', summary: 'Aprobada' });
        this.load();
      },
      // `[RQ.3]` El freno del servidor DICE por qué y cuál es la salida. Taparlo con un
      // "No se pudo aprobar" genérico dejaría al comprador sin saber que un clic lo resuelve.
      error: (e) => {
        this.busy.set(false);
        this.toast.add({ severity: 'warn', summary: 'No se aprobó', life: 12000, detail: e?.error?.message || 'No se pudo aprobar.' });
      },
    });
  }

  pushing = signal(false);
  /**
   * `[KR.8]` Dónde está esta requisición respecto de Kepler. **Cuatro salidas, y ninguna se
   * puede leer como otra** (ADR-056):
   *
   *  - **Traspaso** → no existe `X-A-30` que lo reciba. No es un error ni algo pendiente: es que
   *    el documento no existe en el ERP. Es el **73 % del volumen**, así que callarlo haría que
   *    alguien buscara en Kepler pedidos que nunca estuvieron.
   *  - **Salió** → folio del ERP, que es lo que se busca en Kepler.
   *  - **Salió y falló** → el motivo, para que una persona lo arregle. Reintentable.
   *  - **Todavía no salió** → aprobada en lote, o la integración apagada. Reintentable.
   *
   * ⛔ Devuelve `null` mientras la requisición no esté aprobada: antes de eso no hay nada que
   * decir, y un cartel de "no salió" en una pendiente se leería como una falla.
   */
  keplerBanner(r: RequisitionDetail): BannerKepler | null {
    // La regla vive en `requisicion-en-kepler.ts` (pura: se prueba y se muta sin el componente).
    return bannerKepler(r, this.estadoLabel(r.estado));
  }

  /** `[KR.4]` Reintento manual. Idempotente del lado del servidor. */
  pushKepler(): void {
    this.pushing.set(true);
    this.api.pushKepler(this.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.pushing.set(false);
        this.toast.add({ severity: 'success', summary: r.ya_estaba ? 'Ya estaba en Kepler' : 'Escrita en Kepler', detail: `Folio ${r.kepler?.folio}.` });
        this.load();
      },
      // ⭐ El servidor dice CUÁLES SKUs no resolvieron y por qué. Taparlo con un genérico deja a
      // quien aprueba sin nada que arreglar — que es la diferencia entre un aviso y un estorbo.
      error: (e) => {
        this.pushing.set(false);
        const malas: Array<{ sku: string; motivo?: string }> = e?.error?.lineas ?? [];
        const det = malas.length
          ? malas.slice(0, 4).map((l) => `${l.sku}: ${l.motivo}`).join(' · ') + (malas.length > 4 ? ` · y ${malas.length - 4} más` : '')
          : (e?.error?.message || 'No se pudo escribir en Kepler.');
        this.toast.add({ severity: 'warn', summary: 'No salió a Kepler', life: 16000, detail: det });
        this.load();
      },
    });
  }

  recalc = signal(false);
  /** `[RQ.1]` Trae los costos de hoy. Sólo el costo: las cantidades son del comprador. */
  recalcular(): void {
    this.recalc.set(true);
    this.api.recalcularRequisicion(this.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.recalc.set(false);
        this.toast.add({
          severity: r.renglones_actualizados ? 'success' : 'info',
          summary: r.renglones_actualizados ? `${r.renglones_actualizados} renglón(es) al costo de hoy` : 'Ya estaban al día',
          detail: `Nuevo total: ${this.money(r.total_cost)} sin impuestos`, life: 8000,
        });
        this.load();
      },
      error: (e) => {
        this.recalc.set(false);
        this.toast.add({ severity: 'error', summary: 'No se pudo recalcular', detail: e?.error?.message || 'Intenta de nuevo.' });
      },
    });
  }

  /**
   * `[RQ.1]` El banner de vigencia: al día, movido o sin costo de hoy para comparar. `[PQ.175]` La regla
   * vive en `requisicion-vigencia.ts` (pura): ya no dice «aprobar está frenado» de una aprobada, ni de
   * una pendiente que se pone al día sola al aprobar (5 % o menos).
   */
  vigBanner(r: RequisitionDetail): AvisoVigencia | null {
    return avisoVigencia(r, (n) => this.money(n));
  }

  // ── [PQ.174] «Es la misma compra»: ligarla a la OC que Kepler ya tiene ─────────────────────────
  readonly ligarDoc = signal<RequisicionDocYaEnKeplerDto | null>(null);
  readonly ligando = signal(false);
  readonly ligarError = signal<string | null>(null);

  /** Los productos de esta requisición (los que piden cantidad), para decir cuántos comparte cada OC. */
  productosRq(r: RequisitionDetail): number {
    return new Set(r.lines.filter((l) => Number(l.final_qty) > 0).map((l) => l.sku)).size;
  }
  docFrenoDe(r: RequisitionDetail, d: RequisicionDocYaEnKeplerDto): DocFreno {
    return docFreno(d, this.productosRq(r), (n) => this.money(n));
  }
  /** Las otras OC que también se podrían ligar: se dice que se quedan en Kepler como están. */
  otrasLigables(r: RequisitionDetail, d: RequisicionDocYaEnKeplerDto): string {
    return (r.ya_en_kepler ?? []).filter((o) => o.tipo === 'oc' && !o.ligada_a && o.folio !== d.folio).map((o) => o.folio).join(', ');
  }
  abrirLigar(d: RequisicionDocYaEnKeplerDto): void {
    if (!this.canManage) return;
    this.ligarError.set(null);
    this.ligarDoc.set(d);
  }
  cerrarLigar(): void {
    if (this.ligando()) return;
    this.ligarDoc.set(null);
  }
  confirmarLigar(): void {
    const r = this.req();
    const d = this.ligarDoc();
    if (!r || !d || this.ligando()) return;
    this.ligando.set(true); // en el mismo clic: el doble clic no manda dos
    this.ligarError.set(null);
    this.api.ligarOcKepler(r.id, { oc_sucursal: d.sucursal, oc_folio: d.folio }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (x) => {
        this.ligando.set(false);
        this.ligarDoc.set(null);
        this.toast.add({ severity: 'success', life: 6000, summary: `${x.folio} ligada a su OC`, detail: `Queda ordenada con la OC ${x.oc_folio} de ${warehouseName(x.oc_sucursal)}.` });
        this.load();
      },
      // No se cierra: el porqué se lee junto a lo que se intentó (409 = la OC ya es de otra requisición).
      error: (e) => { this.ligando.set(false); this.ligarError.set(motivoHttp(e, 'ligar la requisición a la OC')); },
    });
  }
  // ── `[PQ.186]` Mandarla igual: la salida cuando no hay OC que ligar ──────────────────
  readonly forzarAbierto = signal(false);
  readonly forzando = signal(false);
  readonly forzarError = signal<string | null>(null);
  /** Los documentos que la frenan; `[]` si ninguno. */
  docsQueFrenan(r: RequisitionDetail): RequisicionDocYaEnKeplerDto[] { return r.ya_en_kepler ?? []; }
  /** `[PQ.186]` La regla vive en `requisicion-en-kepler.ts`, donde la prueba la ejerce de verdad. */
  sinSalida(r: RequisitionDetail): boolean { return sinSalidaDelFreno(this.docsQueFrenan(r)); }
  /** `[PQ.202]` El rechazo que ya traía cuando la frenó el duplicado (la regla vive en `requisicion-en-kepler.ts`). */
  porCorregir(r: RequisitionDetail): string | null { return rechazoPorCorregir(r); }
  abrirForzar(): void {
    if (!this.canForzar) return;
    this.forzarError.set(null);
    this.forzarAbierto.set(true);
  }
  cerrarForzar(): void {
    if (this.forzando()) return;
    this.forzarAbierto.set(false);
  }
  confirmarForzar(): void {
    const r = this.req();
    if (!r || this.forzando()) return;
    this.forzando.set(true); // en el mismo clic: el doble clic no escribe dos documentos
    this.forzarError.set(null);
    this.api.pushKeplerForzado(r.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (x) => {
        this.forzando.set(false);
        this.forzarAbierto.set(false);
        this.toast.add({ severity: 'success', life: 9000, summary: `${r.folio} mandada a Kepler`,
          detail: x.kepler?.folio ? `Quedo como ${x.kepler.folio}. Quedo anotado en las notas que se mando de todos modos.` : 'Quedo anotado en las notas que se mando de todos modos.' });
        this.load();
      },
      // No se cierra: el porque se lee junto a lo que se intento.
      error: (e) => { this.forzando.set(false); this.forzarError.set(motivoHttp(e, 'mandar la requisicion a Kepler')); },
    });
  }

  /** `[AB.32]` Rechazar pasa por el diálogo: una de sucursal exige motivo (el servidor también). */
  readonly rechazoAbierto = signal(false);
  readonly motivoRechazo = signal('');
  abrirRechazo(): void {
    this.motivoRechazo.set('');
    this.rechazoAbierto.set(true);
  }
  reject(): void {
    const motivo = this.motivoRechazo().trim();
    if (this.req()?.requested_by_branch && !motivo) return;
    this.busy.set(true);
    this.api.reject(this.id, motivo || null).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => { this.busy.set(false); this.rechazoAbierto.set(false); this.toast.add({ severity: 'info', summary: 'Rechazada' }); this.load(); },
      error: (e) => { this.busy.set(false); this.toast.add({ severity: 'error', summary: 'No se pudo rechazar', detail: e?.error?.message || 'Intenta de nuevo.' }); },
    });
  }
  // ── [PQ.16] D21: el documento es el de Kepler; acá se captura su folio (RQ.15) ─────────────
  // RA.15 generaba una OC propia (`createPOFromRequisition`) y navegaba a ella. Medido el
  // 2026-10-26: 235 OC propias por $26.6 M y 0 requisiciones con folio de Kepler. Se retira.
  readonly ocVisible = signal(false);
  ocSucursal = '';
  ocFolio = '';

  abrirOc(): void {
    const r = this.req();
    if (!r) return;
    // Se propone la sucursal de la requisición, no se impone (la OC puede capturarse en otra plaza).
    this.ocSucursal = String(r.warehouse_code || '').trim();
    this.ocFolio = '';
    this.ocVisible.set(true);
  }

  guardarOc(): void {
    const r = this.req();
    const suc = this.ocSucursal.trim();
    const fol = this.ocFolio.trim();
    if (!r || !suc || !fol) return;
    this.busy.set(true);
    this.api.markOrdered(this.id, { oc_sucursal: suc, oc_folio: fol }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.busy.set(false); this.ocVisible.set(false);
        this.toast.add({ severity: 'success', life: 5000, summary: `${r.folio} ordenada`, detail: `Documento de Kepler ${suc}·${fol}` });
        this.load();
      },
      error: (e) => {
        // No se cierra el diálogo: lo capturado sigue en pantalla para corregirlo (409 = folio repetido).
        this.busy.set(false);
        this.toast.add({ severity: 'error', life: 12000, summary: 'No se pudo marcar como ordenada',
          detail: e?.error?.message || (e?.status === 409 ? 'Ese documento ya está capturado en otra requisición.' : 'Intenta de nuevo.') });
      },
    });
  }
  /** Navega a la OC ya generada desde esta requisición. */
  goToPO(): void {
    const poId = this.req()?.purchase_order_id;
    if (poId) this.router.navigate(['/compras/ordenes', poId]);
    else this.router.navigate(['/compras/ordenes']);
  }

  /** Muestra la columna Recibido cuando la requisición ya está en recepción o recibida. */
  showRecibido(): boolean { const e = this.req()?.estado; return e === 'ordered' || e === 'received'; }

  money(v: number | string | null | undefined) { return (Number(v ?? 0) || 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }); }
  basisLabel(b: string) { return ({ min: 'mínimo', reorder: 'reorden', max: 'máximo' } as Record<string, string>)[b] || b; }
  estadoLabel(e: RequisitionEstado) { return ({ draft: 'Borrador', pending_approval: 'Pendiente', approved: 'Aprobada', ordered: 'Ordenada', received: 'Recibida', cancelled: 'Cancelada' } as Record<RequisitionEstado, string>)[e]; }
  estadoSev(e: RequisitionEstado): Sev { return ({ draft: 'secondary', pending_approval: 'warn', approved: 'success', ordered: 'info', received: 'success', cancelled: 'danger' } as Record<RequisitionEstado, Sev>)[e]; }
  /** `[PQ.112.4]` V0: «Recibida parcial» si a su OC le faltan renglones en Kepler; lo no medido conserva «Recibida». */
  estadoFicha(r: RequisitionDetail): string {
    // `[PQ.198]` Lo cerró el sistema porque no salió a tiempo: no lo rechazó nadie.
    if (cerradoPorNoSalir(r)) return 'No salió';
    return r.estado === 'received' ? rotuloRecibida(r.recepcion_oc) : this.estadoLabel(r.estado);
  }
  sevFicha(r: RequisitionDetail): Sev {
    if (cerradoPorNoSalir(r)) return 'secondary';
    return r.estado === 'received' && estadoDeRecepcion(r.recepcion_oc) === 'parcial' ? 'warn' : this.estadoSev(r.estado);
  }
}
