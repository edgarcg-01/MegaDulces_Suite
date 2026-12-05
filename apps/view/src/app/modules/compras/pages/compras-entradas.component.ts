import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, viewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { forkJoin, of, map } from 'rxjs';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { InputTextModule } from 'primeng/inputtext';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
// `[RE.29]` El filtro de periodo. `p-datepicker` y no un `input type="date"`: el nativo no toma
// el tema (en oscuro sale con el calendario blanco del sistema operativo) — la misma razón por
// la que RE.17.5 cambió el último `select` crudo de esta pantalla.
import { DatePickerModule } from 'primeng/datepicker';
import { TooltipModule } from 'primeng/tooltip';
import { DialogModule } from 'primeng/dialog';
import { ToastModule } from 'primeng/toast';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
// `[RE.24]` Entró con el motivo tipificado de rechazo, que se portó desde la cabina de revisión
// al retirarla. `p-radiobutton` y no un radio crudo: en tema oscuro el del sistema operativo se
// ve fuera del diseño (ya corregido una vez en la cabina).
import { RadioButtonModule } from 'primeng/radiobutton';
import { MessageService, ConfirmationService } from 'primeng/api';
import { MetricStripComponent, MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { ComprasEntradaExpedienteComponent } from './compras-entrada-expediente.component';
import { ComprasCostoAplicadoComponent } from '../components/costo-aplicado.component';
import { ComprasEntradaMismaFacturaComponent } from '../components/entrada-misma-factura.component';
import { ComprasCapturaLoteComponent } from './compras-captura-lote.component';
import { MultiSelectModule } from 'primeng/multiselect';
import { esImagen, prepararArchivos } from '../imagenes-a-pdf';
import { SegmentedComponent } from '../../../shared/components/segmented/segmented.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import type { ReceiptExpediente } from '@megadulces/contracts';
import { warehouseName, esSoloHojaKepler, MENSAJE_SOLO_HOJA_KEPLER } from '@megadulces/contracts';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { EntradasService, EntradaRow, EntradasReport, EntradasQuery, RemisionOcr, ProofFile, EntradaDetail, EntradaLinea, ReceiptDeposit, DuplicateHit, duplicadoAvisa, duplicadoBloquea, duplicadoMensaje, DocPresence, RemisionLine, ReconcileResult, ReconciledLine, type OrdenEntradas, type MotivoDescarte } from '../entradas.service';
import { money, moneyShort, toggleSort, sortIcon, ariaSort, serverSortParams, DATE_PRESET_OPTIONS, datePresetRange, type SortState, type SortDir } from '../../../shared/util';
import { EntityInspectorComponent } from '../../../shared/components/entity-inspector/entity-inspector.component';
import { entityRef } from '../../../shared/components/entity-inspector/entity-ref.service';
import { ComprasService, AdjustmentForEntradaRow, AdjustmentGrupoVista, AdjustmentDeOtraEntrada } from '../compras.service';
import { explainsResumen } from '../explains-resumen';
import { receiptVerdict, cfdiQueCuadra, lineasTotal, plural, depForCuadre, EPS, MOTIVOS_DESCARTE, motivoDescarteLabel, MOTIVOS_RECHAZO } from '../receipt-verdict';
import { ofrecerSelectorSucursal } from '../sucursal-selector';
import { PERIODO_ARRANQUE, periodoEnUrl, periodoInicial } from '../periodo-revision';
import type { DescuentoAlPago } from '@megadulces/contracts/http/application-cost';
import { accionesDeRenglon, candidatosKepler, payloadLigar, type AccionRenglon, type CandidatoKepler } from '../ligar-renglon';
import {
  FuenteRecepcion, REQUIRED_BY_SOURCE, receptionSource, roleOptsFor,
  coveredTypes, checklist, missingGroups, detectedDocs,
} from '../receipt-roles';
import { GoodsReceiptsSocketService } from '../goods-receipts-socket.service';
import { PageTabsComponent } from '../../../shared/components/page-tabs/page-tabs.component';
import { ENTRADAS_CONTROL_TABS } from '../entradas-control-tabs';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { DocViewerComponent, DocViewerFile } from '../../../shared/components/doc-viewer/doc-viewer.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { ContextHelpComponent } from '../../../shared/context-help/context-help.component';
import { branchName } from '../../../core/constants/store-branches';
import { DataScopeService, puedeEscribirEn } from '../../../core/services/data-scope.service';
import { TableDensityComponent } from '../../../shared/components/table-density/table-density.component';
import { TableDensityService } from '../../../shared/components/table-density/table-density.service';

/** [RE.35.5] Los hallazgos que calcula el expediente (filtro con conteo). [RE.63] + dónde está la rebaja. */
const HALLAZGOS_EXP = ['cobrar_nc', 'mal_emitida', 'nc_aplicada', 'nc_solo_cfdi', 'nc_solo_kepler'] as const;
type HallazgoExp = (typeof HALLAZGOS_EXP)[number];

/** Una foto en el set de evidencia de la recepción (lo normal son 3–4). */
interface AttachFile {
  id: number; name: string; dataUri: string; kind: 'image' | 'pdf'; role: string;
  uploaded: ProofFile | null; uploading: boolean; failed: boolean;
  primary: boolean; // la ★ = la que además ENLAZA la entrada (folio/total). Ahora TODAS se leen con OCR.
  sha256?: string;           // hash de contenido (anti-hoja-duplicada)
  ocrLoading?: boolean;      // OCR de ESTA hoja en curso
  ocrDone?: boolean;
  ocrFolio?: string | null;  // OCR por-archivo (cada hoja se lee)
  ocrTotal?: number | null;
  ocrSubtotal?: number | null; // RE.pkt.2 — para que el cuadre use el total/subtotal de la hoja FISCAL
  ocrFecha?: string | null;
  ocrRfc?: string | null;
  ocrDocs?: string[];        // RE (#4) — tipos de documento detectados en la hoja (packet-aware)
  ocrDocsDetail?: DocPresence[]; // RE.pkt.1 — cada doc detectado con página + evidencia (auditable)
  dup?: DuplicateHit | null; // ya subida antes y PROBADO (misma hoja, o folio del mismo proveedor): frena
  /** `[RE.42]` Mismo folio que otra entrada sin poder probar el proveedor: se muestra, NO frena. */
  dupAviso?: string | null;
}

/** [RE.35.5] La puerta de costo por compra arranca en "Por revisar"; el listado de control, en "Sin papel". */
function deRutaDinero(data: { [k: string]: unknown } | undefined): boolean { return data?.['lente'] === 'dinero'; }

/**
 * CC (extensión) — "Comprobantes de Orden de Entrada" (proyecto Compras). Lista las
 * órdenes de entrada de Kepler (documento X-A-40) y le adjunta a cada una la
 * REMISIÓN/FACTURA del proveedor (imagen/PDF): el capturista elige la entrada, sube
 * la remisión, corre OCR (Claude vision), el sistema compara el total OCR vs el valor
 * de la entrada (chip de cuadre) y guarda la evidencia. Validación/rechazo a nivel
 * gestión. No escribe a Kepler.
 */
@Component({
  selector: 'app-compras-entradas',
  standalone: true,
  imports: [CommonModule, FormsModule, TableModule, TagModule, InputTextModule, ButtonModule, SelectModule,
    DatePickerModule,
    DialogModule, ToastModule, ConfirmDialogModule, TooltipModule, RadioButtonModule, SegmentedComponent, MetricStripComponent, ComprasEntradaExpedienteComponent, ComprasCostoAplicadoComponent, ComprasEntradaMismaFacturaComponent, ComprasCapturaLoteComponent, MultiSelectModule,
    LoadStateComponent, EntityInspectorComponent, PageTabsComponent, SidePeekComponent, DocViewerComponent,
    FreshnessPillComponent, ContextHelpComponent, TableDensityComponent, SucursalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [MessageService, ConfirmationService],
  template: `
    <div class="surf-page in">
      <p-toast />
      <p-confirmdialog />
      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <h1>{{ titulo }}</h1>
          <!-- RE.19 — la ventana se dice, no se deduce. La lista arranca en el inicio del
               proceso y lo anterior vive en "Ver rezago"; sin decirlo, una orden de julio que
               no aparece se lee como dato faltante.
               RE.20.1 — la bajada cambia con el lente porque la pregunta cambia. -->
          <p class="surf-page-sub">
            @if (dinero()) {
              Una fila por compra: lo que facturó el proveedor, las notas de crédito y devoluciones
              que Kepler le aplicó y el <strong>neto que realmente pagamos</strong>
              @if (report()) { , <strong>{{ ventanaTexto() }}</strong> }.
              <!-- [RE.64] Decía «la misma cifra agregada por proveedor»: no lo es (allá se suman todas las
                   notas del proveedor, aquí sólo las que Kepler aplicó a cada compra). -->
              Los descuentos de cada proveedor, sumados, están en
              <a routerLink="/compras/costo-neto">Costo por proveedor</a>.
            } @else {
              Las órdenes de entrada de la red
              @if (report()) { <strong>{{ ventanaTexto() }}</strong> }
              , lo más reciente primero. Busca por los <strong>últimos 4 dígitos</strong> del folio,
              o por proveedor / RFC / OC / vale. Para el trabajo diario están las pantallas por
              oficio: <strong>Captura de facturas</strong> y <strong>Revisión de facturas</strong>.
            }
          </p>
        </div>
        <div class="cb-head-actions">
          <app-table-density />
          <app-freshness-pill measures="fetch" [since]="cargadoAt()" [staleAfterSec]="600" />
          <app-context-help topic="compras-entradas" />
        </div>
      </header>

      <app-page-tabs [tabs]="tabs" />

      <!-- [RE.35.4] Barra compacta: sin "Ver" (una sola vista, la completa), periodo con Rango y
           Rezago adentro, sucursal múltiple, Hallazgo (absorbe Ajuste y OC) y Buscar + Subir factura
           como UNA zona para soltar PDF o fotos. -->
      <div class="cb-filters card-premium card-flat">
        <!-- [RE.35.5] Bandeja: Estado + Cuadre en uno. Las tres primeras son documentos ESPERANDO
             DECISIÓN separados por el veredicto del expediente; el resto, los estados de siempre. -->
        <div class="cb-field"><label>Bandeja</label>
          <app-segmented [options]="bandejaOpts()" [value]="bandejaSel()" (valueChange)="setBandeja($event)" ariaLabel="Bandeja de trabajo" /></div>
        <div class="cb-field"><label>Periodo</label>
          <div class="cb-periodo">
            <p-select [options]="periodoOpts" [ngModel]="periodoSel()" (onChange)="onPeriodo($event.value)"
                      optionLabel="label" optionValue="value" placeholder="Desde el arranque" [showClear]="true"
                      appendTo="body" ariaLabel="Periodo" />
            @if (mostrarRango()) {
              <p-datepicker [ngModel]="dateFrom()" (onSelect)="onDate('from', $event)" (onClear)="onDate('from', null)"
                            dateFormat="yy-mm-dd" [showIcon]="true" [showClear]="true" [maxDate]="dateTo()"
                            appendTo="body" placeholder="Desde" styleClass="cb-dp" ariaLabel="Desde" />
              <p-datepicker [ngModel]="dateTo()" (onSelect)="onDate('to', $event)" (onClear)="onDate('to', null)"
                            dateFormat="yy-mm-dd" [showIcon]="true" [showClear]="true" [minDate]="dateFrom()"
                            appendTo="body" placeholder="Hasta" styleClass="cb-dp" ariaLabel="Hasta" />
            }
          </div></div>
        @if (variasSucursales()) {
          <div class="cb-field"><label>Sucursal</label>
            <p-multiselect [options]="sucursalOpts()" [ngModel]="sucursalesSel()" (onChange)="setSucursales($event.value)"
                           optionLabel="label" optionValue="value" placeholder="Todas" [maxSelectedLabels]="1"
                           [selectedItemsLabel]="'{0} sucursales'" appendTo="body" ariaLabel="Sucursal" /></div>
        }
        <div class="cb-field"><label>Hallazgo</label>
          <p-select [options]="hallazgoOptsTodas()" [ngModel]="hallazgoSel()" (onChange)="setHallazgo($event.value)"
                    optionLabel="label" optionValue="value" appendTo="body" ariaLabel="Hallazgo: qué hacer y con quién" /></div>
        <div class="cb-field cb-grow cb-dropzone" [class.drag]="draggingBarra()"
             (dragover)="onDragOverBarra($event)" (dragleave)="onDragLeaveBarra($event)" (drop)="soltarEnBarra($event)">
          <label>Buscar</label>
          <div class="cb-dropzone-row">
            <!-- [RE.75] Enter busca desde la página 1: antes, parado en la 2, un término nuevo daba vacío. -->
            <input pInputText [(ngModel)]="search" (keyup.enter)="buscarAhora()" (blur)="queue()"
                   placeholder="Últimos 4 del folio, proveedor, RFC u OC · o arrastra aquí la factura" />
            <button pButton type="button" class="cb-upload-big" (click)="openAttachPhotoFirst()"
                    title="Sube la factura (PDF o fotos): la IA la lee y busca su entrada">
              <span class="p-button-icon pi pi-plus" aria-hidden="true"></span>
              <span class="cb-upload-txt"><b>Subir factura</b><small>o arrástrala aquí · PDF o fotos</small></span>
            </button>
            <!-- [RE.35.7] Varias recepciones a la vez (como pagos a proveedores). Soltar 2 o más PDF aquí abre lo mismo (fotos solas = una factura). -->
            @if (canManage()) {
              <button pButton type="button" severity="secondary" outlined class="cb-upload-varias" (click)="abrirCapturaLote()"
                      title="Varias facturas recibidas a la vez (PDF o fotos, una recepción por archivo): la IA identifica cada una y tú confirmas">
                <span class="p-button-icon pi pi-copy" aria-hidden="true"></span>
                <span class="cb-upload-txt"><b>Varias</b><small>una por archivo</small></span>
              </button>
            }
          </div>
          @if (draggingBarra()) { <span class="cb-dropzone-hint">Suelta aquí la factura · PDF o fotos</span> }
        </div>
        <!-- RE.28.4 — el lote vuelve. Aparece sólo con "Por validar" + "Cuadra": el filtro ES la
             selección, y con esos dos puestos lo que hay en pantalla es exactamente lo que el
             server va a aceptar. Sin el segundo filtro prometería N y entregaría 3. -->
        <!-- [RE.83] Recordarle a la sucursal lo que se le devolvió. Sólo en Devueltas y para quien devuelve. -->
        @if (puedeAvisar()) {
          <div class="cb-field"><label>&nbsp;</label>
            <button pButton type="button" severity="secondary" outlined [loading]="avisando()" [disabled]="avisando()"
                    (click)="avisarSucursales()" [title]="'Avisa a quien puede subir facturas en ' + avisoDestinoTexto()">
              <span class="p-button-icon p-button-icon-left pi pi-bell" aria-hidden="true"></span>
              <span class="p-button-label">Avisar a {{ avisoDestinoTexto() }}</span>
            </button></div>
        }
        @if (puedeLote()) {
          <div class="cb-field"><label>&nbsp;</label>
            <button pButton type="button" severity="success" (click)="abrirLote()"
                    [title]="'Aprobar las ' + loteObjetivo().length + ' que cuadran, de una'">
              <span class="p-button-icon p-button-icon-left pi pi-check-circle" aria-hidden="true"></span>
              <!-- [RE.75] El lote es de la página cargada: con más páginas, se dice. -->
              <span class="p-button-label">Aprobar {{ loteObjetivo().length }}{{ hayOtrasPaginas() ? ' de esta página' : '' }}</span>
            </button></div>
        }
        @if (newCount() > 0) {
          <div class="cb-field cb-field-pill"><label>&nbsp;</label>
            <button pButton type="button" class="cb-newpill" (click)="applyNew()" [title]="newCount() + ' orden(es) de entrada nueva(s) en el ERP'"><span class="p-button-icon p-button-icon-left pi pi-arrow-down" aria-hidden="true"></span><span class="p-button-label">{{ newCount() }} nueva(s) — actualizar</span></button></div>
        }
      </div>

      @if (report(); as r) { <app-metric-strip [items]="kpiItems(r)" ariaLabel="Resumen" /> }

      <!-- Frescura por fuente: la lista mezcla Kepler (al segundo) con Wincaja (copia de los .mdb).
           Sin esto, "esta sucursal no recibió nada" y "su feed dejó de traer datos" se ven igual. -->
      @if (frescura().length) {
        <div class="fresh-bar" role="status">
          <span class="fresh-lbl">Datos al día</span>
          @if (!algunaAtrasada()) {
            <span class="fresh-chip" [title]="frescuraTitulo()">{{ frescura().length }} fuentes al día</span>
          } @else {
          @for (f of frescura(); track f.source_branch) {
            <span class="fresh-chip" [class.late]="f.atrasada"
                  [title]="f.origen === 'kepler' ? 'Kepler — réplica continua' : 'Wincaja — copia periódica del .mdb'">
              <b>{{ etiquetaFuente(f.source_branch) }}</b>
              {{ f.dias === 0 ? 'hoy' : f.dias === 1 ? 'ayer' : 'hace ' + f.dias + ' d' }}
              @if (f.atrasada) { <i class="pi pi-exclamation-triangle"></i> }
            </span>
          }
          }
          @if (algunaAtrasada()) {
            <span class="fresh-note">Su cadencia normal es menor: revisa el feed de esa fuente.</span>
          }
        </div>
      }

      @if (error()) {
        <app-load-state [error]="error()" (retry)="load()"></app-load-state>
      } @else {
      <!-- [RE.97] .dt-scope en la tarjeta y no sólo en la tabla: la barra de orden y la tira de totales de abajo
           también se muestran u ocultan con la misma consulta de contenedor que apila la lista. -->
      <div class="card-premium card-flat dt-scope">
        <!-- [RE.97] En el teléfono el encabezado desaparece (su rótulo viaja en cada celda), y con él los botones que
             ordenan. Esta barra los repite con los mismos métodos; en la rejilla no se ve: el orden vive en el encabezado. -->
        <div class="cb-orden-movil" role="group" aria-label="Ordenar la lista">
          <span class="cb-orden-movil-lbl">Ordenar</span>
          <button type="button" class="surf-sort" (click)="ordenarPor('fecha', 'desc')" [attr.aria-pressed]="sort().field === 'fecha'">
            Fecha <i [class]="sortIcon(sort(), 'fecha')" aria-hidden="true"></i>
          </button>
          <button type="button" class="surf-sort" (click)="ordenarPor('proveedor', 'asc')" [attr.aria-pressed]="sort().field === 'proveedor'">
            Proveedor <i [class]="sortIcon(sort(), 'proveedor')" aria-hidden="true"></i>
          </button>
          <button type="button" class="surf-sort" (click)="ordenarPor('monto', 'desc')" [attr.aria-pressed]="sort().field === 'monto'">
            {{ dinero() ? 'Factura' : 'Monto' }} <i [class]="sortIcon(sort(), 'monto')" aria-hidden="true"></i>
          </button>
        </div>
        <!-- [RE.90] rowTrackBy por entrada: una recarga ya no rehace las filas ni tira el foco. -->
        <!-- [RE.97] class, no styleClass (lo mismo que RE.52 en el detalle): p-table de PrimeNG 22 no tiene esa entrada y
             la dejaba como atributo muerto; ni .cb-table (cifras a la derecha, monoespaciadas) ni ninguna otra se
             aplicaba en esta lista. Se activan sólo .cb-table y .dt-stack. surf-table, surf-table--sticky y
             p-datatable-sm (RE.17.5) quedan fuera A PROPÓSITO: nunca se aplicaron, sus hermanas las pasan por el mismo
             styleClass muerto, y prenderlas aquí cambiaría densidad y hover de esta lista sola. -->
        <!-- [RE.97] La altura va como variable: apilada, la caja de 62vh se suelta (--cb-lista-alto: none) y la página
             es el único desplazamiento; un scroll dentro del scroll escondía renglones (RE.52). En la rejilla, 62vh. -->
        <p-table [value]="rows()" [rowTrackBy]="porFila" class="cb-table cb-lista dt-stack"
                 [class.surf-table--compact]="density.dense()"
                 [rowHover]="true" [scrollable]="true" scrollHeight="var(--cb-lista-alto, 62vh)" [loading]="loading()">
          <!-- RE.20.2 — encabezados ordenables. Sólo Fecha, Proveedor y Monto: son las tres que
               contestan una pregunta de trabajo. Entrada y OC son identificadores (para eso está
               el buscador), y Remisión/Acciones son estado y controles, no datos que ordenen. -->
          <ng-template #header>
            <tr>
              <th style="width:6rem" [attr.aria-sort]="ariaSort(sort(), 'fecha')">
                <button type="button" class="surf-sort" (click)="ordenarPor('fecha', 'desc')" aria-label="Ordenar por fecha">
                  Fecha <i [class]="sortIcon(sort(), 'fecha')" aria-hidden="true"></i>
                </button>
              </th>
              <th style="width:7rem">Entrada</th>
              <th [attr.aria-sort]="ariaSort(sort(), 'proveedor')">
                <button type="button" class="surf-sort" (click)="ordenarPor('proveedor', 'asc')" aria-label="Ordenar por proveedor">
                  Proveedor <i [class]="sortIcon(sort(), 'proveedor')" aria-hidden="true"></i>
                </button>
              </th>
              <th style="width:7rem">OC</th>
              <!-- RE.20.1 — en el lente del dinero la columna del importe se llama FACTURA: es
                   el mismo número, pero acá la pregunta es contable y "monto" no dice de qué
                   lado está. Y aparecen las dos que explican el neto. -->
              <th class="ta-r" style="width:9rem" [attr.aria-sort]="ariaSort(sort(), 'monto')">
                <button type="button" class="surf-sort" (click)="ordenarPor('monto', 'desc')"
                        [attr.aria-label]="dinero() ? 'Ordenar por factura' : 'Ordenar por monto'">
                  {{ dinero() ? 'Factura' : 'Monto' }} <i [class]="sortIcon(sort(), 'monto')" aria-hidden="true"></i>
                </button>
              </th>
              @if (dinero()) {
                <th class="ta-r" style="width:8.5rem">Ajuste</th>
                <th class="ta-r" style="width:9.5rem">Neto</th>
              }
              <th style="width:11rem">Remisión</th>
              <th style="width:12rem">Expediente</th>
              <th style="width:12rem">Acciones</th>
            </tr>
          </ng-template>
          <ng-template #body let-c>
            <!-- RE.22.2 — la fila se despliega: hasta ahora, para saber QUÉ traía una recepción
                 había que abrir el expediente completo en un diálogo y cerrarlo. Auditar varias
                 seguidas era abrir y cerrar. El clic en la fila (no en sus controles) muestra los
                 renglones ahí mismo; el folio sigue abriendo el expediente. -->
            <!-- [RE.97] Apilada (teléfono), cada celda baja con su rótulo (data-label = el encabezado de su columna) y el
                 proveedor sube al tope como identidad (.dt-id). role="cell" porque el rol implícito de la celda se pierde
                 cuando deja de mostrarse como tabla. Las celdas con varias piezas van envueltas en UN elemento: la celda
                 apilada es flex, y sin envoltura cada pieza se repartía como columna aparte. En la rejilla no cambia nada. -->
            <tr class="cb-fila" [class.cb-row-open]="filaAbierta() === claveFila(c)" (click)="filaClick(c, $event)">
              <td data-label="Fecha" role="cell"><span>
                {{ c.receipt_date | date:'dd/MM/yy' }}
                @if (c.fecha_futura) {
                  <i class="pi pi-exclamation-triangle fecha-mala"
                     title="Fecha capturada adelante de hoy en el ERP"></i>
                }
              </span></td>
              <td data-label="Entrada" role="cell"><div><button type="button" class="cb-caret" (click)="toggleFila(c)"
                          [attr.aria-expanded]="filaAbierta() === claveFila(c)"
                          [attr.aria-label]="'Ver los renglones de la entrada ' + c.folio">
                    <i class="pi" [ngClass]="filaAbierta() === claveFila(c) ? 'pi-chevron-down' : 'pi-chevron-right'" aria-hidden="true"></i>
                  </button><button type="button" class="cb-foliolink" (click)="openDetail(c)" title="Ver el expediente completo (remisión + historial)">{{ c.folio }}</button>
                <!-- [RE.75] El folio solo no identifica la entrada: cada sucursal lleva su consecutivo (RE.70). -->
                <div class="cb-sub">{{ branchName(c.sucursal) }}</div>
                <!--
                  RE.26.1 — los DOS folios: arriba el de la entrada en Kepler, abajo el que trae
                  impreso nuestra hoja dentro del paquete. Se muestran siempre que se haya leído,
                  coincidan o no: quien audita necesita ver contra qué se comparó, no sólo el
                  veredicto. Cuando difieren es evidencia pegada a otra entrada — medido, pasa.
                -->
                @if (c.folio_interno) {
                  <em class="cb-folint" [attr.data-ok]="c.folio_interno_ok"
                      [title]="c.folio_interno_ok === false
                        ? 'La hoja interna del paquete dice ' + c.folio_interno + ', no ' + c.folio + ' — puede ser evidencia de otra orden'
                        : 'La hoja interna del paquete trae el mismo folio que la entrada'">
                    <i class="pi" [ngClass]="c.folio_interno_ok === false ? 'pi-exclamation-triangle' : 'pi-check'" aria-hidden="true"></i>
                    hoja: {{ c.folio_interno }}
                  </em>
                }
                <!-- RE.14 — la misma recepción capturada dos veces. Se muestra el otro folio acá
                     porque esta pantalla es donde alguien llega con "tengo este número": el par
                     tiene que ser visible sin abrir el detalle. -->
                @if (c.gemela_folio) {
                  <em class="cb-gem" [title]="'Oficinas capturó la misma recepción como 00/' + c.gemela_folio + (c.gemela_monto != null ? ' por ' + money(c.gemela_monto) : '')">
                    <i class="pi pi-link" aria-hidden="true"></i> 00/{{ c.gemela_folio }}
                  </em>
                }
              </div></td>
              <td class="dt-id" role="cell"><div>
                @if (c.proveedor_code) {
                  <button type="button" class="cb-reflink" (click)="inspect.set(refProv(c.proveedor_code))"
                          [attr.aria-label]="'Ver ficha de ' + (c.proveedor_nombre || c.proveedor_code)">{{ c.proveedor_nombre || c.proveedor_code }}</button>
                } @else { {{ c.proveedor_nombre || '—' }} }
                <div class="cb-sub">{{ c.proveedor_rfc || c.proveedor_code }}</div>
                <!--
                  [DM.19] La plaza, SOLO cuando no es la de la fila. Pintarla en las 2,267
                  entradas que sí son del CEDIS sería ruido en la columna que más se lee; lo que
                  hay que ver es lo que NO le toca. "Sin declarar" va en gris y con su palabra,
                  porque es un vacío de datos y no un problema del proveedor.
                -->
                @if (plazaChip(c); as pz) {
                  <div class="cb-plaza" [attr.data-pz]="pz.tono" [pTooltip]="pz.tip" tooltipPosition="top">
                    <i class="pi" [ngClass]="pz.icon" aria-hidden="true"></i> {{ pz.texto }}
                  </div>
                }
              </div></td>
              <td class="mono muted" data-label="OC" role="cell">
                @if (c.oc_folio) {
                  <button type="button" class="cb-reflink mono" (click)="inspect.set(refOc(c.sucursal, c.oc_folio))"
                          [attr.aria-label]="'Abrir la orden de compra ' + c.oc_folio">{{ c.oc_folio }}</button>
                } @else { — }
              </td>
              <td class="ta-r strong dt-num" [attr.data-label]="dinero() ? 'Factura' : 'Monto'" role="cell">{{ money(c.monto) }}</td>
              @if (dinero()) {
                <!-- El ajuste NO es de suyo un problema: 3 de cada 4 son beneficio negociado
                     (descuento, pronto pago, apoyo de marca). Por eso el ámbar es sólo para el
                     operativo —faltante, mal estado, no solicitado—, que sí es algo que salió
                     mal. Pintar de rojo un apoyo de marca es entrenar a ignorar el color. -->
                <td class="ta-r cb-ajuste dt-num" [class.is-op]="(c.ajuste_operativo || 0) !== 0" data-label="Ajuste" role="cell">
                  @if (c.n_ajuste) {
                    <span [pTooltip]="ajusteTip(c)" tooltipPosition="left">−{{ money(c.ajuste) }}</span>
                  } @else { <span class="muted">—</span> }
                </td>
                <td class="ta-r strong dt-num" data-label="Neto" role="cell">{{ money(c.neto) }}</td>
              }
              <td class="cb-comp-cell" data-label="Remisión" role="cell" (click)="openDetail(c)" [title]="c.deposits > 0 ? 'Ver remisión adjunta + detalle por línea' : 'Ver detalle por línea'">
                @if (c.deposits > 0) {
                  <div class="cb-comp">
                    <p-tag [value]="depLabel(c.deposit_status)" [severity]="depSev(c.deposit_status)" />
                    <!--
                      RE.25 — el cuadre del DOCUMENTO. Reemplaza al ícono anterior, que miraba
                      SÓLO el importe y por eso ponía la palomita en facturas del proveedor
                      equivocado con el monto correcto — que es justo donde se paga de más.
                      El motivo va en el tooltip: el chip dice qué, el texto dice por qué.
                    -->
                    <span class="cb-cuadre" [attr.data-cuadre]="cuadreFila(c)"
                          [pTooltip]="cuadreMotivoFila(c)" tooltipPosition="left">
                      <i class="pi" [ngClass]="cuadreIcon(cuadreFila(c))" aria-hidden="true"></i>
                      <span class="cb-cuadre-txt">{{ cuadreLabel(cuadreFila(c)) }}</span>
                    </span>
                    <i class="pi pi-eye cb-eye" aria-hidden="true"></i>
                  </div>
                } @else if (verDescartadas()) {
                  <!-- RE.20.3 — en la vista de descartadas la columna dice POR QUÉ salió del
                       proceso. Sin el motivo a la vista, "descartada" es una fila que
                       desapareció y nadie puede auditar la decisión. -->
                  <span class="cb-descartada" [pTooltip]="descarteTip(c)" tooltipPosition="top">
                    <i class="pi pi-ban" aria-hidden="true"></i> {{ motivoDescarteLabel(c.descarte_motivo) || 'Descartada' }}
                  </span>
                } @else if (c.interna) {
                  <!-- [RE.87] Nadie la tiene que subir: el proveedor es la propia empresa. -->
                  <span class="muted cb-comp-empty" [pTooltip]="'El proveedor es la propia empresa: es un movimiento interno (alta de códigos de promoción, kit o mercancía que regresa de una promoción) y no lleva factura de proveedor.'" tooltipPosition="top"><i class="pi pi-building" aria-hidden="true"></i> Interna · no lleva factura</span>
                } @else if (c.factura_compartida) {
                  <!-- [RE.86] Sin papel propio a propósito: se ligó (con motivo) a la factura de otra entrada. -->
                  <span class="muted cb-comp-empty"><i class="pi pi-link" aria-hidden="true"></i> Factura compartida</span>
                } @else { <span class="muted cb-comp-empty"><i class="pi pi-paperclip" aria-hidden="true"></i> Sin remisión</span> }
              </td>
              <!-- [RE.35.5] El veredicto del expediente (el mismo cálculo que el panel lateral). -->
              <td class="cb-exp-cell" data-label="Expediente" role="cell"><div>
                @if (c.expediente; as x) {
                  <span class="cb-cubo" [attr.data-cubo]="x.cubo" [pTooltip]="x.motivo || ''" tooltipPosition="left">{{ cuboTexto(x.cubo) }}</span>
                  @for (h of x.hallazgos; track h) { <span class="cb-hal" [attr.data-h]="h">{{ hallazgoTexto(h) }}</span> }
                } @else if (c.deposit_status === 'validado') {
                  <span class="muted cb-comp-empty">Ya validada</span>
                } @else if (c.deposit_status === 'rechazado') {
                  <span class="muted cb-comp-empty">Devuelta</span>
                } @else { <span class="muted cb-comp-empty">—</span> }
              </div></td>
              <!-- [RE.97] Sin rótulo: apilada, la fila de botones va al final, a la derecha y a 44 px al dedo (.dt-actions). -->
              <td class="dt-actions" role="cell">
                @if (verDescartadas()) {
                  @if (puedeDecidirEn(c.sucursal)) {
                    <button pButton type="button" size="small" text severity="secondary"
                            [loading]="descartando() === clave(c)" [disabled]="!!descartando()"
                            (click)="reactivar(c)" title="Vuelve al proceso: apareció la factura">
                      <span class="p-button-icon p-button-icon-left pi pi-replay" aria-hidden="true"></span><span class="p-button-label">Reactivar</span>
                    </button>
                  }
                } @else {
                  <button pButton type="button" size="small" text (click)="openAttach(c)" [title]="c.deposits > 0 ? 'Agregar otra remisión' : 'Adjuntar remisión'"><span class="p-button-icon p-button-icon-left pi pi-paperclip" aria-hidden="true"></span><span class="p-button-label">{{ c.deposits > 0 ? 'Otra' : 'Adjuntar' }}</span></button>
                  <!--
                    RE.26 — el apartado de VALIDACIÓN. Antes eran dos íconos sueltos entre los
                    demás botones y la palomita ejecutaba SIN preguntar (sólo el rechazo abría
                    diálogo), aunque las dos decisiones pesan lo mismo: una da por bueno un
                    documento de dinero. Ahora van juntas, separadas del resto, y las dos
                    confirman.

                    Y el estado se DICE, no se deduce de qué botón falta: "Validada" / "Devuelta"
                    con su ícono. Antes, que la palomita no estuviera era la única señal de que
                    ya estaba validada — una ausencia no es un mensaje.
                  -->
                  @if (c.deposit_id && canValidate()) {
                    <span class="cb-valida" [attr.data-estado]="c.deposit_status">
                      @if (c.deposit_status === 'validado') {
                        <span class="cb-valida-hecho"><i class="pi pi-check-circle" aria-hidden="true"></i> Validada</span>
                      } @else if (c.deposit_status === 'rechazado') {
                        <span class="cb-valida-hecho"><i class="pi pi-times-circle" aria-hidden="true"></i> Devuelta</span>
                      }
                      @if (c.deposit_status !== 'validado' && puedeDecidirEn(c.sucursal)) {
                        <button pButton type="button" size="small" text severity="success"
                                [loading]="actingId() === c.deposit_id" [disabled]="!!actingId()"
                                (click)="confirmarValidar(c)"
                                [attr.aria-label]="'Dar por buena la remisión de la entrada ' + c.folio" title="Dar por buena">
                          <span class="p-button-icon pi pi-check" aria-hidden="true"></span>
                        </button>
                      }
                      @if (c.deposit_status !== 'rechazado' && puedeDecidirEn(c.sucursal)) {
                        <button pButton type="button" size="small" text severity="danger" (click)="openReject(c)"
                                [attr.aria-label]="'Devolver la remisión de la entrada ' + c.folio" title="Devolver">
                          <span class="p-button-icon pi pi-times" aria-hidden="true"></span>
                        </button>
                      }
                    </span>
                  }
                  <!-- RE.20.3 — sólo sin evidencia: si la factura ya está subida la respuesta es
                       validarla o devolverla. El server lo vuelve a comprobar. -->
                  @if (!c.deposits && puedeDecidirEn(c.sucursal)) {
                    <button pButton type="button" size="small" text severity="secondary"
                            (click)="openDescartar(c)" title="Nunca va a tener factura (traspaso, $0, cancelada)">
                      <span class="p-button-icon pi pi-ban" aria-hidden="true"></span>
                    </button>
                  }
                }
              </td>
            </tr>
            @if (filaAbierta() === claveFila(c)) {
              <tr class="cb-exp">
                <td [attr.colspan]="dinero() ? 10 : 8">
                  @if (filaLoading()) {
                    <p class="cb-exp-nota"><i class="pi pi-spin pi-spinner"></i> Abriendo el movimiento…</p>
                  } @else if (filaError()) {
                    <p class="cb-exp-nota">No se pudo abrir el movimiento. <button type="button" class="cb-exp-retry" (click)="reintentarFila(c)">Reintentar</button></p>
                  } @else if (filaDetalle(); as fd) {
                    @if (fd.lineas.length) {
                      <!-- surf-table--plain es la BASE compartida para tablas crudas: existe
                           justamente para que cada pantalla no reinvente th/padding/tamaño.
                           comm-num ya trae mono + tabular-nums y, de paso, evita que la regla
                           descendente .cb-table td.ta-r se filtre acá adentro. -->
                      <div class="cb-exp-scroll">
                        <table class="surf-table surf-table--plain is-dense">
                          <thead><tr><th>SKU</th><th>Producto</th><th class="comm-num">Cant.</th><th>Unidad</th><th class="comm-num">Costo</th><th class="comm-num">Importe</th></tr></thead>
                          <tbody>
                            <!-- [RE.97] Esta tabla vive DENTRO de la lista .dt-stack y las reglas de dense-table.css son
                                 de descendiente: apilada la lista, también se apila ésta. Por eso lleva sus rótulos. -->
                            @for (l of fd.lineas; track l.linea) {
                              <tr>
                                <td class="mono" data-label="SKU" role="cell">{{ l.sku || '—' }}</td>
                                <td class="dt-id" role="cell">{{ l.nombre || '—' }}</td>
                                <td class="comm-num dt-num" data-label="Cantidad" role="cell">{{ l.cantidad }}</td>
                                <td data-label="Unidad" role="cell">{{ l.unidad || '—' }}</td>
                                <td class="comm-num dt-num" data-label="Costo" role="cell">{{ money(l.costo_unitario) }}</td>
                                <td class="comm-num dt-num" data-label="Importe" role="cell">{{ money(l.importe) }}</td>
                              </tr>
                            }
                          </tbody>
                          <tfoot>
                            <tr>
                              <!-- lineasMeta explica de una vez por qué Σ renglones ≠ total del
                                   documento: son el SUBTOTAL y c16 va con impuestos. No se afirma
                                   "es el IVA" salvo que el número lo confirme — en dulcería hay IEPS. -->
                              <td colspan="5">{{ filaLineasMeta(fd) }}</td>
                              <td class="comm-num">{{ money(lineasTotal(fd.lineas)) }}</td>
                            </tr>
                          </tfoot>
                        </table>
                        <!-- [RE.97] Apilada, el pie de la tabla no se muestra (dense-table.css): la misma explicación y su suma
                             bajan aquí, debajo de los renglones. En la rejilla esta línea no se ve; la dice el pie. -->
                        <p class="cb-exp-pie">{{ filaLineasMeta(fd) }} · Σ <strong>{{ money(lineasTotal(fd.lineas)) }}</strong></p>
                      </div>
                    } @else {
                      <!-- Wincaja (sucursales 30/32/50) manda la recepción SIN renglones: es
                           header-only en el origen, no un fallo de carga. Decirlo evita que
                           alguien lo reporte como bug. -->
                      <p class="cb-exp-nota">Esta recepción no trae renglones en el ERP. Se capturó sólo con el total.</p>
                    }
                  }
                </td>
              </tr>
            }
          </ng-template>
          <!-- RE.20.1 — los totales del lente son de TODO lo filtrado, no de la página: la
               pregunta "¿cuánto pagamos?" no se contesta con las 100 filas de enfrente. Por eso
               los manda el server y no se suman acá. -->
          @if (dinero() && report()?.totales; as t) {
            <ng-template #footer>
              <tr class="cb-tot">
                <td colspan="4">Todo lo filtrado · <strong>{{ report()?.total }}</strong> compras</td>
                <td class="ta-r">{{ money(t.factura) }}</td>
                <td class="ta-r cb-ajuste">{{ t.ajuste ? '−' + money(t.ajuste) : '—' }}</td>
                <td class="ta-r strong">{{ money(t.neto) }}</td>
                <td colspan="3"></td>
              </tr>
            </ng-template>
          }
          <!-- [RE.91] Con un periodo puesto (en Revisión, 7 días por defecto) «sin entradas» se dice con su
               ventana y el arranque queda a un clic: buscar un folio de octubre no puede contestar «no existe». -->
          <ng-template #emptymessage><tr><td [attr.colspan]="dinero() ? 10 : 8" class="cb-empty">
            @if (rango()) {
              Sin entradas {{ ventanaTexto() }} para el filtro.
              <button type="button" class="cb-reflink" (click)="onPeriodo('arranque')">Buscar desde el arranque</button>
            } @else { Sin entradas para el filtro. }
          </td></tr></ng-template>
        </p-table>

        <!-- [RE.97] Apilada, el pie de totales de la tabla no se muestra (dense-table.css): los mismos totales de TODO
             lo filtrado van en esta tira, con su rótulo cada uno. En la rejilla no se ve; los dice el pie. -->
        @if (dinero() && report()?.totales; as t) {
          <div class="cb-tot-movil" role="group" aria-label="Totales de todo lo filtrado">
            <p class="cb-tot-movil-t">Todo lo filtrado · <strong>{{ report()?.total }}</strong> compras</p>
            <dl>
              <div><dt>Factura</dt><dd>{{ money(t.factura) }}</dd></div>
              <div><dt>Ajuste</dt><dd class="cb-ajuste">{{ t.ajuste ? '−' + money(t.ajuste) : '—' }}</dd></div>
              <div><dt>Neto</dt><dd class="strong">{{ money(t.neto) }}</dd></div>
            </dl>
          </div>
        }

        <!-- RE.17.5 — paginación de servidor. El p-table paginaba las 150 filas que ya tenía en
             memoria mientras el server mandaba 300 y el KPI contaba miles: el corte era mudo
             y no había forma de llegar a la fila 301. Regla de datos densos 7: lo auditable se
             pagina, y se dice cuánto hay. -->
        @if (report(); as r) {
          <div class="cb-pager">
            <!-- RE.20.2 — el orden, dicho. Se leía en el segmentado del filtro; ahora que vive
                 en el encabezado hace falta escribirlo en algún lado, y el contador es la misma
                 frase: "qué estás viendo y en qué orden". -->
            <span>{{ desde() }}–{{ hasta() }} de <strong>{{ r.total }}</strong><em class="cb-orden">{{ ordenTexto() }}</em></span>
            <button pButton type="button" class="p-button-sm p-button-text" [disabled]="page() === 1 || loading()" (click)="irPagina(page() - 1)">
              <span class="p-button-icon pi pi-angle-left" aria-hidden="true"></span><span class="p-button-label">Anterior</span>
            </button>
            <button pButton type="button" class="p-button-sm p-button-text" [disabled]="hasta() >= r.total || loading()" (click)="irPagina(page() + 1)">
              <span class="p-button-label">Siguiente</span><span class="p-button-icon pi pi-angle-right" aria-hidden="true"></span>
            </button>
          </div>
        }
      </div>
      }
    </div>

    <!-- Diálogo: adjuntar remisión + OCR -->
    <p-dialog [visible]="showAttach()" (visibleChange)="onAttachVisible($event)" [modal]="true" [style]="{ width: '40rem' }" [draggable]="false" [header]="photoFirst() ? 'Adjuntar comprobantes (PDF)' : 'Adjuntar comprobantes de la entrada'">
      <div class="cb-form">
        @if (photoFirst() && attachStep() === 1) {
          <!-- PASO 1 — identificar la entrada por los últimos 4 dígitos del folio (OE opcional) -->
          <div class="cb-step-head"><span class="cb-step-n">1</span><span>Identifica la orden de entrada por los <strong>últimos 4 dígitos</strong> de su folio (búscala abajo). En el paso 2 subes la <strong>factura</strong>.</span></div>
          @if (!ordenFile() && !attachTarget()) {
            <div class="cb-drop cb-drop-opt" [class.drag]="dragging()"
                 (dragover)="onDragOver($event)" (dragleave)="onDragLeave($event)" (drop)="onDrop($event)">
              <i class="pi pi-file-pdf cb-drop-ico" aria-hidden="true"></i>
              <div class="cb-drop-main"><span class="cb-opt-tag">opcional</span> Arrastra el <strong>PDF de la orden de entrada</strong> para enlazarla sola</div>
              <div class="cb-drop-or">o</div>
              <label class="cb-pickbtn"><i class="pi pi-upload"></i> Elegir PDF
                <input type="file" accept="application/pdf,image/*" (change)="onFiles($event)" hidden />
              </label>
              <div class="cb-drop-hint">Si prefieres, mejor identifícala por el folio abajo — es más rápido.</div>
            </div>
          }
          @if (ordenFile(); as f) {
            <div class="cb-files">
              <div class="cb-file-card primary" [class.dup]="!!f.dup">
                <div class="cb-file-thumb">
                  @if (f.kind === 'image') { <img [src]="f.uploaded?.url || f.dataUri" [alt]="f.name" /> }
                  @else { <i class="pi pi-file-pdf" aria-hidden="true"></i> }
                </div>
                <div class="cb-file-body">
                  <div class="cb-file-name" [title]="f.name">{{ f.name }}</div>
                  <div class="cb-file-controls">
                    <span class="cb-role-fixed"><i class="pi pi-star-fill" aria-hidden="true"></i> Aplica Orden Entrada</span>
                    @if (f.uploading) { <span class="cb-file-stat" title="Almacenando…"><i class="pi pi-spin pi-spinner"></i></span> }
                    @else if (f.uploaded) { <span class="cb-file-stat ok" title="Almacenada — ya no vive en el teléfono"><i class="pi pi-check-circle"></i></span> }
                    @else if (f.failed) { <button type="button" class="cb-file-retry" (click)="retryUpload(f)" title="Reintentar subida"><i class="pi pi-refresh"></i></button> }
                  </div>
                  @if (f.dup) { <div class="cb-file-dup"><i class="pi pi-ban" aria-hidden="true"></i> {{ dupText(f) }}</div> }
                  @else if (f.dupAviso) { <div class="cb-file-dup is-aviso" role="status"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ f.dupAviso }}</div> }
                </div>
                <button type="button" class="cb-file-x" (click)="removeFile(f)" [attr.aria-label]="'Quitar ' + f.name"><i class="pi pi-times" aria-hidden="true"></i></button>
              </div>
            </div>
            <div class="cb-ocr-actions">
              @if (ocrLoading()) {
                <span class="cb-proc"><i class="pi pi-spin pi-spinner"></i> Leyendo la orden…</span>
              } @else if (ocrRun()) {
                @if (ocrForm.ocr_status === 'sin_key') { <span class="cb-hint">OCR no disponible — enlazá la entrada abajo.</span> }
                @else if (ocrForm.ocr_status === 'ilegible') { <span class="cb-hint">No se pudo leer — enlazá la entrada abajo.</span> }
                <button pButton type="button" size="small" text (click)="runOcr()" title="Volver a leer la orden"><span class="p-button-icon p-button-icon-left pi pi-refresh" aria-hidden="true"></span><span class="p-button-label">Releer</span></button>
              }
            </div>
          }
          @if (attachTarget(); as t) {
            <div class="cb-cobro cb-cobro-ok">
              <div><span class="cb-lbl">Entrada enlazada</span><strong class="mono">{{ t.sucursal }}/{{ t.folio }}</strong></div>
              <div><span class="cb-lbl">Proveedor</span><strong>{{ t.proveedor_nombre || t.proveedor_code }}</strong></div>
              <div class="ta-r"><span class="cb-lbl">Valor</span><strong class="cb-monto">{{ money(t.monto) }}</strong></div>
              <button pButton type="button" size="small" text (click)="unlinkEntrada()" title="Cambiar la entrada enlazada"><span class="p-button-icon p-button-icon-left pi pi-pencil" aria-hidden="true"></span><span class="p-button-label">Cambiar</span></button>
            </div>
          } @else {
            <div class="cb-link">
              @if (matching()) {
                <span class="cb-proc"><i class="pi pi-spin pi-spinner" aria-hidden="true"></i> Buscando la entrada…</span>
              } @else if (matchCandidates() === null) {
                <p class="cb-link-hint"><i class="pi pi-search" aria-hidden="true"></i> Escribí los <strong>últimos 4 dígitos</strong> del folio de la orden de entrada (o proveedor):</p>
                <div class="cb-link-search">
                  <input pInputText [(ngModel)]="manualSearch" placeholder="Últimos 4 del folio (ej. 0397), o proveedor…" (keyup.enter)="runManualSearch()" aria-label="Buscar entrada" />
                  <button pButton type="button" size="small" (click)="runManualSearch()" ariaLabel="Buscar entrada"><span class="p-button-icon pi pi-search" aria-hidden="true"></span></button>
                </div>
              } @else {
                <div class="cb-link-head">
                  @if (matchCandidates()!.length) { {{ matchCandidates()!.length }} entrada(s) posible(s) — elegí la correcta: }
                  @else { No la reconocí automáticamente — buscala por folio o proveedor: }
                </div>
                <div class="cb-link-search">
                  <input pInputText [(ngModel)]="manualSearch" placeholder="Últimos 4 del folio (ej. 0397), o proveedor…" (keyup.enter)="runManualSearch()" aria-label="Buscar entrada" />
                  <button pButton type="button" size="small" (click)="runManualSearch()" ariaLabel="Buscar entrada"><span class="p-button-icon pi pi-search" aria-hidden="true"></span></button>
                </div>
                @for (e of matchCandidates()!; track e.sucursal + '/' + e.folio) {
                  <button type="button" class="cb-link-cand" (click)="pickEntrada(e)">
                    <span class="mono">{{ e.sucursal }}/{{ e.folio }}</span>
                    <span class="cb-link-prov">{{ e.proveedor_nombre || e.proveedor_code || '—' }}</span>
                    <span class="cb-link-monto">{{ money(e.monto) }}</span>
                    @if (e.deposits > 0) { <span class="cb-link-has" title="Ya tiene comprobante">ya tiene</span> }
                  </button>
                }
              }
            </div>
          }
        } @else {
          <!-- PASO 2 — entrada enlazada + demás documentos (remisión/factura, vale, ticket) -->
          @if (attachTarget(); as t) {
            <div class="cb-cobro">
              <div><span class="cb-lbl">Entrada</span><strong class="mono">{{ t.sucursal }}/{{ t.folio }}</strong></div>
              <div><span class="cb-lbl">Proveedor</span><strong>{{ t.proveedor_nombre || t.proveedor_code }}</strong></div>
              <div class="ta-r"><span class="cb-lbl">Valor de la entrada</span><strong class="cb-monto">{{ money(t.monto) }}</strong></div>
            </div>
          }
          <div class="cb-step-head">@if (photoFirst()) { <span class="cb-step-n">2</span> }<span>Subí la <strong>factura del proveedor</strong> — es lo único obligatorio; la comparo contra el total de Kepler. Puedes agregar la orden de entrada u otra evidencia (opcional).</span></div>
          @if (!attachFiles().length) {
            <div class="cb-drop" [class.drag]="dragging()"
                 (dragover)="onDragOver($event)" (dragleave)="onDragLeave($event)" (drop)="onDrop($event)">
              <i class="pi pi-file-pdf cb-drop-ico" aria-hidden="true"></i>
              <div class="cb-drop-main">Arrastrá aquí la <strong>factura del proveedor</strong> (PDF o fotos)</div>
              <div class="cb-drop-or">o</div>
              <label class="cb-pickbtn"><i class="pi pi-upload"></i> Elegir PDF
                <input type="file" accept="application/pdf,image/*" (change)="onFiles($event)" hidden multiple />
              </label>
            </div>
          }
          @if (attachFiles().length) {
            <div class="cb-files">
              @for (f of attachFiles(); track f.id) {
                <div class="cb-file-card" [class.primary]="f.primary" [class.dup]="!!f.dup">
                  <div class="cb-file-thumb">
                    @if (f.kind === 'image') { <img [src]="f.uploaded?.url || f.dataUri" [alt]="f.name" /> }
                    @else { <i class="pi pi-file-pdf" aria-hidden="true"></i> }
                  </div>
                  <div class="cb-file-body">
                    <div class="cb-file-name" [title]="f.name">{{ f.name }}</div>
                    <div class="cb-file-controls">
                      <!-- RE.17.5 — p-select y no un select crudo (checklist 3): era el único
                           control de esta pantalla fuera del sistema, y el nativo no toma el
                           tema (en oscuro salía con la lista blanca del sistema operativo). -->
                      <p-select class="cb-role" [options]="roleOpts()" [ngModel]="f.role"
                                (ngModelChange)="setRole(f, $event)" optionLabel="label" optionValue="value"
                                appendTo="body" styleClass="cb-role-sel" [ariaLabel]="'Tipo de ' + f.name" />
                      <button type="button" class="cb-star" [class.on]="f.primary" (click)="setPrimary(f)" [title]="f.primary ? 'Enlaza la entrada' : 'Usar esta para enlazar'"><i class="pi" [ngClass]="f.primary ? 'pi-star-fill' : 'pi-star'" aria-hidden="true"></i></button>
                      @if (f.ocrLoading) { <span class="cb-file-stat" title="Leyendo con OCR…"><i class="pi pi-spin pi-spinner"></i></span> }
                      @else if (f.ocrFolio && !f.dup) { <span class="cb-file-folio" title="Folio leído por OCR">#{{ f.ocrFolio }}</span> }
                      @if (f.uploading) { <span class="cb-file-stat" title="Almacenando…"><i class="pi pi-spin pi-spinner"></i></span> }
                      @else if (f.uploaded) { <span class="cb-file-stat ok" title="Almacenada — ya no vive en el teléfono"><i class="pi pi-check-circle"></i></span> }
                      @else if (f.failed) { <button type="button" class="cb-file-retry" (click)="retryUpload(f)" title="Reintentar subida"><i class="pi pi-refresh"></i></button> }
                    </div>
                    @if (f.dup) { <div class="cb-file-dup"><i class="pi pi-ban" aria-hidden="true"></i> {{ dupText(f) }}</div> }
                  @else if (f.dupAviso) { <div class="cb-file-dup is-aviso" role="status"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ f.dupAviso }}</div> }
                  </div>
                  <button type="button" class="cb-file-x" (click)="removeFile(f)" [attr.aria-label]="'Quitar ' + f.name"><i class="pi pi-times" aria-hidden="true"></i></button>
                </div>
              }
              <div class="cb-addmore" [class.drag]="dragging()"
                   (dragover)="onDragOver($event)" (dragleave)="onDragLeave($event)" (drop)="onDrop($event)">
                <label class="cb-pickbtn"><i class="pi pi-upload"></i> Elegir más PDF
                  <input type="file" accept="application/pdf,image/*" (change)="onFiles($event)" hidden multiple />
                </label>
                <span class="cb-addmore-drop"><i class="pi pi-arrow-down" aria-hidden="true"></i> o arrastrá aquí</span>
                <span class="cb-addmore-n">{{ attachFiles().length }} adjunta(s)</span>
              </div>
            </div>

            <div class="cb-ocr-actions">
              @if (ocrLoading()) {
                <span class="cb-proc"><i class="pi pi-spin pi-spinner"></i> Leyendo la orden…</span>
              } @else if (ocrRun()) {
                @if (matchState() === true) { <p-tag value="La remisión cuadra con la entrada" severity="success" /> }
                @else if (matchState() === false) { <p-tag [value]="'Difiere ' + money(diff())" severity="danger" /> }
              }
            </div>

            <!-- Lo que leyó Claude Vision de la factura del proveedor es EVIDENCIA, no un
                 formulario: de estos números salen el cuadre contra Kepler y el descuadre
                 que se persiste. Editables, cualquiera podía teclear el importe de Kepler y
                 dejar la entrada "cuadrada" sin que la factura lo dijera. ¿Leyó mal? Releer,
                 mejor foto, o que se rechace — no escribirle encima. -->
            <div class="cb-fields-head">Lo que leyó Claude Vision
              <em class="cb-auto">de la factura del proveedor · es la evidencia, no se edita</em></div>
            <dl class="cb-read">
              <div><dt>Total</dt><dd class="cb-num">{{ ocrForm.total != null ? money(ocrForm.total) : '—' }}</dd></div>
              <div><dt>Subtotal</dt><dd class="cb-num">{{ ocrForm.subtotal != null ? money(ocrForm.subtotal) : '—' }}</dd></div>
              <div><dt>IVA</dt><dd class="cb-num">{{ ocrForm.iva != null ? money(ocrForm.iva) : '—' }}</dd></div>
              <div><dt>Folio</dt><dd class="cb-num">{{ ocrForm.folio || '—' }}</dd></div>
              <div><dt>Fecha</dt><dd class="cb-num">{{ ocrForm.fecha || '—' }}</dd></div>
              <div><dt>RFC</dt><dd class="cb-num">{{ ocrForm.rfc || '—' }}</dd></div>
              <div class="cb-read-wide"><dt>Proveedor (emisor)</dt><dd>{{ ocrForm.proveedor || '—' }}</dd></div>
            </dl>
            <!-- Salida honesta cuando leyó mal: no hay dónde escribir el número correcto, y
                 la entrada se identifica aparte (abajo), que es identidad y no importe. -->
            <p class="cb-read-out">Si algo quedó mal leído: <button type="button" class="cb-linkbtn" (click)="runOcr()">releer</button>, subí una foto mejor, o guardá así y que se resuelva al validar.</p>
          }
          @if (dupFiles().length) { <div class="cb-dup"><i class="pi pi-ban" aria-hidden="true"></i> {{ dupFiles().length }} hoja(s) duplicada(s) (misma imagen o folio ya subido) — quitala(s) para guardar.</div> }
          @if (attachFiles().length) {
            <div class="cb-checklist">
              <div class="cb-checklist-head">
                <span>Documentos requeridos · <strong>{{ srcKind() === 'kepler' ? 'Kepler (CEDIS)' : 'Wincaja (sucursal)' }}</strong></span>
                @if (!missingGroups().length) { <span class="cb-chk-ok"><i class="pi pi-check-circle" aria-hidden="true"></i> Completo</span> }
                @else { <span class="cb-chk-miss">{{ missingGroups().length }} faltante(s)</span> }
              </div>
              <ul class="cb-chk-list">
                @for (c of checklist(); track c.label) {
                  <li [class.ok]="c.ok" [class.opt]="c.optional"><i class="pi" [ngClass]="c.ok ? 'pi-check-circle' : (c.optional ? 'pi-minus-circle' : 'pi-circle')" aria-hidden="true"></i>
                    <span class="cb-chk-lbl">{{ c.label }}</span>
                    @if (c.optional && !c.ok) { <span class="cb-chk-opt">opcional</span> }
                    @if (c.ok && c.via === 'auto') {
                      <span class="cb-chk-via" title="Detectado por el lector">detectado{{ c.page ? ' · pág. ' + c.page : '' }}</span>
                      @if (c.evidence) { <span class="cb-chk-ev" [title]="c.evidence">{{ c.evidence }}</span> }
                    } @else if (c.ok && c.via === 'manual') {
                      <span class="cb-chk-via cb-chk-via-manual" title="Asignado a mano">manual</span>
                    }
                  </li>
                }
              </ul>
              @if (detectedDocs().length) {
                <div class="cb-detected">
                  <span class="cb-detected-h"><i class="pi pi-file-check" aria-hidden="true"></i> Detectado en el archivo</span>
                  <ul>
                    @for (d of detectedDocs(); track d.type + '|' + d.page) {
                      <li><strong>{{ d.label }}</strong>@if (d.page) { <span class="cb-detected-pg">pág. {{ d.page }}</span> }@if (d.evidence) { <span class="cb-detected-ev">{{ d.evidence }}</span> }</li>
                    }
                  </ul>
                </div>
              }
              <p class="cb-chk-hint">Los tipos se detectan leyendo cada hoja — si subiste todo en un solo PDF, cuenta igual (mostramos la página y la prueba de cada uno).</p>
            </div>
          }
        }
        @if (attachError()) { <div class="cb-err">{{ attachError() }}</div> }
      </div>
      <ng-template #footer>
        @if (photoFirst() && attachStep() === 1) {
          <button pButton type="button" text (click)="closeAttach()"><span class="p-button-label">Cancelar</span></button>
          <button pButton type="button" [disabled]="!attachTarget()" (click)="continuar()"><span class="p-button-label">Continuar</span><span class="p-button-icon p-button-icon-right pi pi-arrow-right" aria-hidden="true"></span></button>
        } @else {
          @if (photoFirst()) {
            <button pButton type="button" text (click)="backToStep1()"><span class="p-button-icon p-button-icon-left pi pi-arrow-left" aria-hidden="true"></span><span class="p-button-label">Atrás</span></button>
          } @else {
            <button pButton type="button" text (click)="closeAttach()"><span class="p-button-label">Cancelar</span></button>
          }
          <button pButton type="button" [loading]="saving()" [disabled]="!attachFiles().length || uploadingAny() || ocrBusy() || dupFiles().length > 0 || !attachTarget() || missingGroups().length > 0" (click)="saveAttach()"><span class="p-button-icon p-button-icon-left pi pi-check" aria-hidden="true"></span><span class="p-button-label">Guardar {{ attachFiles().length > 1 ? attachFiles().length + ' fotos' : 'comprobante' }}</span></button>
        }
      </ng-template>
    </p-dialog>

    <!--
      Diálogo: rechazo.

      RE.24 — el motivo pasó de TEXTO LIBRE a tipificado, portado de la cabina de revisión al
      retirarla. El catálogo existe para poder medir: su propio docstring dice "sin esto el
      motivo es texto libre y no se puede medir", y esta pantalla era la que lo mandaba suelto
      — o sea que retirar la cabina sin traerlo dejaba motivo_codigo en NULL para siempre.
      El detalle sigue siendo libre, y obligatorio sólo en "Otro".
    -->
    <p-dialog [visible]="showReject()" (visibleChange)="onRejectVisible($event)" [modal]="true" [style]="{ width: '28rem' }" [draggable]="false" header="Rechazar remisión">
      <div class="cb-form">
        <p class="muted">Entrada <strong>{{ rejectTarget()?.folio }}</strong> · {{ rejectTarget()?.proveedor_nombre }}</p>
        <div class="cb-rej-motivos" role="radiogroup" aria-label="Motivo del rechazo">
          @for (m of MOTIVOS_RECHAZO; track m.code) {
            <label class="cb-rej-m" [class.is-sel]="rejectCodigo() === m.code" [attr.for]="'rej-' + m.code">
              <p-radiobutton name="motivoRechazo" [value]="m.code" [ngModel]="rejectCodigo()"
                             (ngModelChange)="rejectCodigo.set($event)" [inputId]="'rej-' + m.code" />
              <span>{{ m.label }}</span>
            </label>
          }
        </div>
        <label class="cb-f"><span>Detalle {{ rejectCodigo() === 'otro' ? '*' : '(opcional)' }}</span>
          <textarea pInputText [(ngModel)]="rejectMotivo" rows="2" placeholder="Ej. la hoja 2 salió cortada"></textarea></label>
        @if (rejectError()) { <p class="cb-err">{{ rejectError() }}</p> }
      </div>
      <ng-template #footer>
        <button pButton type="button" text (click)="closeReject()"><span class="p-button-label">Cancelar</span></button>
        <button pButton type="button" severity="danger" [loading]="saving()" [disabled]="!rejectCodigo()" (click)="doReject()"><span class="p-button-icon p-button-icon-left pi pi-times" aria-hidden="true"></span><span class="p-button-label">Rechazar</span></button>
      </ng-template>
    </p-dialog>

    <!--
      RE.28.4 — Aprobar en lote. Portado de la cabina retirada, que ya lo tenía bien resuelto:
      se muestra QUÉ se va a aprobar antes de aprobarlo, y el resultado vuelve POR EXPEDIENTE.
      Un toast que dice "12 de 15" no sirve para saber cuáles tres se quedaron ni por qué —y el
      server omite por motivos distintos: descuadre, la subiste vos, otro ya decidió.
    -->
    <!-- [RE.35.7] Captura por lote: el papel con su sello y firma se archiva; la IA identifica su entrada. -->
    <p-dialog [visible]="showCapturaLote()" (visibleChange)="onCapturaLoteVisible($event)" [modal]="true" [draggable]="false"
              [style]="{ width: '72rem', maxWidth: '96vw' }" header="Archivar varias facturas recibidas">
      <app-compras-captura-lote [entrantes]="archivosLote()" (guardados)="load()" (verPorRevisar)="verPorRevisarLote()" />
    </p-dialog>

    <p-dialog [visible]="showLote()" (visibleChange)="onLoteVisible($event)" [modal]="true"
              [draggable]="false" [style]="{ width: '34rem', maxWidth: '96vw' }"
              [header]="loteResultado().length ? 'Resultado del lote' : 'Aprobar las que cuadran'">
      @if (loteResultado(); as res) {
        @if (res.length) {
          <ul class="cb-lote-res">
            @for (r of res; track r.id) {
              <li [class.bad]="!r.ok">
                <i class="pi" [ngClass]="r.ok ? 'pi-check-circle' : 'pi-times-circle'" aria-hidden="true"></i>
                <span class="mono">{{ etiquetaLote(r.id) }}</span>
                <em>{{ r.ok ? 'aprobada' : r.motivo }}</em>
              </li>
            }
          </ul>
        } @else {
          <div class="cb-form">
            <p>
              Se van a aprobar <strong>{{ loteObjetivo().length }}</strong> remisiones por
              <strong>{{ money(loteMonto()) }}</strong>, cuyo importe y proveedor concuerdan con Kepler.
            </p>
            <p class="muted">
              El servidor revisa cada una otra vez: las que no cuadren, las que subiste vos o las
              que ya decidió alguien más se quedan en la cola, y te dice cuáles.
            </p>
            <ul class="cb-lote-res">
              @for (c of loteObjetivo(); track c.deposit_id) {
                <li>
                  <span class="mono">{{ branchName(c.sucursal) }} · {{ c.folio }}</span>
                  <em>{{ c.proveedor_nombre }}</em>
                  <b>{{ money(c.monto) }}</b>
                </li>
              }
            </ul>
          </div>
        }
      }
      <ng-template #footer>
        @if (loteResultado().length) {
          <button pButton type="button" (click)="cerrarLote()"><span class="p-button-label">Entendido</span></button>
        } @else {
          <button pButton type="button" text (click)="cerrarLote()"><span class="p-button-label">Cancelar</span></button>
          <button pButton type="button" severity="success" [loading]="bulking()"
                  [disabled]="!loteObjetivo().length || bulking()" (click)="aprobarLote()">
            <span class="p-button-icon p-button-icon-left pi pi-check" aria-hidden="true"></span>
            <span class="p-button-label">Aprobar {{ loteObjetivo().length }}</span>
          </button>
        }
      </ng-template>
    </p-dialog>

    <!--
      RE.20.3 — Descartar. Le faltaba al proceso la salida para lo que NUNCA va a tener factura:
      hasta acá el único camino era "Devuelta", que rebota a la sucursal pidiéndole que suba algo
      que no existe. La entrada se queda Sin factura para siempre e infla el atraso de esa
      sucursal. El motivo es obligatorio y tipificado porque el descarte RESTA del denominador de
      cobertura: sin motivo medible, descartar es el camino corto al 100%.
    -->
    <p-dialog [visible]="showDescartar()" (visibleChange)="showDescartar.set($event)" [modal]="true"
              [style]="{ width: '30rem' }" [draggable]="false" header="Sacar del proceso">
      @if (descartarFila(); as c) {
        <div class="cb-form">
          <p class="muted">
            Entrada <strong>{{ c.folio }}</strong> · {{ c.proveedor_nombre || c.proveedor_code }} · {{ money(c.monto) }}
          </p>
          <p class="cb-desc-lead">
            Esta entrada deja de pedir factura y <strong>sale del atraso</strong> de {{ suc(c.sucursal) }}.
            Se sigue contando aparte, en el tablero de Control.
          </p>
          <div class="cb-desc-motivos" role="radiogroup" aria-label="Motivo del descarte">
            @for (m of MOTIVOS_DESCARTE; track m.code) {
              <label class="cb-desc-m" [class.is-sel]="descarteMotivo() === m.code">
                <input type="radio" name="motivoDescarte" [value]="m.code"
                       [checked]="descarteMotivo() === m.code" (change)="descarteMotivo.set(m.code)" />
                <span><b>{{ m.label }}</b><em>{{ m.pista }}</em></span>
              </label>
            }
          </div>
          <label class="cb-f"><span>Nota {{ descarteMotivo() === 'otro' ? '*' : '(opcional)' }}</span>
            <textarea pInputText [ngModel]="descarteNota()" (ngModelChange)="descarteNota.set($event)" rows="2"
                      placeholder="Qué pasó con esta entrada"></textarea></label>
        </div>
        <ng-template #footer>
          <button pButton type="button" text (click)="showDescartar.set(false)"><span class="p-button-label">Cancelar</span></button>
          <button pButton type="button" severity="secondary" [loading]="!!descartando()" (click)="confirmarDescarte()">
            <span class="p-button-icon p-button-icon-left pi pi-ban" aria-hidden="true"></span><span class="p-button-label">Descartar</span>
          </button>
        </ng-template>
      }
    </p-dialog>

    <!-- Diálogo: detalle por línea (auditoría) + comparación documento vs OCR (RE.8) -->
    <!--
      RE.17.5 — el expediente sale del modal. Era un p-dialog de 72rem maximizable con la
      auditoría renglón por renglón adentro, y encima abría un CUARTO diálogo para ver la hoja:
      DESIGN §O.1 prohíbe leer un documento financiero extenso en un overlay superpuesto. Ahora
      es el organismo canónico de detalle (SidePeek, regla #8 de datos densos) — la lista se
      sigue viendo detrás, que es lo que permite ir de una orden a la siguiente.
    -->
    <!-- [RE.52] 1400px (el panel se recorta solo a la ventana): con la decisión dentro del panel la
         lista de atrás ya no hace falta verla, y la factura necesita su columna para leerse al lado
         de la conclusión. A 1060 la rejilla de dos columnas dejaba ~500px para cada lado. -->
    <!-- [PQ.157] «Aplicación», no «Orden de entrada»: el folio es el de la aplicación X-A-20 (y Kepler usa el mismo
         número para otra orden de entrada de otro proveedor, AUD-UI.3). El folio de su orden lo dice «Costo contra la OC». -->
    <app-side-peek [(open)]="showDetail" [width]="1400" title="Aplicación" [sucio]="costoSucio()"
                   textoDescartar="Se pierde la decisión de costo que escribiste y no guardaste."
                   [subtitle]="detailSubtitulo()">
      @if (detailLoading()) {
        <!-- Esqueleto con la FORMA del contenido (veredicto + 3 cifras + ficha + renglones):
             sin salto de layout al llegar los datos. Regla de datos densos: skeleton de
             filas, no spinner de bloque. -->
        <div class="cb-detail-skel" aria-busy="true" aria-label="Cargando detalle">
          <span class="cb-sk cb-sk-verdict"></span>
          <span class="cb-sk cb-sk-tri"></span>
          <span class="cb-sk cb-sk-head"></span>
          @for (i of [1,2,3,4,5,6]; track i) { <span class="cb-sk cb-sk-row"></span> }
        </div>
      } @else if (detailData(); as d) {
        <!-- [RE.52] El CONTENEDOR es esta envoltura, no .cb-review: una regla @container consulta a
             su ancestro, y con container-type puesto en la misma rejilla la regla de dos columnas
             no se aplicaba nunca (medido: una columna de 1004px y la factura a 2,454px de alto). -->
        <div class="cb-peek">
        <div class="cb-review"><div class="cb-review-main">

        <!-- Q.1 answer-first: la pregunta de esta pantalla es si el papel del proveedor
             cuadra con lo que Kepler registró. Va primero y en llano; la ficha y el grid
             de renglones son la evidencia, y van después. -->
        @if (cuadre(d); as q) {
          <!-- [RE.52] UNA conclusión: el cuadre del dinero y lo que el expediente encontró. Antes
               eran dos cajas que se contradecían («El total cuadra» en verde arriba de «Revisar» en
               ámbar), y la persona tenía que decidir cuál mandaba. -->
          @if (veredicto(q); as v) {
            <div class="cb-verdict" [class]="'cb-verdict is-' + v.tone" role="status">
              <i class="pi" [ngClass]="v.icon" aria-hidden="true"></i>
              <div class="cb-verdict-txt">
                <p class="cb-verdict-t">{{ v.titulo }}</p>
                @if (v.motivos.length) {
                  <ul class="cb-verdict-mot">@for (m of v.motivos; track m) { <li>{{ m }}</li> }</ul>
                }
                <p class="cb-verdict-s">{{ v.lectura }}</p>
              </div>
            </div>
          }

          <!-- Las tres cifras comparables, juntas y alineadas a la misma columna.
               Vivían en tres bloques distintos del diálogo, que es exactamente lo que
               impedía compararlas de un vistazo. -->
          <!-- [RE.60] Dos cifras, no tres: la suma de los renglones explica cómo se compone la de
               Kepler; como tercera columna competía con las dos que se comparan. -->
          <dl class="cb-tri">
            <div class="cb-tri-c">
              <dt>Kepler</dt>
              <dd>{{ money(q.kepler) }}</dd>
              <p>{{ money(q.lineas) }} en {{ q.lineasMeta }}</p>
            </div>
            <div class="cb-tri-c" [class.is-off]="q.tone === 'bad'" [class.is-desmentido]="q.ocrDesmentido">
              <dt>Documento (OCR)</dt>
              <dd>{{ q.ocr != null ? money(q.ocr) : '—' }}</dd>
              <p>{{ q.ocrMeta }}</p>
            </div>
          </dl>
        }

        <!-- [RE.60] Una línea, no un bloque de cuatro rótulos: sucursal, folio y proveedor ya los dice el
             encabezado del panel. Quedan las ligas a sus fichas. -->
        <p class="cb-ficha">
          <span>{{ d.entrada.receipt_date | date:'dd/MM/yy' }}</span>
          <span>OC @if (d.entrada.oc_folio) {
              <button type="button" class="cb-reflink mono" (click)="inspect.set(refOc(d.entrada.sucursal, d.entrada.oc_folio))"
                      title="Abrir la orden de compra: lo pedido, sus vales y qué tanto se surtió">{{ d.entrada.oc_folio }}</button>
            } @else { — }</span>
          <span>Vale @if (d.entrada.vale_folio) {
              <button type="button" class="cb-reflink mono" (click)="inspect.set(refVale(d.entrada.sucursal, d.entrada.vale_folio))"
                      title="Abrir el vale de entrada y su orden de compra">{{ d.entrada.vale_folio }}</button>
            } @else { — }</span>
          <button type="button" class="cb-reflink" (click)="inspect.set(refEnt(d.entrada.sucursal, d.entrada.folio))"
                  title="Ficha completa: renglones, ajustes, pagos candidatos y copia CEDIS">Ficha de la entrada</button>
          @if (d.entrada.proveedor_code) {
            <button type="button" class="cb-reflink" (click)="inspect.set(refProv(d.entrada.proveedor_code))"
                    title="Ficha del proveedor: compras, ajustes, pagos y listas del SAT">Ficha del proveedor</button>
          }
          @if (d.entrada.proveedor_rfc) { <span class="mono">{{ d.entrada.proveedor_rfc }}</span> }
        </p>
        @if (d.redirigido_de) {
          <div class="cb-twin"><i class="pi pi-directions" aria-hidden="true"></i>
            <span>Buscaste <strong>{{ d.redirigido_de.sucursal | sucursal }} · <span class="mono">{{ d.redirigido_de.folio }}</span></strong>,
              el folio con el que <strong>oficinas</strong> capturó esta recepción. Lo que ves es el documento de la
              sucursal, que es el que trae los productos y el que lleva la evidencia.</span>
          </div>
        }
        @if (d.cedis_twins?.length) {
          <div class="cb-twin"><i class="pi pi-clone" aria-hidden="true"></i>
            <span>La misma recepción está capturada también en <strong>oficinas</strong> (servidor 9.95) —
              no requiere evidencia aparte:</span>
            @for (t of d.cedis_twins; track t.sucursal + '/' + t.folio) {
              <button type="button" class="cb-twin-folio cb-reflink mono" (click)="inspect.set(refEnt(t.sucursal, t.folio))"
                      [attr.aria-label]="'Abrir la copia de oficinas ' + (t.sucursal | sucursal) + ' ' + t.folio">{{ t.sucursal | sucursal }} · {{ t.folio }}</button>
              <span class="cb-twin-meta">
                {{ t.monto == null ? '' : money(t.monto) }}<!--
                --><!-- El delta entre nuestras dos capturas: pequeño pero hay que poder verlo,
                        porque es lo que explica un "no cuadra" que no es del proveedor. -->
                @if (t.delta_monto) { · Δ {{ money(t.delta_monto) }} }
                @if (t.status === 'propuesto') { · <strong>sin dictaminar</strong> }
              </span>
            }
          </div>
        }
        <!-- [RE.35] El expediente de la factura: el CFDI de ContPAQi ligado a esta entrada. Su
             conclusión ya subió al veredicto de arriba; aquí queda la evidencia, con lo que coincide
             plegado. El papel identifica, el CFDI informa. -->

        <!-- [RE.52] Sin scroll propio: un scroll dentro del scroll del panel escondía renglones sin
             avisar. El panel es el único que se desplaza. -->
        <!-- [RE.52] class, no styleClass: p-table de PrimeNG 22 no tiene esa entrada y la ignoraba
             en silencio (ni .cb-table ni el alineado a la derecha de los números se aplicaban). -->

        <!-- [PQ.157] Costo contra la OC: lo que Compras decide al aplicar. Va antes de los productos porque es la
             decisión; los renglones de Kepler siguen abajo como evidencia. -->
        @if (!(detailTarget()?.source_branch ?? '').startsWith('wincaja_')) {
          <!-- Wincaja no tiene aplicación de Kepler ni OC contra qué comparar: la sección no se pinta. -->
          <!-- [RE.93] El descuento al pago del proveedor llega al veredicto de arriba (la factura a lista cuadra con el neto) y,
               al declararlo o retirarlo, el expediente de abajo se vuelve a armar: su cuadre lo lee del servidor. -->
          <app-compras-costo-aplicado class="cb-expediente" [sucursal]="d.entrada.sucursal" [folio]="d.entrada.folio"
            [lineas]="d.lineas" (capturando)="costoSucio.set($event)"
            (descuentos)="descuentosAlPago.set($event)" (descuentoCambio)="expedienteRef()?.cargar()" />
        }

        <!-- RE.11 — Conciliación por línea: remisión del proveedor ↔ líneas Kepler ↔ SKU resuelto. -->
        @if (reconLoading()) {
          <div class="cb-recon-load"><i class="pi pi-spin pi-spinner"></i> Conciliando renglones de la remisión…</div>
        } @else if (recon(); as r) {
          <div class="cb-recon dt-scope">
            <div class="cb-recon-head">
              <h4>Productos <span class="muted">· {{ r.lectura?.fuente === 'cfdi' ? 'factura (CFDI)' : 'remisión' }} vs Kepler</span></h4>
              @if (r.lectura?.confiable !== false) {
              <div class="cb-recon-kpis">
                <!-- [RE.60] Sólo lo que no es cero: «0 difieren» no dice nada que la tabla no diga. -->
                @if (r.totals.cuadran) { <span class="cb-rk ok">{{ r.totals.cuadran }} cuadran</span> }
                @if (r.totals.difieren) { <span class="cb-rk warn">{{ r.totals.difieren }} difieren</span> }
                @if (r.totals.sin_match) { <span class="cb-rk bad">{{ r.totals.sin_match }} sin match</span> }
                @if (r.totals.revisar) { <span class="cb-rk sec">{{ r.totals.revisar }} revisar</span> }
                @if (r.totals.agrupados) { <span class="cb-rk sec">{{ r.totals.agrupados }} agrupados en Kepler</span> }
                @if (r.totals.kepler_orphans) { <span class="cb-rk sec">{{ r.totals.kepler_orphans }} solo en Kepler</span> }
              </div>
              }
            </div>
            <!-- [RE.55] Primero, de dónde salen los renglones y si se pueden creer. Un OCR que no pasa
                 las pruebas no se concilia: pintar «sin match» sobre renglones inventados afirmaría
                 una diferencia que no existe (0010028 de CEDIS: 8 renglones que no estaban en el papel). -->
            @if (r.lectura?.fuente === 'cfdi') {
              <p class="cb-recon-base">Renglones del XML del CFDI {{ r.lectura?.uuid }}, no de la lectura del papel.@if (r.lectura?.liga_sugerida) { El CFDI es una sugerencia del expediente: si estos renglones cuadran con Kepler, confírmala allá.}</p>
            }
            @if (r.lectura?.confiable === false) {
              <div class="cb-recon-nolee" role="status">
                <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
                <div>
                  <p class="strong">No se pudieron leer los renglones del papel; no se concilian.</p>
                  <ul>
                    @for (m of r.lectura?.motivos || []; track m) { <li>{{ m }}</li> }
                  </ul>
                  <!-- [RE.59] Antes prometía «cuando el CFDI llegue de ContPAQi»: en 0010028 el CFDI ya estaba y no se ligaba. -->
                  <p class="muted">Si el escaneo está girado o borroso, vuelve a subirlo derecho. Cuando el expediente ligue el CFDI de esta factura, se concilia contra sus renglones.</p>
                </div>
              </div>
            } @else {
            <!-- [RE.53] Contra qué se comparó el precio: la base de IVA se decide por documento. -->
            <!-- [RE.60] Una sola línea de contexto (eran tres párrafos). Lo que se leyó y no es producto
                 —una nota a mano, la plaza— no se concilia, pero se dice cuál fue. -->
            <p class="cb-recon-base">
              @if (r.base_precio === 'con_iva') { Importes con IVA: se comparan quitándoles el 16 %. }
              @else if (r.base_precio === 'sin_medir') { No se pudo medir si los importes traen IVA. }
              @if (r.no_producto?.length) { No se concilia lo leído sin cantidad ni importe: @for (n of r.no_producto; track $index) {«{{ n.descripcion }}»{{ $last ? '.' : ', ' }}} }
              Lo que cuadra se aprende al darla por buena.
              <!-- [RE.92] Sin RFC no hay bajo qué guardar lo aprendido: se dice una vez, no con botones que fallan. -->
              @if (canManage() && !r.proveedor_rfc && (r.totals.revisar || r.totals.sin_match)) {
                Sin el RFC del proveedor (Kepler no lo trae y no hay factura ligada) no se puede enseñar qué producto es cada renglón.
              }
            </p>
            <!-- [RE.52] Cuatro columnas en vez de siete: el PAR (lo que dice la remisión → el producto
                 de Kepler con el que se emparejó) en una celda, para que un cruce se lea de un vistazo
                 (en 03/0001088, «RED COLA 24/400 → RED COLA 600 ML»). En 696px las siete columnas
                 doblaban cada renglón a 80px. -->
            <!-- [PQ.148] dt-stack ([UIM.1]): en el teléfono cada renglón se apila con Cantidad, Origen y Estado
                 rotulados; en Fold y tableta la tabla queda entera, sin la columna fija de la regla global que
                 tapaba «Origen» (medido a 750 px: Estado encima de «Historial», encabezados encimados). Cada
                 celda envuelve su contenido en un solo bloque para que el apilado no lo reparta en pedazos. -->
            <p-table [value]="r.lines" class="cb-table dt-stack" size="small">
              <ng-template #header>
                <tr>
                  <th>Remisión → Kepler</th>
                  <th class="ta-r" style="width:7rem">Cantidad</th>
                  <th style="width:6.5rem">Origen</th>
                  <th style="width:7.5rem">Estado</th>
                </tr>
              </ng-template>
              <ng-template #body let-l>
                <tr>
                  <td class="dt-id" role="cell"><div>
                    <span class="strong">{{ l.remision.descripcion || '—' }}</span>
                    @if (l.remision.sku_proveedor) { <span class="muted mono"> · {{ l.remision.sku_proveedor }}</span> }
                    <div class="cb-par">
                      @if (l.resolved_sku) {
                        <i class="pi pi-arrow-right" aria-hidden="true"></i>
                        <button type="button" class="cb-reflink mono" (click)="inspect.set(refSku(l.resolved_sku))"
                                [attr.aria-label]="'Abrir el producto ' + l.resolved_sku">{{ l.resolved_sku }}</button>
                        {{ l.resolved_nombre || (l.kepler?.nombre) || '' }}
                        <!-- [RE.56] Kepler capturó varias figuras del proveedor con un solo código: se dice, no se marca como diferencia. -->
                        @if (l.grupo) { <span class="muted"> · junto con {{ l.grupo.renglones - 1 }} renglón(es) más suman la línea de Kepler</span> }
                      } @else { <span class="muted">sin producto de Kepler</span> }
                    </div>
                  </div></td>
                  <td class="ta-r" data-label="Cantidad" role="cell"><div>
                    {{ (l.remision.cantidad ?? 0) | number:'1.0-2' }}<span class="muted"> {{ l.remision.unidad || '' }}</span>
                    <!-- [RE.72] La cantidad de Kepler está en SU unidad base (PAQ, PZA, KG…), no siempre en piezas: se rotula con ella. -->
                    @if (l.qty_remision_pz != null && l.qty_remision_pz !== l.remision.cantidad) { <span class="muted"> = {{ l.qty_remision_pz | number:'1.0-2' }} {{ l.kepler?.unidad || '' }}</span> }
                    @if (l.qty_kepler != null) {
                      <div class="cb-par"><i class="pi pi-arrow-right" aria-hidden="true"></i>
                        <span [class.cb-qty-bad]="l.qty_match === false">{{ l.qty_kepler | number:'1.0-2' }}</span><span class="muted"> {{ l.kepler?.unidad || '' }}</span></div>
                      <!-- [RE.73] «Revisar» con la cantidad bien: lo que falta es el importe. -->
                      @if (l.qty_match === null) { <div class="muted xs">No se comparan: {{ l.remision.unidad || 'sin unidad' }} contra {{ l.kepler?.unidad || 'sin unidad' }}{{ l.box_factor ? '' : ', sin factor de caja medido' }}</div> }
                      @else if (l.qty_match === true && l.price_match === null) { <div class="muted xs">La cantidad casa; el importe no se pudo comparar</div> }
                    }
                  </div></td>
                  <td data-label="Origen" role="cell"><div>
                    @if (l.method !== 'sin_match') {
                      <span class="cb-method" [class.alias]="l.alias_hit">{{ reconMethodLabel(l.method) }}</span>
                      @if (!l.alias_hit && l.method === 'descripcion') { <span class="muted xs"> {{ (l.score * 100) | number:'1.0-0' }}%</span> }
                    } @else { <span class="muted">—</span> }
                  </div></td>
                  <!-- [RE.52] Sin «Aprender» en cada renglón: aprender es trabajo del sistema (14 botones naranjas, y
                       uno sobre un par cruzado guardaba el error para siempre). Lo aprendido se ve en «Origen».
                       [RE.92] Pero lo que el motor NO pudo decidir —«Revisar», «Sin match»— sí pide a la persona: ✓ es
                       éste, ✗ no es éste (y elegir), y lo aprendido mal se corrige con la misma ✗. «Cuadra» no lleva nada. -->
                  <td data-label="Estado" role="cell"><div class="cb-est">
                    <p-tag [value]="reconStatusLabel(l.status)" [severity]="reconStatusSev(l.status)" />
                    @if (puedeLigarRenglones(r) && renglonAbierto() !== l.idx) {
                      @let acc = accionesRenglon(l);
                      @if (acc.length) {
                        <span class="cb-lig-acc">
                          @if (acc.includes('confirmar')) {
                            <button type="button" class="cb-lig-btn is-si" (click)="confirmarRenglon(r, l)" [disabled]="renglonEnviando() !== null"
                                    [attr.aria-label]="'Sí es: «' + (l.remision.descripcion || '') + '» es ' + (l.resolved_sku || '') + ' ' + (l.resolved_nombre || l.kepler?.nombre || '') + '. Aprenderlo'">
                              <i class="pi" [ngClass]="renglonEnviando() === l.idx ? 'pi-spin pi-spinner' : 'pi-check'" aria-hidden="true"></i><span>Es</span></button>
                          }
                          @if (acc.includes('cambiar')) {
                            <button type="button" class="cb-lig-btn" (click)="abrirElegir(l)" [disabled]="renglonEnviando() !== null"
                                    [attr.aria-label]="'No es ' + (l.resolved_sku || '') + ': elegir otro producto de Kepler para «' + (l.remision.descripcion || '') + '»'">
                              <i class="pi pi-times" aria-hidden="true"></i><span>No es</span></button>
                          }
                          @if (acc.includes('elegir')) {
                            <button type="button" class="cb-lig-btn" (click)="abrirElegir(l)" [disabled]="renglonEnviando() !== null"
                                    [attr.aria-label]="'Elegir el producto de Kepler para «' + (l.remision.descripcion || '') + '»'">
                              <i class="pi pi-link" aria-hidden="true"></i><span>Elegir</span></button>
                          }
                        </span>
                      }
                    }
                  </div></td>
                </tr>
                <!-- [RE.92] Elegir de Kepler: primero lo que no ligó con nada; lo ya ligado a otro renglón, a un clic. -->
                @if (renglonAbierto() === l.idx) {
                  @let cand = candidatosRenglon(r, l);
                  <tr class="cb-lig-row"><td colspan="4">
                    <div class="cb-lig" role="group" [attr.aria-label]="'Elegir el producto de Kepler para ' + (l.remision.descripcion || 'este renglón')">
                      <p class="cb-lig-t">
                        @if (l.kepler && l.resolved_sku) { No es <span class="mono">{{ l.resolved_sku }}</span> {{ l.resolved_nombre || l.kepler.nombre }}. }
                        ¿Cuál de Kepler es «{{ l.remision.descripcion }}»?
                      </p>
                      @if (!cand.libres.length && !cand.ligados.length) {
                        <p class="muted">Esta entrada no tiene otro renglón de Kepler con producto: lo que facturó el proveedor no se capturó en esta entrada.</p>
                      }
                      @if (cand.libres.length) {
                        <p class="cb-lig-sub">Sin renglón en la factura</p>
                        <ul class="cb-lig-list">
                          @for (k of cand.libres; track k.linea) {
                            <li><button type="button" class="cb-lig-opt" (click)="ligarCon(r, l, k)" [disabled]="renglonEnviando() !== null">
                              <span class="mono strong">{{ k.sku }}</span><span>{{ k.nombre || '—' }}</span>
                              <span class="muted num">{{ k.cantidad | number:'1.0-2' }} {{ k.unidad || '' }}</span></button></li>
                          }
                        </ul>
                      }
                      @if (cand.ligados.length) {
                        @if (verLigados() || !cand.libres.length) {
                          <p class="cb-lig-sub">Ya ligados a otro renglón de la factura</p>
                          <ul class="cb-lig-list">
                            @for (k of cand.ligados; track k.linea) {
                              <li><button type="button" class="cb-lig-opt" (click)="ligarCon(r, l, k)" [disabled]="renglonEnviando() !== null">
                                <span class="mono strong">{{ k.sku }}</span><span>{{ k.nombre || '—' }}</span>
                                <span class="muted num">{{ k.cantidad | number:'1.0-2' }} {{ k.unidad || '' }}</span>
                                <span class="muted xs">ligado a «{{ k.ligadoA }}»</span></button></li>
                            }
                          </ul>
                        } @else {
                          <button type="button" class="cb-reflink" (click)="verLigados.set(true)">Ver {{ cand.ligados.length === 1 ? 'el renglón' : 'los ' + cand.ligados.length + ' renglones' }} ya ligados a otro</button>
                        }
                      }
                      <div class="cb-lig-pie">
                        <span class="muted xs">Lo que elijas se aprende para las próximas facturas de {{ r.proveedor_nombre || 'este proveedor' }}.</span>
                        <button type="button" class="cb-reflink" (click)="cerrarElegir()" [disabled]="renglonEnviando() !== null">Cancelar</button>
                      </div>
                    </div>
                  </td></tr>
                }
              </ng-template>
              <ng-template #emptymessage><tr><td colspan="4" class="cb-empty">La remisión no trae renglones legibles.</td></tr></ng-template>
            </p-table>
            @if (r.kepler_orphans.length) {
              <div class="cb-recon-orphans">
                <span class="muted">En Kepler sin renglón en la remisión:</span>
                @for (o of r.kepler_orphans; track o.linea) {
                  <span class="cb-orphan">{{ o.sku || '—' }} · {{ o.nombre || '—' }} <span class="muted">({{ o.cantidad | number:'1.0-2' }} {{ o.unidad || '' }})</span></span>
                }
              </div>
            }
            }
          </div>
        }

        <!-- [RE.60] Los renglones de Kepler: si la conciliación ya muestra los productos (cada renglón del
             proveedor → su renglón de Kepler), quedan a un clic con su suma; si no, son la tabla. -->
        @if (reconMuestraProductos() && !verLineasKepler()) {
          <button type="button" class="cb-toggle" (click)="verLineasKepler.set(true)" [attr.aria-expanded]="false">
            <i class="pi pi-chevron-right" aria-hidden="true"></i>
            Ver {{ d.lineas.length === 1 ? 'el renglón' : 'los ' + d.lineas.length + ' renglones' }} de Kepler · Σ {{ money(lineasTotal(d.lineas)) }}
          </button>
        } @else {
        <!-- [RE.96] En el teléfono los renglones se APILAN (.dt-stack, como la conciliación de arriba): la regla global
             de tablas en pantallas angostas (styles.css, ≤ 48rem) desplazaba esta tabla a lo ancho con la última columna
             fija y su encabezado transparente, y en el Fold 7 y el celular «Importe» se encimaba con «Costo u.» y con
             «Producto». Con .dt-stack esa regla no aplica: en el Fold 7 (el panel pasa de 34rem) queda la tabla de
             siempre y en el celular cada renglón baja con su rótulo. -->
        <div class="dt-scope cb-lineas">
        <p-table [value]="d.lineas" class="cb-table dt-stack" size="small"
                 [paginator]="d.lineas.length > 200" [rows]="200">
          <ng-template #header>
            <tr>
              <th style="width:2.2rem">#</th>
              <th style="width:4.5rem">SKU</th>
              <th>Producto</th>
              <th class="ta-r" style="width:4rem">Cant.</th>
              <th style="width:3rem">U</th>
              <th class="ta-r" style="width:5.5rem">Costo u.</th>
              <th class="ta-r" style="width:6.5rem">Importe</th>
            </tr>
          </ng-template>
          <ng-template #body let-l>
            <tr>
              <td class="muted" data-label="Renglón" role="cell">
                <button type="button" class="cb-reflink" (click)="inspect.set(refLin(d.entrada.sucursal, d.entrada.folio, l.linea))"
                        [attr.aria-label]="'Abrir el renglón ' + l.linea">{{ l.linea }}</button>
              </td>
              <td class="mono" data-label="SKU" role="cell">
                @if (l.sku) {
                  <button type="button" class="cb-reflink mono" (click)="inspect.set(refSku(l.sku))"
                          [attr.aria-label]="'Abrir el producto ' + l.sku">{{ l.sku }}</button>
                } @else { <span class="muted">—</span> }
              </td>
              <td class="dt-id" role="cell">{{ l.nombre || '—' }}</td>
              <td class="ta-r dt-num" data-label="Cantidad" role="cell">{{ l.cantidad | number:'1.0-2' }}</td>
              <td class="muted" data-label="Unidad" role="cell">{{ l.unidad || '' }}</td>
              <td class="ta-r dt-num" data-label="Costo unitario, sin impuestos" role="cell">{{ money(l.costo_unitario) }}</td>
              <td class="ta-r strong dt-num" data-label="Importe, sin impuestos" role="cell">{{ money(l.importe) }}</td>
            </tr>
          </ng-template>
          <ng-template #emptymessage><tr><td colspan="7" class="cb-empty">Sin líneas de detalle para esta entrada.</td></tr></ng-template>
        </p-table>
        </div>
        <!-- Los totales ya se leyeron arriba, en las dos cifras. Repetirlos acá
             obligaba a comparar de memoria entre dos puntos de la misma pantalla. -->
        <div class="cb-detail-total">
          <span class="muted">{{ plural(d.lineas.length, 'renglón', 'renglones') }} · Σ {{ money(lineasTotal(d.lineas)) }}</span>
        </div>
        }

        <app-compras-entrada-expediente class="cb-expediente" [sucursal]="d.entrada.sucursal" [folio]="d.entrada.folio" (cargado)="expedientePanel.set($event)" />

        <!-- [RE.85] La misma factura citada por otras entradas: la cadena, con el motivo de cada movimiento.
             [RE.86] Y la acción: ligar esta entrada a esa factura (o deshacer la liga), sólo con motivo. -->
        <app-compras-entrada-misma-factura class="cb-expediente" [data]="d.misma_factura" [ligada]="d.factura_compartida ?? null"
          [puedeLigar]="puedeDecidirEn(d.entrada.sucursal) && !d.deposits.length" [puedeDesligar]="puedeDecidirEn(d.entrada.sucursal)" [enviando]="ligando()"
          (ligar)="ligarFactura(d, $event)" (desligar)="desligarFactura(d, $event)" />

        <!-- RE.2 — ajustes que EXPLICAN el descuadre (devoluciones / notas de crédito / descuentos del proveedor) -->
        @if (explains().length || cuadre(d).tone !== 'ok') {
        <div class="cb-explains">
          <div class="cb-explains-head">
            <!-- [RE.52] La pregunta sólo cuando no cuadra: sobre una factura que cuadra afirmaba un descuadre. -->
            <span><i class="pi pi-search-plus" aria-hidden="true"></i> {{ cuadre(d).tone === 'ok' ? 'Ajustes del proveedor' : '¿Por qué no cuadra? — ajustes del proveedor' }}</span>
            <!-- [RE.71] Sin suma: sumar candidatos que no explican el hueco publicaba un monto que no es de esta entrada. -->
            <!-- [RE.81] Lo ligado a ESTA entrada y lo candidato se cuentan aparte: «21 candidatos» mezclaba la nota exacta con ruido. -->
            @if (explains().length) { <span class="cb-explains-sum">{{ explainsResumen() }}</span> }
          </div>
          @if (explainsLoading()) {
            <p class="muted cb-explains-none"><i class="pi pi-spin pi-spinner" aria-hidden="true"></i> Buscando ajustes…</p>
          } @else if (explainsError()) {
            <!-- [RE.75] Antes un error caía en «sin devoluciones»: afirmaba que no había, sin haber leído. -->
            <p class="cb-explains-none" role="alert"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> No se pudieron consultar las devoluciones y notas de crédito. No quiere decir que no haya: vuelve a abrir la entrada.</p>
          } @else if (!explains().length) {
            <!-- [RE.81] Si las que hay ya son de otras entradas, «sin devoluciones» sería falso: se dice cuál es el caso. -->
            <p class="muted cb-explains-none">{{ explainsOtras().length
              ? 'Ninguna devolución ni nota de este proveedor en esta sucursal cerca de la fecha está libre: las que hay ya son de otras entradas. Si la factura no cuadra, la diferencia suele ser IVA o captura.'
              : 'Sin devoluciones ni notas de crédito de este proveedor en esta sucursal cerca de la fecha. Si la factura no cuadra, la diferencia suele ser IVA o captura.' }}</p>
          } @else {
            <!-- [RE.81] Sobre una factura que cuadra no se afirma una diferencia: se listan para consulta. -->
            <p class="cb-explains-hint muted">Devoluciones y notas de crédito de <strong>{{ d.entrada.proveedor_nombre || d.entrada.proveedor_code }}</strong> en esta sucursal, ±15 días{{ cuadre(d).tone === 'ok' ? '. La factura ya cuadra: se listan para consulta.' : ' — pueden explicar por qué la factura difiere de lo recibido.' }}</p>
            <ul class="cb-explains-list">
              @for (a of explains(); track a.doctype + a.folio) {
                <li class="cb-explains-item">
                  <p-tag [value]="adjDoctypeLabel(a.doctype)" [severity]="a.doctype === 'XD40' ? 'warn' : 'info'" />
                  <button type="button" class="cb-explains-folio cb-reflink mono" (click)="inspect.set(refAdj(a))"
                          [attr.aria-label]="'Abrir el ajuste ' + a.doctype + ' ' + a.folio">{{ a.folio }}</button>
                  <span class="cb-explains-fecha muted">{{ a.adjustment_date | date:'dd/MM/yy' }}</span>
                  <span class="cb-explains-motivo" [title]="a.motivo || ''">{{ a.motivo || '—' }}</span>
                  <p-tag [value]="adjGrupoLabel(a.grupo)" [severity]="adjGrupoSev(a.grupo)" />
                  @if (a.match === 'exacto') { <span class="cb-explains-exact" title="Ligado por folio de entrada"><i class="pi pi-link" aria-hidden="true"></i> exacto</span> }
                  @else { <span class="cb-explains-heur" title="Coincidencia por proveedor + fecha (Kepler no liga la nota a la entrada)">≈ prov+fecha</span> }
                  <span class="cb-explains-monto strong">{{ money(a.monto) }}</span>
                </li>
              }
            </ul>
          }
          <!-- [RE.81] Las que Kepler ya ligó a OTRA entrada: no son candidatas ni cuentan, pero no se esconden —
               plegadas, cada una con la entrada a la que pertenece. -->
          @if (!explainsLoading() && !explainsError() && explainsOtras().length) {
            <details class="cb-explains-otras">
              <summary>{{ explainsOtras().length }} {{ explainsOtras().length === 1 ? 'nota de este proveedor ya es de otra entrada' : 'notas de este proveedor ya son de otras entradas' }}</summary>
              <ul class="cb-explains-list">
                @for (o of explainsOtras(); track o.doctype + o.folio) {
                  <li class="cb-explains-item">
                    <p-tag [value]="adjDoctypeLabel(o.doctype)" [severity]="o.doctype === 'XD40' ? 'warn' : 'info'" />
                    <button type="button" class="cb-explains-folio cb-reflink mono" (click)="inspect.set(refAdj(o))"
                            [attr.aria-label]="'Abrir el ajuste ' + o.doctype + ' ' + o.folio">{{ o.folio }}</button>
                    <span class="cb-explains-fecha muted">{{ o.adjustment_date | date:'dd/MM/yy' }}</span>
                    <span class="cb-explains-motivo" [title]="o.motivo || ''">{{ o.motivo || '—' }}</span>
                    <span class="cb-explains-heur">de la entrada
                      <button type="button" class="cb-reflink mono" (click)="inspect.set(refEnt(o.sucursal, o.entrada_folio))"
                              [attr.aria-label]="'Abrir la entrada ' + o.entrada_folio">{{ o.entrada_folio }}</button></span>
                    <span class="cb-explains-monto">{{ money(o.monto) }}</span>
                  </li>
                }
              </ul>
            </details>
          }
        </div>

        }

        <div class="cb-view-attachments">
          <div class="cb-view-att-head">Remisión / factura adjunta</div>
          @if (!d.deposits.length) { <p class="muted cb-view-none">Aún sin remisión adjunta.</p> }
          @for (dep of d.deposits; track dep.id) {
            <div class="cb-view-dep">
              <!-- [RE.60] El cuadre (Cuadra / No cuadra / su tipo) ya es el veredicto de arriba y «Recibido» es el
                   estado de toda la bandeja: aquí sólo lo que no se dice en otro lado. -->
              <div class="cb-view-head">
                @if (dep.status !== 'recibido') { <p-tag [value]="depLabel(dep.status)" [severity]="depSev(dep.status)" /> }
                <span class="cb-view-meta">Subida por {{ dep.created_by || '—' }} · {{ dep.created_at | date:'dd/MM/yy HH:mm' }}</span>
              </div>
              <!-- [RE.42.1] El posible duplicado que NO frenó la subida: quien subió lo vio y envió
                   igual; decidir si es la misma factura le toca a quien valida, aquí. -->
              @for (a of avisosDupDe(dep); track a.clave) {
                <p class="cb-view-dupaviso" role="status">
                  <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
                  <span><b>Posible duplicado de la entrada
                    <button type="button" class="cb-reflink mono" (click)="inspect.set(refEnt(a.sucursal, a.folio))"
                            [attr.aria-label]="'Abrir la entrada ' + a.clave + ' para compararla'">{{ a.clave }}</button></b>
                    · {{ a.mensaje }}</span>
                </p>
              }
              @if (hojas().length > 1) {
              <div class="cb-view-files">
                @for (f of dep.files; track f.url) {
                  <button type="button" class="cb-view-filebtn" [class.on]="hojaIdx() === indiceHoja(f)"
                          (click)="verHoja(f)" [title]="'Ver ' + (f.name || 'documento') + ' a la derecha'">
                    <i class="pi" [ngClass]="isImageUrl(f) ? 'pi-image' : 'pi-file-pdf'" aria-hidden="true"></i>
                    <span class="cb-filebtn-name">{{ f.name || (isImageUrl(f) ? 'imagen' : 'remisión (PDF)') }}</span>
                  </button>
                }
                @if (!dep.files.length) { <span class="muted">Sin archivo.</span> }
              </div>
              }
              <!-- [RE.60] El total leído ya está en «Documento (OCR)»; el subtotal sólo si dice otra cosa. -->
              <p class="cb-view-ocr"><em>Leído del papel:</em>
                folio {{ dep.ocr_folio || '—' }} · fecha {{ fechaOcr(dep.ocr_fecha) }} · proveedor «{{ dep.ocr_proveedor || '—' }}»
                @if (dep.ocr_subtotal != null && dep.ocr_subtotal !== dep.ocr_monto) {
                  · subtotal {{ money(dep.ocr_subtotal) }}@if (ocrSubtotalDudoso(dep)) {<span class="muted"> (lectura dudosa: no se acerca al total)</span>}
                }
                @if (dep.ocr_iva != null) { · IVA {{ money(dep.ocr_iva) }} }
              </p>
              @if (dep.status === 'rechazado' && dep.motivo_rechazo) { <div class="cb-err">Rechazado: {{ dep.motivo_rechazo }}</div> }
              @if (dep.comentarios) { <div class="cb-view-coment">{{ dep.comentarios }}</div> }
            </div>
          }
        </div>
        </div><!-- /.cb-review-main -->

        <!-- Panel derecho: el documento, con el visor compartido. Antes era un iframe fijo y la
             hoja sólo se podía agrandar abriendo OTRO diálogo encima. -->
        <aside class="cb-review-doc">
          <app-doc-viewer [files]="hojas()" [(idx)]="hojaIdx"
                          emptyTitle="Sin remisión adjunta"
                          emptyHint="Adjunta la factura del proveedor para compararla contra lo que registró Kepler." />
        </aside>
        </div><!-- /.cb-review -->

        <!-- [RE.52] La decisión se toma DONDE se lee la evidencia. Antes el panel sólo ofrecía
             «Cerrar» y «Adjuntar remisión» (aun con la remisión ya adjunta): dar por buena o
             devolver obligaba a cerrar y buscar la fila. La barra queda pegada abajo, y al decidir
             se abre la siguiente de la bandeja. Las dos decisiones confirman, como en la fila. -->
        @if (detailTarget(); as c) {
          <div class="cb-review-acts">
            <div class="cb-acts-izq">
              <button pButton type="button" text severity="secondary" (click)="cerrarDetalleSeguro()"><span class="p-button-label">Cerrar</span></button>
              @if (c.deposit_id && puedeDecidirEn(c.sucursal) && c.deposit_status !== 'rechazado') {
                <button pButton type="button" text severity="danger" (click)="openReject(c)"
                        [attr.aria-label]="'Devolver la remisión de la entrada ' + c.folio">
                  <span class="p-button-icon p-button-icon-left pi pi-times" aria-hidden="true"></span><span class="p-button-label">Devolver</span>
                </button>
              }
              @if (posicionDe(c); as p) { <span class="cb-acts-pos">{{ p.i }} de {{ p.n }} en esta página</span> }
            </div>
            <div class="cb-acts-der">
              @if (c.deposits > 0) {
                <button pButton type="button" text severity="secondary" (click)="fromDetailToAttach()"><span class="p-button-icon p-button-icon-left pi pi-paperclip" aria-hidden="true"></span><span class="p-button-label">Agregar otra remisión</span></button>
              }
              @if (siguienteDe(c); as s) {
                <button pButton type="button" outlined severity="secondary" (click)="abrirDetalleSeguro(s)"
                        [attr.aria-label]="'Abrir la siguiente: entrada ' + s.folio">
                  <span class="p-button-label">Siguiente</span><span class="p-button-icon p-button-icon-right pi pi-angle-right" aria-hidden="true"></span>
                </button>
              } @else if (hayOtrasPaginas()) {
                <!-- [RE.75] Última de la página: hay más, pero en la siguiente página de la lista. -->
                <span class="muted xs">Última de esta página; hay más en la página siguiente.</span>
              }
              @if (c.deposit_id && puedeDecidirEn(c.sucursal) && c.deposit_status !== 'validado') {
                <button pButton type="button" [loading]="actingId() === c.deposit_id" [disabled]="!!actingId()" (click)="confirmarValidar(c)"
                        [attr.aria-label]="'Dar por buena la remisión de la entrada ' + c.folio">
                  <span class="p-button-icon p-button-icon-left pi pi-check" aria-hidden="true"></span><span class="p-button-label">Dar por buena</span>
                </button>
              } @else if (c.deposit_id && soloConsultaEn(c.sucursal) && c.deposit_status !== 'validado') {
                <!-- [RE.89] Tiene el permiso, pero en esta sucursal su acceso es de consulta: se dice dónde
                     estaría el botón, en vez de ofrecer uno que el servidor va a rechazar. -->
                <span class="muted xs cb-solo-consulta">Sólo consulta: tu acceso no incluye validar en {{ branchName(c.sucursal) || c.sucursal }}.</span>
              } @else if (!(c.deposits > 0)) {
                <button pButton type="button" (click)="fromDetailToAttach()"><span class="p-button-icon p-button-icon-left pi pi-paperclip" aria-hidden="true"></span><span class="p-button-label">Adjuntar remisión</span></button>
              }
            </div>
          </div>
        }
        </div><!-- /.cb-peek -->
      }
    </app-side-peek>

    <!-- Panel de ficha: proveedor, entrada, renglón, producto y ajuste se abren acá y
         se navegan entre sí sin salir de la pantalla ni apilar diálogos. -->
    <app-entity-inspector [(ref)]="inspect" />
  `,
  styles: [`
    :host { display: block; }

    /* RE.17.5 */
    .cb-head-actions { display: flex; align-items: center; gap: var(--sp-2); flex-wrap: wrap; }
    .cb-pager {
      display: flex; align-items: center; justify-content: flex-end; gap: var(--sp-2);
      padding: var(--sp-2) var(--sp-3); border-top: 1px solid var(--border-color);
      font-size: var(--fs-xs); color: var(--text-muted);
    }
    .cb-pager strong { color: var(--text-main); font-variant-numeric: tabular-nums; }

    /* ── RE.20.3: descartar ────────────────────────────────────────────────
       Gris y no rojo: descartar no es un error ni un castigo, es reconocer que esa entrada
       nunca iba a tener factura. El rojo está reservado para "no cuadra". */
    .cb-descartada {
      display: inline-flex; align-items: center; gap: var(--sp-1);
      color: var(--text-muted); font-size: var(--fs-xs);
    }
    .cb-descartada i { font-size: var(--fs-xs); }
    .cb-desc-lead {
      margin: 0; padding: var(--sp-2) var(--sp-3);
      background: var(--surface-ground); border-radius: var(--r-md);
      font-size: var(--fs-xs); color: var(--text-muted); line-height: 1.45;
    }
    .cb-desc-lead strong { color: var(--text-main); }
    .cb-desc-motivos { display: grid; gap: var(--sp-1); }
    /* Cada motivo con su pista debajo: el revisor tiene que reconocer el caso en la fila que
       está mirando, no traducir una etiqueta de catálogo. */
    .cb-desc-m {
      display: flex; align-items: flex-start; gap: var(--sp-2);
      padding: var(--sp-2); border: 1px solid var(--border-color); border-radius: var(--r-md);
      cursor: pointer;
    }
    .cb-desc-m:hover { background: var(--surface-ground); }
    .cb-desc-m.is-sel { border-color: var(--action); background: var(--surface-ground); }
    .cb-desc-m input { margin-top: 2px; accent-color: var(--action); }
    .cb-desc-m span { display: grid; gap: 1px; min-width: 0; }
    .cb-desc-m b { font-size: var(--fs-xs); font-weight: 600; color: var(--text-main); }
    .cb-desc-m em { font-style: normal; font-size: var(--fs-micro); color: var(--text-muted); line-height: 1.4; }
    /* RE.24 — motivos de RECHAZO: mismo lenguaje visual que los de descarte, pero de una línea
       (el catálogo de rechazo no trae pista, la explicación va en el detalle libre de abajo).
       Van en dos columnas porque son seis y en una sola el diálogo pedía scroll. */
    .cb-rej-motivos { display: grid; grid-template-columns: 1fr 1fr; gap: var(--sp-1); }
    @media (max-width: 30rem) { .cb-rej-motivos { grid-template-columns: 1fr; } }
    .cb-rej-m {
      display: flex; align-items: center; gap: var(--sp-2);
      padding: var(--sp-2); border: 1px solid var(--border-color); border-radius: var(--r-md);
      font-size: var(--fs-xs); color: var(--text-main); cursor: pointer;
      min-height: var(--tap-min);
    }
    .cb-rej-m:hover { background: var(--surface-ground); }
    .cb-rej-m.is-sel { border-color: var(--action); background: var(--surface-ground); }
    /* El orden en palabras, pegado al contador: es la misma frase. Punto medio y no guion,
       para que no se lea como continuación del rango "1–100". */
    /* ── RE.20.1: lente del dinero ─────────────────────────────────────────
       El ajuste en gris por default y ámbar SÓLO cuando tiene parte operativa (faltante, mal
       estado, no solicitado). 3 de cada 4 ajustes son beneficio negociado —descuento, pronto
       pago, apoyo de marca— y pintar de rojo un apoyo de marca entrena a ignorar el color. */
    .cb-ajuste { color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .cb-ajuste.is-op { color: var(--warn-soft-fg); font-weight: 600; }
    /* Totales de TODO lo filtrado, no de la página: se separan del cuerpo por peso y fondo. */
    .cb-tot > td {
      background: var(--surface-2); font-weight: 600;
      border-top: 1px solid var(--border-color);
    }
    .cb-orden { font-style: normal; }
    .cb-orden::before { content: ' · '; opacity: .55; }
    /* En rem y no en px (regla 9): con px el breakpoint ignora el zoom del navegador y a 200%
       la columna sigue escondida cuando ya había lugar de sobra. */
    @media (max-width: 35rem) { .cb-orden { display: none; } }
    .cb-role-sel { min-width: 9rem; font-size: var(--fs-xs); }
    /* Cualquier dato que lleva a una ficha. Discreto en reposo: la tabla ya tiene
       suficiente color y esto aparece en muchas celdas a la vez. */
    .cb-reflink { border:0; background:transparent; color:inherit; cursor:pointer; padding:0; font:inherit; text-align:left; }
    .cb-reflink:hover { color:var(--action); text-decoration:underline; }
    .cb-reflink:focus-visible { outline:2px solid var(--focus-ring); outline-offset:2px; border-radius:var(--r-sm); }
    /* [RE.96] Al dedo manda Fitts: el número de renglón y el SKU abren su ficha, y medían 14 a 16 px de alto en el
       Fold 7 y el celular. --tap-min vale 0 con mouse y 44px con puntero grueso: en escritorio no cambia nada. */
    @media (pointer: coarse) {
      .cb-lineas .cb-reflink { min-height: var(--tap-min); min-width: var(--tap-min); display: inline-flex; align-items: center; }
    }
    /* [RE.96] Apilada, el rótulo de una celda de cifras (o de SKU) no hereda la letra monoespaciada ni la alineación a
       la derecha de su columna: todos los rótulos se leen iguales. En la rejilla el rótulo no existe (content: none). */
    .cb-lineas td::before { font-family: var(--font-body); text-align: left; }
    /* [RE.97] La lista principal, apilada en el teléfono (.dt-stack con el .dt-scope en su tarjeta; umbral 34rem del
       contenedor, el mismo de dense-table.css). Lo de aquí sólo existe apilado: en la rejilla el orden vive en el
       encabezado, los totales en el pie y la explicación del subtotal en el pie de la tabla desplegada. */
    .cb-orden-movil, .cb-tot-movil, .cb-exp-pie { display: none; }
    .cb-lista td::before { font-family: var(--font-body); text-align: left; }
    /* Con .cb-table viva, la cifra va en monoespaciada y negritas, y en el pie «−$2,345.60» se partía en dos líneas
       (el signo menos admite corte antes del «$»). Una cifra no se parte. */
    .cb-lista td.ta-r { white-space: nowrap; }
    @container densetable (max-width: 34rem) {
      /* Un solo desplazamiento: la caja de 62vh (scrollHeight) se suelta y se desplaza la página. */
      .cb-lista { --cb-lista-alto: none; }
      /* ⚠️ Selectores sobre clases de ESTA plantilla (.cb-fila, .cb-exp), nunca sobre tbody: el tbody lo pinta
         PrimeNG y el encapsulado de Angular le exige el atributo de este componente, que no tiene; la regla no
         aplicaría nunca. Sin relleno lateral el renglón apilado tocaba el borde de la tarjeta. */
      .cb-lista .cb-fila { padding-inline: var(--sp-3); }
      .cb-lista .cb-exp > td { padding: var(--sp-2) var(--sp-3) var(--sp-3); }
      /* El valor de varias líneas (folio, sucursal, hoja) se alinea con los de una línea: a la derecha. */
      .cb-lista .cb-fila > td:not(.dt-id) > div { text-align: right; }
      /* El renglón abierto, como bloque entero: la raya y el tinte van en el renglón (en la primera celda la raya
         quedaba junto a «Fecha» sola, y el tinte por celda dejaba en blanco el relleno lateral). */
      .cb-lista .cb-fila.cb-row-open { box-shadow: inset 2px 0 0 var(--action); background: var(--table-row-selected-bg); }
      .cb-lista .cb-fila.cb-row-open > td { background: transparent; }
      .cb-lista .cb-fila.cb-row-open > td:first-child { box-shadow: none; }
      /* .surf-table--plain.is-dense fija la ALTURA de la celda (--row-h-sm). En la rejilla una altura de celda es un
         mínimo; apilada, la celda es flex y esa altura es fija: un nombre de producto de dos líneas se encimaba con
         la línea «SKU» de abajo (lo encontró la captura, no la medición). */
      .cb-lista .cb-exp td { height: auto; }
      .cb-orden-movil {
        display: flex; align-items: center; flex-wrap: wrap; gap: 0 var(--sp-3);
        padding: var(--sp-1) var(--sp-3); border-bottom: 1px solid var(--border-color); font-size: var(--fs-xs);
      }
      .cb-orden-movil-lbl { color: var(--text-muted); }
      .cb-orden-movil .surf-sort { width: auto; min-height: var(--tap-min); }
      /* El activo, como en el encabezado: color de acción y la flecha entera. */
      .cb-orden-movil .surf-sort[aria-pressed="true"] { color: var(--action); font-weight: 600; }
      .cb-orden-movil .surf-sort[aria-pressed="true"] i { opacity: 1; }
      .cb-tot-movil {
        display: block; padding: var(--sp-2) var(--sp-3); border-top: 1px solid var(--border-color);
        background: var(--surface-2); font-size: var(--fs-xs);
      }
      .cb-tot-movil-t { margin: 0 0 var(--sp-1); color: var(--text-muted); }
      .cb-tot-movil-t strong { color: var(--text-main); font-variant-numeric: tabular-nums; }
      .cb-tot-movil dl { margin: 0; display: grid; gap: 2px; }
      .cb-tot-movil dl > div { display: flex; justify-content: space-between; gap: var(--sp-3); }
      .cb-tot-movil dt { color: var(--text-muted); }
      .cb-tot-movil dd { margin: 0; font-family: var(--font-mono, ui-monospace, monospace); font-variant-numeric: tabular-nums; color: var(--text-main); }
      .cb-tot-movil dd.cb-ajuste { color: var(--text-muted); }
      .cb-tot-movil dd.strong { font-weight: 600; }
      .cb-exp-pie { display: block; margin: var(--sp-1) 0 0; font-size: var(--fs-xs); color: var(--text-muted); line-height: 1.45; }
      .cb-exp-pie strong { color: var(--text-main); font-variant-numeric: tabular-nums; }
    }
    .cb-filters { display: flex; flex-wrap: wrap; gap: .9rem; align-items: flex-end; margin-bottom: 1rem; padding: 1rem; }
    .cb-field { display: flex; flex-direction: column; gap: .3rem; }
    .cb-field > label { font-size: var(--fs-micro, .72rem); text-transform: uppercase; letter-spacing: .04em; color: var(--text-muted); }
    .cb-field.cb-grow { flex: 1 1 16rem; }
    /* [RE.29] Los dos pickers del periodo, del mismo ancho y sin estirarse: si crecen, el
       buscador (que es el que tiene cb-grow) pierde su lugar y la barra salta de línea. */
    .cb-field ::ng-deep .cb-dp input { width: 8.5rem; font-variant-numeric: tabular-nums; }
    /* RE.10 — pill de órdenes nuevas (WS) */
    .cb-newpill { background: var(--action); border-color: var(--action); color: var(--action-ink); }
    .cb-newpill:hover { filter: brightness(1.06); }
    app-metric-strip { display: block; margin-bottom: 1rem; }
    /* Tira de frescura por fuente. Discreta cuando todo está al día; la fuente atrasada
       es la única que toma color, para que se lea de un vistazo. */
    .fresh-bar { display: flex; flex-wrap: wrap; align-items: center; gap: .4rem .5rem; margin: -.4rem 0 1rem; }
    .fresh-lbl { font-size: var(--fs-micro, .72rem); text-transform: uppercase; letter-spacing: .04em; color: var(--text-muted); margin-right: .15rem; }
    .fresh-chip { display: inline-flex; align-items: center; gap: .3rem; padding: .12rem .45rem;
      font-size: var(--fs-xs, .75rem); color: var(--text-muted);
      border: 1px solid var(--border-color); border-radius: var(--r-sm, .35rem); }
    .fresh-chip b { color: var(--text-main); font-weight: 600; font-family: var(--font-mono); font-size: .95em; }
    .fresh-chip.late { color: var(--warn-soft-fg, var(--bad-fg)); border-color: currentColor; }
    .fresh-chip.late b { color: inherit; }
    .fresh-note { font-size: var(--fs-xs, .75rem); color: var(--warn-soft-fg, var(--bad-fg)); }
    .fecha-mala { color: var(--warn-soft-fg, var(--bad-fg)); font-size: .8em; margin-left: .25rem; }
    .cb-table .ta-r { text-align: right; font-variant-numeric: tabular-nums; }
    .cb-table td.ta-r { font-family: var(--font-mono, ui-monospace, monospace); }
    .cb-table .strong { font-weight: 600; color: var(--text-main); }
    .cb-table .muted { color: var(--text-muted); }
    .cb-sub { font-size: .7rem; color: var(--text-muted); }
    .mono { font-family: var(--font-mono); font-size: .85em; }
    .cb-comp { display: inline-flex; align-items: center; gap: .45rem; }
    /* RE.25 — el cuadre del documento. El color NUNCA va solo (DESIGN.md §5): cada estado
       trae su ícono Y su palabra, porque el veredicto tiene que leerse en gris, en dark y
       para quien no distingue verde de ámbar. */
    .cb-cuadre { display: inline-flex; align-items: center; gap: .3rem; font-size: var(--fs-micro); white-space: nowrap; }
    .cb-cuadre .pi { font-size: .8rem; }
    .cb-cuadre-txt { font-weight: 600; }
    .cb-cuadre[data-cuadre="cuadra"] { color: var(--ok-soft-fg); }
    .cb-cuadre[data-cuadre="revisar"] { color: var(--warn-soft-fg); }
    /* "No se leyó" en gris a propósito: no es un descuadre del proveedor, es una hoja que no se
       pudo leer. Pintarla de ámbar la mete en la misma cola que los descuadres reales, y son
       cosas que se arreglan distinto — una se re-escanea, la otra se audita. */
    .cb-cuadre[data-cuadre="sin_datos"] { color: var(--text-muted); }
    /* [DM.19] La plaza de la compra. El color NUNCA va solo (DESIGN.md §5): cada estado trae
       su icono y su palabra, y el gris de "sin declarar" dice que falta el dato, no que este mal. */
    .cb-plaza { display: inline-flex; align-items: center; gap: .25rem; margin-top: .15rem;
                font-size: var(--fs-micro); font-weight: 600; white-space: nowrap; }
    .cb-plaza .pi { font-size: .7rem; }
    .cb-plaza[data-pz="ajena"] { color: var(--warn-soft-fg); }
    .cb-plaza[data-pz="sin"]   { color: var(--text-muted); font-weight: 500; }
    /* RE.26 — el apartado de validación: los dos botones que deciden van juntos y separados
       del resto de las acciones, con el estado dicho en palabras al lado. */
    .cb-valida { display: inline-flex; align-items: center; gap: .15rem; }
    .cb-valida-hecho { display: inline-flex; align-items: center; gap: .25rem; font-size: var(--fs-micro); font-weight: 600; }
    .cb-valida[data-estado="validado"] .cb-valida-hecho { color: var(--ok-soft-fg); }
    .cb-valida[data-estado="rechazado"] .cb-valida-hecho { color: var(--bad-fg); }
    /* RE.26.1 — el folio de la hoja interna se muestra siempre que se haya leído. Cuando casa va
       en gris (es contexto: contra qué se comparó); cuando NO casa sube a ámbar y cambia de ícono,
       porque el color no puede ser el único portador del aviso. */
    .cb-folint {
      display: block; font-style: normal; font-size: var(--fs-micro);
      color: var(--text-muted); white-space: nowrap;
    }
    .cb-folint[data-ok="false"] { color: var(--warn-soft-fg); }
    .cb-empty { text-align: center; color: var(--text-muted); padding: 2rem; }
    .cb-form { display: flex; flex-direction: column; gap: .85rem; padding: .25rem 0; }
    /* [RE.60] La ficha de la entrada en una línea. */
    .cb-ficha { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--sp-1) var(--sp-3); margin: var(--sp-2) 0 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .cb-toggle { display: inline-flex; align-items: center; gap: var(--sp-1); margin-top: var(--sp-2); padding: var(--sp-1) 0; border: 0; background: none; color: var(--text-muted); font-size: var(--fs-sm); cursor: pointer; }
    .cb-toggle:hover { color: var(--text-main); }
    .cb-toggle:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; }
    .cb-cobro { display: flex; gap: 1.2rem; flex-wrap: wrap; align-items: flex-end; padding: .7rem .9rem; background: var(--surface-2); border: 1px solid var(--border-color); border-radius: var(--r-md, .5rem); }
    .cb-cobro > div { display: flex; flex-direction: column; gap: .15rem; }
    .cb-lbl { font-size: var(--fs-micro, .72rem); text-transform: uppercase; letter-spacing: .04em; color: var(--text-muted); }
    .cb-monto { color: var(--action); font-size: 1.05rem; font-family: var(--font-mono); }
    .cb-f { display: flex; flex-direction: column; gap: .3rem; }
    .cb-f > span { font-size: var(--fs-micro, .72rem); text-transform: uppercase; letter-spacing: .04em; color: var(--text-muted); }
    .cb-pick { display: flex; gap: .5rem; flex-wrap: wrap; }
    .cb-pickbtn { display: inline-flex; align-items: center; gap: .4rem; padding: .55rem .9rem; border: 1px solid var(--border-color); border-radius: var(--r-sm, .4rem); font-size: .85rem; color: var(--text-main); cursor: pointer; background: var(--card-bg); transition: border-color .15s, color .15s; }
    .cb-pickbtn:hover { border-color: var(--action); color: var(--action); }
    .cb-pickbtn i { font-size: .95rem; }
    .cb-filepick { font-size: .78rem; color: var(--ok-soft-fg); display: inline-flex; align-items: center; gap: .3rem; }
    .cb-ocr-actions { display: flex; align-items: center; gap: .7rem; flex-wrap: wrap; }
    .cb-hint { font-size: .74rem; color: var(--text-muted); }
    .cb-proc { font-size: .8rem; color: var(--text-muted); display: inline-flex; align-items: center; gap: .4rem; }
    .cb-stored { font-size: .78rem; color: var(--ok-soft-fg); display: inline-flex; align-items: center; gap: .3rem; }
    .cb-auto { font-style: normal; font-size: .68rem; color: var(--text-muted); text-transform: none; letter-spacing: 0; opacity: .8; }
    .cb-fields-head { font-size: .8rem; font-weight: 600; color: var(--text-main); margin-top: .3rem; }
    /* Lectura del modelo: se ve como dato leído, no como campos deshabilitados. Un input
       gris dice "ahorita no se puede"; lo que hay que decir es "esto no se toca". */
    .cb-read { display: grid; grid-template-columns: repeat(auto-fit, minmax(8.5rem, 1fr));
      gap: var(--sp-3); margin: var(--sp-2) 0 0; padding: var(--sp-3);
      border: 1px solid var(--border-color); border-radius: var(--r-md); background: var(--surface-ground); }
    .cb-read > div { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
    .cb-read-wide { grid-column: 1 / -1; }
    .cb-read dt { font-size: var(--fs-micro); font-weight: var(--fw-medium); text-transform: uppercase;
      letter-spacing: .06em; color: var(--fg-3); }
    .cb-read dd { margin: 0; font-size: var(--fs-sm); color: var(--fg-1);
      overflow: hidden; text-overflow: ellipsis; }
    .cb-read .cb-num { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
    .cb-read-out { margin: var(--sp-2) 0 0; font-size: var(--fs-xs); color: var(--fg-2); line-height: 1.45; }
    .cb-linkbtn { padding: 0; border: 0; background: none; font: inherit; color: var(--action);
      cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }
    .cb-linkbtn:hover { color: var(--action-hover); }
    .cb-linkbtn:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: var(--r-sm); }
    .cb-grid { display: grid; grid-template-columns: 1fr 1fr; gap: .7rem; border-top: 1px solid var(--border-color); padding-top: .8rem; }
    .cb-err { color: var(--bad-fg); font-size: .82rem; }
    /* RE.28.4 — el lote: qué se va a aprobar, y después qué pasó con cada una. La lista se
       desplaza sola porque un lote de 40 no cabe, y el diálogo no debe crecer fuera de la
       pantalla; lo que falló va primero a la vista por el color y el ícono, no sólo el color. */
    .cb-lote-res {
      list-style: none; margin: 0; padding: 0;
      max-height: 46vh; overflow-y: auto;
      font-size: var(--fs-micro); display: flex; flex-direction: column; gap: 2px;
    }
    .cb-lote-res li {
      display: flex; align-items: center; gap: var(--sp-2);
      padding: .25rem 0; border-bottom: 1px solid var(--border-color);
    }
    .cb-lote-res li:last-child { border-bottom: 0; }
    .cb-lote-res li.bad { color: var(--bad-fg); }
    .cb-lote-res li em { font-style: normal; color: var(--text-muted); flex: 1;
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .cb-lote-res li.bad em { color: var(--bad-fg); }
    .cb-lote-res li b { font-family: var(--font-mono); }
    .w-full { width: 100%; }
    .cb-foliolink { border: none; background: transparent; color: var(--action); cursor: pointer; padding: 0; font-family: var(--font-mono); font-size: .85em; }
    /* El folio de oficinas es contexto, no la identidad de la fila: se lee en segundo plano. */
    .cb-gem { display: block; font-style: normal; font-size: .68rem; color: var(--text-muted); font-family: var(--font-mono); }
    .cb-foliolink:hover { text-decoration: underline; }
    .cb-detail-loading { padding: 2rem; text-align: center; color: var(--text-muted); display: flex; align-items: center; justify-content: center; gap: .5rem; }

    /* ── RE.22.2 desglose en línea ────────────────────────────────────────
       La fila abierta se ancla con un borde izquierdo: el desglose queda visualmente colgado de
       ella y no flotando entre dos recepciones. Sin zebra (DESIGN Operations). */
    .cb-caret {
      border: none; background: transparent; color: var(--text-faint); cursor: pointer;
      padding: 0 var(--sp-1) 0 0; font-size: var(--fs-micro); vertical-align: middle;
      border-radius: var(--r-sm);
    }
    .cb-caret:hover { color: var(--text-main); }
    .cb-caret:active { color: var(--action); }
    .cb-caret:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
    /* El caret es el objetivo táctil más chico de la fila: las celdas ya crecen solas por los
       tokens de altura, el botón no. En touch tiene que llegar al mínimo (Fitts). */
    @media (pointer: coarse) {
      .cb-caret { min-width: var(--tap-min); min-height: var(--tap-min); }
    }
    /* Datos densos: elevación por BORDE o sombra, nunca las dos. La fila abierta se ancla con
       la barra de acento a la izquierda + el fondo de selección tokenizado. */
    .cb-row-open > td { background: var(--table-row-selected-bg); }
    .cb-row-open > td:first-child { box-shadow: inset 2px 0 0 var(--action); }
    .cb-exp > td { padding: var(--sp-2) var(--sp-3) var(--sp-3) var(--sp-6); background: var(--surface-ground); }
    .cb-exp-nota { margin: var(--sp-1) 0 0; font-size: var(--fs-xs); color: var(--text-muted); line-height: 1.5; }
    .cb-exp-nota b { color: var(--text-main); }
    .cb-exp-retry {
      background: none; border: 0; padding: 0; font: inherit; cursor: pointer;
      color: var(--action); text-decoration: underline;
    }
    .cb-exp-retry:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    /* Lo único que la base compartida no cubre: el nombre del producto puede envolver, y la
       tabla anidada scrollea sola para no empujar la página en móvil. */
    .cb-exp-scroll { overflow-x: auto; }
    .cb-exp .surf-table--plain > tbody > tr > td:nth-child(2) { white-space: normal; min-width: 12rem; }

    /* ── Detalle: veredicto + tres cifras ────────────────────────────────
       Jerarquia explicita en tres niveles y por TIPO+CONTRASTE, no por color
       (regla Q.5): primario = el veredicto y las tres cifras; secundario = las
       etiquetas y la ficha; terciario = el pie de cada cifra. El color solo
       refuerza el estado, nunca lo porta solo — siempre hay icono y texto. */
    .cb-verdict { display: flex; align-items: flex-start; gap: .6rem; padding: .7rem .9rem;
      border: 1px solid var(--border-color); border-left: 3px solid var(--border-color);
      border-radius: var(--r-md); background: var(--card-bg); }
    .cb-verdict > .pi { font-size: 1rem; margin-top: .1rem; color: var(--text-muted); }
    .cb-verdict.is-ok { border-left-color: var(--ok-fg); }
    .cb-verdict.is-ok > .pi { color: var(--ok-fg); }
    .cb-verdict.is-warn { border-left-color: var(--warn-fg); }
    .cb-verdict.is-warn > .pi { color: var(--warn-soft-fg); }
    .cb-verdict.is-bad { border-left-color: var(--bad-fg); }
    .cb-verdict.is-bad > .pi { color: var(--bad-fg); }
    .cb-verdict-txt { min-width: 0; display: flex; flex-direction: column; gap: .15rem; }
    .cb-verdict-t { margin: 0; font-size: var(--fs-h3); font-weight: 700; color: var(--text-main);
      font-variant-numeric: tabular-nums; }
    .cb-verdict-s { margin: 0; font-size: var(--fs-sm); color: var(--text-muted); line-height: 1.5;
      font-variant-numeric: tabular-nums; }

    /* [RE.35.5] Veredicto y hallazgos en la fila. El color nunca va solo: siempre la palabra. */
    .cb-exp-cell { white-space: normal; }
    .cb-cubo { display: inline-block; font-size: var(--fs-micro); font-weight: 700; padding: .1rem .45rem; border-radius: 999px; margin: 0 .25rem .15rem 0; border: 1px solid var(--border-color); color: var(--text-muted); }
    .cb-cubo[data-cubo="auto"] { color: var(--ok-soft-fg); border-color: var(--ok-fg); }
    .cb-cubo[data-cubo="revisar"] { color: var(--warn-soft-fg); border-color: var(--warn-fg); }
    .cb-cubo[data-cubo="sin_cfdi_aun"] { color: var(--action); border-color: var(--action); }
    .cb-hal { display: inline-block; font-size: var(--fs-micro); padding: .05rem .4rem; border-radius: var(--r-sm); margin: 0 .25rem .15rem 0; background: var(--surface-2); color: var(--text-main); }
    .cb-hal[data-h="cobrar_nc"], .cb-hal[data-h="mal_emitida"] { color: var(--bad-fg); }
    .cb-hal[data-h="sin_oc"], .cb-hal[data-h="incompleta"] { color: var(--warn-soft-fg); }
    .cb-hal[data-h="nc_aplicada"] { color: var(--ok-soft-fg); }
    .cb-hal[data-h="nc_solo_cfdi"], .cb-hal[data-h="nc_solo_kepler"] { color: var(--warn-soft-fg); }
    /* [RE.35.4] Buscar + Subir factura = una zona para soltar; el botón, al doble. */
    .cb-dropzone { position: relative; border: 2px dashed transparent; border-radius: var(--r-md); padding: 2px; margin: -4px; }
    .cb-dropzone.drag { border-color: var(--action); background: var(--warn-soft-bg); }
    .cb-dropzone-row { display: flex; gap: var(--sp-2); align-items: stretch; }
    .cb-dropzone-row input { flex: 1 1 auto; min-width: 10rem; }
    .cb-upload-big { min-height: 3.4rem; padding-inline: 1.1rem; gap: .5rem; white-space: nowrap; }
    .cb-upload-big .pi { font-size: var(--fs-lg); }
    /* [RE.35.7] Varias recepciones a la vez: mismo alto que Subir factura, menos peso visual. */
    .cb-upload-varias { min-height: 3.4rem; padding-inline: .9rem; gap: .5rem; white-space: nowrap; }
    .cb-upload-txt { display: flex; flex-direction: column; align-items: flex-start; line-height: 1.15; }
    .cb-upload-txt b { font-size: var(--fs-h3); }
    .cb-upload-txt small { font-size: var(--fs-micro); opacity: .9; font-weight: 500; }
    .cb-dropzone-hint { position: absolute; inset: 0; display: grid; place-items: center; font-weight: 700; color: var(--action); pointer-events: none; }
    .cb-periodo { display: flex; gap: var(--sp-1); align-items: center; flex-wrap: wrap; }
    /* [RE.35] El expediente de la factura, entre el cuadre y los datos de la entrada. */
    .cb-expediente { display: block; margin-top: var(--sp-3); }
    .cb-tri { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0; margin: .6rem 0 0;
      border: 1px solid var(--border-color); border-radius: var(--r-md); overflow: hidden; }
    /* Separacion por hairline, sin caja por cifra: mismo criterio que MetricStrip. */
    .cb-tri-c + .cb-tri-c { border-left: 1px solid var(--border-color); }
    .cb-tri-c { padding: .6rem .8rem; display: flex; flex-direction: column; gap: .1rem; min-width: 0; }
    .cb-tri-c dt { font-size: var(--fs-micro); text-transform: uppercase; letter-spacing: .04em;
      color: var(--text-faint); }
    .cb-tri-c dd { margin: 0; font-family: var(--font-mono); font-variant-numeric: tabular-nums;
      font-size: var(--fs-lg); font-weight: 600; color: var(--text-main); }
    .cb-tri-c p { margin: 0; font-size: var(--fs-micro); color: var(--text-faint); line-height: 1.4; }
    /* La cifra que NO cuadra se marca en el borde, no tiñendo el numero. */
    .cb-tri-c.is-off { box-shadow: inset 0 -2px 0 var(--bad-fg); }
    .cb-tri-c.is-off dd { color: var(--bad-fg); }
    /* [RE.35.6] El OCR leyó otra cifra que el CFDI que cuadra: se ve, tachada y sin alarma. */
    .cb-tri-c.is-desmentido dd { color: var(--text-muted); text-decoration: line-through; }
    @media (max-width: 46rem) {
      .cb-tri { grid-template-columns: 1fr; }
      .cb-tri-c + .cb-tri-c { border-left: 0; border-top: 1px solid var(--border-color); }
    }

    /* Esqueleto con la forma del contenido (sin salto de layout al llegar los datos). */
    .cb-detail-skel { display: flex; flex-direction: column; gap: .5rem; padding: .2rem 0 1rem; }
    .cb-sk { display: block; border-radius: var(--r-sm); background: var(--surface-ground);
      border: 1px solid var(--border-color); }
    .cb-sk-verdict { height: 3.4rem; }
    .cb-sk-tri { height: 4rem; }
    .cb-sk-head { height: 2.2rem; margin-top: .4rem; }
    .cb-sk-row { height: 1.9rem; border-style: dashed; }
    @media (prefers-reduced-motion: no-preference) {
      .cb-sk { animation: cb-sk-pulse 1.4s ease-in-out infinite; }
      @keyframes cb-sk-pulse { 0%, 100% { opacity: .55; } 50% { opacity: 1; } }
    }
    .cb-detail-total { display: flex; align-items: center; justify-content: space-between; gap: 1rem; flex-wrap: wrap; margin-top: .7rem; padding-top: .7rem; border-top: 1px solid var(--border-color); font-size: .85rem; }
    .cb-detail-total strong { font-family: var(--font-mono); color: var(--text-main); }
    .cb-detail-total > span:last-child { display: inline-flex; align-items: center; gap: .5rem; }
    /* RE.12 — copia CEDIS (espejo) adjunta a la vista de la canónica */
    .cb-twin { display: flex; align-items: center; flex-wrap: wrap; gap: .4rem; margin: .6rem 0 0; padding: .45rem .7rem; font-size: .8rem; color: var(--text-muted); background: var(--surface-2); border: 1px dashed var(--border-color); border-radius: var(--r-sm, .4rem); }
    .cb-twin .pi-clone, .cb-twin .pi-directions { color: var(--action); }
    .cb-twin-meta { font-variant-numeric: tabular-nums; }
    .cb-twin-folio { color: var(--text-main); background: var(--card-bg); border: 1px solid var(--border-color); border-radius: var(--r-sm, .4rem); padding: .05rem .35rem; }
    /* columna Remisión clickable */
    .cb-comp-cell { cursor: pointer; }
    .cb-comp-cell:hover { background: var(--surface-hover, rgba(0,0,0,.03)); }
    .cb-eye { color: var(--text-muted); font-size: .8rem; opacity: 0; transition: opacity .15s; }
    .cb-comp-cell:hover .cb-eye { opacity: .8; }
    .cb-comp-empty { display: inline-flex; align-items: center; gap: .35rem; }
    .cb-comp-empty i { font-size: var(--fs-xs); opacity: .7; }
    /* preview antes de subir */
    .cb-preview { border: 1px solid var(--border-color); border-radius: var(--r-md, .5rem); overflow: hidden; background: var(--surface-2); }
    /* Fondo del papel: token, no un negro con alpha. En tema oscuro un #00000008 no existe y
       la hoja quedaba flotando sin marco. */
    .cb-preview img { display: block; width: 100%; max-height: 15rem; object-fit: contain; background: var(--surface-ground); }
    .cb-preview-pdf { display: flex; align-items: center; gap: .7rem; padding: .8rem 1rem; }
    .cb-preview-pdf > i { font-size: 1.8rem; color: var(--bad-fg); }
    .cb-preview-pdf-txt { display: flex; flex-direction: column; gap: .1rem; }
    .cb-preview-pdf-txt strong { font-size: .9rem; color: var(--text-main); }
    .cb-preview-pdf-txt span { font-size: .74rem; color: var(--text-muted); }
    /* multi-archivo: set de 3–4 fotos de la recepción */
    .cb-files { display: flex; flex-direction: column; gap: .5rem; }
    .cb-file-card { display: flex; align-items: center; gap: .7rem; padding: .5rem .6rem; border: 1px solid var(--border-color); border-radius: var(--r-md, .5rem); background: var(--surface-2); }
    .cb-file-card.primary { border-color: var(--action); box-shadow: inset 3px 0 0 var(--action); }
    .cb-file-thumb { flex: 0 0 auto; width: 3rem; height: 3rem; border-radius: var(--r-sm, .4rem); overflow: hidden; display: flex; align-items: center; justify-content: center; background: var(--surface-ground); }
    .cb-file-thumb img { width: 100%; height: 100%; object-fit: cover; }
    .cb-file-thumb .pi-file-pdf { font-size: 1.4rem; color: var(--bad-fg); }
    .cb-file-body { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: .35rem; }
    .cb-file-name { font-size: .8rem; color: var(--text-main); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .cb-file-controls { display: flex; align-items: center; gap: .5rem; }
    .cb-role { font-size: .76rem; padding: .2rem .4rem; border: 1px solid var(--border-color); border-radius: var(--r-sm, .4rem); background: var(--card-bg); color: var(--text-main); max-width: 12rem; }
    .cb-star { border: none; background: transparent; cursor: pointer; color: var(--text-faint); padding: .1rem .2rem; font-size: .95rem; }
    .cb-star.on { color: var(--warn-soft-fg); }
    .cb-file-stat { display: inline-flex; align-items: center; font-size: .85rem; color: var(--text-muted); }
    .cb-file-stat.ok { color: var(--ok-soft-fg); }
    .cb-file-retry { border: none; background: transparent; cursor: pointer; color: var(--bad-fg); padding: .1rem .2rem; }
    .cb-file-x { flex: 0 0 auto; border: none; background: transparent; cursor: pointer; color: var(--text-muted); padding: .2rem .3rem; border-radius: var(--r-sm, .4rem); }
    .cb-file-x:hover { color: var(--bad-fg); background: var(--surface-hover, rgba(0,0,0,.04)); }
    /* foto-primero: enlace de la entrada por OCR / búsqueda manual */
    .cb-link { display: flex; flex-direction: column; gap: .5rem; padding: .7rem .9rem; border: 1px dashed var(--border-color); border-radius: var(--r-md, .5rem); background: var(--surface-2); }
    .cb-link-hint { margin: 0; font-size: .82rem; color: var(--text-muted); display: flex; align-items: center; gap: .4rem; }
    .cb-link-head { font-size: .82rem; font-weight: 600; color: var(--text-main); }
    .cb-link-search { display: flex; gap: .4rem; }
    .cb-link-search input { flex: 1 1 auto; }
    .cb-link-cand { display: flex; align-items: center; gap: .7rem; width: 100%; text-align: left; padding: .45rem .6rem; border: 1px solid var(--border-color); border-radius: var(--r-sm, .4rem); background: var(--card-bg); cursor: pointer; font-size: .82rem; }
    .cb-link-cand:hover { border-color: var(--action); }
    .cb-link-prov { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text-main); }
    .cb-link-monto { font-family: var(--font-mono); color: var(--text-main); }
    .cb-link-has { font-size: .7rem; color: var(--warn-soft-fg); background: var(--warn-soft-bg); padding: .05rem .35rem; border-radius: var(--r-sm, .4rem); }
    .cb-missing { display: flex; align-items: center; gap: .4rem; font-size: .8rem; color: var(--warn-soft-fg); background: var(--warn-soft-bg); border: 1px solid var(--warn-border); border-radius: var(--r-sm, .4rem); padding: .4rem .6rem; }
    /* RE (#4) — checklist de completitud por fuente (Kepler/Wincaja), packet-aware */
    .cb-checklist { border: 1px solid var(--border-color); border-radius: var(--r-md, .5rem); padding: .6rem .8rem; background: var(--surface-2); display: flex; flex-direction: column; gap: .45rem; }
    .cb-checklist-head { display: flex; align-items: center; justify-content: space-between; gap: .6rem; font-size: .8rem; color: var(--text-main); }
    .cb-chk-ok { display: inline-flex; align-items: center; gap: .3rem; color: var(--ok-soft-fg); font-weight: 600; }
    .cb-chk-miss { color: var(--warn-soft-fg); font-weight: 600; }
    .cb-chk-list { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: .3rem .9rem; }
    .cb-chk-list li { display: inline-flex; align-items: center; gap: .35rem; font-size: .82rem; color: var(--text-muted); }
    .cb-chk-list li.ok { color: var(--text-main); }
    .cb-chk-list li.ok .pi { color: var(--ok-fg); }
    .cb-chk-list li .pi-circle { color: var(--text-faint); }
    /* RE.pkt.1 — cómo se cumplió cada requerido (auto=OCR con página / manual) + evidencia */
    .cb-chk-via { font-size: .66rem; font-weight: 600; text-transform: uppercase; letter-spacing: .02em; color: var(--ok-soft-fg); background: color-mix(in srgb, var(--ok-fg) 12%, transparent); border-radius: var(--r-sm, .25rem); padding: .05rem .3rem; }
    .cb-chk-via-manual { color: var(--text-muted); background: color-mix(in srgb, var(--text-muted) 12%, transparent); }
    .cb-chk-list li.opt { color: var(--text-faint); }
    .cb-chk-list li.opt .pi-minus-circle { color: var(--text-faint); }
    .cb-chk-opt { font-size: .66rem; font-weight: 600; text-transform: uppercase; letter-spacing: .02em; color: var(--text-muted); background: color-mix(in srgb, var(--text-muted) 10%, transparent); border-radius: var(--r-sm, .25rem); padding: .05rem .3rem; }
    .cb-chk-ev { font-size: .72rem; color: var(--text-faint); font-family: var(--font-mono, ui-monospace, monospace); max-width: 16rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .cb-detected { border-top: 1px dashed var(--border-color); padding-top: .45rem; display: flex; flex-direction: column; gap: .25rem; }
    .cb-detected-h { font-size: .72rem; font-weight: 600; color: var(--text-muted); display: inline-flex; align-items: center; gap: .3rem; }
    .cb-detected ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: .2rem; }
    .cb-detected li { font-size: .78rem; color: var(--text-main); display: flex; align-items: baseline; gap: .5rem; flex-wrap: wrap; }
    .cb-detected-pg { font-size: .68rem; color: var(--text-muted); background: var(--surface-raised, var(--card-bg)); border: 1px solid var(--border-color); border-radius: var(--r-sm, .25rem); padding: 0 .3rem; }
    .cb-detected-ev { font-size: .72rem; color: var(--text-faint); font-family: var(--font-mono, ui-monospace, monospace); }
    .cb-chk-hint { margin: 0; font-size: .72rem; color: var(--text-faint); }
    /* wizard foto-primero: paso 1 (orden) → continuar → paso 2 (demás docs) */
    .cb-step-head { display: flex; align-items: center; gap: .5rem; font-size: .82rem; color: var(--text-main); line-height: 1.35; }
    .cb-step-n { flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center; width: 1.4rem; height: 1.4rem; border-radius: 50%; background: var(--action); color: var(--action-ink); font-size: .74rem; font-weight: 700; }
    .cb-cobro-ok { border: 1px solid var(--ok-fg); }
    .cb-role-fixed { display: inline-flex; align-items: center; gap: .3rem; font-size: .78rem; font-weight: 600; color: var(--action); }
    .cb-role-fixed .pi { font-size: .8rem; }
    .cb-addmore { display: flex; align-items: center; gap: .5rem; flex-wrap: wrap; padding-top: .1rem; border-radius: var(--r-sm, .4rem); transition: outline-color .15s; }
    .cb-addmore.drag { outline: 2px dashed var(--action); outline-offset: 3px; }
    .cb-addmore-drop { font-size: .74rem; color: var(--text-muted); display: inline-flex; align-items: center; gap: .3rem; }
    .cb-addmore-n { font-size: .76rem; color: var(--text-muted); margin-left: auto; }
    /* RE.7 — dropzone de arrastre del PDF (dispara el OCR solo) */
    .cb-drop { display: flex; flex-direction: column; align-items: center; gap: .5rem; padding: 1.6rem 1rem; border: 2px dashed var(--border-color); border-radius: var(--r-md, .5rem); background: var(--surface-2); text-align: center; transition: border-color .15s, background .15s; }
    .cb-drop.drag { border-color: var(--action); background: var(--action-soft-bg, rgba(0,0,0,.03)); }
    .cb-drop-ico { font-size: 2rem; color: var(--bad-fg); }
    .cb-drop-main { font-size: .88rem; color: var(--text-main); }
    .cb-drop-or { font-size: .72rem; color: var(--text-muted); text-transform: uppercase; letter-spacing: .06em; }
    .cb-drop-hint { font-size: .74rem; color: var(--text-muted); }
    .cb-drop-opt { border-style: dotted; opacity: .82; }
    .cb-opt-tag { display: inline-block; font-size: .62rem; text-transform: uppercase; letter-spacing: .04em; color: var(--text-muted); border: 1px solid var(--border-color); border-radius: var(--r-sm, .3rem); padding: 0 .3rem; margin-right: .35rem; vertical-align: middle; }
    /* OCR por-archivo + duplicados */
    .cb-file-folio { font-size: .72rem; font-family: var(--font-mono); color: var(--text-muted); background: var(--surface-2); border: 1px solid var(--border-color); border-radius: var(--r-sm, .4rem); padding: .05rem .3rem; max-width: 8rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .cb-file-card.dup { border-color: var(--bad-fg); box-shadow: inset 3px 0 0 var(--bad-fg); }
    .cb-file-dup { display: flex; align-items: center; gap: .3rem; margin-top: .25rem; font-size: .74rem; color: var(--bad-fg); }
    .cb-file-dup.is-aviso { color: var(--warn-soft-fg); align-items: flex-start; }
    .cb-dup { display: flex; align-items: center; gap: .4rem; font-size: .8rem; color: var(--bad-soft-fg); background: var(--bad-soft-bg); border: 1px solid var(--bad-border); border-radius: var(--r-sm, .4rem); padding: .4rem .6rem; }
    /* RE.2 — ajustes que explican el descuadre */
    .cb-explains { margin-top: .9rem; padding-top: .8rem; border-top: 1px solid var(--border-color); display: flex; flex-direction: column; gap: .5rem; }
    .cb-explains-head { display: flex; align-items: center; justify-content: space-between; gap: .6rem; font-size: .8rem; font-weight: 600; color: var(--text-main); }
    .cb-explains-head > span:first-child { display: inline-flex; align-items: center; gap: .4rem; }
    .cb-explains-sum { font-family: var(--font-mono); color: var(--action); font-weight: 600; }
    .cb-explains-none { font-size: .82rem; margin: 0; display: inline-flex; align-items: center; gap: .4rem; }
    .cb-explains-hint { font-size: .76rem; margin: 0; }
    .cb-explains-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: .35rem; }
    .cb-explains-item { display: flex; align-items: center; gap: .55rem; padding: .4rem .55rem; border: 1px solid var(--border-color); border-radius: var(--r-sm, .4rem); background: var(--surface-2); font-size: .82rem; }
    .cb-explains-folio { color: var(--text-main); }
    .cb-explains-fecha { font-size: .76rem; white-space: nowrap; }
    .cb-explains-motivo { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text-main); }
    .cb-explains-exact { font-size: .72rem; color: var(--ok-soft-fg); display: inline-flex; align-items: center; gap: .25rem; white-space: nowrap; }
    .cb-explains-heur { font-size: .72rem; color: var(--text-muted); white-space: nowrap; }
    .cb-explains-monto { font-family: var(--font-mono); white-space: nowrap; }
    /* [RE.81] Las de otras entradas: plegadas, con su conteo en el resumen. */
    .cb-explains-otras > summary { cursor: pointer; font-size: .78rem; color: var(--text-muted); padding: .2rem 0; }
    .cb-explains-otras > summary:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: var(--r-sm); }
    .cb-explains-otras[open] > summary { margin-bottom: .35rem; }
    /* RE.11 — conciliación por línea */
    .cb-recon-load { margin-top: .9rem; padding-top: .8rem; border-top: 1px solid var(--border-color); font-size: .82rem; color: var(--text-muted); display: inline-flex; align-items: center; gap: .5rem; }
    .cb-recon { margin-top: .9rem; padding-top: .8rem; border-top: 1px solid var(--border-color); display: flex; flex-direction: column; gap: .6rem; }
    .cb-recon-head { display: flex; align-items: baseline; justify-content: space-between; gap: .8rem; flex-wrap: wrap; }
    .cb-recon-head h4 { margin: 0; font-size: .9rem; font-weight: 700; color: var(--text-main); }
    .cb-recon-kpis { display: inline-flex; gap: .4rem; flex-wrap: wrap; }
    .cb-rk { font-size: .74rem; padding: .1rem .45rem; border-radius: var(--r-sm, .4rem); border: 1px solid var(--border-color); white-space: nowrap; }
    /* [RE.52] Sólo «sin match» lleva color: es lo único que pide trabajo. Los conteos son texto. */
    .cb-rk.ok, .cb-rk.warn { color: var(--text-muted); }
    .cb-rk.bad { color: var(--bad-fg); border-color: color-mix(in srgb, var(--bad-fg) 40%, transparent); }
    .cb-rk.sec { color: var(--text-muted); }
    .cb-qty-bad { color: var(--bad-fg); font-weight: 600; }
    .cb-method { font-size: .76rem; color: var(--text-muted); }
    .cb-method.alias { color: var(--text-main); font-weight: 600; }
    .cb-learned { font-size: .78rem; color: var(--ok-soft-fg); display: inline-flex; align-items: center; gap: .3rem; }
    .xs { font-size: .7rem; }
    .cb-recon-orphans { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; font-size: .78rem; padding-top: .3rem; }
    .cb-orphan { padding: .1rem .45rem; border: 1px dashed var(--border-color); border-radius: var(--r-sm, .4rem); color: var(--text-main); }
    /* [RE.92] Ligar a mano: dos botones discretos bajo el estado (no el naranja de la acción: no es la primaria
       del panel) y, abajo del renglón, la lista de Kepler para elegir. 44 px al dedo con --tap-min. */
    .cb-est { display: flex; flex-direction: column; align-items: flex-start; gap: var(--sp-1); }
    .cb-lig-acc { display: inline-flex; flex-wrap: wrap; gap: var(--sp-1); }
    .cb-lig-btn { display: inline-flex; align-items: center; gap: .25rem; min-height: var(--tap-min); padding: .1rem .45rem;
      border: 1px solid var(--border-color); border-radius: var(--r-sm); background: transparent; color: var(--text-main);
      font: inherit; font-size: var(--fs-xs); cursor: pointer; }
    .cb-lig-btn:hover:not(:disabled) { background: var(--overlay-hover); }
    .cb-lig-btn:focus-visible, .cb-lig-opt:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .cb-lig-btn:disabled, .cb-lig-opt:disabled { opacity: .55; cursor: default; }
    .cb-lig-btn .pi { font-size: var(--fs-micro); }
    .cb-lig-btn.is-si .pi { color: var(--ok-soft-fg); }
    .cb-lig-row > td { background: var(--surface-2); }
    .cb-lig { display: flex; flex-direction: column; gap: var(--sp-2); padding: var(--sp-1) 0; font-size: var(--fs-xs); }
    .cb-lig p { margin: 0; }
    .cb-lig-t { font-weight: 600; color: var(--text-main); }
    .cb-lig-sub { font-size: var(--fs-micro); color: var(--text-muted); }
    .cb-lig-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-1); }
    .cb-lig-opt { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: baseline; gap: .15rem var(--sp-2);
      width: 100%; min-height: var(--tap-min); padding: var(--sp-1) var(--sp-2); text-align: left; font: inherit; color: var(--text-main);
      border: 1px solid var(--border-color); border-radius: var(--r-sm); background: var(--surface-1, transparent); cursor: pointer; }
    .cb-lig-opt:hover:not(:disabled) { background: var(--overlay-hover); }
    .cb-lig-opt > .xs { grid-column: 1 / -1; }
    .cb-lig-pie { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--sp-2); }
    /* remisión adjunta en el detalle */
    .cb-view-attachments { margin-top: .9rem; padding-top: .8rem; border-top: 1px solid var(--border-color); display: flex; flex-direction: column; gap: .6rem; }
    .cb-view-att-head { font-size: .8rem; font-weight: 600; color: var(--text-main); }
    .cb-view-none { padding: .3rem 0; }
    .cb-view-dep { border: 1px solid var(--border-color); border-radius: var(--r-md, .5rem); padding: .8rem .9rem; display: flex; flex-direction: column; gap: .6rem; }
    .cb-view-head { display: flex; align-items: center; gap: .5rem; flex-wrap: wrap; }
    .cb-view-dupaviso { display: flex; gap: .4rem; align-items: flex-start; margin: .35rem 0 0; font-size: var(--fs-sm); color: var(--warn-soft-fg); }
    .cb-view-dupaviso .pi { margin-top: .15rem; }
    .cb-view-meta { font-size: .74rem; color: var(--text-muted); margin-left: auto; }
    .cb-view-files { display: flex; flex-wrap: wrap; gap: .6rem; }
    .cb-view-filebtn { display: inline-flex; align-items: center; gap: .4rem; padding: .55rem .9rem; border: 1px solid var(--border-color); border-radius: var(--r-sm, .4rem); color: var(--action); background: var(--card-bg); font-size: .85rem; cursor: pointer; transition: border-color .15s, color .15s; }
    .cb-view-filebtn:hover { border-color: var(--action); }
    .cb-filebtn-name { color: var(--text-muted); font-size: .78rem; }
    .cb-view-ocr { margin: 0; font-size: var(--fs-xs); color: var(--text-main); }
    .cb-view-ocr em { font-style: normal; color: var(--text-muted); margin-right: .3rem; }
    .cb-view-coment { font-size: .8rem; color: var(--text-muted); font-style: italic; }
    /* RE.8/RE.17.5 — el expediente en dos paneles: contenido/OCR (izq) + documento (der).
       Consulta de CONTENEDOR: el mismo bloque vive en el cajón de ~1060px y, en pantalla
       chica, en el ancho completo — el @media miraba la ventana, que acá no dice nada. */
    .cb-peek { container-type: inline-size; }
    /* [RE.52] En el panel las rejillas son evidencia al lado de la factura, no la lista de trabajo:
       van compactas sin importar la densidad que se eligió para la lista (en cómoda, 17 renglones
       medían ~1,300px en la columna de 696px). */
    .cb-peek .cb-table th, .cb-peek .cb-table td { padding: .3rem .5rem; font-size: var(--fs-xs); line-height: 1.35; }
    .cb-peek .cb-table th { font-size: var(--fs-micro); text-transform: uppercase; letter-spacing: .04em; color: var(--text-muted); font-weight: 600; }
    .cb-recon-base { margin: 0; font-size: var(--fs-xs); color: var(--text-muted); }
    .cb-recon-nolee { display: flex; gap: var(--sp-2); align-items: flex-start; border: 1px solid var(--border-color); border-left: 4px solid var(--warn-fg); border-radius: var(--r-md); padding: var(--sp-2) var(--sp-3); font-size: var(--fs-sm); }
    .cb-recon-nolee > .pi { margin-top: .15rem; color: var(--warn-soft-fg); }
    .cb-recon-nolee p, .cb-recon-nolee ul { margin: 0; }
    .cb-recon-nolee ul { padding-left: var(--sp-4); }
    .cb-par { color: var(--text-muted); display: flex; align-items: baseline; gap: .3rem; flex-wrap: wrap; }
    .cb-par .pi { font-size: var(--fs-micro); }
    .cb-review { display: grid; grid-template-columns: 1fr; gap: 1.1rem; }
    @container (min-width: 62rem) { .cb-review { grid-template-columns: minmax(0, 1.05fr) minmax(0, .95fr); align-items: start; } }
    .cb-review-main { min-width: 0; }
    /* El visor trae su propio marco: acá sólo el alto y quedar pegado mientras se baja por
       los renglones, que es la comparación que hace el trabajo. */
    .cb-review-doc { min-width: 0; height: calc(100dvh - 13rem); min-height: 24rem; }
    @container (min-width: 62rem) { .cb-review-doc { position: sticky; top: 0; align-self: start; } }
    /* Pegada al borde de abajo del panel: el cuerpo del SidePeek tiene 20px de relleno (--sp-5) y,
       con bottom:0, los renglones se asomaban por debajo de la barra. */
    .cb-review-acts { position: sticky; bottom: calc(-1 * var(--sp-5)); z-index: 2; display: flex; justify-content: space-between;
      align-items: center; flex-wrap: wrap; gap: var(--sp-2); margin: var(--sp-4) calc(-1 * var(--sp-5)) calc(-1 * var(--sp-5));
      padding: var(--sp-2) var(--sp-5) var(--sp-4); border-top: 1px solid var(--border-color); background: var(--card-bg); }
    .cb-acts-izq, .cb-acts-der { display: flex; align-items: center; gap: var(--sp-2); flex-wrap: wrap; }
    .cb-acts-pos { font-size: var(--fs-xs); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .cb-verdict-mot { margin: .1rem 0 .2rem; padding-left: 1.1rem; font-size: var(--fs-sm); color: var(--text-main); line-height: 1.5; }
    .cb-view-filebtn.on { border-color: var(--action); color: var(--action); box-shadow: inset 0 0 0 1px var(--action); }
  `],
})
export class ComprasEntradasComponent {
  /**
   * El template la llama en dos lugares y una plantilla de Angular sólo puede invocar miembros
   * de la clase, no funciones importadas: sin esto el build entero falla con
   * `TS2339: Property 'branchName' does not exist on type 'ComprasEntradasComponent'`.
   */
  readonly branchName = branchName;
  /** `[ZN.2]` Sucursales que ESTA persona alcanza, del servidor. */
  private readonly scope = inject(DataScopeService);
  private readonly misSucursales = this.scope.misSucursales();
  private readonly svc = inject(EntradasService);
  private readonly compras = inject(ComprasService);
  private readonly auth = inject(AuthService);
  private readonly perms = inject(PermissionsService);
  private readonly toast = inject(MessageService);
  private readonly confirm = inject(ConfirmationService);
  private readonly grSocket = inject(GoodsReceiptsSocketService);
  private readonly destroyRef = inject(DestroyRef);
  readonly density = inject(TableDensityService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  readonly tabs = ENTRADAS_CONTROL_TABS;
  /** Momento de la última carga — lo lee la píldora de frescura del header. */
  readonly cargadoAt = signal<number | null>(null);
  // RE.10 — órdenes de entrada nuevas detectadas por WS (pill "N nuevas — actualizar").
  readonly newCount = signal(0);

  readonly report = signal<EntradasReport | null>(null);
  readonly rows = computed(() => this.report()?.rows || []);
  readonly frescura = computed(() => this.report()?.frescura || []);
  readonly algunaAtrasada = computed(() => this.frescura().some((f) => f.atrasada));

  /** 'md_03' → '03' · 'wincaja_30' → 'WCJ 30' — la tira tiene que caber en una línea. */
  etiquetaFuente(sb: string): string {
    const s = String(sb || '');
    return s.startsWith('wincaja_') ? `WCJ ${s.slice(8)}` : s.replace(/^md_/, '');
  }
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly saving = signal(false);
  readonly actingId = signal<string | null>(null);

  // ── `[RE.28.4]` Validación en lote ────────────────────────────────────────
  //
  // Murió con la cabina de RE.24: el endpoint `validate-bulk` sigue vivo —con su puerta de
  // cuadre `[RE.21.2]` y su segregación de funciones— y su único llamador quedó siendo el
  // componente retirado. O sea que nadie puede aprobar en lote desde entonces.
  //
  // Vuelve **sin columna de selección**: acá el FILTRO es la selección. La lista ya tiene el eje
  // `cuadre` que construyó RE.25, así que el botón actúa sobre lo que está en pantalla y sólo
  // aparece con los dos filtros que lo hacen seguro. Una columna de checkboxes en una tabla
  // paginada de 875 filas además miente: seleccionar "todo" selecciona la página.

  /**
   * Elegibles = lo filtrado que tiene evidencia esperando decisión. `[RE.89]` Y en una sucursal donde
   * puede escribir: el servidor omite las demás una por una, y el botón prometía aprobar N.
   */
  readonly loteObjetivo = computed<EntradaRow[]>(() => this.rows().filter((c) => this.elegibleParaLote(c)));
  elegibleParaLote(c: EntradaRow): boolean {
    return !!c.deposit_id && c.deposit_status === 'recibido' && this.puedeDecidirEn(c.sucursal);
  }
  readonly loteMonto = computed(() => this.loteObjetivo().reduce((t, c) => t + (Number(c.monto) || 0), 0));
  /**
   * El botón aparece sólo con `estado=por_validar` **y** `cuadre=cuadra`. No es cosmético: sin
   * el segundo filtro el lote se ofrecería sobre descuadres que el server va a omitir de todos
   * modos, y un botón que promete N y entrega 3 se deja de usar.
   */
  readonly puedeLote = computed(() =>
    this.canValidate() && this.loteObjetivo().length > 1
    // [RE.35.5] El lote vive en "Pasan solas": es exactamente lo que la regla deja pasar. El
    // servidor vuelve a revisar cada una al aprobar (descuadre, la subiste vos, otro ya decidió).
    && (this.bandejaSel() === 'auto' || (this.estadoSel() === 'por_validar' && this.cuadreSel() === 'cuadra')));
  readonly showLote = signal(false);
  readonly bulking = signal(false);
  /** Resultado POR EXPEDIENTE de la última corrida. Vacío = el diálogo pide confirmación. */
  readonly loteResultado = signal<{ id: string; ok: boolean; motivo?: string }[]>([]);

  abrirLote(): void { this.loteResultado.set([]); this.showLote.set(true); }
  cerrarLote(): void { this.showLote.set(false); this.loteResultado.set([]); }
  onLoteVisible(v: boolean): void { if (!v) this.cerrarLote(); }

  /** Del id de evidencia al folio, que es como la nombra quien revisa. */
  etiquetaLote(id: string): string {
    const c = this.rows().find((x) => x.deposit_id === id);
    return c ? `${branchName(c.sucursal)} · ${c.folio}` : id.slice(0, 8);
  }

  aprobarLote(): void {
    const ids = this.loteObjetivo().map((c) => c.deposit_id as string).filter(Boolean);
    if (!ids.length || this.bulking()) return;
    this.bulking.set(true);
    this.svc.validateBulk(ids).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.bulking.set(false);
        // El diálogo se queda abierto con el detalle: un toast que dice "12 de 15" no sirve para
        // saber CUÁLES tres se quedaron ni por qué, y el server omite por motivos distintos
        // (descuadre, la subiste vos, ya la decidió otro).
        this.loteResultado.set(r.detalle || []);
        this.load();
      },
      error: (e) => {
        this.bulking.set(false);
        this.toast.add({ severity: 'error', summary: 'No se pudo aprobar el lote', detail: e?.error?.message || 'Intenta de nuevo.' });
      },
    });
  }
  // RE.13.0 — el estado del listado ahora es un tipo cerrado (`EntradasQuery`), no un string
  // cualquiera: un filtro mal escrito era un `where` que nunca aplicaba y nadie notaba.
  readonly estadoSel = signal<Exclude<EntradasQuery['estado'], undefined>>('pendiente');
  // Captura de evidencia (subir/OCR/adjuntar) requiere gestionar entradas.
  readonly canManage = computed(() => this.perms.isAdmin() || this.auth.user()?.permissions?.[Permission.COMPRAS_ENTRADAS_GESTIONAR] === true);
  // Validación restringida: permiso especial COMPRAS_ENTRADAS_VALIDAR (o god-mode admin).
  // GESTIONAR NO alcanza — que no todos puedan validar la evidencia.
  readonly canValidate = computed(() => this.perms.isAdmin() || this.auth.user()?.permissions?.[Permission.COMPRAS_ENTRADAS_VALIDAR] === true);

  /**
   * `[RE.89]` El permiso dice QUÉ; el alcance dice DÓNDE. Validar, devolver, descartar, reactivar,
   * ligar la factura y el lote pasan por `exigirAlcance` en el servidor (escritura en la sucursal), y
   * la pantalla los ofrecía con sólo el permiso: a `direccion` («ve toda la red, no escribe»,
   * `[ID.17]`) le ponía «Dar por buena» en cada fila y cada clic era un 403. Mientras el alcance no
   * contesta (`null`) se ofrece como antes: decide el servidor y su aviso ya trae el motivo.
   */
  private readonly alcanceSucursal = this.scope.alcanceSucursal();
  puedeDecidirEn(sucursal: string | null | undefined): boolean {
    return this.canValidate() && puedeEscribirEn(this.alcanceSucursal(), String(sucursal ?? '')) !== false;
  }
  /** `[RE.89]` Tiene el permiso, pero en esta sucursal sólo consulta: se DICE en el panel, no se calla. */
  soloConsultaEn(sucursal: string | null | undefined): boolean {
    return this.canValidate() && !this.puedeDecidirEn(sucursal);
  }

  /**
   * `[RE.20.1]` — **el lente.** Las MISMAS filas contestando dos preguntas distintas:
   *   `proceso` → *¿tengo el papel?* — evidencia, días, gemela, descarte.
   *   `dinero`  → *¿cuánto pagamos?* — factura, ajuste ligado y neto.
   *
   * Era una pantalla aparte (*Compras 360*) con su propio endpoint, su propio detalle y su
   * propia paginación **sobre exactamente la misma entidad**. No era un solape de datos: era la
   * misma fila con dos lentes, y el usuario no tenía cómo saber cuál de las dos abrir. La otra
   * ya traía un lente de "cumplimiento" adentro — la fusión iba a pasar, sólo que del lado
   * equivocado.
   *
   * El lente lo fija la puerta por la que se entra (`/compras/costo-por-compra` abre en dinero)
   * y viaja en la URL, así que un link pegado en un chat llega con el lente que se compartió.
   */
  readonly lente = signal<'proceso' | 'dinero'>('proceso');
  readonly dinero = computed(() => this.lente() === 'dinero');
  /** Filtros del dinero (venían de Compras 360); hoy los fija el Hallazgo (ver `setHallazgo`). */
  readonly ajusteSel = signal<'' | 'con' | 'sin' | 'operativo' | 'comercial'>('');
  readonly ocSel = signal<'' | 'con' | 'sin'>('');

  /** Qué compone el ajuste de esta fila, para el tooltip: el total solo no dice si preocupa. */
  ajusteTip(c: EntradaRow): string {
    const op = Number(c.ajuste_operativo || 0), com = Number(c.ajuste_comercial || 0);
    // [RE.64] Lo que no es ni uno ni otro se DERIVA (total − los dos): una nota de Kepler sin motivo que la
    // clasifique. Se dice, para que la suma de las partes sea el total que se ve en la celda.
    const sinClas = Number(c.ajuste || 0) - op - com;
    const partes: string[] = [];
    if (com) partes.push(`${money(com)} negociado (descuento · pronto pago · apoyo)`);
    if (op) partes.push(`${money(op)} operativo (faltante · mal estado · no solicitado · devolución)`);
    if (Math.abs(sinClas) > 0.005) partes.push(`${money(sinClas)} sin clasificar (la nota de Kepler no dice el motivo)`);
    const n = Number(c.n_ajuste || 0);
    return `${n} ${n === 1 ? 'nota o devolución aplicada en Kepler' : 'notas o devoluciones aplicadas en Kepler'}${partes.length ? ' — ' + partes.join(' · ') : ''}`;
  }

  // RE.20.3 — "Descartadas" al final y separada: no es una etapa del proceso, es la salida.
  // Está para TODOS los que ven (no sólo `_VALIDAR`) porque el descarte resta del denominador
  // de cobertura y quien mira el número tiene que poder ver qué se le restó.
  /**
   * `[RE.24]` **"Por validar" es nuevo acá** y entró al retirar la cabina de revisión: el
   * backend siempre supo filtrar esa cola (`d.last_status='recibido'`) pero la lista no la
   * ofrecía, así que al mandar el "revisar" del Centro de control a esta pantalla el
   * `?estado=por_validar` lo habría **descartado el guard de la línea de abajo, en silencio**
   * — el link prometía la cola del revisor y entregaba las primeras 300 sin filtrar.
   *
   * No es lo mismo que "Con remisión": ésa trae todo lo que tiene papel (validado, rechazado
   * y esperando); "Por validar" es sólo lo que espera decisión, que es el trabajo del revisor.
   */
  readonly estadoOpts = [{ label: 'Pendientes', value: 'pendiente' }, { label: 'Con remisión', value: 'con_comprobante' }, { label: 'Por validar', value: 'por_validar' }, { label: 'Validadas', value: 'validado' }, { label: 'Todas', value: '' }, { label: 'Descartadas', value: 'descartada' }];

  // ── RE.20.3: descartar / reactivar ────────────────────────────────────────
  readonly verDescartadas = computed(() => this.estadoSel() === 'descartada');
  readonly descartando = signal<string | null>(null);
  readonly showDescartar = signal(false);
  readonly descartarFila = signal<EntradaRow | null>(null);
  readonly descarteMotivo = signal<MotivoDescarte>('traspaso');
  readonly descarteNota = signal('');
  readonly MOTIVOS_DESCARTE = MOTIVOS_DESCARTE;
  /** `[RE.24]` Portado de la cabina: el rechazo también se tipifica, o no se puede medir. */
  readonly MOTIVOS_RECHAZO = MOTIVOS_RECHAZO;
  motivoDescarteLabel = motivoDescarteLabel;

  clave(c: EntradaRow): string { return `${c.sucursal}/${c.folio}`; }

  /** El descarte completo en una línea, para el tooltip de la fila. */
  descarteTip(c: EntradaRow): string {
    const quien = c.descarte_por ? ` — ${c.descarte_por}` : '';
    const nota = c.descarte_nota ? `: ${c.descarte_nota}` : '';
    return `${motivoDescarteLabel(c.descarte_motivo) || 'Descartada'}${nota}${quien}`;
  }

  openDescartar(c: EntradaRow): void {
    this.descartarFila.set(c);
    // Pre-elige el motivo por lo que dice la fila: un traspaso se reconoce por el código de
    // proveedor (TI*) y una entrada en $0 por el monto. El revisor confirma, no adivina.
    const pre: MotivoDescarte = (c.proveedor_code || '').toUpperCase().startsWith('TI')
      ? 'traspaso'
      : Number(c.monto) === 0 ? 'sin_costo' : 'cancelada_erp';
    this.descarteMotivo.set(pre);
    this.descarteNota.set('');
    this.showDescartar.set(true);
  }

  confirmarDescarte(): void {
    const c = this.descartarFila();
    if (!c) return;
    const motivo = this.descarteMotivo();
    if (motivo === 'otro' && !this.descarteNota().trim()) {
      this.toast.add({ severity: 'warn', summary: 'Falta el motivo', detail: 'Con "Otro" hay que escribir por qué.' });
      return;
    }
    this.descartando.set(this.clave(c));
    this.svc.descartar(c.sucursal, c.folio, motivo, this.descarteNota().trim() || undefined)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.descartando.set(null); this.showDescartar.set(false);
          this.toast.add({ severity: 'success', summary: 'Fuera del proceso', detail: `${c.folio} ya no cuenta como atraso de la sucursal.` });
          this.load();
        },
        error: (e) => {
          this.descartando.set(null);
          this.toast.add({ severity: 'error', summary: 'No se pudo descartar', detail: e?.error?.message || 'Intenta de nuevo.' });
        },
      });
  }

  reactivar(c: EntradaRow): void {
    this.descartando.set(this.clave(c));
    this.svc.reactivar(c.sucursal, c.folio)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.descartando.set(null);
          this.toast.add({ severity: 'success', summary: 'De vuelta al proceso', detail: `${c.folio} vuelve a pedir factura.` });
          this.load();
        },
        error: (e) => {
          this.descartando.set(null);
          this.toast.add({ severity: 'error', summary: 'No se pudo reactivar', detail: e?.error?.message || 'Intenta de nuevo.' });
        },
      });
  }
  search = '';
  /** `[RE.90]` El término con el que se pidió la lista por última vez (ver `queue()`). */
  private buscado = '';
  /** `[RE.90]` La petición de lista vigente: la respuesta de una anterior se descarta. */
  private listaPedido = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /**
   * `[RE.90]` Cada fila es su entrada (sucursal/folio, la misma clave de `filaAbierta`). Sin esto,
   * PrimeNG rastrea las filas por OBJETO: cualquier recarga —buscar, validar, devolver— trae objetos
   * nuevos, rehace las 55 filas y quien estaba con el teclado en una fila pierde el foco.
   */
  readonly porFila = (_i: number, c: EntradaRow): string => this.claveFila(c);

  // attach dialog
  readonly showAttach = signal(false);
  readonly attachTarget = signal<EntradaRow | null>(null);
  // foto-primero (como Cobranza): sin entrada preseleccionada; se enlaza por OCR de la Aplica Orden Entrada.
  readonly photoFirst = signal(false);
  // Wizard foto-primero: 1 = solo la Aplica Orden Entrada (se lee y enlaza), 2 = demás documentos.
  readonly attachStep = signal<1 | 2>(1);
  readonly matching = signal(false);
  readonly matchCandidates = signal<EntradaRow[] | null>(null); // null = aún no buscado; [] = buscado, sin match
  manualSearch = '';
  readonly ocrLoading = signal(false);
  readonly ocrRun = signal(false);
  readonly attachError = signal<string>('');
  readonly attachFiles = signal<AttachFile[]>([]);
  readonly uploadingAny = computed(() => this.attachFiles().some((f) => f.uploading));
  // La ★ del paso 1 (la que se lee y enlaza). Habilita "Continuar".
  readonly ordenFile = computed(() => this.attachFiles().find((f) => f.role === 'orden_entrada') || null);
  // Set obligatorio de la recepción: Aplica Orden Entrada + Remisión/Factura + Vale (Ticket opcional).
  // `[RE.28]` Las reglas de completitud viven en `../receipt-roles`, no acá.
  //
  // Estaban declaradas dentro de esta clase, y ésa fue la CAUSA de la regresión: la otra pantalla
  // de captura (`/compras/entradas`) no las tenía y por eso clavaba `role: 'factura'` — desde el
  // 27-ago, cero evidencia pudo declarar la hoja interna y los controles de RE.25/RE.26 quedaron
  // muertos en origen. Estos computeds ahora son envoltorios de una línea sobre funciones puras.
  readonly srcKind = computed<FuenteRecepcion>(() => receptionSource(this.attachTarget()?.source_branch));
  readonly requiredGroups = computed(() => REQUIRED_BY_SOURCE[this.srcKind()]);
  readonly coveredTypes = computed(() => coveredTypes(this.attachFiles()));
  readonly checklist = computed(() => checklist(this.attachFiles(), this.srcKind()));
  readonly missingGroups = computed(() => missingGroups(this.attachFiles(), this.srcKind()));
  readonly detectedDocs = computed(() => detectedDocs(this.attachFiles()));
  // Hojas duplicadas (misma imagen/PDF, o folio de remisión ya subido) → bloquean Guardar.
  readonly dupFiles = computed(() => this.attachFiles().filter((f) => f.dup));
  readonly ocrBusy = computed(() => this.attachFiles().some((f) => f.ocrLoading));
  private fileSeq = 0;
  ocrForm: Partial<RemisionOcr> = {};
  readonly roleOpts = computed(() => roleOptsFor(this.srcKind()));

  // reject dialog
  readonly showReject = signal(false);
  readonly rejectTarget = signal<EntradaRow | null>(null);
  rejectMotivo = '';
  /** `[RE.24]` El código del catálogo. Sin él el botón queda deshabilitado. */
  readonly rejectCodigo = signal<string | null>(null);
  readonly rejectError = signal('');

  // ── `[RE.22.2]` desglose en línea (clic en la fila) ──
  /** Acordeón: una sola fila abierta. Clave = sucursal/folio. */
  readonly filaAbierta = signal<string | null>(null);
  /**
   * Se guarda el `EntradaDetail` completo y no sólo `lineas` para poder usar `receiptVerdict`:
   * su `lineasMeta` ya explica bien por qué Σ renglones ≠ total del documento (los renglones son
   * el SUBTOTAL y `c16` va con impuestos, y en dulcería no es sólo IVA — hay IEPS). Escribir acá
   * una comparación propia era repetir peor lo que ese código ya afina.
   */
  readonly filaDetalle = signal<EntradaDetail | null>(null);
  readonly filaLoading = signal(false);
  readonly filaError = signal(false);
  /** Caché por clave: reabrir no vuelve a pedir. `null` = se pidió y falló. */
  private readonly filaCache = new Map<string, EntradaDetail | null>();

  claveFila(c: EntradaRow): string { return c.sucursal + '/' + c.folio; }

  /**
   * Clic en cualquier parte de la fila. Se ignora si salió de un control: la fila está llena de
   * botones (adjuntar, validar, rechazar, descartar, el folio, las fichas de proveedor/OC) y sin
   * este corte cada uno de ellos abriría además el desglose.
   */
  filaClick(c: EntradaRow, ev: Event): void {
    const t = ev.target as HTMLElement | null;
    if (t?.closest('button, a, input, .cb-comp-cell, .p-checkbox')) return;
    this.toggleFila(c);
  }

  toggleFila(c: EntradaRow): void {
    const clave = this.claveFila(c);
    if (this.filaAbierta() === clave) { this.filaAbierta.set(null); return; }
    this.abrirFila(c, clave);
  }

  /** Reintento: hay que OLVIDAR el fallo cacheado o se repite la misma respuesta. */
  reintentarFila(c: EntradaRow): void {
    this.filaCache.delete(this.claveFila(c));
    this.abrirFila(c, this.claveFila(c));
  }

  /**
   * Reusa `detail()` en vez de un endpoint nuevo: ya devuelve `lineas` y es la misma lectura que
   * hace el expediente. La respuesta se descarta si mientras viajaba se abrió otra fila — sin ese
   * corte se pintarían los renglones de una recepción bajo otra, que se ve correcto y no lo es.
   */
  private abrirFila(c: EntradaRow, clave: string): void {
    this.filaAbierta.set(clave);
    this.filaError.set(false);
    if (this.filaCache.has(clave)) {
      const hit = this.filaCache.get(clave) ?? null;
      this.filaDetalle.set(hit); this.filaError.set(hit === null); this.filaLoading.set(false);
      return;
    }
    this.filaDetalle.set(null);
    this.filaLoading.set(true);
    this.svc.detail(c.sucursal, c.folio).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => {
        this.filaCache.set(clave, d);
        if (this.filaAbierta() !== clave) return;
        this.filaDetalle.set(d); this.filaLoading.set(false);
      },
      error: () => {
        this.filaCache.set(clave, null);
        if (this.filaAbierta() !== clave) return;
        this.filaLoading.set(false); this.filaError.set(true);
      },
    });
  }

  /** Cómo se compone el total, con las palabras que ya afinó `receiptVerdict` (IVA/IEPS incluidos). */
  filaLineasMeta(d: EntradaDetail): string { return receiptVerdict(d).lineasMeta; }

  // detail dialog (auditoría por línea + remisión adjunta)
  /** Ficha abierta en el panel lateral (`null` = cerrado). Hace clickeable la vista entera. */
  readonly inspect = signal<string | null>(null);

  refProv(code: string | null): string { return entityRef('prov', code); }
  refEnt(sucursal: string, folio: string): string { return entityRef('ent', sucursal, 'XA2001', folio); }
  /**
   * `[RE.42.1]` Los posibles duplicados que el servidor dejó escritos en las hojas de ESTA evidencia
   * (`files[].dup_aviso`), uno por entrada. Va en esta pantalla y no en la de Revisión: ésa quedó
   * sin ruta (`/compras/entradas/revision` redirige aquí), y ahí el aviso no lo veía nadie.
   */
  avisosDupDe(dep: ReceiptDeposit): { clave: string; sucursal: string; folio: string; mensaje: string }[] {
    if (dep.status === 'rechazado') return [];
    const vistos = new Map<string, { clave: string; sucursal: string; folio: string; mensaje: string }>();
    for (const f of dep.files || []) {
      const a = f.dup_aviso;
      if (!a?.sucursal || !a.folio) continue;
      const clave = `${a.sucursal}/${a.folio}`;
      if (!vistos.has(clave)) vistos.set(clave, { clave, sucursal: a.sucursal, folio: a.folio, mensaje: a.mensaje || '' });
    }
    return [...vistos.values()];
  }
  refLin(sucursal: string, folio: string, linea: string): string { return entityRef('lin', sucursal, folio, linea); }
  refSku(sku: string): string { return entityRef('sku', sku); }
  refAdj(a: Pick<AdjustmentForEntradaRow, 'doctype' | 'sucursal' | 'folio'>): string { return entityRef('adj', a.doctype, a.sucursal, a.folio); }
  refOc(sucursal: string, folio: string): string { return entityRef('pdoc', 'XA3501', sucursal, folio); }
  refVale(sucursal: string, folio: string): string { return entityRef('pdoc', 'XA3701', sucursal, folio); }

  readonly showDetail = signal(false);
  readonly detailLoading = signal(false);
  readonly detailData = signal<EntradaDetail | null>(null);
  /** `[PQ.157]` Hay una decisión de costo tecleada y sin guardar: el panel pregunta antes de cerrarse. */
  readonly costoSucio = signal(false);
  readonly detailTarget = signal<EntradaRow | null>(null);

  // RE.11 — conciliación por línea (remisión ↔ Kepler ↔ SKU resuelto).
  readonly recon = signal<ReconcileResult | null>(null);
  readonly reconLoading = signal(false);

  /**
   * `[RE.17.5]` — las hojas del expediente para el visor compartido. Reemplaza a `selectedDoc`
   * (que resolvía el sanitizado a mano) y al diálogo de imagen que se abría ENCIMA del detalle:
   * el visor ya trae pestañas de hoja y pantalla completa.
   */
  readonly hojas = computed<DocViewerFile[]>(() =>
    (this.detailData()?.deposits || []).flatMap((dep) =>
      (dep.files || []).map((f) => ({ url: f.url, name: f.name, role: f.role, kind: f.kind }))));
  readonly hojaIdx = signal(0);
  /** La lista de hojas es plana; el botón de cada archivo apunta a su posición en ella. */
  indiceHoja(f: ProofFile): number { return this.hojas().findIndex((h) => h.url === f.url); }
  verHoja(f: ProofFile): void { const i = this.indiceHoja(f); if (i >= 0) this.hojaIdx.set(i); }

  /** Subtítulo del cajón: la entrada y el proveedor, que es como se la nombra. */
  detailSubtitulo(): string {
    const d = this.detailData(); const t = this.detailTarget();
    const suc = d?.entrada.sucursal ?? t?.sucursal ?? '';
    const folio = d?.entrada.folio ?? t?.folio ?? '';
    const prov = d?.entrada.proveedor_nombre ?? t?.proveedor_nombre ?? '';
    // [RE.52] La sucursal por su nombre, nunca «03».
    return [suc && folio ? `${warehouseName(suc)} · ${folio}` : '', prov].filter(Boolean).join(' · ');
  }

  // RE.2 — ajustes (X-D-40/55) que explican el descuadre de esta entrada
  readonly explains = signal<AdjustmentForEntradaRow[]>([]);
  readonly explainsLoading = signal(false);
  /** `[RE.75]` La búsqueda de ajustes falló: no se sabe si hay, y no se dice que no hay. */
  readonly explainsError = signal(false);
  readonly explainsTotal = signal(0);
  /** `[RE.81]` Del mismo proveedor, sucursal y ventana, pero Kepler ya las ligó a OTRA entrada. */
  readonly explainsOtras = signal<AdjustmentDeOtraEntrada[]>([]);
  /** `[RE.81]` «1 exacto · 1 candidato»: lo ligado a esta entrada no se cuenta como candidato. */
  readonly explainsResumen = computed(() => explainsResumen(this.explains()));

  constructor() {
    // RE.17.5 — deep-link desde el Centro de control ("ver todo" de una sucursal). Se lee ANTES
    // de la primera carga, o el primer viaje sale sin el filtro que el link promete.
    const qp = this.route.snapshot.queryParamMap;
    const suc = qp.get('suc');
    if (suc) this.sucursalesSel.set(suc.split(',').map((x) => x.trim()).filter(Boolean));
    // RE.20.1 — el lente lo fija la puerta. `data.lente` viene de la ruta (Costo por compra
    // abre en dinero); `?lente=` lo pisa, para que un link pegado en un chat llegue con el que
    // se compartió. Antes de la primera carga: si no, el primer viaje va con el lente que no es
    // y la tabla parpadea de un juego de columnas al otro.
    // [RE.35.4] Una sola vista, la completa: "El proceso" y "El dinero" mostraban la misma fila;
    // el dinero sólo agrega Ajuste, Neto y el total al pie. La ruta sólo decide el título.
    const deRuta = this.route.snapshot.data?.['lente'];
    this.lente.set('dinero');
    // `[RE.47]` La puerta que abre en «Por revisar» se llama por ese trabajo (antes «Costo por compra»).
    this.titulo = deRuta === 'dinero' ? 'Revisión de facturas' : 'Control de entradas · Listado';
    const est = qp.get('estado');
    if (est && this.estadoOpts.some((o) => o.value === est)) this.estadoSel.set(est as any);
    // [RE.35.5] La Bandeja manda. Un ?estado= de un link viejo se traduce; ?bandeja= gana.
    const ban = qp.get('bandeja');
    if (ban && ['revisar', 'auto', 'sin_cfdi_aun', 'pendiente', 'devueltas', 'validado', 'descartada', 'interna', 'todas'].includes(ban)) this.setBandejaInicial(ban);
    else if (est === 'rechazado') this.setBandejaInicial('devueltas');
    else if (est === 'pendiente' || est === 'validado' || est === 'descartada') this.setBandejaInicial(est);
    else if (est === 'por_validar') this.setBandejaInicial('revisar');
    else if (est !== null) this.setBandejaInicial('todas');
    else this.setBandejaInicial(deRutaDinero(this.route.snapshot.data) ? 'revisar' : 'pendiente');
    // RE.25 — se valida contra las opciones por la misma razón que `estado`: un valor inventado
    // en la URL tiene que ignorarse, no convertirse en un filtro vacío que parece "sin datos".
    // [RE.35.5] "Cuadre" salió de la barra (lo juzga el expediente). Un ?cuadre= viejo NO se aplica:
    // filtraría la lista sin un control visible que lo diga.
    // `[DM.19]` Misma validación: "mandame las 5,820 que no son del CEDIS" tiene que ser un link.
    // [RE.35.4] "Plaza" salió de la barra (la sucursal ya filtra; "de otra plaza" queda como etiqueta
    // en la fila). Un ?plaza= viejo NO se aplica: filtraría la lista sin un control visible que lo diga.
    // `[RE.29]` El periodo, ANTES de la primera carga: si se leyera después, el primer viaje
    // sale con el carril del proceso y la tabla salta de un universo al otro. `fromIso` devuelve
    // `null` ante basura, así que un `?from=ayer` se ignora en vez de convertirse en un filtro
    // vacío que parece "no hay datos".
    // `[RE.91]` La puerta de Revisión abre en los últimos 7 días; lo que manda la URL (y los links que
    // cuentan toda la historia) en `periodoInicial`, con su prueba.
    this.puertaRevision = deRuta === 'dinero';
    const per = periodoInicial(qp, this.puertaRevision);
    if (per.modo === 'rapido') {
      const r = datePresetRange(per.clave);
      if (r) { this.preset.set(per.clave); this.dateFrom.set(r.from); this.dateTo.set(r.to); }
    } else if (per.modo === 'rango') {
      this.dateFrom.set(this.fromIso(per.from));
      this.dateTo.set(this.fromIso(per.to));
    }
    this.load();
    // RE.10 — WS near-real-time: el watcher del backend avisa cuando llegan órdenes nuevas.
    this.grSocket.connect();
    this.grSocket.newReceipts$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((e) => {
      this.newCount.update((c) => c + e.count);
      const first = e.sample?.[0];
      this.toast.add({ severity: 'info', summary: `${e.count} orden(es) de entrada nueva(s)`, detail: first ? (first.proveedor || `${first.sucursal}/${first.folio}`) : 'Actualiza para verlas' });
    });
    this.destroyRef.onDestroy(() => this.grSocket.disconnect());
  }

  /**
   * Aplica las nuevas: recarga la lista y limpia el contador del pill.
   *
   * `[RE.19]` — **vuelve a la página 1**. El pill lo dispara el watcher del ERP: las órdenes
   * que anuncia son las más nuevas, y con el orden por reciente entran arriba. Recargar sin
   * volver al principio dejaba al usuario en la página 4 mirando lo de la semana pasada
   * después de haber hecho clic en "3 nuevas".
   */
  applyNew(): void { this.newCount.set(0); this.page.set(1); this.load(); }

  /**
   * `[RE.25]` En el lente de **dinero** la pregunta es *"¿este documento cuadra?"*, así que la
   * tira muestra el reparto del cuadre. En **proceso** la pregunta sigue siendo *"¿tengo el
   * papel?"* y los KPIs no cambian: son dos preguntas distintas sobre las mismas filas, y
   * mostrar los seis números a la vez no contesta ninguna.
   *
   * `No se leyó` va aparte de `Por revisar` porque son dos trabajos: uno se re-escanea, el otro
   * se audita. Y va en tono neutro, no de alerta — el proveedor no hizo nada mal.
   */
  /**
   * `[DM.19]` — el chip de PLAZA. Devuelve `null` cuando la compra es de esta misma sucursal:
   * esa es la mayoría y no aporta nada verla repetida.
   *
   * Tres casos que NO se mezclan:
   *   · nombrada        → el ERP la dice y la evidencia alcanza para resolverla.
   *   · sin resolver    → el ERP la nombra (p.ej. "COMPRA PROVEEDOR YURECUARO") pero hay poca
   *                       evidencia; se muestra **lo que el ERP escribió**, no una deducción.
   *   · sin declarar    → el documento no dice de quién es. ⛔ No es "del CEDIS".
   */
  plazaChip(c: EntradaRow): { texto: string; tono: 'ajena' | 'sin'; icon: string; tip: string } | null {
    const v = c.plaza_veredicto;
    if (!v || v === 'propio') return null;
    if (v === 'otra_plaza' || v === 'otra_plaza_sin_nombre') {
      const nombre = c.plaza_nombre || c.plaza_centro || 'otra plaza';
      const testigo = c.plaza_testigo && c.plaza_concuerdan === false
        ? ` La referencia del proveedor dice ${c.plaza_testigo}.`
        : '';
      return {
        texto: nombre, tono: 'ajena', icon: 'pi-arrow-right-arrow-left',
        tip: `Esta compra no es de esta sucursal. El centro de compra de Kepler dice `
          + `"${c.plaza_centro || nombre}".${testigo}`,
      };
    }
    return {
      texto: 'Plaza sin declarar', tono: 'sin', icon: 'pi-question-circle',
      tip: 'El documento no dice a qué plaza corresponde. No significa que sea de esta sucursal: '
        + 'el centro de compra casi no se llenaba antes de febrero de 2026.',
    };
  }

  kpiItems(r: EntradasReport): MetricStripItem[] {
    if (this.dinero()) {
      return [
        { label: 'Entradas', value: r.kpis.entradas },
        { label: 'Cuadran', value: r.kpis.cuadran ?? 0, tone: 'ok' },
        // [PQ.157] AUD-DAT.35: la bandeja «Por revisar» cuenta lo que el expediente manda a revisar; esta tarjeta cuenta las
        // recibidas cuyo importe no cuadra. Con el mismo nombre publicaban 1,253 y 979 en la misma pantalla.
        { label: 'No cuadra el importe', value: r.kpis.por_revisar ?? 0, tone: 'warn' },
        { label: 'No se leyó', value: r.kpis.sin_datos ?? 0 },
        { label: '$ por comprobar', value: this.moneyShort(r.kpis.monto_pendiente), tone: 'warn' },
      ];
    }
    return [
      { label: 'Entradas', value: r.kpis.entradas },
      { label: 'Con remisión', value: r.kpis.con_comprobante, tone: 'ok' },
      { label: 'Validadas', value: r.kpis.validados, tone: 'ok' },
      { label: '$ por comprobar', value: this.moneyShort(r.kpis.monto_pendiente), tone: 'warn' },
      // `[DM.19]` Van SIEMPRE, aunque no se esté filtrando por plaza: el CEDIS cargaba
      // $219,380,811 de otras siete plazas y nada en pantalla lo decía. Y el hueco va aparte,
      // nunca sumado a lo propio — es un vacío de datos, no un veredicto (ADR-056).
      ...(r.kpis.plaza_ajena ? [{
        label: 'De otra plaza', value: this.moneyShort(r.kpis.monto_plaza_ajena), tone: 'warn' as const,
      }] : []),
      ...(r.kpis.plaza_sin_declarar ? [{
        label: 'Plaza sin declarar', value: this.moneyShort(r.kpis.monto_plaza_sin_declarar),
      }] : []),
    ];
  }

  /**
   * `[RE.90]` Salir del buscador busca SÓLO si el término cambió. Antes, cada salida —también la de
   * quien sólo pasaba con Tab hacia la lista— volvía a pedirla (1,037 ms promedio en prod) y, al
   * rehacer las filas, el foco caía al inicio de la página: con el teclado no se llegaba a la fila 8.
   */
  queue() {
    // Lo armado por una salida anterior se cancela SIEMPRE: si se volvió al término ya buscado, ese
    // temporizador recargaría (y saltaría a la página 1) por nada.
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if ((this.search || '') === this.buscado) return;
    this.timer = setTimeout(() => { this.page.set(1); this.load(); }, 300);
  }
  /** `[RE.75]` Enter en el buscador: un término nuevo se busca desde la página 1, igual que `queue()`. */
  buscarAhora() { this.page.set(1); this.load(); }
  /** `[RE.75]` Hay entradas fuera de esta página: «Aprobar N» y «Siguiente» sólo ven la página. */
  readonly hayOtrasPaginas = computed(() => (this.report()?.total ?? 0) > this.rows().length);

  // ── RE.17.5: filtros que la pantalla decía tener y no mandaba ────────────────
  /**
   * `?suc=03` llega desde el "ver todo" del Centro de control y esta pantalla lo **ignoraba**:
   * el link prometía la sucursal filtrada y caías en las primeras 300 de la red entera. Ahora
   * viaja como `warehouse_codes` (el server igual lo intersecta con el alcance).
   */
  /** [RE.35.4] Selección múltiple: vacía = todas las sucursales que la persona puede ver. */
  readonly sucursalesSel = signal<string[]>([]);
  titulo = 'Revisión de facturas';
  /**
   * `[RE.25]` — el cuadre del documento. `sin_evidencia` NO se ofrece acá: para eso ya está
   * `Estado = Pendientes`, y dos controles que contestan lo mismo con nombres distintos es la
   * forma más rápida de que nadie confíe en ninguno.
   */
  readonly cuadreSel = signal<string | null>(null);
  /**
   * `[RE.29]` — **el periodo.** `from`/`to` existían en el contrato del endpoint desde RE.13.0
   * y se aplican tanto a las filas como a los KPIs (`kpiBase`), pero esta pantalla nunca los
   * mandaba: la única ventana era el botón de rezago. Un mes cerrado no se podía pedir.
   *
   * Se guardan como `Date` (lo que habla el `p-datepicker`) y viajan como `YYYY-MM-DD`. La
   * conversión es **local y a mano** (`toIso`) y no `toISOString()`: ése pasa por UTC y en MX
   * (−06:00) le resta un día a toda fecha elegida. Misma trampa que LC.16 encontró en el TXT.
   */
  readonly dateFrom = signal<Date | null>(null);
  readonly dateTo = signal<Date | null>(null);
  readonly preset = signal<string>('');
  readonly presetOpts = DATE_PRESET_OPTIONS;
  /** ¿Hay periodo puesto a mano? Si lo hay, MANDA sobre el carril (ver `carril()`). */
  readonly rango = computed(() => !!(this.dateFrom() || this.dateTo()));

  /**
   * El carril que se le pide al server. Con un periodo explícito va `todo`, y no es un detalle:
   * `al_dia` clava un `receipt_date >= reception_start` en el backend, así que pedir enero
   * mientras el carril sigue en `al_dia` devuelve **cero filas sin decir por qué** — el
   * calendario mostraría enero y la tabla agosto en adelante. El rango explícito es el que el
   * usuario ve; el carril es el default de cuando no eligió nada.
   */
  private carril(): 'al_dia' | 'rezago' | 'todo' {
    if (this.rango()) return 'todo';
    return this.rezago() ? 'rezago' : 'al_dia';
  }

  /** `Date` → `YYYY-MM-DD` local (sin correr por TZ). */
  private toIso(d: Date | null): string | undefined {
    if (!d) return undefined;
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${mm}-${dd}`;
  }
  /** `YYYY-MM-DD` → `Date` local. */
  private fromIso(s: string | null): Date | null {
    if (!s) return null;
    const [y, m, d] = s.split('-').map(Number);
    return y && m && d ? new Date(y, m - 1, d) : null;
  }

  /**
   * `[RE.29]` — **la ventana, dicha.** RE.19 puso la bajada "desde el {arranque}" porque una
   * orden de julio que no aparece se lee como dato faltante. Con un periodo a mano esa frase
   * pasaba a ser falsa, y una pantalla que declara una ventana y usa otra es peor que una que
   * no declara nada.
   */
  readonly ventanaTexto = computed(() => {
    const f = this.toIso(this.dateFrom()), t = this.toIso(this.dateTo());
    if (f && t) return `del ${f} al ${t}`;
    if (f) return `desde el ${f}`;
    if (t) return `hasta el ${t}`;
    const cfg = this.report()?.settings;
    if (!cfg) return '';
    return this.rezago() ? `anterior al ${cfg.reception_start}` : `desde el ${cfg.reception_start}`;
  });

  onDate(which: 'from' | 'to', v: Date | null): void {
    (which === 'from' ? this.dateFrom : this.dateTo).set(v);
    this.preset.set(''); // tocar una fecha a mano deja de ser un preset
    this.page.set(1); this.syncUrl(); this.load();
  }

  /** Rango rápido: fija Desde/Hasta de una. */
  onPreset(key: string | null): void {
    this.preset.set(key || '');
    const r = key ? datePresetRange(key) : null;
    // `showClear` manda `null`: limpiar el preset limpia el periodo, o el select diría "nada"
    // con un rango todavía puesto.
    if (!r) { this.limpiarPeriodo(); return; }
    this.dateFrom.set(r.from); this.dateTo.set(r.to);
    this.page.set(1); this.syncUrl(); this.load();
  }

  limpiarPeriodo(): void {
    this.dateFrom.set(null); this.dateTo.set(null); this.preset.set('');
    this.page.set(1); this.syncUrl(); this.load();
  }

  readonly rezago = signal(false);
  readonly page = signal(1);
  readonly pageSize = 100;
  /**
   * `[RE.19]` — **lo más reciente primero**, igual que Pendientes. Esta lista no mandaba `orden`
   * y se comía el default del servidor (antigüedad), así que una pantalla alimentada por el
   * watcher del ERP —que anuncia órdenes NUEVAS— abría mostrando lo más viejo. Con el orden por
   * reciente, lo que el pill anuncia entra arriba.
   *
   * El backend acota las fechas futuras al ordenar (`LEAST(receipt_date, current_date)` + los
   * futuros al final), así que la captura de CEDIS con fecha 29/12/2026 no se queda clavada
   * en el primer renglón para siempre.
   *
   * `[RE.20.2]` — el orden salió del filtro y se fue al **encabezado de la tabla**, que es donde
   * se ordena una lista de 875 filas y donde además alcanza proveedor y monto. El default no
   * cambia: sigue abriendo por lo más reciente.
   */
  readonly sort = signal<SortState<OrdenEntradas>>({ field: 'fecha', dir: 'desc' });
  readonly sortIcon = sortIcon;
  readonly ariaSort = ariaSort;

  /** El orden dicho en palabras, para el contador del pager (ver Captura de facturas). */
  readonly ordenTexto = computed(() => {
    const s = this.sort();
    if (s.field === 'proveedor') return s.dir === 'asc' ? 'por proveedor, A→Z' : 'por proveedor, Z→A';
    if (s.field === 'monto') return s.dir === 'asc' ? 'por monto, del más chico al más grande' : 'por monto, del más grande al más chico';
    return s.dir === 'asc' ? 'de la más vieja a la más reciente' : 'de la más reciente a la más vieja';
  });

  /** `inicial` por columna: en un monto el primer clic útil es lo más grande, en un nombre la A. */
  ordenarPor(field: OrdenEntradas, inicial: SortDir = 'desc'): void {
    this.sort.set(toggleSort(this.sort(), field, inicial));
    this.page.set(1); this.load();
  }

  private readonly alcance = computed(() => this.report()?.alcance?.sucursales ?? null);
  /**
   * ⭐ La regla vive en `sucursal-selector.ts`, con su prueba negativa. Estaba copiada a mano en
   * las TRES pantallas de entradas, idéntica — y por eso el mismo defecto estaba en las tres:
   * el selector desaparecía al elegir una sucursal, dejando el filtro puesto y sin forma de
   * soltarlo (ni recargando: viaja en la URL). Una regla repetida se arregla tantas veces como
   * copias tenga.
   */
  readonly variasSucursales = computed(() => ofrecerSelectorSucursal(this.alcance(), this.sucursalesSel()[0] ?? null));
  /**
   * `[RE.23]` El problema que resolvió el fallback y que sigue vigente: con alcance
   * `all` el server no manda lista, y el desplegable se armaba con las sucursales
   * Kepler nada más, así que Morelia —que sí entra en la lista, 331 recepciones en
   * el carril al día— no se podía aislar. Quien es de Morelia abría 1,493 renglones
   * de la red entera y sus 410 quedaban enterrados.
   *
   * `[ZN.2]` La lista ya NO sale de un array del bundle: sale de `me/scope`, que
   * incluye Morelia igual y además está recortado por el alcance de la persona.
   */
  /**
   * `[ZN.2]` Con alcance acotado, la lista la manda el REPORTE. Con alcance `all`
   * —o mientras el reporte no carga— sale de `me/scope`, **no del array del
   * bundle**: `NETWORK_BRANCHES` ofrecia las 9 sucursales de la red a cualquiera,
   * y ademas hacia que `null` significara dos cosas ("ves todo" y "todavia no
   * se") con el mismo resultado en pantalla. `misSucursales()` distingue: `null`
   * = no cargo (vacio), `[]` = no te toca ninguna.
   */
  readonly sucursalOpts = computed(() => {
    const a = this.alcance();
    if (a) return a.map((c) => ({ label: branchName(c) || c, value: c }));
    return (this.misSucursales() ?? []).map((o) => ({ label: o.label || branchName(o.value) || o.value, value: o.value }));
  });
  suc(code: string): string { return branchName(code) || code; }

  setSucursales(v: string[] | null) { this.sucursalesSel.set(v ?? []); this.page.set(1); this.syncUrl(); this.load(); }

  // ── [RE.35.4] Periodo: rápido, Rango y Rezago en UN control ──
  // `[RE.91]` «Desde el arranque» es una opción con nombre, no sólo el placeholder: en Revisión dejó de ser
  // el default (abre en 7 días) y hay que poder volver a él en un clic.
  readonly periodoOpts = [
    ...DATE_PRESET_OPTIONS,
    { label: 'Desde el arranque', value: PERIODO_ARRANQUE },
    { label: 'Rango…', value: 'rango' },
    { label: 'Rezago (antes del arranque)', value: 'rezago' },
  ];
  /** `[RE.91]` Esta pantalla entró por la puerta de Revisión (abre en 7 días); el Listado de Control no. */
  private puertaRevision = false;
  readonly periodoSel = computed(() => this.rezago() ? 'rezago' : (this.preset() || (this.rango() ? 'rango' : PERIODO_ARRANQUE)));
  readonly mostrarRango = computed(() => this.periodoSel() === 'rango');
  onPeriodo(v: string | null): void {
    if (v === 'rezago') { this.preset.set(''); this.setRezago(true); return; }
    if (this.rezago()) this.rezago.set(false);
    if (v === 'rango') { this.preset.set('rango'); return; } // se carga al elegir las fechas
    if (v === PERIODO_ARRANQUE) { this.limpiarPeriodo(); return; }
    this.onPreset(v);
  }

  // ── [RE.35.4] Hallazgo: qué hacer y con quién. Absorbe los filtros de Ajuste y de OC. ──
  // "Cobrar nota de crédito" y "Factura mal emitida" llegan con el veredicto en la lista.
  /** [RE.35.5] Hallazgos que calcula el expediente (con su conteo en la bandeja). */
  readonly hallazgoVer = signal<'' | HallazgoExp>('');
  readonly hallazgoOptsExp = computed(() => {
    const n = this.conteosBandeja()?.por_hallazgo;
    // `[RE.63]` Un conteo que el servidor no trae (respuesta anterior) no se dibuja como cero.
    const c = (k: HallazgoExp) => (n && n[k] != null ? ` · ${n[k]}` : this.conteosCargando() ? ' · …' : '');
    return [
      { label: 'Cobrar nota de crédito' + c('cobrar_nc'), value: 'cobrar_nc' },
      { label: 'Factura mal emitida (refacturar)' + c('mal_emitida'), value: 'mal_emitida' },
      { label: 'Nota de crédito ya aplicada' + c('nc_aplicada'), value: 'nc_aplicada' },
      // `[RE.63]` Dónde está la rebaja: la nota de un solo lado (el panel dice si cambia lo que se paga).
      { label: 'Nota sólo en el CFDI (Kepler no la aplicó)' + c('nc_solo_cfdi'), value: 'nc_solo_cfdi' },
      { label: 'Nota sólo en Kepler (falta su CFDI)' + c('nc_solo_kepler'), value: 'nc_solo_kepler' },
    ];
  });
  readonly hallazgoOptsTodas = computed(() => [this.hallazgoOpts[0], ...this.hallazgoOptsExp(), ...this.hallazgoOpts.slice(1)]);
  readonly hallazgoOpts = [
    { label: 'Cualquiera', value: '' },
    { label: 'Entrega incompleta (devolución en Kepler)', value: 'operativo' },
    { label: 'Sin orden de compra', value: 'sin_oc' },
    { label: 'Ajuste comercial (descuento, apoyo)', value: 'comercial' },
    { label: 'Con cualquier ajuste', value: 'con' },
    { label: 'Sin ajuste', value: 'sin' },
  ];
  readonly hallazgoSel = computed(() => this.hallazgoVer() || (this.ocSel() === 'sin' ? 'sin_oc' : (this.ajusteSel() || '')));
  setHallazgo(v: string | null): void {
    this.hallazgoVer.set('');
    if (v && (HALLAZGOS_EXP as readonly string[]).includes(v)) { this.ajusteSel.set(''); this.ocSel.set(''); this.hallazgoVer.set(v as HallazgoExp); }
    else if (v === 'sin_oc') { this.ajusteSel.set(''); this.ocSel.set('sin'); }
    else { this.ocSel.set(''); this.ajusteSel.set((v || '') as '' | 'con' | 'sin' | 'operativo' | 'comercial'); }
    this.page.set(1); this.load();
  }

  /** Las fuentes al día, en el título de la píldora (la tira completa sólo sale si alguna se atrasa). */
  frescuraTitulo(): string {
    return this.frescura().map((f) => `${this.etiquetaFuente(f.source_branch)} ${f.dias === 0 ? 'hoy' : f.dias === 1 ? 'ayer' : 'hace ' + f.dias + ' d'}`).join(' · ');
  }

  // ── [RE.35.5] Bandeja: Estado + Cuadre en uno ──
  readonly bandejaSel = signal<string>('revisar');
  readonly bandejaOpts = computed(() => {
    const e = this.conteosBandeja()?.por_cubo;
    const k = this.report()?.kpis;
    const n = (v: number | undefined) => (v == null ? '' : ` · ${v}`);
    // `[RE.51]` Mientras llegan los conteos del expediente: «…», nunca un cero.
    const ne = (v: number | undefined) => (v == null && this.conteosCargando() ? ' · …' : n(v));
    return [
      { label: 'Por revisar' + ne(e?.revisar), value: 'revisar' },
      { label: 'Pasan solas' + ne(e?.auto), value: 'auto' },
      { label: 'Sin CFDI aún' + ne(e?.sin_cfdi_aun), value: 'sin_cfdi_aun' },
      { label: 'Sin papel' + n(k ? Math.max(0, k.entradas - k.con_comprobante) : undefined), value: 'pendiente' },
      // `[RE.83]` Lo devuelto a la sucursal y sin papel nuevo. Antes no tenía bandeja: no se encontraba.
      { label: 'Devueltas' + n(k?.rechazados), value: 'devueltas' },
      { label: 'Validadas' + n(k?.validados), value: 'validado' },
      { label: 'Descartadas', value: 'descartada' },
      // `[RE.87]` El proveedor es la propia empresa: no llevan factura y no cuentan en ninguna bandeja de trabajo.
      { label: 'Internas' + n(k?.internas), value: 'interna' },
      { label: 'Todas', value: 'todas' },
    ];
  });
  /** La bandeja se traduce al estado del trámite que entiende el servidor (+ el veredicto). */
  private setBandejaInicial(v: string) {
    this.bandejaSel.set(v);
    this.cuadreSel.set(null);
    const estado = v === 'pendiente' || v === 'validado' || v === 'descartada' || v === 'interna' ? v
      : v === 'devueltas' ? 'rechazado'
      : v === 'todas' ? '' : 'por_validar';
    this.estadoSel.set(estado as Exclude<EntradasQuery['estado'], undefined>);
  }
  setBandeja(v: string) { this.setBandejaInicial(v || 'todas'); this.page.set(1); this.syncUrl(); this.load(); }
  cuboTexto(c: string): string {
    return ({ auto: 'Pasa sola', revisar: 'Revisar', sin_cfdi_aun: 'Sin CFDI aún', sin_documento: 'Sin papel', fuera_de_alcance: 'Fuera de alcance' } as Record<string, string>)[c] ?? c;
  }
  hallazgoTexto(h: string): string {
    return ({ cobrar_nc: 'Cobrar NC', mal_emitida: 'Mal emitida', incompleta: 'Incompleta', sin_oc: 'Sin OC', nc_aplicada: 'NC aplicada', comercial: 'Comercial',
      nc_solo_cfdi: 'NC sólo en CFDI', nc_solo_kepler: 'NC sólo en Kepler' } as Record<string, string>)[h] ?? h;
  }

  // ── [RE.35.4] Soltar la factura en la barra: abre la carga ya con el archivo como FACTURA ──
  readonly draggingBarra = signal(false);
  /** Mientras es true, lo que se suelta en el paso 1 es la factura (no la orden de entrada). */
  private desdeBarra = false;
  onDragOverBarra(ev: DragEvent) { ev.preventDefault(); if (!this.draggingBarra()) this.draggingBarra.set(true); }
  onDragLeaveBarra(ev: DragEvent) {
    const sale = ev.relatedTarget as Node | null;
    if (sale && (ev.currentTarget as HTMLElement).contains(sale)) return;
    this.draggingBarra.set(false);
  }
  async soltarEnBarra(ev: DragEvent) {
    ev.preventDefault();
    this.draggingBarra.set(false);
    const files = ev.dataTransfer?.files ? Array.from(ev.dataTransfer.files) : [];
    if (!files.length) return;
    // [RE.35.7] Dos o más PDF = varias recepciones: van a la captura por lote. Si son sólo FOTOS, se
    // conserva lo de antes (las páginas de UNA factura se juntan en un PDF); para varias facturas en
    // foto está el botón «Varias».
    if (files.length > 1 && this.canManage() && !files.every((f) => esImagen(f))) { this.abrirCapturaLote(files); return; }
    this.openAttachPhotoFirst();
    this.desdeBarra = true;
    await this.agregarArchivos(files);
  }

  // ── [RE.35.7] Captura por lote ──
  readonly showCapturaLote = signal(false);
  /** Lo soltado en la barra; cada arreglo nuevo lo agrega la captura una vez. */
  readonly archivosLote = signal<File[] | null>(null);
  abrirCapturaLote(files: File[] | null = null): void {
    this.archivosLote.set(files);
    this.showCapturaLote.set(true);
  }
  onCapturaLoteVisible(v: boolean): void {
    this.showCapturaLote.set(v);
    if (!v) this.archivosLote.set(null);
  }
  /** Del resumen del lote a la bandeja donde quedaron las que no pasaron solas. */
  verPorRevisarLote(): void {
    this.onCapturaLoteVisible(false);
    this.setBandeja('revisar');
  }

  /** PDF tal cual; si hay fotos, se juntan en UN PDF (regla: un expediente, un archivo). */
  private async agregarArchivos(files: File[]) {
    let prep: { listos: File[]; fotos: number; otros: File[] };
    try { prep = await prepararArchivos(files); }
    catch { this.attachError.set('No se pudieron juntar las fotos en un PDF. Prueba con un PDF.'); return; }
    if (!prep.listos.length) { this.attachError.set('Sube un PDF o fotos de la factura.'); return; }
    for (const f of prep.listos) await this.addOne(f);
    if (prep.otros.length) this.attachError.set(`Se ignoraron ${prep.otros.length} archivo(s) que no son PDF ni foto.`);
  }
  /**
   * `[RE.29]` — entrar al rezago SUELTA el periodo puesto a mano. Son dos formas de decir la
   * misma cosa (qué ventana mirar) y dejar las dos puestas las intersecta en silencio: el
   * rezago es "antes del arranque" y cualquier rango del proceso vivo es posterior, o sea cero
   * filas sin explicación. El botón ya no se ofrece con rango activo; esto cubre el resto.
   */
  setRezago(v: boolean) {
    this.rezago.set(v);
    if (v && this.rango()) { this.dateFrom.set(null); this.dateTo.set(null); this.preset.set(''); }
    this.page.set(1); this.syncUrl(); this.load();
  }
  irPagina(n: number) { this.page.set(Math.max(1, n)); this.load(); }
  desde(): number { const r = this.report(); return !r || r.total === 0 ? 0 : (this.page() - 1) * this.pageSize + 1; }
  hasta(): number { const r = this.report(); return !r ? 0 : Math.min(r.total, this.page() * this.pageSize); }

  private syncUrl(): void {
    this.router.navigate([], {
      relativeTo: this.route,
      // RE.20.1 — el lente viaja en la URL para que el link se pueda pegar. `proceso` es el
      // default, así que se omite y la URL no se ensucia con lo que ya es implícito.
      queryParams: {
        suc: this.sucursalesSel().join(',') || null, lente: null,
        // RE.25 — el cuadre viaja en la URL para que "mandame las 44 que no se leyeron" sea un
        // link que se pega en un chat, igual que el resto de los lentes de esta pantalla.
        cuadre: null,
        bandeja: this.bandejaSel() || null,
        plaza: null,
        // `[RE.29]` El periodo, en la URL. DESIGN.md §Ing.UI: en Operations el rango de fechas
        // vive en query params — sin eso, F5 pierde el mes que estabas mirando y "mandame agosto"
        // no es un link. Los nombres son los del endpoint (`from`/`to`), como en costo-neto.
        // `[RE.91]` Un rango rápido viaja como su clave (`periodo=d7`), no con fechas que caducan; y
        // «desde el arranque» se escribe en Revisión, donde ya no es el default.
        ...periodoEnUrl({ preset: this.preset(), from: this.toIso(this.dateFrom()), to: this.toIso(this.dateTo()),
          rezago: this.rezago(), puertaRevision: this.puertaRevision }),
      },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  // ── `[RE.51]` Los conteos de la Bandeja, aparte de la lista ─────────────────────────────
  // Sin filtrar por Bandeja ni Hallazgo, la lista pide el expediente SÓLO de su página (medido: el
  // lote completo eran ~5 s de 5.3 en frío) y los conteos llegan en una segunda petición. Mientras
  // tanto las pestañas dicen «…»: no un cero, ni los conteos de 100 renglones.
  readonly conteosExp = signal<EntradasReport['expediente']>(null);
  readonly conteosCargando = signal(false);
  private conteosPedido = 0;
  /** Los conteos vigentes: los que trajo la lista (lote completo) o los de la petición aparte. */
  readonly conteosBandeja = computed(() => this.report()?.expediente ?? this.conteosExp());

  private cargarConteos(q: EntradasQuery): void {
    const pedido = ++this.conteosPedido;
    this.conteosExp.set(null);
    this.conteosCargando.set(true);
    this.svc.list({ ...q, expediente_lote: 'todo', page: 1, pageSize: 1 })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        // Una respuesta de una consulta anterior no pisa la vigente.
        next: (r) => { if (pedido !== this.conteosPedido) return; this.conteosExp.set(r.expediente ?? null); this.conteosCargando.set(false); },
        error: () => { if (pedido === this.conteosPedido) this.conteosCargando.set(false); },
      });
  }

  load() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    this.loading.set(true);
    this.error.set(null);
    // `[RE.90]` Un término nuevo se busca desde la página 1 venga de donde venga la carga (también la
    // que sigue a validar o devolver mientras se escribía), y queda anotado: salir del buscador ya no
    // vuelve a pedir lo mismo (ver `queue()`).
    const termino = this.search || '';
    if (termino !== this.buscado) this.page.set(1);
    this.buscado = termino;
    const pedido = ++this.listaPedido;
    const q = this.consultaLista();
    const porPagina = q.lente === 'dinero' && !q.bandeja && !q.hallazgo;
    if (porPagina) this.cargarConteos(q);
    else { this.conteosPedido++; this.conteosExp.set(null); this.conteosCargando.set(false); }
    this.svc.list({ ...q, ...(porPagina ? { expediente_lote: 'pagina' as const } : {}) })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        // `[RE.90]` Una respuesta de una consulta anterior no pisa la vigente (como `cargarConteos`):
        // antes, salir del buscador la volvía a pedir y eso tapaba la carrera; ya no.
        next: (r) => { if (pedido !== this.listaPedido) return; this.report.set(r); this.cargadoAt.set(Date.now()); this.loading.set(false); },
        error: () => { if (pedido !== this.listaPedido) return; this.error.set('No se pudieron cargar las entradas.'); this.loading.set(false); },
      });
  }

  /** La consulta de la lista, tal como la arman los filtros de la pantalla. */
  private consultaLista(): EntradasQuery {
    return {
      estado: this.estadoSel() || undefined,
      search: this.search || undefined,
      warehouse_codes: this.sucursalesSel().length ? this.sucursalesSel() : undefined,
      cuadre: (this.cuadreSel() || undefined) as EntradasQuery['cuadre'],
      // `[RE.29]` El periodo. Va junto con el carril que le corresponde (ver `carril()`): con
      // rango explícito el carril se abre a `todo`, o el propio backend se comería el rango.
      from: this.toIso(this.dateFrom()),
      to: this.toIso(this.dateTo()),
      carril: this.carril(),
      // RE.20.2 — server-paginada: el orden viaja y la lista se recarga. Ordenar las 100 filas
      // de enfrente no ordena las 875.
      ...serverSortParams(this.sort()),
      // RE.20.1 — el lente. En `proceso` el server no paga el join de ajustes.
      lente: this.lente(),
      ajuste: this.dinero() ? (this.ajusteSel() || undefined) : undefined,
      con_oc: this.dinero() ? (this.ocSel() || undefined) : undefined,
      bandeja: (['auto', 'revisar', 'sin_cfdi_aun'].includes(this.bandejaSel()) ? this.bandejaSel() : undefined) as EntradasQuery['bandeja'],
      hallazgo: (this.hallazgoVer() || undefined) as EntradasQuery['hallazgo'],
      page: this.page(),
      pageSize: this.pageSize,
    };
  }

  // ── Descarte de captura (DESIGN §Leyes 8) ────────────────────────────────────
  // Un modal de captura ACTIVA nunca descarta en silencio: ni por el botón Cancelar,
  // ni por la ✕, ni por Escape. La fricción es PROPORCIONAL — si no hay nada
  // capturado, cierra directo (preguntar de gratis también es mal diseño).

  /** Hay trabajo real que se perdería: hojas subidas, OCR corrido, tipos asignados a mano. */
  readonly attachDirty = computed(() => this.attachFiles().length > 0);
  /** Motivo tecleado que se perdería. */
  private rejectDirty(): boolean { return !!this.rejectMotivo.trim() || !!this.rejectCodigo(); }

  private askDiscard(detail: string, onDiscard: () => void) {
    this.confirm.confirm({
      header: '¿Descartar la captura?',
      message: detail,
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: 'Sí, descartar',
      rejectLabel: 'Seguir capturando',
      acceptButtonStyleClass: 'p-button-danger',
      accept: onDiscard,
    });
  }

  /** Cancelar / ✕ / Escape del diálogo de adjuntar. */
  closeAttach() {
    if (!this.attachDirty()) { this.showAttach.set(false); return; }
    const n = this.attachFiles().length;
    this.askDiscard(
      `Se perderán ${n === 1 ? 'la hoja adjunta' : 'las ' + n + ' hojas adjuntas'} y su lectura de OCR. Los archivos ya subidos no quedan ligados a ninguna entrada.`,
      () => this.showAttach.set(false),
    );
  }

  /** Cancelar / ✕ / Escape del diálogo de rechazo. */
  closeReject() {
    if (!this.rejectDirty()) { this.showReject.set(false); return; }
    this.askDiscard('Se perderá el motivo del rechazo que escribiste.', () => this.showReject.set(false));
  }

  /** PrimeNG no trae un evento cancelable de cierre → interceptamos el cambio de
   *  visibilidad: si el cierre viene de la ✕ o de Escape con captura sucia, lo
   *  revertimos y pedimos confirmación. */
  onAttachVisible(v: boolean) { if (v) this.showAttach.set(true); else if (this.attachDirty()) this.closeAttach(); else this.showAttach.set(false); }
  onRejectVisible(v: boolean) { if (v) this.showReject.set(true); else if (this.rejectDirty()) this.closeReject(); else this.showReject.set(false); }

  openAttach(c: EntradaRow) {
    this.desdeBarra = false;
    this.photoFirst.set(false);
    this.attachTarget.set(c);
    this.resetAttach();
    this.attachStep.set(2); // ya hay entrada: directo a los documentos
    this.showAttach.set(true);
  }

  /** Foto-primero: sin entrada; se enlaza por el OCR de la Aplica Orden Entrada (o manual). */
  openAttachPhotoFirst() {
    this.desdeBarra = false;
    this.photoFirst.set(true);
    this.attachTarget.set(null);
    this.resetAttach();
    this.attachStep.set(1); // paso 1: solo la Aplica Orden Entrada
    this.showAttach.set(true);
  }

  /** Paso 1 → 2: basta con la entrada IDENTIFICADA (por folio). La orden de entrada es opcional. */
  continuar() { if (this.attachTarget()) this.attachStep.set(2); }
  backToStep1() { this.attachStep.set(1); }

  private resetAttach() {
    this.attachFiles.set([]);
    this.ocrForm = {};
    this.ocrRun.set(false);
    this.ocrLoading.set(false);
    this.matching.set(false);
    this.matchCandidates.set(null);
    this.manualSearch = '';
    this.attachError.set('');
  }

  /** Multi-archivo: acumula todas las hojas elegidas (lo normal son 3–4).
   *  Secuencial: garantiza que la 1ª elegida quede como ★ (Aplica Orden Entrada). */
  async onFiles(ev: Event) {
    const input = ev.target as HTMLInputElement;
    const picked = input.files ? Array.from(input.files) : [];
    input.value = ''; // permite volver a elegir el mismo archivo
    await this.agregarArchivos(picked);
  }

  // RE.7 — arrastrar el PDF y que corra el OCR solo (reusa el mismo pipeline que onFiles).
  readonly dragging = signal(false);
  onDragOver(ev: DragEvent) { ev.preventDefault(); ev.stopPropagation(); if (!this.dragging()) this.dragging.set(true); }
  onDragLeave(ev: DragEvent) { ev.preventDefault(); ev.stopPropagation(); this.dragging.set(false); }
  async onDrop(ev: DragEvent) {
    ev.preventDefault(); ev.stopPropagation();
    this.dragging.set(false);
    const files = ev.dataTransfer?.files ? Array.from(ev.dataTransfer.files) : [];
    await this.agregarArchivos(files); // [RE.35.4] PDF o fotos (las fotos se juntan en un PDF)
  }

  private async addOne(file: File) {
    if (file.size > 20 * 1024 * 1024) { this.attachError.set(`"${file.name}" supera 20 MB.`); return; }
    this.attachError.set('');
    let dataUri: string;
    try { dataUri = await this.fileToDataUri(file); }
    catch { this.attachError.set(`No se pudo leer "${file.name}".`); return; }
    // Anti-hoja-duplicada (misma sesión): hash del contenido; si ya está en la lista, no la agrega.
    const hash = await this.sha256Hex(dataUri.replace(/^data:[^,]*,/, ''));
    if (hash && this.attachFiles().some((f) => f.sha256 === hash)) {
      this.attachError.set(`"${file.name}" ya está en la lista (misma hoja).`);
      return;
    }
    const kind: 'image' | 'pdf' = dataUri.startsWith('data:application/pdf') ? 'pdf' : 'image';
    const id = ++this.fileSeq;
    // El ENFOQUE es la FACTURA: el 1er archivo default = factura/remisión (★, la que cuadra
    // contra Kepler). La orden de entrada queda como slot opcional posterior. EXCEPCIÓN: el drop
    // del PASO 1 (foto-primero) es específicamente la orden de entrada → rol orden_entrada + auto-enlace.
    const step1Oe = this.photoFirst() && this.attachStep() === 1 && !this.desdeBarra;
    const roleSeq = this.srcKind() === 'wincaja'
      ? ['remision', 'orden_entrada', 'ticket']
      : ['factura', 'orden_entrada'];
    this.attachFiles.update((l) => {
      const primary = !l.some((f) => f.primary);
      const af: AttachFile = {
        id, name: file.name, dataUri, kind,
        role: step1Oe ? 'orden_entrada' : (roleSeq[l.length] || 'evidencia'),
        uploaded: null, uploading: false, failed: false, primary,
        sha256: hash || undefined, ocrLoading: true,
      };
      return l.concat(af);
    });
    this.uploadOne(id);
    this.runFileOcr(id); // TODAS las hojas se leen con OCR (la ★ además enlaza la entrada)
  }

  /** SHA-256 hex del contenido (para el anti-duplicado del lado cliente). */
  private async sha256Hex(text: string): Promise<string> {
    try {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
      return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
    } catch { return ''; } // sin secure context: el dedup por hash lo cubre el server
  }

  /** Suelta el base64 solo cuando la hoja ya se subió Y se leyó (no la ★). Así no se retiene en el teléfono. */
  private maybeDropBase64(id: number) {
    const f = this.attachFiles().find((x) => x.id === id);
    if (f && f.uploaded && f.ocrDone && !f.primary && f.dataUri) this.patch(id, { dataUri: '' });
  }

  /** Imagen → JPEG reducido (lado mayor ≤1920px, ~0.82) como data URI; el PDF se lee
   *  tal cual. Recorta el payload de fotos de cámara (evita 413) y acelera el OCR.
   *  Si la reducción falla, cae a leer el original (el backend acepta hasta 32mb). */
  private async fileToDataUri(file: File): Promise<string> {
    const readRaw = () => new Promise<string>((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result || ''));
      r.onerror = () => rej(r.error || new Error('read'));
      r.readAsDataURL(file);
    });
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    if (isPdf) return readRaw();
    try {
      const bmp = await createImageBitmap(file);
      const maxDim = 1920, quality = 0.82;
      const ratio = Math.min(1, maxDim / Math.max(bmp.width, bmp.height));
      const w = Math.round(bmp.width * ratio), h = Math.round(bmp.height * ratio);
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('sin contexto 2D');
      ctx.drawImage(bmp, 0, 0, w, h);
      bmp.close();
      return canvas.toDataURL('image/jpeg', quality);
    } catch {
      return readRaw();
    }
  }

  private patch(id: number, p: Partial<AttachFile>) {
    this.attachFiles.update((l) => l.map((f) => (f.id === id ? { ...f, ...p } : f)));
  }

  private uploadOne(id: number) {
    const af = this.attachFiles().find((f) => f.id === id);
    if (!af) return;
    this.patch(id, { uploading: true, failed: false });
    this.svc.uploadFile(af.dataUri, af.role).pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (up) => { this.patch(id, { uploaded: up, uploading: false }); this.maybeDropBase64(id); },
        error: () => this.patch(id, { uploading: false, failed: true }),
      });
  }
  retryUpload(f: AttachFile) { this.uploadOne(f.id); }
  setRole(f: AttachFile, role: string) { this.patch(f.id, { role }); }

  setPrimary(f: AttachFile) {
    this.attachFiles.update((l) => l.map((x) => ({ ...x, primary: x.id === f.id })));
    const cur = this.attachFiles().find((x) => x.id === f.id);
    if (cur?.dataUri) { this.runFileOcr(f.id); }
    else {
      // base64 ya soltado: reusa el OCR por-archivo ya leído para el cuadre/enlace.
      this.ocrForm = { folio: f.ocrFolio ?? null, total: f.ocrTotal ?? null, fecha: f.ocrFecha ?? null, rfc: f.ocrRfc ?? null, ocr_status: f.ocrDone ? 'ok' : 'ilegible' };
      this.ocrRun.set(true); this.afterOcrMatch();
    }
  }

  removeFile(f: AttachFile) {
    this.attachError.set('');
    const wasPrimary = f.primary;
    this.attachFiles.update((l) => l.filter((x) => x.id !== f.id));
    if (wasPrimary) {
      const next = this.attachFiles()[0];
      if (next) this.setPrimary(next);
      else { this.ocrRun.set(false); this.ocrForm = {}; }
    }
  }

  /** OCR de UNA hoja: guarda su folio/total propio + detecta duplicado (misma hoja o folio ya
   *  subido). Si es la ★, además alimenta el cuadre y enlaza la entrada (foto-primero). */
  private runFileOcr(id: number) {
    const f = this.attachFiles().find((x) => x.id === id);
    if (!f) return;
    if (!f.dataUri) { this.patch(id, { ocrLoading: false, ocrDone: true }); return; }
    this.patch(id, { ocrLoading: true });
    if (f.primary) this.ocrLoading.set(true);
    // `[RE.42]` Con la entrada destino ya elegida, el servidor decide el duplicado con su proveedor.
    const t = this.attachTarget();
    this.svc.ocr(f.dataUri, f.role, t ? { sucursal: t.sucursal, folio: t.folio } : null).pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          // Sólo frena lo PROBADO; una entrada que Kepler borró (RE.31) nunca frena. Antes esta
          // pantalla bloqueaba cualquier `duplicate`, a diferencia de las otras dos.
          const frena = duplicadoBloquea(r.duplicate);
          this.patch(id, {
            ocrLoading: false, ocrDone: true,
            ocrFolio: r.folio ?? null, ocrTotal: r.total ?? null, ocrSubtotal: r.subtotal ?? null, ocrFecha: r.fecha ?? null, ocrRfc: r.rfc ?? null,
            ocrDocs: (r.documents_present ?? []).map((d) => d.type), ocrDocsDetail: r.documents_present ?? [],
            sha256: r.sha256 || f.sha256, dup: frena ? r.duplicate : null,
            dupAviso: duplicadoAvisa(r.duplicate) ? duplicadoMensaje(r.duplicate!) : null,
          });
          if (frena) this.attachError.set(this.dupMsg(f.name, r.duplicate!));
          // [RE.35.4] Lo soltado en la barra entra como factura; si el OCR dice que es SÓLO la orden de
          // entrada de Kepler (nuestra hoja, con el folio exacto), se reclasifica: no es la factura del
          // proveedor y el expediente no la debe juzgar como tal. La entrada se identifica igual.
          if (this.desdeBarra) {
            const tipos = (r.documents_present ?? []).map((d) => d.type);
            if (tipos.includes('aplica_orden_entrada') && !tipos.some((t) => t === 'factura' || t === 'remision')) {
              this.patch(id, { role: 'orden_entrada' });
            }
          }
          // `[RE.82]` Sólo la hoja de Kepler: no cuenta como factura (el checklist la deja faltante y
          // Guardar no se habilita) y se dice por qué. En el paso 1 es legítima: ahí sólo identifica.
          if (esSoloHojaKepler((r.documents_present ?? []).map((d) => d.type))) {
            this.patch(id, { role: 'orden_entrada' });
            if (!(this.photoFirst() && this.attachStep() === 1)) this.attachError.set(`"${f.name}": ${MENSAJE_SOLO_HOJA_KEPLER}`);
          }
          const cur = this.attachFiles().find((x) => x.id === id);
          if (cur?.primary) { this.ocrForm = { ...r }; this.ocrRun.set(true); this.ocrLoading.set(false); this.afterOcrMatch(); }
          this.maybeDropBase64(id);
        },
        error: () => {
          this.patch(id, { ocrLoading: false, ocrDone: true });
          const cur = this.attachFiles().find((x) => x.id === id);
          if (cur?.primary) { this.ocrLoading.set(false); this.ocrForm = { ocr_status: 'ilegible' }; this.ocrRun.set(true); }
        },
      });
  }
  private dupMsg(name: string, d: DuplicateHit): string {
    // `[RE.42]` El texto del servidor ya dice dónde vive y por qué; el armado local queda para una API vieja.
    if (d.mensaje) return `"${name}": ${d.mensaje} Quítala.`;
    const where = `entrada ${d.sucursal}/${d.folio}${d.proveedor ? ' · ' + d.proveedor : ''}`;
    return d.reason === 'file' ? `"${name}" ya se había subido (${where}). Quítala.` : `El folio de "${name}" ya se subió (${where}). Quítala.`;
  }
  dupText(f: AttachFile): string {
    const d = f.dup; if (!d) return '';
    return (d.reason === 'file' ? 'Misma hoja ya subida' : 'Folio ya subido') + ` · ${d.sucursal}/${d.folio}`;
  }
  runOcr() { const p = this.attachFiles().find((f) => f.primary); if (p && p.dataUri) this.runFileOcr(p.id); }

  /** Tras leer la Aplica Orden Entrada (★), enlaza la entrada por folio/total (solo foto-primero). */
  private afterOcrMatch() {
    if (!this.photoFirst() || this.attachTarget()) return;
    this.matching.set(true);
    // `[RE.43]` El rol de la hoja ★ decide la llave: la orden de entrada trae NUESTRO folio; una
    // factura, el del proveedor (que el servidor busca en `referencia`).
    const role = this.attachFiles().find((f) => f.primary)?.role;
    this.svc.matchByOcr({
      folio: this.ocrForm.folio || undefined, total: this.ocrForm.total ?? undefined, fecha: this.ocrForm.fecha || undefined,
      role, rfc: this.ocrForm.rfc, proveedor: this.ocrForm.proveedor,
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.matching.set(false);
          const e = res.entradas || [];
          if (e.length === 1) { this.attachTarget.set(e[0]); this.matchCandidates.set(null); }
          else this.matchCandidates.set(e); // 0 o varias → el usuario elige/busca
        },
        error: () => { this.matching.set(false); this.matchCandidates.set([]); },
      });
  }
  runManualSearch() {
    const s = (this.manualSearch || '').trim();
    if (!s) return;
    this.matching.set(true);
    this.svc.matchByOcr({ search: s }).pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => { this.matching.set(false); this.matchCandidates.set(res.entradas || []); },
        error: () => { this.matching.set(false); this.matchCandidates.set([]); },
      });
  }
  pickEntrada(e: EntradaRow) { this.attachTarget.set(e); this.matchCandidates.set(null); }
  unlinkEntrada() { this.attachTarget.set(null); if (this.ocrRun()) this.afterOcrMatch(); else this.matchCandidates.set(null); }

  /** Cuadra si el total O el subtotal de la remisión ≈ el valor de la entrada. */
  matchState(): boolean | null {
    const t = this.attachTarget();
    if (!t) return null;
    const near = (v: number | null | undefined) => v != null && !isNaN(Number(v)) && Math.abs(Number(v) - t.monto) <= 1;
    const total = this.ocrForm.total, sub = this.ocrForm.subtotal;
    if ((total == null || isNaN(Number(total))) && (sub == null || isNaN(Number(sub)))) return null;
    return near(total) || near(sub);
  }
  diff(): number {
    const t = this.attachTarget();
    if (!t) return 0;
    const cands = [this.ocrForm.total, this.ocrForm.subtotal]
      .filter((v) => v != null && !isNaN(Number(v)))
      .map((v) => Math.abs(Number(v) - t.monto));
    return cands.length ? Math.min(...cands) : 0;
  }

  saveAttach() {
    const t = this.attachTarget();
    const files = this.attachFiles();
    if (!t || !files.length) { this.attachError.set('Agrega al menos una foto.'); return; }
    if (this.dupFiles().length) { this.attachError.set('Hay hojas duplicadas (misma imagen o folio ya subido). Quítalas para guardar.'); return; }
    if (this.missingGroups().length) { this.attachError.set('Faltan documentos: ' + this.missingGroups().map((g) => g.label).join(', ') + '.'); return; }
    this.attachError.set('');
    this.saving.set(true);
    // Sube las que falten (o fallaron), conserva las ya almacenadas → UNA evidencia con TODAS las fotos.
    const uploads = files.map((f) => f.uploaded
      ? of({ f, up: f.uploaded })
      : this.svc.uploadFile(f.dataUri, f.role).pipe(map((up) => ({ f, up }))));
    forkJoin(uploads).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (results) => {
        const proofFiles: ProofFile[] = results.map(({ f, up }) => ({
          ...up, role: f.role, name: f.name,
          // Por-archivo: hash (anti-dup) + su OCR propio (cada hoja se lee).
          sha256: f.sha256, ocr_folio: f.ocrFolio ?? null, ocr_total: f.ocrTotal ?? null, ocr_fecha: f.ocrFecha ?? null, ocr_rfc: f.ocrRfc ?? null,
        }));
        // RE.pkt.2 — el CUADRE (monto_match) debe usar el total de la FACTURA/REMISIÓN, sin importar
        // cuál hoja es la ★. Elegimos la hoja fiscal por tipo DETECTADO (o rol). Si la fiscal es la ★,
        // usamos el form (respeta ediciones del capturista); si viene APARTE, usamos su OCR propio.
        // Fallback: el form (PDF combinado, o captura manual sin hoja fiscal distinguible).
        const isFiscal = (f: AttachFile) => (f.ocrDocs || []).some((d) => d === 'factura' || d === 'remision') || f.role === 'factura' || f.role === 'remision';
        const fiscalFile = files.find((f) => f.primary && isFiscal(f)) || files.find(isFiscal) || null;
        // RE.11.0 — los renglones (lines) solo se extraen en el OCR completo del form (ocrForm),
        // no en el OCR por-hoja. Los persistimos siempre que existan para la conciliación por línea.
        const ocrLines = this.ocrForm.lines ?? [];
        const ocr: Partial<RemisionOcr> | undefined =
          fiscalFile && !fiscalFile.primary
            ? { folio: fiscalFile.ocrFolio ?? null, total: fiscalFile.ocrTotal ?? null, subtotal: fiscalFile.ocrSubtotal ?? null, fecha: fiscalFile.ocrFecha ?? null, rfc: fiscalFile.ocrRfc ?? null, ocr_status: 'ok', lines: ocrLines }
            : (this.ocrRun() ? this.ocrForm : undefined);
        this.svc.attach({ sucursal: t.sucursal, folio: t.folio, files: proofFiles, ocr })
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe({
            next: (res) => { this.saving.set(false); this.resetAttach(); this.showAttach.set(false); this.toast.add({ severity: 'success', summary: `${proofFiles.length} foto(s) adjuntada(s)`, detail: res.monto_match ? 'El total cuadra ✓' : 'Guardado (revisa el total)' }); this.load(); },
            error: (e) => { this.saving.set(false); this.attachError.set(e?.error?.message || 'No se pudo adjuntar.'); },
          });
      },
      error: () => { this.saving.set(false); this.attachError.set('No se pudieron subir algunas fotos. Vuelve a intentar.'); },
    });
  }

  /**
   * `[RE.26]` — Validar **pregunta antes**, igual que rechazar.
   *
   * Antes la palomita ejecutaba de una. Es una decisión sobre dinero —da por buena una factura
   * y la saca de la cola de revisión— y no tiene deshacer en la pantalla; el rechazo, que pesa
   * lo mismo, ya abría diálogo. La asimetría no estaba justificada.
   *
   * El texto dice **lo que la fila sabe**: si el cuadre no está limpio, la pregunta lo trae. Un
   * "¿estás seguro?" pelado no aporta nada — quien va a confirmar necesita ver contra qué.
   */
  confirmarValidar(c: EntradaRow) {
    if (!c.deposit_id || this.actingId()) return;
    const aviso = c.cuadre === 'cuadra'
      ? 'El importe y el proveedor concuerdan.'
      : this.cuadreFila(c) === 'cuadra' ? this.cuadreMotivoFila(c)
      : (c.cuadre_motivo || 'Este documento no cuadró automáticamente.');
    const folio = c.folio_interno_ok === false
      ? ` Ojo: la hoja interna del paquete dice ${c.folio_interno}, no ${c.folio}.`
      : '';
    this.confirm.confirm({
      header: 'Dar por buena la remisión',
      message: `Entrada ${c.folio} · ${c.proveedor_nombre || c.proveedor_code || 'sin proveedor'} · ${this.money(c.monto)}.\n\n${aviso}${folio}`,
      icon: 'pi pi-check-circle',
      acceptLabel: 'Sí, darla por buena',
      rejectLabel: 'Cancelar',
      acceptButtonStyleClass: 'p-button-success',
      rejectButtonStyleClass: 'p-button-text',
      accept: () => this.doValidate(c),
    });
  }

  // ── [RE.83] Avisar a la sucursal lo devuelto ──
  readonly avisando = signal(false);
  /** A qué sucursales va el aviso: las filtradas, o si no hay filtro, las que traen devueltas en la lista. */
  readonly avisoDestino = computed(() => {
    const sel = this.sucursalesSel();
    if (sel.length) return sel;
    return [...new Set(this.rows().filter((c) => c.deposit_status === 'rechazado').map((c) => c.sucursal))];
  });
  readonly avisoDestinoTexto = computed(() => {
    const d = this.avisoDestino();
    return d.length === 1 ? warehouseName(d[0]) : `${d.length} sucursales`;
  });
  readonly puedeAvisar = computed(() => this.bandejaSel() === 'devueltas' && this.canValidate() && this.avisoDestino().length > 0
    && (this.report()?.kpis.rechazados ?? 0) > 0);

  avisarSucursales() {
    const d = this.avisoDestino();
    if (!d.length || this.avisando()) return;
    this.confirm.confirm({
      header: 'Avisar a la sucursal',
      message: `Se le recuerda a quien puede subir facturas en ${d.map((x) => warehouseName(x)).join(', ')} que tiene facturas devueltas por corregir. Queda escrito en el historial de cada una.`,
      icon: 'pi pi-bell',
      acceptLabel: 'Avisar',
      rejectLabel: 'Cancelar',
      rejectButtonStyleClass: 'p-button-text',
      accept: () => this.doAvisar(d),
    });
  }

  private doAvisar(d: string[]) {
    this.avisando.set(true);
    this.svc.avisarDevueltas(d).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (res) => {
        this.avisando.set(false);
        const nadie = res.filter((r) => r.devueltas > 0 && r.destinatarios === 0);
        const llegaron = res.filter((r) => r.devueltas > 0 && r.destinatarios > 0);
        const sinDevueltas = res.filter((r) => r.devueltas === 0);
        if (llegaron.length) {
          this.toast.add({ severity: 'success', summary: 'Aviso enviado',
            detail: llegaron.map((r) => `${r.sucursal_nombre}: ${r.devueltas} devuelta(s), a ${r.destinatarios} persona(s)`).join(' · ') });
        }
        if (nadie.length) {
          this.toast.add({ severity: 'warn', summary: 'No le llega a nadie', sticky: true,
            detail: `En ${nadie.map((r) => r.sucursal_nombre).join(', ')} nadie tiene permiso para subir facturas. Quedó en el historial, pero hay que avisar por otro medio o dar el permiso.` });
        }
        if (sinDevueltas.length && !llegaron.length && !nadie.length) {
          this.toast.add({ severity: 'info', summary: 'Sin devueltas', detail: `${sinDevueltas.map((r) => r.sucursal_nombre).join(', ')} ya no tiene facturas devueltas.` });
        }
      },
      error: (e) => { this.avisando.set(false); this.toast.add({ severity: 'error', summary: 'No se pudo avisar', detail: e?.error?.message || '' }); },
    });
  }

  doValidate(c: EntradaRow) {
    if (!c.deposit_id || this.actingId()) return;
    this.actingId.set(c.deposit_id);
    const sig = this.siguienteDe(c);
    this.svc.validate(c.deposit_id).pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => { this.actingId.set(null); this.toast.add({ severity: 'success', summary: 'Validada', detail: `Entrada ${c.folio}` }); this.seguirTrasDecidir(c, sig); this.load(); },
        // [RE.89] El motivo del servidor va en el aviso, como en descartar, reactivar, ligar y el lote:
        // «Error al validar» a secas no distinguía un 403 de alcance de «otra persona ya decidió».
        error: (e) => { this.actingId.set(null); this.toast.add({ severity: 'error', summary: 'No se pudo validar', detail: e?.error?.message || 'Intenta de nuevo.' }); },
      });
  }

  openReject(c: EntradaRow) {
    this.rejectTarget.set(c); this.rejectMotivo = '';
    this.rejectCodigo.set(null); this.rejectError.set('');
    this.showReject.set(true);
  }
  doReject() {
    const c = this.rejectTarget();
    if (!c?.deposit_id) return;
    // `[RE.24]` Mismas dos reglas que tenía la cabina: el código es obligatorio (el botón ya
    // está deshabilitado sin él) y "Otro" no vale sin explicación — si no, el catálogo se
    // vuelve un `otro` universal y volvemos al texto libre por la puerta de atrás.
    const code = this.rejectCodigo();
    if (!code) { this.rejectError.set('Elige un motivo.'); return; }
    if (code === 'otro' && !this.rejectMotivo.trim()) { this.rejectError.set('Con "Otro" hace falta explicar.'); return; }
    this.rejectError.set('');
    this.saving.set(true);
    const sig = this.siguienteDe(c);
    this.svc.reject(c.deposit_id, this.rejectMotivo.trim() || undefined, code).pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (res) => { this.saving.set(false); this.rejectMotivo = ''; this.rejectCodigo.set(null); this.showReject.set(false); this.avisoDevuelta(c, res?.aviso?.destinatarios); this.seguirTrasDecidir(c, sig); this.load(); }, error: (e) => { this.saving.set(false); this.toast.add({ severity: 'error', summary: 'No se pudo devolver', detail: e?.error?.message || 'Intenta de nuevo.' }); } });
  }

  /** `[RE.83]` Al devolver se dice a quién le llegó, o que a nadie: un aviso no se da por enviado. */
  private avisoDevuelta(c: EntradaRow, destinatarios: number | null | undefined) {
    const suc = warehouseName(c.sucursal);
    if (destinatarios == null) {
      this.toast.add({ severity: 'info', summary: 'Devuelta', detail: `Entrada ${c.folio}. No se pudo confirmar el aviso a ${suc}: aparecerá en su campana.` });
    } else if (destinatarios === 0) {
      this.toast.add({ severity: 'warn', summary: 'Devuelta, pero no le llega a nadie', sticky: true,
        detail: `Entrada ${c.folio}: en ${suc} nadie tiene permiso para subir facturas.` });
    } else {
      this.toast.add({ severity: 'info', summary: 'Devuelta', detail: `Entrada ${c.folio}. Se avisó a ${destinatarios} persona(s) de ${suc}.` });
    }
  }

  /** `[RE.86]` Ligando o desligando la factura compartida de la entrada abierta. */
  readonly ligando = signal(false);

  /** `[RE.86]` Liga la entrada abierta a la factura que ya citan otras entradas, con el motivo que se escribió. */
  ligarFactura(d: EntradaDetail, motivo: string): void {
    const uuid = d.misma_factura?.cfdi?.uuid;
    if (!uuid || this.ligando()) return;
    this.ligando.set(true);
    this.svc.ligarFacturaCompartida(d.entrada.sucursal, d.entrada.folio, uuid, motivo).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.ligando.set(false);
        this.toast.add({ severity: 'success', summary: 'Ligada a la factura', detail: `${d.entrada.folio} ya no pide remisión.` });
        this.reabrirDetalle();
        this.load();
      },
      error: (e) => {
        this.ligando.set(false);
        this.toast.add({ severity: 'error', summary: 'No se pudo ligar', detail: e?.error?.message || 'Intenta de nuevo.' });
      },
    });
  }

  /** `[RE.86]` Deshace la liga compartida de la entrada abierta, con el motivo que se escribió. */
  desligarFactura(d: EntradaDetail, motivo: string): void {
    if (this.ligando()) return;
    this.ligando.set(true);
    this.svc.desligarFacturaCompartida(d.entrada.sucursal, d.entrada.folio, motivo).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.ligando.set(false);
        this.toast.add({ severity: 'success', summary: 'Liga deshecha', detail: `${d.entrada.folio} vuelve a pedir su papel.` });
        this.reabrirDetalle();
        this.load();
      },
      error: (e) => {
        this.ligando.set(false);
        this.toast.add({ severity: 'error', summary: 'No se pudo deshacer', detail: e?.error?.message || 'Intenta de nuevo.' });
      },
    });
  }

  private reabrirDetalle(): void {
    const c = this.detailTarget();
    if (c) this.openDetail(c);
  }

  openDetail(c: EntradaRow) {
    // [PQ.157] Otra entrada = otro «Costo contra la OC», que nace limpio (el anterior se destruye con detailData).
    this.costoSucio.set(false);
    this.detailTarget.set(c);
    this.detailData.set(null);
    this.descuentosAlPago.set([]);
    this.recon.set(null);
    this.verLineasKepler.set(false);
    this.hojaIdx.set(0);
    this.detailLoading.set(true);
    this.showDetail.set(true);
    this.loadExplains(c);
    this.svc.detail(c.sucursal, c.folio).pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (d) => {
          // [RE.61] Con «Siguiente» la respuesta de la entrada anterior puede llegar tarde: no pisa a la abierta.
          if (this.detailTarget() !== c) return;
          this.detailData.set(d);
          this.detailLoading.set(false);
          // La 1ª hoja se muestra sola: el trabajo es comparar, no hacer clics.
          this.hojaIdx.set(0);
          // RE.11 — concilia por línea al abrir. `[RE.55]` Aunque el papel no traiga renglones: si la
          // entrada tiene su CFDI ligado, el servidor concilia contra sus conceptos.
          const withLines = (d.deposits || []).find((dep) => (dep.ocr_lines || []).length > 0);
          this.runReconcile(withLines?.ocr_lines || []);
        },
        error: () => { if (this.detailTarget() !== c) return; this.detailLoading.set(false); this.showDetail.set(false); this.toast.add({ severity: 'error', summary: 'No se pudo cargar el detalle' }); },
      });
  }

  /**
   * RE.11.2 — concilia los renglones de la remisión contra las líneas Kepler de la entrada.
   * `[RE.92]` `recargar`: después de enseñar un renglón se vuelve a conciliar SIN esconder la tabla (el
   * esqueleto de carga la hacía brincar); la respuesta nueva la reemplaza entera.
   */
  runReconcile(lines: RemisionLine[], recargar = false) {
    const c = this.detailTarget();
    this.reconLineas = lines;
    this.cerrarElegir();
    if (!c) { this.recon.set(null); return; }
    if (!recargar) this.reconLoading.set(true);
    this.svc.reconcile(c.sucursal, c.folio, lines).pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        // Sin CFDI y sin renglones leídos no hay nada que conciliar: la sección no se dibuja.
        next: (r) => { if (this.detailTarget() !== c) return; this.recon.set(r.lectura?.fuente === 'ocr' && !r.lectura.renglones_leidos ? null : r); this.reconLoading.set(false); },
        error: () => { if (this.detailTarget() !== c) return; this.reconLoading.set(false); this.toast.add({ severity: 'error', summary: 'No se pudo conciliar por línea' }); },
      });
  }

  // ── `[RE.92]` Ligar a mano un renglón de la factura con su producto de Kepler ──────────────────────
  // Las reglas (qué renglón lleva qué botón, la lista para elegir y lo que se manda) viven en
  // `ligar-renglon.ts`, con su prueba; aquí sólo el estado del panel y la llamada.
  /** El renglón (por `idx`) con la lista de Kepler abierta. Uno a la vez. */
  readonly renglonAbierto = signal<number | null>(null);
  /** El renglón que se está enseñando: todos los botones de la tabla se apagan en el primer clic. */
  readonly renglonEnviando = signal<number | null>(null);
  readonly verLigados = signal(false);
  /** Los renglones del papel con que se concilió la última vez (para volver a conciliar tras enseñar). */
  private reconLineas: RemisionLine[] = [];

  /** Enseñar escribe con `COMPRAS_ENTRADAS_GESTIONAR` (el permiso de `confirm-line`), y necesita el RFC. */
  puedeLigarRenglones(r: ReconcileResult): boolean { return this.canManage() && !!r.proveedor_rfc; }
  accionesRenglon(l: ReconciledLine): AccionRenglon[] { return accionesDeRenglon(l); }
  candidatosRenglon(r: ReconcileResult, l: ReconciledLine) { return candidatosKepler(r, l); }
  abrirElegir(l: ReconciledLine): void { this.renglonAbierto.set(l.idx); this.verLigados.set(false); }
  cerrarElegir(): void { this.renglonAbierto.set(null); this.verLigados.set(false); }

  /** ✓ «Sí es»: el producto que propuso el motor. */
  confirmarRenglon(r: ReconcileResult, l: ReconciledLine): void {
    const sku = l.resolved_sku || l.kepler?.sku;
    if (!sku) return;
    this.aprenderRenglon(r, l, { sku, nombre: l.resolved_nombre || l.kepler?.nombre || null });
  }
  /** ✗ y elegir, o «Elegir» en un sin match: el renglón de Kepler que la persona señala. */
  ligarCon(r: ReconcileResult, l: ReconciledLine, k: CandidatoKepler): void {
    this.aprenderRenglon(r, l, { sku: k.sku, nombre: k.nombre });
  }

  private aprenderRenglon(r: ReconcileResult, l: ReconciledLine, destino: { sku: string; nombre: string | null }): void {
    // Idempotencia visual: el doble clic no manda dos veces (los botones ya se apagan con esta señal).
    if (this.renglonEnviando() !== null) return;
    const p = payloadLigar(r, l, destino);
    if (!p.dto) { this.toast.add({ severity: 'warn', summary: 'No se puede aprender', detail: p.motivo }); return; }
    const dto = p.dto;
    const c = this.detailTarget();
    this.renglonEnviando.set(l.idx);
    this.svc.confirmLine(dto).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (a) => {
        this.renglonEnviando.set(null);
        this.cerrarElegir();
        this.toast.add({ severity: 'success', summary: 'Aprendido',
          detail: `«${dto.descripcion}» es ${dto.sku}${destino.nombre ? ' ' + destino.nombre : ''}. `
            + (Number(a?.veces_confirmado) > 1 ? `Ya van ${a.veces_confirmado} confirmaciones.` : 'La próxima factura de este proveedor lo liga sola.') });
        // Se vuelve a conciliar para que el renglón diga «Aprendido» y su estado con el producto bueno.
        if (c && this.detailTarget() === c) this.runReconcile(this.reconLineas, true);
      },
      error: (e: { error?: { message?: string | string[] } }) => {
        this.renglonEnviando.set(null);
        const m = e?.error?.message;
        this.toast.add({ severity: 'error', summary: 'No se pudo aprender', detail: (Array.isArray(m) ? m.join(' ') : m) || 'Intenta de nuevo.' });
      },
    });
  }

  reconStatusLabel(s: ReconciledLine['status']): string {
    return ({ cuadra: 'Cuadra', difiere_cantidad: 'Difiere cantidad', difiere_precio: 'Difiere precio', revisar: 'Revisar', agrupado: 'Agrupado', sin_match: 'Sin match' } as Record<string, string>)[s] || s;
  }
  reconStatusSev(s: ReconciledLine['status']): 'success' | 'warn' | 'danger' | 'secondary' {
    return ({ cuadra: 'success', agrupado: 'success', difiere_cantidad: 'warn', difiere_precio: 'warn', revisar: 'secondary', sin_match: 'danger' } as Record<string, 'success' | 'warn' | 'danger' | 'secondary'>)[s] || 'secondary';
  }
  reconMethodLabel(m: ReconciledLine['method']): string {
    // `[PQ.148]` «Historial» sin negrita: lo propuso la historia de sus facturas, no lo confirmó una persona.
    return ({ alias: 'Aprendido', barcode: 'Código barras', historia: 'Historial', descripcion: 'Descripción', numeros: 'Cantidad e importe', sin_match: '—' } as Record<string, string>)[m] || m;
  }

  /**
   * RE.2 — busca los ajustes X-D-40/55 (devoluciones / notas de crédito / descuentos)
   * del proveedor que pueden EXPLICAR por qué la factura no cuadra con la entrada.
   * Link exacto por folio de entrada cuando existe; si no, proveedor + ventana ±15d.
   */
  private loadExplains(c: EntradaRow) {
    this.explains.set([]);
    this.explainsTotal.set(0);
    this.explainsOtras.set([]);
    this.explainsError.set(false);
    if (!c.proveedor_code && !c.folio) return;
    this.explainsLoading.set(true);
    // `[RE.70]` La sucursal es parte de la llave: el folio solo existe en cada sucursal.
    this.compras.adjustmentsForEntrada({ sucursal: c.sucursal, proveedor_code: c.proveedor_code, entrada_folio: c.folio, date: c.receipt_date, window_days: 15 })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => { if (this.detailTarget() !== c) return; this.explains.set(r.rows || []); this.explainsOtras.set(r.de_otras_entradas || []); this.explainsTotal.set(r.total_monto || 0); this.explainsLoading.set(false); },
        // `[RE.75]` Una lectura fallida NO es «sin ajustes»: se dice, para no dar por descartada la explicación.
        error: () => { if (this.detailTarget() !== c) return; this.explainsError.set(true); this.explainsLoading.set(false); },
      });
  }
  adjDoctypeLabel(dt: string): string { return dt === 'XD40' ? 'Devolución' : 'Nota de crédito'; }
  // `[RE.74]` Las mismas palabras que el cajón del ajuste (`entity-ref`, GRUPO_BADGE), sobre el grupo de la vista.
  adjGrupoLabel(g: AdjustmentGrupoVista): string { return ({ comercial: 'Comercial', operativo: 'Operativo', sin_clasificar: 'Sin clasificar' } as Record<string, string>)[g] || 'Sin clasificar'; }
  adjGrupoSev(g: AdjustmentGrupoVista): 'success' | 'warn' | 'secondary' { return ({ comercial: 'success', operativo: 'warn', sin_clasificar: 'secondary' } as Record<string, 'success' | 'warn' | 'secondary'>)[g] || 'secondary'; }

  fromDetailToAttach() { this.dejarDetalle(() => { const c = this.detailTarget(); this.showDetail.set(false); if (c) this.openAttach(c); }); }

  /**
   * `[PQ.157]` Salir del detalle (cerrarlo o abrir otra entrada) sin perder una decisión de costo tecleada y sin guardar:
   * el panel sólo preguntaba por la X, el fondo y Esc; «Cerrar», «Siguiente», «Agregar otra remisión» y lo que sigue a
   * validar o devolver la tiraban en silencio (lo encontró la revisión independiente del PR).
   */
  private dejarDetalle(accion: () => void): void {
    if (!this.costoSucio()) { accion(); return; }
    this.askDiscard('Se pierde la decisión de costo que escribiste y no guardaste.', () => { this.costoSucio.set(false); accion(); });
  }
  cerrarDetalleSeguro(): void { this.dejarDetalle(() => this.showDetail.set(false)); }
  abrirDetalleSeguro(c: EntradaRow): void { this.dejarDetalle(() => this.openDetail(c)); }
  lineasTotal(lineas: EntradaLinea[]): number { return lineasTotal(lineas); }
  lineasDiff(d: EntradaDetail): number { return Math.abs(this.lineasTotal(d.lineas) - (Number(d.entrada.monto) || 0)); }
  lineasCuadra(d: EntradaDetail): boolean { return this.lineasDiff(d) <= ComprasEntradasComponent.EPS; }

  /** Los umbrales viven en `receipt-verdict.ts`: son los mismos que usa la bandeja. */
  private static readonly EPS = EPS;

  plural(n: number, sing: string, plur: string): string { return plural(n, sing, plur); }

  /** El comprobante que manda para el cuadre: el validado si lo hay, si no el más reciente. */
  private depForCuadre(d: EntradaDetail) { return depForCuadre(d); }

  /**
   * La respuesta de esta pantalla, en llano. La lógica vive en `receipt-verdict.ts` porque la
   * **bandeja de revisión** (RE.13.2) muestra el mismo veredicto: dos copias garantizaban que
   * las dos pantallas terminaran diciendo cosas distintas del mismo expediente.
   */
  cuadre(d: EntradaDetail) {
    // `[RE.35.6]` Si el CFDI de ContPAQi de ESTA entrada ya cuadra con Kepler, manda sobre el OCR.
    const x = this.expedientePanel();
    const cfdi = x && x.sucursal === d.entrada.sucursal && x.folio === d.entrada.folio ? cfdiQueCuadra(x) : null;
    return receiptVerdict(d, this.explains(), cfdi, this.descuentosAlPago());
  }
  /** `[RE.35.6]` El expediente que cargó el panel lateral (lo emite `app-compras-entrada-expediente`). */
  readonly expedientePanel = signal<ReceiptExpediente | null>(null);
  /** `[RE.93]` Los descuentos al pago del proveedor de la entrada abierta (los emite «Costo contra la OC»). */
  readonly descuentosAlPago = signal<DescuentoAlPago[]>([]);
  /** `[RE.93]` Para volver a armar el expediente cuando se declara o se retira un descuento al pago. */
  readonly expedienteRef = viewChild(ComprasEntradaExpedienteComponent);
  /** `[RE.60]` Los renglones de Kepler, plegados cuando la conciliación ya muestra los productos. */
  readonly verLineasKepler = signal(false);
  /** `[RE.60]` La conciliación muestra los productos (o está por hacerlo): la tabla de Kepler se pliega. */
  readonly reconMuestraProductos = computed(() => {
    if (this.reconLoading()) return true;
    const r = this.recon();
    return !!r && r.lectura?.confiable !== false && r.lines.length > 0;
  });

  /**
   * `[RE.52]` La conclusión ÚNICA del panel: el cuadre del dinero (`cuadre`) más lo que el
   * expediente encontró. Si el dinero cuadra pero el expediente pide revisar (falta el sello, la
   * liga es sólo sugerida…), manda el expediente y el cuadre queda como lectura.
   */
  veredicto(q: ReturnType<ComprasEntradasComponent['cuadre']>) {
    const x = this.expedientePanel();
    const d = this.detailData();
    const mismo = !!x && !!d && x.sucursal === d.entrada.sucursal && x.folio === d.entrada.folio;
    const motivos = mismo && x.cubo === 'revisar' ? x.motivos : [];
    if (!motivos.length) return { tone: q.tone, icon: q.icon, titulo: q.titulo, lectura: q.lectura, motivos };
    return q.tone === 'ok'
      // [RE.60] Sólo el titular del cuadre: las dos cifras están justo debajo (se leían dos veces).
      ? { tone: 'warn' as const, icon: 'pi-exclamation-triangle', titulo: 'Revisar antes de darla por buena', lectura: `${q.titulo}.`, motivos }
      : { tone: q.tone, icon: q.icon, titulo: q.titulo, lectura: q.lectura, motivos };
  }

  /** `[RE.52]` Dónde está la entrada abierta dentro de la página de la bandeja, para «Siguiente». */
  private indiceEnPagina(c: EntradaRow): number {
    return this.rows().findIndex((r) => r.sucursal === c.sucursal && r.folio === c.folio);
  }
  posicionDe(c: EntradaRow): { i: number; n: number } | null {
    const i = this.indiceEnPagina(c);
    return i < 0 ? null : { i: i + 1, n: this.rows().length };
  }
  siguienteDe(c: EntradaRow): EntradaRow | null {
    const i = this.indiceEnPagina(c);
    return i < 0 ? null : this.rows()[i + 1] ?? null;
  }
  /** `[RE.52]` Tras decidir desde el panel, se abre la siguiente (o se cierra si era la última). */
  private seguirTrasDecidir(c: EntradaRow, siguiente: EntradaRow | null): void {
    const t = this.detailTarget();
    if (!this.showDetail() || !t || t.sucursal !== c.sucursal || t.folio !== c.folio) return;
    this.dejarDetalle(() => { if (siguiente) this.openDetail(siguiente); else this.showDetail.set(false); });
  }

  /** `[RE.52]` La fecha que leyó el OCR llega como ISO: se muestra como fecha, no como marca de tiempo. */
  fechaOcr(s: string | null | undefined): string {
    if (!s) return '—';
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : s;
  }
  /** `[RE.52]` Un subtotal leído que no llega ni al 70 % del total leído (ni lo pasa) no es creíble. */
  ocrSubtotalDudoso(dep: { ocr_subtotal?: number | string | null; ocr_monto?: number | string | null }): boolean {
    const sub = Number(dep.ocr_subtotal), tot = Number(dep.ocr_monto);
    if (!Number.isFinite(sub) || !Number.isFinite(tot) || tot <= 0) return false;
    return sub < tot * 0.7 || sub > tot * 1.001;
  }

  /** El archivo ELEGIDO (data URI, aún sin subir) es imagen / PDF. */
  /** Un archivo YA subido (Cloudinary) es imagen (por kind o extensión) — si no, se trata como PDF/archivo. */
  isImageUrl(f: ProofFile): boolean {
    const k = (f.kind || '').toLowerCase();
    if (k === 'image' || /(jpe?g|png|webp|gif)/.test(k)) return true;
    if (k === 'pdf' || k === 'raw') return false;
    return /\.(jpe?g|png|webp|gif)(\?|$)/i.test(f.url || '');
  }

  // `gemela` (RE.14) no es un descuadre con el proveedor: la factura cuadra con la captura de
  // oficinas y la diferencia es contra la de la sucursal. Etiquetarla como "Descuadre" mandaría
  // a reclamarle a quien no se equivocó.
  /**
   * `[RE.25]` — El cuadre del DOCUMENTO, que es un eje distinto del estado del trámite:
   * `Validado` dice que alguien decidió, `Cuadra` dice que los números concuerdan. Una entrada
   * puede estar validada a mano y no cuadrar — y ése es exactamente el caso a mirar.
   *
   * `sin_datos` se llama **"No se leyó"** y no "Revisar" a propósito: no es un descuadre, es una
   * hoja ilegible. El trabajo es re-escanearla, no auditarla, y son 27% de los comprobantes.
   */
  /**
   * `[RE.35.6]` El cuadre que muestra la fila. El de `CUADRE_SQL` es del OCR; si el expediente pasa
   * solo (CFDI de ContPAQi ligado de forma exacta y cuadrando con Kepler), manda el expediente:
   * el chip no puede decir "Revisar" al lado de una columna que dice "Pasa sola".
   */
  cuadreFila(c: EntradaRow): string | null {
    return c.expediente?.cubo === 'auto' ? 'cuadra' : c.cuadre;
  }
  cuadreMotivoFila(c: EntradaRow): string {
    return c.expediente?.cubo === 'auto' && c.cuadre !== 'cuadra'
      ? 'Cuadra con su CFDI de ContPAQi; la lectura del OCR no manda.'
      : (c.cuadre_motivo || '');
  }
  cuadreLabel(k: string | null): string {
    return ({ cuadra: 'Cuadra', revisar: 'Revisar', sin_datos: 'No se leyó', sin_evidencia: '' } as Record<string, string>)[k || ''] ?? '';
  }
  cuadreIcon(k: string | null): string {
    return ({
      cuadra: 'pi-check-circle', revisar: 'pi-exclamation-triangle', sin_datos: 'pi-eye-slash',
    } as Record<string, string>)[k || ''] || 'pi-minus';
  }
  depLabel(s: string | null): string { return ({ recibido: 'Recibido', validado: 'Validado', rechazado: 'Rechazado' } as Record<string, string>)[s || ''] || '—'; }
  depSev(s: string | null): 'success' | 'warn' | 'danger' | 'secondary' { return ({ recibido: 'warn', validado: 'success', rechazado: 'danger' } as Record<string, 'success' | 'warn' | 'danger'>)[s || ''] || 'secondary'; }
  /**
   * Dinero CON centavos, del formateador compartido.
   *
   * Antes esta pantalla tenía el suyo con `maximumFractionDigits: 0`. En una vista de
   * cuadre eso es grave: la tolerancia es de $1, así que una diferencia de $0.40 se
   * pintaba como dos cifras idénticas al lado de un tag que dice "No cuadra". El
   * semáforo mira centavos; la pantalla los escondía.
   */
  readonly money = money;
  /** Redondeado a pesos: SOLO para KPIs de cabecera, donde el centavo es ruido. */
  readonly moneyShort = moneyShort;
}
