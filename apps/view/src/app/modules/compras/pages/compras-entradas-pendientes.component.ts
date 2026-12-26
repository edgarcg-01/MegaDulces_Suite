import { ChangeDetectionStrategy, Component, DestroyRef, HostListener, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subject, of, switchMap, catchError, debounceTime, firstValueFrom } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
// `[RE.29.1]` El filtro de periodo, igual que en el Listado y en `/compras/costo-neto`.
import { DatePickerModule } from 'primeng/datepicker';
import { TagModule } from 'primeng/tag';
import { ToastModule } from 'primeng/toast';
import { TooltipModule } from 'primeng/tooltip';
import { MessageService } from 'primeng/api';
import { SegmentedComponent } from '../../../shared/components/segmented/segmented.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { ContextHelpComponent } from '../../../shared/context-help/context-help.component';
import {
  EntradasService, EntradaRow, EntradasReport, EntradasQuery, EntradaDetail, ProofFile, RemisionOcr, AttachReceipt,
  type OrdenEntradas, type DocPresence, duplicadoBloquea, duplicadoAvisa, duplicadoMensaje,
} from '../entradas.service';
import { receptionSource, roleOptsFor, checklist, missingGroups, rolDeLectura } from '../receipt-roles';
import { GoodsReceiptsSocketService } from '../goods-receipts-socket.service';
import { DocViewerComponent, DocViewerFile } from '../../../shared/components/doc-viewer/doc-viewer.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { TableDensityComponent } from '../../../shared/components/table-density/table-density.component';
import { TableDensityService } from '../../../shared/components/table-density/table-density.service';
import { branchName } from '../../../core/constants/store-branches';
import { DataScopeService } from '../../../core/services/data-scope.service';
import { money, toggleSort, sortIcon, ariaSort, serverSortParams, DATE_PRESET_OPTIONS, datePresetRange, type SortState, type SortDir } from '../../../shared/util';
import { motivoLabel, motivoDescarteLabel, plural } from '../receipt-verdict';
import { ofrecerSelectorSucursal } from '../sucursal-selector';
import { VALE_ENTRADA_TABS } from '../cadena-compra-tabs';
import { PageTabsComponent } from '../../../shared/components/page-tabs/page-tabs.component';
import {
  ETIQUETA_MARCA_SAT, ETIQUETA_SAT_SIN_DATO, TEXTO_SAT_SIN_DATO, escalaDeLectura, lecturaDice, marcaSatSegunLectura, satSinDatoDelPapel,
  type MarcaSat, type MismaFacturaDuplicado, type SatSinDato,
} from '@megadulces/contracts';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';

/** `[RE.101]` El icono de cada marca del SAT. */
const ICONO_MARCA_SAT: Record<MarcaSat, string> = {
  ligada: 'pi-check', por_confirmar: 'pi-question-circle', no_llega: 'pi-clock', no_esta: 'pi-minus-circle',
};

/** En qué punto va una hoja de la bandeja. `enlazada` = ya sabe a qué entrada pertenece. */
type EstadoHoja = 'leyendo' | 'enlazada' | 'ambigua' | 'sin_match' | 'duplicada' | 'guardada' | 'error';

/** Un PDF en la bandeja, con su lectura y la entrada a la que va. */
interface Hoja {
  id: number;
  name: string;
  dataUri: string;
  /**
   * `[RE.17.6]` — URL de objeto para PODER VER la hoja antes de enviarla. Es blob y no el
   * `dataUri`: Chrome bloquea la navegación de un iframe a `data:`, así que la vista previa
   * no se puede armar con el mismo string que se manda al servidor. Se revoca al sacar la
   * hoja de la bandeja (si no, el PDF queda retenido en memoria hasta recargar).
   */
  blobUrl?: string;
  bytes: number;
  estado: EstadoHoja;
  sha256?: string;
  folioOcr?: string | null;
  total?: number | null;
  subtotal?: number | null;
  fecha?: string | null;
  rfc?: string | null;
  ocr?: Partial<RemisionOcr>;
  /**
   * `[RE.28]` **Qué ES esta hoja.** Antes iba clavado en `'factura'`, y por eso desde el 27-ago
   * ninguna evidencia subida desde acá pudo declarar la hoja interna: `paquete_ok` y
   * `folio_interno` —los dos controles de RE.25/RE.26— quedaron muertos en origen. El default
   * sigue siendo `factura` porque es el caso mayoritario y no debe costar un clic.
   */
  role: string;
  /** `[RE.28]` Tipos que el OCR reconoció en esta hoja (un PDF combinado trae varios). */
  ocrDocs?: string[] | null;
  ocrDocsDetail?: DocPresence[] | null;
  /**
   * `[RE.101]` La marca del SAT del papel, de la misma búsqueda que usa «Subir varias» (`identificar`). `buscando`
   * mientras corre · `sin_lectura` si no se leyó con qué buscar (ni RFC, ni total, ni folio fiscal) · `error` si la
   * búsqueda falló (se reintenta) · `sin_dato` si el servidor no la dio. Se muestra sólo si la hoja es factura (D4).
   * `[RE.101.1]` `sin_senal` si no apareció su CFDI y la lectura no muestra que sea factura (`satSinDato` dice por qué).
   */
  sat?: MarcaSat | 'buscando' | 'sin_lectura' | 'error' | 'sin_dato' | 'sin_senal';
  /** `[RE.101.1]` Por qué no lleva marca cuando `sat` es `sin_senal`. */
  satSinDato?: SatSinDato | null;
  /** `[RE.101]` El CFDI que encontró, para nombrarlo en la tarjeta. */
  satCfdi?: { folio: string | null; emisor: string | null } | null;
  /** A qué orden de entrada va. Se preselecciona si el PDF se soltó sobre una fila. */
  entrada?: EntradaRow | null;
  /** Se enlazó por importe y no por folio: vale decirlo, es un enlace más débil. */
  porMonto?: boolean;
  candidatas?: EntradaRow[];
  dupDe?: string | null;
  /** `[RE.31]` La entrada de `dupDe` ya NO existe en Kepler: no frena, pero se avisa. */
  dupMuerta?: boolean;
  /** `[RE.42]` Texto del servidor: dónde vive la otra hoja y por qué se decidió así. */
  dupMensaje?: string;
  /** `[RE.42]` Posible duplicado que NO frena (mismo folio, emisor sin confirmar): se muestra y se envía. */
  dupAviso?: string;
  motivo?: string;
  /** `[RE.88]` El PDF repetido es la misma factura que cita esta entrada: se liga con motivo en vez de frenar. */
  dupMisma?: MismaFacturaDuplicado | null;
  motivoLiga?: string;
  ligando?: boolean;
  ligaError?: string;
  busqueda?: string;
  buscando?: boolean;
}

/**
 * `[RE.16.4]` — **Pendientes de subir**: la worklist del que tiene las facturas.
 *
 * Rediseñada sobre dos hechos que corrigieron el diseño anterior:
 *
 *  1. **Todos capturan en lap o escritorio**, no en el celular junto a la mercancía. La lista
 *     apilada de 56 px por renglón mostraba 8 órdenes donde caben 25, y el diálogo modal tapaba
 *     justo la tabla que hay que seguir mirando. Ahora: tabla densa + panel lateral.
 *  2. **El PDF ya existe** en la carpeta del escáner. Adjuntarlo costaba cuatro interacciones
 *     (botón → diálogo → elegir archivo → guardar); ahora **se arrastra sobre su fila** y es una.
 *
 * Y con eso desaparece una pantalla: **soltar varios PDFs a la vez ES el lote de CEDIS**. La
 * bandeja es la misma lista de hojas, sólo cambia de dónde salió la entrada — de la fila donde
 * se soltó, o del folio que leyó el OCR. Guardar es un solo camino (`attach-bulk`, agrupando por
 * expediente), así que no hay dos lógicas de guardado que se puedan ir separando con el tiempo.
 *
 * Vocabulario único de la fase: **Sin factura → Por revisar → Validada**, con **Devuelta** como
 * el único camino de regreso. Antes cada pantalla les daba un nombre distinto.
 *
 * Lo que NO vive acá: la auditoría por línea, los ajustes del proveedor y la validación. Desde
 * `[RE.24]` todo eso es la **lista de órdenes** (`/compras/entradas/control/ordenes`) y el Centro
 * de control; la cabina de revisión quedó fuera de uso.
 */
@Component({
  selector: 'app-compras-entradas-pendientes',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule, FormsModule, ButtonModule, DialogModule, InputTextModule, SelectModule,
    DatePickerModule,
    TagModule, ToastModule, TooltipModule, SegmentedComponent, LoadStateComponent,
    FreshnessPillComponent, ContextHelpComponent, DocViewerComponent, TableDensityComponent, SidePeekComponent,
    PageTabsComponent, RouterLink,
  ],
  providers: [MessageService],
  template: `
    <div class="surf-page in ep">
      <p-toast />

      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <h1>Captura de facturas de entrada</h1>
          <p class="surf-page-sub">
            Arrastra el <strong>PDF de la factura</strong> sobre su orden. Leo el total, lo comparo
            contra Kepler y te digo si cuadra antes de guardar. Lo más reciente va primero.
          </p>
        </div>
        <div class="ep-head-actions">
          @if (variasSucursales()) {
            <p-select [options]="sucursalOpts()" [ngModel]="sucursalSel()" (onChange)="setSucursal($event.value)"
                      optionLabel="label" optionValue="value" placeholder="Todas las mías" [showClear]="true"
                      styleClass="ep-sel" ariaLabel="Sucursal" appendTo="body" />
          } @else if (unaSucursal(); as s) {
            <span class="ep-suc-fija" pTooltip="Tu alcance es esta sucursal" tooltipPosition="bottom">
              <i class="pi pi-building" aria-hidden="true"></i> {{ s }}
            </span>
          }
          <app-table-density />
          <app-freshness-pill measures="fetch" [since]="cargadoAt()" [staleAfterSec]="600" />
          <app-context-help topic="compras-entradas" />
          <button pButton type="button" class="p-button-sm p-button-text" [disabled]="loading()" (click)="reload()">
            <span class="p-button-icon p-button-icon-left pi pi-refresh" aria-hidden="true"></span>
            <span class="p-button-label">Actualizar</span>
          </button>
        </div>
      </header>

      <!-- [NAV.7] Captura es una pestaña del apartado «Vale de entrada»; desde [PQ.112.5] N2.3 la primera es «Por registrar». -->
      <app-page-tabs [tabs]="tabs" />

      @if (sinAlcance()) {
        <!-- Fail-closed explicado: sin sucursal en la ficha no hay filas, y una tabla vacía se
             lee como "el sistema no funciona". -->
        <div class="ep-block" role="status">
          <i class="pi pi-lock" aria-hidden="true"></i>
          <div>
            <p class="ep-block-t">Tu usuario no tiene sucursal asignada</p>
            <p class="ep-block-s">Sin sucursal no hay entradas que mostrarte. Pedile a Sistemas que te
              configure el alcance de sucursal y vuelve a entrar.</p>
          </div>
        </div>
      } @else {

        @if (report(); as r) {
          <!-- Answer-first (DESIGN Q.1): una oración con lo que falta, antes de la tabla. -->
          <p class="ep-verdict" [class.is-done]="faltan(r) === 0" [class.is-late]="r.kpis.atrasadas > 0">
            @if (faltan(r) === 0) {
              <i class="pi pi-check-circle" aria-hidden="true"></i> Todo al día — no te falta subir nada.
              @if (r.kpis.internas) {
                · <button type="button" class="ep-late-btn" (click)="setEstado('interna')">{{ r.kpis.internas }} internas no llevan factura</button>
              }
            } @else {
              Te faltan <b>{{ faltan(r) }}</b> facturas de {{ r.kpis.entradas }}
              @if (r.kpis.internas) {
                · <button type="button" class="ep-late-btn" (click)="setEstado('interna')">{{ r.kpis.internas }} internas no llevan factura</button>
              }
              @if (r.kpis.atrasadas > 0) {
                · <button type="button" class="ep-late-btn" (click)="soloAtrasadas()"
                          [pTooltip]="'Más de ' + r.settings.sla_capture_days + ' días sin factura'" tooltipPosition="bottom">
                  {{ r.kpis.atrasadas }} ya pasaron los {{ r.settings.sla_capture_days }} días
                </button>
              }
              <span class="ep-bar" [attr.aria-label]="avance(r) + '% subido'">
                <span [style.width.%]="avance(r)"></span>
              </span>
              <em>{{ avance(r) }}% subido</em>
            }
          </p>

          <!-- RE.28.3 — llegó mercancía mientras trabajabas. Es un contador y no una recarga
               sola: acá hay una bandeja de PDFs a medio leer, y refrescar la tabla debajo movería
               las filas sobre las que estás soltando. Vos decidís cuándo. -->
          @if (nuevas() > 0) {
            <button type="button" class="ep-nuevas" (click)="verNuevas()"
                    [attr.aria-label]="nuevas() + ' órdenes de entrada nuevas — actualizar la lista'">
              <i class="pi pi-arrow-down" aria-hidden="true"></i>
              {{ nuevas() }} orden{{ nuevas() > 1 ? 'es' : '' }} nueva{{ nuevas() > 1 ? 's' : '' }} — actualizar
            </button>
          }

          @if (r.kpis.rechazados > 0 && estado() !== 'rechazado') {
            <!-- Una factura devuelta se quedaba muerta: el que la subió nunca se enteraba. -->
            <button type="button" class="ep-returned" (click)="setEstado('rechazado')">
              <i class="pi pi-undo" aria-hidden="true"></i>
              <span><strong>{{ r.kpis.rechazados }}</strong> te {{ r.kpis.rechazados === 1 ? 'la devolvieron' : 'las devolvieron' }} — hay que volver a subirlas</span>
              <i class="pi pi-angle-right" aria-hidden="true"></i>
            </button>
          }
        }

        <div class="ep-filters">
          <app-segmented [options]="estadoOpts" [value]="estado()" (valueChange)="setEstado($event)" ariaLabel="Qué mostrar" />
          <!--
            Buscador con sugerencias. Antes había que teclear y adivinar: se filtraba recién al
            salir del campo o al dar Enter, y si no aparecía nada no se sabía si el folio estaba
            mal escrito o simplemente no había entrada. Ahora el resultado se ve mientras se
            escribe, con proveedor e importe, que es lo que permite reconocer la orden correcta.
          -->
          <div class="ep-ac" role="combobox" [attr.aria-expanded]="sugOpen()" aria-haspopup="listbox">
            <input pInputText [ngModel]="search()" (ngModelChange)="onSearch($event)"
                   (keydown)="onSearchKey($event)" (focus)="abrirSug()" (blur)="cerrarSug()"
                   placeholder="Últimos 4 del folio de la entrada o de su orden de entrada, o proveedor…" class="ep-search"
                   aria-label="Buscar entrada" autocomplete="off"
                   [attr.aria-activedescendant]="sugIdx() >= 0 ? 'sug-' + sugIdx() : null" />
            @if (search()) {
              <button type="button" class="ep-ac-x" (click)="limpiarBusqueda()" aria-label="Limpiar la búsqueda">
                <i class="pi pi-times" aria-hidden="true"></i>
              </button>
            }
            @if (sugOpen()) {
              <ul class="ep-ac-list" role="listbox" aria-label="Entradas que coinciden">
                @if (sugLoading()) {
                  <li class="ep-ac-msg"><i class="pi pi-spin pi-spinner" aria-hidden="true"></i> Buscando…</li>
                } @else if (!sug().length) {
                  <!-- Decir POR QUÉ no hay nada: el filtro de estado es la causa más común.
                       [RE.29.1] — y desde que hay periodo, el periodo es la otra. Nombrar sólo
                       el estado mandaría a mirar el filtro equivocado, y "Buscar en todas"
                       suelta LOS DOS (si sólo soltara el estado, el botón no escaparía). -->
                  <li class="ep-ac-msg">
                    Nada con «{{ search() }}» entre las <b>{{ etiquetaEstado() }}</b>@if (rango()) { <b>{{ ventanaTexto() }}</b> }.
                    <button type="button" class="ep-link" (mousedown)="$event.preventDefault()" (click)="buscarEnTodas()">
                      Buscar en todas
                    </button>
                  </li>
                } @else {
                  @for (e of sug(); track e.sucursal + '/' + e.folio; let i = $index) {
                    <li [id]="'sug-' + i" role="option" [attr.aria-selected]="sugIdx() === i"
                        class="ep-ac-op" [class.on]="sugIdx() === i"
                        (mousedown)="$event.preventDefault()" (click)="elegirSug(e)" (mouseenter)="sugIdx.set(i)">
                      <b class="mono">{{ ultimos4(e.folio) }}</b>
                      <span>{{ e.proveedor_nombre || e.proveedor_code || '—' }}@if (difOrden(e)) { <small class="ep-ac-oe"> · orden de entrada {{ ultimos4(e.orden_entrada_folio!) }}</small> }</span>
                      <em class="mono">{{ money(e.monto) }}</em>
                      <i class="ep-ac-d" [class.late]="e.atrasada">{{ e.dias }}d</i>
                    </li>
                  }
                }
              </ul>
            }
          </div>
          <!--
            [RE.29.1] — EL PERIODO. Mismo control que el Listado y que /compras/costo-neto: el
            capturista también trabaja por mes ("lo que entró en agosto y sigue sin factura"), y
            acá la única ventana era el botón de rezago. Sin labels porque esta barra no los usa
            (es una fila plana); el placeholder y el aria-label nombran cada control.
            minDate/maxDate cruzados: el rango invertido no se puede ni teclear.
          -->
          <p-select [options]="presetOpts" [ngModel]="preset()" (onChange)="onPreset($event.value)"
                    optionLabel="label" optionValue="value" placeholder="Rango rápido" [showClear]="true"
                    appendTo="body" styleClass="ep-sel" ariaLabel="Rango de fecha rápido" />
          <p-datepicker [ngModel]="dateFrom()" (onSelect)="onDate('from', $event)" (onClear)="onDate('from', null)"
                        dateFormat="yy-mm-dd" [showIcon]="true" [showClear]="true" [maxDate]="dateTo()"
                        appendTo="body" placeholder="Desde" styleClass="ep-dp" ariaLabel="Desde" />
          <p-datepicker [ngModel]="dateTo()" (onSelect)="onDate('to', $event)" (onClear)="onDate('to', null)"
                        dateFormat="yy-mm-dd" [showIcon]="true" [showClear]="true" [minDate]="dateFrom()"
                        appendTo="body" placeholder="Hasta" styleClass="ep-dp" ariaLabel="Hasta" />
          @if (rango()) {
            <button pButton type="button" class="p-button-sm p-button-text" (click)="limpiarPeriodo()"
                    [pTooltip]="'Volver al periodo del proceso (' + ventanaTexto() + ' puesto a mano)'" tooltipPosition="bottom">
              <span class="p-button-icon p-button-icon-left pi pi-filter-slash" aria-hidden="true"></span>
              <span class="p-button-label">Limpiar periodo</span>
            </button>
          } @else if (rezago()) {
            <button pButton type="button" class="p-button-sm p-button-text" (click)="setRezago(false)"
                    pTooltip="Volver al periodo del proceso" tooltipPosition="bottom">
              <span class="p-button-icon p-button-icon-left pi pi-arrow-left" aria-hidden="true"></span>
              <span class="p-button-label">Salir del rezago</span>
            </button>
          } @else if (report()?.settings; as cfg) {
            <button pButton type="button" class="p-button-sm p-button-text ep-rezago" (click)="setRezago(true)"
                    [pTooltip]="'Entradas anteriores al ' + cfg.reception_start + ' — fuera del proceso vivo'" tooltipPosition="bottom">
              <span class="p-button-icon p-button-icon-left pi pi-history" aria-hidden="true"></span>
              <span class="p-button-label">Ver rezago</span>
            </button>
          }
          <span class="ep-sp"></span>
          @if (canManage()) {
            <label class="ep-pick small">
              <i class="pi pi-file-pdf" aria-hidden="true"></i> Elegir PDFs…
              <input type="file" accept="application/pdf" multiple (change)="onFiles($event)" hidden />
            </label>
          }
        </div>

        <div class="ep-body">
          <!-- Zona de soltado de TODA la tabla: si el PDF no cae sobre una fila, se enlaza por
               el folio que lea el OCR. Es el camino "tengo el papel y no sé de qué orden es". -->
          <!-- [RE.98] .dt-scope: la caja de la lista es el contenedor que mide dense-table.css. Por debajo de 34rem (el
               celular) cada orden se apila; en la lap y el escritorio sigue la tabla densa de RE.16.4. -->
          <div class="ep-tablewrap dt-scope" [class.dragging]="dragTabla()"
               (dragover)="onDragOverTabla($event)" (dragleave)="onDragLeaveTabla($event)" (drop)="onDropTabla($event)">
            @if (error()) {
              <app-load-state [error]="error()" (retry)="reload()" />
            } @else if (loading() && !report()) {
              <app-load-state [loading]="true" [skeletonRows]="10" />
            } @else if (rows().length === 0) {
              <app-load-state [isEmpty]="true" emptyIcon="pi-check-circle"
                              [emptyTitle]="estado() === 'pendiente' ? 'No te falta ninguna factura' : 'Sin entradas en este filtro'"
                              [emptyHint]="estado() === 'pendiente' ? 'Cuando el ERP registre una orden nueva, aparece acá sola.' : 'Prueba con otro estado o quita el buscador.'"
                              [emptyCta]="estado() === 'pendiente' ? null : 'Ver lo que falta subir'"
                              emptyCtaIcon="pi pi-list" (cta)="setEstado('pendiente')" />
            } @else {
              <!-- El modificador frozen-first afuera: congelaba la columna "Días" (3 caracteres) y le
                   dibujaba una línea vertical al lado. La regla pide congelar la columna
                   IDENTIFICADORA, y acá con 6 columnas no hay scroll horizontal que congelar.
                   El modificador compact afuera también: pisaba el alto de fila con !important. -->
              <!-- [RE.98] Apilada, la tabla pierde su encabezado y con él ORDENAR: la barra lo repone, con el mismo estado. -->
              <div class="dt-orden" role="group" aria-label="Ordenar la lista">
                <span>Ordenar</span>
                <button type="button" class="surf-sort" (click)="ordenarPor('fecha', 'desc')" [attr.aria-pressed]="sort().field === 'fecha'">
                  Recepción <i [class]="sortIcon(sort(), 'fecha')" aria-hidden="true"></i>
                </button>
                <button type="button" class="surf-sort" (click)="ordenarPor('proveedor', 'asc')" [attr.aria-pressed]="sort().field === 'proveedor'">
                  Proveedor <i [class]="sortIcon(sort(), 'proveedor')" aria-hidden="true"></i>
                </button>
                <button type="button" class="surf-sort" (click)="ordenarPor('monto', 'desc')" [attr.aria-pressed]="sort().field === 'monto'">
                  Total Kepler <i [class]="sortIcon(sort(), 'monto')" aria-hidden="true"></i>
                </button>
              </div>
              <!-- [RE.98] Cada celda lleva su rótulo (data-label) y role="cell": apilada, el rol implícito de la celda se pierde.
                   El proveedor sube al tope como identidad (.dt-id), igual que en Revisión de facturas. -->
              <table class="surf-table surf-table--plain surf-table--sticky ep-table dt-stack"
                     [class.loading]="loading()" [class.is-dense]="density.dense()">
                <colgroup>
                  <col class="c-dias" /><col class="c-folio" /><col />
                  <col class="c-fecha" /><col class="c-monto" /><col class="c-cta" />
                </colgroup>
                <!-- RE.20.2 — encabezados ordenables. Sólo las tres columnas que contestan una
                     pregunta de trabajo: cuándo llegó, de quién es, cuánto es. Días es la MISMA
                     fecha en otra unidad, así que no se ordena aparte: dos encabezados activos
                     por un solo criterio se leen como dos órdenes distintos. -->
                <thead>
                  <tr>
                    <th scope="col" class="comm-num" pTooltip="Días desde la recepción" tooltipPosition="top">Días</th>
                    <th scope="col">Folio</th>
                    <th scope="col" [attr.aria-sort]="ariaSort(sort(), 'proveedor')">
                      <button type="button" class="surf-sort" (click)="ordenarPor('proveedor', 'asc')"
                              aria-label="Ordenar por proveedor">
                        Proveedor <i [class]="sortIcon(sort(), 'proveedor')" aria-hidden="true"></i>
                      </button>
                    </th>
                    <th scope="col" class="comm-num" [attr.aria-sort]="ariaSort(sort(), 'fecha')">
                      <button type="button" class="surf-sort" (click)="ordenarPor('fecha', 'desc')"
                              aria-label="Ordenar por fecha de recepción">
                        Recepción <i [class]="sortIcon(sort(), 'fecha')" aria-hidden="true"></i>
                      </button>
                    </th>
                    <th scope="col" class="comm-num" [attr.aria-sort]="ariaSort(sort(), 'monto')">
                      <button type="button" class="surf-sort" (click)="ordenarPor('monto', 'desc')"
                              aria-label="Ordenar por total de Kepler">
                        Total Kepler <i [class]="sortIcon(sort(), 'monto')" aria-hidden="true"></i>
                      </button>
                    </th>
                    <th scope="col">Factura</th>
                  </tr>
                </thead>
                <tbody>
                  @for (c of rows(); track c.sucursal + '/' + c.folio) {
                    <tr [class.is-drop]="dragFila() === clave(c)"
                        [class.is-open]="abierta() && clave(abierta()!) === clave(c)"
                        (dragover)="onDragOverFila($event, c)" (dragleave)="onDragLeaveFila($event)"
                        (drop)="onDropFila($event, c)">
                      <!-- [RE.98] Las celdas de varias piezas van en UN elemento: apilada, la celda es flex y sin
                           envoltura reparte cada pieza como columna aparte. En la tabla ancha la envoltura no cambia nada. -->
                      <td class="comm-num ep-dias dt-num" [class]="'is-' + tono(c)" data-label="Días desde la recepción" role="cell"><span>{{ c.dias }}<em>d</em></span></td>
                      <td class="ep-folio" data-label="Folio" role="cell"><div>
                        <!-- RE.19 — el folio abre QUÉ TRAE la orden. El que sube tiene una factura
                             en la mano y necesita saber si es de esta orden; hasta acá sólo veía
                             proveedor y total, y para ver los productos tenía que irse a otra
                             pantalla del Control de entradas. -->
                        <button type="button" class="comm-code ep-folio-btn" (click)="abrirDetalle(c)"
                                [pTooltip]="'Entrada (aplicación) ' + c.folio + (c.orden_entrada_folio ? ' · orden de entrada ' + c.orden_entrada_folio : '') + ' — ver qué trae'" tooltipPosition="top">
                          {{ ultimos4(c.folio) }}
                        </button>
                        @if (variasSucursales()) { <em>{{ suc(c.sucursal) }}</em> }
                        <!-- [PQ.81] el folio de su ORDEN DE ENTRADA, que casi nunca es el mismo número: buscar «1062»
                             pensando en la orden 1062 llevaba a la entrada 1062, que es de la orden 1065 -->
                        @if (difOrden(c)) { <em>orden {{ ultimos4(c.orden_entrada_folio!) }}</em> }
                      </div></td>
                      <td class="ep-prov dt-id" role="cell"><div>
                        <span class="ep-prov-n" [pTooltip]="c.proveedor_nombre || ''" tooltipPosition="top">{{ c.proveedor_nombre || c.proveedor_code || '—' }}</span>
                        @if (c.deposit_status === 'rechazado') {
                          <!-- El motivo va EN la fila: el catálogo tipificado sólo sirve si el que
                               tiene que corregir lo ve sin abrir nada. -->
                          <p-tag [value]="'Devuelta: ' + porQue(c)" severity="danger" styleClass="ep-tag" />
                        }
                      </div></td>
                      <td class="comm-num" data-label="Recepción" role="cell"><span>
                        {{ c.receipt_date | date:'dd/MM' }}
                        @if (c.fecha_futura) {
                          <i class="pi pi-exclamation-triangle ep-warn" pTooltip="Fecha capturada adelantada en el ERP" tooltipPosition="top"></i>
                        }
                      </span></td>
                      <td class="comm-num ep-monto dt-num" data-label="Total Kepler" role="cell">{{ money(c.monto) }}</td>
                      <td class="ep-cta" data-label="Factura" role="cell">
                        @if (verDescartadas()) {
                          <!-- RE.20.3 — acá no se sube nada: alguien con permiso de validar
                               decidió que esta entrada nunca va a tener factura. Se dice el
                               motivo para que el que la venía persiguiendo deje de hacerlo. -->
                          <span class="ep-descartada">
                            <i class="pi pi-ban" aria-hidden="true"></i>
                            {{ motivoDescarteLabel(c.descarte_motivo) || 'Fuera del proceso' }}
                          </span>
                        } @else if (c.interna) {
                          <!-- [RE.87] Nadie la tiene que subir: el proveedor es la propia empresa. El motivo va escrito, no sólo en el tooltip. -->
                          <span class="ep-descartada" [pTooltip]="MOTIVO_INTERNA" tooltipPosition="left">
                            <i class="pi pi-building" aria-hidden="true"></i>
                            Interna · no lleva factura{{ c.concepto ? ' · ' + c.concepto : '' }}
                          </span>
                        } @else if (dragFila() === clave(c)) {
                          <b class="ep-drophere"><i class="pi pi-download" aria-hidden="true"></i> Suelta acá el PDF</b>
                        } @else if (c.deposit_status === 'validado') {
                          <span class="ep-ok"><i class="pi pi-check" aria-hidden="true"></i> Validada</span>
                        } @else if (c.deposit_status === 'recibido') {
                          <span class="ep-wait">Por revisar
                            @if (!c.monto_match) {
                              <i class="pi pi-exclamation-triangle ep-warn" pTooltip="El total de la factura no cuadra con Kepler" tooltipPosition="top"></i>
                            }
                          </span>
                          <!-- [RE.101] La marca del SAT de la factura, con la misma regla que la tarjeta al soltarla. -->
                          @if (satSinDato(c.expediente)) {
                            <span class="ep-sat-fila"><i class="pi pi-minus" aria-hidden="true"></i> SAT: sin dato</span>
                          } @else if (c.expediente?.sat; as s) {
                            <span class="ep-sat-fila"><i class="pi" [ngClass]="iconoSat(s)" aria-hidden="true"></i> {{ etiquetaSat(s) }}</span>
                          } @else if (c.expediente?.sat_sin_dato; as m) {
                            <!-- [RE.101.1] Sin CFDI y sin señal de factura: no se afirma «No está en el SAT»; se dice por qué. -->
                            <span class="ep-sat-fila"><i class="pi pi-minus" aria-hidden="true"></i> SAT: sin dato · {{ etiquetaSatSinDato(m) }}</span>
                          }
                        } @else if (canManage()) {
                          <label class="ep-rowpick">
                            <span class="ep-rp-ancho">{{ c.deposit_status === 'rechazado' ? 'Soltar el PDF corregido' : 'Soltar PDF' }} · <b>elegir</b></span>
                            <!-- [RE.98] En el celular no se arrastra un archivo: «Soltar» no se puede cumplir ahí. -->
                            <b class="ep-rp-angosto">{{ c.deposit_status === 'rechazado' ? 'Elegir el PDF corregido' : 'Elegir el PDF' }}</b>
                            <input type="file" accept="application/pdf" multiple hidden (change)="onFilesFila($event, c)" />
                          </label>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
                <!-- RE.17.6 — DESIGN §O.2 (Almacén/Compras): la grid lleva totales a la vista.
                     La tabla decía "te faltan 47 facturas" arriba y no cuánto dinero eran las
                     que estabas mirando, que es lo que ordena por dónde empezar. -->
                <tfoot>
                  <tr>
                    <td colspan="4">Esta página · {{ rows().length }} {{ rows().length === 1 ? 'orden' : 'órdenes' }}</td>
                    <td class="comm-num ep-monto">{{ money(totalPagina()) }}</td>
                    <td>
                      @if (sinFacturaPagina() > 0) {
                        {{ sinFacturaPagina() }} sin factura
                      }
                    </td>
                  </tr>
                </tfoot>
              </table>
              <!-- [RE.98] El pie no sobrevive al apilado: la tira lo repone con las mismas cifras. -->
              <div class="dt-totales" role="group" aria-label="Totales de esta página">
                <p>Esta página · <strong>{{ rows().length }}</strong> {{ rows().length === 1 ? 'orden' : 'órdenes' }}</p>
                <dl>
                  <div><dt>Total Kepler</dt><dd>{{ money(totalPagina()) }}</dd></div>
                  @if (sinFacturaPagina() > 0) {
                    <div><dt>Sin factura</dt><dd>{{ sinFacturaPagina() }} {{ sinFacturaPagina() === 1 ? 'orden' : 'órdenes' }}</dd></div>
                  }
                </dl>
              </div>

              @if (report(); as r) {
                <div class="ep-pager">
                  <!-- RE.20.2 — el orden, dicho. La flecha del encabezado es la convención, pero
                       acá el que trabaja no vive en tablas: si no dice "de la más reciente a la
                       más vieja", el que ve una fecha rara no sabe si el orden está mal o los
                       datos. Además es el aviso de que el orden cambió sin scrollear arriba. -->
                  <span>{{ desde() }}–{{ hasta() }} de <strong>{{ r.total }}</strong><em class="ep-orden">{{ ordenTexto() }}</em></span>
                  <button pButton type="button" class="p-button-sm p-button-text" [disabled]="page() === 1 || loading()" (click)="irPagina(page() - 1)">
                    <span class="p-button-icon pi pi-angle-left" aria-hidden="true"></span><span class="p-button-label">Anterior</span>
                  </button>
                  <button pButton type="button" class="p-button-sm p-button-text" [disabled]="hasta() >= r.total || loading()" (click)="irPagina(page() + 1)">
                    <span class="p-button-label">Siguiente</span><span class="p-button-icon pi pi-angle-right" aria-hidden="true"></span>
                  </button>
                </div>
              }
            }

            @if (dragTabla() && !dragFila()) {
              <div class="ep-dropveil" aria-hidden="true">
                <div>
                  <i class="pi pi-download" aria-hidden="true"></i>
                  <b>Suelta los PDFs</b>
                  <em>los enlazo por el folio que traigan</em>
                </div>
              </div>
            }
          </div>

        </div>

        @if (canManage()) {
          <!-- El lote dejó de ser una pantalla: soltar N archivos ES el lote. Se dice acá porque
               nadie descubre solo una interacción que no está escrita. -->
          <p class="ep-lote-hint">
            <b>¿Muchas de una vez?</b> Suelta <b>varios PDFs</b> en cualquier parte de la tabla: los
            enlazo por folio y sólo confirmas. Hasta {{ tope() }} por vez.
          </p>
        }
      }
    </div>

    <!--
      RE.19 — **Qué trae esta orden.** El capturista tiene una factura en la mano y la pregunta
      que se hace es "¿es de esta orden?". La tabla contesta proveedor y total; lo que lo
      confirma son los PRODUCTOS, y estaban a dos pantallas de distancia (Control de entradas ·
      Todas las entradas). Es lectura, así que va en el cajón canónico de detalle y la lista se
      sigue viendo detrás.
    -->
    <app-side-peek [(open)]="detalleAbierto" [width]="760" title="Qué trae esta entrada"
                   [subtitle]="detalleSubtitulo()">
      @if (detalleLoading()) {
        <div class="ep-det-skel" aria-busy="true" aria-label="Cargando el detalle">
          @for (i of [1,2,3,4,5,6]; track i) { <span class="ep-sk"></span> }
        </div>
      } @else if (detalleError()) {
        <app-load-state [error]="detalleError()" (retry)="recargarDetalle()" />
      } @else if (detalle(); as d) {
        <dl class="ep-det-ficha">
          <div><dt>Proveedor</dt><dd>{{ d.entrada.proveedor_nombre || d.entrada.proveedor_code || '—' }}</dd></div>
          <div><dt>Recepción</dt><dd>{{ d.entrada.receipt_date | date:'dd/MM/yy' }}</dd></div>
          <!-- [PQ.81] la cadena de Kepler con sus nombres: la entrada (aplicación) viene de una orden de
               entrada, y ésa de un vale y una OC. La remisión es lo que trae el papel del proveedor. -->
          <div><dt>Orden de entrada</dt><dd class="mono">{{ d.entrada.orden_entrada_folio || '—' }}@if (d.entrada.referencia) { <span class="ep-det-rem">· remisión {{ d.entrada.referencia }}</span> }</dd></div>
          <div><dt>OC / Vale</dt><dd class="mono">{{ d.entrada.oc_folio || '—' }} / {{ d.entrada.vale_folio || '—' }}</dd></div>
          <div><dt>Total Kepler</dt><dd class="mono ep-det-total">{{ money(d.entrada.monto) }}</dd></div>
        </dl>

        @if (d.entrada.concepto) { <p class="ep-det-concepto">{{ d.entrada.concepto }}</p> }

        <!-- Lo que se vino a ver. -->
        <p class="ep-det-lbl">{{ plural(d.lineas.length, 'producto', 'productos') }}</p>
        @if (!d.lineas.length) {
          <p class="ep-det-none">
            Kepler no tiene renglones de detalle para esta orden. Suele pasar con las capturas de
            oficinas, que traen un solo concepto con el total en vez de los productos.
          </p>
        } @else {
          <!-- [RE.98] En el celular el cajón ocupa la pantalla y los productos se apilan; a 760 px sigue la tabla. El
               .dt-scope va AFUERA de la caja para que la consulta pueda soltarle el alto: apilada, un solo desplazamiento. -->
          <div class="dt-scope"><div class="ep-det-wrap">
            <table class="surf-table surf-table--plain ep-det-tabla dt-stack">
              <thead>
                <tr>
                  <th scope="col">SKU</th><th scope="col">Producto</th>
                  <th scope="col" class="comm-num">Cant.</th>
                  <th scope="col" class="comm-num">Importe</th>
                </tr>
              </thead>
              <tbody>
                @for (l of d.lineas; track l.linea) {
                  <tr>
                    <td class="mono" data-label="SKU" role="cell">{{ l.sku || '—' }}</td>
                    <td class="dt-id" role="cell" [title]="l.nombre || ''">{{ l.nombre || '—' }}</td>
                    <td class="comm-num mono dt-num" data-label="Cantidad" role="cell"><span>{{ l.cantidad | number:'1.0-2' }}<em class="ep-det-u">{{ l.unidad || '' }}</em></span></td>
                    <td class="comm-num mono dt-num" data-label="Importe" role="cell">{{ money(l.importe) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div></div>
        }

        @if (d.cedis_twins?.length) {
          <p class="ep-det-none">
            <i class="pi pi-clone" aria-hidden="true"></i>
            Oficinas capturó esta misma recepción como
            <b class="mono">00/{{ d.cedis_twins![0].folio }}</b>. Subes la factura una sola vez, acá.
          </p>
        }

        <!-- Si ya tiene evidencia, se ve; si no, se puede subir sin cerrar el cajón. -->
        @if (d.deposits?.length) {
          <p class="ep-det-lbl">Factura adjunta</p>
          <div class="ep-det-doc">
            <app-doc-viewer [files]="hojasDe(d)" emptyTitle="Sin hoja" emptyHint="El expediente no trae archivo." />
          </div>
        } @else if (canManage()) {
          <label class="ep-pick">
            <i class="pi pi-file-pdf" aria-hidden="true"></i> Subir la factura de esta orden…
            <input type="file" accept="application/pdf" multiple hidden (change)="onFilesDetalle($event)" />
          </label>
        }
      }
    </app-side-peek>

    <!--
      Ventana de confirmación. Antes esto era un panel lateral, con el argumento de "que la
      tabla se siga viendo"; en uso real **la persona no se enteraba de que había pasado algo**
      al soltar el PDF. Soltar un archivo es el acto que dispara un envío: pide una ventana
      modal que muestre el análisis y pregunte, no una zona que aparece al costado.

      Se abre sola al soltar y se va sola al enviar: soltar → leer → confirmar → listo.
    -->
    <p-dialog [visible]="hojas().length > 0" (visibleChange)="onCerrarDialogo($event)" [modal]="true"
              [draggable]="false" [closable]="!guardando()" [closeOnEscape]="!guardando()"
              [style]="{ width: '44rem', maxWidth: '95vw' }" [breakpoints]="{ '720px': '96vw' }"
              [header]="tituloDialogo()">
      <div class="ep-dlg">
        @for (h of hojas(); track h.id) {
          <article class="ep-an" [class.bad]="h.estado === 'duplicada' || h.estado === 'error'">
            @if (hojas().length > 1) {
              <header class="ep-an-h">
                <i class="pi pi-file-pdf" aria-hidden="true"></i>
                <b [pTooltip]="h.name" tooltipPosition="top">{{ h.name }}</b>
                <span class="ep-sp"></span>
                <button type="button" class="ep-x" (click)="quitar(h)" [attr.aria-label]="'Quitar ' + h.name">
                  <i class="pi pi-times" aria-hidden="true"></i>
                </button>
              </header>
            }

            @switch (h.estado) {
              @case ('leyendo') {
                <p class="ep-an-msg"><i class="pi pi-spin pi-spinner" aria-hidden="true"></i> Leyendo <b>{{ h.name }}</b>…</p>
              }
              @case ('duplicada') {
                @if (h.dupMisma; as m) {
                  <!-- [RE.88] No es un error: la mercancía llegó en dos entradas con la misma factura. Se liga con motivo. -->
                  <p class="ep-veredicto warn" role="status">
                    <i class="pi pi-link" aria-hidden="true"></i>
                    <span>Es la <b>misma factura</b> que la entrada <b class="mono">{{ m.hermana.sucursal }}/{{ m.hermana.folio }}</b>:
                      las dos citan <b class="mono">{{ m.referencia }}</b> en Kepler. El PDF no se vuelve a subir; esta entrada se liga a esa factura.</span>
                  </p>
                  <p class="ep-an-msg">
                    @if (m.diferencia === null) { No se pudo leer el total de la factura. }
                    @else if (m.diferencia === 0) { Las entradas suman {{ money(m.suma_entradas) }}, lo mismo que la factura. }
                    @else {
                      Las entradas suman <b>{{ money(m.suma_entradas) }}</b> y la factura{{ m.factura_fuente === 'papel' ? ' (leída del PDF)' : '' }}
                      <b>{{ money(m.factura_total) }}</b>: {{ m.diferencia > 0 ? 'sobran' : 'faltan' }} <b>{{ money(abs(m.diferencia)) }}</b>.
                      Revisa en el papel si esta mercancía viene en la factura.
                    }
                  </p>
                  @if (m.no_se_puede) {
                    <p class="ep-an-msg is-bad"><i class="pi pi-ban" aria-hidden="true"></i> {{ m.no_se_puede }}</p>
                  } @else if (canValidate()) {
                    <div class="ep-liga">
                      <label class="ep-liga-lbl" [for]="'liga-' + h.id">Por qué esta entrada es parte de esa factura</label>
                      <input pInputText [id]="'liga-' + h.id" class="ep-liga-in" [ngModel]="h.motivoLiga ?? ''" (ngModelChange)="parcharMotivoLiga(h, $event)"
                             [disabled]="!!h.ligando" maxlength="300" />
                      <p-button type="button" size="small" icon="pi pi-link" label="Ligar con motivo"
                                [loading]="!!h.ligando" [disabled]="(h.motivoLiga ?? '').trim().length < MOTIVO_LIGA_MIN"
                                (onClick)="ligarMisma(h, m)" />
                    </div>
                    @if (h.ligaError) { <p class="ep-an-msg is-bad">{{ h.ligaError }}</p> }
                  } @else {
                    <p class="ep-an-msg">La liga quien valida facturas, en
                      <a [routerLink]="['/compras/revision-facturas']" [queryParams]="{ suc: m.hermana.sucursal }">Aplicación</a>.</p>
                  }
                } @else {
                  <p class="ep-an-msg is-bad">
                    <i class="pi pi-ban" aria-hidden="true"></i>
                    @if (h.dupMensaje) { {{ h.dupMensaje }} }
                    @else { Este PDF ya está subido en la entrada <b class="mono">{{ h.dupDe }}</b>. No se vuelve a guardar. }
                  </p>
                }
              }
              @case ('error') {
                <p class="ep-an-msg is-bad"><i class="pi pi-times-circle" aria-hidden="true"></i> {{ h.motivo || 'No se pudo procesar' }}</p>
              }
              @case ('guardada') {
                <!-- Instante entre que el server confirma y la hoja sale de la bandeja. Sin esta
                     rama caería en el @default y mostraría el buscador de entrada por un frame. -->
                <p class="ep-an-msg"><i class="pi pi-check" aria-hidden="true"></i> Enviada.</p>
              }
              @case ('enlazada') {
                <!-- El veredicto primero, en una oración. Lo que sigue es el respaldo. -->
                <p class="ep-veredicto" [class.ok]="cuadre(h)" [class.warn]="cuadre(h) === false" role="status">
                  @if (cuadre(h) && porGemela(h)) {
                    <i class="pi pi-check-circle" aria-hidden="true"></i>
                    <span><b>Cuadra</b> con la captura de <b>oficinas</b>. Con la de la sucursal difiere {{ money(dif(h)) }}, y eso es normal: es la misma compra capturada dos veces.</span>
                  } @else if (cuadre(h)) {
                    <i class="pi pi-check-circle" aria-hidden="true"></i>
                    <span>La factura <b>cuadra</b> con el total de Kepler.</span>
                  } @else if (cuadre(h) === false && escalaHoja(h)) {
                    <!-- [RE.44] La misma cifra con el separador corrido: error de lectura, no descuadre. -->
                    <i class="pi pi-search" aria-hidden="true"></i>
                    <span>Se leyó <b>{{ money(h.total ?? h.subtotal) }}</b> y Kepler dice <b>{{ money(h.entrada!.monto) }}</b>: parece la misma cifra con el separador corrido. Confirma el total en el papel; se puede enviar.</span>
                  } @else if (cuadre(h) === false) {
                    <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
                    <span>La factura difiere <b>{{ money(dif(h)) }}</b> del total de Kepler. Se puede enviar igual: el revisor decide.</span>
                  } @else {
                    <i class="pi pi-info-circle" aria-hidden="true"></i>
                    <span>No pude leer el importe de la factura, así que no puedo comparar. Se puede enviar igual.</span>
                  }
                </p>

                <!-- [RE.101] La marca del SAT del papel (D1, D2): sólo si es factura (D4). Palabra e icono, sin color: ninguna
                     frena el envío. Cambiar «Qué es esta hoja» a factura la muestra sin volver a buscar. -->
                @if (h.role === 'factura' && h.sat) {
                  <p class="ep-an-msg" role="status" [class.ep-sat-err]="h.sat === 'error'">
                    @switch (h.sat) {
                      @case ('buscando') {
                        <i class="pi pi-spin pi-spinner" aria-hidden="true"></i> <span>Buscando su CFDI en el SAT…</span>
                      }
                      @case ('ligada') {
                        <i class="pi pi-check" aria-hidden="true"></i> <span><b>{{ etiquetaSat('ligada') }}</b>: es {{ nombreCfdi(h) }}.</span>
                      }
                      @case ('por_confirmar') {
                        <i class="pi pi-question-circle" aria-hidden="true"></i>
                        <span><b>{{ etiquetaSat('por_confirmar') }}</b>: @if (h.satCfdi) { se parece {{ alCfdi(h) }}. } @else { hay varios CFDI parecidos. }
                          Lo confirma quien valida; se puede enviar.</span>
                      }
                      @case ('no_llega') {
                        <i class="pi pi-clock" aria-hidden="true"></i> <span><b>{{ etiquetaSat('no_llega') }}</b>: no aparece en el SAT. Se puede enviar; se vuelve a buscar sola.</span>
                      }
                      @case ('no_esta') {
                        <i class="pi pi-minus-circle" aria-hidden="true"></i> <span><b>{{ etiquetaSat('no_esta') }}</b>: no aparece su CFDI. Se puede enviar; quien valida lo verá marcado.</span>
                      }
                      @case ('sin_senal') {
                        <i class="pi pi-minus" aria-hidden="true"></i> <span>SAT: sin dato; {{ textoSatSinDato(h.satSinDato) }}. Se puede enviar.</span>
                      }
                      @case ('sin_lectura') {
                        <i class="pi pi-minus" aria-hidden="true"></i> <span>SAT: sin dato; no se leyó el RFC, el total ni el folio fiscal. Se puede enviar.</span>
                      }
                      @case ('error') {
                        <i class="pi pi-exclamation-circle" aria-hidden="true"></i> <span>SAT: no se pudo buscar su CFDI. Se puede enviar.</span>
                        <button type="button" class="ep-link ep-sat-retry" (click)="reintentarSat(h)">Reintentar</button>
                      }
                      @default {
                        <i class="pi pi-minus" aria-hidden="true"></i> <span>SAT: sin dato. Se puede enviar.</span>
                      }
                    }
                  </p>
                }


                <!-- [RE.31] El duplicado que NO frena: la hoja ya estaba en una entrada que Kepler
                     borró. Se dice, porque esa evidencia vieja queda huerfana y el dato importa
                     para quien despues audite por que hay dos registros con la misma factura. -->
                @if (h.dupMuerta && h.dupDe) {
                  <p class="ep-veredicto warn" role="status">
                    <i class="pi pi-info-circle" aria-hidden="true"></i>
                    <span>Esta hoja ya estaba en la entrada <b class="mono">{{ h.dupDe }}</b>, que <b>Kepler ya borró</b>.
                      Se envía a la nueva; la evidencia vieja queda huérfana.</span>
                  </p>
                }

                <!-- [RE.42] Mismo folio que otra entrada, sin poder probar que es el mismo proveedor.
                     No frena: se dice, se envia, y queda escrito en la hoja para el revisor. -->
                @if (h.dupAviso) {
                  <p class="ep-veredicto warn" role="status">
                    <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
                    <span>{{ h.dupAviso }} Se puede enviar: el revisor lo verá marcado.</span>
                  </p>
                }

                <!-- El análisis: qué dice Kepler contra qué dice el papel, renglón por renglón. -->
                <table class="ep-cmp">
                  <thead>
                    <tr><th scope="col"><span class="sr-only">Concepto</span></th><th scope="col">En Kepler</th><th scope="col">En la factura</th></tr>
                  </thead>
                  <tbody>
                    <tr>
                      <th scope="row">Entrada</th>
                      <td class="mono">{{ h.entrada!.sucursal }}/{{ h.entrada!.folio }}</td>
                      <td class="mono">{{ h.folioOcr || '—' }}</td>
                    </tr>
                    <tr>
                      <th scope="row">Proveedor</th>
                      <td>{{ h.entrada!.proveedor_nombre || h.entrada!.proveedor_code || '—' }}</td>
                      <td>{{ h.ocr?.proveedor || '—' }}</td>
                    </tr>
                    <tr>
                      <th scope="row">Fecha</th>
                      <td class="mono">{{ h.entrada!.receipt_date | date:'dd/MM/yy' }}</td>
                      <td class="mono">{{ h.fecha || '—' }}</td>
                    </tr>
                    <tr class="ep-cmp-total">
                      <th scope="row">Total</th>
                      <td class="mono">{{ money(h.entrada!.monto) }}</td>
                      <td class="mono" [class.is-ok]="cuadre(h)" [class.is-warn]="cuadre(h) === false">
                        {{ h.total != null ? money(h.total) : (h.subtotal != null ? money(h.subtotal) + ' (subtotal)' : '—') }}
                      </td>
                    </tr>
                  </tbody>
                </table>

                @if (h.porMonto) {
                  <p class="ep-an-msg">
                    <i class="pi pi-exclamation-circle" aria-hidden="true"></i>
                    La enlacé por <b>importe</b>, no por folio (la factura no traía uno legible). Verifica que la entrada sea la correcta.
                  </p>
                }
                @if (h.entrada!.gemela_monto != null && h.entrada!.gemela_delta) {
                  <p class="ep-an-msg">
                    <i class="pi pi-clone" aria-hidden="true"></i>
                    Oficinas capturó esta misma recepción como <b class="mono">00/{{ h.entrada!.gemela_folio }}</b>
                    por <b>{{ money(h.entrada!.gemela_monto!) }}</b>.
                  </p>
                }

                <!-- RE.28 — QUÉ ES esta hoja. Iba clavado en "factura", y por eso desde el 27-ago
                     ninguna evidencia subida desde acá pudo traer la hoja interna: los controles
                     de paquete y de folio quedaron sin materia prima. Las opciones dependen de la
                     fuente de la entrada enlazada (Kepler pide otras hojas que Wincaja). -->
                <div class="ep-an-rol">
                  <label [attr.for]="'rol-' + h.id">Qué es esta hoja</label>
                  <p-select [inputId]="'rol-' + h.id" [options]="rolesDe(h)"
                            [ngModel]="h.role" (ngModelChange)="setRol(h, $event)"
                            [ngModelOptions]="{ standalone: true }"
                            optionLabel="label" optionValue="value" appendTo="body"></p-select>
                  @if (h.role === 'orden_entrada') {
                    <small class="ep-hint">Con nuestra hoja adentro se puede verificar que la evidencia es de esta orden.</small>
                  }
                </div>

                <!-- RE.17.6 — la hoja, antes de mandarla. Acá se confirma una factura de seis
                     cifras y lo único que se veía era lo que leyó el OCR: si leyó mal el total,
                     o el escáner cortó la hoja, no había forma de notarlo hasta el revisor. -->
                <div class="ep-an-acts">
                  <button type="button" class="ep-link" (click)="alternarVista(h)"
                          [attr.aria-expanded]="vista() === h.id">
                    <i class="pi" [ngClass]="vista() === h.id ? 'pi-eye-slash' : 'pi-eye'" aria-hidden="true"></i>
                    {{ vista() === h.id ? 'Ocultar la hoja' : 'Ver la hoja' }}
                  </button>
                  <button type="button" class="ep-link" (click)="desenlazar(h)">No es esta entrada — cambiarla</button>
                </div>
                @if (vista() === h.id) {
                  <div class="ep-an-doc">
                    <app-doc-viewer [files]="archivoDe(h)"
                                    emptyTitle="No se pudo previsualizar"
                                    emptyHint="El archivo se va a enviar igual; ábrelo desde tu carpeta si quieres revisarlo." />
                  </div>
                }
              }
              @default {
                <!-- ambigua / sin_match: la decisión es del humano, con los candidatos a la
                     vista y un buscador por folio. -->
                <p class="ep-an-msg">
                  @if (h.estado === 'ambigua') { Hay más de una orden que le queda a <b>{{ h.name }}</b>. Elige cuál: }
                  @else { No encontré la orden de <b>{{ h.name }}</b>. Búscala por folio o proveedor: }
                  @if (h.total != null) { <em>(leí {{ money(h.total) }}@if (h.folioOcr) { · folio {{ h.folioOcr }} })</em> }
                </p>
                <div class="ep-find">
                  <input pInputText [ngModel]="h.busqueda" (ngModelChange)="setBusqueda(h, $event)"
                         (keyup.enter)="buscar(h)" placeholder="Folio o proveedor" class="ep-find-in"
                         [attr.aria-label]="'Buscar la entrada de ' + h.name" />
                  <button pButton type="button" class="p-button-sm" [loading]="!!h.buscando" (click)="buscar(h)">
                    <span class="p-button-label">Buscar</span>
                  </button>
                </div>
                @for (e of h.candidatas || []; track e.sucursal + '/' + e.folio) {
                  <button type="button" class="ep-cand" (click)="elegir(h, e)">
                    <b class="mono">{{ e.sucursal }}/{{ ultimos4(e.folio) }}</b>
                    <span>{{ e.proveedor_nombre || e.proveedor_code || '—' }}</span>
                    <em class="mono">{{ money(e.monto) }}</em>
                  </button>
                }
              }
            }
          </article>
        }

        <!-- RE.28 — qué le falta a cada expediente, por EXPEDIENTE y no por hoja: dos hojas de
             una misma factura son un paquete. INFORMA, no bloquea: acá el capturista sube lo que
             tiene cuando lo tiene, y frenarlo sería cambiar adopción por completitud con el 87%
             de las entradas sin ninguna evidencia. El "cómo se cumplió" distingue lo que declaró
             el capturista de lo que reconoció el OCR — una palomita sin origen es caja negra. -->
        @if (expedientes().length && sinHojaInterna()) {
          <div class="ep-falta">
            <p>
              <i class="pi pi-info-circle" aria-hidden="true"></i>
              @if (sinHojaInterna() === expedientes().length) {
                Ninguno lleva <b>nuestra hoja de entrada</b>. Se puede enviar igual — con ella,
                el sistema puede verificar que la evidencia es de esta orden y no de otra.
              } @else {
                {{ sinHojaInterna() }} de {{ expedientes().length }} van sin <b>nuestra hoja de entrada</b>.
                Se pueden enviar igual.
              }
            </p>
            @for (x of expedientes(); track x.clave) {
              <ul class="ep-falta-l">
                <li class="ep-falta-h"><b class="mono">{{ x.entrada.sucursal }}/{{ ultimos4(x.entrada.folio) }}</b></li>
                @for (c of x.checklist; track c.label) {
                  <li [class.ok]="c.ok">
                    <i class="pi" [ngClass]="c.ok ? 'pi-check' : 'pi-minus'" aria-hidden="true"></i>
                    {{ c.label }}
                    @if (c.ok && c.via === 'auto') {
                      <em>lo reconoció el lector{{ c.page ? ' (pág. ' + c.page + ')' : '' }}</em>
                    } @else if (c.ok) { <em>lo declaraste tú</em> }
                    @else if (c.optional) { <em>opcional</em> }
                  </li>
                }
              </ul>
            }
          </div>
        }

        @if (capError()) { <p class="ep-err">{{ capError() }}</p> }
      </div>

      <ng-template #footer>
        <span class="ep-dlg-n">
          @if (leyendo()) { Leyendo… }
          @else if (nBloqueadas()) { {{ nBloqueadas() }} sin resolver }
        </span>
        <button pButton type="button" text [disabled]="guardando()" (click)="limpiar()">
          <span class="p-button-label">Cancelar</span>
        </button>
        <button pButton type="button" [loading]="guardando()" [disabled]="!nExpedientes() || guardando() || leyendo()"
                (click)="guardar()">
          <span class="p-button-icon p-button-icon-left pi pi-check" aria-hidden="true"></span>
          <span class="p-button-label">{{ nExpedientes() > 1 ? 'Enviar ' + nExpedientes() + ' facturas' : 'Sí, enviar la factura' }}</span>
        </button>
      </ng-template>
    </p-dialog>
  `,
  styles: [`
    :host { display: block; }

    .ep-head-actions { display: flex; align-items: center; gap: var(--sp-2); flex-wrap: wrap; }

    /* RE.17.6 — la hoja dentro de la ventana de confirmación. Alto acotado: el visor tiene
       pantalla completa para cuando hace falta leer letra chica. */
    .ep-an-acts { display: flex; align-items: center; gap: var(--sp-3); flex-wrap: wrap; }
    .ep-an-doc { height: 22rem; margin-top: var(--sp-2); }

    /* ── RE.19: qué trae la orden ──────────────────────────────────────── */
    /* El folio es el disparador, así que se ve accionable — pero sin --action: el naranja es
       el color de la acción primaria de la fila (soltar el PDF) y competir con él confunde. */
    .ep-folio-btn {
      background: none; border: 0; padding: 0; font: inherit; cursor: pointer;
      color: var(--text-main); text-decoration: underline; text-decoration-style: dotted;
      text-underline-offset: 3px; text-decoration-color: var(--text-faint);
    }
    .ep-folio-btn:hover { color: var(--action); text-decoration-color: var(--action); }
    .ep-folio-btn:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; border-radius: var(--r-sm, .35rem); }

    .ep-det-ficha { display: grid; grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr)); gap: var(--sp-3); margin: 0 0 var(--sp-3); }
    .ep-det-ficha dt { font-size: var(--fs-micro); text-transform: uppercase; letter-spacing: .04em; color: var(--text-faint); }
    .ep-det-ficha dd { margin: .1rem 0 0; font-size: var(--fs-sm); font-weight: 600; }
    .ep-det-total { font-size: 1.05rem; font-variant-numeric: tabular-nums; }
    .ep-det-concepto { margin: 0 0 var(--sp-3); font-size: var(--fs-sm); color: var(--text-muted); }
    .ep-det-lbl { margin: var(--sp-3) 0 var(--sp-2); font-size: var(--fs-micro); text-transform: uppercase;
      letter-spacing: .04em; color: var(--text-faint); }
    .ep-det-none { margin: 0; font-size: var(--fs-sm); color: var(--text-muted); max-width: 60ch; }
    .ep-det-wrap { overflow: auto; max-height: 26rem; border: 1px solid var(--border-color); border-radius: var(--r-sm, .35rem); }
    .ep-det-tabla { font-size: var(--fs-xs); }
    .ep-det-u { font-style: normal; color: var(--text-muted); margin-left: .15rem; }
    .ep-det-doc { height: 24rem; }
    .ep-det-skel { display: grid; gap: var(--sp-2); }
    .ep-det-skel .ep-sk { height: 1.6rem; border-radius: var(--r-sm, .35rem);
      background: linear-gradient(90deg, var(--border-color) 25%, var(--surface-2) 50%, var(--border-color) 75%);
      background-size: 200% 100%; animation: ep-sh 1.2s infinite; }
    @keyframes ep-sh { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }
    @media (prefers-reduced-motion: reduce) { .ep-det-skel .ep-sk { animation: none; } }
    .ep-suc-fija {
      display: inline-flex; align-items: center; gap: var(--sp-1); font-size: var(--fs-xs);
      color: var(--text-muted); border: 1px solid var(--border-color);
      border-radius: var(--r-sm, .35rem); padding: .18rem .5rem;
    }

    /* Answer-first: una oración, no una caja de KPIs. */
    .ep-verdict {
      display: flex; align-items: center; gap: var(--sp-2); flex-wrap: wrap;
      margin: var(--sp-4) 0 var(--sp-3); font-size: var(--fs-h3); color: var(--text-main);
    }
    .ep-verdict b { font-variant-numeric: tabular-nums; }
    .ep-verdict.is-done { color: var(--ok-fg); font-weight: 600; }
    .ep-verdict.is-late b { color: var(--bad-fg); }
    .ep-verdict em { font-style: normal; font-size: var(--fs-xs); color: var(--text-muted); }
    .ep-late-btn {
      font: inherit; font-size: var(--fs-sm); color: var(--bad-fg); background: none; border: 0;
      border-bottom: 1px solid currentColor; padding: 0; cursor: pointer;
    }
    .ep-bar { flex: 0 1 10rem; height: 4px; border-radius: var(--r-pill, 999px); background: var(--border-color); overflow: hidden; }
    .ep-bar > span { display: block; height: 100%; background: var(--ok-fg); }

    .ep-returned {
      display: flex; align-items: center; gap: var(--sp-2); width: 100%; text-align: left;
      padding: var(--sp-2) var(--sp-3); margin-bottom: var(--sp-3); cursor: pointer; font: inherit;
      font-size: var(--fs-sm); color: var(--bad-fg);
      background: color-mix(in oklab, var(--bad-fg) 7%, transparent);
      border: 1px solid color-mix(in oklab, var(--bad-fg) 35%, var(--border-color));
      border-radius: var(--r-md, .5rem);
    }
    .ep-returned > span { flex: 1; }

    .ep-block {
      display: flex; gap: var(--sp-3); align-items: flex-start; padding: var(--sp-4) var(--sp-5);
      border: 1px solid var(--border-color); border-radius: var(--r-md, .5rem); background: var(--surface-2);
    }
    .ep-block .pi { font-size: var(--fs-h3); color: var(--text-muted); }
    .ep-block-t { margin: 0 0 var(--sp-1); font-weight: 600; }
    .ep-block-s { margin: 0; color: var(--text-muted); font-size: var(--fs-sm); max-width: 46ch; }

    .ep-filters { display: flex; align-items: center; gap: var(--sp-2); flex-wrap: wrap; margin-bottom: var(--sp-3); }
    .ep-search { width: 100%; }
    .ep-sp { flex: 1 1 auto; }
    /* [RE.29.1] Periodo: anchos fijos y sin crecer — el que manda el ancho de esta barra es el
       buscador (flex 0 1 24rem), y si los pickers estiran, la fila salta de renglón. */
    .ep-filters ::ng-deep .ep-dp input { width: 8.5rem; font-variant-numeric: tabular-nums; }
    .ep-filters ::ng-deep .ep-sel { width: 9.5rem; }

    /* Buscador con sugerencias */
    .ep-ac { position: relative; flex: 0 1 24rem; min-width: 14rem; }
    .ep-ac-x {
      position: absolute; right: .4rem; top: 50%; transform: translateY(-50%);
      background: none; border: 0; padding: .25rem; cursor: pointer; color: var(--text-faint);
    }
    .ep-ac-x:hover { color: var(--text-main); }
    .ep-ac-list {
      position: absolute; z-index: 30; top: calc(100% + 4px); left: 0; right: 0;
      margin: 0; padding: var(--sp-1); list-style: none;
      max-height: 19rem; overflow-y: auto;
      background: var(--card-bg); border: 1px solid var(--border-color);
      /* Overlay: sombra + borde (la regla de elevación permite sombra sólo acá, no en las
         superficies de la página). Token, no rgb crudo — en oscuro la sombra casi desaparece
         y la profundidad la lleva el borde; una sombra fija se veía como una mancha. */
      border-radius: var(--r-md, .5rem); box-shadow: var(--shadow-float);
    }
    .ep-ac-msg { padding: var(--sp-2) var(--sp-3); font-size: var(--fs-xs); color: var(--text-muted); }
    .ep-ac-op {
      display: flex; align-items: baseline; gap: var(--sp-2); cursor: pointer;
      padding: var(--sp-2) var(--sp-3); border-radius: var(--r-sm, .4rem); font-size: var(--fs-sm);
    }
    .ep-ac-op.on { background: var(--table-hover); }
    .ep-ac-op b { font-size: var(--fs-body); }
    .ep-ac-op > span { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis;
      white-space: nowrap; color: var(--text-muted); }
    .ep-ac-op em { font-style: normal; color: var(--text-main); }
    .ep-ac-d { font-style: normal; font-size: var(--fs-micro); color: var(--text-faint); min-width: 2.2rem; text-align: right; }
    .ep-ac-d.late { color: var(--bad-fg); font-weight: 600; }

    /* Tabla + panel: el panel sólo ocupa lugar cuando hay algo en preparación. */
    .ep-body { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--sp-4); align-items: start; }

    .ep-tablewrap {
      position: relative; overflow-x: auto;
      border: 1px solid var(--border-color); border-radius: var(--r-md, .5rem); background: var(--card-bg);
    }
    .ep-tablewrap.dragging { border-color: var(--action); }

    /* Tipografía, densidad, header y divisores salen de surf-table--plain (styles.css).
       Acá queda SÓLO lo propio de esta pantalla: anchos, arrastre y las 6 columnas.
       table-layout fixed para que las columnas no bailen entre filas — la celda de
       acción cambia de texto según el estado y arrastraba el ancho de toda la tabla. */
    .ep-table { table-layout: fixed; }
    .ep-table.loading { opacity: .6; }
    .ep-table col.c-dias { width: 4.5rem; }
    .ep-table col.c-folio { width: 8rem; }
    .ep-table col.c-fecha { width: 6rem; }
    .ep-table col.c-monto { width: 9rem; }
    .ep-table col.c-cta { width: 14rem; }

    /* Fila objetivo del arrastre: anillo interno + fondo de acción. Es la única cosa naranja
       de la pantalla, y por eso se ve. */
    .ep-table tbody tr.is-drop > td {
      background: color-mix(in oklab, var(--action) 10%, transparent);
      box-shadow: inset 0 1.5px 0 var(--action), inset 0 -1.5px 0 var(--action);
    }
    .ep-table tbody tr.is-open > td { background: var(--table-hover); }

    .ep-dias { font-weight: 700; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .ep-dias em { font-style: normal; font-size: .7em; opacity: .7; }
    .ep-dias.is-ok { color: var(--text-muted); }
    .ep-dias.is-warn { color: var(--warn-fg); }
    .ep-dias.is-bad { color: var(--bad-fg); }

    .ep-folio b { font-size: var(--fs-body); }
    .ep-folio em { display: block; font-style: normal; font-size: var(--fs-micro); color: var(--text-faint); }
    .ep-ac-oe, .ep-det-rem { color: var(--text-muted); font-size: var(--fs-sm); }
    .ep-prov { max-width: 22rem; }
    .ep-prov-n { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .ep-monto { font-weight: 600; }
    .ep-warn { color: var(--warn-fg); margin-left: .25rem; }

    .ep-cta { white-space: nowrap; font-size: var(--fs-xs); }
    .ep-drophere { color: var(--action); font-weight: 600; }
    .ep-ok { color: var(--ok-fg); }
    /* RE.20.3 — gris, no rojo: descartar no es un error del que sube, es reconocer que esa
       entrada nunca iba a tener factura. El rojo está reservado para "te la devolvieron". */
    .ep-descartada {
      display: inline-flex; align-items: center; gap: var(--sp-1);
      color: var(--text-muted); font-size: var(--fs-xs);
    }
    .ep-descartada i { font-size: var(--fs-xs); }
    .ep-wait { color: var(--text-muted); }
    /* [RE.101] La marca del SAT, debajo del estado: gris como él. Informa, no pide nada. */
    /* [RE.101.1] Se parte en renglones, nunca se corta: «SAT: sin dato · sólo la orden de entrada» no cabe en los 14rem
       de la celda en escritorio, que es nowrap (.ep-cta). */
    .ep-sat-fila { display: block; color: var(--text-muted); white-space: normal; }
    .ep-sat-fila .pi { font-size: var(--fs-xs); }
    /* [RE.101] Con el dedo, 44 px (--tap-min vale 0 con mouse): la línea crece sólo en táctil. */
    .ep-link.ep-sat-retry { display: inline-flex; align-items: center; min-height: var(--tap-min);
      border-bottom: 0; text-decoration: underline; text-underline-offset: 2px; }
    .ep-an-msg.ep-sat-err { align-items: center; }
    .ep-rowpick { color: var(--text-faint); cursor: pointer; }
    .ep-rowpick b { color: var(--text-muted); font-weight: 600; border-bottom: 1px solid currentColor; }
    .ep-rowpick:hover b { color: var(--action); }
    .ep-rowpick:focus-within { outline: 2px solid var(--action-ring, var(--action)); outline-offset: 2px; }
    .ep-rp-angosto { display: none; }

    /* [RE.99] La franja de en medio: caja de 34 a 64 rem (Fold 7 abierto, tableta, ventana partida). Las cinco columnas
       fijas suman 41.5rem pensando en el escritorio y el resto es del proveedor: en el Fold 7 (caja de 716 px) le
       quedaban 52 px y se leía «PR…», mientras Factura guardaba 224 px para un «Soltar PDF · elegir» de ~100. Aquí cada
       fija se ciñe a lo que mide su contenido (cifra y encabezado), y el proveedor y la factura se parten en renglones
       en vez de cortarse. Desde 64rem, la rejilla de siempre ([RE.16.4]); hasta 34rem, apilada ([RE.98]). */
    @container densetable (min-width: 34.0625rem) and (max-width: 63.9375rem) {
      .ep-table col.c-dias { width: 3.75rem; }
      .ep-table col.c-folio { width: 6.5rem; }
      .ep-table col.c-fecha { width: 6.5rem; }
      .ep-table col.c-monto { width: 8.5rem; }
      .ep-table col.c-cta { width: 9rem; }
      .ep-prov-n { white-space: normal; overflow-wrap: anywhere; }
      .ep-cta { white-space: normal; }
    }

    /* [RE.98] Apilada (dense-table.css, contenedor ≤ 34rem). surf-table--plain le fija la ALTURA a cada celda
       (--row-h-md, 48 px en táctil) y un divisor abajo: apilada, cada campo medía un renglón entero y un valor de dos
       líneas se encimaba con el siguiente. El relleno lateral de la celda sí se queda: es el aire del renglón. */
    @container densetable (max-width: 34rem) {
      .ep-table > tbody > tr > td,
      .ep-det-tabla > tbody > tr > td { height: auto; border-bottom: 0; }
      .ep-table > tbody > tr.is-open { background: var(--table-hover); }
      .ep-prov { max-width: none; }
      .ep-prov-n { white-space: normal; }
      .ep-cta { white-space: normal; text-align: right; }
      .ep-det-wrap { max-height: none; }
      .ep-rowpick { display: inline-flex; align-items: center; min-height: var(--tap-min); }
      .ep-rp-ancho { display: none; }
      .ep-rp-angosto { display: inline; }
    }

    .ep-dropveil {
      position: absolute; inset: 0; display: grid; place-items: center; pointer-events: none;
      background: color-mix(in oklab, var(--card-bg) 82%, transparent);
    }
    .ep-dropveil > div { display: grid; justify-items: center; gap: var(--sp-1); color: var(--action); }
    .ep-dropveil .pi { font-size: var(--fs-h2); }
    .ep-dropveil em { font-style: normal; font-size: var(--fs-xs); color: var(--text-muted); }

    .ep-pager {
      display: flex; align-items: center; gap: var(--sp-2); justify-content: flex-end;
      padding: var(--sp-2) var(--sp-3); border-top: 1px solid var(--border-color);
      font-size: var(--fs-xs); color: var(--text-muted);
    }
    /* El orden en palabras, atado al contador: es la misma frase ("qué estás viendo"). El
       separador es un punto medio y no un guion, para que no se lea como un rango de fechas. */
    .ep-orden { font-style: normal; }
    .ep-orden::before { content: ' · '; opacity: .55; }
    /* En pantalla angosta el pager ya apila; la frase larga sobra antes que los botones. */
    /* En rem y no en px (regla 9): con px el breakpoint ignora el zoom del navegador. */
    @media (max-width: 35rem) { .ep-orden { display: none; } }

    /* Ventana de confirmación */
    .ep-dlg { display: grid; gap: var(--sp-4); }
    .ep-an { display: grid; gap: var(--sp-3); }
    .ep-an + .ep-an { padding-top: var(--sp-3); border-top: 1px solid var(--border-color); }
    .ep-an-h { display: flex; align-items: center; gap: var(--sp-2); font-size: var(--fs-xs); }
    .ep-an-h b { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .ep-an-h .pi-file-pdf { color: var(--text-faint); }
    .ep-an-msg { display: flex; gap: var(--sp-2); align-items: flex-start; margin: 0;
      font-size: var(--fs-xs); color: var(--text-muted); line-height: 1.45; }
    .ep-an-msg.is-bad { color: var(--bad-fg); }
    /* [RE.88] El motivo y su botón en una línea; en angosto, el botón baja. */
    .ep-liga { display: flex; flex-wrap: wrap; gap: var(--sp-2); align-items: center; }
    .ep-liga-lbl { flex-basis: 100%; font-size: var(--fs-sm); color: var(--text-muted); }
    .ep-liga-in { flex: 1 1 16rem; min-width: 0; }
    .ep-an-msg em { font-style: normal; color: var(--text-faint); }

    /* El veredicto en una oración, antes de la tabla del análisis (DESIGN Q.1). */
    .ep-veredicto {
      display: flex; gap: var(--sp-2); align-items: flex-start; margin: 0;
      padding: var(--sp-3); border-radius: var(--r-sm, .4rem);
      font-size: var(--fs-body); line-height: 1.45;
      border: 1px solid var(--border-color); background: var(--surface-2); color: var(--text-main);
    }
    .ep-veredicto .pi { font-size: var(--fs-body); margin-top: .1rem; }
    .ep-veredicto.ok { color: var(--ok-fg); border-color: color-mix(in oklab, var(--ok-fg) 35%, var(--border-color)); }
    .ep-veredicto.warn { color: var(--warn-fg); border-color: color-mix(in oklab, var(--warn-fg) 35%, var(--border-color)); }
    .ep-veredicto b { font-weight: 700; }

    /* Kepler contra el papel, renglón por renglón. */
    .ep-cmp { width: 100%; border-collapse: collapse; font-size: var(--fs-sm); }
    .ep-cmp th, .ep-cmp td { padding: var(--sp-2) var(--sp-3); text-align: left; border-bottom: 1px solid var(--border-color); }
    .ep-cmp thead th { font-size: var(--fs-micro); text-transform: uppercase; letter-spacing: .03em; color: var(--text-muted); font-weight: 600; }
    .ep-cmp tbody th { font-weight: 400; color: var(--text-muted); width: 8rem; }
    .ep-cmp tbody td { color: var(--text-main); }
    .ep-cmp tr:last-child th, .ep-cmp tr:last-child td { border-bottom: 0; }
    .ep-cmp-total th, .ep-cmp-total td { font-weight: 700; font-size: var(--fs-body); }
    .ep-cmp td.is-ok { color: var(--ok-fg); }
    .ep-cmp td.is-warn { color: var(--warn-fg); }
    .mono { font-family: var(--font-mono, inherit); font-variant-numeric: tabular-nums; }

    .ep-dlg-n { margin-right: auto; font-size: var(--fs-xs); color: var(--text-muted); }
    .ep-err { margin: 0; font-size: var(--fs-xs); color: var(--bad-fg); }
    /* RE.28.3 — llegaron órdenes nuevas. Discreto: es una oportunidad, no un problema. */
    .ep-nuevas {
      align-self: flex-start; display: inline-flex; align-items: center; gap: var(--sp-2);
      padding: .3rem .7rem; border: 1px solid var(--action); border-radius: 999px;
      background: transparent; color: var(--action); font-size: var(--fs-micro);
      font-weight: 600; cursor: pointer;
    }
    .ep-nuevas:hover { background: var(--action); color: var(--action-contrast, #fff); }
    /* RE.28 — el rol de la hoja. En línea con las otras acciones de la tarjeta: es una
       decisión de la hoja, no un formulario aparte. */
    .ep-an-rol { display: flex; align-items: center; gap: var(--sp-2); flex-wrap: wrap; }
    .ep-an-rol label { font-size: var(--fs-micro); color: var(--text-muted); }
    .ep-hint { font-size: var(--fs-micro); color: var(--text-faint); }
    /* Lo que le falta al expediente. Va en gris y con ícono neutro a propósito: no es un error
       —se puede enviar igual— y pintarlo de ámbar lo metería en la misma cola visual que un
       descuadre real, que sí bloquea trabajo de otra persona. */
    .ep-falta {
      display: flex; flex-direction: column; gap: var(--sp-2);
      padding: var(--sp-3); border: 1px dashed var(--border-color);
      border-radius: var(--r-md, .5rem); background: var(--surface-2);
    }
    .ep-falta > p { margin: 0; font-size: var(--fs-xs); color: var(--text-muted);
      display: flex; gap: var(--sp-2); align-items: flex-start; }
    .ep-falta-l { list-style: none; margin: 0; padding: 0; font-size: var(--fs-micro); }
    .ep-falta-h { color: var(--text-muted); margin-bottom: 2px; }
    .ep-falta-l li { display: flex; align-items: center; gap: var(--sp-2); color: var(--text-faint); }
    .ep-falta-l li.ok { color: var(--text-main); }
    .ep-falta-l li em { font-style: normal; color: var(--text-faint); }

    .ep-link {
      justify-self: start; font: inherit; font-size: var(--fs-micro); color: var(--text-faint);
      background: none; border: 0; padding: 0; cursor: pointer; border-bottom: 1px solid currentColor;
    }
    .ep-link:hover { color: var(--action); }

    .ep-find { display: flex; gap: var(--sp-2); }
    .ep-find-in { flex: 1 1 auto; min-width: 0; }
    .ep-cand {
      display: flex; align-items: baseline; gap: var(--sp-2); width: 100%; text-align: left;
      font: inherit; font-size: var(--fs-xs); cursor: pointer;
      padding: var(--sp-1) var(--sp-2); background: none;
      border: 1px solid var(--border-color); border-radius: var(--r-sm, .4rem);
    }
    .ep-cand:hover { border-color: var(--action); }
    .ep-cand > span { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text-muted); }

    .ep-x { background: none; border: 0; color: var(--text-faint); cursor: pointer; padding: .2rem; }
    .ep-x:hover { color: var(--bad-fg); }

    .ep-pick {
      display: inline-flex; align-items: center; gap: var(--sp-1); cursor: pointer;
      padding: .35rem .7rem; border: 1px solid var(--border-color); border-radius: var(--r-sm, .35rem);
      font-size: var(--fs-sm); color: var(--text-muted);
    }
    .ep-pick:hover { border-color: var(--action); color: var(--action); }
    .ep-pick:focus-within { outline: 2px solid var(--action-ring, var(--action)); outline-offset: 2px; }

    .ep-lote-hint { margin: var(--sp-3) 0 0; font-size: var(--fs-xs); color: var(--text-muted); }
    .ep-lote-hint b { color: var(--text-main); }

    /* ::ng-deep justificado (regla 16, "sólo vendor y con comentario"): .ep-tag se aplica a un
       p-tag de PrimeNG y el estilo tiene que cruzar su encapsulación. No hay forma de
       separarlo desde afuera sin envolver el componente en un span extra. */
    :host ::ng-deep .ep-tag { margin-left: var(--sp-2); }
  `],
})
export class ComprasEntradasPendientesComponent {
  /** `[NAV.7]` La barra del apartado «Vale de entrada» (desde `[PQ.112.5]` N2.3 abre en «Por registrar»). */
  readonly tabs = VALE_ENTRADA_TABS;
  /** `[ZN.2]` Sucursales que ESTA persona alcanza, del servidor. */
  private readonly scope = inject(DataScopeService);
  private readonly misSucursales = this.scope.misSucursales();
  private readonly svc = inject(EntradasService);
  private readonly grSocket = inject(GoodsReceiptsSocketService);
  private readonly auth = inject(AuthService);
  private readonly perms = inject(PermissionsService);
  private readonly toast = inject(MessageService);
  private readonly destroyRef = inject(DestroyRef);
  readonly density = inject(TableDensityService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly report = signal<EntradasReport | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly cargadoAt = signal<number | null>(null);
  readonly rows = computed(() => this.report()?.rows || []);

  /** Sin `undefined`: `''` ya significa "todas" y el segmented necesita un string siempre. */
  readonly estado = signal<Exclude<EntradasQuery['estado'], undefined>>('pendiente');
  readonly sucursalSel = signal<string | null>(null);
  readonly rezago = signal(false);

  // ── `[RE.29.1]` El periodo ────────────────────────────────────────────────
  //
  // Calcado del Listado (`[RE.29]`), que a su vez lo tomó de `/compras/costo-neto`: `p-datepicker`
  // + los presets compartidos. Tres pantallas del mismo proyecto filtrando fecha igual.
  //
  // ⚠️ Acá hay DOS consumidores del endpoint, no uno: la tabla y el desplegable de sugerencias.
  // El segundo existe para ofrecer lo que la tabla muestra —su docstring lo dice— así que el
  // periodo tiene que ir a los dos o el desplegable ofrecería entradas que la lista no tiene, y
  // elegir una dejaría la tabla vacía sin explicación. La bandeja de PDFs NO se toca: matchea
  // por `matchByOcr`, que es otro endpoint — un PDF de julio soltado con agosto puesto sigue
  // encontrando su entrada.
  readonly dateFrom = signal<Date | null>(null);
  readonly dateTo = signal<Date | null>(null);
  readonly preset = signal<string>('');
  readonly presetOpts = DATE_PRESET_OPTIONS;
  /** ¿Hay periodo puesto a mano? Si lo hay, MANDA sobre el carril. */
  readonly rango = computed(() => !!(this.dateFrom() || this.dateTo()));

  /**
   * El carril que se le pide al server. Con periodo explícito va `todo`: `al_dia` clava un
   * `receipt_date >= reception_start` del lado del backend, así que pedir enero sin abrirlo
   * devuelve **cero filas y ninguna explicación** (medido: 0 filas contra 1,135 / $50.4M).
   */
  private carril(): 'al_dia' | 'rezago' | 'todo' {
    if (this.rango()) return 'todo';
    return this.rezago() ? 'rezago' : 'al_dia';
  }

  /** `Date` → `YYYY-MM-DD` local. A mano y no `toISOString()`: ése pasa por UTC y en MX resta un día. */
  private toIso(d: Date | null): string | undefined {
    if (!d) return undefined;
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${mm}-${dd}`;
  }
  /** `YYYY-MM-DD` → `Date` local. `null` ante basura: un `?from=ayer` se ignora. */
  private fromIso(s: string | null): Date | null {
    if (!s) return null;
    const [y, m, d] = s.split('-').map(Number);
    return y && m && d ? new Date(y, m - 1, d) : null;
  }

  /** La ventana activa, en palabras. La usan el tooltip de "Limpiar periodo" y el vacío del buscador. */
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
    this.volverAlInicio(); this.syncUrl(); this.reload();
    this.teclas.next(this.search()); // el desplegable filtra por lo mismo que la tabla
  }

  /** Rango rápido: fija Desde/Hasta de una. */
  onPreset(key: string | null): void {
    this.preset.set(key || '');
    const r = key ? datePresetRange(key) : null;
    // `showClear` manda `null`: limpiar el preset limpia el periodo, o el select diría "nada"
    // con un rango todavía puesto.
    if (!r) { this.limpiarPeriodo(); return; }
    this.dateFrom.set(r.from); this.dateTo.set(r.to);
    this.volverAlInicio(); this.syncUrl(); this.reload();
    this.teclas.next(this.search());
  }

  limpiarPeriodo(): void {
    this.dateFrom.set(null); this.dateTo.set(null); this.preset.set('');
    this.volverAlInicio(); this.syncUrl(); this.reload();
    this.teclas.next(this.search());
  }

  readonly diasMin = signal<number | undefined>(undefined);
  readonly page = signal(1);
  /**
   * `[RE.19]` — **lo más RECIENTE primero.** RE.13 lo dejó al revés (más viejo primero) con el
   * argumento de que una worklist persigue el rezago; en uso real es fricción: el que sube
   * tiene en la mano las facturas de HOY y tenía que raspar tres semanas de atraso para
   * encontrarlas. Perseguir lo viejo sigue estando, pero por su propio camino: el botón de
   * "N ya pasaron los X días" del veredicto, que filtra por antigüedad. El orden es
   * cambiable porque los dos modos de trabajo existen — sólo que el default estaba mal.
   *
   * `[RE.20.2]` — pasó de un segmentado de dos botones al **encabezado de la tabla**, que es
   * donde se ordena una tabla y que además alcanza proveedor y monto. Un solo estado: tener el
   * segmentado Y los encabezados obligaba a que uno de los dos mintiera en cuanto se ordenara
   * por una columna que el segmentado no tiene. El default no cambia.
   */
  readonly sort = signal<SortState<OrdenEntradas>>({ field: 'fecha', dir: 'desc' });

  /**
   * El orden, dicho en palabras. Una flecha en un encabezado es una convención; esta pantalla
   * la usa gente que no vive en tablas, y "de la más reciente a la más vieja" no se decodifica.
   */
  readonly ordenTexto = computed(() => {
    const s = this.sort();
    if (s.field === 'proveedor') return s.dir === 'asc' ? 'por proveedor, de la A a la Z' : 'por proveedor, de la Z a la A';
    if (s.field === 'monto') return s.dir === 'asc' ? 'por importe, del más chico al más grande' : 'por importe, del más grande al más chico';
    return s.dir === 'asc' ? 'de la más vieja a la más reciente' : 'de la más reciente a la más vieja';
  });
  /** Señal, no propiedad suelta: el buscador con sugerencias reacciona a cada tecla. */
  readonly search = signal('');
  private readonly pageSize = 50;

  /**
   * Vocabulario único de la fase. Antes cada pantalla nombraba distinto lo mismo
   * ("Pendientes/Enviadas/Devueltas" acá, "Con remisión" allá): cuatro personas hablando del
   * mismo expediente con cuatro palabras es una discusión garantizada.
   */
  readonly estadoOpts = [
    { label: 'Sin factura', value: 'pendiente' },
    { label: 'Devueltas', value: 'rechazado' },
    { label: 'Por revisar', value: 'por_validar' },
    { label: 'Validadas', value: 'validado' },
    { label: 'Todas', value: '' },
    // RE.20.3 — el capturista no descarta (eso es `_VALIDAR`), pero SÍ tiene que poder ver las
    // descartadas: si no, un folio que venía persiguiendo desaparece de la lista y del buscador
    // sin explicación, que es justo lo que se le critica al descarte.
    { label: 'Descartadas', value: 'descartada' },
    // `[RE.87]` Las internas (el proveedor es la propia empresa) no se le piden a nadie, pero se pueden ver con su motivo.
    { label: 'Internas', value: 'interna' },
  ];
  /** `[RE.87]` El porqué de una entrada interna, el mismo texto del servidor (`MOTIVO_ENTRADA_INTERNA`). */
  readonly MOTIVO_INTERNA = 'El proveedor es la propia empresa: es un movimiento interno (alta de códigos de promoción, kit o mercancía que regresa de una promoción) y no lleva factura de proveedor.';
  readonly verDescartadas = computed(() => this.estado() === 'descartada');
  motivoDescarteLabel = motivoDescarteLabel;

  readonly canManage = computed(() =>
    this.perms.isAdmin() || this.auth.user()?.permissions?.[Permission.COMPRAS_ENTRADAS_GESTIONAR] === true);
  /** `[RE.88]` Ligar una factura compartida lo decide `_VALIDAR` (RE.86): quien sube no declara por sí mismo. */
  readonly canValidate = computed(() =>
    this.perms.isAdmin() || this.auth.user()?.permissions?.[Permission.COMPRAS_ENTRADAS_VALIDAR] === true);
  /** El mínimo del motivo: el mismo que el CHECK de la base (`MOTIVO_LIGA_MIN` del servidor). */
  readonly MOTIVO_LIGA_MIN = 10;
  readonly abs = Math.abs;

  // ── alcance: decide si hay selector, chip fijo, o bloqueo explicado ──
  private readonly alcance = computed(() => this.report()?.alcance?.sucursales ?? null);
  readonly sinAlcance = computed(() => { const a = this.alcance(); return !!a && a.length === 0; });
  /**
   * ⭐ La regla vive en `sucursal-selector.ts`, con su prueba negativa. Estaba copiada a mano en
   * las TRES pantallas de entradas, idéntica — y por eso el mismo defecto estaba en las tres:
   * el selector desaparecía al elegir una sucursal, dejando el filtro puesto y sin forma de
   * soltarlo (ni recargando: viaja en la URL). Una regla repetida se arregla tantas veces como
   * copias tenga.
   */
  readonly variasSucursales = computed(() => ofrecerSelectorSucursal(this.alcance(), this.sucursalSel()));
  readonly unaSucursal = computed(() => { const a = this.alcance(); return a && a.length === 1 ? this.suc(a[0]) : null; });
  /**
   * Con alcance `all` las opciones salen del CATÁLOGO, no de las filas de la página: con
   * pageSize 50 sobre 1,096 entradas, derivarlas de `rows()` ofrecía sólo las sucursales que
   * cayeron en la primera página — el resto era invisible aunque el usuario pudiera verlas.
   *
   * `[RE.23]` Y el catálogo es la RED (9), no las Kepler (7): Morelia corre Wincaja y quedaba
   * fuera del desplegable, que es exactamente el mismo agujero por otra puerta.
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
    if (a) return a.map((c) => ({ label: this.suc(c), value: c }));
    return (this.misSucursales() ?? []).map((o) => ({ label: o.label || this.suc(o.value), value: o.value }));
  });

  suc(code: string): string { return branchName(code) || code; }
  clave(c: EntradaRow): string { return `${c.sucursal}/${c.folio}`; }
  /** Por qué la devolvieron, en llano: el código del catálogo y, si no hay, el texto libre. */
  porQue(c: EntradaRow): string {
    return motivoLabel(c.motivo_codigo) || (c.motivo_rechazo || '').trim() || 'sin motivo registrado';
  }
  money = money;
  plural = plural;
  ultimos4(folio: string): string { const d = String(folio || '').replace(/\D/g, ''); return d.slice(-4) || folio; }
  tope(): number { return this.report()?.settings?.bulk_max_files ?? 50; }

  faltan(r: EntradasReport): number { return Math.max(0, r.kpis.entradas - r.kpis.con_comprobante); }
  avance(r: EntradasReport): number {
    return r.kpis.entradas === 0 ? 100 : Math.round((r.kpis.con_comprobante / r.kpis.entradas) * 100);
  }
  /** Totales de lo que se está mirando (la página), no del universo: el KPI de arriba ya cuenta
   *  el universo, y mezclarlos haría que ninguno de los dos se pueda leer. */
  readonly totalPagina = computed(() => this.rows().reduce((t, c) => t + (Number(c.monto) || 0), 0));
  readonly sinFacturaPagina = computed(() => this.rows().filter((c) => !c.deposits).length);

  desde(): number { const r = this.report(); return !r || r.total === 0 ? 0 : (this.page() - 1) * this.pageSize + 1; }
  hasta(): number { const r = this.report(); return !r ? 0 : Math.min(r.total, this.page() * this.pageSize); }

  /** Tres niveles sobre el SLA del tenant: al día · pasado · muy pasado (2×). */
  tono(c: EntradaRow): 'ok' | 'warn' | 'bad' {
    const sla = this.report()?.settings?.sla_capture_days ?? 3;
    if (c.dias > sla * 2) return 'bad';
    if (c.dias > sla) return 'warn';
    return 'ok';
  }

  // ── carga (un solo pipeline: el último pedido gana, no hay carreras) ──
  private readonly pedir = new Subject<void>();

  constructor() {
    this.pedir.pipe(
      switchMap(() => {
        this.loading.set(true);
        this.error.set(null);
        const q: EntradasQuery = {
          estado: this.estado(),
          search: this.search().trim() || undefined,
          warehouse_codes: this.sucursalSel() ? [this.sucursalSel() as string] : undefined,
          // `[RE.29.1]` El periodo, con el carril que le corresponde (ver `carril()`).
          from: this.toIso(this.dateFrom()),
          to: this.toIso(this.dateTo()),
          carril: this.carril(),
          dias_min: this.diasMin(),
          // RE.20.2 — la tabla está paginada del lado del servidor: ordenar las 50 filas de
          // enfrente NO es ordenar las 875, así que el orden viaja y la lista se recarga.
          ...serverSortParams(this.sort()),
          page: this.page(),
          pageSize: this.pageSize,
          // `[RE.101]` El expediente de los renglones de ESTA página, para la marca del SAT de cada factura por revisar.
          // Sólo se calcula para lo que espera decisión: en «Sin factura» no hay qué calcular.
          expediente_lote: 'pagina',
        };
        return this.svc.list(q).pipe(catchError((e) => {
          this.error.set(e?.error?.message || 'No se pudo cargar la lista de pendientes.');
          this.loading.set(false);
          return of(null);
        }));
      }),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe((r) => {
      if (r) { this.report.set(r); this.cargadoAt.set(Date.now()); }
      this.loading.set(false);
    });
    // Estado en la URL: el link "las pendientes de la 03" se puede pegar en un chat, y el
    // deep-link desde el Centro de control aterriza donde dice.
    const qp = this.route.snapshot.queryParamMap;
    const suc = qp.get('suc');
    if (suc) this.sucursalSel.set(suc);
    const est = qp.get('estado');
    if (est && this.estadoOpts.some((o) => o.value === est)) {
      this.estado.set(est as Exclude<EntradasQuery['estado'], undefined>);
    }
    // `[RE.29.1]` El periodo, ANTES del primer `reload()`: si se leyera después, el primer viaje
    // sale con el carril del proceso y la tabla salta de un universo al otro.
    this.dateFrom.set(this.fromIso(qp.get('from')));
    this.dateTo.set(this.fromIso(qp.get('to')));
    this.escucharTeclas();
    this.reload();

    // `[RE.28.3]` El aviso en vivo, en la pantalla que lo necesita.
    //
    // El WS existía desde RE.10 y lo consumía **sólo la lista del auditor** — el docstring del
    // servicio incluso decía que lo usaba `/compras/entradas`, que dejó de ser cierto cuando
    // RE.13 partió las pantallas. Pero al auditor una orden nueva no le cambia nada: no tiene
    // papel que subir. Al capturista sí, y es el que está con la pantalla abierta mientras
    // llega la mercancía.
    //
    // No se le quita a la lista: ahí también sirve y sacarlo sería una regresión para quien la usa.
    this.grSocket.connect();
    this.grSocket.newReceipts$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((e) => {
      this.nuevas.update((c) => c + e.count);
    });
    this.destroyRef.onDestroy(() => this.grSocket.disconnect());
  }

  reload(): void { this.pedir.next(); }

  /**
   * `[RE.28.3]` Órdenes nuevas que llegaron al ERP mientras la pantalla estaba abierta.
   *
   * Es un contador y no una recarga automática **a propósito**: acá se está trabajando con una
   * bandeja de PDFs a medio leer, y refrescar la tabla debajo movería las filas sobre las que se
   * está soltando. El capturista decide cuándo.
   */
  readonly nuevas = signal(0);
  verNuevas(): void { this.nuevas.set(0); this.volverAlInicio(); this.reload(); }
  private volverAlInicio(): void { this.page.set(1); this.diasMin.set(undefined); }
  private syncUrl(): void {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        suc: this.sucursalSel() || null,
        estado: this.estado() === 'pendiente' ? null : this.estado() || null,
        // `[RE.29.1]` El periodo, en la URL — regla de DESIGN.md para Operations. Sin esto, F5
        // pierde el mes y "mandame lo de agosto sin factura" no es un link que se pegue.
        from: this.toIso(this.dateFrom()) || null,
        to: this.toIso(this.dateTo()) || null,
      },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }
  setEstado(v: string): void {
    this.estado.set((v || '') as Exclude<EntradasQuery['estado'], undefined>);
    this.volverAlInicio(); this.syncUrl(); this.reload();
  }
  setSucursal(v: string | null): void { this.sucursalSel.set(v || null); this.volverAlInicio(); this.syncUrl(); this.reload(); }
  /**
   * `[RE.29.1]` — entrar al rezago SUELTA el periodo puesto a mano: son dos formas de decir qué
   * ventana mirar, y el rezago es "antes del arranque" mientras cualquier rango del proceso vivo
   * es posterior — intersectarlos da cero filas sin explicación. El botón ya no se ofrece con
   * rango activo; esto cubre el resto. Y ahora sincroniza la URL, porque puede borrar `from`/`to`.
   */
  setRezago(v: boolean): void {
    this.rezago.set(v);
    if (v && this.rango()) { this.dateFrom.set(null); this.dateTo.set(null); this.preset.set(''); }
    this.volverAlInicio(); this.syncUrl(); this.reload();
  }
  /**
   * `[RE.20.2]` — clic en un encabezado. Vuelve a la página 1 pero NO tira el filtro de
   * antigüedad: reordenar no es re-filtrar, y perder "sólo las atrasadas" por tocar el orden se
   * siente roto.
   *
   * `inicial` es por columna porque el primer clic útil no es el mismo en todas: en un importe
   * se busca lo más grande, en un nombre se busca la A, y en la fecha se busca lo de hoy (que
   * es el default de la pantalla). Sin esto, la mitad de las columnas pide siempre dos clics.
   */
  ordenarPor(field: OrdenEntradas, inicial: SortDir = 'desc'): void {
    this.sort.set(toggleSort(this.sort(), field, inicial));
    this.page.set(1); this.reload();
  }
  readonly sortIcon = sortIcon;
  readonly ariaSort = ariaSort;

  soloAtrasadas(): void {
    const sla = this.report()?.settings?.sla_capture_days ?? 3;
    // Perseguir el atraso SÍ quiere lo más viejo arriba: es el otro modo de trabajo, y llegar
    // acá con el orden de "recientes" mostraría las menos urgentes primero dentro del filtro.
    this.estado.set('pendiente'); this.diasMin.set(sla + 1);
    this.sort.set({ field: 'fecha', dir: 'asc' });
    this.page.set(1); this.reload();
  }
  irPagina(n: number): void { this.page.set(Math.max(1, n)); this.reload(); }

  // ─────────────────── buscador con sugerencias ───────────────────
  readonly sug = signal<EntradaRow[]>([]);
  readonly sugOpen = signal(false);
  readonly sugLoading = signal(false);
  /** Fila resaltada del desplegable. −1 = ninguna (Enter aplica el texto crudo). */
  readonly sugIdx = signal(-1);
  private readonly teclas = new Subject<string>();

  /**
   * Sugerencias contra el MISMO filtro que la tabla (estado, sucursal, carril): si el
   * desplegable ofreciera entradas que la lista no muestra, elegir una dejaría la tabla vacía
   * y sin explicación. Cuando no hay coincidencias se ofrece explícitamente buscar en todas.
   */
  private escucharTeclas(): void {
    this.teclas.pipe(
      debounceTime(220),
      switchMap((q) => {
        const t = q.trim();
        if (t.length < 2) { this.sug.set([]); this.sugLoading.set(false); return of(null); }
        this.sugLoading.set(true);
        return this.svc.list({
          estado: this.estado(),
          search: t,
          warehouse_codes: this.sucursalSel() ? [this.sucursalSel() as string] : undefined,
          // `[RE.29.1]` El MISMO periodo que la tabla, por la razón del docstring de arriba.
          from: this.toIso(this.dateFrom()),
          to: this.toIso(this.dateTo()),
          carril: this.carril(),
          ...serverSortParams(this.sort()),
          page: 1,
          pageSize: 8,
        }).pipe(catchError(() => of(null)));
      }),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe((r) => {
      this.sugLoading.set(false);
      this.sug.set(r?.rows ?? []);
      this.sugIdx.set(-1);
    });
  }

  onSearch(v: string): void {
    this.search.set(v ?? '');
    this.sugOpen.set(true);
    this.teclas.next(this.search());
  }
  abrirSug(): void { if (this.search().trim().length >= 2) this.sugOpen.set(true); }
  /** El cierre va con un respiro: un click sobre una opción dispara el blur del input primero. */
  cerrarSug(): void { setTimeout(() => this.sugOpen.set(false), 120); }

  onSearchKey(e: KeyboardEvent): void {
    const n = this.sug().length;
    if (e.key === 'ArrowDown' && n) { e.preventDefault(); this.sugOpen.set(true); this.sugIdx.set((this.sugIdx() + 1) % n); return; }
    if (e.key === 'ArrowUp' && n) { e.preventDefault(); this.sugIdx.set((this.sugIdx() - 1 + n) % n); return; }
    if (e.key === 'Escape') { this.sugOpen.set(false); this.sugIdx.set(-1); return; }
    if (e.key === 'Enter') {
      e.preventDefault();
      const sel = this.sug()[this.sugIdx()];
      // Con una fila resaltada gana ella; sin resaltar, se aplica lo tecleado tal cual.
      if (sel) this.elegirSug(sel);
      else { this.sugOpen.set(false); this.volverAlInicio(); this.reload(); }
    }
  }

  /** Elegir una sugerencia deja la tabla con ESA entrada: lista para soltarle el PDF. */
  elegirSug(e: EntradaRow): void {
    this.search.set(this.ultimos4(e.folio));
    this.sugOpen.set(false);
    this.sugIdx.set(-1);
    this.volverAlInicio();
    this.reload();
  }

  limpiarBusqueda(): void {
    this.search.set('');
    this.sug.set([]);
    this.sugOpen.set(false);
    this.volverAlInicio();
    this.reload();
  }

  /**
   * Salida del vacío: el filtro de estado es la causa más común de "no aparece".
   *
   * `[RE.29.1]` — **suelta también el periodo.** Si sólo soltara el estado, el botón que dice
   * "Buscar en todas" buscaría en todas las de agosto, y el usuario lo leería como
   * "no existe" cuando la entrada es de julio. Un escape que no escapa es peor que no tenerlo.
   */
  buscarEnTodas(): void {
    this.estado.set('');
    this.dateFrom.set(null); this.dateTo.set(null); this.preset.set('');
    this.syncUrl();
    this.volverAlInicio();
    this.reload();
    this.teclas.next(this.search());
  }

  /** Para el mensaje de "no hay nada": nombrar el filtro que está tapando el resultado. */
  etiquetaEstado(): string {
    return (this.estadoOpts.find((o) => o.value === this.estado())?.label || 'todas').toLowerCase();
  }

  // ═════════════════════════ bandeja de PDFs ═════════════════════════
  readonly hojas = signal<Hoja[]>([]);
  readonly guardando = signal(false);
  readonly capError = signal('');
  /** La fila abierta en el panel (la última sobre la que se soltó algo). */
  readonly abierta = signal<EntradaRow | null>(null);
  readonly dragTabla = signal(false);
  readonly dragFila = signal<string | null>(null);
  private seq = 0;
  /** De 3 en 3: cada hoja es una llamada de visión y un lote son 30. */
  private static readonly EN_VUELO = 3;

  /** Cuántos EXPEDIENTES se van a crear — no cuántos archivos. Dos hojas de una factura son uno. */
  // `[RE.31]` `dupMuerta` NO descalifica la hoja: el duplicado apunta a una entrada que Kepler ya
  // borró, así que la hoja sí se tiene que poder enviar. Sin esta excepción el aviso la dejaría
  // fuera del lote y el botón seguiría sin mandarla — el bloqueo cambiado de lugar, no quitado.
  readonly listas = computed(() => this.hojas().filter((h) => h.estado === 'enlazada' && h.entrada && (!h.dupDe || h.dupMuerta)));
  readonly nExpedientes = computed(() =>
    new Set(this.listas().map((h) => `${h.entrada!.sucursal}|${h.entrada!.folio}`)).size);
  readonly nBloqueadas = computed(() =>
    this.hojas().filter((h) => h.estado === 'ambigua' || h.estado === 'sin_match' || h.estado === 'duplicada' || h.estado === 'error').length);
  /** El OCR todavía corre: el botón de enviar espera, o se manda sin saber si cuadra. */
  readonly leyendo = computed(() => this.hojas().some((h) => h.estado === 'leyendo'));

  // ── `[RE.28]` El rol de cada hoja y qué le falta al expediente ────────────
  //
  // Las reglas viven en `../receipt-roles`, compartidas con el otro wizard. Que
  // estuvieran adentro de ESE componente fue la causa de que esta pantalla
  // clavara `role: 'factura'` durante 11 días.

  /** Las opciones dependen de la FUENTE de la entrada enlazada, no de la pantalla. */
  rolesDe(h: Hoja): { label: string; value: string }[] {
    return roleOptsFor(receptionSource(h.entrada?.source_branch));
  }

  setRol(h: Hoja, role: string): void {
    this.parchar(h.id, { role });
  }

  /**
   * El checklist va por EXPEDIENTE, no por hoja: la bandeja agrupa N hojas en M entradas, y lo
   * que se cumple o falta es del paquete completo. Devuelve una entrada por expediente listo.
   */
  readonly expedientes = computed(() => {
    const porEntrada = new Map<string, Hoja[]>();
    for (const h of this.listas()) {
      const k = `${h.entrada!.sucursal}|${h.entrada!.folio}`;
      porEntrada.set(k, [...(porEntrada.get(k) || []), h]);
    }
    return [...porEntrada.entries()].map(([clave, hojas]) => {
      const fuente = receptionSource(hojas[0].entrada?.source_branch);
      return {
        clave,
        entrada: hojas[0].entrada!,
        hojas,
        checklist: checklist(hojas, fuente),
        faltan: missingGroups(hojas, fuente),
      };
    });
  });

  /**
   * Cuántos expedientes van sin nuestra hoja interna. Es **informativo y no bloquea**: acá el
   * capturista sube lo que tiene cuando lo tiene, y frenarlo cambiaría adopción por completitud
   * — con el 87% de las entradas sin ninguna evidencia, la adopción es el problema.
   */
  readonly sinHojaInterna = computed(() =>
    this.expedientes().filter((e) => !e.hojas.some((h) => h.role === 'orden_entrada' || h.role === 'vale')).length);

  /** Título de la ventana: dice de qué entrada se trata, no "Adjuntar archivo". */
  tituloDialogo(): string {
    const l = this.hojas();
    if (l.length > 1) return `Revisar ${l.length} facturas antes de enviar`;
    const e = l[0]?.entrada;
    return e ? `Factura de la entrada ${e.sucursal}/${this.ultimos4(e.folio)}` : 'Revisar la factura antes de enviar';
  }

  /**
   * Cerrar la ventana descarta lo que había en la bandeja. No se pierde nada del lado del
   * servidor —todavía no se subió nada—, pero sí la lectura del OCR, así que la única puerta
   * es explícita: el botón Cancelar o la ✕. Mientras se está enviando no se puede cerrar.
   */
  onCerrarDialogo(visible: boolean): void {
    if (!visible && !this.guardando()) this.limpiar();
  }

  /**
   * `[RE.17.2]` — DESIGN §8 (estado sucio). Cada hoja de la bandeja ya costó una llamada de
   * visión a Claude, y un lote de CEDIS son treinta. Antes, un clic en el sidebar o un F5 se
   * las llevaba todas sin preguntar: la ventana se desmontaba y no quedaba nada del lado del
   * servidor porque todavía no se subió nada. Lo consume `unsavedChangesGuard` en la ruta.
   */
  hasUnsavedChanges(): boolean { return this.hojas().length > 0 && !this.guardando(); }

  /** Salida EXTERNA (cerrar pestaña / F5): el Router no la ve. */
  @HostListener('window:beforeunload', ['$event'])
  onBeforeUnload(e: BeforeUnloadEvent): void {
    if (this.hasUnsavedChanges()) e.preventDefault();
  }

  // ── arrastre ──
  onDragOverTabla(e: DragEvent): void {
    if (!this.canManage()) return;
    e.preventDefault();
    this.dragTabla.set(true);
  }
  onDragLeaveTabla(e: DragEvent): void {
    // `relatedTarget` fuera del contenedor: sin esto, pasar sobre una fila apaga el resaltado
    // del contenedor y el velo titila.
    if ((e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) return;
    this.dragTabla.set(false);
    this.dragFila.set(null);
  }
  onDropTabla(e: DragEvent): void {
    e.preventDefault();
    const fila = this.dragFila();
    this.dragTabla.set(false);
    this.dragFila.set(null);
    // Si cayó sobre una fila, ya lo manejó `onDropFila` (el evento burbujea).
    if (fila) return;
    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length) void this.agregar(files, null);
  }
  onDragOverFila(e: DragEvent, c: EntradaRow): void {
    if (!this.canManage()) return;
    e.preventDefault();
    e.stopPropagation();
    this.dragFila.set(this.clave(c));
    this.dragTabla.set(true);
  }
  onDragLeaveFila(e: DragEvent): void {
    if ((e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) return;
    this.dragFila.set(null);
  }
  onDropFila(e: DragEvent, c: EntradaRow): void {
    e.preventDefault();
    e.stopPropagation();
    this.dragFila.set(null);
    this.dragTabla.set(false);
    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length) void this.agregar(files, c);
  }
  onFiles(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    const files = Array.from(input.files || []);
    input.value = '';
    if (files.length) void this.agregar(files, null);
  }
  onFilesFila(ev: Event, c: EntradaRow): void {
    const input = ev.target as HTMLInputElement;
    const files = Array.from(input.files || []);
    input.value = '';
    if (files.length) void this.agregar(files, c);
  }

  /**
   * `destino` = la entrada sobre la que se soltó. Si viene, no hace falta adivinar nada: el
   * usuario ya dijo de qué orden es y el enlace por folio sólo podría contradecirlo.
   */
  private async agregar(files: File[], destino: EntradaRow | null): Promise<void> {
    if (!this.canManage()) return;
    this.capError.set('');
    if (destino) this.abierta.set(destino);

    const espacio = this.tope() - this.hojas().length;
    if (espacio <= 0) {
      this.toast.add({
        severity: 'warn',
        summary: `La bandeja llegó al tope de ${this.tope()}`,
        detail: 'Envía lo que hay y sigue con el resto.',
      });
      return;
    }
    const lote = files.slice(0, espacio);
    if (lote.length < files.length) {
      this.toast.add({
        severity: 'warn',
        summary: `Se tomaron ${lote.length} de ${files.length}`,
        detail: `El tope es ${this.tope()} archivos por vez (se cambia en el Centro de control).`,
      });
    }

    const nuevas: Hoja[] = [];
    for (const f of lote) {
      // Sólo PDF. El `accept` del input es una sugerencia (se puede elegir "todos los archivos")
      // y el arrastre no lo respeta en absoluto, así que el filtro real va acá y en el server.
      // El mensaje dice la SALIDA, no sólo el "no".
      const esPdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
      if (!esPdf) {
        this.capError.set(`${f.name} no es PDF. Escanea la factura a PDF y vuelve a soltarla.`);
        continue;
      }
      let dataUri: string;
      try { dataUri = await this.leer(f); } catch { this.capError.set(`No se pudo leer ${f.name}.`); continue; }
      nuevas.push({
        id: ++this.seq,
        name: f.name || 'factura.pdf',
        dataUri,
        blobUrl: URL.createObjectURL(f),
        bytes: Math.round((dataUri.length - (dataUri.indexOf(',') + 1)) * 0.75),
        estado: 'leyendo',
        // `[RE.28]` Arranca en `factura` mientras se lee. `[RE.101]` Al terminar la lectura nace con lo que ésta
        // reconoció (`rolDeLectura`, D5), y el capturista lo cambia en la tarjeta.
        role: 'factura',
        entrada: destino,
        busqueda: '',
      });
    }
    if (!nuevas.length) return;
    this.hojas.update((l) => [...l, ...nuevas]);
    // Una sola hoja = el caso normal (una factura). Se abre la vista previa sola: si hay que
    // pedir un clic para ver el papel que estás por mandar, nadie lo da.
    if (this.hojas().length === 1) this.vista.set(nuevas[0].id);
    await this.procesar(nuevas);
  }

  /**
   * Lee y enlaza con concurrencia acotada. El pool es a mano y no con `forkJoin` porque 30
   * llamadas de visión en paralelo es exactamente cómo se choca con el rate-limit del proveedor.
   */
  private async procesar(lote: Hoja[]): Promise<void> {
    const cola = [...lote];
    const obreros = Array.from(
      { length: Math.min(ComprasEntradasPendientesComponent.EN_VUELO, cola.length) },
      async () => { for (;;) { const h = cola.shift(); if (!h) return; await this.leerYEnlazar(h); } },
    );
    await Promise.all(obreros);
  }

  private async leerYEnlazar(h: Hoja): Promise<void> {
    try {
      // `[RE.42]` Si se soltó sobre una fila, la entrada ya se sabe: con su proveedor el servidor
      // decide el duplicado en vez de sólo avisar.
      const destino = h.entrada ? { sucursal: h.entrada.sucursal, folio: h.entrada.folio } : null;
      const o = await firstValueFrom(this.svc.ocr(h.dataUri, h.role, destino));
      const tipos = (o.documents_present ?? []).map((d) => d.type);
      // `[RE.101]` D5: el tipo con que NACE la hoja sale de la lectura —factura, remisión o ticket— y el capturista
      // lo cambia en la tarjeta. Nunca la hoja interna: ver `rolDeLectura`.
      const role = rolDeLectura(tipos, o.uuid);
      this.parchar(h.id, {
        sha256: o.sha256, folioOcr: o.folio, total: o.total, subtotal: o.subtotal,
        fecha: o.fecha, rfc: o.rfc, ocr: o, role,
        // `[RE.28]` Lo que el OCR reconoció dentro de la hoja alimenta el checklist como `auto`.
        // **No declara la hoja interna**: eso lo declara el capturista, y RE.25 ya midió por qué (el
        // rol encuentra la hoja interna en 93 de 161 y el OCR en 7). Construir el control sobre la
        // adivinanza reprobaba al capturista por un error del modelo.
        ocrDocs: tipos,
        ocrDocsDetail: o.documents_present ?? [],
      });
      this.buscarEnSat(h.id, o);
      /**
       * ⭐ `[RE.31]` Un duplicado sólo frena si la entrada donde ya vive la hoja SIGUE en Kepler.
       *
       * Si el ERP la borró, ese duplicado es un fantasma y frenar contra él impide justo lo que
       * hay que hacer: pegar la factura en la entrada que la reemplazó. Caso real (2026-09-25):
       * la `08/0000018` de DULCES LAS DELICIAS se borró y volvió como `08/0000054`, y la pantalla
       * no dejaba subir el PDF. Medido en prod: 3 de 329 evidencias apuntan a una entrada muerta.
       *
       * ⚠️ No se calla: sigue el flujo normal y deja el aviso (`dupDe` + `dupMuerta`), porque la
       * evidencia vieja queda huérfana y alguien tiene que saberlo.
       */
      // `[RE.42]` Bloquear o avisar lo decide el servidor; `duplicadoBloquea/Avisa` sólo lo leen.
      const d = o.duplicate;
      if (duplicadoBloquea(d)) {
        this.parchar(h.id, { estado: 'duplicada', dupDe: `${d!.sucursal}/${d!.folio}`, dupMensaje: duplicadoMensaje(d!), dupMisma: d!.misma_factura ?? null });
        return;
      }
      if (duplicadoAvisa(d)) this.parchar(h.id, { dupAviso: duplicadoMensaje(d!) });
      else if (d) this.parchar(h.id, { dupDe: `${d.sucursal}/${d.folio}`, dupMuerta: true });
      // Soltada sobre una fila: la entrada ya la eligió el usuario, no se busca nada.
      if (h.entrada) { this.parchar(h.id, { estado: 'enlazada' }); return; }
      // FOLIO primero (preciso), MONTO como respaldo — la misma prioridad del server.
      // `[RE.43]` El rol dice si el folio es nuestro o del proveedor (el del proveedor va contra
      // `referencia`), y el RFC/nombre/fecha desempatan. La búsqueda ya viene acotada a donde la
      // persona puede capturar.
      const r = await firstValueFrom(this.svc.matchByOcr({
        folio: o.folio || undefined,
        total: o.total ?? o.subtotal ?? undefined,
        fecha: o.fecha || undefined,
        role, rfc: o.rfc, proveedor: o.proveedor,
      }));
      const cands = r?.entradas || [];
      if (cands.length === 1) {
        const porMonto = cands[0].match_via ? cands[0].match_via === 'monto' : !o.folio;
        this.parchar(h.id, { estado: 'enlazada', entrada: cands[0], porMonto, candidatas: [] });
        this.revisarDuplicado(h.id);
      } else if (cands.length > 1) {
        this.parchar(h.id, { estado: 'ambigua', candidatas: cands.slice(0, 5) });
      } else {
        this.parchar(h.id, { estado: 'sin_match', candidatas: [] });
      }
    } catch (e: any) {
      this.parchar(h.id, { estado: 'error', motivo: e?.error?.message || 'No se pudo leer el PDF' });
    }
  }

  /**
   * `[RE.101]` La marca del SAT al soltar el PDF: la MISMA búsqueda que «Subir varias» (`identificar`), con lo leído
   * del papel. No frena nada (D2): si falla, la hoja se envía igual y su fila lo vuelve a buscar en cada lectura.
   */
  private buscarEnSat(id: number, o: Pick<RemisionOcr, 'uuid' | 'rfc' | 'proveedor' | 'folio' | 'total' | 'fecha'>): void {
    this.parchar(id, { sat: 'buscando', satCfdi: null });
    this.svc.identificar({ uuid: o.uuid ?? null, rfc: o.rfc, proveedor: o.proveedor, folio: o.folio, total: o.total, fecha: o.fecha })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          // `[RE.101.1]` «No está» y «esperando» afirman que el papel es factura: si la lectura no lo muestra (`nada`),
          // se dice «sin dato» y por qué, con la misma regla que la fila (`marcaSatSegunLectura`).
          const hoja = this.hojas().find((x) => x.id === id);
          const tipos = hoja?.ocrDocs ?? [];
          const dice = lecturaDice(tipos, o.uuid);
          const sinSenal = dice === 'nada' && r.sat != null && marcaSatSegunLectura(r.sat, dice) === null;
          this.parchar(id, {
            // `null` = no se leyó con qué buscar; ausente = un servidor anterior a RE.101, que no la sabe dar.
            sat: r.sat === undefined ? 'sin_dato' : sinSenal ? 'sin_senal' : r.sat ?? 'sin_lectura',
            satSinDato: sinSenal ? satSinDatoDelPapel({ esFactura: true, dice, sat: null, tipos, ocrStatus: hoja?.ocr?.ocr_status ?? null }) : null,
            satCfdi: r.cfdi ? { folio: r.cfdi.folio, emisor: r.cfdi.emisor_nombre } : null,
          });
        },
        error: () => this.parchar(id, { sat: 'error', satCfdi: null }),
      });
  }

  /** `[RE.101]` El rótulo de la marca: el mismo texto en la fila y en la bandeja (`ETIQUETA_MARCA_SAT`). */
  etiquetaSat(m: MarcaSat): string { return ETIQUETA_MARCA_SAT[m]; }
  /**
   * `[RE.101]` La fila no sabe la marca, contra la fila que no lleva marca. El contrato separa dos ausencias que
   * un `@if (sat)` vuelve a juntar: `sat: null` = **no lleva** (no es factura de un proveedor de fuera, o su
   * lectura dice remisión y su CFDI no aparece: D4), y la propiedad **ausente** = el servidor es anterior a RE.101
   * y no la calcula. La primera no se dice, porque del papel no hay nada que decir; la segunda sí, porque callarla
   * afirma que ese papel no lleva marca —y es otra cosa— (ley 12). La tarjeta al soltar el PDF ya las separa
   * (`sin_dato`): esto es la misma regla en la bandeja.
   */
  satSinDato(e: { sat?: MarcaSat | null } | null | undefined): boolean { return !!e && !('sat' in e); }
  /** `[RE.101.1]` Por qué no lleva marca, en la tarjeta (`TEXTO_SAT_SIN_DATO`); el renglón dice lo mismo, corto. */
  textoSatSinDato(m: SatSinDato | null | undefined): string { return m ? TEXTO_SAT_SIN_DATO[m] : 'la lectura no muestra que sea factura'; }
  /** `[RE.101.1]` Lo mismo, corto, para la celda del renglón. */
  etiquetaSatSinDato(m: SatSinDato): string { return ETIQUETA_SAT_SIN_DATO[m]; }
  /** `[RE.101]` Palabra e icono, sin color (regla 9): ninguna de las cuatro frena el envío. */
  iconoSat(m: MarcaSat): string { return ICONO_MARCA_SAT[m]; }
  /** `[RE.101]` «el CFDI A-1203 de DULCES LAS DELICIAS»: lo que la persona reconoce en su papel. */
  nombreCfdi(h: Hoja): string {
    const c = h.satCfdi;
    if (!c) return 'su CFDI';
    return (c.folio ? 'el CFDI ' + c.folio : 'su CFDI') + (c.emisor ? ' de ' + c.emisor : '');
  }
  /** `[RE.101]` Lo mismo tras «se parece»: «al CFDI A-1203 de …» o «a su CFDI» (nunca «a el»). */
  alCfdi(h: Hoja): string {
    const n = this.nombreCfdi(h);
    return n.startsWith('el ') ? 'al ' + n.slice(3) : 'a ' + n;
  }
  /** `[RE.101]` Falló la búsqueda, no la lectura: se vuelve a buscar con lo que ya se leyó del papel. */
  reintentarSat(h: Hoja): void {
    const o = h.ocr;
    if (!o) return;
    this.buscarEnSat(h.id, { uuid: o.uuid ?? null, rfc: o.rfc ?? null, proveedor: o.proveedor ?? null, folio: o.folio ?? null, total: o.total ?? null, fecha: o.fecha ?? null });
  }

  private parchar(id: number, p: Partial<Hoja>): void {
    this.hojas.update((l) => l.map((h) => (h.id === id ? { ...h, ...p } : h)));
  }

  elegir(h: Hoja, e: EntradaRow): void {
    this.parchar(h.id, { entrada: e, estado: 'enlazada', candidatas: [], porMonto: !h.folioOcr });
    this.revisarDuplicado(h.id);
  }

  /**
   * `[RE.42.2]` Con la entrada ya elegida, el duplicado se vuelve a decidir con SU proveedor de
   * Kepler. La vista previa corre antes de saber el destino y sólo puede avisar: así salía el aviso
   * de BOTANAS PAU sobre la nota de EL FAROLITO, que con la entrada correcta se descarta solo.
   * Si la red falla se queda el aviso que había: no se borra a ciegas.
   */
  private revisarDuplicado(id: number): void {
    const h = this.hojas().find((x) => x.id === id);
    const destino = h?.entrada;
    if (!h || !destino || !h.sha256) return;
    this.svc.duplicateCheck({
      sha256: h.sha256, folio: h.folioOcr ?? null, uuid: h.ocr?.uuid ?? null, rfc: h.rfc ?? null, proveedor: h.ocr?.proveedor ?? null,
      total: h.total ?? null, role: h.role, entrada_sucursal: destino.sucursal, entrada_folio: destino.folio,
    }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: ({ duplicate: d }) => {
        // Si mientras tanto la cambiaron de entrada, esta respuesta ya no le corresponde.
        const cur = this.hojas().find((x) => x.id === id);
        if (!cur?.entrada || cur.entrada.sucursal !== destino.sucursal || cur.entrada.folio !== destino.folio) return;
        if (duplicadoBloquea(d)) {
          this.parchar(id, { estado: 'duplicada', dupDe: `${d!.sucursal}/${d!.folio}`, dupMensaje: duplicadoMensaje(d!), dupAviso: undefined, dupMisma: d!.misma_factura ?? null });
        } else {
          this.parchar(id, { dupAviso: duplicadoAvisa(d) ? duplicadoMensaje(d!) : undefined });
        }
      },
      error: () => undefined,
    });
  }
  desenlazar(h: Hoja): void {
    this.parchar(h.id, { entrada: null, estado: 'sin_match', candidatas: [], porMonto: false });
  }
  parcharMotivoLiga(h: Hoja, v: string): void { this.parchar(h.id, { motivoLiga: v, ligaError: undefined }); }

  /** `[RE.88]` Liga esta entrada a la factura que ya tiene la otra (RE.86), con el motivo que escribió quien valida. */
  ligarMisma(h: Hoja, m: MismaFacturaDuplicado): void {
    const motivo = (h.motivoLiga ?? '').trim();
    if (!h.entrada || !m.cfdi_uuid || motivo.length < this.MOTIVO_LIGA_MIN) return;
    this.parchar(h.id, { ligando: true, ligaError: undefined });
    this.svc.ligarFacturaCompartida(h.entrada.sucursal, h.entrada.folio, m.cfdi_uuid, motivo)
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: () => {
          this.toast.add({ severity: 'success', summary: `Entrada ${h.entrada!.sucursal}/${h.entrada!.folio} ligada`,
            detail: `A la factura ${m.referencia}, la misma de ${m.hermana.sucursal}/${m.hermana.folio}.` });
          this.quitar(h);
          if (!this.hojas().length) this.abierta.set(null);
          this.reload();
        },
        error: (e: { error?: { message?: string } }) => this.parchar(h.id, { ligando: false, ligaError: e?.error?.message || 'No se pudo ligar. Vuelve a intentar.' }),
      });
  }

  quitar(h: Hoja): void {
    this.soltarBlob(h);
    if (this.vista() === h.id) this.vista.set(null);
    this.hojas.update((l) => l.filter((x) => x.id !== h.id));
  }
  limpiar(): void {
    this.hojas().forEach((h) => this.soltarBlob(h));
    this.hojas.set([]); this.capError.set(''); this.abierta.set(null); this.vista.set(null);
  }

  // ── RE.19: qué trae la orden ──────────────────────────────────────────
  readonly detalleAbierto = signal(false);
  readonly detalle = signal<EntradaDetail | null>(null);
  readonly detalleLoading = signal(false);
  readonly detalleError = signal<string | null>(null);
  /** La fila que se abrió: la necesitan el reintento y el alta de factura desde el cajón. */
  private readonly detalleDe = signal<EntradaRow | null>(null);

  detalleSubtitulo(): string {
    const c = this.detalleDe();
    if (!c) return '';
    // [PQ.81] el folio dice de qué documento es: la aplicación (X-A-20), no la orden de entrada
    return [`Entrada ${c.sucursal}/${c.folio}`, c.proveedor_nombre || c.proveedor_code || ''].filter(Boolean).join(' · ');
  }

  /** `[PQ.81]` ¿Su orden de entrada tiene otro número? Sólo entonces se dice (si es igual, repetirlo no informa). */
  difOrden(c: Pick<EntradaRow, 'folio' | 'orden_entrada_folio'>): boolean {
    return !!c.orden_entrada_folio && c.orden_entrada_folio.trim() !== c.folio.trim();
  }

  abrirDetalle(c: EntradaRow): void {
    this.detalleDe.set(c);
    this.detalleAbierto.set(true);
    this.recargarDetalle();
  }

  recargarDetalle(): void {
    const c = this.detalleDe();
    if (!c) return;
    this.detalle.set(null);
    this.detalleError.set(null);
    this.detalleLoading.set(true);
    this.svc.detail(c.sucursal, c.folio).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => { this.detalleLoading.set(false); this.detalle.set(d); },
      error: (e) => {
        this.detalleLoading.set(false);
        this.detalleError.set(e?.error?.message || 'No se pudo abrir el detalle de la orden.');
      },
    });
  }

  /** Las hojas ya adjuntas de esta orden, aplanadas para el visor. */
  hojasDe(d: EntradaDetail): DocViewerFile[] {
    return (d.deposits || []).flatMap((dep) =>
      (dep.files || []).map((f) => ({ url: f.url, name: f.name, role: f.role, kind: f.kind })));
  }

  /**
   * Elegir el PDF desde el cajón. Se cierra el cajón a propósito: lo que sigue es la ventana de
   * confirmación, y dejar los dos abiertos apila una capa sobre otra para la misma orden.
   */
  onFilesDetalle(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    const files = Array.from(input.files || []);
    input.value = '';
    const c = this.detalleDe();
    if (!files.length || !c) return;
    this.detalleAbierto.set(false);
    void this.agregar(files, c);
  }

  // ── vista previa de la hoja (RE.17.6) ──
  /** Id de la hoja cuya vista previa está abierta. Una a la vez: son PDFs. */
  readonly vista = signal<number | null>(null);
  alternarVista(h: Hoja): void { this.vista.set(this.vista() === h.id ? null : h.id); }
  /** Las hojas de la bandeja no viven en el servidor todavía: el visor lee el blob local. */
  archivoDe(h: Hoja): DocViewerFile[] {
    return h.blobUrl ? [{ url: h.blobUrl, name: h.name, kind: 'pdf' }] : [];
  }
  private soltarBlob(h: Hoja): void { if (h.blobUrl) URL.revokeObjectURL(h.blobUrl); }
  setBusqueda(h: Hoja, v: string): void { this.parchar(h.id, { busqueda: v }); }

  buscar(h: Hoja): void {
    const q = (h.busqueda || '').trim();
    if (!q) return;
    this.parchar(h.id, { buscando: true });
    this.svc.matchByOcr({ search: q }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        const cands = r?.entradas || [];
        this.parchar(h.id, { buscando: false, candidatas: cands.slice(0, 8), estado: cands.length ? 'ambigua' : 'sin_match' });
      },
      error: () => this.parchar(h.id, { buscando: false }),
    });
  }

  // ── cuadre (por hoja: en un lote cada una tiene su entrada) ──
  private cfgTol(): number { return this.report()?.settings?.match_tolerance ?? 1; }
  private cerca(v: number | null | undefined, ref: number | null | undefined): boolean {
    return v != null && ref != null && Math.abs(Number(v) - Number(ref)) <= this.cfgTol();
  }
  /**
   * `null` = todavía no se puede opinar. Cuadra contra **las dos capturas** de la misma
   * recepción (sucursal y oficinas), igual que el servidor: si acá se compara sólo contra una,
   * la pantalla dice "no cuadra" sobre una factura que el server guarda como cuadrada y el
   * capturista se queda sin saber a quién creerle.
   */
  cuadre(h: Hoja): boolean | null {
    if (!h.entrada || (h.total == null && h.subtotal == null)) return null;
    return this.cerca(h.total, h.entrada.monto) || this.cerca(h.subtotal, h.entrada.monto)
      || this.cerca(h.total, h.entrada.gemela_monto) || this.cerca(h.subtotal, h.entrada.gemela_monto);
  }
  /** Cuadró con la de oficinas y NO con la de la sucursal: hay que poder decirlo. */
  porGemela(h: Hoja): boolean {
    if (!h.entrada || h.entrada.gemela_monto == null) return false;
    const conSuc = this.cerca(h.total, h.entrada.monto) || this.cerca(h.subtotal, h.entrada.monto);
    return !conSuc && (this.cerca(h.total, h.entrada.gemela_monto) || this.cerca(h.subtotal, h.entrada.gemela_monto));
  }
  /** `[RE.44]` ¿El total leído es el de Kepler con el separador corrido (`22.50` ↔ `22,500`)? */
  escalaHoja(h: Hoja): boolean {
    if (!h.entrada) return false;
    return escalaDeLectura(h.total, h.entrada.monto) != null || escalaDeLectura(h.subtotal, h.entrada.monto) != null;
  }
  dif(h: Hoja): number {
    if (!h.entrada) return 0;
    const cands = [h.total, h.subtotal].filter((v): v is number => v != null);
    if (!cands.length) return 0;
    return Math.min(...cands.map((v) => Math.abs(v - h.entrada!.monto)));
  }

  // ── guardar (UN camino: agrupa por expediente y manda el lote) ──
  /**
   * `attach-bulk` también para un solo expediente. Tener dos caminos de guardado —uno para la
   * captura de una y otro para el lote— fue exactamente cómo el lote terminó creando dos
   * evidencias para la misma entrada cuando la factura traía dos hojas.
   */
  guardar(): void {
    const listas = this.listas();
    if (!listas.length || this.guardando()) return;
    this.capError.set('');
    this.guardando.set(true);

    void (async () => {
      const subidas: { h: Hoja; file: ProofFile }[] = [];
      for (const h of listas) {
        try {
          // `[RE.28]` El rol viaja desde la hoja. Estaba clavado en `'factura'` acá y en la línea
          // de abajo, y eso era la regresión: desde el 27-ago ninguna evidencia subida desde esta
          // pantalla pudo declarar la hoja interna, así que `paquete_ok` y `folio_interno` —los
          // controles de RE.25 y RE.26— quedaron en cero durante 11 días.
          const up = await firstValueFrom(this.svc.uploadFile(h.dataUri, h.role));
          subidas.push({
            h,
            file: {
              ...up, role: h.role, name: h.name, sha256: h.sha256,
              ocr_folio: h.folioOcr ?? null, ocr_total: h.total ?? null,
              ocr_fecha: h.fecha ?? null, ocr_rfc: h.rfc ?? null,
            },
          });
        } catch (e: any) {
          this.parchar(h.id, { estado: 'error', motivo: e?.error?.message || 'No se pudo subir el archivo' });
        }
      }
      if (!subidas.length) {
        this.guardando.set(false);
        this.capError.set('No se pudo subir ningún archivo. Vuelve a intentar.');
        return;
      }

      // AGRUPAR por entrada antes de mandar: una factura de 2 hojas son 2 archivos pero UN
      // expediente. Un item por archivo crea dos evidencias de la misma entrada (el dedup por
      // hash no las cruza, son hojas distintas) y el revisor ve la misma factura dos veces.
      const porEntrada = new Map<string, { h: Hoja; file: ProofFile }[]>();
      for (const s of subidas) {
        const k = `${s.h.entrada!.sucursal}|${s.h.entrada!.folio}`;
        porEntrada.set(k, [...(porEntrada.get(k) || []), s]);
      }
      const items: AttachReceipt[] = [...porEntrada.values()].map((grupo) => ({
        sucursal: grupo[0].h.entrada!.sucursal,
        folio: grupo[0].h.entrada!.folio,
        files: grupo.map((g) => g.file),
        // La lectura que manda para el cuadre es la de la hoja que trae importe.
        ocr: (grupo.find((g) => g.h.total != null || g.h.subtotal != null) || grupo[0]).h.ocr,
      }));

      try {
        const r = await firstValueFrom(this.svc.attachBulk(items));
        // Cada hoja sabe qué le pasó: el server contesta por expediente y todas las hojas de un
        // expediente comparten su resultado.
        for (const { h } of subidas) {
          const d = r.detalle.find((x) => x.sucursal === h.entrada!.sucursal && x.folio === h.entrada!.folio);
          if (d?.ok) this.parchar(h.id, { estado: 'guardada' });
          else this.parchar(h.id, { estado: 'error', motivo: d?.motivo || 'No se pudo adjuntar' });
        }
        this.guardando.set(false);
        this.toast.add({
          severity: r.omitidas ? 'warn' : 'success',
          summary: `${r.guardadas} ${r.guardadas === 1 ? 'factura enviada' : 'facturas enviadas'}`,
          detail: r.omitidas
            ? `${r.omitidas} quedaron afuera — el motivo está en su renglón.`
            : `${r.cuadran} cuadran al peso; el resto lo mira el revisor.`,
        });
        // Las guardadas salen de la bandeja; lo que falló se queda con su motivo a la vista.
        this.hojas().filter((h) => h.estado === 'guardada').forEach((h) => this.soltarBlob(h));
        this.hojas.update((l) => l.filter((h) => h.estado !== 'guardada'));
        if (!this.hojas().length) this.abierta.set(null);
        this.reload();
      } catch (e: any) {
        this.guardando.set(false);
        this.capError.set(e?.error?.message || 'No se pudo enviar. Vuelve a intentar.');
      }
    })();
  }

  private leer(file: File): Promise<string> {
    return new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(String(fr.result));
      fr.onerror = () => rej(fr.error);
      fr.readAsDataURL(file);
    });
  }
}
