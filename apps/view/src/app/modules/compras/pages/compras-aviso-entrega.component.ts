import { ChangeDetectionStrategy, Component, DestroyRef, HostListener, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, debounceTime, type Subscription } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { SelectModule } from 'primeng/select';
import { DialogModule } from 'primeng/dialog';
import { TextareaModule } from 'primeng/textarea';
import { InputTextModule } from 'primeng/inputtext';
import {
  claveRenglonOc, factorManualValido, FACTOR_MANUAL_MAX, FACTOR_MANUAL_MIN,
  type AvisoEntrega, type ConfirmarAvisoEntregaDto, type ErrorDeEleccion, type EstadoRenglonAviso, type EvaluacionAvisoEntrega,
  type FacturaDelAviso, type OcLineRef, type PropuestaAvisoEntrega, type RenglonDelAviso, type RenglonOcDelAviso,
} from '@megadulces/contracts/http/supplier-delivery-notice';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import type { HasUnsavedChanges } from '../../../core/guards/unsaved-changes.guard';
import { AvisosEntregaService, errorLegible, motivoAviso } from '../avisos-entrega.service';
import { folioDeFactura } from '../components/oc-facturas-proveedor.component';

/**
 * Cómo queda un concepto: va contra su orden y cuadra, va con alguna diferencia, queda fuera, hay que corregirlo, o la
 * persona lo cambió y su resultado todavía no llega (revisión del PR: antes se veía el de la propuesta, que ya no aplica).
 */
type Grupo = 'cuadra' | 'diferencia' | 'fuera' | 'corregir' | 'revisando';

const ESTADO: Record<EstadoRenglonAviso, string> = {
  cuadra: 'Cuadra con su orden',
  precio_distinto: 'Precio distinto al de la orden',
  excede_pendiente: 'Trae más de lo que falta por llegar',
  sin_precio: 'Sin precio para comparar con la orden',
  otra_escala_sin_factor: 'La unidad no casa con la de la orden',
  otra_escala_ambigua: 'No se puede decidir la unidad contra la orden',
  sin_codigo: 'Sin código del proveedor: elige su renglón',
  sin_equivalencia: 'La Suite no conoce su código: elige su renglón',
  equivalencia_inestable: 'Su código cayó en varios productos: elige su renglón',
  equivalencia_posterior: 'La Suite aprendió su código después de esta factura: elige su renglón',
  factor_inestable: 'Su factor cambió con el tiempo: elige su renglón y su factor',
  sin_oc: 'Su producto no está en las órdenes abiertas',
};

/** Lo que la persona decidió de un concepto: su renglón ('' = fuera de la orden) y el factor tecleado ('' = el aprendido). */
interface Decision { liga: string; factor: string }

interface Fila {
  concepto: number;
  codigo: string | null;
  descripcion: string | null;
  cantidad: number;
  unidad: string | null;
  /** Importe menos descuento, SIN impuestos. */
  neto: number;
  /** Lo que daría (evaluado o propuesto); `null` si este concepto tiene un error que corregir. */
  r: RenglonDelAviso | null;
  error: ErrorDeEleccion | null;
  errorLocal: string | null;
  liga: string;
  factorTexto: string;
  oc: RenglonOcDelAviso | null;
  pideFactor: boolean;
  cambiada: boolean;
  grupo: Grupo;
}

interface OpcionRenglon { label: string; value: string }
interface GrupoOpciones { label: string; items: OpcionRenglon[] }

/** El factor como lo escribe la gente: «24», «24.5», «1,250». Las comas son de miles. */
export function leerFactor(texto: string): number | null {
  const t = texto.replace(/[\s,]/g, '');
  if (!/^\d*\.?\d+$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

const SIN_PREFIJO = /^Concepto \d+: /;
/** Estados en que la historia no sabe llevar el código a un producto: ligar a mano pide el factor. */
const SIN_EQUIVALENCIA_UTIL = new Set<EstadoRenglonAviso>(['sin_codigo', 'sin_equivalencia', 'equivalencia_inestable', 'equivalencia_posterior', 'factor_inestable']);

/**
 * `[PQ.151]` C3 — **Emparejar la factura del proveedor con sus órdenes** (anexo P §4b), y ver un aviso ya confirmado.
 *
 * La pregunta: ¿qué trae esta factura de mis órdenes? Primario, la línea que lo dice y la tira con los tres grupos
 * (cuadra · con diferencia · fuera de la orden). Secundario, los conceptos en el orden del XML, cada uno con su renglón
 * de OC, la cantidad en la unidad de la orden y el precio contra el de la orden; un solo botón, «Confirmar aviso».
 * Terciario, lo que queda por surtir de cada renglón después de esta factura.
 *
 * Cada cambio se evalúa en el servidor SIN guardar (`evaluar`): un factor mal escrito se ve como precio o unidad que no
 * casan ANTES de confirmar. Confirmar vuelve a evaluar todo allá; esta pantalla no decide nada. No escribe en Kepler.
 */
@Component({
  selector: 'app-compras-aviso-entrega',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule, RouterLink, ButtonModule, TableModule, SelectModule, DialogModule, TextareaModule, InputTextModule,
    LoadStateComponent, MetricStripComponent, FreshnessPillComponent, SucursalPipe],
  template: `
    <div class="surf-page in ae">
      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <h1>{{ modo() === 'aviso' ? 'Aviso de entrega' : 'Emparejar factura' }}</h1>
          <p class="surf-page-sub">
            @if (modo() === 'aviso') { La factura del proveedor con lo que se confirmó de cada concepto. }
            @else { Cada concepto de la factura con su renglón de la orden de compra. Al confirmar, lo ligado queda en camino. }
          </p>
        </div>
        <div class="ae-head-act">
          <app-freshness-pill measures="fetch" [since]="cargadoEn()" />
          <a class="ae-link" [routerLink]="volver().ruta" [queryParams]="volver().qs">{{ volver().texto }}</a>
        </div>
      </header>

      <app-load-state [loading]="cargando()" [error]="error()" [isEmpty]="false" [skeletonRows]="8"
                      errorTitle="No se pudo abrir la factura" (retry)="cargar()">
        @if (factura(); as fa) {
          <section class="ae-fact" aria-label="La factura">
            <dl class="ae-dl">
              <div><dt>Factura</dt><dd class="comm-code">{{ folio(fa) }}</dd></div>
              <div><dt>Emitida</dt><dd>{{ fa.invoice_date | date:'dd/MM/yy' }}</dd></div>
              <div><dt>Total con IVA</dt><dd class="is-strong ae-cifra">{{ dinero(fa.total_with_tax) }}</dd></div>
              <div><dt>En el SAT</dt><dd>{{ satTexto(fa.sat_status) }}</dd></div>
              <div class="ae-wide"><dt>Emisor</dt><dd>{{ fa.issuer_name || 'sin nombre' }} <span class="ae-mono">{{ fa.issuer_rfc }}</span></dd></div>
              <div class="ae-wide"><dt>UUID</dt><dd class="ae-mono">{{ fa.uuid }}</dd></div>
            </dl>
            <p class="ae-xml">
              <button pButton type="button" class="p-button-sm p-button-text" (click)="bajarXml(fa)" [disabled]="bajando()">
                <span class="p-button-icon p-button-icon-left pi pi-download" aria-hidden="true"></span>
                <span class="p-button-label">Ver la factura (XML)</span>
              </button>
              <span class="ae-muted">La Suite no guarda el PDF de las facturas recibidas: el XML es el documento fiscal.</span>
              @if (errorXml()) { <span class="ae-err" role="alert">{{ errorXml() }}</span> }
            </p>
          </section>
          @if (proveedor()) {
            <!-- El espacio va DENTRO del span: Angular quita el que queda solo entre dos etiquetas («PRUEBA(PRV01)»). -->
            <p class="ae-contra">Contra las órdenes {{ modo() === 'aviso' ? '' : 'abiertas ' }}@if (nombreProveedor()) {de <b>{{ nombreProveedor() }}</b><span class="ae-mono"> ({{ proveedor() }})</span>} @else {del proveedor <b>{{ proveedor() }}</b>}
              en <b>{{ sucursal() | sucursal }}</b>. No escribe en Kepler.</p>
          }
        }

        <!-- ═══ Un aviso ya guardado ═══ -->
        @if (aviso(); as a) {
          @if (recienConfirmado() && a.status === 'confirmado') {
            <p class="ae-ok" role="status">Aviso confirmado: lo ligado ya está en camino contra su orden.</p>
          }
          <p class="ae-estado" [class.ae-estado-cancelado]="a.status === 'cancelado'">
            @if (a.status === 'confirmado') {
              <b>Confirmado</b> por {{ a.created_by }} el {{ a.created_at | date:'dd/MM/yy HH:mm' }}: lo ligado está en camino.
            } @else {
              <b>Cancelado</b> por {{ a.cancelled_by || 'sin nombre' }} el {{ a.cancelled_at | date:'dd/MM/yy HH:mm' }}: {{ a.cancel_reason }}.
              Confirmado antes por {{ a.created_by }} el {{ a.created_at | date:'dd/MM/yy HH:mm' }}.
            }
          </p>
          <p class="ae-lede">{{ lede() }}</p>
          <app-metric-strip [items]="kpis()" density="compact" ariaLabel="Cómo quedaron los conceptos" [selected]="filtro()" (drill)="alternarFiltro($event)" />
        }

        <!-- ═══ Emparejar ═══ -->
        @if (propuesta(); as p) {
          @if (p.live_notice_id) {
            <p class="ae-aviso" role="status">
              Esta factura ya está emparejada. <a class="ae-link" [routerLink]="['/compras/avisos-entrega', p.live_notice_id]">Ver su aviso</a>
              (para cambiarlo, cancélalo primero).
            </p>
          } @else if (!p.supplier_code) {
            <div class="ae-aviso" role="status">
              @for (n of p.notes; track n) { <p class="ae-nota">{{ n }}</p> }
              @if (candidatos().length) {
                <label class="ae-label" for="ae-prov">Contra qué proveedor comparar</label>
                <p-select inputId="ae-prov" [options]="candidatos()" optionLabel="label" optionValue="value" placeholder="Elige el proveedor"
                          (onChange)="elegirProveedor($event.value)" appendTo="body" class="ae-prov-sel" />
              }
            </div>
          } @else {
            @for (n of p.notes; track n) { <p class="ae-nota">{{ n }}</p> }
            <p class="ae-lede">{{ lede() }}</p>
            <app-metric-strip [items]="kpis()" density="compact" ariaLabel="Cómo quedan los conceptos" [selected]="filtro()" (drill)="alternarFiltro($event)" />
          }
        }

        @if (mostrarConceptos()) {
          <div class="ae-bar">
            <h2 class="ae-h2">Conceptos de la factura <span class="ae-muted">({{ filasVisibles().length }} de {{ filas().length }} · en el orden del XML)</span></h2>
            @if (filtro()) { <button type="button" class="ae-linkbtn" (click)="filtro.set(null)">Ver todos</button> }
            <span class="ae-muted" aria-live="polite">@if (evaluando()) { Revisando lo que cambiaste… }</span>
          </div>
          <div class="dt-scope">
            <!-- class estático y no styleClass: en PrimeNG 22 styleClass es un atributo muerto (GOTCHAS §90) y dt-stack no llegaba. -->
            <!-- rowTrackBy por concepto: sin él, cada cambio rehacía TODAS las filas y el campo del factor perdía el cursor
                 entre tecla y tecla («24» llegaba como «2»; lo encontró la revisión del PR y lo midió la prueba visual). -->
            <p-table [value]="filasVisibles()" dataKey="concepto" [rowTrackBy]="porConcepto" [tableStyle]="{ 'min-width': '54rem' }" size="small"
                     class="ae-table dt-stack surf-table surf-table--plain" [attr.aria-label]="'Conceptos de la factura'">
              <ng-template #header>
                <tr>
                  <th scope="col" class="comm-num ae-c-n">#</th>
                  <!-- Lo que decide va a la izquierda: en el Fold las cifras se desplazan y el renglón y su estado quedan a la vista. -->
                  <th scope="col">Concepto del proveedor</th>
                  <th scope="col" class="ae-c-renglon">Renglón de la orden</th>
                  <th scope="col" class="ae-c-estado">Cómo queda</th>
                  <th scope="col" class="comm-num">En la orden</th>
                  <th scope="col" class="comm-num">Precio sin imp.</th>
                </tr>
              </ng-template>
              <ng-template #body let-f>
                <tr [class.ae-row-err]="f.grupo === 'corregir'">
                  <td class="comm-num ae-c-n" data-label="#">{{ f.concepto }}</td>
                  <!-- Cada celda de varias líneas lleva UN solo hijo (.ae-cel): apilada en el celular, la celda es flex en
                       renglón y varios hijos se ponen lado a lado y desbordan (medido: 475 px en 358). -->
                  <td data-label="Concepto"><div class="ae-cel">
                    <span class="comm-code">{{ f.codigo || 'sin código' }}</span>
                    <div class="ae-desc">{{ f.descripcion || 'sin descripción' }}</div>
                    <div class="ae-fact-q"><span class="ae-num1">{{ f.cantidad | number:'1.0-3' }} {{ f.unidad || 'unidades' }}</span>
                      <span class="ae-muted"> · {{ dinero(f.neto) }} sin imp.</span></div>
                  </div></td>
                  <td data-label="Renglón de la orden" class="ae-c-renglon"><div class="ae-cel ae-cel-renglon">
                    @if (modo() === 'emparejar') {
                      <p-select [options]="opcionesDe(f)" [group]="true" optionLabel="label" optionValue="value"
                                optionGroupLabel="label" optionGroupChildren="items" [filter]="true" filterBy="label"
                                [ngModel]="f.liga" (ngModelChange)="elegir(f.concepto, $event)" appendTo="body"
                                placeholder="Fuera de la orden" class="ae-sel" [ariaLabel]="'Renglón de la orden para el concepto ' + f.concepto" />
                      @if (f.pideFactor) {
                        <label class="ae-factor">
                          <span>¿Cuántas {{ unidadOc(f) }} trae cada {{ f.unidad || 'unidad facturada' }}?</span>
                          <input pInputText type="text" inputmode="decimal" autocomplete="off" class="ae-factor-in"
                                 [ngModel]="f.factorTexto" (ngModelChange)="escribirFactor(f.concepto, $event)"
                                 [attr.aria-invalid]="!!f.errorLocal || f.error?.kind === 'factor_invalido'" />
                        </label>
                      }
                      @if (f.errorLocal || f.error) { <p class="ae-err" role="alert">{{ f.errorLocal || sinPrefijo(f.error!.message) }}</p> }
                    } @else {
                      @if (f.r?.oc_line; as l) {
                        <span class="comm-code">OC {{ l.folio }} · r{{ l.renglon }}</span>
                        <div>{{ f.r.sku }} {{ f.r.oc_name || '' }}</div>
                        @if (f.r.linked_by === 'persona') { <div class="ae-muted">{{ ligadoAMano(f) }}</div> }
                      } @else { <span class="ae-muted">Fuera de la orden</span> }
                    }
                  </div></td>
                  <td data-label="Cómo queda" class="ae-c-estado"><span class="ae-st" [attr.data-grupo]="f.grupo">{{ estadoTexto(f) }}</span></td>
                  <td class="comm-num" data-label="En la orden"><div class="ae-cel">
                    @if (f.r?.oc_quantity != null) {
                      <span class="ae-num1">{{ f.r.oc_quantity | number:'1.0-3' }} {{ unidadOc(f) }}</span>
                      <div class="ae-muted">@if (f.r.pending_before != null) { faltaban {{ f.r.pending_before | number:'1.0-3' }} } @else { lo que falta no se midió }</div>
                    } @else if (f.r?.oc_line) { <span class="ae-muted">no se sabe</span> } @else { <span class="ae-muted">—</span> }
                  </div></td>
                  <td class="comm-num" data-label="Precio sin imp."><div class="ae-cel">
                    @if (precioFactura(f); as pf) {
                      <span class="ae-num1">{{ precio(pf) }}</span>
                      <div class="ae-muted">orden {{ precio(precioOrden(f)) }} por {{ unidadOc(f) }}</div>
                    } @else { <span class="ae-muted">—</span> }
                  </div></td>
                </tr>
              </ng-template>
              <ng-template #emptymessage>
                <tr><td colspan="6" class="comm-empty-cell"><p class="ae-muted">Ningún concepto en este grupo.
                  <button type="button" class="ae-linkbtn" (click)="filtro.set(null)">Ver todos</button></p></td></tr>
              </ng-template>
            </p-table>
          </div>
        }

        <!-- ═══ Confirmar (sólo al emparejar) ═══ -->
        @if (modo() === 'emparejar' && mostrarConceptos()) {
          <div class="ae-confirm">
            <p class="ae-confirm-txt"><span class="ae-largo">Al confirmar, {{ cuenta().ligados }} {{ cuenta().ligados === 1 ? 'concepto queda' : 'conceptos quedan' }} en camino contra su orden
              y {{ cuenta().fuera }} fuera. Cancelar después pide motivo.</span><span class="ae-corto">{{ cuenta().ligados }} a su orden · {{ cuenta().fuera }} fuera</span></p>
            @if (errorEvaluar()) {
              <p class="ae-err" role="alert">{{ errorEvaluar() }}
                <button type="button" class="ae-linkbtn" (click)="evaluarAhora()">Reintentar</button></p>
            }
            @if (errorConfirmar()) { <p class="ae-err" role="alert">{{ errorConfirmar() }}</p> }
            @if (porQueNoConfirmar(); as m) { <p class="ae-muted">{{ m }}</p> }
            <button pButton type="button" class="ae-confirm-btn" (click)="confirmar()" [disabled]="!!porQueNoConfirmar() || confirmando()">
              <span class="p-button-label">{{ confirmando() ? 'Confirmando…' : 'Confirmar aviso' }}</span>
            </button>
          </div>
        }

        <!-- ═══ Lo que queda por surtir ═══ -->
        @if (modo() === 'emparejar' && mostrarConceptos() && porSurtir().length) {
          <h2 class="ae-h2">Lo que queda por surtir <span class="ae-muted">({{ porSurtir().length }} renglones de las órdenes abiertas de este proveedor)</span></h2>
          <div class="dt-scope">
            <p-table [value]="porSurtir()" dataKey="k" [rowTrackBy]="porRenglonOc" [tableStyle]="{ 'min-width': '62rem' }" size="small" class="ae-surtir dt-stack surf-table surf-table--plain"
                     [attr.aria-label]="'Lo que queda por surtir de cada renglón de orden'">
              <ng-template #header>
                <tr>
                  <th scope="col">Orden · renglón</th>
                  <th scope="col">Producto</th>
                  <!-- Cada renglón de OC tiene su unidad: va UNA vez en su columna y todas las cifras del renglón la usan. -->
                  <th scope="col">Unidad</th>
                  <th scope="col" class="comm-num">Pedido</th>
                  <th scope="col" class="comm-num">Recibido</th>
                  <th scope="col" class="comm-num">En camino (otros avisos)</th>
                  <th scope="col" class="comm-num">Esta factura</th>
                  <th scope="col" class="comm-num">Queda por surtir</th>
                </tr>
              </ng-template>
              <ng-template #body let-s>
                <tr>
                  <td data-label="Orden"><div class="ae-cel"><span class="comm-code">{{ s.l.folio }} · r{{ s.l.renglon }}</span>
                    <div class="ae-muted">{{ s.l.oc_date | date:'dd/MM/yy' }}</div></div></td>
                  <td data-label="Producto">{{ s.l.sku }} {{ s.l.name || '' }}</td>
                  <td data-label="Unidad">{{ s.l.unit || 'sin unidad en Kepler' }}</td>
                  <td class="comm-num" data-label="Pedido">{{ s.l.ordered_quantity | number:'1.0-3' }}</td>
                  <td class="comm-num" data-label="Recibido">@if (s.l.received_quantity != null) { {{ s.l.received_quantity | number:'1.0-3' }} } @else { <span class="ae-muted">no medido</span> }</td>
                  <td class="comm-num" data-label="En camino">@if (s.l.in_transit_quantity != null) { {{ s.l.in_transit_quantity | number:'1.0-3' }} } @else { <span class="ae-muted">no medido</span> }</td>
                  <td class="comm-num" data-label="Esta factura">@if (s.esta != null) { {{ s.esta | number:'1.0-3' }} } @else { <span class="ae-muted">no se sabe</span> }</td>
                  <td class="comm-num is-strong" data-label="Queda por surtir">
                    @if (s.queda == null) { <span class="ae-muted">no medido</span> }
                    @else if (s.queda < -0.001) { <span class="ae-bad">{{ -s.queda | number:'1.0-3' }} de más</span> }
                    @else { {{ s.queda | number:'1.0-3' }} }
                  </td>
                </tr>
              </ng-template>
            </p-table>
          </div>
        }

        <!-- ═══ Cancelar un aviso (acción destructiva, separada) ═══ -->
        @if (aviso()?.status === 'confirmado') {
          <div class="ae-cancel">
            <button pButton type="button" class="p-button-sm p-button-text p-button-danger" (click)="abrirCancelar()">
              <span class="p-button-icon p-button-icon-left pi pi-ban" aria-hidden="true"></span>
              <span class="p-button-label">Cancelar el aviso</span>
            </button>
          </div>
        }
      </app-load-state>

      <p-dialog [visible]="cancelarAbierto()" (visibleChange)="$event ? null : cerrarCancelar()" [modal]="true" header="Cancelar el aviso"
                [style]="{ width: 'min(32rem, 95vw)' }" [draggable]="false">
        <p class="ae-dlg-p">Lo ligado deja de estar en camino y la factura se puede volver a emparejar. El aviso no se borra: queda con su motivo.</p>
        <label class="ae-label" for="ae-motivo">Por qué se cancela</label>
        <textarea id="ae-motivo" pTextarea rows="3" maxlength="500" class="ae-motivo" [ngModel]="motivo()" (ngModelChange)="motivo.set($event)"></textarea>
        <p class="ae-muted" aria-live="polite">@if (faltanLetras() > 0) { Faltan {{ faltanLetras() }} letras: al menos 10. }</p>
        @if (errorCancelar()) { <p class="ae-err" role="alert">{{ errorCancelar() }}</p> }
        <ng-template #footer>
          <button pButton type="button" class="p-button-text" (click)="cerrarCancelar()"><span class="p-button-label">No cancelar</span></button>
          <button pButton type="button" class="p-button-danger" [disabled]="faltanLetras() > 0 || cancelandoAviso()" (click)="cancelarAviso()">
            <span class="p-button-label">{{ cancelandoAviso() ? 'Cancelando…' : 'Cancelar el aviso' }}</span>
          </button>
        </ng-template>
      </p-dialog>
    </div>
  `,
  styles: [`
    /* Contenedor de las consultas @container (la barra de confirmar en angosto, la ficha de la factura). */
    :host { display: block; container-type: inline-size; }
    .ae-head-act { display: flex; align-items: center; gap: .75rem; flex-wrap: wrap; }
    .ae-link, .ae-linkbtn { color: var(--action); font-size: var(--fs-sm); background: none; border: 0; padding: 0; cursor: pointer; text-decoration: underline; }
    .ae-link:focus-visible, .ae-linkbtn:focus-visible { outline: 2px solid var(--focus-ring, var(--action)); outline-offset: 2px; }
    .ae-muted { color: var(--text-muted); font-size: var(--fs-sm); }
    .ae-mono { font-family: var(--font-mono, ui-monospace, monospace); font-size: var(--fs-sm); overflow-wrap: anywhere; }
    .ae-fact { margin: 0 0 .5rem; }
    .ae-dl { display: grid; grid-template-columns: repeat(auto-fill, minmax(10rem, 1fr)); gap: .5rem 1.25rem; margin: 0; }
    .ae-dl dt { font-size: var(--fs-sm); color: var(--text-muted); }
    .ae-dl dd { margin: .1rem 0 0; font-size: var(--fs-body); color: var(--text-main); }
    .ae-wide { grid-column: span 2; }
    .ae-xml { display: flex; align-items: center; gap: .5rem; flex-wrap: wrap; margin: .35rem 0 0; }
    .ae-contra { margin: .5rem 0 .75rem; font-size: var(--fs-body); color: var(--text-main); }
    .ae-lede { margin: .25rem 0 .5rem; font-size: var(--fs-lg, 1.0625rem); font-weight: var(--fw-semibold, 600); color: var(--text-main); }
    .ae-nota { margin: .25rem 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .ae-aviso, .ae-estado, .ae-ok { margin: .5rem 0; padding: .6rem .85rem; border: 1px solid var(--border-color); border-radius: var(--r-md, 12px); font-size: var(--fs-body); }
    .ae-ok { border-color: var(--ok-border, var(--border-color)); color: var(--ok-soft-fg, var(--text-main)); }
    .ae-estado-cancelado { color: var(--text-muted); }
    .ae-label { display: block; margin: .5rem 0 .25rem; font-size: var(--fs-sm); color: var(--text-main); font-weight: var(--fw-semibold, 600); }
    .ae-bar { display: flex; align-items: baseline; gap: .75rem; flex-wrap: wrap; margin: 1rem 0 .35rem; }
    .ae-h2 { margin: 1rem 0 .35rem; font-size: var(--fs-body); font-weight: var(--fw-bold, 700); color: var(--text-main); }
    .ae-bar .ae-h2 { margin: 0; }
    .ae-c-n { width: 3rem; }
    .ae-c-renglon { min-width: 16rem; max-width: 24rem; }
    .ae-c-estado { min-width: 9rem; max-width: 12rem; }
    .ae-cel { min-width: 0; }
    /* Apilada (el umbral de dense-table): el renglón y su estado sin anchos mínimos; el selector y el factor a lo ancho. */
    @container densetable (max-width: 34rem) {
      .ae-c-renglon, .ae-c-estado { min-width: 0; max-width: none; }
      .ae-cel { flex: 1 1 auto; text-align: right; }
      .ae-cel-renglon { text-align: left; }
      .ae-sel { max-width: none; }
    }
    .ae-fact-q { margin-top: .15rem; font-size: var(--fs-sm); font-variant-numeric: tabular-nums; }
    /* Los encabezados y las cifras no se parten: «Precio sin imp.» en tres renglones se leía como tres columnas. */
    .ae-table th, .ae-surtir th { white-space: nowrap; }
    .ae-num1 { white-space: nowrap; }
    .ae-desc { font-size: var(--fs-sm); color: var(--text-main); }
    .ae-sel { width: 100%; max-width: 24rem; }
    .ae-factor { display: flex; flex-direction: column; gap: .2rem; margin-top: .4rem; font-size: var(--fs-sm); color: var(--text-main); }
    .ae-factor-in { width: 8rem; font-variant-numeric: tabular-nums; }
    .ae-err { margin: .3rem 0 0; font-size: var(--fs-sm); color: var(--bad-soft-fg, var(--bad-fg)); }
    .ae-bad { color: var(--bad-soft-fg, var(--bad-fg)); }
    .ae-row-err td { background: color-mix(in srgb, var(--bad-fg) 5%, transparent); }
    .ae-st { font-size: var(--fs-sm); }
    .ae-st[data-grupo='cuadra'] { color: var(--ok-soft-fg, var(--text-main)); }
    .ae-st[data-grupo='diferencia'] { color: var(--warn-soft-fg, var(--text-main)); font-weight: var(--fw-semibold, 600); }
    .ae-st[data-grupo='fuera'] { color: var(--text-muted); }
    .ae-st[data-grupo='corregir'] { color: var(--bad-soft-fg, var(--bad-fg)); font-weight: var(--fw-semibold, 600); }
    .ae-confirm { position: sticky; bottom: 0; z-index: 2; display: flex; align-items: center; gap: .75rem; flex-wrap: wrap;
      margin: .75rem 0; padding: .75rem 1rem; background: var(--card-bg); border: 1px solid var(--border-color); border-radius: var(--r-md, 12px); }
    .ae-confirm-txt { margin: 0; flex: 1 1 20rem; font-size: var(--fs-body); }
    .ae-confirm-btn { margin-left: auto; }
    .ae-corto { display: none; }
    .ae-cifra { font-variant-numeric: tabular-nums; }
    @container (max-width: 34rem) {
      .ae-confirm { padding: .5rem .75rem; gap: .5rem; flex-wrap: nowrap; }
      .ae-confirm-txt { flex: 1 1 auto; font-size: var(--fs-sm); }
      .ae-largo { display: none; }
      .ae-corto { display: inline; }
    }
    .ae-cancel { margin: 1rem 0; padding-top: .75rem; border-top: 1px solid var(--border-color); }
    .ae-dlg-p { margin: 0 0 .5rem; font-size: var(--fs-body); }
    .ae-motivo { width: 100%; }
    @media (pointer: coarse) {
      .ae-confirm-btn, .ae-link, .ae-linkbtn, .ae-factor-in { min-height: 44px; }
    }
    @container (max-width: 640px) { .ae-wide { grid-column: span 1; } }
  `],
})
export class ComprasAvisoEntregaComponent implements OnInit, HasUnsavedChanges {
  private readonly api = inject(AvisosEntregaService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly modo = signal<'emparejar' | 'aviso'>('emparejar');
  private uuid = '';
  private avisoId = '';
  readonly sucursal = signal('');
  readonly proveedor = signal<string | null>(null);
  /** El folio de la OC desde la que se entró: «Volver a las órdenes» la busca. Señal: `volverQs` la lee. */
  private readonly ocFolio = signal<string | null>(null);
  /**
   * `[PQ.112.5]` N2.3 — de qué lista se entró (`from`) y con qué sucursal estaba filtrada (`from_branch`), para que
   * «Volver» regrese ahí y no a Órdenes abiertas. Sin `from`, como antes: a las órdenes.
   */
  private readonly desde = signal<{ lista: string | null; sucursal: string | null }>({ lista: null, sucursal: null });

  readonly cargando = signal(true);
  readonly error = signal<string | null>(null);
  readonly cargadoEn = signal<Date | null>(null);
  readonly propuesta = signal<PropuestaAvisoEntrega | null>(null);
  readonly aviso = signal<AvisoEntrega | null>(null);
  readonly recienConfirmado = signal(false);
  readonly filtro = signal<Grupo | null>(null);

  readonly decisiones = signal<ReadonlyMap<number, Decision>>(new Map());
  readonly evaluacion = signal<EvaluacionAvisoEntrega | null>(null);
  /** Para qué decisión de cada concepto se calculó `evaluacion`: una fila cambiada después no muestra un resultado ajeno. */
  private readonly evaluadas = signal<ReadonlyMap<number, string>>(new Map());
  private readonly evaluadaPara = signal('');
  readonly evaluando = signal(false);
  readonly errorEvaluar = signal<string | null>(null);
  private readonly pedirEvaluacion = new Subject<void>();
  private evalSub?: Subscription;
  private cargaSub?: Subscription;

  readonly confirmando = signal(false);
  readonly errorConfirmar = signal<string | null>(null);
  private confirmado = false;

  readonly bajando = signal(false);
  readonly errorXml = signal<string | null>(null);

  readonly cancelarAbierto = signal(false);
  readonly motivo = signal('');
  readonly cancelandoAviso = signal(false);
  readonly errorCancelar = signal<string | null>(null);

  constructor() {
    this.pedirEvaluacion.pipe(debounceTime(300), takeUntilDestroyed()).subscribe(() => this.evaluarAhora());
  }

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('id');
    const q = this.route.snapshot.queryParamMap;
    this.ocFolio.set(q.get('oc'));
    this.desde.set({ lista: q.get('from'), sucursal: q.get('from_branch') });
    if (id) {
      this.modo.set('aviso');
      this.avisoId = id;
      this.recienConfirmado.set(q.get('nuevo') === '1');
    } else {
      this.uuid = q.get('uuid') ?? '';
      this.sucursal.set(q.get('sucursal') ?? '');
      this.proveedor.set(q.get('proveedor') || null);
    }
    this.cargar();
  }

  cargar(): void {
    this.cargaSub?.unsubscribe();
    this.cargando.set(true);
    this.error.set(null);
    if (this.modo() === 'aviso') {
      this.cargaSub = this.api.ver(this.avisoId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (a) => {
          this.aviso.set(a); this.sucursal.set(a.sucursal); this.proveedor.set(a.supplier_code);
          this.cargadoEn.set(new Date()); this.cargando.set(false);
        },
        error: (e) => { this.error.set(motivoAviso(e, 'abrir el aviso')); this.cargando.set(false); },
      });
      return;
    }
    if (!this.uuid || !/^\d{2}$/.test(this.sucursal())) {
      this.error.set('Falta la factura o la sucursal. Abre la factura desde el detalle de su orden, en Órdenes abiertas.');
      this.cargando.set(false);
      return;
    }
    this.cargaSub = this.api.propuesta(this.uuid, this.sucursal(), this.proveedor()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (p) => {
        this.propuesta.set(p);
        if (p.supplier_code) this.proveedor.set(p.supplier_code);
        this.decisiones.set(new Map(p.lines.map((l) => [l.concepto, { liga: l.oc_line ? claveRenglonOc(l.oc_line) : '', factor: '' }] as const)));
        this.evaluacion.set(null); this.evaluadaPara.set(''); this.evaluadas.set(new Map()); this.errorEvaluar.set(null); this.errorConfirmar.set(null);
        this.cargadoEn.set(new Date()); this.cargando.set(false);
      },
      error: (e) => { this.error.set(motivoAviso(e, 'abrir la factura')); this.cargando.set(false); },
    });
  }

  // ── Lo que se ve ─────────────────────────────────────────────────────────────────────────────

  readonly factura = computed<FacturaDelAviso | null>(() => this.aviso()?.invoice ?? this.propuesta()?.invoice ?? null);
  readonly nombreProveedor = computed(() => {
    const p = this.propuesta(); const code = this.proveedor();
    return p?.supplier_candidates.find((c) => c.supplier_code === code)?.name ?? null;
  });
  readonly candidatos = computed(() => (this.propuesta()?.supplier_candidates ?? [])
    .map((c) => ({ label: `${c.supplier_code} · ${c.name ?? 'sin nombre'}${c.has_open_oc ? '' : ' (sin OC abiertas aquí)'}`, value: c.supplier_code })));
  readonly volverQs = computed(() => ({ suc: this.sucursal() || null, q: this.ocFolio() || null }));
  readonly volver = computed<{ ruta: string[]; qs: Record<string, string | null>; texto: string }>(() => {
    const d = this.desde();
    if (d.lista === 'vale-entrada') return { ruta: ['/compras/vale-entrada'], qs: { sucursal: d.sucursal ?? '' }, texto: 'Volver a Por registrar' };
    if (d.lista === 'vale-confirmadas') return { ruta: ['/compras/vale-entrada/confirmadas'], qs: { sucursal: d.sucursal ?? '' }, texto: 'Volver a Confirmadas' };
    return { ruta: ['/compras/oc-abiertas'], qs: this.volverQs(), texto: 'Volver a las órdenes' };
  });
  /** Lo que viaja a la siguiente pantalla para que su «Volver» siga regresando a la misma lista. */
  private paramsDesde(): Record<string, string | null> {
    const d = this.desde();
    return d.lista ? { from: d.lista, from_branch: d.sucursal ?? '' } : {};
  }

  private readonly ocPorClave = computed(() => new Map((this.propuesta()?.oc_lines ?? []).map((l) => [claveRenglonOc(l), l] as const)));
  private readonly propuestaPorConcepto = computed(() => new Map((this.propuesta()?.lines ?? []).map((l) => [l.concepto, l] as const)));

  /** Las decisiones como las recibe la API. Un factor que no es número no se manda: se marca en su fila. */
  readonly dtoActual = computed<ConfirmarAvisoEntregaDto | null>(() => {
    const p = this.propuesta();
    if (!p?.supplier_code) return null;
    const refs = this.ocPorClave();
    return {
      uuid: p.invoice.uuid, sucursal: p.sucursal, supplier_code: p.supplier_code,
      lines: p.lines.map((l) => {
        const d = this.decisiones().get(l.concepto) ?? { liga: '', factor: '' };
        const r = d.liga ? refs.get(d.liga) : undefined;
        const oc_line: OcLineRef | null = r ? { subtipo: r.subtipo, folio: r.folio, renglon: r.renglon } : null;
        const f = d.factor.trim() ? leerFactor(d.factor) : null;
        return { concepto: l.concepto, oc_line, kepler_factor: f };
      }),
    };
  });
  private readonly llaveActual = computed(() => JSON.stringify(this.dtoActual()?.lines ?? []));

  /** Ningún concepto cambió contra la propuesta: lo propuesto ES lo que daría confirmar. */
  readonly sinCambios = computed(() => {
    for (const l of this.propuesta()?.lines ?? []) {
      const d = this.decisiones().get(l.concepto);
      if (!d || d.factor.trim() || d.liga !== (l.oc_line ? claveRenglonOc(l.oc_line) : '')) return false;
    }
    return true;
  });

  readonly filas = computed<Fila[]>(() => {
    const a = this.aviso();
    if (a) return a.lines.map((l) => this.fila(l, l, null, null, l.oc_line ? claveRenglonOc(l.oc_line) : '', ''));
    const p = this.propuesta();
    if (!p?.supplier_code || p.live_notice_id) return [];
    const ev = this.evaluacion();
    const sinCambios = this.sinCambios();
    const evaluadas = this.evaluadas();
    const ahora = new Map((this.dtoActual()?.lines ?? []).map((l) => [l.concepto, JSON.stringify(l)] as const));
    const evPorConcepto = new Map((ev?.lines ?? []).map((l) => [l.concepto, l] as const));
    const errPorConcepto = new Map((ev?.errors ?? []).map((e) => [e.concepto, e] as const));
    return p.lines.map((base) => {
      const d = this.decisiones().get(base.concepto) ?? { liga: '', factor: '' };
      const errorLocal = this.errorDeFactor(d);
      const tocada = d.liga !== (base.oc_line ? claveRenglonOc(base.oc_line) : '') || !!d.factor.trim();
      let r: RenglonDelAviso | null = null;
      let err: ErrorDeEleccion | null = null;
      if (sinCambios) r = base;
      else if (ev && evaluadas.get(base.concepto) === ahora.get(base.concepto)) {
        r = evPorConcepto.get(base.concepto) ?? null;
        err = errPorConcepto.get(base.concepto) ?? null;
      } else if (!tocada) r = base;   // lo no tocado conserva lo propuesto mientras se revisa lo demás
      return this.fila(base, r, err, errorLocal, d.liga, d.factor);
    });
  });

  private fila(base: RenglonDelAviso, r: RenglonDelAviso | null, error: ErrorDeEleccion | null, errorLocal: string | null, liga: string, factorTexto: string): Fila {
    const propuestaLiga = base.oc_line ? claveRenglonOc(base.oc_line) : '';
    const grupo: Grupo = errorLocal || error ? 'corregir' : !liga ? 'fuera' : !r ? 'revisando' : r.state === 'cuadra' ? 'cuadra' : 'diferencia';
    const oc = liga ? this.ocPorClave().get(liga) ?? null : null;
    // La misma regla que el contrato (`evaluarElecciones`): sin una equivalencia aprendida que lleve ESTE código a ESTE
    // producto, ligar pide el factor. Se pregunta en cuanto se elige el renglón, sin esperar la ida y vuelta.
    const sinEquivalenciaUtil = SIN_EQUIVALENCIA_UTIL.has(base.state) || !base.sku || (!!oc && oc.sku !== base.sku);
    const pideFactor = !!liga && (sinEquivalenciaUtil || !!factorTexto.trim() || error?.kind === 'pide_factor' || error?.kind === 'factor_invalido' || !!errorLocal);
    return {
      concepto: base.concepto, codigo: base.supplier_item_code, descripcion: base.description, cantidad: base.invoiced_quantity,
      unidad: base.invoiced_unit, neto: base.amount_before_tax - (base.discount_before_tax ?? 0), r, error, errorLocal, liga, factorTexto,
      oc, pideFactor, cambiada: this.modo() === 'emparejar' && (liga !== propuestaLiga || !!factorTexto.trim()), grupo,
    };
  }

  private errorDeFactor(d: Decision): string | null {
    if (!d.factor.trim()) return null;
    const f = leerFactor(d.factor);
    if (f == null) return 'Escribe el factor con número, por ejemplo 24.';
    if (!factorManualValido(f)) return `El factor va de ${FACTOR_MANUAL_MIN} a ${FACTOR_MANUAL_MAX.toLocaleString('en-US')}.`;
    return null;
  }

  readonly cuenta = computed(() => {
    const fs = this.filas();
    const n = (g: Grupo) => fs.filter((f) => f.grupo === g).length;
    return {
      total: fs.length, cuadra: n('cuadra'), diferencia: n('diferencia'), fuera: n('fuera'), corregir: n('corregir'), revisando: n('revisando'),
      ligados: fs.filter((f) => !!f.liga).length,
      propuesta: fs.filter((f) => f.r?.linked_by === 'propuesta').length,
    };
  });

  /** La identidad de cada fila para la tabla (ver el comentario de `rowTrackBy` en la plantilla). */
  readonly porConcepto = (_i: number, f: Fila): number => f.concepto;
  readonly porRenglonOc = (_i: number, s: { k: string }): string => s.k;

  readonly filasVisibles = computed(() => { const g = this.filtro(); return g ? this.filas().filter((f) => f.grupo === g) : this.filas(); });
  readonly mostrarConceptos = computed(() => this.filas().length > 0);

  readonly lede = computed(() => {
    const c = this.cuenta();
    if (!c.total) return '';
    const de = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
    if (c.cuadra === c.total) {
      return this.modo() === 'aviso' ? `Los ${c.total} conceptos cuadraron con su orden.`
        : `Los ${c.total} conceptos cuadran con su orden: puedes confirmar el aviso tal cual.`;
    }
    const partes = [`${c.cuadra} de ${c.total} conceptos ${c.cuadra === 1 ? 'cuadra' : 'cuadran'} con su orden`];
    const resto: string[] = [];
    if (c.diferencia) resto.push(`${de(c.diferencia, 'va ligado', 'van ligados')} con alguna diferencia`);
    if (c.fuera) resto.push(`${de(c.fuera, 'queda', 'quedan')} fuera de la orden`);
    if (c.corregir) resto.push(`${de(c.corregir, 'pide', 'piden')} que lo corrijas`);
    if (c.revisando) resto.push(`${de(c.revisando, 'se está', 'se están')} revisando`);
    const fin = this.modo() === 'aviso' ? '.' : ': revísalos antes de confirmar.';
    return `${partes[0]}${resto.length ? '; ' + resto.join(', ') : ''}${resto.length ? fin : '.'}`;
  });

  readonly kpis = computed<MetricStripItem[]>(() => {
    const c = this.cuenta();
    if (!c.total) return [];
    const items: MetricStripItem[] = [
      { label: 'Cuadran con su orden', value: c.cuadra, format: 'number', tone: c.cuadra ? 'ok' : 'muted', sub: `de ${c.total} conceptos`, drill: 'cuadra', drillLabel: 'Ver los que cuadran' },
      { label: 'Ligados con diferencia', value: c.diferencia, format: 'number', tone: c.diferencia ? 'warn' : 'muted', sub: 'precio, cantidad o unidad', drill: 'diferencia', drillLabel: 'Ver los ligados con diferencia' },
      { label: 'Fuera de la orden', value: c.fuera, format: 'number', tone: 'muted', sub: 'sin renglón de OC', drill: 'fuera', drillLabel: 'Ver los que quedan fuera' },
    ];
    if (c.revisando) items.push({ label: 'Revisando', value: c.revisando, format: 'number', tone: 'muted', sub: 'lo que cambiaste', drill: 'revisando', drillLabel: 'Ver los que se están revisando' });
    if (c.corregir) items.push({ label: 'Por corregir', value: c.corregir, format: 'number', tone: 'bad', sub: 'el renglón o el factor', drill: 'corregir', drillLabel: 'Ver los que hay que corregir' });
    if (this.modo() === 'aviso') items.push({ label: 'Como los propuso la Suite', value: c.propuesta, format: 'number', tone: 'default', sub: `${c.total - c.propuesta} cambiados a mano` });
    return items;
  });

  alternarFiltro(g: string): void { this.filtro.set(this.filtro() === g ? null : (g as Grupo)); }

  readonly porSurtir = computed(() => {
    const p = this.propuesta();
    if (!p) return [];
    const toma = new Map<string, number>();
    const sinSaber = new Set<string>();
    for (const f of this.filas()) {
      if (!f.liga) continue;
      const q = f.r?.oc_quantity;
      if (q == null) sinSaber.add(f.liga);
      else toma.set(f.liga, (toma.get(f.liga) ?? 0) + q);
    }
    return p.oc_lines.map((l) => {
      const k = claveRenglonOc(l);
      const esta = sinSaber.has(k) ? null : toma.get(k) ?? 0;
      const queda = l.pending_quantity == null || esta == null ? null : l.pending_quantity - esta;
      return { k, l, esta, queda };
    });
  });

  /** Las opciones del renglón de un concepto: primero los de su producto (si se sabe cuál es), luego los demás. */
  private readonly cacheOpciones = new Map<string, GrupoOpciones[]>();
  opcionesDe(f: Fila): GrupoOpciones[] {
    const sku = this.propuestaPorConcepto().get(f.concepto)?.sku ?? '';
    const lineas = this.propuesta()?.oc_lines ?? [];
    const k = `${sku}|${lineas.length}`;
    const hecho = this.cacheOpciones.get(k);
    if (hecho) return hecho;
    const op = (l: RenglonOcDelAviso): OpcionRenglon => ({
      value: claveRenglonOc(l),
      label: `OC ${l.folio} · r${l.renglon} · ${l.sku} ${l.name ?? ''} · ${l.pending_quantity == null ? 'pendiente no medido' : `faltan ${this.num(l.pending_quantity)} ${l.unit ?? ''}`}`.replace(/\s+/g, ' ').trim(),
    });
    const suyos = lineas.filter((l) => sku && l.sku === sku).map(op);
    const otros = lineas.filter((l) => !sku || l.sku !== sku).map(op);
    const grupos: GrupoOpciones[] = [{ label: 'Fuera de la orden', items: [{ label: 'Sin renglón: no va contra ninguna orden', value: '' }] }];
    if (suyos.length) grupos.push({ label: 'Su producto', items: suyos });
    if (otros.length) grupos.push({ label: suyos.length ? 'Otros renglones de las órdenes' : 'Renglones de las órdenes abiertas', items: otros });
    this.cacheOpciones.set(k, grupos);
    return grupos;
  }

  // ── Decidir ──────────────────────────────────────────────────────────────────────────────────

  elegir(concepto: number, liga: string | null): void { this.cambiar(concepto, { liga: liga ?? '' }); }
  escribirFactor(concepto: number, texto: string): void { this.cambiar(concepto, { factor: texto ?? '' }); }

  private cambiar(concepto: number, parcial: Partial<Decision>): void {
    const m = new Map(this.decisiones());
    const d = { ...(m.get(concepto) ?? { liga: '', factor: '' }), ...parcial };
    if (!d.liga) d.factor = '';   // el factor sólo sirve para ligar
    m.set(concepto, d);
    this.decisiones.set(m);
    this.errorConfirmar.set(null);
    if (this.sinCambios()) {
      // De vuelta a lo propuesto: no queda nada que revisar, ni el error de una revisión anterior (revisión del PR).
      this.evaluacion.set(null); this.evaluadaPara.set(''); this.evaluadas.set(new Map()); this.errorEvaluar.set(null);
      this.evaluando.set(false); this.evalSub?.unsubscribe(); return;
    }
    this.evaluando.set(true);
    this.pedirEvaluacion.next();
  }

  evaluarAhora(): void {
    const dto = this.dtoActual();
    if (!dto || this.sinCambios()) { this.evaluando.set(false); return; }
    if ([...this.decisiones().values()].some((d) => this.errorDeFactor(d))) { this.evaluando.set(false); return; }
    const llave = this.llaveActual();
    this.evalSub?.unsubscribe();
    this.evaluando.set(true);
    this.errorEvaluar.set(null);
    this.evalSub = this.api.evaluar(dto).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (e) => {
        this.evaluacion.set(e); this.evaluadaPara.set(llave); this.evaluando.set(false);
        this.evaluadas.set(new Map(dto.lines.map((l) => [l.concepto, JSON.stringify(l)] as const)));
      },
      error: (e) => { this.evaluando.set(false); this.errorEvaluar.set(motivoAviso(e, 'revisar lo que cambiaste')); },
    });
  }

  /** Por qué todavía no se puede confirmar; `null` = se puede. */
  readonly porQueNoConfirmar = computed<string | null>(() => {
    const p = this.propuesta();
    if (!p?.supplier_code || p.live_notice_id) return 'No hay nada que confirmar.';
    if (this.cuenta().corregir) return 'Corrige los conceptos marcados antes de confirmar.';
    if (this.evaluando()) return 'Revisando lo que cambiaste…';
    if (!this.sinCambios() && this.evaluadaPara() !== this.llaveActual()) return this.errorEvaluar() ? 'No se pudo revisar lo que cambiaste.' : 'Revisando lo que cambiaste…';
    return null;
  });

  confirmar(): void {
    const dto = this.dtoActual();
    if (!dto || this.confirmando() || this.porQueNoConfirmar()) return;
    this.confirmando.set(true);
    this.errorConfirmar.set(null);
    this.api.confirmar(dto).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (a) => {
        this.confirmado = true;
        this.router.navigate(['/compras/avisos-entrega', a.id], { replaceUrl: true, queryParams: { nuevo: 1, oc: this.ocFolio() || null, ...this.paramsDesde() } });
      },
      error: (e) => { this.confirmando.set(false); this.errorConfirmar.set(motivoAviso(e, 'confirmar el aviso')); },
    });
  }

  // ── El XML y cancelar ────────────────────────────────────────────────────────────────────────

  bajarXml(fa: FacturaDelAviso): void {
    if (this.bajando()) return;
    const proveedor = this.proveedor();
    if (!proveedor) { this.errorXml.set('Falta el proveedor de Kepler: el XML sólo se baja de las facturas del proveedor con que se empareja.'); return; }
    this.bajando.set(true);
    this.errorXml.set(null);
    this.api.xml(fa.uuid, this.sucursal(), proveedor).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `factura-${folioDeFactura(fa).replace(/[^0-9A-Za-z-]/g, '')}-${fa.uuid.slice(0, 8)}.xml`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        this.bajando.set(false);
      },
      error: (e) => { this.bajando.set(false); void errorLegible(e).then((x) => this.errorXml.set(motivoAviso(x, 'bajar el XML'))); },
    });
  }

  readonly faltanLetras = computed(() => Math.max(0, 10 - [...this.motivo().trim()].length));
  abrirCancelar(): void { this.motivo.set(''); this.errorCancelar.set(null); this.cancelarAbierto.set(true); }
  cerrarCancelar(): void { if (!this.cancelandoAviso()) this.cancelarAbierto.set(false); }

  cancelarAviso(): void {
    const a = this.aviso();
    if (!a || this.cancelandoAviso() || this.faltanLetras() > 0) return;
    this.cancelandoAviso.set(true);
    this.errorCancelar.set(null);
    this.api.cancelar(a.id, this.motivo().trim()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (x) => { this.aviso.set(x); this.recienConfirmado.set(false); this.cancelandoAviso.set(false); this.cancelarAbierto.set(false); },
      error: (e) => { this.cancelandoAviso.set(false); this.errorCancelar.set(motivoAviso(e, 'cancelar el aviso')); },
    });
  }

  elegirProveedor(code: string): void {
    if (!code) return;
    this.proveedor.set(code);
    this.router.navigate([], { relativeTo: this.route, queryParams: { proveedor: code }, queryParamsHandling: 'merge', replaceUrl: true });
    this.cargar();
  }

  // ── Formato ──────────────────────────────────────────────────────────────────────────────────

  folio(fa: Pick<FacturaDelAviso, 'serie' | 'folio' | 'uuid'>): string { return folioDeFactura(fa); }
  sinPrefijo(m: string): string { return m.replace(SIN_PREFIJO, ''); }
  /** «ligado a mano, 24 por CAJA»: el factor que escribió la persona, con su unidad. */
  ligadoAMano(f: Fila): string {
    const k = f.r?.kepler_factor;
    return k ? `ligado a mano, ${this.num(k, 4)} por ${f.unidad || 'unidad facturada'}` : 'ligado a mano';
  }
  satTexto(s: string): string {
    return s === 'vigente' ? 'Vigente' : /^cancel/i.test(s) ? 'Cancelada' : 'Sin confirmar todavía (lo normal en facturas de días)';
  }
  /** La unidad del renglón de la orden: de la propuesta, o del aviso guardado. */
  unidadOc(f: Fila): string { return f.oc?.unit ?? f.r?.oc_unit ?? 'unidades de la orden'; }
  /** Precio facturado por unidad de la orden, sin impuestos: el neto entre lo que compromete en la orden. */
  precioFactura(f: Fila): number | null {
    const q = f.r?.oc_quantity;
    return q != null && q > 0 ? f.neto / q : null;
  }
  /** El precio de la orden por su unidad, sin impuestos (en el aviso guardado se reconstruye de su foto). */
  precioOrden(f: Fila): number | null {
    if (f.oc) return f.oc.price_before_tax;
    const r = f.r;
    if (!r?.oc_price_equivalent_before_tax || !r.kepler_factor || !r.oc_quantity) return null;
    return (r.oc_price_equivalent_before_tax * r.invoiced_quantity * r.kepler_factor) / r.oc_quantity;
  }
  estadoTexto(f: Fila): string {
    if (f.grupo === 'corregir') return f.error?.kind === 'pide_factor' || f.errorLocal ? 'Falta el factor' : 'Por corregir';
    if (!f.liga && this.modo() === 'emparejar' && f.cambiada) return 'Fuera de la orden: lo dejaste fuera';
    if (!f.r) return this.errorEvaluar() ? 'Sin revisar: la revisión falló' : 'Revisando…';
    if (!f.liga) {
      // En un aviso guardado no se invita a elegir; al emparejar, lo que la persona quitó no se explica con el motivo de la Suite.
      if (this.modo() === 'aviso') return f.r.linked_by === 'persona' ? 'Fuera de la orden (lo quitó la persona)' : 'Fuera de la orden';
      return f.cambiada ? 'Fuera de la orden: lo dejaste fuera' : ESTADO[f.r.state];
    }
    if (f.r.state === 'precio_distinto') {
      const pf = this.precioFactura(f), po = this.precioOrden(f);
      if (pf != null && po) return `Precio ${pf > po ? 'arriba' : 'abajo'} de la orden: ${this.num(Math.abs(pf / po - 1) * 100, 1)}\u00a0%`;
    }
    return ESTADO[f.r.state];
  }
  dinero(v: number | null | undefined): string {
    return v == null ? 'sin total' : Number(v).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
  }
  precio(v: number | null | undefined): string {
    return v == null ? '—' : Number(v).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 2, maximumFractionDigits: 4 });
  }
  private num(v: number, dec = 3): string { return Number(v).toLocaleString('es-MX', { maximumFractionDigits: dec }); }

  // ── Estado sucio (DESIGN §8) ─────────────────────────────────────────────────────────────────

  hasUnsavedChanges(): boolean {
    return this.modo() === 'emparejar' && !this.confirmado && !this.sinCambios() && !!this.propuesta()?.supplier_code;
  }

  @HostListener('window:beforeunload', ['$event'])
  onBeforeUnload(e: BeforeUnloadEvent): void { if (this.hasUnsavedChanges()) e.preventDefault(); }
}
