import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { MultitareaService } from '../../../core/services/multitarea.service';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { TableModule, TableLazyLoadEvent } from 'primeng/table';
import { SelectModule } from 'primeng/select';
import { InputTextModule } from 'primeng/inputtext';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { TagModule } from 'primeng/tag';
import { TabsModule } from 'primeng/tabs';
import { ToastModule } from 'primeng/toast';
import { DialogModule } from 'primeng/dialog';
import { TextareaModule } from 'primeng/textarea';
import { SegmentedComponent, SegOption } from '../../../shared/components/segmented/segmented.component';
import { MessageService } from 'primeng/api';
import { ComprasService, RequisitionRow, RequisitionEstado, RequisitionResumen, RequisitionBatchRow } from '../compras.service';
import { docsDelFreno, salidaDelFreno } from '../requisicion-en-kepler';
import { rotuloRecibida, textoDeRecepcion } from '@megadulces/contracts';
import { avisoVigencia, cambioDelMonto, CAMBIO_QUE_FRENA } from '../requisicion-vigencia';
import { MetricStripComponent, MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { PermissionsService } from '../../../core/services/permissions.service';
// ⛔ `[ID.28]` POR SUBRUTA, NO DESDE EL BARREL. `@megadulces/contracts` NO re-exporta el catálogo
// de autorización a propósito: colgarlo de ese barrel fue el primer intento y metió **+225 kB
// medidos** en el arranque de las TRES apps Angular, porque lo importa el chunk inicial y los
// ~80 kB del catálogo sólo los necesita una pantalla lazy.
import { Permission } from '@megadulces/contracts/authz/permissions';
import { PageTabsComponent } from '../../../shared/components/page-tabs/page-tabs.component';
import { SEGUIMIENTO_COMPRA_TABS } from '../seguimiento-compra-tabs';

type Sev = 'success' | 'info' | 'warn' | 'danger' | 'secondary' | 'contrast';

/** Fase RA (ADR-030) — bandeja de requisiciones de compra y traspasos entre sucursales. */
@Component({
  selector: 'app-compras-requisiciones',
  standalone: true,
  imports: [RouterLink, CommonModule, FormsModule, ButtonModule, TableModule, SelectModule, TagModule, TabsModule, ToastModule, DialogModule, TextareaModule, MetricStripComponent, SegmentedComponent, InputTextModule, IconFieldModule, InputIconModule, SucursalPipe, PageTabsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [MessageService],
  template: `
    <div class="surf-page in rq-page">
      <p-toast></p-toast>
      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <h1>Requisiciones y Traspasos</h1>
          <p class="surf-page-sub">Gestión de abastecimiento interno entre sucursales y compras a proveedores.</p>
        </div>
      </header>

      <app-page-tabs [tabs]="apartadoTabs" />

      <!-- [RQ.2] Antes de esto la pantalla devolvía una lista plana: ni un conteo, ni la
           antigüedad, con el filtro en "todos los estados" y 50 por página ordenadas por fecha.
           Medido en prod el 2026-10-06: 610 pendientes por $42.7 M, 24 días de promedio y 77 la
           más vieja — todo invisible desde acá, porque las viejas caen en la página 12. -->
      <app-metric-strip [items]="kpis()" ariaLabel="Requisiciones por estado" (drill)="onDrill($event)" />
      <!-- [PQ.14] El apagado se dice UNA vez, como estado de la bandeja, y no en rojo fila por fila:
           172 de 173 «errores» en 30 d eran «escritura apagada» (KR), no una falla del documento. -->
      @if (keplerApagadoResumen(); as ka) {
        <div class="rq-lote-cab rq-apagado" role="status">
          <i class="pi pi-power-off" aria-hidden="true"></i>
          <span><strong>La escritura a Kepler está apagada</strong> (KR): {{ ka.n_kepler_apagado }} aprobada(s) esperan a que se encienda. No son errores de captura; se reintentan al encenderla.</span>
        </div>
      }
      <!-- [PQ.1] El filtro que puso la casilla se ve y se quita: un filtro escondido deja una
           lista acotada que no dice por qué (el mismo defecto que [RQ.8] arregló para el lote). -->
      @if (fKepler) {
        <div class="rq-lote-cab" role="status">
          <button pButton type="button" class="p-button-sm p-button-text" (click)="quitarKepler()"><span class="p-button-icon p-button-icon-left pi pi-times" aria-hidden="true"></span><span class="p-button-label">Quitar filtro</span></button>
          <span>Mostrando sólo <strong>aprobadas sin documento en Kepler</strong>: salieron mal o nunca se empujaron. Abrí una para reintentar o cancelarla con motivo.</span>
        </div>
      }
      <!-- [PQ.18] Lo que pidieron las sucursales ya no es un filtro escondido dentro de cada pestaña:
           es su propia pestaña, «Pedidos de sucursal». -->

      <!-- [RQ.8] POR LOTE o POR DOCUMENTO. Un «Armar» genera 8.2 documentos en promedio y 117 en
           el peor (82 generaciones medidas en prod), así que la lista plana obliga a leer 117
           renglones para entender UN clic. La vista por lote es la que contesta «¿qué pedí?». -->
      @if (atascadas(); as a) {
        <div class="rq-alerta" role="status">
          <i class="pi pi-clock" aria-hidden="true"></i>
          <span><strong>{{ a.n | number }}</strong> requisición(es) llevan más de 30 días sin resolverse ({{ money(a.monto) }}{{ a.ci ? ' con impuestos' : ' sin IVA' }}).
            A esa edad el costo capturado ya no es el de hoy en la mayoría de los renglones: hay que <strong>recalcular</strong> antes de aprobar, o rechazarlas.</span>
          <button pButton type="button" class="p-button-sm p-button-text" (click)="verPendientes()"><span class="p-button-label">Ver pendientes</span></button>
        </div>
      }

      <div class="rq-vista">
        <app-segmented [options]="vistaOpts" [value]="vista()" ariaLabel="Agrupación"
                       (valueChange)="setVista($any($event))"></app-segmented>
        @if (lotesNoDisponible()) {
          <span class="rq-vista-warn"><i class="pi pi-info-circle" aria-hidden="true"></i>
            El agrupado por lote necesita la migración <code>20261006190000</code>. Mientras tanto, cada requisición sale como lote de uno — no se inventa uno hacia atrás.</span>
        } @else if (lotesReales() === 0) {
          <!-- [RQ.11] Se DICE por qué agrupar todavía no muestra nada, en vez de abrir en una
               vista donde cada requisición es su propio lote. Medido: 619 lotes de un documento. -->
          <span class="rq-vista-warn"><i class="pi pi-info-circle" aria-hidden="true"></i>
            Todavía no hay lotes: las requisiciones de antes se crearon sueltas y cada una sale como lote de uno.
            El agrupado empieza a servir con lo que se arme desde ahora en <strong>Pedido</strong>.</span>
        } @else {
          <span class="rq-vista-warn"><i class="pi pi-objects-column" aria-hidden="true"></i>
            <strong>{{ lotesReales() }}</strong> lote(s) armado(s) desde Pedido.</span>
        }
      </div>

      @if (loteAbierto(); as g) {
        <!-- [RQ.8] La migaja del lote: desde acá se ve de qué pedido son estos documentos y se
             vuelve. Sin esto, abrir un lote dejaba una lista filtrada que no decía por qué. -->
        <div class="rq-lote-cab" role="status">
          <button pButton type="button" class="p-button-sm p-button-text" (click)="cerrarLote()"><span class="p-button-icon p-button-icon-left pi pi-arrow-left" aria-hidden="true"></span><span class="p-button-label">Todos los lotes</span></button>
          <span><strong>{{ g.batch_folio || 'Lote sin folio' }}</strong> · {{ g.documentos }} documento(s)
            · {{ g.compras }} compra(s) + {{ g.traspasos }} traspaso(s) · {{ montoLote(g) }}</span>
        </div>
      }

      @if (vista() === 'lote') {
        <p-table [value]="lotes()" [loading]="loadingLotes()" styleClass="p-datatable-sm rq-table"
                 [paginator]="true" [rows]="25" [totalRecords]="totalLotes()" [lazy]="true" (onLazyLoad)="onPageLotes($event)">
          <ng-template #header>
            <tr>
              <th>Lote</th><th>Qué se pidió</th>
              <th class="rq-r">Docs</th><th class="rq-r">Renglones</th><th class="rq-r" title="Con el IVA y el IEPS de la ficha de Kepler: compras y traspasos (la mercancía vale lo que se pagó por ella).">Con impuestos</th>
              <th>Estado</th><th class="rq-r">Días</th><th>Quién</th><th><span class="sr-only">Acciones</span></th>
            </tr>
          </ng-template>
          <ng-template #body let-g>
            <tr class="rq-row" (click)="abrirLote(g)">
              <td class="rq-mono">{{ g.batch_folio || '—' }}
                <div class="rq-muted rq-sub">{{ g.created_at | date:'dd/MM/yy HH:mm' }}</div></td>
              <td>
                <div class="rq-lote-que">
                  @if (g.compras > 0) { <span class="rq-pill rq-pill-buy">{{ g.compras }} compra{{ g.compras === 1 ? '' : 's' }}</span> }
                  @if (g.traspasos > 0) { <span class="rq-pill rq-pill-tr">{{ g.traspasos }} traspaso{{ g.traspasos === 1 ? '' : 's' }}</span> }
                </div>
                <div class="rq-muted rq-sub">
                  @if (g.proveedores > 0) { {{ g.proveedores }} proveedor{{ g.proveedores === 1 ? '' : 'es' }}@if (g.proveedor_muestra?.length) { ({{ g.proveedor_muestra.join(', ') }}@if (g.proveedores > g.proveedor_muestra.length) { …}) } · }
                  {{ g.almacenes }} sucursal{{ g.almacenes === 1 ? '' : 'es' }}@if (g.almacen_muestra?.length) { : {{ g.almacen_muestra.join(', ') }}@if (g.almacenes > g.almacen_muestra.length) { …} }
                </div>
              </td>
              <td class="rq-r rq-strong">{{ g.documentos }}</td>
              <td class="rq-r">{{ g.renglones | number }}</td>
              <td class="rq-r">{{ montoLote(g) }}</td>
              <td>
                <p-tag [value]="loteEstadoLabel(g)" [severity]="loteEstadoSev(g)"></p-tag>
              </td>
              <td class="rq-r" [class.rq-viejo]="g.dias > 30">{{ g.dias }}</td>
              <td class="rq-muted">{{ g.autor || '—' }}</td>
              <!-- [PQ.15] Aprobar el lote COMPLETO desde su fila (pedido del PM, 2026-10-26): antes había
                   que abrir el lote, marcar sus documentos de a página (50) y aprobar. Dos pasos a
                   propósito (poka-yoke): el primer clic muestra cuántos va a aprobar; el segundo lo hace. -->
              <td class="rq-lote-acc" (click)="$event.stopPropagation()">
                @if (g.pendientes > 0 && canAutorizar) {
                  @if (loteAConfirmar()?.lote === g.lote) {
                    <button pButton type="button" class="p-button-sm" [disabled]="busy()" (click)="aprobarLote(g)"><span class="p-button-icon p-button-icon-left pi pi-check" aria-hidden="true"></span><span class="p-button-label">Sí, aprobar {{ g.pendientes }}</span></button>
                    <button pButton type="button" class="p-button-sm p-button-text" [disabled]="busy()" (click)="loteAConfirmar.set(null)"><span class="p-button-label">Cancelar</span></button>
                  } @else {
                    <button pButton type="button" class="p-button-sm p-button-outlined" [disabled]="busy()" (click)="loteAConfirmar.set(g)"
                            [attr.aria-label]="'Aprobar completo el lote ' + (g.batch_folio || 'sin folio') + ': ' + g.pendientes + ' pendiente(s)'"><span class="p-button-icon p-button-icon-left pi pi-check-square" aria-hidden="true"></span><span class="p-button-label">Aprobar lote ({{ g.pendientes }})</span></button>
                    <!-- [PQ.126] Rechazar lo pendiente del lote desde su fila (pedido del PM, 2026-11-17).
                         Medido: en 30 días se rechazaron a mano 153 de 47 lotes, una por una desde
                         la ficha. Separado de «Aprobar» y en texto: es la destructiva. -->
                    <button pButton type="button" class="p-button-sm p-button-text p-button-danger rq-lote-rech" [disabled]="busy()" (click)="rechazarLote(g)"
                            [attr.aria-label]="'Rechazar las ' + g.pendientes + ' pendiente(s) del lote ' + (g.batch_folio || 'sin folio')"><span class="p-button-icon p-button-icon-left pi pi-times" aria-hidden="true"></span><span class="p-button-label">Rechazar lote ({{ g.pendientes }})</span></button>
                  }
                }
                <i class="pi pi-angle-right rq-muted" aria-hidden="true"></i>
              </td>
            </tr>
          </ng-template>
          <ng-template #emptymessage>
            <tr><td colspan="9" class="rq-empty">
              @if (error()) {
                <i class="pi pi-exclamation-triangle"></i> No se pudieron cargar los lotes.
                <button pButton type="button" class="p-button-text p-button-sm" (click)="reload()"><span class="p-button-label">Reintentar</span></button>
              } @else { Sin lotes con este filtro. }
            </td></tr>
          </ng-template>
        </p-table>
      } @else if (loteAbierto()) {
        <!-- [RQ.11] LOS DOCUMENTOS DE UN LOTE, SIN PESTAÑAS Y CON SU TIPO A LA VISTA.
             Las pestañas separan «Proveedor» de «Traspaso» y eso parte justo lo que el lote
             junta: medido en prod, **65 de 83 lotes (78 %) mezclan los dos**. Acá van en una
             sola tabla con la columna Tipo, que es lo que contesta «qué compré y qué se
             traspasa» — la pregunta por la que existe esta vista. -->
        <p-table [value]="rows()" [loading]="loading()" styleClass="p-datatable-sm rq-table"
                 [paginator]="true" [rows]="50" [totalRecords]="total()" [lazy]="true" (onLazyLoad)="onPage($event)">
          <ng-template #header>
            <tr>
              <th style="width:7rem">Tipo</th><th>Folio</th><th>De dónde · a dónde</th>
              <th class="rq-r">Líneas</th><th class="rq-r" title="Con el IVA y el IEPS de la ficha de Kepler: compras y traspasos (la mercancía vale lo que se pagó por ella).">Con impuestos</th>
              <th>Estado</th><th class="rq-r">Días</th><th>Vigencia</th><th><span class="sr-only">Acciones</span></th>
            </tr>
          </ng-template>
          <ng-template #body let-r>
            <tr class="rq-row" (click)="open(r)">
              <td>
                @if (r.source_type === 'branch') { <span class="rq-pill rq-pill-tr">TRASPASO</span> }
                @else { <span class="rq-pill rq-pill-buy">COMPRA</span> }
              </td>
              <td class="rq-mono"><a class="surf-cell-link" [routerLink]="multitarea.enlaceDetalle(['/compras/requisiciones', r.id])" [target]="multitarea.target()" (click)="$event.stopPropagation()">{{ r.folio }}</a></td>
              <td>
                @if (r.source_type === 'branch') {
                  <span class="rq-wh-cell"><i class="pi pi-building rq-origin-icon" aria-hidden="true"></i> {{ r.source_warehouse_code || 'CEDIS' }}</span>
                  <i class="pi pi-arrow-right rq-muted rq-flecha" aria-hidden="true"></i>
                  <span class="rq-wh-cell"><i class="pi pi-map-marker rq-dest-icon" aria-hidden="true"></i> {{ (r.warehouse_code | sucursal) || '—' }}</span>
                } @else {
                  <span>{{ r.supplier_name || 'Varios' }}</span>
                  <div class="rq-sub rq-muted">entrega en <strong>{{ (r.warehouse_code | sucursal) || '—' }}</strong></div>
                }
              </td>
              <td class="rq-r">{{ r.total_lines | number }}</td>
              <td class="rq-r">{{ montoFila(r) }}</td>
              <td><span class="rq-est">{{ estadoFila(r) }}</span>
                    @if (faltanDeLaOc(r); as f) { <div class="rq-sub rq-muted">{{ f }}</div> }
                    @if (r.requested_by_branch) { <span class="rq-pill rq-pill-suc">DE SUCURSAL</span> }
                    @if (r.rejection_reason) { <div class="rq-sub rq-motivo">Motivo: {{ r.rejection_reason }}</div> }</td>
              <td class="rq-r" [class.rq-viejo]="(r.dias ?? 0) > 30">{{ r.dias ?? '—' }}</td>
              <td>@if (r.estado === 'pending_approval') { <p-tag [value]="vigLabel(r)" [severity]="vigSev(r)" [attr.title]="vigTitle(r)"></p-tag> } @else { <span class="rq-muted" title="La vigencia del costo sólo decide antes de aprobar.">—</span> }</td>
              <td><i class="pi pi-angle-right rq-muted"></i></td>
            </tr>
          </ng-template>
          <ng-template #emptymessage>
            <tr><td colspan="9" class="rq-empty">
              @if (error()) {
                <i class="pi pi-exclamation-triangle"></i> No se pudieron cargar los documentos del lote.
                <button pButton type="button" class="p-button-text p-button-sm" (click)="reload()"><span class="p-button-label">Reintentar</span></button>
              } @else { Este lote no tiene documentos con el filtro de estado puesto. }
            </td></tr>
          </ng-template>
        </p-table>
      } @else {


      <p-tabs [value]="tab()" (valueChange)="onTabChange($any($event))" styleClass="rq-tabs">
        <p-tablist>
          <p-tab value="supplier">
            <span class="rq-tab-title"><i class="pi pi-truck" aria-hidden="true"></i> Requerimientos a Proveedor</span>
          </p-tab>
          <p-tab value="branch">
            <span class="rq-tab-title"><i class="pi pi-arrow-right-arrow-left" aria-hidden="true"></i> Traspaso entre Sucursales</span>
          </p-tab>
          <!-- [PQ.18] Lo que las sucursales mandan desde Autoabasto («Enviar a Compras»), compras y
               traspasos juntos: es UNA decisión de la jefa de Compras, no dos. El número dice
               cuántas esperan respuesta; «sin medir» si no se pudo contar, nunca 0. -->
          <p-tab value="sucursal">
            <span class="rq-tab-title"><i class="pi pi-shop" aria-hidden="true"></i> Pedidos de sucursal
              @if (pendientesSuc() === null) { <span class="rq-tab-n rq-muted" title="No se pudo contar">·</span> }
              @else if (pendientesSuc()! > 0) { <span class="rq-tab-n" [attr.aria-label]="pendientesSuc() + ' esperando respuesta'">{{ pendientesSuc() }}</span> }
            </span>
          </p-tab>
        </p-tablist>

        <p-tabpanels>
          <!-- ── Pestaña 1: Requerimientos a Proveedor ── -->
          <p-tabpanel value="supplier">
            <div class="rq-filters">
              <p-select [options]="estadoOpts" [(ngModel)]="fEstado" (onChange)="reload()"
                        optionLabel="label" optionValue="value" placeholder="Todos los estados" [showClear]="true" styleClass="rq-sel" appendTo="body"></p-select>
              <!-- [RQ.9] Hasta acá el UNICO filtro era el estado, y el backend ya aceptaba
                   warehouse_id sin que nadie lo usara. Con 670 requisiciones y 50 por pagina,
                   encontrar un folio eran 14 paginas. -->
              <p-select [options]="almacenOpts()" [(ngModel)]="fAlmacen" (onChange)="reload()"
                        optionLabel="label" optionValue="value" placeholder="Todas las sucursales" [showClear]="true"
                        [filter]="true" filterBy="label" styleClass="rq-sel" appendTo="body" ariaLabel="Filtrar por sucursal"></p-select>
              <p-iconfield class="rq-search">
                <p-inputicon class="pi pi-search" />
                <input pInputText type="text" [(ngModel)]="fBuscar" (keyup.enter)="reload()"
                       placeholder="Folio, proveedor o lote…" aria-label="Buscar requisición" />
              </p-iconfield>
              <!-- [RQ.4] Mover las 610 pendientes exigia abrir 610 fichas: el costo de la bandeja
                   ERA el tramite. La barra solo existe cuando hay algo marcado -- un boton de lote
                   permanentemente apagado es ruido, no informacion. -->
              @if (sel().size > 0) {
                <div class="rq-lote" role="group" aria-label="Acciones en lote">
                  <span class="rq-lote-n">{{ sel().size }} marcada(s)</span>
                  <button pButton type="button" class="p-button-sm" [disabled]="!canAutorizar || busy()" (click)="lote('approve')"><span class="p-button-icon p-button-icon-left pi pi-check" aria-hidden="true"></span><span class="p-button-label">Aprobar</span></button>
                  <button pButton type="button" class="p-button-sm p-button-outlined p-button-danger" [disabled]="!canAutorizar || busy()" (click)="abrirRechazo()"><span class="p-button-icon p-button-icon-left pi pi-times" aria-hidden="true"></span><span class="p-button-label">Rechazar</span></button>
                  <button pButton type="button" class="p-button-sm p-button-text" (click)="limpiarMarcas()"><span class="p-button-label">Quitar marcas</span></button>
                </div>
              }
            </div>

            <p-table [value]="rows()" [loading]="loading()" styleClass="p-datatable-sm rq-table"
                     [paginator]="true" [rows]="50" [totalRecords]="total()" [lazy]="true" (onLazyLoad)="onPage($event)">
              <ng-template #header>
                <tr>
                  <th class="rq-chk"><input type="checkbox" [checked]="todasMarcadas()" (change)="marcarTodas($any($event.target).checked)" aria-label="Marcar todas las de la página" /></th>
                  <th>Folio</th><th>Almacén</th><th>Proveedor</th>
                  <th class="rq-r">Líneas</th><th class="rq-r" title="Suma de las cajas pedidas.">Cajas</th><th class="rq-r" title="Con el IVA y el IEPS de la ficha de Kepler: lo que se va a pagar.">Con impuestos</th>
                  <th>Estado</th><th class="rq-r" title="Días desde que se creó. Lo calcula el servidor, no el reloj de esta máquina.">Días</th><th title="¿El costo capturado sigue siendo el de hoy? Se mide renglón por renglón contra el plan vigente.">Vigencia</th><th>Fecha</th><th>En Kepler</th>
                </tr>
              </ng-template>
              <ng-template #body let-r>
                <tr class="rq-row" (click)="open(r)">
                  <td class="rq-chk" (click)="$event.stopPropagation()"><input type="checkbox" [checked]="sel().has(r.id)" (change)="marcar(r.id, $any($event.target).checked)" [attr.aria-label]="'Marcar ' + r.folio" /></td>
                  <td class="rq-mono"><a class="surf-cell-link" [routerLink]="multitarea.enlaceDetalle(['/compras/requisiciones', r.id])" [target]="multitarea.target()" (click)="$event.stopPropagation()">{{ r.folio }}</a></td>
                  <td>{{ (r.warehouse_code | sucursal) || '—' }}</td>
                  <td class="rq-muted">{{ r.supplier_name || 'Varios' }}</td>
                  <td class="rq-r">{{ r.total_lines | number }}</td>
                  <td class="rq-r">{{ r.total_units | number:'1.0-0' }}</td>
                  <td class="rq-r">{{ montoFila(r) }}</td>
                  <td class="rq-estado">
                    <span class="rq-est">{{ estadoFila(r) }}</span>
                    @if (faltanDeLaOc(r); as f) { <div class="rq-sub rq-muted">{{ f }}</div> }
                    @if (r.requested_by_branch) { <span class="rq-pill rq-pill-suc">DE SUCURSAL</span> }
                    @if (r.rejection_reason) { <div class="rq-sub rq-motivo">Motivo: {{ r.rejection_reason }}</div> }
                    <!-- [PQ.1] Lo de Kepler (aprobada sin documento ≠ escrita en el ERP) va en su
                         propia columna, escrito, al final de la fila. -->
                  </td>
                  <td class="rq-r" [class.rq-viejo]="(r.dias ?? 0) > 30">{{ r.dias ?? '—' }}</td>
                  <td>@if (r.estado === 'pending_approval') { <p-tag [value]="vigLabel(r)" [severity]="vigSev(r)" [attr.title]="vigTitle(r)"></p-tag> } @else { <span class="rq-muted" title="La vigencia del costo sólo decide antes de aprobar.">—</span> }</td>
                  <td class="rq-muted">{{ r.created_at | date:'dd/MM/yy HH:mm' }}</td>
                  <!-- [PQ.25] Lo que pasó en Kepler, ESCRITO y a la vista: la requisición y su OC
                       con folio, o el motivo completo si no salió. Antes era una pastilla con el
                       código de sucursal y el motivo escondido en un title. La OC no se captura:
                       la escribe la Suite al aprobar (PQ.22) o se asocia sola por la liga c36/c37/c39. -->
                  <td class="rq-kepcell">
                    @if (r.kepler_folio) {
                      <div class="rq-mono">Requisición {{ r.kepler_folio }}</div>
                      @if (r.oc_folio) {
                        <div class="rq-mono rq-kep-oc">OC {{ r.oc_folio }}</div>
                      } @else {
                        <div class="rq-muted">sin OC todavía</div>
                      }
                    } @else if (r.oc_folio) {
                      <div class="rq-mono rq-kep-oc">OC {{ r.oc_folio }}</div>
                    } @else if (r.estado === 'approved') {
                      <div [class.rq-kep-mal]="keplerSev(r) === 'danger'" [class.rq-muted]="keplerSev(r) !== 'danger'">{{ keplerLabel(r) }}</div>
                      @if (r.kepler_error && !keplerApagado(r)) { <div class="rq-sub">{{ r.kepler_error }}</div> }
                    } @else if (r.estado === 'ordered') {
                      <div class="rq-muted">sin folio de OC</div>
                      <div class="rq-sub">Se marcó ordenada antes de que la Suite guardara el folio.</div>
                    } @else {
                      <span class="rq-muted">—</span>
                    }
                  </td>
                </tr>
              </ng-template>
              <ng-template #emptymessage>
                <tr><td colspan="12" class="rq-empty">
                  @if (error()) {
                    <i class="pi pi-exclamation-triangle"></i> No se pudieron cargar las requisiciones.
                    <button pButton type="button" class="p-button-text p-button-sm" (click)="reload()"><span class="p-button-label">Reintentar</span></button>
                  } @else { Sin requerimientos a proveedor todavía. Genera uno desde Existencia crítica. }
                </td></tr>
              </ng-template>
            </p-table>
          </p-tabpanel>

          <!-- ── Pestaña 2: Traspaso entre Sucursales ── -->
          <p-tabpanel value="branch">
            <div class="rq-filters">
              <p-select [options]="estadoOpts" [(ngModel)]="fEstado" (onChange)="reload()"
                        optionLabel="label" optionValue="value" placeholder="Todos los estados" [showClear]="true" styleClass="rq-sel" appendTo="body"></p-select>
              <!-- [RQ.9] Hasta acá el UNICO filtro era el estado, y el backend ya aceptaba
                   warehouse_id sin que nadie lo usara. Con 670 requisiciones y 50 por pagina,
                   encontrar un folio eran 14 paginas. -->
              <p-select [options]="almacenOpts()" [(ngModel)]="fAlmacen" (onChange)="reload()"
                        optionLabel="label" optionValue="value" placeholder="Todas las sucursales" [showClear]="true"
                        [filter]="true" filterBy="label" styleClass="rq-sel" appendTo="body" ariaLabel="Filtrar por sucursal"></p-select>
              <p-iconfield class="rq-search">
                <p-inputicon class="pi pi-search" />
                <input pInputText type="text" [(ngModel)]="fBuscar" (keyup.enter)="reload()"
                       placeholder="Folio, proveedor o lote…" aria-label="Buscar requisición" />
              </p-iconfield>
              <!-- [RQ.4] Mover las 610 pendientes exigia abrir 610 fichas: el costo de la bandeja
                   ERA el tramite. La barra solo existe cuando hay algo marcado -- un boton de lote
                   permanentemente apagado es ruido, no informacion. -->
              @if (sel().size > 0) {
                <div class="rq-lote" role="group" aria-label="Acciones en lote">
                  <span class="rq-lote-n">{{ sel().size }} marcada(s)</span>
                  <button pButton type="button" class="p-button-sm" [disabled]="!canAutorizar || busy()" (click)="lote('approve')"><span class="p-button-icon p-button-icon-left pi pi-check" aria-hidden="true"></span><span class="p-button-label">Aprobar</span></button>
                  <button pButton type="button" class="p-button-sm p-button-outlined p-button-danger" [disabled]="!canAutorizar || busy()" (click)="abrirRechazo()"><span class="p-button-icon p-button-icon-left pi pi-times" aria-hidden="true"></span><span class="p-button-label">Rechazar</span></button>
                  <button pButton type="button" class="p-button-sm p-button-text" (click)="limpiarMarcas()"><span class="p-button-label">Quitar marcas</span></button>
                </div>
              }
            </div>

            <p-table [value]="rows()" [loading]="loading()" styleClass="p-datatable-sm rq-table"
                     [paginator]="true" [rows]="50" [totalRecords]="total()" [lazy]="true" (onLazyLoad)="onPage($event)">
              <ng-template #header>
                <tr>
                  <th class="rq-chk"><input type="checkbox" [checked]="todasMarcadas()" (change)="marcarTodas($any($event.target).checked)" aria-label="Marcar todas las de la página" /></th>
                  <th>Folio</th><th>Origen</th><th>Destino</th>
                  <th class="rq-r">Líneas</th><th class="rq-r" title="Suma de las cajas pedidas.">Cajas</th><th class="rq-r" title="Con el IVA y el IEPS de la ficha de Kepler: la mercancía vale lo que se pagó por ella.">Con impuestos</th>
                  <th>Estado</th><th class="rq-r" title="Días desde que se creó. Lo calcula el servidor, no el reloj de esta máquina.">Días</th><th title="¿El costo capturado sigue siendo el de hoy? Se mide renglón por renglón contra el plan vigente.">Vigencia</th><th>Fecha</th><th><span class="sr-only">Acciones</span></th>
                </tr>
              </ng-template>
              <ng-template #body let-r>
                <tr class="rq-row" (click)="open(r)">
                  <td class="rq-chk" (click)="$event.stopPropagation()"><input type="checkbox" [checked]="sel().has(r.id)" (change)="marcar(r.id, $any($event.target).checked)" [attr.aria-label]="'Marcar ' + r.folio" /></td>
                  <td class="rq-mono"><a class="surf-cell-link" [routerLink]="multitarea.enlaceDetalle(['/compras/requisiciones', r.id])" [target]="multitarea.target()" (click)="$event.stopPropagation()">{{ r.folio }}</a></td>
                  <td>
                    <span class="rq-wh-cell"><i class="pi pi-building rq-origin-icon" aria-hidden="true"></i> {{ r.source_warehouse_code || 'CEDIS' }}</span>
                  </td>
                  <td>
                    <span class="rq-wh-cell"><i class="pi pi-map-marker rq-dest-icon" aria-hidden="true"></i> {{ (r.warehouse_code | sucursal) || '—' }}</span>
                  </td>
                  <td class="rq-r">{{ r.total_lines | number }}</td>
                  <td class="rq-r">{{ r.total_units | number:'1.0-0' }}</td>
                  <td class="rq-r">{{ montoFila(r) }}</td>
                  <td class="rq-estado">
                    <span class="rq-est">{{ estadoFila(r) }}</span>
                    @if (faltanDeLaOc(r); as f) { <div class="rq-sub rq-muted">{{ f }}</div> }
                    @if (r.requested_by_branch) { <span class="rq-pill rq-pill-suc">DE SUCURSAL</span> }
                    @if (r.rejection_reason) { <div class="rq-sub rq-motivo">Motivo: {{ r.rejection_reason }}</div> }
                    <!-- [PQ.1] Una aprobada SIN documento en Kepler no es una aprobada: medido el
                         2026-10-23, 680 por $19.05 M se veían idénticas a una escrita en el ERP. -->
                    @if (r.estado === 'approved') {
                      <p-tag [value]="keplerLabel(r)" [severity]="keplerSev(r)" [attr.title]="keplerTitle(r)" styleClass="rq-kep"></p-tag>
                    }
                  </td>
                  <td class="rq-r" [class.rq-viejo]="(r.dias ?? 0) > 30">{{ r.dias ?? '—' }}</td>
                  <td>@if (r.estado === 'pending_approval') { <p-tag [value]="vigLabel(r)" [severity]="vigSev(r)" [attr.title]="vigTitle(r)"></p-tag> } @else { <span class="rq-muted" title="La vigencia del costo sólo decide antes de aprobar.">—</span> }</td>
                  <td class="rq-muted">{{ r.created_at | date:'dd/MM/yy HH:mm' }}</td>
                  <td><i class="pi pi-angle-right rq-muted"></i></td>
                </tr>
              </ng-template>
              <ng-template #emptymessage>
                <tr><td colspan="12" class="rq-empty">
                  @if (error()) {
                    <i class="pi pi-exclamation-triangle"></i> No se pudieron cargar los traspasos.
                    <button pButton type="button" class="p-button-text p-button-sm" (click)="reload()"><span class="p-button-label">Reintentar</span></button>
                  } @else { Sin traspasos entre sucursales todavía. Genera uno desde Existencia crítica. }
                </td></tr>
              </ng-template>
            </p-table>
          </p-tabpanel>

          <!-- ── Pestaña 3: Pedidos de sucursal ([PQ.18]) ──
               La pregunta que contesta: «¿qué me pidieron las sucursales y qué les contesto?».
               Por eso la primera columna es QUIÉN pidió (por nombre), luego QUÉ y a QUIÉN se
               pide, y el estado lleva el motivo si se rechazó: es lo que la sucursal ve. -->
          <p-tabpanel value="sucursal">
            <div class="rq-filters">
              <p-select [options]="estadoOpts" [(ngModel)]="fEstado" (onChange)="reload()"
                        optionLabel="label" optionValue="value" placeholder="Todos los estados" [showClear]="true" styleClass="rq-sel" appendTo="body"></p-select>
              <p-select [options]="almacenOpts()" [(ngModel)]="fAlmacen" (onChange)="reload()"
                        optionLabel="label" optionValue="value" placeholder="Todas las sucursales" [showClear]="true"
                        [filter]="true" filterBy="label" styleClass="rq-sel" appendTo="body" ariaLabel="Filtrar por la sucursal que pidió"></p-select>
              <p-iconfield class="rq-search">
                <p-inputicon class="pi pi-search" />
                <input pInputText type="text" [(ngModel)]="fBuscar" (keyup.enter)="reload()"
                       placeholder="Folio o proveedor…" aria-label="Buscar pedido de sucursal" />
              </p-iconfield>
              @if (sel().size > 0) {
                <div class="rq-lote" role="group" aria-label="Acciones en lote">
                  <span class="rq-lote-n">{{ sel().size }} marcada(s)</span>
                  <button pButton type="button" class="p-button-sm" [disabled]="!canAutorizar || busy()" (click)="lote('approve')"><span class="p-button-icon p-button-icon-left pi pi-check" aria-hidden="true"></span><span class="p-button-label">Aprobar</span></button>
                  <button pButton type="button" class="p-button-sm p-button-outlined p-button-danger" [disabled]="!canAutorizar || busy()" (click)="abrirRechazo()"><span class="p-button-icon p-button-icon-left pi pi-times" aria-hidden="true"></span><span class="p-button-label">Rechazar</span></button>
                  <button pButton type="button" class="p-button-sm p-button-text" (click)="limpiarMarcas()"><span class="p-button-label">Quitar marcas</span></button>
                </div>
              }
            </div>

            <p-table [value]="rows()" [loading]="loading()" styleClass="p-datatable-sm rq-table"
                     [paginator]="true" [rows]="50" [totalRecords]="total()" [lazy]="true" (onLazyLoad)="onPage($event)">
              <ng-template #header>
                <tr>
                  <th class="rq-chk"><input type="checkbox" [checked]="todasMarcadas()" (change)="marcarTodas($any($event.target).checked)" aria-label="Marcar todas las de la página" /></th>
                  <th>Pidió</th><th>Qué pide</th><th>Folio</th>
                  <th class="rq-r">Líneas</th><th class="rq-r" title="Con el IVA y el IEPS de la ficha de Kepler: compras y traspasos (la mercancía vale lo que se pagó por ella).">Con impuestos</th>
                  <th>Estado</th><th class="rq-r">Días</th><th>Fecha</th>
                </tr>
              </ng-template>
              <ng-template #body let-r>
                <tr class="rq-row" (click)="open(r)">
                  <td class="rq-chk" (click)="$event.stopPropagation()"><input type="checkbox" [checked]="sel().has(r.id)" (change)="marcar(r.id, $any($event.target).checked)" [attr.aria-label]="'Marcar ' + r.folio" /></td>
                  <td class="rq-strong">{{ (r.warehouse_code | sucursal) || '—' }}</td>
                  <td>{{ quePide(r) }}</td>
                  <td class="rq-mono"><a class="surf-cell-link" [routerLink]="multitarea.enlaceDetalle(['/compras/requisiciones', r.id])" [target]="multitarea.target()" (click)="$event.stopPropagation()">{{ r.folio }}</a></td>
                  <td class="rq-r">{{ r.total_lines | number }}</td>
                  <td class="rq-r">{{ montoFila(r) }}</td>
                  <td class="rq-estado">
                    <span class="rq-est">{{ estadoFila(r) }}</span>
                    @if (faltanDeLaOc(r); as f) { <div class="rq-sub rq-muted">{{ f }}</div> }
                    <!-- [PQ.1] Toda «Aprobada» dice si salió a Kepler, también aquí. -->
                    @if (r.estado === 'approved') {
                      <p-tag [value]="keplerLabel(r)" [severity]="keplerSev(r)" [attr.title]="keplerTitle(r)" styleClass="rq-kep"></p-tag>
                    }
                    @if (r.rejection_reason) { <div class="rq-sub rq-motivo">Motivo: {{ r.rejection_reason }}</div> }
                  </td>
                  <td class="rq-r" [class.rq-viejo]="(r.dias ?? 0) > 30">{{ r.dias ?? '—' }}</td>
                  <td class="rq-muted">{{ r.created_at | date:'dd/MM/yy HH:mm' }}</td>
                </tr>
              </ng-template>
              <ng-template #emptymessage>
                <tr><td colspan="9" class="rq-empty">
                  @if (error()) {
                    <i class="pi pi-exclamation-triangle"></i> No se pudieron cargar los pedidos de sucursal.
                    <button pButton type="button" class="p-button-text p-button-sm" (click)="reload()"><span class="p-button-label">Reintentar</span></button>
                  } @else if (fEstado || fAlmacen || fBuscar.trim()) {
                    Ningún pedido de sucursal con este filtro.
                  } @else {
                    Ninguna sucursal ha enviado pedidos a Compras todavía. Se envían desde Almacén › Autoabasto con «Enviar a Compras».
                  }
                </td></tr>
              </ng-template>
            </p-table>
          </p-tabpanel>
        </p-tabpanels>
      </p-tabs>
      }

      <!-- [AB.32] Rechazar en lote: una requisición que pidió una sucursal no se rechaza sin decirle por qué. -->
      <p-dialog [visible]="rechazoAbierto()" (visibleChange)="$event ? rechazoAbierto.set(true) : cerrarRechazo()" [modal]="true" [style]="{ width: '32rem' }"
                [breakpoints]="{ '40rem': '95vw' }" [header]="rechazoLote() ? 'Rechazar el lote' : 'Rechazar requisiciones'" [dismissableMask]="!busy()">
        @if (rechazoLote(); as rl) {
          <!-- [PQ.126] Lo que pasa, dicho antes: cuántas, de qué lote, qué no se toca y que Kepler no se entera. -->
          <p class="rq-rech-p">Vas a rechazar las <strong>{{ rl.ids.length }}</strong> requisición(es) pendientes del lote <strong>{{ rl.g.batch_folio || 'sin folio' }}</strong>.
            @if (rl.g.documentos > rl.ids.length) { Las otras {{ rl.g.documentos - rl.ids.length }} del lote ya se decidieron y no se tocan. }
            @if (rl.enKepler === 0) { No toca Kepler: ninguna está allá todavía. }
            @else { <strong>{{ rl.enKepler }}</strong> ya tiene(n) folio en Kepler y allá sigue(n) viva(s): se cancela(n) desde su ficha. }
            @if (rl.deSucursal; as k) { <strong>{{ k }}</strong> {{ k === 1 ? 'la pidió una sucursal y va' : 'las pidieron sucursales y van' }} a ver el motivo. }
            El motivo queda en cada una con tu nombre y la hora.
          </p>
        } @else {
          <p class="rq-rech-p">Vas a rechazar <strong>{{ sel().size }}</strong> requisición(es).
            @if (marcadasDeSucursal(); as k) { <strong>{{ k }}</strong> {{ k === 1 ? 'la pidió una sucursal' : 'las pidieron sucursales' }}: el motivo es obligatorio y la sucursal lo va a ver. }
          </p>
        }
        <label class="rq-rech-lab" for="rq-rech-motivo">Motivo @if (!motivoObligatorio()) { <span class="rq-muted">(opcional)</span> }</label>
        <textarea pTextarea id="rq-rech-motivo" class="rq-rech-motivo" rows="3" maxlength="500"
                  [ngModel]="motivoRechazo()" (ngModelChange)="motivoRechazo.set($event)"
                  placeholder="Por ejemplo: la matriz no tiene existencia; se compra directo la otra semana"></textarea>
        <ng-template #footer>
          <button pButton type="button" class="p-button-sm p-button-text" (click)="cerrarRechazo()" [disabled]="busy()">
            <span class="p-button-label">Cancelar</span>
          </button>
          <button pButton type="button" class="p-button-sm p-button-danger" (click)="confirmarRechazo()"
                  [disabled]="busy() || (motivoObligatorio() && !motivoRechazo().trim())">
            <span class="p-button-icon p-button-icon-left pi pi-times" aria-hidden="true"></span>
            <span class="p-button-label">Rechazar {{ rechazoN() }}</span>
          </button>
        </ng-template>
      </p-dialog>
    </div>
  `,
  styles: [`
    /* [RQ.15] El dialogo de captura de la OC. SIN ACENTOS GRAVES ACA. */
    :host { display: block; }
    .rq-tab-title { display: inline-flex; align-items: center; gap: .5rem; font-weight: 600; }
    .rq-filters { margin-bottom: .75rem; display: flex; align-items: center; gap: .75rem; flex-wrap: wrap; } .rq-sel { min-width: 14rem; }
    .rq-lote { display: inline-flex; align-items: center; gap: .4rem; padding: .25rem .5rem;
               border: 1px solid var(--surface-border); border-radius: var(--radius-md);
               background: var(--surface-card); }
    .rq-lote-n { font-size: var(--fs-sm); font-weight: 600; color: var(--text-muted); margin-right: .25rem; }
    /* [RQ.8] Vista por lote */
    .rq-search input { min-width: 15rem; }
    .rq-vista { display: flex; align-items: center; gap: .75rem; margin: .5rem 0 .75rem; flex-wrap: wrap; }
    .rq-vista-warn { color: var(--text-muted); font-size: var(--fs-xs); display: inline-flex; align-items: center; gap: .35rem; }
    .rq-apagado { color: var(--text-muted); }
    .rq-apagado .pi { color: var(--text-muted); }
    .rq-lote-cab { display: flex; align-items: center; gap: .6rem; margin-bottom: .6rem;
                   padding: .4rem .6rem; border-radius: var(--radius-md);
                   border: 1px solid var(--surface-border); background: var(--surface-card); font-size: var(--fs-sm); }
    .rq-sub { font-size: var(--fs-xs); }
    .rq-strong { font-weight: 700; }
    /* [PQ.18] contador de la pestaña «Pedidos de sucursal»: un número, sin color de alarma. */
    .rq-tab-n { margin-left: .35rem; padding: 0 .4rem; border-radius: var(--r-pill, 999px); background: var(--surface-2); font-size: var(--fs-xs); font-weight: 700; }
    .rq-lote-que { display: flex; gap: .3rem; flex-wrap: wrap; }
    /* [PQ.15] Aprobar el lote desde su fila: los botones no abren el lote al hacer clic. */
    .rq-lote-acc { white-space: nowrap; display: flex; align-items: center; justify-content: flex-end; gap: .3rem; }
    /* [PQ.126] La destructiva, separada de «Aprobar lote» (Von Restorff). */
    .rq-lote-rech { margin-left: .75rem; }
    .rq-pill { font-size: var(--fs-micro); font-weight: 700; padding: .1rem .4rem; border-radius: 999px;
               border: 1px solid var(--surface-border); }
    .rq-pill-buy { color: var(--action); border-color: var(--action); }
    .rq-pill-tr  { color: var(--text-muted); }
    /* [AB.32] Pedida por una sucursal, y el porqué si se rechazó */
    .rq-pill-suc { color: var(--info-fg); border-color: var(--info-fg); margin-left: .3rem; }
    .rq-motivo { color: var(--bad-soft-fg); font-size: var(--fs-xs); margin-top: .15rem; }
    .rq-rech-p { margin: 0 0 .6rem; font-size: var(--fs-sm); line-height: 1.45; }
    .rq-rech-lab { display: block; margin-bottom: .25rem; font-size: var(--fs-sm); font-weight: 600; }
    .rq-rech-motivo { width: 100%; }
    .rq-flecha { margin: 0 .3rem; font-size: var(--fs-xs); }
    .rq-chk { width: 2.25rem; text-align: center; }
    .rq-chk input { cursor: pointer; }
    /* El rojo es del renglón que ya pasó los 30 días: a esa edad el costo capturado dejó de ser
       el de hoy en la mayoría de los renglones (83.5 % medido en prod en el tramo 31-60 d). */
    .rq-viejo { color: var(--bad-fg); font-weight: 700; }
    /* [PQ.28] El estado en texto, sin pastilla de color: en una bandeja de consulta el color
       no decide nada y competía con lo único rojo que importa (lo que no salió a Kepler). */
    .rq-est { font-weight: 600; color: var(--fg-1); }
    .rq-kepcell { min-width: 11rem; line-height: 1.35; }
    /* [PQ.112.8] En angosto la regla global de tablas pone nowrap a toda celda y FIJA la ultima columna
       a la derecha (sticky): el motivo de Kepler quedaba en UN renglon de ~2,200 px que tapaba la tabla
       entera (prueba visual del 2026-12-02, Fold 7 y celular). Se parte en renglones, y angosto: la
       columna fija tiene que dejar ver el folio a su lado (a 304 px dejaba una franja de 45). Ancho, no
       tope: con max-width la tabla le dio a la columna fija su minimo y el motivo quedo en 137 px de ancho. */
    @media (max-width: 48rem) {
      .rq-kepcell .rq-sub { white-space: normal; width: min(15rem, 46vw); }
    }
    .rq-kep-oc { color: var(--fg-1); }
    .rq-kep-mal { color: var(--bad-fg); font-weight: 600; }
    /* [PQ.1] Las dos etiquetas de una aprobada, una debajo de la otra: el estado y si salió al ERP. */
    .rq-estado { display: flex; flex-direction: column; gap: var(--sp-1); align-items: flex-start; }
    .rq-alerta { display: flex; align-items: center; gap: .6rem; margin: .5rem 0 .9rem;
                 padding: .6rem .8rem; border-radius: var(--radius-md);
                 border: 1px solid var(--warn-border);
                 background: var(--warn-soft-bg); font-size: var(--fs-body); }
    .rq-alerta i { color: var(--warn-soft-fg); }
    .rq-table { font-size: .84rem; }
    .rq-row { cursor: pointer; } .rq-row:hover { background: var(--surface-hover-bg); }
    .rq-r { text-align: right; font-variant-numeric: tabular-nums; }
    .rq-mono { font-family: var(--font-mono, ui-monospace, monospace); font-weight: 600; }
    .rq-muted { color: var(--text-muted); }
    .rq-empty { color: var(--text-muted); padding: 1.5rem; text-align: center; }
    .rq-wh-cell { display: inline-flex; align-items: center; gap: .35rem; }
    .rq-origin-icon { color: var(--action); font-size: var(--fs-sm); }
    .rq-dest-icon { color: var(--text); font-size: var(--fs-sm); }
  `],
})
export class ComprasRequisicionesComponent implements OnInit {
  /** [NAV.6] La barra del apartado «Seguimiento de compra» del sidebar de Compras: la pintan todas sus páginas. */
  readonly apartadoTabs = SEGUIMIENTO_COMPRA_TABS;
  /** `[MT.3]` Con la preferencia prendida, el detalle abre en otra ventana. */
  readonly multitarea = inject(MultitareaService);
  private readonly api = inject(ComprasService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  tab = signal<'supplier' | 'branch' | 'sucursal'>('supplier');
  /** `[PQ.18]` Pedidos de sucursal esperando respuesta (para la pestaña). `null` = no se pudo contar. */
  readonly pendientesSuc = signal<number | null>(0);
  rows = signal<RequisitionRow[]>([]);
  total = signal(0);
  loading = signal(false);
  error = signal(false); // §6: falla de carga ≠ "sin requisiciones"
  page = signal(1);
  /**
   * `[RQ.2]` ARRANCA EN "PENDIENTE DE APROBAR", no en "todos".
   *
   * Medido en prod el 2026-10-06: de 670 requisiciones, **610 están pendientes** y la bandeja
   * abría con el filtro vacío, 50 por página, ordenadas por fecha descendente — o sea que lo que
   * hay que resolver quedaba mezclado con lo cancelado y lo recibido, y las más viejas (hasta 77
   * días) caían en la página 12. Abrir en la cola que SÍ tiene trabajo es la diferencia entre una
   * bandeja y un archivo histórico.
   */
  fEstado: string = 'pending_approval';
  /** `[PQ.1]` `'sin_documento'` = sólo aprobadas sin folio de Kepler. Lo pone el drill de la casilla. */
  fKepler: 'sin_documento' | null = null;
  /**
   * `[PQ.18]` «Qué pide» en una línea: la compra nombra al proveedor; el traspaso, de qué sucursal
   * sale (por nombre, del mismo catálogo que el filtro). Si el origen no está en el catálogo, se
   * dice que no se sabe, nunca un código.
   */
  quePide(r: RequisitionRow): string {
    if (r.source_type === 'branch') {
      const o = this.almacenes().find((w) => w.id === r.source_warehouse_id);
      return `Traspaso desde ${o?.name || 'origen sin nombre'}`;
    }
    return `Compra a ${r.supplier_name || 'proveedor sin nombre'}`;
  }

  /** `[PQ.18]` Cuántos pedidos de sucursal esperan respuesta. Una consulta de 1 fila; si falla, `null` («·»), nunca 0. */
  contarPendientesSuc(): void {
    this.api.listRequisitions({ de_sucursal: true, estado: 'pending_approval', page: 1, pageSize: 1 })
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (r) => this.pendientesSuc.set(Number(r.total) || 0),
        error: () => this.pendientesSuc.set(null),
      });
  }
  /** `[AB.32]` Rechazar en lote: el diálogo y el motivo. */
  readonly rechazoAbierto = signal(false);
  readonly motivoRechazo = signal('');
  /** `[RQ.9]` Sucursal y buscador: el backend ya los aceptaba, la pantalla nunca los ofreció. */
  fAlmacen: string | null = null;
  fBuscar = '';
  private readonly almacenes = signal<Array<{ id: string; code: string; name: string }>>([]);
  almacenOpts = computed(() => this.almacenes().map((w) => ({ label: `${w.code} · ${w.name}`, value: w.id })));
  resumen = signal<RequisitionResumen[]>([]);
  busy = signal(false);

  // ── `[RQ.8]` La vista por lote ─────────────────────────────────────────────────────────────
  /**
   * Arranca en **lote** porque es la unidad en que se trabaja: un «Armar» genera 8.2 documentos
   * de promedio y 117 en el peor (82 generaciones medidas en prod el 2026-10-06). La lista plana
   * sigue estando a un clic — es la que sirve para buscar UN folio, no para entender un pedido.
   */
  /**
   * `[RQ.11]` Arranca por DOCUMENTO y se pasa a LOTE sola **cuando hay lotes de verdad**.
   * Medido en prod: hoy hay 0 lotes y 619 requisiciones viejas, así que abrir agrupado mostraría
   * 619 «lotes» de un documento sin folio — la misma lista con una columna de más. El agrupado
   * empieza a servir con lo que se arme desde ahora; mientras tanto se DICE, no se simula.
   */
  vista = signal<'lote' | 'documento'>('documento');
  /** Cuántos lotes reales reportó el servidor. 0 = agrupar no aporta todavía. */
  lotesReales = signal(0);
  readonly vistaOpts: SegOption[] = [
    { label: 'Por lote', value: 'lote' },
    { label: 'Por documento', value: 'documento' },
  ];
  lotes = signal<RequisitionBatchRow[]>([]);
  totalLotes = signal(0);
  loadingLotes = signal(false);
  pageLotes = signal(1);
  /** `true` = falta la migración. Se DECLARA en pantalla; no se simula el lote con el reloj. */
  lotesNoDisponible = signal(false);
  /** `[RQ.4]` Lo marcado para el lote. Se limpia en cada recarga: otra consulta, otro universo. */
  sel = signal<Set<string>>(new Set());

  private readonly toast = inject(MessageService);
  /**
   * `[RQ.4]` El gate sale de `PermissionsService` y NO de `AuthService`, a propósito.
   *
   * Los dos saben lo mismo, pero `AuthService` arrastra HttpClient + DataScope + Uso + Injector y
   * llama a `restoreSession()` en su constructor: meterlo acá habría roto el spec de esta pantalla
   * (que monta con `provideRouter` y un solo doble) y, peor, habría hecho que una lista de
   * requisiciones dependa del arranque de la sesión. `PermissionsService` no inyecta nada.
   * El permiso igual lo exige el servidor; esto sólo decide si el botón se puede apretar.
   */
  private readonly perms = inject(PermissionsService);
  canManage = this.perms.isAdmin() || this.perms.has(Permission.COMPRAS_REQUISICIONES_GESTIONAR);
  /**
   * `[RQ.12]` Autorizar (aprobar / rechazar) es una facultad APARTE de gestionar, y no vive en
   * ningún rol: se reparte por persona. Sin esto los botones seguirían encendidos para las 29
   * personas con `GESTIONAR` y el servidor les devolvería 403 — **un botón que se pinta y no
   * sirve es peor que uno ausente**, que es el defecto que `[CG.22]` ya pagó en esta suite.
   */
  canAutorizar = this.perms.isAdmin() || this.perms.has(Permission.COMPRAS_REQUISICIONES_AUTORIZAR);

  estadoOpts = [
    { label: 'Pendiente de aprobar', value: 'pending_approval' },
    { label: 'Aprobada', value: 'approved' },
    { label: 'Ordenada', value: 'ordered' },
    { label: 'Recibida', value: 'received' },
    { label: 'Cancelada', value: 'cancelled' },
  ];

  ngOnInit(): void {
    const qTab = this.route.snapshot.queryParamMap.get('tab') || this.route.snapshot.queryParamMap.get('tipo');
    if (qTab === 'branch' || qTab === 'traspaso' || qTab === 'traspasos') {
      this.tab.set('branch');
    }
    // `[PQ.18]` `?tab=sucursal` y el enlace viejo `?de_sucursal=1` abren la pestaña de pedidos de sucursal.
    if (qTab === 'sucursal' || this.route.snapshot.queryParamMap.get('de_sucursal') === '1') {
      this.tab.set('sucursal');
    }
    // `[PQ.198]` «Lo pedido» enlaza aquí con los traspasos aprobados que no han salido: la lista abre ya filtrada
    // y por documento, con la cinta que dice el filtro y lo quita.
    if (this.route.snapshot.queryParamMap.get('kepler') === 'sin_documento') {
      this.fKepler = 'sin_documento'; this.fEstado = 'approved'; this.vistaDecidida = true;
    }
    this.contarPendientesSuc();
    // `[PQ.14]` «Ver en Requisiciones» desde Pedido llega con el lote en `q`: la bandeja abre ya
    // buscándolo (el buscador acepta folio, proveedor o lote). Un enlace que no aterriza afirma
    // algo que no es.
    const q = this.route.snapshot.queryParamMap.get('q');
    if (q) this.fBuscar = q;
    // `[RQ.9]` El catálogo de sucursales sale del MISMO /filters que usa Pedido. No se traga el
    // error: sin lista, el selector queda mudo y nadie sabe por qué (DESIGN §Ing.UI 6).
    this.api.filters().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (fl) => this.almacenes.set(fl.warehouses ?? []),
      error: () => this.toast.add({ severity: 'warn', summary: 'Sin catálogo de sucursales',
        detail: 'El filtro por sucursal queda vacío; el resto de la bandeja funciona.' }),
    });
    // `[RQ.11]` Se pregunta por los lotes al abrir —aunque la vista arranque por documento—
    // para poder decidir si agrupar aporta. Cuesta 7 ms medidos contra prod.
    this.loadLotes();
    this.reload();
  }
  private vistaDecidida = false;

  onTabChange(newTab: 'supplier' | 'branch' | 'sucursal'): void {
    if (this.tab() === newTab) return;
    this.tab.set(newTab);
    this.router.navigate([], { relativeTo: this.route, queryParams: { tab: newTab }, queryParamsHandling: 'merge' });
    this.reload();
  }

  reload(): void { this.page.set(1); this.pageLotes.set(1); this.load(); if (this.vista() === 'lote') this.loadLotes(); }

  setVista(v: 'lote' | 'documento'): void {
    if (this.vista() === v) return;
    this.vista.set(v);
    if (v === 'lote') this.loadLotes();
  }
  onPageLotes(e: TableLazyLoadEvent): void {
    this.pageLotes.set(Math.floor((e.first || 0) / (e.rows || 25)) + 1);
    this.loadLotes();
  }
  private loadLotes(): void {
    this.loadingLotes.set(true);
    // `[RQ.11]` ⛔ ACÁ IBA `source_type: this.tab()` Y ERA EL DEFECTO.
    // El filtro corta las filas ANTES del GROUP BY, así que un lote de 6 compras + 15 traspasos
    // se publicaba como "6 documentos" en una pestaña y "15" en la otra — nunca 21. Medido
    // contra prod: **65 de 83 lotes (78 %) mezclan los dos tipos**, 632 documentos y $38,992,900;
    // en ésos el lote real tiene 9.7 documentos y la pestaña mostraba 5.0 o 4.7, con $28.7M o
    // $10.3M en vez de $39.0M. Y las dos píldoras "N compras / M traspasos" —que existen justo
    // para distinguir lo comprado de lo traspasado— quedaban con una SIEMPRE en cero.
    // Peor: en la vista por lote las pestañas **ni se dibujan**, o sea que filtraba por un
    // control invisible. El lote es la unidad del «Armar» y abarca los dos tipos: no se filtra.
    this.api.listRequisitionBatches({
      estado: this.fEstado || undefined,
      page: this.pageLotes(), pageSize: 25,
    }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.lotes.set(r.rows ?? []); this.totalLotes.set(r.total ?? 0);
        this.lotesNoDisponible.set(r.disponible === false);
        this.lotesReales.set(r.con_lote ?? 0);
        // La primera vez que HAY lotes, la pantalla se pasa sola a la vista que los muestra.
        // Después respeta lo que el usuario eligió: no se le cambia la vista bajo el mouse.
        if (!this.vistaDecidida && (r.con_lote ?? 0) > 0) { this.vistaDecidida = true; this.vista.set('lote'); }
        else if (!this.vistaDecidida) { this.vistaDecidida = true; }
        this.loadingLotes.set(false); this.error.set(false);
      },
      error: () => { this.loadingLotes.set(false); this.error.set(true); },
    });
  }
  /**
   * Abrir un lote = ver sus documentos. Se cambia a la lista plana filtrada por ese lote, en vez
   * de inventar una tercera pantalla: son las mismas filas con las mismas acciones.
   */
  abrirLote(g: RequisitionBatchRow): void {
    this.vista.set('documento');
    this.loteAbierto.set(g);
    this.page.set(1);
    this.load();
  }
  loteAbierto = signal<RequisitionBatchRow | null>(null);
  cerrarLote(): void { this.loteAbierto.set(null); this.page.set(1); this.load(); }
  /** `mixto` no es un estado: es la DECLARACIÓN de que el lote no está todo en el mismo. */
  loteEstadoLabel(g: RequisitionBatchRow): string {
    return g.estado === 'mixto' ? `mixto · ${g.pendientes} pendiente(s)` : this.estadoLabel(g.estado as RequisitionEstado);
  }
  loteEstadoSev(g: RequisitionBatchRow): Sev {
    return g.estado === 'mixto' ? 'contrast' : this.estadoSev(g.estado as RequisitionEstado);
  }

  private load(): void {
    this.loading.set(true);
    this.api.listRequisitions({
      estado: this.fEstado || undefined,
      kepler: this.fKepler || undefined,   // `[PQ.1]`
      // `[PQ.18]` La pestaña «Pedidos de sucursal» trae compras Y traspasos que pidió una sucursal.
      de_sucursal: this.tab() === 'sucursal' || undefined,
      // `[RQ.11]` Misma razón: los documentos DE UN LOTE son de los dos tipos, y el resumen que
      // alimenta el tablero de arriba tiene que contar el universo entero, no media pestaña.
      source_type: (this.vista() === 'lote' || this.loteAbierto() || this.tab() === 'sucursal') ? undefined : this.tab() as 'supplier' | 'branch',
      warehouse_id: this.fAlmacen || undefined,
      search: this.fBuscar.trim() || undefined,
      // `[RQ.8]` Abrir un lote = la misma lista, acotada a sus documentos.
      batch_id: this.loteAbierto()?.lote || undefined,
      page: this.page(),
      pageSize: 50,
    })
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (r) => {
          this.rows.set(r.rows); this.total.set(r.total); this.resumen.set(r.resumen ?? []);
          this.sel.set(new Set());   // otra consulta: lo marcado ya no aplica
          this.loading.set(false); this.error.set(false);
        },
        error: () => { this.loading.set(false); this.error.set(true); },
      });
  }

  onPage(e: TableLazyLoadEvent): void {
    this.page.set(Math.floor((e.first || 0) / (e.rows || 50)) + 1);
    this.load();
  }

  open(r: RequisitionRow): void { this.router.navigate(['/compras/requisiciones', r.id]); }

  money(v: number | string | null | undefined) { return (Number(v ?? 0) || 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }); }
  estadoLabel(e: RequisitionEstado) { return ({ draft: 'Borrador', pending_approval: 'Pendiente', approved: 'Aprobada', ordered: 'Ordenada', received: 'Recibida', cancelled: 'Cancelada' } as Record<RequisitionEstado, string>)[e]; }
  estadoSev(e: RequisitionEstado): Sev { return ({ draft: 'secondary', pending_approval: 'warn', approved: 'success', ordered: 'info', received: 'success', cancelled: 'danger' } as Record<RequisitionEstado, Sev>)[e]; }
  /**
   * `[PQ.112.4]` V0: «Recibida» sólo si llegó todo. Si a su OC le faltan renglones en Kepler, «Recibida parcial»
   * (anexo R §3j: una decía «Recibida» con 1 de 41 renglones). Lo no medido conserva «Recibida».
   */
  estadoFila(r: RequisitionRow): string {
    return r.estado === 'received' ? rotuloRecibida(r.recepcion_oc) : this.estadoLabel(r.estado);
  }
  /** `[PQ.112.4]` «Faltan 40 de 41 renglones por llegar», o nada. */
  /**
   * `[PQ.112.4]` V0: la casilla «Recibidas» cuenta también las que tienen renglones sin llegar en Kepler, sobre todo
   * el universo (no la página). Sin esto sumaba las parciales como completas junto a filas que dicen «Recibida parcial».
   */
  recibidasParciales(rc: RequisitionResumen): string {
    if (rc.n_parcial == null) return '';
    return (rc.n_parcial ? ` · ${rc.n_parcial} con renglones sin llegar` : '')
      + (rc.n_sin_dato ? ` · ${rc.n_sin_dato} sin dato de lo que llegó` : '');
  }
  faltanDeLaOc(r: RequisitionRow): string | null {
    return r.estado === 'received' ? textoDeRecepcion(r.recepcion_oc) : null;
  }

  // ── `[RQ.2]` Lo que la bandeja no decía ────────────────────────────────────────────────────
  private deResumen(e: RequisitionEstado): RequisitionResumen | undefined {
    return this.resumen().find((x) => x.estado === e);
  }
  /**
   * El tablero de la bandeja. Las dos primeras casillas son la cola REAL de trabajo (pendientes y
   * aprobadas sin OC); las otras dos son el resultado.
   *
   * ⚠️ `format: 'text'` en las que pueden no existir: sin eso el strip toma la rama numérica y
   * `Number('—') || 0` pinta un **0**, que acá se leería "no hay nada pendiente" — justo el cero
   * dibujado que ADR-056 prohíbe.
   */
  /** `[PQ.14]` Fallas reales = errores menos el apagado. Sin el desglose del servidor, los errores tal cual. */
  keplerSalioMal(a: RequisitionResumen): number {
    return Math.max(0, (a.n_kepler_error ?? 0) - (a.n_kepler_apagado ?? 0));
  }
  /** `[PQ.14]` La cinta del apagado: cuántas aprobadas esperan a que KR encienda la escritura. */
  keplerApagadoResumen(): RequisitionResumen | null {
    const a = this.deResumen('approved');
    return a && (a.n_kepler_apagado ?? 0) > 0 ? a : null;
  }
  kpis(): MetricStripItem[] {
    const p = this.deResumen('pending_approval');
    const a = this.deResumen('approved');
    const o = this.deResumen('ordered');
    const rc = this.deResumen('received');
    return [
      { label: 'Esperando aprobación', value: p?.n ?? 0, tone: (p?.n ?? 0) > 0 ? 'warn' : undefined,
        sub: p ? `${this.montoRes(p.monto_ci, p.monto)} · ${p.dias_prom} d de promedio` : 'sin requisiciones' },
      // `[PQ.1]` La casilla deja de contar «aprobadas» y cuenta las que NO tienen documento en
      // Kepler, que es la cola real: aprobar sin que salga al ERP no compra nada. Si el servidor
      // es anterior a PQ.1 y no manda el desglose, se dice «sin medir» — nunca 0 (ADR-056).
      a && a.n_kepler == null
        ? { label: 'Aprobadas sin documento en Kepler', value: '—', format: 'text', sub: `${a.n} aprobada(s) · sin medir: el servidor no reporta el estado en Kepler` }
        : { label: 'Aprobadas sin documento en Kepler', value: a ? a.n - (a.n_kepler ?? 0) : 0,
            tone: a && a.n - (a.n_kepler ?? 0) > 0 ? 'warn' : undefined,
            // `[PQ.14]` «salió mal» ya no incluye el apagado: ése se dice aparte y en la cinta.
            sub: a ? `${this.montoRes(a.monto_sin_kepler_ci, a.monto_sin_kepler ?? 0)} · ${this.keplerSalioMal(a)} salió mal`
              + (a.n_kepler_apagado != null ? ` · ${a.n_kepler_apagado} con Kepler apagado` : '')
              + ` · ${a.n_sin_empujar ?? 0} sin empujar · hasta ${a.dias_max_sin_kepler ?? 0} d` : 'ninguna',
            drill: 'kepler_sin_documento', drillLabel: 'Ver las aprobadas sin documento en Kepler' },
      { label: 'Ordenadas', value: o?.n ?? 0, sub: o ? `${this.montoRes(o.monto_ci, o.monto)}, estimado` : 'ninguna' },
      { label: 'Recibidas', value: rc?.n ?? 0, sub: rc ? `${this.montoRes(rc.monto_ci, rc.monto)}, estimado${this.recibidasParciales(rc)}` : 'ninguna' },
    ];
  }
  /** Las pendientes que pasaron los 30 días — el escalón donde el costo deja de ser el de hoy. */
  atascadas(): { n: number; monto: number; ci: boolean } | null {
    const p = this.deResumen('pending_approval');
    if (!p || !(p.n_mas_30 > 0)) return null;
    // [PQ.162] Como se paga, si el servidor lo midió; si no, el sin IVA, dicho.
    return p.monto_mas_30_ci != null
      ? { n: p.n_mas_30, monto: p.monto_mas_30_ci, ci: true }
      : { n: p.n_mas_30, monto: p.monto_mas_30, ci: false };
  }

  /**
   * `[PQ.162]` Una compra se paga con impuestos (Edgar, 2026-11-27): la lista dice lo que se va a
   * pagar — con el IVA y el IEPS de la ficha de Kepler, compras y traspasos (`[PQ.164]`). Si
   * el servidor no lo midió (anterior, o sin la réplica de Kepler) se publica el sin IVA, DICHO.
   */
  montoRes(ci: number | null | undefined, sin: number): string {
    return ci != null ? `${this.money(ci)} con impuestos` : `${this.money(sin)} sin IVA`;
  }
  montoFila(r: RequisitionRow): string {
    if (r.total_cost_ci == null) return `${this.money(r.total_cost)} sin IVA`;
    return this.money(r.total_cost_ci) + (r.sin_tasa ? ` · ${r.sin_tasa} sin tasa` : '');
  }
  montoLote(g: RequisitionBatchRow): string { return this.montoRes(g.monto_ci, g.monto); }
  verPendientes(): void { this.fEstado = 'pending_approval'; this.reload(); }

  // ── `[PQ.1]` Aprobada ≠ escrita en Kepler ──────────────────────────────────────────────
  /** El drill de la casilla pone el filtro y lo DEJA VISIBLE (la cinta de arriba lo muestra y lo quita). */
  onDrill(llave: string): void {
    if (llave !== 'kepler_sin_documento') return;
    this.fKepler = 'sin_documento'; this.fEstado = 'approved';
    this.vista.set('documento'); this.loteAbierto.set(null);
    this.reload();
  }
  quitarKepler(): void { this.fKepler = null; this.reload(); }

  /** `[AB.32]` Cuántas de las marcadas pidió una sucursal: si hay alguna, el motivo es obligatorio. */
  readonly marcadasDeSucursal = computed<number>(() => {
    const sel = this.sel();
    return this.rows().filter((r) => sel.has(r.id) && r.requested_by_branch).length;
  });

  /**
   * `[PQ.126]` El lote cuyas pendientes se van a rechazar de golpe; `null` = el rechazo es de las
   * marcadas con casilla (AB.32). Trae lo que el diálogo tiene que decir ANTES: cuántas, cuántas
   * pidió una sucursal y cuántas ya tienen folio en Kepler (rechazar aquí no las cancela allá).
   */
  readonly rechazoLote = signal<{ g: RequisitionBatchRow; ids: string[]; folios: Map<string, string>; deSucursal: number; enKepler: number } | null>(null);
  readonly rechazoN = computed<number>(() => this.rechazoLote()?.ids.length ?? this.sel().size);
  /**
   * `[PQ.126]` Rechazar un LOTE exige motivo siempre: la base sólo guarda quién y cuándo si hay
   * motivo (`purchase_req_rechazo_con_motivo_chk`), y medido el 2026-11-17 los 153 rechazos a mano
   * de 30 días quedaron sin ninguno de los dos. Hasta 200 de un clic no se rechazan sin rastro.
   */
  readonly motivoObligatorio = computed<boolean>(() => !!this.rechazoLote() || this.marcadasDeSucursal() > 0);

  abrirRechazo(): void {
    if (!this.sel().size) return;
    this.rechazoLote.set(null);
    this.motivoRechazo.set('');
    this.rechazoAbierto.set(true);
  }

  cerrarRechazo(): void {
    this.rechazoAbierto.set(false);
    this.rechazoLote.set(null);
  }

  confirmarRechazo(): void {
    const motivo = this.motivoRechazo().trim();
    if (this.motivoObligatorio() && !motivo) return;
    const rl = this.rechazoLote();
    this.cerrarRechazo();
    if (rl) { this.aplicarLote(rl.ids, 'reject', motivo, rl.g.batch_folio || undefined, rl.folios); return; }
    this.lote('reject', motivo || null);
  }

  /**
   * `[PQ.126]` Rechazar lo PENDIENTE de un lote desde su fila — el espejo de `aprobarLote`.
   * Se piden al servidor sus pendientes (mismo tope de 200 del bulk) y se abre el diálogo con lo
   * que va a pasar; nada se manda hasta confirmar con motivo. Las ya decididas no se tocan: el
   * servidor sólo rechaza desde `pending_approval`.
   */
  rechazarLote(g: RequisitionBatchRow): void {
    if (!g || g.pendientes <= 0 || this.busy()) return;
    if (g.pendientes > ComprasRequisicionesComponent.TOPE_LOTE) {
      this.toast.add({ severity: 'warn', summary: `El lote tiene ${g.pendientes} pendientes`, life: 10000,
        detail: `El servidor acepta hasta ${ComprasRequisicionesComponent.TOPE_LOTE} por llamada. Abrí el lote y rechazalo por páginas.` });
      return;
    }
    this.busy.set(true);
    this.api.listRequisitions({ batch_id: g.lote, estado: 'pending_approval', pageSize: ComprasRequisicionesComponent.TOPE_LOTE })
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (r) => {
          this.busy.set(false);
          const rows = r.rows || [];
          if (!rows.length) {
            this.toast.add({ severity: 'info', summary: 'Nada que rechazar', detail: 'El lote ya no tiene documentos pendientes.', life: 6000 });
            this.reload();
            return;
          }
          this.loteAConfirmar.set(null);
          this.motivoRechazo.set('');
          this.rechazoLote.set({
            g, ids: rows.map((x) => x.id), folios: new Map(rows.map((x) => [x.id, x.folio])),
            deSucursal: rows.filter((x) => x.requested_by_branch).length,
            enKepler: rows.filter((x) => !!x.kepler_folio).length,
          });
          this.rechazoAbierto.set(true);
        },
        error: (e) => {
          this.busy.set(false);
          this.toast.add({ severity: 'error', summary: 'No se pudo leer el lote', detail: e?.error?.message || 'Intenta de nuevo.' });
        },
      });
  }
  /**
   * Tres etiquetas para tres ausencias que no son la misma (ADR-056): salió · salió mal · nunca
   * se empujó. Si la fila no trae las columnas (servidor viejo) se dice «sin medir», no «sin empujar».
   */
  /**
   * `[PQ.14]` Un apagado sistémico no es una falla de la fila. Medido el 2026-10-26: 172 de 173
   * `kepler_error` en 30 d decían «KEPLER_PUSH_URL sin configurar» / «escritura … apagada» (KR), y
   * 784 aprobadas se leían en rojo como si cada una hubiera fallado (DESIGN.md §10.10).
   */
  keplerApagado(r: RequisitionRow): boolean {
    return !r.kepler_folio && !!r.kepler_error && /apagad|sin configurar/i.test(r.kepler_error);
  }
  keplerLabel(r: RequisitionRow): string {
    if (r.kepler_folio) return `en Kepler ${r.kepler_folio}`;
    if (this.keplerApagado(r)) return 'Kepler apagado';
    if (r.kepler_error) return 'no salió a Kepler';
    if (r.kepler_folio === undefined && r.kepler_error === undefined) return 'Kepler: sin medir';
    return 'sin empujar a Kepler';
  }
  keplerSev(r: RequisitionRow): Sev {
    if (r.kepler_folio) return 'secondary';
    if (this.keplerApagado(r)) return 'secondary';
    if (r.kepler_error) return 'danger';
    if (r.kepler_folio === undefined && r.kepler_error === undefined) return 'secondary';
    return 'warn';
  }
  keplerTitle(r: RequisitionRow): string {
    if (r.kepler_folio) return 'La Suite ya escribió esta requisición en Kepler con ese folio.';
    if (this.keplerApagado(r)) return 'La escritura a Kepler está apagada para esta sucursal (KR). No es una falla de esta requisición: se reintenta cuando se encienda.';
    // [PQ.174] El freno contra el duplicado tiene salida: ligarla a esa OC desde la ficha.
    const freno = docsDelFreno(r.kepler_error);
    if (freno) return `No se envió para no duplicarla: Kepler ya tiene ${freno}. ${salidaDelFreno(r.kepler_error) ?? 'Abre la requisición para ver qué la frena y qué hacer.'}`;
    if (r.kepler_error) return `No se pudo escribir en Kepler: ${r.kepler_error}. Abre la requisición para reintentar.`;
    if (r.kepler_folio === undefined && r.kepler_error === undefined) return 'El servidor no reporta si salió a Kepler.';
    return 'Aprobada, pero todavía no se intentó escribirla en Kepler. Sin documento en el ERP, no compra nada.';
  }

  // ── `[RQ.1]` Vigencia en la fila ───────────────────────────────────────────────────────────
  /** TRES etiquetas, no dos: "sin medir" no es "al día" (ADR-056). */
  vigLabel(r: RequisitionRow): string {
    const v = r.vigencia;
    if (!v || v.vigente == null) return 'sin medir';
    return v.vigente ? 'al día' : `${v.movidos} movido(s)`;
  }
  vigSev(r: RequisitionRow): Sev {
    const v = r.vigencia;
    if (!v || v.vigente == null) return 'secondary';
    // [PQ.175] Un cambio de 5 % o menos se pone al día solo al aprobar: no pide nada a nadie.
    return v.vigente ? 'success' : cambioDelMonto(v) > CAMBIO_QUE_FRENA ? 'warn' : 'secondary';
  }
  /** `[PQ.175]` El mismo aviso que la ficha (`requisicion-vigencia.ts`): sin «recalcula» donde se pone al día sola. */
  vigTitle(r: RequisitionRow): string {
    return avisoVigencia({ ...r, dias: null }, (n) => this.money(n))?.texto ?? 'Sin costo de hoy para comparar.';
  }

  // ── `[RQ.4]` Lote ──────────────────────────────────────────────────────────────────────────
  marcar(id: string, on: boolean): void {
    this.sel.update((s) => { const n = new Set(s); on ? n.add(id) : n.delete(id); return n; });
  }
  marcarTodas(on: boolean): void {
    this.sel.set(on ? new Set(this.rows().map((r) => r.id)) : new Set());
  }
  todasMarcadas(): boolean {
    const rs = this.rows();
    return rs.length > 0 && rs.every((r) => this.sel().has(r.id));
  }
  limpiarMarcas(): void { this.sel.set(new Set()); }
  /**
   * Manda el lote y **dice qué NO pasó, con su motivo**. El caso típico no es un error de sistema
   * sino el freno de `[RQ.3]`: la requisición ya no tiene el costo de hoy. Tragarlo dejaría al
   * usuario creyendo que aprobó 50 cuando aprobó 21.
   */
  lote(accion: 'approve' | 'reject', motivo: string | null = null): void {
    const ids = [...this.sel()];
    if (!ids.length) return;
    this.aplicarLote(ids, accion, motivo);
  }

  /** `[PQ.15]` El lote cuya aprobación completa está pidiendo confirmación (un solo lote a la vez). */
  loteAConfirmar = signal<RequisitionBatchRow | null>(null);
  /** Tope del servidor (`bulkEstado`): más de esto no lo acepta en una llamada. */
  static readonly TOPE_LOTE = 200;

  /**
   * `[PQ.15]` Aprobar un lote COMPLETO de golpe. Se piden al servidor los documentos del lote que
   * siguen `pending_approval` (hasta el tope de 200, que es el mismo que acepta el bulk) y se mandan
   * al mismo endpoint que ya usa «Aprobar» con casillas: cada documento va en su propia
   * transacción y lo que no pasa se dice por folio (RQ.4). ⚠️ Igual que ese camino, el lote NO
   * empuja a Kepler (KR.5): quedan «sin empujar a Kepler», que la bandeja ya sabe mostrar.
   */
  aprobarLote(g: RequisitionBatchRow): void {
    if (!g || g.pendientes <= 0 || this.busy()) return;
    if (g.pendientes > ComprasRequisicionesComponent.TOPE_LOTE) {
      this.toast.add({ severity: 'warn', summary: `El lote tiene ${g.pendientes} pendientes`, life: 10000,
        detail: `El servidor acepta hasta ${ComprasRequisicionesComponent.TOPE_LOTE} por llamada. Abrí el lote y aprobalo por páginas.` });
      return;
    }
    this.busy.set(true);
    this.api.listRequisitions({ batch_id: g.lote, estado: 'pending_approval', pageSize: ComprasRequisicionesComponent.TOPE_LOTE })
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (r) => {
          const ids = (r.rows || []).map((x) => x.id);
          if (!ids.length) {
            this.busy.set(false); this.loteAConfirmar.set(null);
            this.toast.add({ severity: 'info', summary: 'Nada que aprobar', detail: 'El lote ya no tiene documentos pendientes.', life: 6000 });
            this.reload();
            return;
          }
          this.loteAConfirmar.set(null);
          this.aplicarLote(ids, 'approve', null, g.batch_folio || undefined);
        },
        error: (e) => {
          this.busy.set(false);
          this.toast.add({ severity: 'error', summary: 'No se pudo leer el lote', detail: e?.error?.message || 'Intenta de nuevo.' });
        },
      });
  }

  private aplicarLote(ids: string[], accion: 'approve' | 'reject', motivo: string | null, loteFolio?: string, foliosDelLote?: Map<string, string>): void {
    this.busy.set(true);
    this.api.bulkRequisiciones(ids, accion, motivo).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.busy.set(false);
        const verbo = accion === 'approve' ? 'aprobada(s)' : 'rechazada(s)';
        if (r.hechas) this.toast.add({
          severity: 'success', life: accion === 'approve' ? 9000 : 5000,
          summary: `${r.hechas} ${verbo}${loteFolio ? ` del lote ${loteFolio}` : ''}`,
          // `[PQ.15]` Aprobar en masa no escribe en Kepler (KR.5): se dice, no se deja suponer.
          detail: accion === 'approve' ? 'Quedan «sin empujar a Kepler»: el lote no escribe en el ERP; se empuja desde cada requisición cuando la escritura esté encendida.' : undefined,
        });
        if (r.fallas.length) {
          // `[PQ.126]` Desde la vista de lotes las filas a la vista no son los documentos: el folio viene del lote.
          const folios = foliosDelLote ?? new Map(this.rows().map((x) => [x.id, x.folio]));
          const det = r.fallas.slice(0, 3).map((f) => `${folios.get(f.id) || f.id.slice(0, 8)}: ${f.motivo}`).join(' · ');
          this.toast.add({
            severity: 'warn', summary: `${r.fallas.length} no se pudo(ieron)`, life: 15000,
            detail: det + (r.fallas.length > 3 ? ` · y ${r.fallas.length - 3} más` : ''),
          });
        }
        this.reload();
        this.contarPendientesSuc();   // `[PQ.18]` el número de la pestaña sigue a lo que se contestó
      },
      error: (e) => {
        this.busy.set(false);
        this.toast.add({ severity: 'error', summary: 'No se pudo aplicar el lote', detail: e?.error?.message || 'Intenta de nuevo.' });
      },
    });
  }
}
