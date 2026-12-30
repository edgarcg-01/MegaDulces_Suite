import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, HostListener, Injector, OnInit, afterNextRender, computed, effect, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HasUnsavedChanges } from '../../../core/guards/unsaved-changes.guard';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { catchError, of, forkJoin } from 'rxjs';
import { accionesNegociacion, type AvisoCalendario, coberturaAutoabasto, compareWarehouseCodes, conImpuestos, type Freshness, type PedidoNegociacionDto, rechazoUnidadLevantada, type UnidadLevantada, unidadLevantadaDe, abreviaturaDeUnidad, WAREHOUSE_DISPLAY_ORDER, warehouseName } from '@megadulces/contracts';
import { type EnlacesNegociacion, PedidoNegociacionPanelComponent } from '../pedido-negociacion-panel.component';
import { PedidoNegociacionDetalleComponent } from '../pedido-negociacion-detalle.component';
import { PermissionsService } from '../../../core/services/permissions.service';
import { CalendarioComprasService } from '../calendario-compras.service';
import { Permission } from '../../../core/constants/permissions';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { basePorPaquete, type CajasDeTraspaso, porCaja, diasInventario, dineroCorto, EtiquetaUnidades, escaleraUnidades, etiquetaUnidades, evaluarPedidoTipico, PedidoTipicoEval, pasoCantidad, pasoPorTecla, piezasDeCajas, textoUnidades, UnidadEscalera } from '../pedido-redondeo';
import { moverEnRenglon } from '../../../shared/util/captura-teclado.util';
import { levantadaEnMesa, unidadesDelPlan } from '../pedido-levantado';
import { MotivoTope, roundSeedConTope, textoTope, TOPE_COBERTURA_DIAS } from '../pedido-tope';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { PaginatorModule, PaginatorState } from 'primeng/paginator';
import { ToastModule } from 'primeng/toast';
import { SelectModule } from 'primeng/select';
import { MultiSelectModule } from 'primeng/multiselect';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { TagModule } from 'primeng/tag';
import { DialogModule } from 'primeng/dialog';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { Popover, PopoverModule } from 'primeng/popover';
import { ConfirmationService, MessageService } from 'primeng/api';
import { AuthService } from '../../../core/services/auth.service';
import { UsoService } from '../../../core/services/uso.service';
import { analizarStack, capturarStack } from '../pedido-recursion';
import { agruparPorProducto, filtrarPorTipo } from '../pedido-indices';
import { generarRequisicionGlobalPdf, generarRequisicionPdf, ReqGlobalPdfData, ReqPdfData, ReqPdfFila, ReqPdfGrupo } from '../pedido-requisicion-pdf';
import { type GrupoProveedores, type ProveedorRef, type ResumenComprarA, resumir, textoCosto } from '../pedido-comprar-a';
import { PedidoComprarAStore } from '../pedido-comprar-a.store';
import { PedidoComprarAComponent } from '../pedido-comprar-a.component';
import { agruparPorProveedor, LineaCompra, type OrigenCosto, precioPorCaja, repartoProducto } from '../pedido-requisicion-global';
import {
  ComprasService, PurchaseSuggestionRow, PurchaseSuggestionResponse, ReplenishmentFilters,
  DeadStockRow, DeudaAcreedor, PostmortemRow, PostmortemVeredicto, SobranteRow, SobranteTramo, CreateRequisitionDto, CreateRequisitionLine, PedidoExportLine, saveXlsxResponse,
  TransferSuggestionRow, TransferSuggestionResponse, OverstockRow, OverstockResponse, WorkbookRow, WorkbookResponse,
  InTransitOc, InTransitResponse, MonthlySalesResponse, WorklistRow, AgendaProveedorRow,
} from '../compras.service';
import { accionFinPico, accionTemporada, etiquetaFreno, finPicoSucursalTitle } from '../pedido-freno';
import { MetricStripComponent, MetricStripItem, MetricTone } from '../../../shared/components/metric-strip/metric-strip.component';
import { ContextHelpComponent } from '../../../shared/context-help/context-help.component';
import { SegmentedComponent, SegOption } from '../../../shared/components/segmented/segmented.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { LoPedidoComponent } from '../lo-pedido.component';
import { ComprasFlujoComponent } from './compras-flujo.component';
import { PageTabsComponent } from '../../../shared/components/page-tabs/page-tabs.component';
import { PEDIDO_TABS } from '../cadena-compra-tabs';

type Sev = 'success' | 'info' | 'warn' | 'danger' | 'secondary' | 'contrast';
type Mode = 'pedido' | 'ciclo' | 'muerto' | 'sobrante' | 'flujo';
/** `[PQ.4]` Lo que el atraso necesita leer: un canal o un proveedor de la agenda sirven igual. */
type AtrasoDe = Pick<WorklistRow, 'days_to_due' | 'cadence_days' | 'last_delivery_date' | 'lead_time_days'>;
type UType = 'comprar' | 'traspaso' | 'sobre';

/** Renglón unificado de la vista consolidada por sucursal. */
interface URow {
  type: UType;
  product_id: string; sku: string; nombre: string;
  warehouse_code: string; warehouse_id: string | null;   // sucursal de agrupación (compra en / destino / almacén)
  supplier_id: string | null; supplier_name: string | null;
  from_code: string | null; from_warehouse_id: string | null; to_warehouse_id: string | null;
  uxc: number; unit_cost: number;
  /** `[PQ.164]` El mismo costo con IVA e IEPS: lo que se MUESTRA. `unit_cost` es el que se guarda. */
  unit_cost_ci: number;
  qty: number; editable: boolean;
  on_hand: number; cover: number | null; sell_daily: number; deficit: number; surplus: number; days_on_hand: number | null;
  fill_rate: number | null; abc_class: string | null; unit_source: string | undefined;
  buy: PurchaseSuggestionRow | null;   // ref al row de compra (override de unidad)
  /** `[PQ.197]` Traspaso: unidades base de la unidad en que se tecleó. Sin valor = no se ha tecleado. */
  en?: number;
}
interface Grp { code: string; name: string; buy: number; tr: number; over: number; buyCj: number; trCj: number; n: number; }

/** `[PQ.203]` En el PDF, que se puede imprimir antes de terminar de elegir. */
const AVISO_SIN_COMPLETAR = 'Hay productos sin proveedor elegido o sin costo capturado: su importe usa el costo de la línea y puede cambiar.';
/** `[RA-PERF.7]` La ausencia, con una sola identidad. Ver `trasRows()`. */
const SIN_FILAS: URow[] = [];
/** `[PQ.129]` Una cantidad con un decimal, como la pinta la tabla (`number:'1.0-1'`), para los rótulos. */
const uno = (n: number | string | null | undefined): string => (Math.round((Number(n) || 0) * 10) / 10).toLocaleString('es-MX');
/** Hasta tres decimales, para nombrar una fracción sin recortarla. */
const hastaTres = (n: number): string => n.toLocaleString('es-MX', { maximumFractionDigits: 3 });
/**
 * `[RA-PERF.8]` Lo que se publica cuando el servidor NO mandó frescura (backend viejo, error de
 * red, o el latido del importer todavía sin estrenar): se **declara sin medir**, no se esconde la
 * píldora ni se cae a la hora del navegador. Es el tercer estado de ADR-056: "no sé" no es "al día".
 */
const FRESCURA_SIN_MEDIR: Freshness = { data_as_of: null, status: 'unknown', stale: true, age_human: null, inputs: [] };
/** `[RA-PERF.7]` Proveedor sin nada capturado todavía. Ceros REALES (no se midió nada mal). */
const SIN_PEDIDO = { cajas: 0, monto: 0, productos: 0 };
/** `[PQ.76]` Un producto que no existe: pide los totales de las tres listas sin traer renglones. */
const NINGUN_PRODUCTO = '00000000-0000-0000-0000-000000000000';

/**
 * RA-PRO.47 — Renglón de COMPRA por sucursal del desglose.
 *
 * Sale de las celdas del workbook (`r.cells[code]`), NO de `purchase-suggestion`. Dos razones:
 *  1. `purchase-suggestion` agrupa a grano RED (`GROUP BY product_id`) y rotula con `primary_wh`:
 *     nunca pudo dar un renglón por sucursal, aunque la columna dijera "Sucursal".
 *  2. La tabla de arriba y el desglose quedan con el MISMO número. Antes cada uno lo calculaba con
 *     su fórmula (el workbook sin fill rate ni colchón; el otro con ellos y con su propia
 *     cobertura), así que el knob de Cobertura movía la tabla y no movía lo que se pedía.
 */
interface BranchBuy {
  code: string; name: string;
  vta: number;           // venta 30 d, en cajas — es lo que ordena la lista
  exis: number;          // existencia, en cajas
  seed: number;          // sugerido del motor YA REDONDEADO Y TOPADO, en cajas (valor inicial del input)
  seedUnit: 'caja' | 'pieza';   // unidad en que se PROPONE el sugerido: cajas cerradas, o piezas si no llega a media caja
  /**
   * `[RA.45D]` Por qué el tope de 45 días tocó (o no) este renglón. `null` = el sugerido cabía.
   * `'sin_medir'` NO es "no se topó porque sí": es que no hay con qué medir la cobertura, y se
   * declara en vez de recortar con un número inventado.
   */
  tope: MotivoTope;
  /** Lo que el motor sugería ANTES del tope, en cajas. Sin esto el recorte no se puede explicar. */
  sugeridoCrudo: number;
  /** Días de cobertura que deja el sugerido topado. `null` = no medible. */
  diasTope: number | null;
  cc: number;            // costo de caja DE ESA SUCURSAL
  /** `[PQ.162]` IVA % + IEPS % de la ficha de Kepler de ese almacén. `null` = sin tasa: se declara. */
  imp: number | null;
  /** `[PQ.44]` D33: el reorden frenó una cantidad que sí faltaba (la marca `sr` del motor). */
  sr?: boolean;
  /**
   * `[PQ.95]` El fin de pico (AB.17) frenó ESTA sucursal: con qué fracción de la venta de 30 días pide
   * el motor (0.33 = un tercio). `null` = aquí no frenó.
   */
  fp: number | null;
  /** U.2 — peldaño de unidad contradicho por el costo: acá no se puede ni convertir ni pedir. */
  rung: string | null;
  nat: number;           // existencia en la unidad nativa del almacén (lo que sí es verdad)
  natu: string;          // rótulo de esa unidad, ya legible (ver natLabel)
  natuRaw: string;       // el rótulo CRUDO del ERP — puede ser el GRAMAJE ('500'), no un nombre
  hub: boolean;          // ¿este almacén ES un CEDIS de consolidación?
  /** [RA-PRO.65] Máximo / reorden de ESTE almacén, en cajas. null = sin política ("sin mínimo"). */
  mx: number | null;
  rop: number | null;
  /** [RA-PRO.64] Renglón agregado a mano por el comprador: el almacén no traía existencia, venta
   *  ni nada en camino, así que el workbook no lo mandaba. Arranca en 0 y se captura como otro. */
  added: boolean;
}

/** RA-PRO.48 — una zona de compra con sus sucursales y el CEDIS donde consolida. */
interface ZoneGroup {
  zone: string;
  hubCode: string | null; hubName: string;
  order: number;
  rows: BranchBuy[];
}

/** `[RA-NEG.2]` Una acción del desglose: verbo + qué + por qué, y a dónde lleva. */
interface AccionDesglose {
  clave: string; verbo: string; que: string; por: string; tono: 'warn' | 'info';
  boton: 'transito' | 'descontar' | null;
  /** `[RA-NEG.3]` Qué detalle abre en el panel lateral (sin salir del pedido). */
  detalle: 'historial' | 'descuentos' | null;
}
/** `[RA-NEG.2]` Dónde entrega el proveedor, para TODO el producto. `cedis` = todo en el principal; `hub:<código>` = todo en ese CEDIS regional; `mixto` = cada sucursal la suya. */
type EntregaModo = 'directo' | 'zona' | 'cedis' | `hub:${string}` | 'mixto';

/** RA-PRO.48 — acuse de entrega: a dónde llega, en total, lo que se está pidiendo. `valor` va con impuestos. */
interface Entrega { code: string; name: string; direct: boolean; cajas: number; valor: number; }

/**
 * RA-PRO.29 — PEDIDO consolidado POR SUCURSAL. Una sola superficie agrupa lo accionable de cada
 * sucursal: qué comprar (venta×cobertura−existencia−tránsito, costo real por caja), qué traspasar
 * desde su CEDIS, y su sobrestock. Chips Comprar/Traspasos/Sobrestock agregan o quitan renglones.
 * Cada sucursal exporta XLSX o arma requisición; barra global hace lo mismo para toda la red.
 * Superficie Operations (denso, tokens, dark first-class).
 */
@Component({
  selector: 'app-compras-pedido-real',
  standalone: true,
  imports: [
    PedidoComprarAComponent,
    PedidoNegociacionPanelComponent,
    PedidoNegociacionDetalleComponent,
    LoPedidoComponent,
    LoadStateComponent,
    CommonModule, FormsModule, ButtonModule, TableModule, PaginatorModule, ToastModule, SelectModule, MultiSelectModule,
    InputNumberModule, InputTextModule, IconFieldModule, InputIconModule, TagModule, DialogModule, ConfirmDialogModule, PopoverModule, MetricStripComponent, ContextHelpComponent, SegmentedComponent, FreshnessPillComponent, SidePeekComponent, ComprasFlujoComponent, PageTabsComponent,
    SucursalPipe, RouterLink,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [MessageService, ConfirmationService, PedidoComprarAStore],
  template: `
    <div class="surf-page in pr-page">
      <p-toast></p-toast>
      <p-confirmdialog />
      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <!-- [PQ.74] Sin la pastilla «unificado»: no decidía nada y era lo primero que se leía en rojo. -->
          <h1 style="display:inline-flex;align-items:center;gap:.4rem">Pedido <app-context-help topic="pedido-compras" /></h1>
          <!-- [RA-UX.7] Era un instructivo de ~70 palabras: si la pantalla necesita explicarse para
               usarse, la explicación va al "?" (diccionario versionado, regla P), no al encabezado. -->
          <p class="surf-page-sub">Marca lo que vas a pedir; abre un producto sólo para ajustarlo.</p>
          <!-- [PQ.74] La frescura va con el título: era una fila propia antes de las cifras. -->
          @if (mode() !== 'flujo') {
            <div class="pr-fresh">
              @if (mode() === 'pedido') {
                <app-freshness-pill measures="data" [freshness]="frescura()" />
              } @else {
                <app-freshness-pill measures="fetch" [since]="loadedAt()" [staleAfterSec]="900" />
              }
            </div>
          }
        </div>
        <!-- Era un role="tablist" con dos role="tab" y CERO role="tabpanel": un tab que no controla
             ningún panel es ARIA rota (el lector anuncia "pestaña 1 de 2" y no hay panel al que
             llevar), y encima sólo respondía al click. app-segmented es un radiogroup de verdad —
             que es lo que esto es— y trae el teclado: ← → ↑ ↓ circulares, Home/End, y UN solo tab
             stop para el grupo en vez de uno por opción. -->
        <app-segmented [options]="modeOpts" [value]="mode()" ariaLabel="Vista"
                       (valueChange)="setMode($any($event))"></app-segmented>
        <!-- [PQ.28] Lo que salió de aquí, sin salir de aquí: «Lo pedido» abre una ventana con lo
             que espera aprobación (y se aprueba ahí) y lo reciente con su estado en Kepler. Antes
             era un enlace a Requisiciones, otra pantalla con 4 pestañas. -->
        <app-lo-pedido #loPedido class="pr-req-link"></app-lo-pedido>
      </header>

      <!-- [NAV.7] Apartado «Pedido»: armarlo y las requisiciones que genera. -->
      <app-page-tabs [tabs]="apartadoTabs" />

      <!-- [PQ.14] Lo que acabás de generar no se va con el toast: queda acá con su lote y el
           camino a la bandeja, hasta que lo cierres. Antes la persona navegaba por menú y buscaba. -->
      @if (ultimoLote(); as ul) {
        <div class="pr-ultimo-lote" role="status">
          <i class="pi pi-check-circle" aria-hidden="true"></i>
          @if (ul.aprobadas === null) {
            <span><strong>{{ ul.nombre }}</strong> generado: {{ ul.compras }} compra(s) + {{ ul.traspasos }} traspaso(s). Esperan aprobación en Requisiciones; hasta entonces no se le pide nada a nadie.</span>
          } @else {
            <!-- [PQ.27] D1: aprobado al generar; sale a Kepler solo. Lo que no pasó se dice con su motivo. -->
            <span><strong>{{ ul.nombre }}</strong>: {{ textoAprobadas(ul.aprobadas, ul.sinEscritura) }}.
              @for (f of ul.fallas; track f.folio) { <br>{{ f.folio }} quedó por aprobar: {{ f.motivo }} }
            </span>
          }
          @if (loPedido.visible) {
            <button pButton type="button" class="p-button-sm p-button-text" (click)="loPedido.abrir()"><span class="p-button-icon p-button-icon-left pi pi-inbox" aria-hidden="true"></span><span class="p-button-label">Ver lo pedido</span></button>
          }
          <button pButton type="button" class="p-button-sm p-button-text" aria-label="Cerrar este aviso" (click)="ultimoLote.set(null)"><span class="p-button-icon pi pi-times" aria-hidden="true"></span></button>
        </div>
      }

      <!-- [VP.0] Acá había una píldora hecha a mano que decía "Datos actualizados hace N min"
           midiendo 'Date.now()' del NAVEGADOR al terminar el fetch. O sea: prometía la edad del
           DATO y medía la de la CONSULTA. Es el mismo bug que VP.0 corrigió en 21 de 24 píldoras
           de la app, y en una pantalla de existencias es el más caro (la Fase OBS nació de seis
           días publicando precios viejos sin que nadie lo notara).
           Ahora usa el componente canónico con 'measures="fetch"', que dice "cargado hace N" —
           verdad, y no promete nada sobre la edad del dato.
           [RA-PERF.8] YA LO MANDA. El backend devuelve un 'Freshness' compuesto del LATIDO del
           importer que escribe el fact — no de 'replenishment_plan.computed_at', que por el UPSERT
           sin churn dice cuándo CAMBIÓ cada fila y no cuándo se verificó (medido en prod el
           2026-10-07: 415 sellos distintos en 34 días sobre una tabla sana; un max() diría "hace 4
           min" y un min() "hace 34 días"). Si el servidor todavía no lo manda, el veredicto llega
           'unknown' y la píldora dice "datos sin medir" — nunca se esconde ni dibuja un verde.
           En "Flujo" no se muestra: esa pestaña tiene su propia fuente y daría una hora ajena.
           [PQ.74] La píldora vive ahora en el encabezado, junto al título. -->

      @if (mode()==='pedido') {
        <!-- RA-PRO.32.3 — PEDIDO unificado: workbook por SKU + desglose por sucursal (compra/traspaso/sobre) en el acordeón -->
        <app-metric-strip [items]="pedidoKpi()" ariaLabel="Resumen del pedido" />
        <!-- [PQ.5] El CUÁNDO, enfrente (la pestaña Ciclo tenía 7 hits en 30 d contra 3,734 de Pedido).
             [PQ.3.24] DC35, manda el Calendario: el aviso cuenta PROVEEDORES con regla de la gerencia por el
             estado de hoy de sus reglas, y aparte, sin confirmar, los que no tienen regla y el ciclo por canal
             de Kepler da por vencidos. Hasta el 2026-11-25 todo salía del ciclo por canal, que no conoce las
             reglas (en los 12 proveedores con regla corporativa no coincidía ninguno). Si la consulta falla se
             dice «no se pudo medir»: un «hoy no toca nadie» sobre una consulta rota afirma lo contrario. -->
        @if (avisoCalError()) {
          <div class="pr-borrador pr-ciclo" role="status">
            <i class="pi pi-calendar" aria-hidden="true"></i>
            <p>El aviso de hoy <strong>no se pudo medir</strong>: no se sabe a quién le toca pedir.
              <span class="pr-borrador-sub">Revisa el Calendario o la pestaña Ciclo.</span></p>
            @if (puedeVerCalendario) { <a class="pr-zlink" routerLink="/compras/calendario">Abrir el Calendario</a> }
            <button type="button" class="pr-zlink" (click)="setMode('ciclo')">Ver el ciclo</button>
          </div>
        } @else if (avisoCal(); as a) {
          <!-- [PQ.74] Sin el rojo de urgencia: un rojo diario se aprende a ignorar. -->
          <div class="pr-borrador pr-ciclo" role="status">
            <i class="pi pi-calendar" aria-hidden="true"></i>
            <p>
              @if (a.con_regla.rezagados + a.con_regla.hoy > 0) {
                Hoy te toca pedirle a <strong>{{ provs(a.con_regla.rezagados + a.con_regla.hoy) }}</strong> según el Calendario:
                <strong>{{ a.con_regla.rezagados | number }}</strong> {{ a.con_regla.rezagados === 1 ? 'rezagado' : 'rezagados' }}
                · <strong>{{ a.con_regla.hoy | number }}</strong> de hoy.
              } @else if (a.con_regla.proveedores > 0) {
                Según el Calendario, hoy no le toca pedir a nadie: {{ provs(a.con_regla.proveedores) }} con regla, al día.
              } @else {
                El Calendario todavía no tiene reglas{{ a.tu_alcance.todas ? '' : ' en tus sucursales' }}.
              }
              <span class="pr-borrador-sub">
                @if (!a.sin_regla.measured) {
                  Los proveedores sin regla no se pudieron contar.
                } @else if ((a.sin_regla.vencidos ?? 0) + (a.sin_regla.hoy ?? 0) > 0) {
                  Sin regla todavía: {{ provs((a.sin_regla.vencidos ?? 0) + (a.sin_regla.hoy ?? 0)) }} que el ciclo de Kepler da
                  por vencidos ({{ a.sin_regla.vencidos | number }}) o de hoy ({{ a.sin_regla.hoy | number }}), sin confirmar.
                } @else {
                  Ningún proveedor sin regla vence hoy.
                }
              </span>
            </p>
            @if (puedeVerCalendario) { <a class="pr-zlink" routerLink="/compras/calendario">Abrir el Calendario</a> }
            <button type="button" class="pr-zlink" (click)="setMode('ciclo')">Ver el ciclo</button>
          </div>
        }
        <!-- [RA-BORR.2] Lo recuperado se DICE, con su hora y con salida. Restaurar en silencio es
             peor que no restaurar: el comprador armaría sobre números que no escribió hoy. -->
        @if (borradorRecuperado(); as b) {
          <div class="pr-borrador" role="status">
            <i class="pi pi-history" aria-hidden="true"></i>
            <p>Recuperé tu pedido a medio capturar: <strong>{{ b.n }}</strong>
              {{ b.n === 1 ? 'cantidad escrita' : 'cantidades escritas' }} de <strong>{{ borradorHora(b.at) }}</strong>.
              <span class="pr-borrador-sub">Las marcas de los productos no se guardan — marca y arma como siempre.</span></p>
            <!-- [RA-UX.5] Borraba hasta 190 renglones capturados de un clic, sin pregunta ni deshacer. -->
            <button type="button" class="pr-zlink pr-zlink-bad" (click)="pedirDescartar()">Descartar y empezar de cero</button>
          </div>
        }
        <!-- [RA.CAP] Lo que YA le debemos al proveedor que se está por pedir. No decide nada: pone
             el hecho enfrente. Sólo aparece con un proveedor elegido, porque el dato es por
             proveedor y un promedio de la red no le sirve a nadie para decidir una compra. -->
        @if (deudaProv(); as d) {
          <div class="pr-deuda" [class.pr-deuda-bad]="d.vencido > 0">
            <i class="pi pi-wallet" aria-hidden="true"></i>
            <span>Le debemos <strong>{{ money(d.pendiente) }}</strong> con IVA</span>
            @if (d.vencido > 0) {
              <span class="pr-deuda-v">· <strong>{{ money(d.vencido) }}</strong> vencido</span>
            }
            <span class="pr-muted">al {{ deudaAl() }}</span>
          </div>
        } @else if (fSupplier && deudaSinCruce()) {
          <div class="pr-deuda pr-deuda-mute">
            <i class="pi pi-question-circle" aria-hidden="true"></i>
            <span>Este proveedor no tiene acreedor en Kepler: su deuda <strong>no se midió</strong>.</span>
          </div>
        }
        <div class="pr-filters">
          <p-select [options]="supplierOpts()" [(ngModel)]="fSupplier" (onChange)="loadWorkbook()"
                    optionLabel="label" optionValue="value" placeholder="Todos los proveedores" [showClear]="true"
                    [filter]="true" filterBy="label" [virtualScroll]="true" [virtualScrollItemSize]="34" appendTo="body"
                    class="pr-sel-wide" ariaLabel="Filtrar por proveedor"></p-select>
          <p-iconfield class="pr-search">
            <p-inputicon class="pi pi-search" />
            <input pInputText type="text" [(ngModel)]="search" (ngModelChange)="buscarLuego()" (keyup.enter)="buscarYa()" placeholder="SKU o producto…" aria-label="Buscar producto" />
          </p-iconfield>
          <!-- [PQ.74] Con «cada sucursal», la caja de días repetía al segmentado (y su texto salía
               truncado: «cada su…»). Aparece al elegir días, para afinarlos. -->
          <div class="pr-cov">
            <span>Cobertura</span>
            @if (!coberturaSucursal) {
            <!-- [RA-UX.6] Recalculaba sólo al perder el foco: con − / + el campo decía 31 d y la
                 tabla seguía calculada con 30. Ahora recalcula al detenerse (y al salir). -->
            <p-inputnumber [ngModel]="coverage" (ngModelChange)="coberturaTecleada($event)" (onBlur)="coberturaYa()" [min]="1" [max]="120" [showButtons]="true"
                           buttonLayout="horizontal" [step]="1" suffix=" d" inputStyleClass="pr-cov-in"
                           decrementButtonClass="p-button-text" incrementButtonClass="p-button-text"
                           incrementButtonIcon="pi pi-plus" decrementButtonIcon="pi pi-minus" ariaLabel="Días de cobertura"></p-inputnumber>
            }
          </div>
          <!-- Los presets de cobertura son un SELECTOR DE VALOR (mutuamente excluyente), no un
               toggle. Hasta 2026-09-14 usaban '.pr-chip', la misma clase que los filtros
               booleanos de al lado: mismo aspecto, semántica opuesta, y nadie podía saber
               cuáles se excluían. Ahora usan el segmented canónico (radiogroup accesible,
               navegable con flechas) y los toggles quedan visualmente aparte. -->
          <app-segmented [options]="coverageOpts" [value]="coberturaSucursal ? 'suc' : coverage + ''" ariaLabel="Días de cobertura"
                         (valueChange)="setCoverage($event)"></app-segmented>
          <!-- [PQ.44] D25: con qué cobertura sale el pedido, dicho en la barra y no en un title. -->
          @if (coberturaNota(); as nota) { <small class="pr-cov-nota" role="note">{{ nota }}</small> }
          <span class="pr-fsep" aria-hidden="true"></span>
          <!-- Barra de herramientas ARIA: los toggles + Limpiar son UN solo tab stop y se recorren
               con ← →. Antes eran cinco paradas de tabulador seguidas, y para llegar a la tabla
               había que cruzarlas todas. Los p-select de arriba NO entran acá a propósito: manejan
               las flechas por su cuenta (abren su lista) y meterlos en el toolbar se las robaría. -->
          <div class="pr-toolbar" role="toolbar" aria-label="Filtros y acciones"
               (keydown)="onToolbarKey($event)">
            <button type="button" class="pr-chip" [tabindex]="toolbarIdx() === 0 ? 0 : -1" [attr.aria-pressed]="wbScopeNeeded()" [class.pr-chip-on]="wbScopeNeeded()" (click)="wbScopeNeeded.set(!wbScopeNeeded()); wbAgotados.set(false); loadWorkbook()">Solo con pedido</button>
            <button type="button" class="pr-chip pr-mas" [tabindex]="toolbarIdx() === 1 ? 0 : -1" [class.pr-chip-on]="mostrarMas()"
                    [attr.aria-expanded]="mostrarMas()" aria-controls="pr-mas-filtros" (click)="masFiltrosAbierto.set(!mostrarMas())"
                    title="Marca, categoría, sucursales, sobrestock y tendencia">
              <i class="pi pi-sliders-h" aria-hidden="true"></i> Más filtros @if (masActivos() > 0) { <span class="pr-clear-n">{{ masActivos() }}</span> }
            </button>
            @if (filtrosActivos() > 0) {
              <button type="button" class="pr-clear" [tabindex]="toolbarIdx() === 2 ? 0 : -1"
                      (click)="limpiarFiltros()"
                      [attr.aria-label]="'Limpiar ' + filtrosActivos() + (filtrosActivos() === 1 ? ' filtro activo' : ' filtros activos')">
                <i class="pi pi-times" aria-hidden="true"></i> Limpiar <span class="pr-clear-n">{{ filtrosActivos() }}</span>
              </button>
            }
          </div>
        </div>
        <!-- [RA-UX.10] Lo que no se toca todos los días, en una segunda fila que se abre a pedido.
             Nunca esconde un filtro PUESTO: con alguno activo, la fila nace abierta y el botón dice
             cuántos hay. Medido en vivo: 11 controles y 2 filas de filtros dejaban la primera fila
             de la tabla en y=767 de 768 en una laptop. -->
        @if (mostrarMas()) {
          <div class="pr-filters pr-filters-mas" id="pr-mas-filtros" role="group" aria-label="Más filtros">
            <p-select [options]="brandOpts()" [(ngModel)]="fBrand" (onChange)="loadWorkbook()"
                      optionLabel="label" optionValue="value" placeholder="Todas las marcas" [showClear]="true"
                      [filter]="true" filterBy="label" [virtualScroll]="true" [virtualScrollItemSize]="34" appendTo="body"
                      class="pr-sel-wide" ariaLabel="Filtrar por marca"></p-select>
            <p-select [options]="categoryOpts()" [(ngModel)]="fCategory" (onChange)="loadWorkbook()"
                      optionLabel="label" optionValue="value" placeholder="Todas las categorías" [showClear]="true"
                      [filter]="true" filterBy="label" appendTo="body" class="pr-sel" ariaLabel="Filtrar por categoría"></p-select>
            <p-multiselect [options]="warehouseOpts()" [(ngModel)]="wbWarehouses" (onChange)="loadWorkbook()"
                           optionLabel="label" optionValue="value" placeholder="Todas las sucursales" [showClear]="true"
                           [filter]="true" filterBy="label" [maxSelectedLabels]="2" selectedItemsLabel="{0} sucursales"
                           appendTo="body" class="pr-sel" ariaLabel="Sucursales que entran al pedido y al desglose"></p-multiselect>
              <button type="button" class="pr-chip" [attr.aria-pressed]="wbOnlyOver()" [class.pr-chip-on]="wbOnlyOver()" (click)="toggleOnlyOver()" title="Ver solo productos con sobrestock (capital inmovilizado)">Con sobrestock</button>
              <!-- [PQ.95] Donde aplica una regla que mueve el sugerido, en una vista (plan PQ 19.3, criterio 4). -->
              <button type="button" class="pr-chip" [attr.aria-pressed]="wbFreno()" [class.pr-chip-on]="wbFreno()" (click)="toggleFreno()" title="Solo los productos con fin de pico en alguna sucursal (el motor pide con la venta normal) o con su temporada confirmada en Compras › Temporadas (la temporada avisa; todavía no cambia el sugerido)">Con freno</button>
              <button type="button" class="pr-chip" [attr.aria-pressed]="fIad()==='accel'" [class.pr-chip-on]="fIad()==='accel'" (click)="toggleIad('accel')" title="Solo productos con demanda acelerando (IAD ≥ +0.25)">▲ Acelerando</button>
              <button type="button" class="pr-chip" [attr.aria-pressed]="fIad()==='decel'" [class.pr-chip-on]="fIad()==='decel'" (click)="toggleIad('decel')" title="Solo productos con demanda desacelerando (IAD ≤ −0.25)">▼ Desacelerando</button>
          </div>
        }

        @if (error()) {
          <!-- [PQ.53] El error canónico: role="alert" (se anuncia), mismo botón y mismo aspecto que el resto de la suite. -->
          <app-load-state error="Revisa tu conexión y vuelve a intentarlo."
                          errorTitle="No se pudo cargar el pedido" (retry)="loadWorkbook()"></app-load-state>
        } @else {
          <!-- U.2 — el inventario valuado declara su hueco. Sin este banner el total baja en
               silencio al dejar de sumar lo no verificado, y eso se lee como "hay menos
               inventario" — otra mentira distinta de la que estamos quitando. -->
          @if (rungGap(); as g) {
            <!-- [RA-UX.10] Eran 5 líneas fijas encima de la tabla. La cifra y lo que significa quedan a
                 la vista; el porqué, a un clic. -->
            <div class="pr-rung-banner">
              <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
              <div>
              <p class="pr-rung-1"><strong>{{ g.skus | number }} {{ g.skus === 1 ? 'producto' : 'productos' }}</strong>
                ({{ g.celdas | number }} {{ g.celdas === 1 ? 'almacén' : 'almacenes' }}) <strong>sin valuar</strong>:
                no valen cero, no se están midiendo.
                <button type="button" class="pr-zlink" (click)="rungAbierto.set(!rungAbierto())" [attr.aria-expanded]="rungAbierto()">{{ rungAbierto() ? 'ocultar' : 'por qué' }}</button></p>
              @if (rungAbierto()) {
              <p>
                <strong>{{ g.skus | number }} {{ g.skus === 1 ? 'producto' : 'productos' }}</strong>
                ({{ g.celdas | number }} {{ g.celdas === 1 ? 'almacén' : 'almacenes' }})
                quedan <strong>sin valuar</strong>: su divisor de cajas no cuadra con lo que se pagó
                por unidad de stock, así que la existencia no se convierte a cajas ni se multiplica
                por el costo de caja. <strong>No valen cero — no se están midiendo.</strong>
                @if (g.arbitrado > 0) {
                  Contra lo pagado rondarían <strong>{{ money(g.arbitrado) }}</strong> con impuestos, cifra de
                  referencia para revisar y no para publicar.
                }
                En esos renglones la celda muestra la cantidad en la unidad que el ERP realmente
                guarda (kg, paquete, cubeta), que sí es verdad.
              </p>
              }
              </div>
            </div>
          }
          <!-- [PQ.37] Lo agotado no desaparece: la lista sale del plan, y un producto sin existencia,
               venta ni tránsito en ningún almacén no tiene renglón. Se declara cuántos son y se llega
               a ellos en un clic; entran en cero para pedirlos a mano. -->
          @if (wbAgotados()) {
            <p class="pr-agotados" role="status">Sólo los productos <strong>sin existencia en ninguna sucursal</strong>
              que sí vendieron en los últimos 12 meses, del más reciente al más viejo. Entran en cero: el sugerido no
              los calcula, la cantidad la pones tú.
              <button type="button" class="pr-zlink" (click)="setAgotados(false)">Volver a la lista</button></p>
          } @else if ((wbAgotadosN() ?? 0) > 0) {
            <p class="pr-agotados" role="status"><strong>{{ wbAgotadosN() | number }}</strong>
              {{ wbAgotadosN() === 1 ? 'producto sin existencia en ninguna sucursal vendió' : 'productos sin existencia en ninguna sucursal vendieron' }}
              en los últimos 12 meses y no {{ wbAgotadosN() === 1 ? 'sale' : 'salen' }} en esta lista: sin venta reciente, el sugerido es cero.
              <button type="button" class="pr-zlink" (click)="setAgotados(true)">Verlos</button></p>
          }
          <!-- [PQ.95] Con el filtro puesto, el conteo por etiqueta: DONDE aplica cada regla. Son productos,
               no sucursales; un producto puede tener las dos. -->
          @if (wbFreno()) {
            <p class="pr-agotados" role="status">Sólo los productos con <strong>freno o temporada</strong>:
              @if (wbFrenos(); as fz) {
                <strong>{{ fz.fin_pico | number }}</strong> con fin de pico en alguna sucursal (se pide con la venta normal, no con la del pico) ·
                <strong>{{ fz.temporada | number }}</strong> con su temporada confirmada en Compras › Temporadas (avisa; todavía no cambia el sugerido).
              } @else { el conteo por etiqueta no se pudo medir. }
              <button type="button" class="pr-zlink" (click)="toggleFreno()">Quitar el filtro</button></p>
          }
          <div class="pr-wb-scroll" #wbScroll>
            <p-table [value]="wbRows()" [loading]="loading()"
                     class="p-datatable-sm pr-table pr-wb" tableStyleClass="pr-wb-tbl">
              <ng-template #header>
                <tr>
                  <!-- [RA-UX.10] Columnas en orden de DECISIÓN: lo que se va a pedir y cuánto cuesta pegado al
                       producto (antes eran la 12 y la 14 y en 1366 px quedaban fuera de la pantalla). Las
                       que se esconden en celular llevan .pr-c-m: por CLASE, no por posición — la lista por
                       posición quedó vieja cuando entró «Surt.» y escondía justo Σ Ped. y $ Pedido. -->
                  <th class="pr-prod-h">
                    <!-- [RA-PRO.54] Marca TODOS los productos de la consulta (todas las páginas) que tienen pedido. -->
                    <!-- Sin <label> a propósito: con el título adentro, un clic en "Producto" traería el catálogo entero. -->
                    <span class="pr-sel-all">
                      <input type="checkbox" class="pr-chk" [checked]="selState() === 'all'" [indeterminate]="selState() === 'some'"
                             [disabled]="selAllBusy()" (click)="$event.stopPropagation()" (change)="toggleSelAll($event)"
                             [title]="selState() === 'all' ? 'Quitar todo de la requisición' : 'Agregar a la requisición todos los productos de la consulta que tienen pedido (todas las páginas)'"
                             aria-label="Agregar a la requisición todos los productos con pedido" />
                      @if (selAllBusy()) { <i class="pi pi-spin pi-spinner" aria-hidden="true"></i> }
                      Producto
                    </span>
                  </th>
                  <th class="pr-r" title="Total de lo que se va a pedir, en la unidad de compra de cada producto (la que dice la celda: cj, kg, bto…). Es la suma de las sucursales del desglose y SE MUEVE al editarlas.">Σ Ped.<br/>a pedir</th>
                  <th class="pr-r pr-val" title="Lo que se va a pagar por ese pedido: el costo de caja de CADA sucursal más el IVA y el IEPS de su ficha en Kepler, como arma la OC su total.">$ Pedido con impuestos</th>
                  <!-- [PQ.129] El traspaso, JUNTO a lo que se pide (pedido del PM, 2026-11-17: «la accesibilidad a los
                       traspasos es muy complicada, necesito verlo en la interfaz principal junto a lo que pediré»).
                       Antes no estaba en la lista: había que abrir el producto y pulsar «Traspasos (n)». -->
                  <th class="pr-c-m pr-r" title="Lo que este producto RECIBE por traspaso entre sucursales, en cajas (la suma de las sucursales). Sale del sugerido; se cambia al abrir el producto, junto a «Pedir». No es compra: al armar, cada uno genera una requisición de sucursal.">Traspaso</th>
                  <th class="pr-r" title="Existencia de toda la red, en CAJAS (suma de las sucursales). El desglose por sucursal está al abrir la fila.">Exist.<br/>red</th>
                  <th class="pr-c-m pr-r" title="Mercancía ya pedida que todavía no llega (OC abierta en Kepler). Clic para ver folios, antigüedad y cuándo llega. ⛔ El Pedido NO la descuenta: muchas OC llevan meses abiertas porque en Kepler la orden se captura al RECIBIR, así que restarlas taparía compras que sí hacen falta. Mira esta columna antes de pedir: lo de acá se SUMA a lo que pidas.">En camino</th>
                  <th class="pr-c-m pr-r" title="Unidades del artículo según Kepler (1, 2 o 3): cuánto trae la unidad mayor en la base, y el paquete del medio si existe.">Unidad</th>
                  <th class="pr-c-m pr-r" title="Costo de la caja más IVA e IEPS de la ficha de Kepler.">Costo/Cja<br/>con impuestos</th>
                  <th class="pr-c-m pr-r" title="Índice de Aceleración de Demanda (−2..+2): compara el ritmo reciente (30d vs 31-60d) + estacional año-vs-año. ▲ acelera · ═ estable · ▼ desacelera. Señal informativa; no cambia el sugerido.">Tend.</th>
                  <th class="pr-c-m pr-r" title="Estacionalidad (RA-PRO.41): cuánto vende el horizonte (próximos 30 días) vs los últimos 30, según la historia del SKU/categoría/red. El Pedido YA la incluye. — = mes plano. Si el fin de pico frenó alguna sucursal, lo dice el renglón del producto y, al abrirlo, la sucursal.">Est.</th>
                  <th class="pr-c-m pr-r" title="Cumplimiento del proveedor medido en Kepler (orden de compra vs vale de entrada), ponderado por dinero. El Pedido YA viene dividido por él, topado en +30%. — = no se midió (menos de 25 renglones, o nombre repetido en el catálogo): en ese caso el pedido NO se tocó.">Surt.</th>
                  <th class="pr-c-m pr-r" title="Clase XYZ de red (X estable · Y variable · Z errático) — peor caso entre sucursales">XYZ</th>
                  <th class="pr-c-m pr-r" title="Punto de reorden de red (cajas)">Reorden</th>
                  <th class="pr-c-m pr-r" title="Máximo de red (cajas)">Máx</th>
                  <th class="pr-c-m pr-r pr-muted-h" title="El mismo total, en la unidad BASE de cada artículo (pz, paq, kg…): cajas × unidades por caja.">Σ Base</th>
                  <th class="pr-c-m pr-r">Valor venta<br/>con IVA</th>
                  <th class="pr-c-m pr-r">Valor exist.<br/>con impuestos</th>
                </tr>
              </ng-template>
              <ng-template #body let-r>
                <tr class="pr-wb-row" [class.pr-wb-open]="isOpen(r)" [class.pr-wb-noncom]="esContable(r)" (click)="toggleRow(r)" tabindex="0" (keydown)="onRowKey($event, r)"
                    [attr.aria-expanded]="isOpen(r)" [attr.aria-label]="(isOpen(r) ? 'Cerrar' : 'Abrir') + ' detalle de ' + r.sku">
                  <td><div class="pr-prod"><input type="checkbox" class="pr-chk" [checked]="isSel(r)" [disabled]="!isSel(r) && sumCajas(r) <= 0 && prodTrCajas(r.product_id) <= 0"
                           (click)="$event.stopPropagation()" (change)="toggleSel(r)"
                           [title]="(sumCajas(r) > 0 || prodTrCajas(r.product_id) > 0) ? 'En la requisición en armado (la barra de abajo)' : 'Sin pedido ni traspaso: no hay nada que requerir'"
                           [attr.aria-label]="'Agregar ' + r.sku + ' a la requisición'" /><i class="pi pr-wb-go" [ngClass]="isOpen(r) ? 'pi-angle-down' : 'pi-angle-right'"></i> {{ r.nombre }}</div><div class="pr-prod-meta">@if (esContable(r)) { <span class="pr-noncom" title="Pseudo-producto contable de Kepler (unidad SER): devoluciones, descuentos a factura, tiempo aire. No es mercancia y no se puede pedir; aparece porque el workbook todavia no los excluye en origen.">contable</span> }<span class="pr-sku">{{ r.sku }}</span> <span class="pr-supp">{{ r.supplier_name || '—' }}</span>@if (otroProveedor(r); as op) { <span class="pr-bflag">se le compra a {{ op.name }}</span> }@if (r.fuera_calculo) { <span class="pr-bflag pr-bflag-pend">sin existencia en la red · {{ ultimaVentaTexto(r) }}</span> }@if (abcOf(r.product_id); as a) { <p-tag [value]="a" [severity]="abcSev(a)" class="pr-abc"></p-tag> }@for (t of prodTypes(r.product_id); track t) { <p-tag [value]="typeLabel(t)" [severity]="typeSev(t)" class="pr-abc"></p-tag> }@if (unitRefOf(r.product_id); as u) { <button type="button" class="pr-unit-btn" (click)="openUnit(u); $event.stopPropagation()" title="Ajustar la unidad de venta de este producto"><p-tag [value]="unitLabel(u.unit_source)" [severity]="u.unit_source === 'revisar' ? 'warn' : 'contrast'" class="pr-abc"></p-tag></button> }@if (costoFlag(r); as cf) { <span class="pr-bflag" [ngClass]="cf.cls" [title]="margenTitle(r) + ' ' + margenCompraTitle(r)">{{ cf.txt }}</span> }@if (perdida(r); as pd) { <span class="pr-bflag pr-bflag-warn" [title]="perdidaTitle(r)">perdió {{ dineroCorto(pd.total) }}</span> }@if (pendiente(r); as pq) { <span class="pr-bflag pr-bflag-pend" [ngClass]="pq.documentos > 1 ? 'pr-bflag-bad' : ''" [title]="pendienteTitle(r)">ya requisado {{ pq.cajas | number:'1.0-1' }} {{ etOf(r).mayor }}@if (pq.documentos > 1) { · {{ pq.documentos }} veces }</span> }@if (frenoFila(r); as fz) { <span class="pr-bflag" [ngClass]="fz.cls" [title]="fz.title">{{ fz.txt }}</span> }</div></td>
                  <!-- Los totales son la SUMA VIVA del desglose de abajo: al editar una sucursal
                       se mueven acá. Arrancan en el sugerido del motor, que es lo mismo que
                       publicaba antes la columna por sucursal. -->
                  <!-- [PQ.79] Si NINGUNA sucursal se pudo calcular (peldano en contra en todas), el
                       total no es 0: no se midio. Se pinta el guion con su razon (ADR-056). -->
                  <td class="pr-r pr-strong" [title]="pedidoTitle(r)">
                    @if (pedidoSinCalcular(r)) { <span class="pr-rung" [title]="sinCalcularTitle(r)">— <i class="pi pi-exclamation-triangle" aria-hidden="true"></i></span> } @else {
                    {{ sumCajas(r) | number:'1.0-1' }} <span class="pr-unit">{{ etOf(r).mayor }}</span>@if (r.almacenes_sin_pedido) { <i class="pi pi-exclamation-triangle" aria-hidden="true"></i> }
                    }
                  </td>
                  <td class="pr-r pr-val pr-strong" [class.pr-ped-on]="sumCajas(r) > 0" [title]="sinTasa(r) ? 'Una o más sucursales no tienen tasa de impuestos en la ficha de Kepler: su parte va sin IVA ni IEPS.' : ''">{{ pedidoSinCalcular(r) ? '—' : money(sumValorCI(r)) }}@if (sinTasa(r)) {*}</td>
                  <!-- [PQ.129] Se mueve al editar el desglose. Sin la lista de traspasos se DECLARA: «…» mientras
                       llega y «no medido» si no respondió; nunca un «—» que se lee como «no hay traspaso». -->
                  <td class="pr-c-m pr-r pr-tra-col" [title]="trasFilaTitle(r)">
                    @switch (trasFilaEstado(r)) {
                      @case ('hay') { <span class="pr-tra-in">+{{ prodTrCajas(r.product_id) | number:'1.0-1' }} <span class="pr-unit">{{ etOf(r).mayor }}</span></span> }
                      @case ('cargando') { <span class="pr-muted">…</span> }
                      @case ('sin-medir') { <span class="pr-muted">no medido</span> }
                      @default { <span class="pr-muted">—</span> }
                    }
                  </td>
                  <!-- U.2 — la existencia de red suma SOLO los almacenes con el peldano verificado.
                       Si alguno quedo fuera se declara con el triangulo y el conteo en el tooltip,
                       porque un total mas chico se lee como "hay menos inventario". -->
                  <td class="pr-r pr-muted" [title]="exisRedTitle(r)">
                    @if (sinCalcular(r)) { <span class="pr-rung" [title]="sinCalcularTitle(r)">— <i class="pi pi-exclamation-triangle" aria-hidden="true"></i></span> }
                    @else if (r.almacenes_sin_valuar) {
                      <span class="pr-rung">{{ exisRed(r) | number:'1.0-1' }} <i class="pi pi-exclamation-triangle" aria-hidden="true"></i></span>
                    } @else { {{ exisRed(r) | number:'1.0-1' }} }
                  </td>
                  <td class="pr-c-m pr-r">
                    @if (r.transito_cajas && r.transito_cajas > 0) {
                      <button type="button" class="pr-tran-btn" (click)="openTransit(r); $event.stopPropagation()"
                              [title]="'OC abiertas de ' + r.sku + ' — NO se descuentan del sugerido. Clic para ver los folios.'">
                        <i class="pi pi-truck" aria-hidden="true"></i> {{ r.transito_cajas | number:'1.0-1' }}
                      </button>
                    } @else { <span class="pr-muted">—</span> }
                  </td>
                  <td class="pr-c-m pr-r pr-muted pr-uxc">
                    <!-- [RA-PRO.70] La escalera real del artículo: 1, 2 o 3 unidades, con sus rótulos de Kepler. -->
                    <div [title]="unidadFilaTitle(r)">{{ unidadFilaTxt(r) }}</div>
                    @if (escOf(r); as e) {
                      @if (e.length === 3) {
                        <div class="pr-unit2" [title]="unidadFilaTitle(r)">{{ e[2].factor / e[1].factor }} {{ e[1].abr }} × {{ e[1].factor }}</div>
                      } @else if (e.length === 2) {
                        <div class="pr-unit2" [title]="unidadFilaTitle(r)">por {{ e[1].abr }}</div>
                      } @else {
                        <div class="pr-unit2" [title]="unidadFilaTitle(r)">única</div>
                      }
                    }
                  </td>
                  <td class="pr-c-m pr-r pr-muted">{{ money(cajaCI(r)) }}</td>
                  <td class="pr-c-m pr-r">
                    @if (r.iad != null) {
                      <p-tag [value]="iadLabel(r)" [severity]="iadSev(r)" class="pr-cov-tag" [title]="iadTitle(r)"></p-tag>
                    } @else { <span class="pr-muted" [title]="iadTitle(r)">—</span> }
                  </td>
                  <td class="pr-c-m pr-r">
                    @if (seasonOn(r)) {
                      <p-tag [value]="seasonLabel(r)" [severity]="seasonSev(r)" class="pr-cov-tag" [title]="seasonTitle(r)"></p-tag>
                    } @else { <span class="pr-muted" [title]="seasonVacioTitle(r)">—</span> }
                  </td>
                  <!-- [RA-DYN.U7] El inflado por cumplimiento se VE. Sin este chip el pedido
                       crecia hasta +30% sin que el comprador supiera de donde salio.
                       SIN ACENTOS GRAVES ACA: el template es un template literal de JS. -->
                  <td class="pr-c-m pr-r">
                    @if (fillOn(r)) {
                      <p-tag [value]="fillLabel(r)" [severity]="fillSev(r)" class="pr-cov-tag" [title]="fillTitle(r)"></p-tag>
                    } @else { <span class="pr-muted" [title]="fillTitle(r)">—</span> }
                  </td>
                  <td class="pr-c-m pr-r">@if (r.xyz_class) { <span class="pr-mono">{{ r.xyz_class }}</span> } @else { <span class="pr-muted">—</span> }</td>
                  <td class="pr-c-m pr-r pr-muted">{{ r.reorder_cajas != null ? (r.reorder_cajas | number:'1.0-1') : '—' }}</td>
                  <td class="pr-c-m pr-r pr-muted">{{ r.max_cajas != null ? (r.max_cajas | number:'1.0-1') : '—' }}</td>
                  <td class="pr-c-m pr-r pr-muted-h">{{ sumPiezas(r) | number:'1.0-0' }} <span class="pr-unit">{{ escOf(r)[0].abr }}</span></td>
                  <td class="pr-c-m pr-r pr-muted">{{ money(r.valor_venta) }}</td>
                  <!-- U.2 — el valuado no se dibuja si algún almacén tiene el peldaño sin verificar:
                       un cero o un parcial silencioso se lee como "hay poco inventario", que es otra
                       mentira. Se declara con el conteo de almacenes y el motivo en el tooltip. -->
                  <td class="pr-c-m pr-r pr-muted" [title]="valorExisTitle(r)">
                    @if (r.almacenes_sin_valuar) {
                      <span class="pr-rung">
                        @if (r.valor_exis) { {{ money(r.valor_exis) }} } @else { sin valuar }
                        <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
                      </span>
                    } @else { {{ money(r.valor_exis) }} }
                  </td>
                </tr>
                @if (isOpen(r)) {
                  <tr class="pr-wb-exp" [attr.id]="'pr-exp-' + r.product_id">
                    <td [attr.colspan]="wbColCount">
                      <!-- [RA-NEG.2] El desglose COMPACTO: resumen · acciones · (tabla | negociación) · pie.
                           Cabe sin desplazar desde 1366 × 657 de área útil (medido en la maqueta
                           docs/IMPLEMENTACION/FASES/prototipos/pedido-desglose-compacta.html; SIN validación
                           visual en la app desplegada). Se fija al ancho VISIBLE de la tabla de arriba
                           (--pr-vis-w): si ésta desplaza en horizontal, el panel no queda fuera de la vista. -->
                      <div class="pr-exp-in pr-dx">
                        <div class="pr-dx-top">
                          <span class="pr-dx-res">{{ resumenDesglose(r) }}</span>
                          <span class="pr-bulk-sp"></span>
                          @if (perdida(r); as pd) {
                            <span class="pr-sig pr-sig-warn" [title]="perdidaTitle(r)">venta perdida {{ dineroCorto(pd.total) }} con IVA</span>
                          } @else if (r.signals?.lost?.wincaja?.reportes_sin_verificar) {
                            <span class="pr-sig pr-muted" [title]="perdidaTitle(r)">venta perdida sin verificar</span>
                          }
                          @if (precioDesfasado(r)) {
                            <span class="pr-sig pr-sig-warn" [title]="margenCompraTitle(r)">{{ precioDesfaseTxt(r) }}</span>
                          }
                          <span class="pr-det-uxc" [title]="unidadTitle(r)">{{ equivTxt(r) }}</span>
                        </div>

                        <!-- [RA-NEG.2] QUÉ HACER, en pocas palabras (pedido del PM, 2026-10-22): verbo + qué + la
                             cifra que lo justifica. Ninguna acción se inventa: sin el dato, no aparece. -->
                        @if (accionesDe(r); as acs) {
                          @if (acs.length) {
                            <ul class="pr-acc-grid" aria-label="Qué hacer con este producto">
                              @for (a of acs; track a.clave) {
                                <li class="pr-acc" [class.pr-acc-info]="a.tono === 'info'">
                                  <span class="pr-acc-haz">{{ a.verbo }}</span>
                                  <span class="pr-acc-txt"><b>{{ a.que }}</b> <span class="pr-acc-por">{{ a.por }}</span>
                                    @if (a.boton === 'transito') {
                                      <button type="button" class="pr-zlink" (click)="openTransit(r)">ver órdenes</button>
                                    } @else if (a.boton === 'descontar') {
                                      <button type="button" class="pr-zlink" (click)="descontarTraspaso(r)"
                                              title="Resta de lo que se pide en cada sucursal lo que ya le llega por traspaso. Se puede volver a editar.">descontar</button>
                                    } @else if (a.detalle) {
                                      <button type="button" class="pr-zlink" (click)="abrirDetalle(r.product_id, a.detalle)">ver ›</button>
                                    }
                                  </span>
                                </li>
                              }
                            </ul>
                          }
                        }

                        <div class="pr-dx-body">
                          <div class="pr-dx-izq">
                            @if (tabOf(r.product_id) === 'buy') {
                              @if (!branchBuys(r).length) {
                                <div class="pr-peek-loading">Este producto no tiene existencia ni venta en ninguna sucursal del filtro.</div>
                                <ng-container *ngTemplateOutlet="addBranchTpl; context: { $implicit: r }"></ng-container>
                              } @else {
                                <!-- [PQ.36] La unidad en que se captura, UNA vez por producto y SIEMPRE a la vista.
                                     Antes el selector vivía en «Detalle» (escondido) y el visible —«Caja/Paquete/
                                     Pieza»— era el de TRASPASOS: quien elegía «pieza» ahí y tecleaba 50 en la compra
                                     pedía 50 CAJAS (RQ-2026-01694: 50 cj de TUENI = 400 pz, $36,660, con 10 cj
                                     sugeridas). Elegir aquí cambia todas las sucursales del producto. -->
                                @if (escOf(r).length > 1) {
                                  <div class="pr-ordu" role="group" [attr.aria-label]="'Unidad en que capturas la compra de ' + r.sku">
                                    <span class="pr-ordu-lbl">Capturar en:</span>
                                    @for (u of escMayorAMenor(r); track u.factor) {
                                      <button type="button" class="pr-chip" [class.pr-chip-on]="unidadProducto(r) === u.factor"
                                              [attr.aria-pressed]="unidadProducto(r) === u.factor" (click)="setUnidadProducto(r, u.factor)">{{ u.nombre }}</button>
                                    }
                                    @if (unidadProducto(r) === null) { <span class="pr-ordu-hint">cada sucursal en su unidad (mira la columna «Pedir»)</span> }
                                    <span class="pr-ordu-hint">{{ unidadFilaTxt(r) }} por caja</span>
                                  </div>
                                }
                                <div class="pr-dx-scroll">
                                  <table class="pr-peek-tbl pr-det-tbl pr-det-buy pr-dx-tbl" [class.pr-dx-det]="verDetalle(r.product_id)">
                                    <thead><tr>
                                      <th>Sucursal</th>
                                      <th class="pr-r" title="Venta de los últimos 30 días en esa sucursal ÷ su MÁXIMO (política de reorden), en CAJAS. Clic en la cifra para la venta por mes.">Vende 30 d</th>
                                      <th class="pr-r" title="Existencia de esa sucursal, en CAJAS.">Exist.</th>
                                      <th class="pr-r" title="Cuántos días aguanta HOY lo que hay: existencia ÷ (venta 30 d ÷ 30.4). Es lo que decide: rojo menos de 15, ámbar menos de 30. Ordena la lista.">Hoy dura</th>
                                      <th class="pr-r" title="Lo que LE LLEGA por traspaso a la sucursal (se cambia aquí, en la misma unidad que «Pedir», y dice desde dónde) o lo que MANDA a otras. Entra en «Queda». No es compra: al armar genera una requisición de sucursal. Teclado: ↑ ↓ o Enter pasan al traspaso anterior/siguiente.">Traspaso ✎</th>
                                      <th class="pr-r pr-ped-h" title="Lo que se le va a pedir. Arranca en el sugerido del motor (venta × estación × cobertura − existencia), sólo si la sucursal está en o bajo su punto de reorden; arriba del reorden arranca en 0. NO resta lo que viene en camino ni lo que llega por traspaso: para restarlo, «descontar» arriba. Teclado: ↑ ↓ o Enter mueven al campo anterior/siguiente · ← → restan o suman uno · escribe para reemplazar.">Pedir ✎</th>
                                      @if (verDetalle(r.product_id)) { <th class="pr-r" title="En qué unidad estás capturando ESTE renglón.">Unidad</th> }
                                      <th class="pr-r" title="Cuántos días queda con lo que pidas y el traspaso: (existencia + pedido + lo que llega − lo que manda) ÷ (venta 30 d ÷ 30.4).">Queda</th>
                                      @if (verDetalle(r.product_id)) { <th title="Dónde entrega el proveedor: directo en la sucursal, o consolidado en un CEDIS.">Entrega</th> }
                                      <th class="pr-r pr-val" title="Pedido × costo de caja DE ESA SUCURSAL, más IVA e IEPS de su ficha en Kepler.">Valor con impuestos</th>
                                    </tr></thead>
                                    <tbody>
                                      @for (b of filasDesglose(r); track b.code) {
                                        <tr [class.pr-dx-cero]="!(qtyOf(r, b) > 0)">
                                          <td class="pr-dx-c-suc">
                                            <span class="pr-suc">{{ sucNom(b.code) }}</span>
                                            @for (fl of branchFlags(b); track fl) { <span class="pr-bflag">{{ fl }}</span> }
                                            @for (sf of branchSignalFlags(r, b); track sf.txt) { <span class="pr-bflag" [ngClass]="sf.cls" [title]="sf.title">{{ sf.txt }}</span> }
                                            @if (b.added) {
                                              <span class="pr-bflag pr-bflag-add" title="La agregaste a mano: el sistema no la sugería porque no tiene existencia, venta ni nada en camino.">agregada</span>
                                              <button type="button" class="pr-zlink" (click)="removeBranch(r, b.code)" [attr.aria-label]="'Quitar ' + sucNom(b.code) + ' del desglose'">quitar</button>
                                            }
                                          </td>
                                          <td class="pr-r pr-dx-c-vta">
                                            <button type="button" class="pr-vmx" (click)="openMonthly($event, r, b, mop)" [title]="vtaMaxTitle(b)"
                                                    [attr.aria-label]="'Venta por mes de ' + r.sku + ' en ' + sucNom(b.code)">
                                              {{ b.vta | number:'1.0-1' }} <span class="pr-vmx-sep">/</span> @if (b.mx != null) { {{ b.mx | number:'1.0-1' }} } @else { — }
                                            </button>
                                          </td>
                                          <!-- [PQ.80] Con el peldano en contra NO hay sugerido ni dias (se declaran «—»), pero la
                                               captura queda ABIERTA: el comprador pide a mano. Antes el renglon entero era «—» y un
                                               producto con una entrada mal capturada en UNA sucursal no se podia pedir en ninguna. -->
                                          @if (b.rung) {
                                            <td class="pr-r pr-dx-c-exi"><span class="pr-rung" [title]="bRungTitle(b)">{{ b.nat | number:'1.0-0' }} {{ b.natu }} <i class="pi pi-exclamation-triangle" aria-hidden="true"></i></span></td>
                                            <td class="pr-r pr-muted pr-dx-c-dur">—</td>
                                            <td class="pr-r pr-muted pr-dx-c-tra pr-dx-c-tra-vacia">—</td>
                                          } @else {
                                            <td class="pr-r pr-muted pr-dx-c-exi" [title]="existTitle(b.exis, qtyOf(r, b))">{{ b.exis | number:'1.0-1' }}</td>
                                            <td class="pr-r pr-dx-c-dur">
                                              @if (diasHoyDe(b); as dh) {
                                                <span class="pr-dur" [ngClass]="durCls(dh)" [title]="'Con lo que hay hoy aguanta ' + diasLabel(dh) + '.'">
                                                  {{ diasLabel(dh) }}<span class="pr-dur-bar" aria-hidden="true"><i [style.width.%]="durPct(dh)"></i></span>
                                                </span>
                                              } @else { <span class="pr-muted" title="Sin venta en 30 días: no hay cuánto aguanta que medir.">—</span> }
                                            </td>
                                            <!-- [PQ.129] El traspaso se cambia AQUÍ, en la unidad del renglón (la misma de «Pedir»):
                                                 antes había que cambiar a la tabla «Traspasos (n)» y volver. Con dos orígenes para la
                                                 misma sucursal no hay un solo número que editar: se lee aquí y se cambia en la tabla aparte. -->
                                            <!-- [PQ.129.1] La sucursal de origen va DEBAJO de la cantidad, no a su lado: en la misma
                                                 línea «cj de Morelia Abastos» medía distinto en cada renglón, las cajas quedaban
                                                 desalineadas y la columna (200 px) empujaba «Valor» fuera de la vista a 1440 px. -->
                                            <td class="pr-r pr-dx-c-tra" [class.pr-dx-c-tra-vacia]="!trasDe(r, b.code) && !trasSuc(r, b.code)">
                                              @if (trasDe(r, b.code); as u) {
                                                <span class="pr-step pr-tra-ed">
                                                  <input type="number" min="0" step="1" inputmode="numeric" class="pr-qty-tr pr-qty-sm"
                                                         aria-keyshortcuts="ArrowUp ArrowDown Enter ArrowLeft ArrowRight Alt+ArrowUp Alt+ArrowDown Control+ArrowRight"
                                                         [ngModel]="trasDispOf(r, b, u)" (ngModelChange)="setTrasDispOf(r, b, u, $event)"
                                                         (keydown)="onQtyKey($event)" [title]="trasCeldaTitle(r, b, u)"
                                                         [attr.aria-label]="'Traspaso de ' + r.sku + ' a ' + sucNom(b.code) + ' desde ' + sucNom(u.from_code) + ' en ' + unitLabelBranch(r, b)" />
                                                  <span class="pr-dx-u">{{ unitLabelBranch(r, b) }}</span>
                                                </span>
                                                <span class="pr-tra-de">de {{ sucNom(u.from_code) }}</span>
                                              }
                                              @if (trasSuc(r, b.code); as t) {
                                                @if (t.entra > 0 && !trasDe(r, b.code)) { <span class="pr-tra-in" [title]="'Le llegan ' + (t.entra | number:'1.0-1') + ' cajas por traspaso desde ' + t.de">+{{ t.entra | number:'1.0-1' }} {{ etOf(r).mayor }}</span>@if (t.de) { <span class="pr-tra-de">de {{ t.de }}</span> } }
                                                @if (t.sale > 0) { <span class="pr-tra-out" [title]="'Manda ' + (t.sale | number:'1.0-1') + ' cajas a ' + t.a">manda {{ t.sale | number:'1.0-1' }} {{ etOf(r).mayor }}</span><span class="pr-tra-de">a {{ t.a }}</span> }
                                              } @else if (!trasDe(r, b.code)) { <span class="pr-muted">—</span> }
                                            </td>
                                          }
                                          <td class="pr-r pr-dx-c-ped">
                                              <span class="pr-step">
                                                <button type="button" class="pr-step-b" tabindex="-1" aria-hidden="true"
                                                        (pointerdown)="stepStart(r, b, -1, $event)" (pointerup)="stepStop()" (pointerleave)="stepStop()"
                                                        (pointercancel)="stepStop()" (contextmenu)="$event.preventDefault()">−</button>
                                                <input type="number" min="0" step="1" inputmode="numeric" class="pr-qty pr-qty-sm"
                                                       [attr.aria-keyshortcuts]="trasEditable(r, b) ? 'ArrowUp ArrowDown Enter ArrowLeft ArrowRight Alt+ArrowUp Alt+ArrowDown Control+ArrowLeft' : 'ArrowUp ArrowDown Enter ArrowLeft ArrowRight Alt+ArrowUp Alt+ArrowDown'"
                                                       [ngModel]="dispOf(r, b)" (ngModelChange)="setDispOf(r, b, $event)"
                                                       (keydown)="onQtyKey($event)"
                                                       [attr.aria-label]="'Pedido de ' + r.sku + ' en ' + sucNom(b.code) + ' en ' + unitLabelBranch(r, b)" [title]="qtyTxt(r, b)" />
                                                <button type="button" class="pr-step-b" tabindex="-1" aria-hidden="true"
                                                        (pointerdown)="stepStart(r, b, 1, $event)" (pointerup)="stepStop()" (pointerleave)="stepStop()"
                                                        (pointercancel)="stepStop()" (contextmenu)="$event.preventDefault()">+</button>
                                                @if (!verDetalle(r.product_id)) { <span class="pr-dx-u">{{ unitLabelBranch(r, b) }}</span> }
                                              </span>
                                            </td>
                                            @if (verDetalle(r.product_id)) {
                                              <td class="pr-r pr-dx-c-uni">
                                                @if (escOf(r).length > 1) {
                                                  <div class="pr-uu" role="group" [attr.aria-label]="'Unidad de captura en ' + sucNom(b.code)">
                                                    @for (u of escMayorAMenor(r); track u.factor) {
                                                      <button type="button" class="pr-uu-b" [class.pr-uu-on]="unitOfBranch(r, b) === u.factor"
                                                              [attr.aria-pressed]="unitOfBranch(r, b) === u.factor" (click)="setUnitBranch(r, b, u.factor)"
                                                              [title]="'Capturar en ' + u.nombre.toLowerCase()">{{ u.abr }}</button>
                                                    }
                                                  </div>
                                                } @else { <span class="pr-muted">{{ escOf(r)[0].abr }}</span> }
                                              </td>
                                            }
                                            <td class="pr-r pr-muted pr-dx-c-que" [title]="quedaTitle(r, b)">{{ diasLabel(quedaDias(r, b)) }}</td>
                                            @if (verDetalle(r.product_id)) {
                                              <td class="pr-ent pr-dx-c-ent">
                                                <div class="pr-uu" role="group" [attr.aria-label]="'Entrega de ' + sucNom(b.code)">
                                                  <button type="button" class="pr-uu-b" [class.pr-uu-on]="!isConsolidated(r, b)"
                                                          [attr.aria-pressed]="!isConsolidated(r, b)" (click)="setDirect(r, b)"
                                                          title="El proveedor entrega en esta sucursal">Sucursal</button>
                                                  <button type="button" class="pr-uu-b" [class.pr-uu-on]="isConsolidated(r, b)"
                                                          [attr.aria-pressed]="isConsolidated(r, b)" (click)="setConsolidated(r, b)"
                                                          [disabled]="!cedisFor(b).length"
                                                          title="El proveedor entrega en un CEDIS y de ahí baja por traspaso">Consolidado</button>
                                                </div>
                                                @if (isConsolidated(r, b)) {
                                                  <p-select class="pr-cedis pr-cedis-sel" [options]="cedisOpts(b)"
                                                            optionLabel="label" optionValue="value" appendTo="body"
                                                            [ngModel]="deliverOf(r, b)" (ngModelChange)="setDeliverTo(r, b, $event)"
                                                            [title]="deliverTitle(r, b)"
                                                            [ariaLabel]="'CEDIS donde se entrega lo de ' + sucNom(b.code)"></p-select>
                                                }
                                              </td>
                                            }
                                            <td class="pr-r pr-val pr-dx-c-val" [class.pr-strong]="qtyOf(r, b) > 0">{{ qtyOf(r, b) > 0 ? money(valorCI(r, b)) : '—' }}</td>
                                        </tr>
                                      }
                                    </tbody>
                                    <tfoot><tr>
                                      <!-- [PQ.79] El total suma SOLO las sucursales calculadas: si falta alguna lo
                                           dice con el triangulo, y si no hay ninguna es guion, no 0. -->
                                      <td>Total</td>
                                      <td class="pr-r">@if (sinCalcular(r)) { <span class="pr-rung" [title]="sinCalcularTitle(r)">— <i class="pi pi-exclamation-triangle" aria-hidden="true"></i></span> } @else { {{ totVta(r) | number:'1.0-1' }}@if (r.almacenes_sin_valuar) { <i class="pi pi-exclamation-triangle pr-rung" [title]="sinCalcularTitle(r)" aria-hidden="true"></i> } }</td>
                                      <td class="pr-r">@if (sinCalcular(r)) { <span class="pr-rung" [title]="sinCalcularTitle(r)">— <i class="pi pi-exclamation-triangle" aria-hidden="true"></i></span> } @else { {{ totExis(r) | number:'1.0-1' }}@if (r.almacenes_sin_valuar) { <i class="pi pi-exclamation-triangle pr-rung" [title]="sinCalcularTitle(r)" aria-hidden="true"></i> } }</td>
                                      <td></td>
                                      <td class="pr-r"><span class="pr-tra-in">@if (prodTrCajas(r.product_id) > 0) { +{{ prodTrCajas(r.product_id) | number:'1.0-1' }} {{ etOf(r).mayor }} }</span></td>
                                      <!-- [PQ.36] El total en cajas Y en la unidad base: «50 cj = 400 pz» se lee antes de mandar. -->
                                      <td class="pr-r">@if (pedidoSinCalcular(r)) { — } @else { {{ sumCajas(r) | number:'1.0-1' }} {{ etOf(r).mayor }} }@if ((+r.uxc || 1) > 1 && sumCajas(r) > 0) { <span class="pr-muted"> = {{ piezasDeCajas(sumCajas(r), +r.uxc) | number:'1.0-0' }} {{ unidadBase(r) }}</span> }</td>
                                      @if (verDetalle(r.product_id)) { <td></td> }
                                      <td></td>
                                      @if (verDetalle(r.product_id)) { <td></td> }
                                      <td class="pr-r pr-val">{{ pedidoSinCalcular(r) ? '—' : money(sumValorCI(r)) }}</td>
                                    </tr></tfoot>
                                  </table>
                                </div>
                                <!-- [PQ.129.2] Con dos cajas por renglón, las teclas se dicen: ← → suman y ↑ ↓ / Enter se quedan
                                     en su columna, así que cruzar de Traspaso a Pedir no se adivina (Edgar no lo encontró). -->
                                @if (hayTrasEditable(r)) {
                                  <p class="pr-teclas"><kbd>Ctrl</kbd>+<kbd>→</kbd> / <kbd>Ctrl</kbd>+<kbd>←</kbd> o <kbd>Tab</kbd>: entre Traspaso y Pedir · <kbd>Enter</kbd>: baja en la misma columna · <kbd>←</kbd> <kbd>→</kbd>: resta o suma uno</p>
                                }
                                <ng-container *ngTemplateOutlet="addBranchTpl; context: { $implicit: r }"></ng-container>
                                <!-- ACUSE — sólo cuando algo se consolida: con todo directo repetiría la tabla. -->
                                @if (hayConsolidado(r)) {
                                  <div class="pr-entregas">
                                    <span class="pr-ent-lbl">Se entrega en · con impuestos</span>
                                    @for (e of entregas(r); track e.code) {
                                      <span class="pr-ent-chip" [class.pr-ent-dir]="e.direct">
                                        @if (!e.direct) { <i class="pi pi-building" aria-hidden="true"></i> }
                                        <span class="pr-suc">{{ sucNom(e.code) }}</span>
                                        <b [title]="(e.cajas | number:'1.0-2') + ' cajas en total'">{{ entregaQty(r, e) }}</b> {{ money(e.valor) }}
                                        @if (e.direct) { <em>directo</em> }
                                      </span>
                                    }
                                    @if (sinTasa(r)) {
                                      <span class="pr-ent-warn"><i class="pi pi-info-circle" aria-hidden="true"></i> una parte va sin impuestos: no tiene tasa en Kepler</span>
                                    }
                                    @if (traspasosGenerados(r); as n) {
                                      <span class="pr-ent-warn" title="Consolidar significa que la mercancía llega al CEDIS elegido y de ahí baja a la sucursal. Al armar la requisición se crean los dos documentos: la compra en ese CEDIS y el traspaso.">
                                        <i class="pi pi-info-circle" aria-hidden="true"></i>
                                        al armar se {{ n === 1 ? 'genera 1 traspaso a la sucursal' : 'generan ' + n + ' traspasos a las sucursales' }}
                                      </span>
                                    }
                                  </div>
                                }
                              }
                            } @else {
                              <!-- Traspasos: la tabla editable de siempre, ahora detrás de «Traspasos (n)» del pie. -->
                              @if (!detailReady()) {
                                <div class="pr-peek-loading"><i class="pi pi-spin pi-spinner"></i> Cargando traspasos…</div>
                              } @else if (!trasRows(r.product_id).length) {
                                <div class="pr-peek-loading">Sin traspasos sugeridos para este producto con estos filtros.</div>
                              } @else {
                                <div class="pr-ordu" role="group" aria-label="Unidad de traspaso">
                                  <span class="pr-ordu-lbl">Traspasar en:</span>
                                  <button type="button" class="pr-chip" [class.pr-chip-on]="unitOf(r.product_id)==='caja'" (click)="setUnit(r.product_id, 'caja')">Caja</button>
                                  @if (packOf(r.product_id)?.packs) {
                                    <button type="button" class="pr-chip" [class.pr-chip-on]="unitOf(r.product_id)==='paquete'" (click)="setUnit(r.product_id, 'paquete')">Paquete</button>
                                  }
                                  <button type="button" class="pr-chip" [class.pr-chip-on]="unitOf(r.product_id)==='pieza'" (click)="setUnit(r.product_id, 'pieza')">Pieza</button>
                                  @if (packOf(r.product_id); as pk) {
                                    <span class="pr-ordu-hint">{{ equivTxt(r) }}</span>
                                  }
                                </div>
                                <div class="pr-dx-scroll">
                                  <table class="pr-peek-tbl pr-det-tbl pr-det-tr">
                                    <thead><tr>
                                      <th>Sucursal</th><th>Acción</th>
                                      <th class="pr-r" title="Déficit de la sucursal (cajas)">Señal</th>
                                      <th class="pr-r" title="Existencia de la sucursal, en CAJAS.">Exist.</th>
                                      <th class="pr-r">Cant. ({{ unitLabelShort(r.product_id) }}) ✎</th>
                                      <th class="pr-r" title="Equivalente TOTAL en piezas de lo traspasado (cajas × piezas por caja). No es la unidad de captura — esa es la columna Cant.">= Piezas</th>
                                      <th class="pr-r">Costo con impuestos</th><th class="pr-r">Valor con impuestos</th>
                                    </tr></thead>
                                    <tbody>
                                      @for (u of trasRows(r.product_id); track u.warehouse_code) {
                                        <tr>
                                          <td><span class="pr-suc">{{ sucNom(u.warehouse_code) }}</span></td>
                                          <td class="pr-det-act">
                                            <p-tag [value]="typeLabel(u.type)" [severity]="typeSev(u.type)" class="pr-abc"></p-tag>
                                            @if (u.from_code) { <span class="pr-from">desde {{ sucNom(u.from_code) }}</span> }
                                          </td>
                                          <td class="pr-r"><span class="pr-muted" title="Déficit de la sucursal (cajas)">déf {{ u.deficit | number:'1.0-1' }}</span></td>
                                          <td class="pr-r"><p-tag [value]="(u.on_hand | number:'1.0-1') ?? ''" [severity]="existSevU(u)" class="pr-cov-tag" [title]="existTitleU(u)"></p-tag></td>
                                          <td class="pr-r"><input type="number" min="0" step="any" class="pr-qty pr-qty-sm" (keydown)="onQtyKey($event)" [ngModel]="dispQty(u)" (ngModelChange)="setDispQty(u, $event)" [attr.aria-label]="'Traspaso de ' + r.sku + ' a ' + sucNom(u.warehouse_code) + ' (' + unitLabelShort(r.product_id) + ')'" /></td>
                                          <td class="pr-r pr-muted">{{ piezasDeCajas(u.qty, u.uxc) | number:'1.0-0' }}</td>
                                          <td class="pr-r pr-muted">{{ money(u.unit_cost_ci) }}</td>
                                          <td class="pr-r pr-strong">{{ money(u.qty * u.unit_cost_ci) }}</td>
                                        </tr>
                                      }
                                    </tbody>
                                  </table>
                                </div>
                              }
                            }

                            <!-- [PQ.203] Sólo en las líneas encendidas: quien la entrega no es la línea. -->
                            @if (comprarA.abierta(r) && branchBuys(r).length) {
                              <app-pedido-comprar-a class="pr-ca" [producto]="r.nombre" [idCampo]="'ca-' + r.product_id" [opciones]="opcionesComprarA(r)"
                                [proveedorId]="comprarA.proveedor(r.product_id)?.id ?? null" [capturado]="comprarA.capturado(r.product_id)"
                                [resumen]="resumenComprarA(r)" (elegir)="elegirProveedor(r, $event)" (capturar)="capturarCosto(r, $event)"
                                (reintentar)="comprarA.reintentar()"></app-pedido-comprar-a>
                            }
                            <!-- El pie: lo que casi nunca se toca, una vez y en gris; la acción, al final de la captura. -->
                            <div class="pr-exp-actions pr-dx-pie">
                              @if (tabOf(r.product_id) === 'buy' && branchBuys(r).length) {
                                <label class="pr-dx-ctl">Entrega
                                  <p-select class="pr-dx-sel" [options]="entregaOpts(r)" optionLabel="label" optionValue="value" appendTo="body"
                                            [ngModel]="entregaModo(r)" (ngModelChange)="setEntregaModo(r, $event)"
                                            [ariaLabel]="'Dónde entrega el proveedor ' + r.sku"></p-select>
                                </label>
                                @if (escOf(r).length > 1) {
                                  <label class="pr-dx-ctl">en
                                    <p-select class="pr-dx-sel" [options]="unidadOpts(r)" optionLabel="label" optionValue="value" appendTo="body"
                                              [ngModel]="unidadModo(r)" (ngModelChange)="setUnidadModo(r, $event)"
                                              [ariaLabel]="'Unidad en que se captura ' + r.sku"></p-select>
                                  </label>
                                }
                                <button type="button" class="pr-zlink" [attr.aria-pressed]="verDetalle(r.product_id)" (click)="toggleDetalle(r.product_id)"
                                        title="Muestra la unidad y la entrega de cada sucursal, para elegirlas una por una">{{ verDetalle(r.product_id) ? 'Ocultar por sucursal' : 'Por sucursal' }}</button>
                              }
                              @if (tabOf(r.product_id) === 'buy') {
                                <!-- [PQ.129] La tabla aparte queda SÓLO para lo que no se puede cambiar en la de arriba
                                     (sucursal fuera del desglose, sin calcular o con dos orígenes): todo traspaso se alcanza. -->
                                @if (trasFueraDeTabla(r); as n) {
                                  <button type="button" class="pr-zlink" (click)="setTab(r.product_id, 'tr')"
                                          title="Traspasos de este producto que no se pueden cambiar en la tabla de arriba: la sucursal que lo recibe no está en la tabla (una tuya se lo manda a otra que no elegiste), no se pudo calcular o le llega de dos lugares.">Ver {{ n === 1 ? '1 traspaso más' : n + ' traspasos más' }}</button>
                                }
                              } @else {
                                <button type="button" class="pr-zlink" (click)="setTab(r.product_id, 'buy')">← Volver al pedido</button>
                              }
                              <span class="pr-bulk-sp"></span>
                              <button type="button" class="pr-zlink" (click)="openMonthly($event, r, null, mop)" title="Venta por mes de este producto en toda la red">Venta por mes</button>
                              <p-button type="button" label="XLSX" icon="pi pi-file-excel" styleClass="p-button-sm p-button-text p-button-secondary" (click)="exportScope(undefined, r.product_id)" [disabled]="dl()"></p-button>
                              <p-button type="button" [label]="pdfBusy() ? 'Generando…' : 'PDF'" icon="pi pi-file-pdf" styleClass="p-button-sm p-button-text p-button-secondary"
                                        (click)="printReqPdf(r)" [disabled]="pdfBusy() || sumCajas(r) <= 0"
                                        title="Orden de requisición en PDF (borrador, sin folio): entrega del proveedor, repartición desde el CEDIS y días de inventario por sucursal."></p-button>
                              <!-- [RA-UX.9] Se AGREGA a la requisición en armado y se genera todo junto desde la barra de abajo. -->
                              @if (isSel(r)) {
                                <span class="pr-cart-in" role="status">
                                  <i class="pi pi-check-circle" aria-hidden="true"></i> En la requisición
                                  <button type="button" class="pr-zlink" (click)="quitarDeRequisicion(r.product_id)" [attr.aria-label]="'Quitar ' + r.sku + ' de la requisición'">quitar</button>
                                </span>
                              } @else {
                                <p-button type="button" [label]="'Agregar a la requisición' + (sumValor(r) > 0 ? ' · compra ' + money(sumValorCI(r)) + ' con impuestos' : '') + (prodTr(r.product_id) > 0 ? ' · traspaso ' + money(prodTr(r.product_id)) + ' con impuestos' : '')"
                                          icon="pi pi-plus" styleClass="p-button-sm"
                                          (click)="agregarARequisicion(r)" [disabled]="(sumValor(r) + prodTr(r.product_id)) <= 0"
                                          [title]="(sumValor(r) + prodTr(r.product_id)) > 0 ? 'Suma este producto, con lo que capturaste, a la requisición en armado. Se genera todo junto desde la barra de abajo.' : 'Sin cantidad para pedir ni traspasar: no hay nada que agregar.'"></p-button>
                              }
                            </div>
                          </div>

                          <!-- [RA-NEG.1] Costo y negociación: carga aparte, para no frenar la tabla. -->
                          <div class="pr-dx-der">
                            @switch (negOf(r.product_id)?.estado) {
                              @case ('listo') {
                                <app-pedido-negociacion-panel [d]="negOf(r.product_id)!.d!" [cajas]="sumCajas(r)"
                                  [tipico]="tipicoCorto(r)" [tipicoTitle]="pedidoTipico(r) ? pedidoTipicoTitle(pedidoTipico(r)!) : ''"
                                  [surte]="r.fill_rate != null ? +r.fill_rate : null" [links]="negLinks()" [compraA]="otroProveedor(r)?.name ?? null"
                                  (abrir)="abrirDetalle(r.product_id, $event)"></app-pedido-negociacion-panel>
                              }
                              @case ('error') {
                                <div class="pr-dx-neg-msg" role="alert">No se pudo leer el costo y la negociación.
                                  <button type="button" class="pr-zlink" (click)="cargarNegociacion(r.product_id, true)">Reintentar</button></div>
                              }
                              @default {
                                <div class="pr-dx-neg-msg" aria-busy="true"><i class="pi pi-spin pi-spinner" aria-hidden="true"></i> Leyendo costo, lo pagado y el proveedor…</div>
                              }
                            }
                          </div>
                        </div>
                      </div>
                    </td>
                  </tr>
                }
              </ng-template>
              <ng-template #emptymessage>
                <tr><td [attr.colspan]="wbColCount" class="pr-empty">
                  <i class="pi pi-inbox"></i>
                  @if (search.trim()) {
                    <p>Ningún producto activo coincide con «{{ search.trim() }}» y los filtros puestos.</p>
                    <span>Busca por clave o por nombre; un producto agotado también sale, en cero.</span>
                  } @else {
                    <p>Sin productos con los filtros puestos.</p>
                    <span>Quita algún filtro o busca el producto por clave.</span>
                  }
                </td></tr>
              </ng-template>
            </p-table>
          </div>
          @if (wbTotal() > wbPageSize()) {
            <p-paginator [first]="wbFirst()" [rows]="wbPageSize()" [totalRecords]="wbTotal()"
                         [rowsPerPageOptions]="[20, 50, 100]" (onPageChange)="onWbPage($event)"
                         styleClass="pr-pager"></p-paginator>
          }
          <!-- [RA-UX.7] El pie explicaba cada columna (~130 palabras): eso vive ahora en el "?" del
               encabezado. Queda lo único que cambia una decisión de compra. -->
          <p class="pr-foot">Todo en <strong>cajas</strong>. <strong>El sugerido no descuenta lo que viene en camino</strong>: revisa esa columna antes de pedir, lo que pidas se le suma. Qué significa cada columna, en el <i class="pi pi-question-circle" aria-hidden="true"></i> de arriba.</p>
        }

        @if (wbRows().length || carrito().productos > 0) {
          <div class="pr-bulk" role="region" aria-label="Requisición en armado" [class.pr-bulk-abierta]="compacto() && bulkOpen()">
            @if (compacto() && !bulkOpen()) {
              <!-- [RA-PRO.59] En celular: un renglón. La leyenda completa tapaba ~35% de la pantalla;
                   se abre al tocar el resumen. -->
              <button type="button" class="pr-bulk-mini" (click)="bulkOpen.set(true)" [attr.aria-expanded]="false" title="Ver el detalle">
                @if (carrito().productos > 0) { <i class="pi pi-shopping-cart" aria-hidden="true"></i> <strong>{{ carrito().productos }}</strong> · {{ dineroCorto(carrito().valor) }} }
                @else if (totCajas() > 0) { Página · {{ dineroCorto(totBuy()) }} }
                @else { {{ wbTotal() }} productos }
                <i class="pi pi-chevron-up" aria-hidden="true"></i>
              </button>
            } @else if (carrito().productos > 0) {
              <!-- [RA-UX.9] La barra ES la requisición en armado: qué lleva, de cuántos proveedores y
                   cuánto, con la puerta al detalle. Antes decía «N seleccionados», que no dice para qué. -->
              <button type="button" class="pr-cart-btn" (click)="abrirCarrito()" aria-haspopup="dialog"
                      title="Ver y ajustar lo que va en la requisición, por proveedor">
                <i class="pi pi-shopping-cart" aria-hidden="true"></i>
                <span><strong>{{ carrito().productos }}</strong> producto{{ carrito().productos === 1 ? '' : 's' }}
                  · {{ carrito().proveedores }} proveedor{{ carrito().proveedores === 1 ? '' : 'es' }}
                  · comprar <strong>{{ money(carrito().valor) }}</strong> con impuestos@if (carrito().traspaso > 0) { · traspaso {{ money(carrito().traspaso) }} con impuestos }</span>
                <span class="pr-cart-ver">Ver</span>
              </button>
              <!-- [RA-DYN.U3] El piso del proveedor, donde se decide. Antes el comprador armaba la
                   requisición y se enteraba del mínimo al hablar con el proveedor. -->
              @if (minimosFaltantes().length; as nMin) {
                <span class="pr-min-warn" [title]="minimoDetalle()">
                  <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
                  @if (nMin === 1) { {{ minimoResumen() }} }
                  @else { <strong>{{ nMin }}</strong> proveedores van por debajo de su pedido típico }
                </span>
              }
            } @else if (totCajas() > 0) {
              <span class="pr-bulk-n" title="Suma de los productos de ESTA página, con lo que hayas editado en los desgloses. El KPI «A comprar» de arriba es el total del filtro completo.">En esta página · comprar <strong>{{ money(totBuy()) }}</strong> con impuestos · traspaso <strong>{{ money(totTr()) }}</strong> con impuestos@if (totOver() > 0) { · <span class="pr-gs-over">sobre {{ money(totOver()) }}</span> } · <em>marca los productos que vas a pedir, o la casilla junto a «Producto» para todos</em></span>
            } @else {
              <span class="pr-bulk-n">{{ wbTotal() }} productos en la vista</span>
            }
            <!-- [RA-UX.3] Lo escrito y NO marcado no entra a la requisición ni al PDF. Editar ya marca
                 solo (ver marcarAlEditar), así que esto queda para lo que se desmarcó a mano o lo que
                 volvió de un borrador. Se dice ANTES del clic, no después. -->
            @if (sinMarcar(); as sm) {
              <span class="pr-min-warn" role="status">
                <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
                <strong>{{ sm.total }}</strong> {{ sm.total === 1 ? 'producto con cantidad escrita no está en la requisición' : 'productos con cantidad escrita no están en la requisición' }}: no entran.
                @if (sm.cargados > 0) {
                  <button type="button" class="pr-zlink" (click)="marcarEscritos()">{{ sm.cargados === sm.total ? 'agregarlos' : 'agregar los ' + sm.cargados + ' de esta consulta' }}</button>
                }
              </span>
            }
            @if (compacto() && bulkOpen()) {
              <button type="button" class="pr-bulk-cerrar" (click)="bulkOpen.set(false)" [attr.aria-expanded]="true" aria-label="Cerrar el detalle">
                <i class="pi pi-chevron-down" aria-hidden="true"></i>
              </button>
            }
            <span class="pr-bulk-sp"></span>
            <!-- [PQ.90] ENTREGA Y UNIDAD DEL PEDIDO, UNA VEZ.
                 Medido en prod (60 d): 82% de los lotes entregan en UN solo punto y 59.1% de los
                 proveedores siempre en el mismo. Ponerlo producto por producto no decidía nada en
                 8 de cada 10 casos: era clic. El control por producto sigue ahí para el 18%. -->
            @if (carrito().entran > 0) {
              <!-- [PQ.129.1] Entrega y unidad bajan JUNTAS de renglón: separadas, «en elegir» quedaba solo abajo. -->
              <span class="pr-glob-par">
              <label class="pr-glob">Entrega
                <p-select class="pr-dx-sel" [options]="entregaGlobalOpts()" optionLabel="label" optionValue="value"
                          appendTo="body" [ngModel]="entregaGlobal()" (ngModelChange)="aplicarEntregaGlobal($event)"
                          placeholder="elegir" ariaLabel="Dónde entrega el proveedor, para todo el pedido"></p-select>
              </label>
              <label class="pr-glob">en
                <p-select class="pr-dx-sel" [options]="unidadGlobalOpts" optionLabel="label" optionValue="value"
                          appendTo="body" [ngModel]="unidadGlobal()" (ngModelChange)="aplicarUnidadGlobal($event)"
                          placeholder="elegir" ariaLabel="Unidad en que se captura, para todo el pedido"></p-select>
              </label>
              </span>
              @if (difieren(); as n) {
                <!-- El color NO es el portador: lo dice con palabra y número, y lleva al producto. -->
                <button type="button" class="pr-zlink pr-glob-dif" (click)="verPrimerDiferente()"
                        [title]="n + ' producto(s) tienen una entrega distinta a la del pedido. Clic para ver el primero.'">
                  {{ n }} con entrega propia
                </button>
              }
            }
            <!-- [RA-PRO.59] En celular, textos cortos: con los largos los tres botones no caben en un renglón. -->
            <!-- [RA-UX.2] Había UN botón «XLSX» y exportaba el SUGERIDO del servidor para todo el filtro,
                 sin las cantidades capturadas — que difieren del sugerido en el 80 % de los renglones
                 de compra (medido en prod el 2026-10-21). Con algo marcado exporta lo marcado, con lo
                 escrito; sin nada marcado lo dice: «XLSX sugerido».
                 [RA-UX.4] Y ya no es la primaria: la única acción que escribe es Requisiciones. -->
            <p-button type="button" [label]="xlsxLabel()" icon="pi pi-file-excel" styleClass="p-button-sm p-button-text p-button-secondary" (click)="xlsxGlobal()" [disabled]="dl() || !wbRows().length" [ariaLabel]="xlsxTitle()" [title]="xlsxTitle()"></p-button>
            <p-button type="button" [label]="pdfBusy() ? 'Generando…' : (compacto() ? 'PDF' : 'PDF requisición') + ' (' + selCount() + ')'" icon="pi pi-file-pdf" styleClass="p-button-sm p-button-text p-button-secondary"
                      (click)="printReqGlobalPdf()" [disabled]="pdfBusy() || selCount() === 0"
                      title="La requisición en armado en PDF: una hoja por proveedor, con la O. Compra en blanco por punto de entrega. No guarda nada."></p-button>
            @if (carrito().porCompletar && !saving()) {
              <p-button type="button" [label]="(compacto() ? 'Completar' : 'Completar productos') + ' (' + carrito().porCompletar + ')'" icon="pi pi-pencil" styleClass="p-button-sm" (click)="irAlQueFalta()"
                        title="Falta elegir proveedor o capturar el costo. Al terminar se puede generar la requisición."></p-button>
            } @else {
            <p-button type="button" [label]="saving() ? 'Armando…' : (compacto() ? 'Generar' : 'Generar requisición') + ' (' + carrito().entran + ')'" icon="pi pi-check" styleClass="p-button-sm" (click)="buildReq()" [disabled]="saving() || carrito().entran === 0"
                      title="Revisa y genera la requisición en armado: una por proveedor y punto de entrega, más sus traspasos. Antes de crear nada te muestra el plan."></p-button>
            }
          </div>
        }

        <!-- [RA-UX.9] LA REQUISICIÓN EN ARMADO, completa: por proveedor, con su subtotal y su pedido
             típico, y cada producto con lo que lleva. Cajón y no diálogo: se ve sin perder la lista
             (DESIGN §datos densos 8). -->
        <!-- [RA-NEG.3] El detalle de la negociación, sin salir del pedido. -->
        <app-side-peek [open]="!!negDetalle()" (openChange)="cerrarDetalle($event)" [width]="620"
                       [title]="negDetalleTitulo()" [subtitle]="negDetalleDto() ? negDetalleDto()!.sku + (negDetalleDto()!.proveedor ? ' · ' + negDetalleDto()!.proveedor!.nombre : '') : null">
          @if (negDetalleDto(); as nd) {
            <app-pedido-negociacion-detalle [d]="nd" [vista]="negDetalle()!.vista"></app-pedido-negociacion-detalle>
          }
        </app-side-peek>

        <app-side-peek [open]="carritoAbierto()" (openChange)="cerrarCarrito($event)" [width]="560"
                       title="Requisición en armado" [subtitle]="carritoSub()">
          @if (!carrito().productos) {
            <div class="pr-cart-vacio">
              <i class="pi pi-shopping-cart" aria-hidden="true"></i>
              <p>La requisición está vacía.</p>
              <span>Marca la casilla de cada producto, o la que está junto a «Producto» para agregarlos todos.</span>
            </div>
          } @else {
            <!-- [PQ.203] D57: la orden completa a uno, y abajo se cambia producto por producto. -->
            @for (l of ordenesCompletas(); track l.id) {
              <div class="pr-ca-orden">
                <label [attr.for]="'ca-orden-' + l.id">Comprar todo {{ l.nombre }} ({{ l.productos }}) a</label>
                <p-select class="pr-dx-sel" [inputId]="'ca-orden-' + l.id" [options]="l.opciones" [group]="true" optionLabel="label" optionValue="value"
                          optionGroupLabel="label" optionGroupChildren="items" [filter]="true" filterBy="label" appendTo="body"
                          placeholder="Varios proveedores" emptyFilterMessage="Ningún proveedor con ese nombre"
                          [ngModel]="l.valor" (ngModelChange)="elegirOrdenCompleta(l.id, $event)" [ariaLabel]="'Comprar todo ' + l.nombre + ' a'"></p-select>
              </div>
            }
            @for (g of carrito().grupos; track g.id) {
              <section class="pr-cart-g" [attr.aria-label]="'Proveedor ' + g.nombre">
                <header class="pr-cart-gh">
                  <strong>{{ g.nombre }}</strong>
                  <span class="pr-muted">{{ g.items.length }} producto{{ g.items.length === 1 ? '' : 's' }}@if (unidadComun(g.items); as u) { · {{ g.cajas | number:'1.0-1' }} {{ u }} }@if (g.sinCosto && g.sinCosto < g.items.length) { · {{ g.sinCosto }} sin costo }</span>
                  <span class="pr-bulk-sp"></span>
                  <strong class="pr-cart-m">{{ g.sinCosto === g.items.length ? '—' : money(g.valor) }}</strong>
                </header>
                @if (g.minimo) {
                  <p class="pr-cart-min"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ g.minimo }}</p>
                }
                <ul class="pr-cart-l">
                  @for (it of g.items; track it.r.product_id) {
                    <li class="pr-cart-i" [class.pr-cart-i-off]="!it.entra">
                      <div class="pr-cart-n">
                        <span class="pr-cart-nom">{{ it.r.nombre }}</span>
                        <span class="pr-sku">{{ it.r.sku }}</span>
                        @if (it.sinConfirmar && !editaProveedor(it.r)) { <span class="pr-bflag pr-bflag-pend">costo sin otra entrada que lo confirme</span> }
                        @if (!it.entra) { <span class="pr-bflag" title="Sin cantidad para pedir ni traspasar: no se genera nada de este producto.">sin cantidad — no entra</span> }
                        @if (pendiente(it.r); as pq) { <span class="pr-bflag pr-bflag-pend" [ngClass]="pq.documentos > 1 ? 'pr-bflag-bad' : ''" [title]="pendienteTitle(it.r)">ya requisado {{ pq.cajas | number:'1.0-1' }} {{ etOf(it.r).mayor }}</span> }
                      </div>
                      <div class="pr-cart-d">
                        <span class="pr-muted">{{ it.sucursales }} sucursal{{ it.sucursales === 1 ? '' : 'es' }} · {{ it.cajas | number:'1.0-1' }} {{ etOf(it.r).mayor }}@if (it.costo && !editaProveedor(it.r)) { · {{ it.costo }} por {{ etOf(it.r).mayor }} sin impuestos }@if (it.traspaso > 0) { · traspaso {{ money(it.traspaso) }} }</span>
                        <strong class="pr-cart-m">{{ it.pendiente ? '—' : money(it.valor) }}</strong>
                        @if (it.costo && !editaProveedor(it.r)) {
                          <button type="button" class="pr-zlink" [id]="'cax-' + it.r.product_id" (click)="cambiarProveedor(it.r)" [attr.aria-label]="'Cambiar proveedor de ' + it.r.sku">cambiar</button>
                        }
                        <button type="button" class="pr-zlink" (click)="quitarDeRequisicion(it.r.product_id)" [attr.aria-label]="'Quitar ' + it.r.sku + ' de la requisición'">quitar</button>
                      </div>
                      <!-- Lo completo cabe en su renglón; se abre al «cambiar». -->
                      @if (it.cajas > 0 && comprarA.abierta(it.r) && (!it.costo || editaProveedor(it.r))) {
                        <app-pedido-comprar-a [producto]="it.r.nombre" [idCampo]="'cax-' + it.r.product_id" [opciones]="opcionesComprarA(it.r)"
                          [proveedorId]="comprarA.proveedor(it.r.product_id)?.id ?? null" [capturado]="comprarA.capturado(it.r.product_id)"
                          [resumen]="resumenComprarA(it.r)" (elegir)="elegirProveedor(it.r, $event, true)" (capturar)="capturarCosto(it.r, $event)" (siguiente)="irAlQueFalta(it.r.product_id)"
                          (reintentar)="comprarA.reintentar()"></app-pedido-comprar-a>
                      }
                    </li>
                  }
                </ul>
              </section>
            }
            <div class="pr-cart-foot">
              <button type="button" class="pr-zlink pr-zlink-bad" (click)="pedirVaciar()">Vaciar requisición</button>
              <span class="pr-bulk-sp"></span>
              @if (carrito().porCompletar) {
                <p-button type="button" [label]="'Completar productos (' + carrito().porCompletar + ')'" icon="pi pi-pencil" styleClass="p-button-sm" (click)="irAlQueFalta()"></p-button>
              } @else {
              <p-button type="button" class="pr-cart-generar" [label]="'Generar requisición (' + carrito().entran + ')'" icon="pi pi-check" styleClass="p-button-sm"
                        (click)="generarDesdeCarrito()" [disabled]="saving() || carrito().entran === 0"></p-button>
              }
            </div>
          }
        </app-side-peek>

        <!-- RA-PRO.44 — QUÉ VIENE EN CAMINO: las OCs abiertas del SKU.
             ⚠️ [RA.TR] Este comentario decía "el motor descuenta lo ya pedido" y describía la
             politica 'curva', que dejo de estar vigente el 2026-10-09. Con 'ignorar' el motor NO
             descuenta nada, y este dialogo es la UNICA via por la que el comprador se entera de
             que ademas viene mercancia. -->
        <p-dialog [(visible)]="tranVisible" [modal]="true" [style]="{ width: '46rem' }" [dismissableMask]="true" (onHide)="volverFoco()"
                  [header]="'En camino — ' + (tranProduct()?.nombre || '')">
          @if (tranLoading()) {
            <div class="pr-peek-loading"><i class="pi pi-spin pi-spinner"></i> Consultando órdenes de compra…</div>
          } @else if (tranError()) {
            <app-load-state error="Revisa tu conexión y vuelve a intentarlo."
                            errorTitle="No se pudieron leer las órdenes de compra" (retry)="reintentarTransito()"></app-load-state>
          } @else if (tranRows().length) {
            <p class="pr-uov-hint">
              <strong>{{ tranTotalCajas() | number:'1.0-1' }} cajas</strong> ya pedidas y sin recibir
              ({{ money(tranTotalValor()) }} con impuestos, al costo de hoy).
              La llegada es <strong>estimada</strong>: Kepler no guarda fecha prometida, así que se calcula
              como fecha de la orden + el tiempo de surtido del proveedor@if (tranLead()) { ({{ tranLead() }} d) }.
            </p>
            <!-- [RA.TR] La brecha entre lo que dice el papel y lo que el motor descuenta. Sin esto
                 la pantalla se contradice sola: "vienen 180 cajas" y aun así sugiere pedir.
                 El motivo lo manda el SERVIDOR (aviso_transito), que es quien sabe qué política
                 está vigente: si lo escribiera la pantalla, al cambiar la regla el texto quedaría
                 explicando algo que ya no ocurre. -->
            @if (tranGap() > 0.05) {
              <p class="pr-tran-gap">
                <i class="pi pi-info-circle" aria-hidden="true"></i>
                @if (tranDescuenta() > 0.05) {
                  El pedido descuenta <strong>{{ tranDescuenta() | number:'1.0-1' }} cajas</strong>, no las
                  {{ tranTotalCajas() | number:'1.0-1' }}.
                } @else {
                  El pedido <strong>no descuenta</strong> estas {{ tranTotalCajas() | number:'1.0-1' }} cajas.
                }
                {{ tranAviso() }}
              </p>
            }
            <table class="pr-peek-tbl">
              <thead><tr>
                <th>Folio</th><th>Suc.</th><th>Proveedor</th><th>Fecha OC</th><th>Llega aprox.</th>
                <th class="pr-r">Abierta</th>
                <th class="pr-r">Pedido</th><th class="pr-r">Cajas</th><th class="pr-r" title="Las cajas en camino al costo de caja de hoy, con el IVA y el IEPS de la ficha de Kepler. En Abiertas en Kepler la OC sale con su total del día en que se capturó.">Valor con impuestos</th>
              </tr></thead>
              <tbody>
                @for (o of tranRows(); track o.folio + ':' + o.sucursal) {
                  <tr>
                    <td class="pr-mono">{{ o.folio }}</td>
                    <td class="pr-mono pr-muted">{{ o.sucursal | sucursal }}</td>
                    <td class="pr-supp">{{ o.proveedor || '—' }}</td>
                    <td class="pr-muted">{{ o.fecha_oc | date:'dd/MM/yy' }}</td>
                    <td>
                      <p-tag [value]="(o.llega_aprox | date:'dd/MM/yy') || ''"
                             [severity]="llegaSev(o)" class="pr-cov-tag" [title]="llegaTitle(o)"></p-tag>
                    </td>
                    <td class="pr-r"><span [class]="edadCls(o)" [title]="edadTitle(o)">{{ o.dias_abierta }} d</span></td>
                    <td class="pr-r pr-muted">{{ o.cantidad | number:'1.0-0' }} {{ o.unidad }}</td>
                    <td class="pr-r pr-strong">{{ o.cajas | number:'1.0-1' }}</td>
                    <td class="pr-r pr-val">{{ money(o.valor) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          } @else {
            <div class="pr-peek-loading">Este producto no tiene órdenes de compra abiertas.</div>
          }
        </p-dialog>

        <!-- RA-PRO.28 — override manual de unidad de venta (se abre desde el desglose por sucursal) -->
        <!-- [RQ.8] Lo que el clic va a crear, ANTES de crearlo. El botón decía
             «Requisiciones (50)» contando PRODUCTOS marcados, no documentos: nadie podía saber
             si iban a salir 6 o 117. Medido: promedio 8.2, mediana 6, peor 117. -->
        <p-dialog [(visible)]="planVisible" [modal]="true" [style]="{ width: '40rem' }" [dismissableMask]="!saving()" (onHide)="volverFoco()"
                  header="Revisa lo que se va a generar">
          @if (planResumen(); as p) {
            <div class="pr-plan">
              <p class="pr-plan-tit">Vas a generar <strong>{{ p.total }}</strong> documento{{ p.total === 1 ? '' : 's' }}
                · <strong>{{ p.renglones }}</strong> {{ p.renglones === 1 ? 'renglón' : 'renglones' }}
                @if (p.compras > 0) { · compra <strong>{{ money(p.montoCompra) }}</strong> con impuestos }@if (p.traspasos > 0) { · traspaso <strong>{{ money(p.montoTraspaso) }}</strong> con impuestos }@if (p.sinTasa > 0) { <span class="pr-muted">· {{ p.sinTasa }} renglón(es) sin tasa en Kepler van sin impuestos</span> }</p>
              <table class="pr-plan-tbl">
                <tbody>
                  @if (p.compras > 0) {
                    <tr>
                      <td class="pr-plan-n">{{ p.compras }}</td>
                      <td><strong>COMPRA{{ p.compras === 1 ? '' : 'S' }}</strong> a {{ p.proveedores }} proveedor{{ p.proveedores === 1 ? '' : 'es' }}
                        <div class="pr-plan-sub">entrega en <strong>{{ p.entregas.join(', ') }}</strong></div></td>
                      <td class="pr-plan-m">{{ money(p.montoCompra) }}</td>
                    </tr>
                  }
                  @if (p.traspasos > 0) {
                    <tr>
                      <td class="pr-plan-n">{{ p.traspasos }}</td>
                      <td><strong>TRASPASO{{ p.traspasos === 1 ? '' : 'S' }}</strong>
                        <div class="pr-plan-sub">bajan a <strong>{{ p.destinos.join(', ') }}</strong>@if (p.ligadas > 0) { · {{ p.ligadas }} ligado(s) a su compra }</div>
                        @if (p.unidades) { <div class="pr-plan-sub">renglones: <strong>{{ p.unidades }}</strong></div> }</td>
                      <td class="pr-plan-m">{{ money(p.montoTraspaso) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
              <!-- [RA.TR.2] Lo que YA VIENE de estos mismos productos. No bloquea -- puede ser
                   correcto comprar igual -- pero es el ultimo momento en que se puede saber, y el
                   sugerido NO lo resta: lo de abajo se SUMA a lo de arriba. -->
              @if (p.compras > 0 && p.trCajas > 0.05) {
                <p class="pr-plan-tran">
                  <i class="pi pi-truck" aria-hidden="true"></i>
                  De estos productos <strong>ya vienen {{ p.trCajas | number:'1.0-1' }} cajas</strong>
                  ({{ money(p.trValor) }} con impuestos, al costo de hoy) en OC abiertas, en toda la red.
                  <strong>El sugerido no las descuenta</strong>: esta compra se suma a eso.
                  @if (p.trSinDato > 0) {
                    <span class="pr-plan-tran-nd">{{ p.trSinDato }} producto(s) del lote no están en las filas cargadas: su tránsito no se midió.</span>
                  }
                </p>
              }
              <!-- [RA-PEND.2] Los bloqueantes van ARRIBA del botón y lo apagan: son la razón de
                   que esté apagado, y esconderlos deja un botón muerto sin explicación. -->
              @if (planBloqueos(); as bl) {
                @if (bl.length) {
                  <div class="pr-plan-stop" role="alert">
                    <p><i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
                      <strong>Esto no se puede generar todavía.</strong>
                      El lote entra completo o no entra: un solo documento mal tira los {{ p.total }}.</p>
                    <ul>@for (b of bl; track b) { <li>{{ b }}</li> }</ul>
                  </div>
                }
              }
              <!-- [RA-UX.1b] El servidor frenó el lote por repetido. Va ARRIBA del botón, que es donde
                   se decide; el botón pasa a ser la confirmación. -->
              @if (repetido(); as rep) {
                <div class="pr-plan-stop" role="alert">
                  <p><i class="pi pi-copy" aria-hidden="true"></i> <strong>Esto ya lo generaste.</strong> {{ rep }}</p>
                </div>
              }
              <!-- [PQ.36] La UNIDAD, en el último momento en que se puede ver: un renglón que pide 4 veces
                   o más lo sugerido suele ser una cantidad tecleada en piezas que se guardó en cajas. Se
                   NOMBRA con su equivalencia en piezas; no apaga el botón (RA.TR.2: un aviso que bloquea
                   se aprende a saltar, y comprar más puede ser correcto). -->
              @if (planSospechas(); as sos) {
                @if (sos.length) {
                  <div class="pr-plan-stop" role="alert">
                    <p><i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
                      <strong>{{ sos.length === 1 ? 'Un renglón pide' : sos.length + ' renglones piden' }} 4 veces o más lo sugerido.</strong>
                      ¿Son cajas? Revísalo antes de enviar:</p>
                    <ul>@for (s of sos; track s.key) { <li>{{ s.texto }}</li> }</ul>
                  </div>
                }
              }
              <p class="pr-plan-hint">
                Se crean bajo <strong>un folio de lote</strong> y en una sola operación: o entran todos o no entra ninguno.
                @if (puedeAutorizar) { Se aprueban y salen a Kepler en cuanto confirmes. } @else { Quedan <strong>esperando aprobación</strong> de quien autoriza compras. }
              </p>
              <div class="pr-uov-actions">
                <p-button type="button" label="Cancelar" styleClass="p-button-sm p-button-text" (click)="cancelarPlan()" [disabled]="saving()"></p-button>
                <!-- [PQ.28] Con permiso de autorizar, este clic ES la compra (D1): el botón lo dice con
                     cuánto y cuánto dinero. Sin permiso, dice que va a aprobación. -->
                <p-button type="button" [label]="saving() ? 'Enviando…' : (repetido() ? 'Enviar de todos modos' : (puedeAutorizar ? 'Enviar a Kepler · ' + p.total + ' · ' + (p.compras > 0 ? money(p.montoCompra) + ' con impuestos' : money(p.montoTraspaso) + ' con impuestos') : 'Mandar a aprobación los ' + p.total))" icon="pi pi-check" [styleClass]="repetido() ? 'p-button-sm p-button-danger' : 'p-button-sm'" (click)="confirmarPlan()" [disabled]="saving() || planBloqueos().length > 0"></p-button>
              </div>
            </div>
          }
        </p-dialog>

        <p-dialog [(visible)]="unitVisible" [modal]="true" [style]="{ width: '32rem' }" [dismissableMask]="true" header="Unidad de venta" (onHide)="volverFoco()">
          @if (unitRow(); as u) {
            <div class="pr-uov">
              <p class="pr-uov-prod"><strong>{{ u.nombre }}</strong> <span class="pr-sku">{{ u.sku }}</span></p>
              <p class="pr-uov-hint">
                El motor detectó <strong>{{ unitLabel(u.unit_source) || 'catálogo' }}</strong>@if (u.price_ratio) { · ratio de precio mayoreo/retail <strong>{{ u.price_ratio | number:'1.0-1' }}×</strong> }.
                Ajusta solo si el pedido sale en la unidad equivocada. Deja vacío para volver al automático.
              </p>
              <label class="pr-uov-f">
                <span>Sub-unidades por unidad de stock (SUF)</span>
                <input pInputText type="number" min="0" step="any" inputmode="decimal" [(ngModel)]="ovSuf" placeholder="auto" />
                <small>Para granel: kg por unidad de stock. Bolsa de 250 g → 0.25; cubeta de 20 kg → 20.</small>
              </label>
              <label class="pr-uov-f">
                <span>Unidades de stock por caja de pedido (BF)</span>
                <input pInputText type="number" min="1" step="1" [(ngModel)]="ovBf" placeholder="auto" />
                <small>Cuántas unidades de stock trae una caja de compra, la misma de Kepler.</small>
              </label>
              <div class="pr-uov-actions">
                <p-button type="button" label="Volver a automático" styleClass="p-button-sm p-button-text" (click)="clearUnit()" [disabled]="unitSaving()"></p-button>
                <span class="pr-bulk-sp"></span>
                <p-button type="button" label="Cancelar" styleClass="p-button-sm p-button-text" (click)="unitVisible=false"></p-button>
                <p-button type="button" [label]="unitSaving() ? 'Guardando…' : 'Guardar'" icon="pi pi-check" styleClass="p-button-sm" (click)="saveUnit()" [disabled]="unitSaving()"></p-button>
              </div>
            </div>
          }
        </p-dialog>
      } @else if (mode()==='ciclo') {
        <!--
          [RA-CICLO.1] EL CUÁNDO. La pantalla sabía decir *cuánto* pedir de cada producto y no
          sabía decir *a quién le toca hoy* — que es la primera pregunta del comprador, y la que
          ordena su día. El dato existía: commercial.replenishment_channel se recalcula cada
          noche con la cadencia real y la próxima fecha por almacén×proveedor, y el endpoint
          worklist lo publica desde RA-PRO.8.
          ⛔ Lo que faltaba era una pantalla: su único consumidor (compras-que-toca.component.ts)
          quedó huérfano cuando /compras/que-toca pasó a redirigir acá, y el endpoint acumuló
          CERO llamadas en 90 días. Medido en prod el 2026-10-08: 472 de 737 canales de compra
          activos estaban VENCIDOS, con 23 días de atraso medio y 70 el peor; de ellos cuelgan
          3,598 pares SKU×almacén —787 ya agotados— y $11.77M de venta de 30 días.
          No se recalcula nada acá: se LEE el mismo motor que alimenta el pedido.
        -->
        <app-metric-strip [items]="cicloKpi()" ariaLabel="Resumen del ciclo de reabasto" />
        <div class="dt-scope">
        <div class="pr-filters">
          <app-segmented [options]="viaOpts" [value]="wlVia()" ariaLabel="Canal"
                         (valueChange)="setWlVia($any($event))"></app-segmented>
          <p-iconfield class="pr-search">
            <p-inputicon class="pi pi-search" />
            <input pInputText type="text" [(ngModel)]="wlSearch" (ngModelChange)="buscarLuego()" (keyup.enter)="buscarYa()" placeholder="Proveedor…" aria-label="Buscar proveedor" />
          </p-iconfield>
          <div class="pr-toolbar" role="toolbar" aria-label="Filtros del ciclo">
            <button type="button" class="pr-chip" [attr.aria-pressed]="wlSoloVencidos()" [class.pr-chip-on]="wlSoloVencidos()"
                    (click)="wlSoloVencidos.set(!wlSoloVencidos()); loadWorklist()"
                    title="Sólo los canales cuya fecha de pedido ya pasó">Sólo vencidos</button>
          </div>
          <span class="pr-fsep" aria-hidden="true"></span>
          <!-- [PQ.4] La AGENDA: una fila por proveedor. El comprador piensa en proveedores y el
               ciclo le contestaba en canales (1,049 para 301 proveedores, medido 2026-10-23). -->
          <app-segmented [options]="wlVistaOpts" [value]="wlVista()" ariaLabel="Ver por"
                         (valueChange)="setWlVista($any($event))"></app-segmented>
        </div>
        @if (wlVista() === 'proveedores') {
          @if (agError()) {
            <app-load-state error="Revisa tu conexión y vuelve a intentarlo."
                            errorTitle="No se pudo cargar la agenda de proveedores" (retry)="loadAgenda()"></app-load-state>
          } @else {
            <p-table [value]="agRows()" [loading]="agLoading()"
                     [paginator]="true" [rows]="50" [rowsPerPageOptions]="[50, 100, 200]"
                     size="small" class="pr-table dt-stack" [tableStyle]="cicloTableStyle">
              <ng-template #header>
                <tr>
                  <th style="min-width:14rem">Proveedor</th>
                  <th title="La fecha más urgente entre sus sucursales: última entrega + cadencia.">Toca</th>
                  <th title="Sucursales donde ya pasó la fecha o toca hoy.">Dónde</th>
                  <th class="pr-r" title="Cada cuántos días entrega, promedio de sus sucursales, derivado de sus entregas reales en Kepler. No se captura todavía.">Cadencia</th>
                  <th class="pr-r" title="SKUs de este proveedor, sumando sus sucursales, en o por debajo de su punto de reorden.">Bajo reorden</th>
                  <th class="pr-r pr-val" title="Lo que costaría llenar el ciclo de todas sus sucursales, con el IVA y el IEPS de la ficha de Kepler.">Sugerido con impuestos</th>
                  <th style="width:6rem"></th>
                </tr>
              </ng-template>
              <ng-template #body let-r>
                <tr [class.pr-wl-vencido]="(r.days_to_due ?? 0) < 0">
                  <td class="dt-id" role="cell">
                    <div class="pr-prod">{{ r.supplier_name || '—' }}</div>
                    <div class="pr-sku">{{ r.n_canales }} {{ r.n_canales === 1 ? 'sucursal' : 'sucursales' }}@if (r.lead_time_days != null) { · tarda {{ r.lead_time_days }} d en surtir}</div>
                  </td>
                  <td role="cell" data-label="Toca">
                    <p-tag [value]="atrasoTxt(r)" [severity]="atrasoSev(r)" class="pr-cov-tag" [title]="atrasoTitle(r)"></p-tag>
                    <div class="pr-sku">{{ r.next_due_date ? (r.next_due_date | date:'dd/MM/yy') : 'sin fecha' }}</div>
                  </td>
                  <td role="cell" data-label="Dónde">
                    @if (r.sucursales_tocan?.length) {
                      <span>{{ sucursalesTocan(r) }}</span>
                    } @else {
                      <span class="pr-muted">ninguna todavía · {{ r.n_prox7 }} en 7 d</span>
                    }
                  </td>
                  <td class="pr-r pr-muted dt-num" role="cell" data-label="Cadencia">{{ r.cadence_days != null ? (r.cadence_days | number:'1.0-0') + ' d' : '—' }}</td>
                  <td class="pr-r pr-muted dt-num" role="cell" data-label="Bajo reorden">{{ r.n_below | number:'1.0-0' }} <span class="pr-wl-de">de {{ r.n_skus | number:'1.0-0' }}</span></td>
                  <td class="pr-r pr-val pr-strong dt-num" role="cell" data-label="Sugerido">{{ r.suggested_cost > 0 ? money(r.suggested_cost) : '—' }}</td>
                  <td role="cell">
                    <p-button type="button" label="Armar" icon="pi pi-arrow-right" iconPos="right" styleClass="p-button-sm p-button-text"
                              (click)="irAPedidoProveedor(r)"
                              [title]="'Abrir el Pedido con ' + (r.supplier_name || 'este proveedor') + ' y sus sucursales que tocan ya filtrados'"></p-button>
                  </td>
                </tr>
              </ng-template>
              <ng-template #emptymessage>
                <tr><td colspan="7" class="pr-empty">
                  <i class="pi pi-inbox"></i>
                  <p>{{ wlSoloVencidos() ? 'Ningún proveedor vencido.' : 'Sin proveedores con ciclo.' }}</p>
                </td></tr>
              </ng-template>
            </p-table>
            <p class="pr-foot">Un renglón por <strong>proveedor</strong>, ordenado por la fecha más urgente de sus sucursales. La cadencia es la <strong>derivada</strong> de sus entregas en Kepler (acierta en 1 de 4 canales): capturarla es el siguiente paso de esta fase.</p>
          }
        } @else if (wlError()) {
          <app-load-state error="Revisa tu conexión y vuelve a intentarlo."
                          errorTitle="No se pudo cargar el ciclo de reabasto" (retry)="loadWorklist()"></app-load-state>
        } @else {
          <!-- [PQ.4] Cruce 1: el encabezado cuenta el universo y la lista pide 500. Lo que no entra
               se DICE, no se esconde. -->
          @if (wlTope(); as t) {
            <div class="pr-borrador" role="status">
              <i class="pi pi-info-circle" aria-hidden="true"></i>
              <p>Se muestran <strong>{{ t.mostrados | number }}</strong> de <strong>{{ t.total | number }}</strong> canales: los {{ t.total - t.mostrados | number }} restantes no entran en esta lista.
                <span class="pr-borrador-sub">Afiná el filtro o mirá la agenda por proveedor, que cabe entera.</span></p>
            </div>
          }
          <p-table [value]="wlRows()" [loading]="wlLoading()"
                   [paginator]="true" [rows]="50" [rowsPerPageOptions]="[50, 100, 200]"
                   size="small" class="pr-table dt-stack" [tableStyle]="cicloTableStyle">
            <ng-template #header>
              <tr>
                <th style="min-width:14rem">Proveedor</th>
                <th style="width:9rem">Sucursal</th>
                <th class="pr-r" title="Cada cuántos días entrega este proveedor en esta sucursal, derivado de sus entregas reales en Kepler.">Cadencia</th>
                <th title="La última entrega registrada de este canal.">Última</th>
                <th title="Cuándo toca el próximo pedido: última entrega + cadencia.">Próximo</th>
                <th class="pr-r" title="Días que lleva pasada la fecha. Negativo = todavía no toca.">Atraso</th>
                <th class="pr-r" title="SKUs de este proveedor en esta sucursal que ya están en o por debajo de su punto de reorden.">Bajo reorden</th>
                <th class="pr-r pr-val" title="Lo que costaría llenar el ciclo completo de este canal, con el IVA y el IEPS de la ficha de Kepler.">Sugerido con impuestos</th>
                <th style="width:6rem"></th>
              </tr>
            </ng-template>
            <ng-template #body let-r>
              <tr [class.pr-wl-vencido]="(r.days_to_due ?? 0) < 0">
                <td class="dt-id" role="cell">
                  <div class="pr-prod">{{ r.supplier_name || '—' }}</div>
                  @if (r.via === 'transfer' && r.source_warehouse_code) {
                    <div class="pr-sku">baja desde {{ r.source_warehouse_code | sucursal }}</div>
                  } @else if (r.lead_time_days != null) {
                    <div class="pr-sku">tarda {{ r.lead_time_days }} d en surtir</div>
                  }
                </td>
                <td role="cell" data-label="Sucursal">{{ r.warehouse_code | sucursal }}</td>
                <td class="pr-r pr-muted dt-num" role="cell" data-label="Cadencia">{{ r.cadence_days != null ? (r.cadence_days | number:'1.0-0') + ' d' : '—' }}</td>
                <td class="pr-muted" role="cell" data-label="Última entrega">{{ r.last_delivery_date ? (r.last_delivery_date | date:'dd/MM/yy') : '—' }}</td>
                <td role="cell" data-label="Próximo pedido">{{ r.next_due_date ? (r.next_due_date | date:'dd/MM/yy') : '—' }}</td>
                <td class="pr-r dt-num" role="cell" data-label="Atraso">
                  <p-tag [value]="atrasoTxt(r)" [severity]="atrasoSev(r)" class="pr-cov-tag" [title]="atrasoTitle(r)"></p-tag>
                </td>
                <td class="pr-r pr-muted dt-num" role="cell" data-label="Bajo reorden">{{ r.n_below | number:'1.0-0' }} <span class="pr-wl-de">de {{ r.n_skus | number:'1.0-0' }}</span></td>
                <td class="pr-r pr-val pr-strong dt-num" role="cell" data-label="Sugerido">{{ r.suggested_cost > 0 ? money(r.suggested_cost) : '—' }}</td>
                <td role="cell">
                  <p-button type="button" label="Armar" icon="pi pi-arrow-right" iconPos="right" styleClass="p-button-sm p-button-text"
                            (click)="irAPedido(r)"
                            [title]="'Abrir el Pedido con ' + (r.supplier_name || 'este proveedor') + ' y ' + sucNom(r.warehouse_code) + ' ya filtrados'"></p-button>
                </td>
              </tr>
            </ng-template>
            <ng-template #emptymessage>
              <tr><td colspan="9" class="pr-empty">
                <i class="pi pi-inbox"></i>
                <p>{{ wlSoloVencidos() ? 'Ningún canal vencido.' : 'Sin ciclos de reabasto.' }}</p>
                <span>{{ wlSoloVencidos() ? 'Todos los proveedores están al día con su cadencia.' : 'Un canal aparece cuando tiene cadencia derivada de sus entregas reales y recibió dentro de las últimas dos cadencias.' }}</span>
              </td></tr>
            </ng-template>
          </p-table>
          <p class="pr-foot">Un renglón por <strong>sucursal × proveedor</strong>, ordenado por la fecha que toca. La <strong>cadencia</strong> no se captura: sale de las entregas reales en Kepler. <strong>Sugerido</strong> es lo que costaría llenar ese ciclo completo — la misma fórmula del Pedido, así que el número de acá y el de allá coinciden. <em>«Armar» abre el Pedido con ese proveedor y esa sucursal ya puestos.</em></p>
        }
        </div>
      } @else if (mode()==='sobrante') {
        <!-- [RA.SOB] SOBRANTE: dónde está parado el inventario (tira de tramos) y qué de eso lo
             compramos y nunca salió (tabla). Las dos salen de la MISMA consulta. -->
        <div class="dt-scope">
        <!-- [RA.PM] Dos lentes de la misma pregunta: el inventario de hoy (cuánto lleva parado) y
             la compra (si volvió a salir). Juntas porque separarlas en dos pestañas obligaría a
             acordarse de abrir las dos. -->
        <div class="pr-uu pr-lente" role="group" aria-label="Qué mirar">
          <button type="button" class="pr-uu-b" [class.pr-uu-on]="sobLente()==='existencia'"
                  [attr.aria-pressed]="sobLente()==='existencia'" (click)="setLente('existencia')"
                  title="El inventario de hoy, por cuántos días de cobertura lleva parado">Qué está parado</button>
          <button type="button" class="pr-uu-b" [class.pr-uu-on]="sobLente()==='compra'"
                  [attr.aria-pressed]="sobLente()==='compra'" (click)="setLente('compra')"
                  title="Lo que compramos en los últimos 180 días contra lo que volvió a salir">Qué compramos que no salió</button>
        </div>
        @if (sobLente()==='compra') {
          @if (pmError()) {
            <p class="pr-sob-err"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
              No se pudo leer la autopsia de compra. La cifra NO es cero: no se midió.</p>
          } @else {
            <div class="pr-sobstrip" role="group" aria-label="Veredicto de la compra">
              @for (v of pmVeredictos(); track v.veredicto) {
                <button type="button" class="pr-sob" [class]="pmCls(v)"
                        [class.pr-sob-on]="pmVeredicto() === v.veredicto"
                        [attr.aria-pressed]="pmVeredicto() === v.veredicto"
                        (click)="pickVeredicto(v.veredicto)" [title]="pmTitle(v)">
                  <span class="pr-sob-lab">{{ v.label }}</span>
                  <span class="pr-sob-val">{{ money(v.comprado) }}</span>
                  <span class="pr-sob-sub">{{ v.pares | number }} pares · salió {{ money(v.salido) }}</span>
                </button>
              }
            </div>
            <div class="pr-filters">
              <p-iconfield class="pr-search">
                <p-inputicon class="pi pi-search" />
                <input pInputText type="text" [(ngModel)]="search" (ngModelChange)="buscarLuego()" (keyup.enter)="buscarYa()" placeholder="SKU, producto o proveedor…" aria-label="Buscar" />
              </p-iconfield>
              <span class="pr-count">
                {{ pmTotal() | number }} renglones · comprado {{ money(pmComprado()) }} sin IVA en 180 d
                @if (pmComputedOn()) { <span class="pr-muted">· al {{ pmComputedOn() }}</span> }
                @else { <span class="pr-muted">· frescura sin medir</span> }
              </span>
            </div>
            @if (pmSinResolver() > 0) {
              <p class="pr-deuda pr-deuda-mute">
                <i class="pi pi-question-circle" aria-hidden="true"></i>
                <span><strong>{{ money(pmSinResolver()) }}</strong> de lo comprado no se puede juzgar:
                  el documento de entrada no dice a qué plaza iba la mercancía. Se declara, no se reparte.</span>
              </p>
            }
            <p-table [value]="pmRows()" [loading]="loading()"
                     [paginator]="true" [rows]="50" [rowsPerPageOptions]="[50, 100, 200]"
                     class="p-datatable-sm pr-table dt-stack">
              <ng-template #header>
                <tr><th style="min-width:16rem">Producto</th><th style="width:5rem">Almacén</th>
                  <th class="pr-r pr-val">Comprado<br/>sin IVA</th><th class="pr-r pr-val">Volvió a salir</th>
                  <th class="pr-r" title="Lo que salió entre lo que se compró. Más de 100% no es error: movió más de lo que se le compró en la ventana.">Rotación</th>
                  <th class="pr-r pr-val">En piso hoy</th>
                  <th>Última compra</th><th>Proveedor</th></tr>
              </ng-template>
              <ng-template #body let-r>
                <tr>
                  <td class="dt-id" role="cell"><div class="pr-prod">{{ r.nombre }}</div><div class="pr-sku">{{ r.sku }}</div></td>
                  <td class="pr-mono pr-muted" role="cell" data-label="Almacén">{{ r.warehouse_code | sucursal }}</td>
                  <td class="pr-r pr-val pr-strong dt-num" role="cell" data-label="Comprado">{{ money(r.comprado) }}</td>
                  <td class="pr-r pr-val dt-num" role="cell" data-label="Volvió a salir">{{ money(r.salido) }}</td>
                  <td class="pr-r dt-num" role="cell" data-label="Rotación">
                    <span [class.pr-sob-bad-t]="r.rotacion != null && r.rotacion < 0.5">{{ pmRot(r) }}</span>
                  </td>
                  <td class="pr-r pr-val dt-num" role="cell" data-label="En piso hoy">{{ money(r.valor_hoy) }}</td>
                  <td class="pr-muted" role="cell" data-label="Última compra">
                    {{ r.ultima_compra ? (r.ultima_compra | date:'dd/MM/yy') : '—' }}
                    @if (r.n_recibos > 1) { <span class="pr-muted">· {{ r.n_recibos }} entradas</span> }
                  </td>
                  <td class="pr-supp" role="cell" data-label="Proveedor">{{ r.proveedor || '—' }}</td>
                </tr>
              </ng-template>
              <ng-template #emptymessage>
                <tr><td colspan="8" class="pr-empty"><i class="pi pi-inbox"></i>
                  <p>Nada que mostrar con estos filtros.</p>
                  <span>Acá aparece lo que se compró en los últimos 180 días contra lo que volvió a salir del mismo almacén.</span>
                </td></tr>
              </ng-template>
            </p-table>
          }
        } @else if (sobError()) {
          <p class="pr-sob-err"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
            No se pudo leer el sobrante. La cifra NO es cero: no se midió.</p>
        } @else {
          <!-- La tira. Clic en un mosaico filtra la tabla a ese tramo; el mismo clic lo quita. -->
          <div class="pr-sobstrip" role="group" aria-label="Inventario por cobertura">
            @for (t of sobTramos(); track t.tramo) {
              <button type="button" class="pr-sob" [class]="sobCls(t)"
                      [class.pr-sob-on]="sobTramo() === t.tramo"
                      [attr.aria-pressed]="sobTramo() === t.tramo"
                      (click)="pickTramo(t.tramo)" [title]="sobTramoTitle(t)">
                <span class="pr-sob-lab">{{ t.label }}</span>
                <span class="pr-sob-val">{{ money(t.valor) }}</span>
                <span class="pr-sob-sub">{{ sobPct(t) }}% · {{ t.skus | number }} SKUs</span>
                @if (t.quedado > 0) {
                  <span class="pr-sob-q">{{ t.quedado | number }} se quedaron</span>
                }
              </button>
            }
          </div>
          <div class="pr-filters">
            <p-iconfield class="pr-search">
              <p-inputicon class="pi pi-search" />
              <input pInputText type="text" [(ngModel)]="search" (ngModelChange)="buscarLuego()" (keyup.enter)="buscarYa()" placeholder="SKU o producto…" aria-label="Buscar producto" />
            </p-iconfield>
            <button type="button" class="pr-uu-b" [class.pr-uu-on]="sobSoloQuedado()"
                    [attr.aria-pressed]="sobSoloQuedado()" (click)="toggleSoloQuedado()"
                    title="Sólo lo que compramos y no ha salido nada desde esa compra. Apagado muestra todo el inventario del tramo.">
              Sólo lo que se quedó
            </button>
            <span class="pr-count">
              {{ sobTotal() | number }} renglones · {{ money(sobQuedadoValor()) }} con impuestos, al costo de hoy, sin salida
              <span class="pr-muted">(ventana {{ sobVentana() }} d)</span>
            </span>
          </div>
          <!-- class y NO styleClass: PrimeNG 22 lo retiró de p-table y check:primeng-api lleva el
               contador de la deuda vieja con tolerancia cero para una nueva. El precedente vivo
               es comercial-motor-margen y reparto-surtido.
               SIN ACENTOS GRAVES ACÁ: aunque vengan BALANCEADOS, cada par abre y cierra una
               interpolación del template literal y el HTML de en medio se vuelve TypeScript.
               check:templates los deja pasar (el literal sigue entero); lo caza template-types. -->
          <p-table [value]="sobRows()" [loading]="loading()"
                   [paginator]="true" [rows]="50" [rowsPerPageOptions]="[50, 100, 200]"
                   class="p-datatable-sm pr-table dt-stack">
            <ng-template #header>
              <tr><th style="min-width:16rem">Producto</th><th style="width:5rem">Almacén</th>
                <th class="pr-r">Exist.<br/>cajas</th>
                <th class="pr-r pr-val">Valor con impuestos</th>
                <th class="pr-r" title="Días de cobertura al ritmo de venta de los últimos 30 días. «sin medir» = no hay venta: no es cero.">Cobertura</th>
                <th>Última compra</th><th>Última salida</th><th>Proveedor</th></tr>
            </ng-template>
            <ng-template #body let-r>
              <tr>
                <td class="dt-id" role="cell"><div class="pr-prod">{{ r.nombre }}</div><div class="pr-sku">{{ r.sku }}</div></td>
                <td class="pr-mono pr-muted" role="cell" data-label="Almacén">{{ r.warehouse_code | sucursal }}</td>
                <td class="pr-r pr-muted dt-num" role="cell" data-label="Existencia (cajas)">{{ r.cajas | number:'1.0-1' }}</td>
                <td class="pr-r pr-val pr-strong dt-num" role="cell" data-label="Valor">{{ money(r.valor) }}</td>
                <td class="pr-r dt-num" role="cell" data-label="Cobertura">
                  @if (r.cover_days == null) { <span class="pr-muted">sin medir</span> }
                  @else { <span [class.pr-sob-bad-t]="r.cover_days > 90">{{ sobDias(r) }}</span> }
                </td>
                <td class="pr-muted" role="cell" data-label="Última compra">
                  @if (r.ult_compra) { {{ r.ult_compra | date:'dd/MM/yy' }}
                    <span class="pr-muted">· hace {{ r.dias_desde_compra }} d</span>
                  } @else { sin compra en la ventana }
                </td>
                <td class="pr-muted" role="cell" data-label="Última salida">
                  {{ r.ult_salida ? (r.ult_salida | date:'dd/MM/yy') : 'ninguna' }}
                </td>
                <td class="pr-supp" role="cell" data-label="Proveedor">{{ r.proveedor || '—' }}</td>
              </tr>
            </ng-template>
            <ng-template #emptymessage>
              <tr><td colspan="8" class="pr-empty"><i class="pi pi-inbox"></i>
                <p>Nada que mostrar con estos filtros.</p>
                <span>Con «Sólo lo que se quedó» prendido, acá aparece lo que compramos en los últimos {{ sobVentana() }} días y no ha salido.</span>
              </td></tr>
            </ng-template>
          </p-table>
        }
        </div>
      } @else if (mode()==='muerto') {
        <!-- STOCK MUERTO: productos activos SIN rotación (capital inmovilizado) -->
        <!-- [UIM.2] Apilado por campos: las 7 columnas son campos de UN renglón muerto.
             ⛔ La rejilla de PEDIDO (la otra tabla de esta pantalla, 78rem) NO se apiló: ver
             el motivo en la lista DEUDA de scripts/check-dense-tables.js. -->
        <div class="dt-scope">
        <div class="pr-filters">
          <p-iconfield class="pr-search">
            <p-inputicon class="pi pi-search" />
            <input pInputText type="text" [(ngModel)]="search" (ngModelChange)="buscarLuego()" (keyup.enter)="buscarYa()" placeholder="SKU o producto…" aria-label="Buscar producto" />
          </p-iconfield>
          @if (deadValue() > 0) { <span class="pr-count">{{ money(deadValue()) }} con impuestos inmovilizado</span> }
          <p-button type="button" label="XLSX" icon="pi pi-file-excel" styleClass="p-button-sm p-button-text" (click)="exportDead()" [disabled]="dl() || !deadRows().length"></p-button>
        </div>
        <p-table [value]="deadRows()" [loading]="loading()"
                 [paginator]="true" [rows]="50" [rowsPerPageOptions]="[50, 100, 200]"
                 class="p-datatable-sm pr-table dt-stack" [tableStyle]="deadTableStyle">
          <ng-template #header>
            <tr><th style="min-width:16rem">Producto</th><th style="width:5rem">Almacén</th>
              <th class="pr-r" title="Existencia en CAJAS. La cantidad en la unidad suelta del almacén va en el tooltip de la celda.">Exist.<br/>cajas</th>
              <th class="pr-r">Costo con impuestos</th><th class="pr-r pr-val">Inmovilizado<br/>con impuestos</th><th>Última actividad</th><th>Proveedor</th></tr>
          </ng-template>
          <ng-template #body let-r>
            <tr>
              <td class="dt-id" role="cell"><div class="pr-prod">{{ r.nombre }}</div><div class="pr-sku">{{ r.sku }}</div></td>
              <td class="pr-mono pr-muted" role="cell" data-label="Almacén">{{ r.warehouse_code | sucursal }}</td>
              <td class="pr-r pr-muted dt-num" role="cell" data-label="Existencia (cajas)" [title]="deadUnitsTitle(r)">{{ r.on_hand_cajas | number:'1.0-1' }}</td>
              <td class="pr-r pr-muted dt-num" role="cell" data-label="Costo" [title]="deadCostTitle(r)">{{ money(r.caja_cost) }}@if (deadCostoDebil(r)) {*}</td>
              <td class="pr-r pr-val pr-strong dt-num" role="cell" data-label="Inmovilizado">{{ money(r.dead_value) }}</td>
              <td class="pr-muted" role="cell" data-label="Última actividad">{{ r.last_activity ? (r.last_activity | date:'dd/MM/yy') : 'sin actividad' }}</td>
              <td class="pr-supp" role="cell" data-label="Proveedor">{{ r.supplier_name || '—' }}</td>
            </tr>
          </ng-template>
          <ng-template #emptymessage>
            <tr><td colspan="7" class="pr-empty"><i class="pi pi-inbox"></i><p>Sin stock muerto.</p><span>Ningún producto activo con existencia y sin rotación.</span></td></tr>
          </ng-template>
        </p-table>
        </div>
      } @else {
        <!-- [RA-PRO.63] FLUJO: requisición → OC Kepler → entrada, y productos negados. Componente propio. -->
        <app-compras-flujo />
      }

      <!-- [RA-PRO.64] Agregar al desglose una sucursal que el workbook no manda (sin existencia,
           sin venta y sin nada en camino). Una sola definición para las dos salidas: desglose vacío
           y desglose con renglones. -->
      <ng-template #addBranchTpl let-r>
        @if (addableBranches(r).length) {
          <div class="pr-addb">
            <p-select class="pr-addb-sel" [options]="addableBranches(r)" optionLabel="label" optionValue="value"
                      [ngModel]="pickOf(r.product_id)" (ngModelChange)="addBranch(r, $event)" appendTo="body"
                      [filter]="true" filterBy="label" placeholder="+ Agregar sucursal"
                      [ariaLabel]="'Agregar una sucursal al pedido de ' + r.sku"></p-select>
            <span class="pr-addb-hint">para abrir el producto en una sucursal que hoy no tiene existencia, venta ni pedido en camino</span>
          </div>
        }
      </ng-template>

      <!-- [RA-PRO.65] El globo de "V30d / Máx": la película de 12 meses contra el año anterior. -->
      <p-popover #mop (onHide)="onMonthlyHide()" appendTo="body" ariaLabel="Venta por mes">
        @if (monthly(); as m) {
          <div class="pr-mo">
            <div class="pr-mo-head">
              <strong>Venta por mes</strong>
              <span class="pr-muted">{{ m.title }}</span>
            </div>
            @if (m.loading) {
              <div class="pr-peek-loading"><i class="pi pi-spin pi-spinner"></i> Cargando…</div>
            } @else if (m.error || !m.data) {
              <div class="pr-peek-loading">No se pudo leer la venta por mes. Vuelve a intentar.</div>
            } @else if (!m.data.months.length) {
              <div class="pr-peek-loading">Sin venta registrada en los últimos 24 meses.</div>
            } @else {
              <div class="pr-mo-bars" role="img" [attr.aria-label]="'Venta por mes, 13 meses, de ' + m.title">
                @for (bar of monthlyBars(); track bar.mes) {
                  <div class="pr-mo-col" [class.pr-mo-now]="bar.actual"
                       [title]="bar.label + ': ' + money(bar.venta) + (bar.cajas != null ? ' · ' + (bar.cajas | number:'1.0-1') + ' cj' : ' · cajas sin medir') + (bar.parcial ? ' (parcial)' : '') + ' — año anterior ' + money(bar.ly) + (bar.lyCajas != null ? ' · ' + (bar.lyCajas | number:'1.0-1') + ' cj' : '') + (bar.actual ? ' — mes en curso' : '')">
                    <div class="pr-mo-track">
                      <span class="pr-mo-ly" [style.height.%]="barPct(bar.ly)"></span>
                      <span class="pr-mo-cy" [style.height.%]="barPct(bar.venta)"></span>
                    </div>
                    <span class="pr-mo-cj">@if (bar.cajas != null) { {{ bar.cajas | number:'1.0-0' }}@if (bar.parcial) {*} } @else { ? }</span>
                    <span class="pr-mo-lbl">{{ bar.label }}</span>
                  </div>
                }
              </div>
              <div class="pr-mo-leg">
                <span><i class="pr-mo-sw pr-mo-sw-cy"></i>este año</span>
                <span><i class="pr-mo-sw pr-mo-sw-ly"></i>año anterior</span>
                <span class="pr-muted">barra = venta en $ con IVA · número = cajas</span>
              </div>
              @if (m.data.window; as w) {
                <dl class="pr-mo-kv">
                  <dt title="La venta REAL de los últimos 30 días naturales, sumada día por día, de TODOS los canales. No es el mismo número que la columna V30d de la tabla: ésa es la demanda del motor, que mide una ventana propia por sucursal (anclada a su última venta) y reconstruye las piezas por precio en vez de contarlas. Son dos medidas distintas a propósito; por eso se muestran las dos.">Últimos 30 días (venta real)</dt>
                  <dd>{{ w.v30_cajas | number:'1.0-1' }} cj@if (w.v30_parcial) {*}</dd>
                  @if (m.vta != null) {
                    <dt title="Lo que muestra la columna V30d: la demanda diaria que calcula el motor, por 30. Difiere de la venta real de arriba por tres cosas, todas a propósito: mide una ventana de 30 días propia de cada sucursal (anclada a su última venta, no al calendario), reconstruye las piezas dividiendo el importe por el precio unitario, y aplica el freno de fin de pico. Hasta el 2026-10-15 difería además por un canal entero (telemarketing) que el motor no contaba: eso ya se corrigió.">V30d de la tabla (demanda × 30)</dt>
                    <dd>{{ m.vta | number:'1.0-1' }} cj</dd>
                  }
                  <dt>Próximos 30 días, año anterior</dt>
                  <dd>@if (w.ly_next30_cajas != null) { {{ w.ly_next30_cajas | number:'1.0-1' }} cj } @else { <span class="pr-muted">{{ lyMotivo(w.ly_motivo) }}</span> }</dd>
                  <dt title="Regla del sistema anterior: 60% de lo vendido en los últimos 30 días + 40% de lo que se vendió los próximos 30 días del año pasado. Es una referencia: el pedido sugerido lo calcula el motor con su estacionalidad.">Prorrateo 60/40 (sistema anterior)</dt>
                  <dd>@if (w.prorrateo_60_40 != null) { <strong>{{ w.prorrateo_60_40 | number:'1.0-1' }} cj</strong> } @else { — }</dd>
                  @if (m.data.warehouse) {
                    <dt>Máximo de la sucursal</dt>
                    <dd>@if (m.mx != null) { {{ m.mx | number:'1.0-1' }} cj } @else { <span class="pr-muted">sin política de reorden</span> }</dd>
                  }
                </dl>
              }
              @if (hasPartialMonths()) {
                <p class="pr-mo-note">* parte de la venta de ese mes no trae la unidad medida (Wincaja): las cajas salen cortas; la barra en $ sí está completa.</p>
              }
            }
          </div>
        }
      </p-popover>
    </div>
  `,
  styles: [`
    :host { display: block; padding-bottom: 3.5rem; }
    app-metric-strip { display: block; margin-bottom: 0; }   /* [PQ.74] el aire lo pone el gap de .pr-page */
    .surf-page-head { display: flex; align-items: flex-start; gap: 1rem; }
    /* (2026-09-14) .pr-mode se retira: el selector de vista pasó a app-segmented. */
    .pr-tab { font-size: var(--fs-sm); padding: .3rem .7rem; border: 0; background: transparent; color: var(--text-muted); border-radius: var(--r-sm, 8px); cursor: pointer; }
    .pr-tab-on { background: var(--overlay-selected, var(--hover-bg)); color: var(--text-main); font-weight: 600; }
    .pr-filters { display: flex; gap: .5rem; align-items: center; flex-wrap: wrap; margin-bottom: 0; }
    /* [PQ.74] Entre bloques, 8 px y no 16 + el margen de cada uno: con 768 px de alto, el primer
       producto quedaba en y=850 (debajo de la barra fija). La mitad de lo ganado era aire. */
    .pr-page { gap: .5rem; }
    .pr-page > .surf-page-head { padding-bottom: .5rem; }
    :host ::ng-deep .pr-sel-wide { min-width: 17rem; }
    :host ::ng-deep .pr-sel { min-width: 13rem; }
    :host ::ng-deep .pr-search input { min-width: 12rem; }
    .pr-count { margin-left: auto; font-size: var(--fs-sm); color: var(--text-muted); }
    /* [RA.PM] El selector de lente de la pestana Sobrante. SIN ACENTOS GRAVES ACA. */
    .pr-lente { margin: 0 0 .6rem; }
    /* [RA.CAP] Lo que ya le debemos al proveedor elegido. Un renglon, no una tarjeta: es contexto
       para la decision de compra, no la pantalla de Finanzas. SIN ACENTOS GRAVES ACA. */
    .pr-deuda {
      display: flex; align-items: center; flex-wrap: wrap; gap: .4rem;
      font-size: var(--fs-sm); color: var(--text-main);
      padding: .45rem .7rem; margin: 0 0 .5rem;
      border: 1px solid var(--border-color); border-left: 2px solid var(--border-color);
      border-radius: var(--r-sm, 8px);
    }
    .pr-deuda i { color: var(--text-muted); }
    .pr-deuda-bad { border-left-color: var(--bad-fg); }
    .pr-deuda-bad i { color: var(--bad-fg); }
    .pr-deuda-v { color: var(--bad-fg); }
    .pr-deuda-mute { opacity: .85; }
    /* [RA.SOB] La tira de tramos de cobertura. Mosaicos, no una tabla: son seis cifras que se
       comparan de un vistazo y cada una es un filtro. SIN ACENTOS GRAVES EN ESTE COMENTARIO. */
    .pr-sobstrip { display: flex; flex-wrap: wrap; gap: .5rem; margin: 0 0 .75rem; }
    .pr-sob {
      flex: 1 1 10rem; min-width: 9rem; text-align: left; cursor: pointer;
      display: flex; flex-direction: column; gap: .1rem;
      padding: .5rem .65rem; border: 1px solid var(--border-color);
      border-left: 3px solid var(--border-color); border-radius: var(--r-sm, 8px);
      background: var(--surface-card); color: var(--text-main);
      transition: border-color var(--dur-micro, 120ms) var(--ease-standard);
    }
    .pr-sob:hover { border-color: var(--text-muted); }
    .pr-sob-on { border-color: var(--action); border-left-color: var(--action); }
    .pr-sob-lab { font-size: var(--fs-xs); color: var(--text-muted); }
    .pr-sob-val { font-size: var(--fs-md); font-weight: 600; font-variant-numeric: tabular-nums; }
    .pr-sob-sub { font-size: var(--fs-xs); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .pr-sob-q { font-size: var(--fs-xs); color: var(--warn-soft-fg); font-variant-numeric: tabular-nums; }
    .pr-sob-ok { border-left-color: var(--ok-fg); }
    .pr-sob-warn { border-left-color: var(--warn-fg); }
    .pr-sob-bad { border-left-color: var(--bad-fg); }
    /* Neutro a proposito: "no vende" no es bueno ni malo, es que la vara no aplica ahi. */
    .pr-sob-mute { border-left-color: var(--border-color); opacity: .78; }
    .pr-sob-bad-t { color: var(--bad-fg); }
    .pr-sob-err {
      display: flex; align-items: flex-start; gap: .4rem; font-size: var(--fs-sm);
      color: var(--text-main); padding: .6rem .75rem; margin: 0 0 .75rem;
      border: 1px solid var(--border-color); border-left: 2px solid var(--bad-fg);
      border-radius: var(--r-sm, 8px);
    }
    .pr-sob-err i { color: var(--bad-fg); margin-top: .12rem; }
    .pr-cov { display: inline-flex; align-items: center; gap: .4rem; font-size: var(--fs-sm); color: var(--text-muted); }
    .pr-cov-nota { font-size: var(--fs-xs); color: var(--text-muted); max-width: 34ch; line-height: 1.25; }
    :host ::ng-deep .pr-cov-in { width: 4.5rem; text-align: right; font-variant-numeric: tabular-nums; }
    .pr-chips { display: inline-flex; gap: .25rem; }
    .pr-presets { display: inline-flex; gap: .25rem; }
    .pr-chip { font-size: var(--fs-xs); padding: .2rem .5rem; border: 1px solid var(--border-color); background: transparent; color: var(--text-muted);
      border-radius: var(--r-sm, 8px); cursor: pointer; font-variant-numeric: tabular-nums; }
    .pr-chip:hover { background: var(--overlay-hover, var(--hover-bg)); color: var(--text-main); }
    .pr-chip-on { border-color: var(--action); color: var(--action); font-weight: 600; }
    .pr-table { font-size: var(--fs-body); }
    .pr-r { text-align: right; font-variant-numeric: tabular-nums; }
    .pr-muted, .pr-muted-h { color: var(--text-muted); }
    .pr-prod { line-height: 1.2; }
    /* [RA-PRO.54] Casillas de selección: nativas (accesibles y con estado indeterminado gratis), teñidas con la acción. */
    .pr-chk { width: 1rem; height: 1rem; margin: 0 .45rem 0 0; vertical-align: -2px; accent-color: var(--action); cursor: pointer; }
    .pr-chk:disabled { cursor: not-allowed; opacity: .35; }
    .pr-chk:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; }
    .pr-sel-all { display: inline-flex; align-items: center; gap: .15rem; cursor: pointer; font: inherit; }
    /* [PQ.74] Con varias pastillas, el proveedor se partía en seis renglones (17083): ahora las
       pastillas bajan de línea y el nombre no se parte. */
    .pr-prod-meta { display: flex; align-items: center; gap: .4rem; margin-top: .1rem; flex-wrap: wrap; }
    .pr-sku { font-family: var(--font-mono, ui-monospace, monospace); font-size: var(--fs-micro); color: var(--text-faint); }
    .pr-unit-btn { border: 0; background: transparent; padding: 0; cursor: pointer; }
    /* RA-PRO.44 — "En camino": chip accionable que abre las OCs abiertas del SKU. */
    .pr-tran-btn { display: inline-flex; align-items: center; gap: .25rem; font: inherit; font-size: var(--fs-sm);
      padding: .1rem .4rem; border: 1px solid var(--border-color); border-radius: var(--r-sm, 8px);
      background: transparent; color: var(--info-fg, var(--text-main)); cursor: pointer;
      font-variant-numeric: tabular-nums; }
    .pr-tran-btn:hover { background: var(--overlay-hover, var(--hover-bg)); border-color: var(--action); color: var(--action); }
    .pr-tran-btn:focus-visible { outline: none; border-color: var(--action); box-shadow: 0 0 0 2px var(--action-ring); }
    .pr-tran-btn i { font-size: var(--fs-micro); }
    /* RA-PRO.45 — por qué el pedido no descuenta todo lo que dice el papel. */
    .pr-tran-gap { display: flex; gap: .4rem; align-items: flex-start; font-size: var(--fs-sm); line-height: 1.45;
      margin: 0 0 1rem; padding: .5rem .65rem; border: 1px solid var(--border-color);
      border-left: 2px solid var(--warn-fg); border-radius: var(--r-sm, 8px);
      background: var(--surface-2, transparent); color: var(--text-muted); }
    .pr-tran-gap i { color: var(--warn-fg); margin-top: .12rem; }
    /* U.2 — el hueco del valuado, declarado. Mismo lenguaje visual que .pr-tran-gap (hairline +
       filete ámbar): es una advertencia de dato, no un error de la pantalla. */
    .pr-rung-banner { display: flex; gap: .5rem; align-items: flex-start; font-size: var(--fs-sm);
      line-height: 1.5; margin: 0; padding: 0 .25rem;
      /* [PQ.74] Sin caja: la cifra ya está en «Valor existencia»; esto la explica, en una línea. */
      border: 0; background: transparent;
      color: var(--text-muted); }
    .pr-rung-banner i { color: var(--warn-fg); margin-top: .18rem; flex: none; }
    .pr-rung-banner p { margin: 0; max-width: 78ch; }
    .pr-rung-banner strong { color: var(--text-main); font-weight: 600; }
    /* La celda que no se puede convertir a cajas: muestra la cantidad SUELTA con su rótulo. */
    .pr-rung { display: inline-flex; align-items: baseline; gap: .25rem;
      font-family: var(--font-mono, ui-monospace); font-variant-numeric: tabular-nums;
      color: var(--warn-soft-fg); cursor: help; }
    .pr-rung i { font-size: var(--fs-micro); }
    .pr-edad { font-variant-numeric: tabular-nums; color: var(--text-muted); }
    .pr-edad-warn { color: var(--warn-soft-fg); font-weight: 600; }
    .pr-edad-bad { color: var(--bad-fg); font-weight: 600; }
    .pr-uov-prod { margin: 0 0 .5rem; }
    .pr-uov-hint { font-size: var(--fs-sm); color: var(--text-muted); margin: 0 0 1rem; line-height: 1.4; }
    .pr-uov-f { display: block; margin-bottom: .9rem; }
    .pr-uov-f > span { display: block; font-size: var(--fs-sm); font-weight: 600; margin-bottom: .25rem; }
    .pr-uov-f input { width: 100%; }
    .pr-uov-f small { display: block; font-size: var(--fs-micro); color: var(--text-muted); margin-top: .2rem; }
    .pr-uov-actions { display: flex; align-items: center; gap: .4rem; margin-top: .5rem; }
    /* [RQ.8] El plan: el número grande a la izquierda es lo que se lee primero. */
    .pr-plan-tit { margin: 0 0 .75rem; font-size: var(--fs-body); }
    .pr-plan-tbl { width: 100%; border-collapse: collapse; }
    .pr-plan-tbl td { padding: .5rem .4rem; border-top: 1px solid var(--surface-border); vertical-align: top; }
    .pr-plan-n { width: 3rem; text-align: right; font-size: var(--fs-h3); font-weight: 700; font-variant-numeric: tabular-nums; }
    .pr-plan-m { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .pr-plan-sub { color: var(--text-muted); font-size: var(--fs-xs); margin-top: .15rem; }
    .pr-plan-hint { margin: .75rem 0 0; color: var(--text-muted); font-size: var(--fs-xs); }
    :host ::ng-deep .pr-abc { font-size: var(--fs-nano); padding: .02rem .3rem; line-height: 1.3; }
    /* [PQ.3.24] Fuera el encabezado de grupo por sucursal (.pr-grp*), '.pr-seg' y el botón de columnas
       (.pr-colbtn*): ninguna plantilla ni prueba los usa, y con ellos el CSS pasaba el tope de 34 kB. */
    .pr-exp-bar { display: flex; align-items: center; gap: .4rem; margin-bottom: .5rem; }
    .pr-exp-hint { font-size: var(--fs-xs); color: var(--text-muted); }
    .pr-gs { font-variant-numeric: tabular-nums; }
    .pr-gs-buy { color: var(--action); } .pr-gs-tr { color: var(--text-main); } .pr-gs-over { color: var(--warn-soft-fg, var(--text-muted)); }
    .pr-link { color: var(--action); cursor: pointer; text-decoration: underline; }
    .pr-supp { color: var(--text-muted); font-size: var(--fs-sm); white-space: nowrap; }
    .pr-mono { font-family: var(--font-mono, ui-monospace, monospace); font-size: var(--fs-sm); }
    .pr-strong { font-weight: 700; }
    .pr-sug { background: var(--overlay-selected, transparent); }
    .pr-val { color: var(--text-main); }
    .pr-over-val { color: var(--warn-soft-fg, var(--text-muted)); }
    .pr-row-over td { color: var(--text-muted); }
    /* input de cantidad — estilo propio (ya no depende de pInputText; ver primeng#12522). */
    .pr-qty, .pr-qty-tr { width: 4.5rem; text-align: right; font-variant-numeric: tabular-nums; padding: .2rem .35rem;
      border: 1px solid var(--border-color); border-radius: var(--r-sm, 8px); background: var(--card-bg);
      color: var(--text-main); font-size: var(--fs-body); font-family: inherit; }
    /* [PQ.129.1] Foco con outline sólido (3:1 o más), no el halo --action-ring (1.56:1): en una
       columna de cajas que se recorre con Enter, la que tiene el foco se tiene que ver sin buscarla. */
    .pr-qty:focus-visible, .pr-qty-tr:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; border-color: var(--action); }
    /* [PQ.129.2] Las teclas de la captura, en gris y chico: se lee una vez. En táctil no hay teclado. */
    .pr-teclas { margin: .35rem 0 0; color: var(--text-faint); font-size: var(--fs-micro); line-height: 1.6; }
    .pr-teclas kbd { font-family: var(--font-mono, ui-monospace, monospace); font-size: inherit; padding: 0 .3rem;
      border: 1px solid var(--border-color); border-radius: 4px; background: var(--card-bg); color: var(--text-muted); }
    @media (hover: none) and (pointer: coarse) { .pr-teclas { display: none; } }
    /* El spinner nativo se retira para TODA la suite desde libs/ui-web/src/number-input.css
       (D.5), así que la regla que vivía acá se fue con él. Las flechas del TECLADO siguen siendo
       del input, no del spinner — y en esta pantalla onQtyKey las reasigna a moverse entre
       campos, con Alt+flecha para incrementar. */
    :host ::ng-deep .pr-cov-tag { font-variant-numeric: tabular-nums; }
    /* RA-CICLO.1 — el renglon vencido se marca con un filo a la izquierda, no con fondo rojo:
       con 472 de 737 vencidos un fondo pinta media tabla y deja de distinguir. El color NO es
       la unica senal: la columna Atraso lleva su etiqueta con texto. */
    .pr-wl-vencido td:first-child { box-shadow: inset 3px 0 0 var(--danger-fg, var(--action)); }
    .pr-wl-de { color: var(--text-faint); font-size: var(--fs-xs); }
    .pr-empty { text-align: center; color: var(--text-muted); padding: 2rem 1rem; }
    .pr-empty i { font-size: 1.6rem /* glifo, no texto: la escala --fs-* es de TIPO y su tope util acá es 1.25rem */; display: block; margin-bottom: .5rem; color: var(--text-faint); }
    .pr-empty p { margin: 0 0 .25rem; font-weight: 600; color: var(--text-main); }
    .pr-empty span { font-size: var(--fs-sm); }
    .pr-foot { font-size: var(--fs-xs); color: var(--text-muted); margin-top: .5rem; }
    .pr-agotados { font-size: var(--fs-sm); color: var(--text-main); margin: 0; }
    .pr-fresh { display: flex; align-items: center; margin: .25rem 0 0; }
    /* Separador entre el selector de VALOR (cobertura) y los toggles booleanos: el ojo necesita
       ver que son dos grupos distintos, no siete botones iguales en fila. */
    .pr-fsep { width: 1px; align-self: stretch; margin: .15rem .35rem; background: var(--border-color); }
    .pr-toolbar { display: inline-flex; align-items: center; gap: .3rem; flex-wrap: wrap; }
    /* Limpiar filtros: acción secundaria → ghost NEUTRO, nunca --action. Sólo existe cuando hay
       algo que limpiar; un botón permanentemente deshabilitado es ruido, no información. */
    .pr-clear { display: inline-flex; align-items: center; gap: .3rem; font-size: var(--fs-xs);
      padding: .25rem .55rem; border-radius: var(--r-pill, 999px); cursor: pointer;
      background: transparent; border: 1px dashed var(--border-color); color: var(--text-muted);
      transition: color var(--dur-micro, 120ms) var(--ease-standard), border-color var(--dur-micro, 120ms) var(--ease-standard); }
    .pr-clear:hover { color: var(--text-main); border-color: var(--text-faint); border-style: solid; }
    .pr-clear:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; }
    .pr-clear i { font-size: var(--fs-nano); }
    .pr-clear-n { font-family: var(--font-mono); font-variant-numeric: tabular-nums; font-weight: 600; color: var(--text-main); }
    /* Pseudo-producto contable (unidad SER). Chip neutro — NO semántico: no es un error ni un
       riesgo, es "esto no se pide". El renglón se atenúa para que el ojo lo salte. */
    .pr-noncom { display: inline-flex; align-items: center; font-size: var(--fs-nano); font-weight: 600;
      text-transform: uppercase; letter-spacing: .05em; color: var(--text-faint);
      border: 1px solid var(--border-color); border-radius: var(--r-sm); padding: 0 .3rem; margin-right: .3rem; }
    :host ::ng-deep .pr-wb tr.pr-wb-noncom > td { opacity: .62; }
    :host ::ng-deep .pr-wb tr.pr-wb-noncom:hover > td { opacity: 1; }
    /* [PQ.129.1] flex-wrap: lo que no cabe baja de renglón. Sin esto la barra exprimía los botones a
       tres renglones de texto a 1440 px y, a 390 px, «Generar requisición» quedaba fuera de la pantalla
       (la regla de celular vive en un @container que hoy no tiene contenedor: ver [MT.6]). */
    .pr-bulk { position: sticky; bottom: 0; z-index: 4; display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; margin-top: .75rem; padding: .6rem .9rem;
      background: var(--card-bg); border: 1px solid var(--border-color); border-radius: var(--r-md, 12px); box-shadow: var(--shadow-sm, 0 1px 3px rgba(0,0,0,.08)); }
    .pr-bulk-n { font-size: var(--fs-body); color: var(--text-main); font-variant-numeric: tabular-nums; }
    /* [RA-DYN.U3] El piso del proveedor. Avisa, no bloquea: juntar la canasta puede ser
       legitimo, y tambien lo es mandar menos y negociarlo. La decision es del comprador. */
    .pr-min-warn { display: inline-flex; align-items: center; gap: .375rem; font-size: var(--fs-sm);
      color: var(--warn-soft-fg, var(--text-muted)); font-variant-numeric: tabular-nums; white-space: nowrap; }
    .pr-min-warn i { font-size: var(--fs-xs); }
    .pr-bulk-sp { flex: 1; }
    /* RA-PRO.32 — vista Excel (workbook) */
    .pr-wb-scroll { overflow-x: auto; }
    :host ::ng-deep .pr-wb { font-size: var(--fs-sm); }
    /* [DESIGN §datos densos 10] Header de columna = --fs-micro, --fw-medium, muted, uppercase con
       tracking. Faltaba: el th heredaba --fs-sm en caja normal, así que esta tabla y el desglose de
       adentro —que sí lo cumplía— se veían de dos sistemas distintos EN LA MISMA PANTALLA. */
    :host ::ng-deep .pr-wb thead th { font-size: var(--fs-micro); font-weight: var(--fw-medium);
      color: var(--text-muted); text-transform: uppercase; letter-spacing: .04em; line-height: 1.3; }
    /* ⭐ EL HEADER SE ALINEA CON SU COLUMNA. PrimeNG pone 'text-align: start' en el th con más
       especificidad que nuestra '.pr-r' (0,1,0), así que las columnas numéricas tenían el dato a la
       derecha y su título a la izquierda: el ojo no podía emparejarlos y la tabla se leía
       descuadrada. Vale para las DOS tablas — la principal y la del desglose, que además se comía
       la alineación con su propia '.pr-peek-tbl th { text-align: left }'.
       Regla: una columna numérica alinea a la derecha su celda Y su cabecera. Sin excepción. */
    :host ::ng-deep .pr-wb thead th.pr-r { text-align: right; }
    .pr-peek-tbl th.pr-r { text-align: right; }
    /* Jerga descubrible. Había 22 definiciones de columna escondidas en 'title=' SIN ninguna señal
       de que existieran: había que pasar el mouse a ciegas por "Tend.", "Est." o "XYZ" para
       enterarse. Un subrayado punteado (convención de <abbr>, ley de Jakob) las delata sin ocupar
       espacio. Fuente canónica de las definiciones = el diccionario de '<app-context-help>', que es
       el camino de quien está en touch y no tiene hover.
       ⚠️ Pendiente §T: el tooltip sigue siendo el NATIVO del navegador, que se posiciona en el
       cursor y llega a tapar las columnas de la derecha. Migrarlo a Popover API + anchor
       positioning necesita verificación visual, que esta sesión no puede hacer. Declarado. */
    /* La regla vive en styles.css como utilidad compartida ('.surf-def' + 'th[title]' de tabla):
       nació acá el 2026-09-14 y se subió el mismo día, cuando la segunda pantalla la necesitó.
       Sólo queda lo que styles.css no alcanza: la tabla de PrimeNG, que está fuera del alcance
       de una hoja global por la encapsulación del componente. */
    :host ::ng-deep .pr-wb thead th[title] {
      text-decoration: underline dotted 1px var(--text-faint); text-underline-offset: 3px; cursor: help;
    }
    /* (2026-09-14) Acá vivían '.pr-grp-h' (cabecera de grupo, centrada) y '.pr-sub-h'. Ninguna de
       las dos aparece en el markup de este componente — CSS muerto de una versión con cabeceras
       agrupadas que ya no existe. Se retiran: una regla centrada que nadie aplica es justo lo que
       hace dudar de dónde sale un desalineo cuando se audita. */
    :host ::ng-deep .pr-wb th.pr-ped-h { color: var(--action); }
    .pr-ped { font-variant-numeric: tabular-nums; }
    /* [PQ.73] Antes en --action: el color de acción en cada fila no decía nada y gastaba el que marca el botón. */
    .pr-ped-on { color: var(--text-main); font-weight: 600; }
    .pr-uxc { line-height: 1.15; }
    .pr-unit { font-size: var(--fs-nano); color: var(--text-faint); }
    .pr-unit2 { font-size: var(--fs-nano); color: var(--info-fg, var(--text-muted)); }
    :host ::ng-deep .pr-wb .pr-wb-row { cursor: pointer; }
    :host ::ng-deep .pr-wb .pr-wb-row:hover td { background: var(--overlay-hover, var(--hover-bg)); }
    :host ::ng-deep .pr-wb .pr-wb-open td { background: var(--overlay-selected, var(--hover-bg)); }
    :host ::ng-deep .pr-wb .pr-wb-open td:first-child { box-shadow: inset 3px 0 0 var(--action); }
    .pr-wb-go { font-size: var(--fs-micro); color: var(--text-faint); margin-right: .1rem; }
    /* Producto congelado al scrollear horizontal (columna 1 sticky, patrón existencia-crítica) */
    /* [PQ.129.1] Sólo la fila del producto: «tbody td:first-child» alcanzaba también la celda del
       desglose abierto (y la primera de sus tablas), que con z-index 2 tapaba la barra de abajo. */
    :host ::ng-deep .pr-wb .p-datatable-thead > tr:first-child > th:first-child,
    :host ::ng-deep .pr-wb tbody tr.pr-wb-row > td:first-child { position: sticky; left: 0; z-index: 2; background: var(--card-bg); }
    :host ::ng-deep .pr-wb .p-datatable-thead > tr:first-child > th:first-child { z-index: 3; }
    :host ::ng-deep .pr-wb .pr-wb-row:hover td:first-child { background: var(--overlay-hover, var(--hover-bg)); }
    :host ::ng-deep .pr-wb .pr-wb-open td:first-child { background: var(--overlay-selected, var(--hover-bg)); }
    /* RA-PRO.32.1 — fila expandida (acordeón): desglose por sucursal accionable inline */
    :host ::ng-deep .pr-wb .pr-wb-exp > td { padding: 0; background: var(--card-bg); border-bottom: 2px solid var(--border-color); }
    .pr-exp-in { padding: .85rem 1rem 1rem 1.75rem; border-left: 3px solid var(--action); }
    .pr-exp-actions { display: flex; align-items: center; gap: .5rem; margin-top: .6rem; padding-top: .6rem; border-top: 1px solid var(--border-color); }
    /* ── [RA-NEG.2] EL DESGLOSE COMPACTO: resumen · acciones · (tabla | negociación) · pie ──────────
       Fijo al ancho VISIBLE de la tabla de arriba (--pr-vis-w, lo mide un ResizeObserver): si esa tabla
       desplaza en horizontal, el panel no queda fuera de la vista. Es contenedor de sus propias
       consultas (pr-dx): con poco ancho la negociación baja debajo de la tabla. */
    .pr-dx { position: sticky; left: 0; box-sizing: border-box; width: var(--pr-vis-w, auto); max-width: var(--pr-vis-w, none);
      padding: .6rem .9rem .7rem 1rem; container: pr-dx / inline-size; }
    .pr-dx-top { display: flex; flex-wrap: wrap; align-items: baseline; gap: .25rem .75rem; margin-bottom: .45rem; }
    .pr-dx-res { font-size: var(--fs-sm); color: var(--text-muted); }
    .pr-acc-grid { list-style: none; margin: 0 0 .55rem; padding: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .35rem; }
    .pr-acc { display: grid; grid-template-columns: 5.5rem minmax(0, 1fr); gap: .5rem; align-items: baseline; padding: .3rem .6rem;
      border: 1px solid var(--border-color); border-left: 3px solid var(--warn-fg); border-radius: var(--r-sm, 8px);
      background: var(--surface-ground); font-size: var(--fs-sm); line-height: 1.35;
      /* [PQ.95] En celular la celda de la tabla trae nowrap y la tarjeta lo heredaba: el texto se cortaba a
         la derecha en TODAS las tarjetas (prueba visual del 2026-11-26). Mismo arreglo que .pr-tra-de. */
      white-space: normal; }
    .pr-acc.pr-acc-info { border-left-color: var(--info-fg); }
    .pr-acc-haz { font-size: var(--fs-micro); font-weight: 700; text-transform: uppercase; letter-spacing: .06em; color: var(--warn-soft-fg); }
    .pr-acc-info .pr-acc-haz { color: var(--info-fg); }
    .pr-acc-txt { min-width: 0; color: var(--text-main); }
    .pr-acc-txt b { font-weight: 600; }
    .pr-acc-por { color: var(--text-muted); }
    .pr-dx-body { display: grid; grid-template-columns: minmax(0, 1fr) 27rem; gap: 1rem; align-items: start; }
    .pr-dx-izq { min-width: 0; }
    .pr-dx-scroll { overflow-x: auto; }
    .pr-dx-tbl { width: 100%; }
    .pr-dx-tbl td { padding-top: .2rem; padding-bottom: .2rem; }
    .pr-dx-tbl tfoot td { font-weight: 600; border-bottom: 0; padding-top: .45rem; font-variant-numeric: tabular-nums; }
    .pr-dx-tbl tr.pr-dx-cero td { color: var(--text-faint); }
    .pr-dur { display: inline-flex; align-items: center; gap: .4rem; font-variant-numeric: tabular-nums; }
    .pr-dur-bar { width: 2.5rem; height: 5px; border-radius: 3px; background: var(--border-color); position: relative; overflow: hidden; }
    .pr-dur-bar i { position: absolute; inset: 0 auto 0 0; border-radius: 3px; background: currentColor; }
    .pr-dur-bad { color: var(--bad-fg); } .pr-dur-warn { color: var(--warn-soft-fg); } .pr-dur-ok { color: var(--text-muted); }
    .pr-tra-in { color: var(--info-fg); }
    .pr-tra-out { color: var(--text-faint); font-size: var(--fs-xs); display: block; }
    /* [PQ.129.1] De dónde viene (o a dónde va) el traspaso, en su propio renglón bajo la cantidad. */
    .pr-tra-de { display: block; margin-top: .2rem; color: var(--text-faint); font-size: var(--fs-micro); line-height: 1.25; white-space: normal; }
    .pr-dx-u { color: var(--text-faint); font-size: var(--fs-xs); margin-left: .2rem; }
    .pr-dx-pie { flex-wrap: wrap; gap: .4rem .75rem; }
    .pr-dx-ctl { display: inline-flex; align-items: center; gap: .35rem; font-size: var(--fs-sm); color: var(--text-muted); }
    /* [PQ.90] La entrega y la unidad DEL PEDIDO, en la barra de la requisicion en armado.
       Mismo peso visual que el control por producto a proposito: no compite con "Generar", que
       sigue siendo la unica primaria de la pantalla (DESIGN, Von Restorff). */
    .pr-glob-par { display: inline-flex; align-items: center; gap: .5rem; flex-wrap: wrap; max-width: 100%; }
    .pr-glob { display: inline-flex; align-items: center; gap: .35rem; font-size: var(--fs-sm); color: var(--text-muted); }
    .pr-glob-dif { color: var(--warn-soft-fg); }
    :host ::ng-deep .pr-dx-sel { min-width: 9rem; }
    .pr-dx-neg-msg { padding: .75rem; border: 1px dashed var(--border-color); border-radius: var(--r-sm, 8px); color: var(--text-muted); font-size: var(--fs-sm); }
    @container pr-dx (max-width: 62rem) {
      .pr-dx-body { grid-template-columns: minmax(0, 1fr); }
      .pr-acc-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    @container pr-dx (max-width: 40rem) { .pr-acc-grid { grid-template-columns: minmax(0, 1fr); } }
    .pr-exp-sum { font-size: var(--fs-sm); color: var(--text-muted); font-variant-numeric: tabular-nums; display: inline-flex; gap: .35rem; flex-wrap: wrap; }
    .pr-qty-sm { width: 4rem; padding: .15rem .3rem; font-size: var(--fs-sm); }
    /* [RA-PRO.57] − / + del pedido: sólo con puntero grueso (dedo). En escritorio no se pintan y la
       columna queda como estaba; ahí ← → hacen el mismo paso. 44px = piso táctil. */
    .pr-step { display: inline-flex; align-items: center; gap: .25rem; }
    .pr-step-b { display: none; }
    @media (pointer: coarse) {
      .pr-step-b { display: inline-flex; align-items: center; justify-content: center;
        min-width: 44px; min-height: 44px; border: 1px solid var(--border); border-radius: var(--r-sm, 8px);
        background: var(--card-bg); color: var(--text); font-size: 1.25rem; line-height: 1; cursor: pointer;
        touch-action: manipulation; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
      .pr-step-b:active { background: var(--action); border-color: var(--action); color: var(--action-fg, #fff); }
    }
    .pr-det-tbl td { vertical-align: middle; }
    /* El desglose NO se estira. Vive dentro de un td que abarca las 15 columnas de la tabla de
       arriba (~82rem), y con width:100% sus 8 columnas cortas quedaban repartidas en todo ese
       ancho, con huecos enormes entre dato y dato. Con width:auto la tabla mide lo que mide su
       contenido y queda pegada a la izquierda, que es lo que se pidió. Las cifras siguen
       alineadas a la derecha DENTRO de su columna: es lo que deja comparar una sobre otra. */
    .pr-det-tbl { width: auto; }
    .pr-det-tbl th, .pr-det-tbl td { white-space: nowrap; }
    .pr-det-tbl th:first-child, .pr-det-tbl td:first-child { padding-right: 1.2rem; }
    /* RA-PRO.47 — encabezado y cejitas del desglose por sucursal */
    .pr-det-head { display: flex; align-items: baseline; gap: .5rem; flex-wrap: wrap; margin-bottom: .5rem; }
    .pr-det-sku { font-size: var(--fs-xs); color: var(--text-muted); }
    .pr-det-name { font-size: var(--fs-body); color: var(--text-main); letter-spacing: -.01em; }
    .pr-det-uxc { font-size: var(--fs-micro); color: var(--text-faint); font-variant-numeric: tabular-nums; margin-left: auto; }
    .pr-det-tabs { display: inline-flex; gap: .15rem; border: 1px solid var(--border-color); border-radius: var(--r-md, 12px); padding: .15rem; margin-bottom: .6rem; }
    .pr-det-tabs .pr-tab { display: inline-flex; align-items: center; gap: .35rem; }
    .pr-tab-n { font-family: var(--font-mono, ui-monospace, monospace); font-size: var(--fs-nano); padding: 0 .3rem; border-radius: var(--r-pill, 999px);
      background: var(--overlay-hover, var(--hover-bg)); color: var(--text-muted); }
    .pr-tab-on .pr-tab-n { background: var(--action); color: var(--action-fg, #fff); }
    /* selector de unidad de captura POR RENGLÓN (cajas / piezas) */
    .pr-uu { display: inline-flex; border: 1px solid var(--border-color); border-radius: var(--r-sm, 8px); overflow: hidden; }
    .pr-uu-b { font-family: var(--font-mono, ui-monospace, monospace); font-size: var(--fs-micro); line-height: 1; padding: .25rem .4rem; border: 0;
      background: transparent; color: var(--text-muted); cursor: pointer; }
    .pr-uu-b + .pr-uu-b { border-left: 1px solid var(--border-color); }
    .pr-uu-b:hover { background: var(--overlay-hover, var(--hover-bg)); color: var(--text-main); }
    .pr-uu-on { background: var(--action); color: var(--action-fg, #fff); font-weight: 700; }
    .pr-uu-on:hover { background: var(--action); color: var(--action-fg, #fff); }
    .pr-uu-b:focus-visible { outline: 2px solid var(--action); outline-offset: -2px; }
    .pr-uu-b:disabled { opacity: .4; cursor: not-allowed; }
    /* RA-PRO.48 — encabezado de ZONA dentro del desglose */
    .pr-zrow > td { background: var(--overlay-hover, var(--hover-bg)); padding: .3rem .5rem !important; border-top: 1px solid var(--border-color); }
    .pr-zname { font-size: var(--fs-micro); font-weight: 700; text-transform: uppercase; letter-spacing: .06em; color: var(--text-main); }
    .pr-zhub { font-size: var(--fs-micro); color: var(--text-muted); margin-left: .5rem; }
    .pr-zlink { font-size: var(--fs-micro); border: 0; background: transparent; color: var(--action); cursor: pointer; padding: .1rem .3rem; border-radius: var(--r-sm, 8px); }
    /* [PQ.14] Lo recién generado, a la vista hasta que se cierre. */
    .pr-ultimo-lote { display: flex; align-items: center; gap: .6rem; margin: 0 0 .6rem; padding: .45rem .7rem; border: 1px solid var(--ok-border); border-radius: var(--r-md); background: var(--ok-soft-bg); font-size: var(--fs-sm); }
    .pr-ultimo-lote > span { flex: 1 1 auto; }
    .pr-ultimo-lote .pi-check-circle { color: var(--ok-fg); }
    /* [RA-PRO.64] Leyendas de lo que le falta a la sucursal: texto chico neutro, no alarma. */
    .pr-bflag { display: inline-block; margin-left: .3rem; font-size: var(--fs-nano); color: var(--text-muted);
      border: 1px solid var(--border-color); border-radius: var(--r-pill, 999px); padding: 0 .4rem; vertical-align: middle; white-space: nowrap; }
    .pr-bflag-add { color: var(--action); border-color: var(--action-ring, var(--border-color)); }
    .pr-addb { display: flex; align-items: center; gap: .5rem; flex-wrap: wrap; margin-top: .5rem; }
    .pr-addb-hint { font-size: var(--fs-micro); color: var(--text-faint); }
    .pr-supp-min { font-size: var(--fs-micro); color: var(--text-muted); border: 1px solid var(--border-color);
      border-radius: var(--r-pill, 999px); padding: 0 .45rem; white-space: nowrap; }
    .pr-supp-min i { font-size: var(--fs-micro); margin-right: .15rem; }
    /* [RA-PRO.67] Margen y venta perdida en la cabecera del desglose. */
    .pr-sig { font-size: var(--fs-micro); color: var(--text-main); border: 1px solid var(--border-color);
      border-radius: var(--r-pill, 999px); padding: 0 .45rem; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .pr-sig-bad { color: var(--bad-fg); border-color: var(--bad-border); }
    .pr-sig-warn { color: var(--warn-soft-fg); border-color: var(--warn-border); }
    .pr-bflag-bad { color: var(--bad-fg); border-color: var(--bad-border); }
    .pr-bflag-warn { color: var(--warn-soft-fg); border-color: var(--warn-border); }
    /* RA-PEND.1 — "ya requisado" es un AVISO, no un problema: un documento pendiente es el curso
       normal. Queda en el gris de la insignia base y sube a .pr-bflag-bad recien cuando son DOS o
       mas, que ahi si es lo mismo pedido dos veces. */
    .pr-bflag-pend { color: var(--text-main); border-color: var(--border-color); }
    /* RA-BORR.2 — el aviso de pedido recuperado. Informativo, no alarma: el tono de la superficie
       con un filo de acento, nunca el rojo de un problema. */
    .pr-borrador { display: flex; align-items: center; gap: .6rem; margin: .5rem 0 0;
      padding: .5rem .75rem; border: 1px solid var(--border-color); border-left: 3px solid var(--action);
      border-radius: var(--r-sm, 8px); background: var(--surface-soft, transparent); font-size: var(--fs-sm); }
    .pr-borrador p { margin: 0; flex: 1; color: var(--text-main); }
    .pr-borrador i { color: var(--action); }
    .pr-borrador-sub { display: block; color: var(--text-muted); font-size: var(--fs-xs); }
    /* [PQ.5] El aviso del ciclo: mismo molde que el borrador; con vencidos, el filete avisa. */
    /* [PQ.74] El aviso del ciclo en UNA línea, sin caja ni rojo; su definición de «canal» va en la misma línea. */
    .pr-ciclo { margin: 0; padding: 0 .25rem; border: 0; background: transparent; flex-wrap: wrap; }
    /* [PQ.3.24] En el celular los dos enlaces se comían la mitad del ancho y el aviso quedaba en 9 renglones angostos
       (prueba visual 2026-11-25): el texto toma el ancho y los enlaces bajan cuando no caben. */
    .pr-ciclo p { flex: 1 1 16rem; min-width: 0; }
    .pr-ciclo .pr-borrador-sub { display: inline; margin-left: .35rem; }
    .pr-ciclo i { color: var(--text-muted); }
    /* RA-PEND.2 — lo que impide generar, arriba del boton apagado. */
    .pr-plan-stop { margin: .6rem 0 0; padding: .55rem .7rem; border: 1px solid var(--bad-border);
      border-radius: var(--r-sm, 8px); background: var(--bad-bg, transparent); color: var(--bad-fg); font-size: var(--fs-sm); }
    .pr-plan-stop p { margin: 0 0 .3rem; }
    .pr-plan-stop i { margin-right: .35rem; }
    .pr-plan-stop ul { margin: 0; padding-left: 1.1rem; }
    .pr-plan-stop li { margin: .15rem 0; }
    /* [RA.TR.2] Lo que ya viene. Ambar, NO rojo: no bloquea -- puede ser correcto comprar igual.
       Pintarlo como bloqueo ensenaria a saltearlo, que es como mueren los avisos. */
    .pr-plan-tran { margin: .6rem 0 0; padding: .55rem .7rem; border: 1px solid var(--warn-border);
      border-radius: var(--r-sm, 8px); background: var(--warn-soft-bg, transparent);
      color: var(--warn-soft-fg); font-size: var(--fs-sm); }
    .pr-plan-tran i { margin-right: .35rem; }
    .pr-plan-tran-nd { display: block; margin-top: .25rem; color: var(--text-muted); font-size: var(--fs-xs); }
    /* [RA-PRO.65] V30d / Máx: la cifra ES el botón del globo. */
    .pr-vmx { border: 0; background: transparent; color: var(--text-main); cursor: pointer; font: inherit;
      font-variant-numeric: tabular-nums; padding: .1rem .3rem; border-radius: var(--r-sm, 8px);
      text-decoration: underline dotted var(--text-faint); text-underline-offset: 3px; }
    .pr-vmx:hover { background: var(--hover-bg); }
    .pr-vmx:focus-visible { outline: 2px solid var(--action); outline-offset: 1px; }
    .pr-vmx-sep { color: var(--text-faint); }
    .pr-vmx-red { font-size: var(--fs-micro); color: var(--action); text-decoration: none; }
    .pr-mo { width: min(30rem, 86vw); font-size: var(--fs-sm); }
    .pr-mo-head { display: flex; flex-direction: column; gap: .1rem; margin-bottom: .6rem; }
    .pr-mo-bars { display: grid; grid-template-columns: repeat(13, 1fr); gap: .25rem; align-items: end; }
    .pr-mo-col { display: flex; flex-direction: column; align-items: center; gap: .15rem; min-width: 0; }
    .pr-mo-track { position: relative; width: 100%; height: 5.5rem; display: flex; align-items: flex-end; justify-content: center; }
    .pr-mo-ly, .pr-mo-cy { position: absolute; bottom: 0; border-radius: 3px 3px 0 0; }
    .pr-mo-ly { width: 100%; background: var(--border-color); }
    .pr-mo-cy { width: 55%; background: var(--action); }
    .pr-mo-now .pr-mo-cy { opacity: .55; }   /* mes en curso: incompleto, se ve más tenue */
    .pr-mo-cj { font-size: var(--fs-nano); font-variant-numeric: tabular-nums; color: var(--text-main); }
    .pr-mo-lbl { font-size: var(--fs-nano); color: var(--text-faint); white-space: nowrap; }
    .pr-mo-leg { display: flex; gap: .75rem; flex-wrap: wrap; margin: .5rem 0; font-size: var(--fs-micro); }
    .pr-mo-sw { display: inline-block; width: .6rem; height: .6rem; border-radius: 2px; margin-right: .25rem; vertical-align: -1px; }
    .pr-mo-sw-cy { background: var(--action); } .pr-mo-sw-ly { background: var(--border-color); }
    .pr-mo-kv { display: grid; grid-template-columns: 1fr auto; gap: .2rem .75rem; margin: .25rem 0 0;
      padding-top: .5rem; border-top: 1px solid var(--border-color); }
    .pr-mo-kv dt { color: var(--text-muted); } .pr-mo-kv dd { margin: 0; text-align: right; font-variant-numeric: tabular-nums; }
    .pr-mo-note { font-size: var(--fs-micro); color: var(--text-faint); margin: .5rem 0 0; }
    .pr-zlink:hover { background: var(--card-bg); text-decoration: underline; }
    a.pr-zlink { text-decoration: none; }
    /* [PQ.3.24] Con el dedo, los enlaces del aviso medían 24 px (prueba visual 2026-11-25, Fold 7 y celular): al mínimo táctil. */
    .pr-borrador .pr-zlink { min-height: var(--tap-min); display: inline-flex; align-items: center; }
    /* [RA-UX.5] Destructiva: nunca en --action (Von Restorff, DESIGN §10). */
    .pr-zlink.pr-zlink-bad { color: var(--bad-fg); }
    .pr-suc { color: var(--text-main); font-weight: 500; }   /* [SUC.2] la sucursal, por su nombre */
    /* [RA-UX.10] La interaccion general: segunda fila de filtros, aviso en una linea, desglose que
       se deja ver entero y objetivos de al menos 24px (medido: 81 de 175 eran menores). */
    .pr-filters-mas { margin-top: -.25rem; padding: .5rem .6rem; border: 1px dashed var(--border-color); border-radius: var(--r-sm, 8px); }
    .pr-mas .pi { font-size: var(--fs-xs); }
    .pr-rung-banner .pr-rung-1 { margin: 0; }
    .pr-rung-banner p + p { margin-top: .4rem; }
    :host ::ng-deep .pr-wb tr.pr-wb-exp { scroll-margin-top: 1rem; scroll-margin-bottom: 6rem; }
    .pr-zlink, .pr-vmx, .pr-uu-b, .pr-tran-btn, .pr-unit-btn { min-height: 1.5rem; }
    .pr-uu-b { min-width: 1.5rem; }
    .pr-chk { width: 1.125rem; height: 1.125rem; }
    /* El encabezado en pantalla angosta: las pestañas bajan debajo del titulo. Medido en vivo a 390px:
       se montaban sobre el titulo y el subtitulo quedaba de 63px de ancho por 888 de alto. */
    @media (max-width: 48rem) {
      .surf-page-head { flex-wrap: wrap; }
      .surf-page-head .surf-page-head-text { flex: 1 1 100%; min-width: 0; }
    }
    /* [RA-UX.9] La requisición en armado: el estado del producto, la barra y el cajón.
       Jerarquía: primario = el total del carrito y de cada proveedor (peso + tabular);
       secundario = nombre del producto; terciario = sku, sucursales y cajas (muted). */
    .pr-cart-in { display: inline-flex; align-items: center; gap: .35rem; font-size: var(--fs-sm); color: var(--text-main); }
    .pr-cart-in .pi-check-circle { color: var(--action); }
    .pr-cart-btn { display: inline-flex; align-items: center; gap: .5rem; min-height: 32px; padding: .25rem .6rem;
      border: 1px solid var(--border-color); border-radius: var(--r-sm, 8px); background: transparent;
      color: var(--text-main); font: inherit; font-size: var(--fs-body); font-variant-numeric: tabular-nums; cursor: pointer; }
    .pr-cart-btn:hover { background: var(--overlay-hover, var(--card-bg)); }
    .pr-cart-btn:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; }
    .pr-cart-ver { color: var(--action); font-weight: 600; }
    .pr-cart-vacio { display: grid; justify-items: center; gap: .4rem; padding: 2.5rem 1rem; text-align: center; color: var(--text-muted); }
    .pr-cart-vacio .pi { font-size: var(--fs-xl, 1.5rem); color: var(--text-faint); }
    .pr-cart-vacio p { margin: 0; color: var(--text-main); font-weight: 600; }
    .pr-ca { margin: var(--sp-2) 0; }
    .pr-ca-orden { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-1) var(--sp-2); padding: var(--sp-2) 0;
      border-bottom: 1px solid var(--border-color); font-size: var(--fs-sm); }
    .pr-cart-g { padding: .75rem 0; border-bottom: 1px solid var(--border-color); }
    .pr-cart-gh { display: flex; align-items: baseline; gap: .5rem; font-size: var(--fs-sm); }
    .pr-cart-m { font-variant-numeric: tabular-nums; }
    .pr-cart-min { display: flex; align-items: center; gap: .35rem; margin: .35rem 0 0; font-size: var(--fs-xs); color: var(--warn-soft-fg); }
    .pr-cart-l { list-style: none; margin: .4rem 0 0; padding: 0; display: grid; gap: .35rem; }
    .pr-cart-i { display: grid; gap: .1rem; padding: .35rem 0 .35rem .75rem; }
    .pr-cart-i-off { opacity: .6; }
    .pr-cart-n { display: flex; flex-wrap: wrap; align-items: baseline; gap: .4rem; font-size: var(--fs-sm); color: var(--text-main); }
    .pr-cart-d { display: flex; align-items: baseline; gap: .5rem; font-size: var(--fs-xs); }
    .pr-cart-d .pr-cart-m { margin-left: auto; font-size: var(--fs-sm); }
    /* Llega al borde del cajón (su relleno es de 1.25rem): si no, los renglones se asomaban por debajo. */
    .pr-cart-foot { position: sticky; bottom: -1.25rem; margin-bottom: -1.25rem; z-index: 1; display: flex; align-items: center; gap: .5rem; padding: .75rem 0 1.25rem;
      background: var(--card-bg); border-top: 1px solid var(--border-color); }
    /* control de entrega + selector de CEDIS */
    .pr-ent { white-space: nowrap; }
    /* El borde/fondo/radio ya los pone el tema de PrimeNG con nuestros tokens: acá sólo queda la
       posición y el tamaño. Antes esto re-dibujaba a mano un select nativo. */
    .pr-cedis { display: inline-flex; margin-left: .35rem; max-width: 15rem; vertical-align: middle; }
    :host ::ng-deep .pr-cedis-sel { font-size: var(--fs-micro); }
    :host ::ng-deep .pr-cedis-sel .p-select-label { padding: .15rem .35rem; }
    /* ACUSE de entregas */
    .pr-entregas { display: flex; align-items: center; gap: .4rem; flex-wrap: wrap; margin-top: .5rem; padding: .4rem .55rem;
      border: 1px dashed var(--border-color); border-radius: var(--r-md, 12px); background: var(--overlay-hover, var(--hover-bg)); }
    .pr-ent-lbl { font-size: var(--fs-micro); font-weight: 700; text-transform: uppercase; letter-spacing: .06em; color: var(--text-muted); }
    .pr-ent-chip { display: inline-flex; align-items: center; gap: .3rem; font-size: var(--fs-xs); color: var(--text-main);
      background: var(--card-bg); border: 1px solid var(--border-color); border-radius: var(--r-pill, 999px); padding: .1rem .5rem; font-variant-numeric: tabular-nums; }
    .pr-ent-chip i { font-size: var(--fs-micro); color: var(--action); }
    .pr-ent-chip b { font-weight: 700; }
    .pr-ent-chip em { font-style: normal; font-size: var(--fs-nano); color: var(--text-faint); text-transform: uppercase; letter-spacing: .04em; }
    .pr-ent-dir { border-style: dashed; }
    .pr-ent-warn { display: inline-flex; align-items: center; gap: .3rem; font-size: var(--fs-micro); color: var(--warn-soft-fg, var(--text-muted)); }
    .pr-ordu { display: flex; align-items: center; gap: .35rem; flex-wrap: wrap; margin: .1rem 0 .6rem; }
    .pr-ordu-lbl { font-size: var(--fs-xs); color: var(--text-muted); font-weight: 600; }
    .pr-ordu-hint { font-size: var(--fs-micro); color: var(--text-faint); margin-left: .4rem; font-variant-numeric: tabular-nums; }
    .pr-det-act { display: flex; align-items: center; gap: .3rem; flex-wrap: wrap; }
    .pr-from { color: var(--info-fg, var(--text-muted)); font-size: var(--fs-xs); }
    .pr-peek-loading { color: var(--text-muted); padding: 1rem 0; }
    .pr-peek-econ { display: grid; grid-template-columns: repeat(2, 1fr); gap: .6rem 1rem; margin-bottom: 1.25rem; }
    .pr-peek-stat { display: flex; flex-direction: column; gap: .1rem; }
    .pr-peek-stat span { font-size: var(--fs-micro); color: var(--text-muted); text-transform: uppercase; letter-spacing: .04em; }
    .pr-peek-stat strong { font-size: var(--fs-body); color: var(--text-main); font-variant-numeric: tabular-nums; }
    .pr-peek-h { font-size: var(--fs-sm); font-weight: 700; margin: 0 0 .5rem; color: var(--text-main); }
    .pr-peek-tbl { width: 100%; border-collapse: collapse; font-size: var(--fs-sm); }
    .pr-peek-tbl th { text-align: left; font-size: var(--fs-nano); text-transform: uppercase; letter-spacing: .04em; color: var(--text-faint); font-weight: 600; padding: .3rem .4rem; border-bottom: 1px solid var(--border-color); }
    .pr-peek-tbl td { padding: .35rem .4rem; border-bottom: 1px solid var(--border-color); }
    .pr-peek-terr { font-size: var(--fs-micro); color: var(--text-muted); }
    .pr-peek-note { font-size: var(--fs-micro); color: var(--text-muted); margin-top: .75rem; line-height: 1.4; }

    /* [RA-PRO.59] Ancho de la tabla principal y de la columna Producto: antes eran estilos en linea
       (tableStyle / style=), que el celular no puede anular sin !important. */
    :host ::ng-deep .pr-wb-tbl { min-width: 82rem; }
    :host ::ng-deep .pr-wb th.pr-prod-h { min-width: 15rem; }
    /* Resumen y cierre de la barra de abajo: solo se pintan en celular (senal compacto). */
    .pr-bulk-mini, .pr-bulk-cerrar { display: inline-flex; align-items: center; gap: .35rem; min-height: 44px;
      border: 0; background: transparent; color: var(--text-main); font: inherit; cursor: pointer; padding: 0 .3rem; }
    .pr-bulk-cerrar { min-width: 44px; justify-content: center; color: var(--text-muted); }

    /* ── [RA-PRO.59] CELULAR VERTICAL (menos de 40rem). Tableta y escritorio quedan por encima del
       corte y no cambian. Mismo corte que la senal compacto() del componente. ────────────── */
    @container (max-width: 40rem) {
      /* B — Tabla principal: sin scroll horizontal. Quedan Producto, Exist. red, Suma Ped. cajas y
         $ Pedido (lo que decide). [RA-UX.10] Las demas llevan la clase .pr-c-m en su th y su td. */
      :host ::ng-deep .pr-wb-tbl { min-width: 0; width: 100%; }
      :host ::ng-deep .pr-wb th.pr-prod-h { min-width: 0; }
      :host ::ng-deep .pr-wb .pr-c-m { display: none; }   /* [RA-UX.10] por clase: ver el comentario del encabezado */
      .pr-supp { display: none; }   /* el proveedor ya se lee dentro del desglose */
      :host ::ng-deep .pr-wb tbody tr.pr-wb-row > td { padding-top: .6rem; padding-bottom: .6rem; }   /* renglon de 56px (DESIGN tabla densa) */

      /* C — Desglose en TARJETAS: la sucursal siempre arriba de su cantidad, sin scroll lateral.
         Mismas celdas que la tabla de escritorio, acomodadas con grid; no hay una segunda copia. */
      .pr-exp-in { padding: .6rem .5rem .75rem .75rem; }   /* el relleno de escritorio (1.75rem a la izquierda) se come la tarjeta */
      .pr-det-tbl, .pr-det-tbl tbody { display: block; width: 100%; }
      .pr-det-tbl thead { display: none; }
      .pr-det-tbl th, .pr-det-tbl td { white-space: normal; }
      .pr-det-tbl tbody tr:not(.pr-zrow) { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .4rem .6rem;
        align-items: center; padding: .65rem .4rem; border-bottom: 1px solid var(--border-color); }
      .pr-det-tbl tbody tr:not(.pr-zrow) > td { border: 0; padding: 0; text-align: left; }
      .pr-det-tbl tr.pr-zrow { display: block; }
      .pr-det-tbl tr.pr-zrow > td { display: flex; flex-wrap: wrap; align-items: center; gap: .15rem .5rem; }
      .pr-det-tbl tr.pr-zrow .pr-bulk-sp { flex-basis: 100%; height: 0; }   /* los atajos bajan a su renglon */
      .pr-det-tbl tr.pr-zrow .pr-zlink { min-height: 44px; padding: 0 .4rem; }

      /* [RA-NEG.2] Pedir a proveedor: las celdas por CLASE, no por posición — con «Por sucursal» se
         agregan Unidad y Entrega y el orden de las columnas cambia. */
      .pr-det-buy tbody tr > td.pr-dx-c-suc { grid-column: 1 / 3; grid-row: 1; font-weight: 600; }
      .pr-det-buy tbody tr > td.pr-dx-c-val { grid-column: 3; grid-row: 1; text-align: right; }
      .pr-det-buy tbody tr > td.pr-dx-c-vta { grid-column: 1; grid-row: 2; }
      .pr-det-buy tbody tr > td.pr-dx-c-exi { grid-column: 2; grid-row: 2; }
      .pr-det-buy tbody tr > td.pr-dx-c-dur { grid-column: 3; grid-row: 2; text-align: right; }
      .pr-det-buy tbody tr > td.pr-dx-c-ped { grid-column: 1 / 3; grid-row: 3; }
      .pr-det-buy tbody tr > td.pr-dx-c-que { grid-column: 3; grid-row: 3; text-align: right; }
      .pr-det-buy tbody tr > td.pr-dx-c-tra { grid-column: 1 / 4; grid-row: 4; }
      .pr-det-buy tbody tr > td.pr-dx-c-uni { grid-column: 1 / 4; grid-row: 5; }
      .pr-det-buy tbody tr > td.pr-dx-c-ent { grid-column: 1 / 4; grid-row: 6; }
      .pr-det-buy tbody tr > td.pr-dx-c-vta::before { content: 'Venta '; color: var(--text-faint); font-size: var(--fs-micro); }
      .pr-det-buy tbody tr > td.pr-dx-c-exi::before { content: 'Exist. '; color: var(--text-faint); font-size: var(--fs-micro); }
      .pr-det-buy tbody tr > td.pr-dx-c-dur::before { content: 'Hoy '; color: var(--text-faint); font-size: var(--fs-micro); }
      .pr-det-buy tbody tr > td.pr-dx-c-que::before { content: 'Queda '; color: var(--text-faint); font-size: var(--fs-micro); }
      /* [PQ.129.1] En la tarjeta hay DOS campos de captura: el del traspaso dice que lo es, y sin
         traspaso no ocupa un renglón entero para pintar un guion. */
      .pr-det-buy tbody tr > td.pr-dx-c-tra::before { content: 'Traspaso'; display: block; color: var(--text-faint); font-size: var(--fs-micro); }
      .pr-det-buy tbody tr > td.pr-dx-c-tra-vacia { display: none; }
      .pr-det-buy tfoot { display: none; }   /* el total ya lo dicen la fila del producto y el botón de agregar */
      .pr-det-buy .pr-step { width: 100%; justify-content: flex-start; }
      .pr-det-buy .pr-qty-sm { width: 5rem; min-height: 44px; font-size: var(--fs-body); }
      .pr-det-buy .pr-ent { display: flex; flex-wrap: wrap; align-items: center; gap: .4rem; }
      .pr-det-buy .pr-cedis { flex: 1 1 10rem; min-width: 0; }

      /* Traspasos: 1 Sucursal 2 Accion 3 Senal 4 Exist. 5 Cant. 6 Piezas 7 Costo 8 Valor */
      .pr-det-tr tr > td:nth-child(1) { grid-column: 1 / 3; grid-row: 1; font-weight: 600; }
      .pr-det-tr tr > td:nth-child(8) { grid-column: 3; grid-row: 1; text-align: right; }
      .pr-det-tr tr > td:nth-child(2) { grid-column: 1 / 3; grid-row: 2; }
      .pr-det-tr tr > td:nth-child(4) { grid-column: 3; grid-row: 2; text-align: right; }
      .pr-det-tr tr > td:nth-child(5) { grid-column: 1 / 3; grid-row: 3; }
      .pr-det-tr tr > td:nth-child(3) { grid-column: 3; grid-row: 3; text-align: right; }
      .pr-det-tr tr > td:is(:nth-child(6), :nth-child(7)) { display: none; }
      .pr-det-tr tr > td:nth-child(4)::before { content: 'Exist. '; color: var(--text-faint); font-size: var(--fs-micro); }
      .pr-det-tr .pr-qty-sm { width: 5rem; min-height: 44px; font-size: var(--fs-body); }

      /* D — Pie del desglose: el importe en su renglon, los botones abajo. */
      .pr-exp-actions { flex-wrap: wrap; }
      .pr-exp-actions .pr-exp-sum { flex-basis: 100%; }

      /* A — Barra de abajo: un renglon (resumen + botones cortos); abierta, el detalle ocupa el ancho. */
      .pr-bulk { flex-wrap: wrap; gap: .3rem; padding: .35rem .5rem; }
      .pr-bulk-abierta .pr-bulk-n { flex: 1 1 calc(100% - 3.5rem); font-size: var(--fs-sm); }
    }
  `],
})
export class ComprasPedidoRealComponent implements OnInit, HasUnsavedChanges {
  /** `[NAV.7]` La barra del apartado «Pedido». */
  readonly apartadoTabs = PEDIDO_TABS;
  private readonly api = inject(ComprasService);
  /** `[PQ.203]` A quién se le compra cada producto de una línea encendida. */
  readonly comprarA = inject(PedidoComprarAStore);
  private readonly route = inject(ActivatedRoute); // Q.4 — deep-link desde Existencia
  private readonly toast = inject(MessageService);
  private readonly confirm = inject(ConfirmationService);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly auth = inject(AuthService);
  // `[RA-PERF.6]` El canal por el que SÍ sale un crash de render (ver `reportarIncidente`).
  private readonly uso = inject(UsoService);

  // P2 — cantidades editadas sin armar requisición = trabajo volátil. dirty protege contra
  // navegación interna (unsavedChangesGuard) + salida externa (beforeunload).
  private readonly dirty = signal(false);
  onQtyEdit(): void { this.marcarSucio(); this.tick(); }

  // ── `[RA-BORR.2]` EL PEDIDO A MEDIO CAPTURAR SOBREVIVE A UN F5 ──────────────────────────────
  /**
   * Lo que se guarda son **las cantidades escritas, no la pantalla**: un objeto disperso
   * `producto|sucursal → cajas`, más la unidad de captura y el punto de entrega elegidos. El
   * sugerido del motor NO se guarda —se vuelve a calcular y debe hacerlo: si cambió la existencia,
   * lo que el comprador quiere ver es el número de hoy, no el de ayer—; lo que se conserva es
   * exactamente lo que una persona tecleó.
   *
   * ⚠️ **Lo MARCADO no se guarda, a propósito.** `selRows()` resuelve cada id contra la página
   * abierta más su caché de renglones, y lo que no puede resolver lo **descarta en silencio**: tras
   * un F5 esa caché está vacía, así que restaurar las marcas armaría un pedido más chico que el
   * marcado sin decirlo. Un pedido parcial que se cree completo es peor que volver a marcar.
   *
   * Tamaño medido sobre 686 pedidos reales de prod: 7 renglones el típico, 13 el p90, **190 el
   * mayor de todos** ≈ 9 KB — contra los ~5 MB de cupo. Saturar no es el riesgo; por eso no hace
   * falta IndexedDB, que sólo compraría cupo que sobra.
   */
  private readonly BORRADOR_V = 1;
  /** Se descarta solo a los 3 días: una captura más vieja que eso es de otro ciclo de compra. */
  private static readonly BORRADOR_TTL_MS = 3 * 24 * 60 * 60 * 1000;
  /** Lo recuperado, para poder DECIRLO en pantalla. `null` = no había nada que recuperar. */
  readonly borradorRecuperado = signal<{ n: number; at: number } | null>(null);
  private guardarTimer: ReturnType<typeof setTimeout> | null = null;
  /**
   * Al salir de la pantalla se escribe lo que quedó en el respiro. ⚠️ Sin esto, irse a otra ruta
   * dentro de la app dentro de los 500 ms de la última tecla perdía ESA tecla — y el guard de
   * navegación no puede verlo porque pregunta por `dirty`, que sí estaba puesto.
   */
  private readonly borradorCleanup = this.destroyRef.onDestroy(() => {
    if (this.guardarTimer) { clearTimeout(this.guardarTimer); this.guardarTimer = null; }
    this.guardarBorradorYa();
  });

  /**
   * ⚠️ La llave lleva el `sub` del usuario. En una sucursal la misma computadora la usan varias
   * personas, y heredar el pedido a medio armar de la anterior sería peor que perderlo.
   */
  private bkey(): string | null {
    const sub = this.auth.user()?.sub;
    return sub ? `pedido-borrador:${sub}` : null;
  }

  /** Marca trabajo pendiente (guard de ruta + beforeunload) y agenda el guardado. */
  private marcarSucio(): void { this.dirty.set(true); this.guardarBorrador(); }

  /** Escribe con un respiro: `onQtyEdit` dispara por tecla y no hace falta pagar cada una. */
  private guardarBorrador(): void {
    if (this.guardarTimer) clearTimeout(this.guardarTimer);
    this.guardarTimer = setTimeout(() => this.guardarBorradorYa(), 500);
  }
  private guardarBorradorYa(): void {
    const k = this.bkey();
    if (!k) return;
    try {
      const q = this.buyQty();
      // Sin cantidades no hay borrador: dejar un cascarón haría que la próxima sesión anuncie
      // "recuperé tu pedido" sobre cero renglones.
      if (!Object.keys(q).length) { localStorage.removeItem(k); return; }
      // `[RA-NEG.3]` También la requisición en armado (`[RA-UX.9b]`): lo agregado, lo quitado y la copia de cada
      // renglón, que es lo que deja ver en el carrito productos de otras páginas. Sin esto, irse a otra
      // pantalla y volver recuperaba las cantidades y vaciaba la requisición.
      const sel = [...this.selected()];
      const filas = sel.map((pid) => this.knownRows().get(pid)).filter((r): r is WorkbookRow => !!r);
      localStorage.setItem(k, JSON.stringify({ v: this.BORRADOR_V, at: Date.now(), q, u: this.buyUnit(), d: this.buyDeliver(),
        sel, qt: [...this.quitados()], rows: filas, ca: this.comprarA.foto() }));
    } catch { /* cupo lleno o modo privado: el pedido sigue vivo en memoria */ }
  }

  private restaurarBorrador(): void {
    const k = this.bkey();
    if (!k) return;
    try {
      const raw = localStorage.getItem(k);
      if (!raw) return;
      const s = JSON.parse(raw);
      if (s?.v !== this.BORRADOR_V || !s.q || typeof s.at !== 'number') { localStorage.removeItem(k); return; }
      if (Date.now() - s.at > ComprasPedidoRealComponent.BORRADOR_TTL_MS) { localStorage.removeItem(k); return; }
      const n = Object.keys(s.q).length;
      if (!n) { localStorage.removeItem(k); return; }
      this.buyQty.set(s.q);
      if (s.u && typeof s.u === 'object') this.buyUnit.set(s.u);
      if (s.d && typeof s.d === 'object') this.buyDeliver.set(s.d);
      this.comprarA.restaurar(s.ca);
      if (Array.isArray(s.rows)) this.rowCache.update((m) => { const n = new Map(m); for (const r of s.rows as WorkbookRow[]) if (r?.product_id) n.set(r.product_id, r); return n; });
      if (Array.isArray(s.sel)) this.selected.set(new Set(s.sel as string[]));
      if (Array.isArray(s.qt)) this.quitados.set(new Set(s.qt as string[]));
      // Hay trabajo sin armar: los dos guards tienen que poder avisar desde el primer segundo.
      this.dirty.set(true);
      this.borradorRecuperado.set({ n, at: s.at });
    } catch { /* JSON inválido: no se arrastra basura */ }
  }

  /**
   * `[RA-UX.5]` Pregunta antes de tirar. Antes era un enlace que borraba todo lo capturado de un
   * clic —190 renglones el mayor pedido medido—, sin pregunta y sin deshacer (DESIGN §10 poka-yoke).
   */
  pedirDescartar(): void {
    const n = Object.values(this.buyQty()).filter((v) => Number(v) > 0).length;
    this.confirm.confirm({
      header: '¿Descartar lo capturado?',
      message: `Se borran ${n === 1 ? '1 cantidad escrita' : n + ' cantidades escritas'}, con sus unidades y puntos de entrega. No se puede deshacer.`,
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: 'Sí, descartar',
      rejectLabel: 'Seguir con el pedido',
      acceptButtonStyleClass: 'p-button-danger',
      rejectButtonStyleClass: 'p-button-text',
      defaultFocus: 'reject',
      accept: () => this.descartarBorrador(),
    });
  }
  /** El comprador decide tirarlo. Es la salida que vuelve honesto al aviso de recuperación. */
  descartarBorrador(): void {
    const k = this.bkey();
    try { if (k) localStorage.removeItem(k); } catch { /* idem */ }
    this.buyQty.set({}); this.buyUnit.set({}); this.buyDeliver.set({});
    this.comprarA.olvidar();
    this.olvidarNorma();
    this.borradorRecuperado.set(null);
    this.dirty.set(false);
    this.tick();
  }
  /**
   * `[RA-UX.1]` Se armó la requisición: lo armado ya vive en la base y SALE de la pantalla.
   *
   * Antes sólo se borraba la llave del borrador (`borradorCumplido`), y eso no alcanzaba por dos
   * lados: (1) cantidades, marcas y `dirty` seguían iguales, así que «Requisiciones (N)» quedaba
   * armado con lo mismo y otro clic generaba otro lote idéntico; (2) al salir de la pantalla
   * `borradorCleanup` volvía a escribir el borrador con esas cantidades, y la siguiente visita
   * ofrecía «recuperar» un pedido ya armado — que es otra puerta al mismo duplicado.
   *
   * Se limpia SÓLO lo de los productos del lote: lo escrito en otros productos sin armar se queda,
   * con su borrador. Devuelve cuántos productos salieron.
   */
  private limpiarArmado(dtos: CreateRequisitionDto[]): number {
    const pids = new Set<string>();
    for (const d of dtos) for (const l of d.lines) pids.add(l.product_id);
    const fuera = <T>(m: Record<string, T>) => {
      const n: Record<string, T> = {};
      for (const [k, v] of Object.entries(m)) if (!pids.has(k.slice(0, k.lastIndexOf('|')))) n[k] = v;
      return n;
    };
    this.buyQty.set(fuera(this.buyQty()));
    this.buyUnit.set(fuera(this.buyUnit()));
    this.buyDeliver.set(fuera(this.buyDeliver()));
    this.comprarA.olvidar(pids);
    const sel = new Set(this.selected());
    for (const p of pids) sel.delete(p);
    this.selected.set(sel);
    if (!sel.size) this.olvidarNorma();
    this.queryEligible.set(null);   // «todo marcado» ya no describe esta selección
    this.borradorRecuperado.set(null);
    // Lo que queda escrito sigue protegido; si no queda nada, los dos guards se callan.
    this.dirty.set(Object.values(this.buyQty()).some((v) => Number(v) > 0));
    if (this.guardarTimer) { clearTimeout(this.guardarTimer); this.guardarTimer = null; }
    this.guardarBorradorYa();   // reescribe con el resto, o borra la llave si no queda nada
    this.tick();
    return pids.size;
  }
  /** Hora del borrador recuperado, para decirla sin adivinar el formato. */
  borradorHora(at: number): string {
    const d = new Date(at);
    const hoy = new Date().toDateString() === d.toDateString();
    const hh = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    return hoy ? `hoy ${hh}` : `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} ${hh}`;
  }
  hasUnsavedChanges(): boolean { return this.dirty(); }
  @HostListener('window:beforeunload', ['$event'])
  onBeforeUnload(e: BeforeUnloadEvent): void {
    // `[RA-BORR.2]` Se escribe YA, sin esperar el respiro de 500 ms: si la persona confirma salir,
    // no hay otro momento. Es justo el medio segundo que el debounce se jugaba.
    this.guardarBorradorYa();
    if (this.dirty()) e.preventDefault();
  }

  // P2 — frescura del dato (el pedido se calcula sobre feeds que pueden estar stale).
  /** Cuándo se pidió la página. Lo consume `app-freshness-pill` con `measures="fetch"`. */
  readonly loadedAt = signal<number | null>(null);

  private readonly buyRows = signal<PurchaseSuggestionRow[]>([]);
  private readonly trRows = signal<TransferSuggestionRow[]>([]);
  private readonly ovRows = signal<OverstockRow[]>([]);
  /** `[PQ.76]` Totales del filtro completo, del servidor. `undefined` = cargando · `null` = la lista no respondió. */
  readonly trTotal = signal<number | null | undefined>(undefined);
  readonly ovTotal = signal<number | null | undefined>(undefined);
  /** `[PQ.76]` Productos cuyas tres listas ya están cargadas (página vista o marcados). */
  private enriquecidos = new Set<string>();
  private readonly urows = signal<URow[]>([]);       // modelo unificado (qty editable vive aquí)
  private readonly tickN = signal(0);                 // fuerza recompute de subtotales al editar qty

  deadRows = signal<DeadStockRow[]>([]);
  loading = signal(false);
  error = signal(false);

  /**
   * [RA-PERF.3] Generación de la consulta en vuelo. La respuesta que llega con una generación
   * vieja SE DESCARTA.
   *
   * No es defensa teórica: esta pantalla disparaba una consulta por cada cambio de filtro y NO
   * cancelaba ni descartaba la anterior (cero switchMap / unsubscribe en todo el componente), y
   * los tiempos hacen que la carrera sea el caso NORMAL, no el raro. Medido en prod con
   * pg_stat_statements el 2026-10-06 (ventana 02-oct a 06-oct): la consulta del workbook promediaba
   * 49.3 s y la peor 94.5 s SIN filtro, contra 1.9 s con un proveedor elegido. O sea: abrís la
   * pantalla (sin filtro, 50-95 s), elegís proveedor a los 5 s (vuelve en ~2 s y la tabla ya
   * muestra lo suyo) y 60 s después aterriza la respuesta vieja y PISA la tabla con el catálogo
   * entero — con el selector todavía diciendo el proveedor. Eso es lo que se reportó como "al
   * elegir un proveedor se borra el filtro": el filtro no se borra, lo que se borra es el
   * resultado filtrado.
   *
   * El contador es compartido entre el workbook y el stock muerto a propósito: cambiar de vista
   * también tiene que invalidar lo que viene en camino de la otra.
   */
  private reqGen = 0;
  dl = signal(false);
  saving = signal(false);
  /** `[PQ.14]` Lo último que se generó desde esta pantalla, a la vista hasta que la persona lo cierre. */
  ultimoLote = signal<{
    nombre: string; compras: number; traspasos: number; batch_folio: string | null;
    /** `[PQ.27]` `null` = quedó en la cola; si no, cuántas se aprobaron solas y cuáles no. */
    aprobadas: number | null; fallas: Array<{ folio: string; motivo: string }>;
    /** `[PQ.31]` De las aprobadas, traspasos que no salen (escritura apagada). `null` = no medido. */
    sinEscritura: number | null;
  } | null>(null);
  mode = signal<Mode>('pedido');
  deadValue = signal(0);

  // RA-PRO.32 — Vista Excel (réplica del workbook del comprador, una fila por SKU × punto de compra).
  wbRows = signal<WorkbookRow[]>([]);
  wbTotals = signal<WorkbookResponse['totals']>(
    { pedido: 0, venta: 0, exis: 0 });
  // U.2 — el hueco del valuado. null cuando no hay nada sin verificar (el banner no se pinta).
  private readonly wbRung = signal<{ skus: number; celdas: number; arbitrado: number } | null>(null);
  /** `[RA-PERF.8]` Con qué se calculó la tabla, según el SERVIDOR. Arranca «sin medir» a propósito. */
  readonly frescura = signal<Freshness>(FRESCURA_SIN_MEDIR);
  rungGap(): { skus: number; celdas: number; arbitrado: number } | null {
    const g = this.wbRung();
    return g && g.skus > 0 ? g : null;
  }
  wbTotal = signal(0);
  // RA-PRO.36.2 — paginación SERVER-SIDE (20/página): la matriz pedía 1000 filas + 3 motores en
  // paralelo → saturaba Railway. Ahora trae solo la página; los filtros (pedido/IAD/sobrestock) van
  // server-side para filtrar TODO el dataset, no la página cargada.
  readonly wbFirst = signal(0);
  readonly wbPageSize = signal(20);
  wbScopeNeeded = signal(false);
  /** `[PQ.37]` Sólo los agotados en toda la red que sí vendieron en 12 meses. */
  wbAgotados = signal(false);
  /** `[PQ.37]` Cuántos agotados que vendían no salen en la lista (mismos filtros). `null` = sin medir. */
  wbAgotadosN = signal<number | null>(null);
  wbOnlyOver = signal(false);   // RA-PRO.33 — filtrar a productos CON sobrestock (capital inmovilizado)
  /** `[PQ.95]` «Con freno»: sólo productos con fin de pico en alguna sucursal o con temporada confirmada. */
  readonly wbFreno = signal(false);
  /** `[PQ.95]` Dónde aplica cada regla, contado por el servidor sobre el universo filtrado. `null` = no medido. */
  readonly wbFrenos = signal<{ fin_pico: number; temporada: number } | null>(null);
  wbWarehouses: string[] = [];                          // sucursales elegidas (vacío = todas con stock)
  // RA-PRO.47 — las sucursales ya NO son columnas (bajaron al desglose), así que el ancho es fijo
  // y la tabla tiene un solo renglón de encabezado.
  // [RA-PRO.59] Ese ancho mínimo (82rem) vive en CSS (.pr-wb-tbl), no en [tableStyle]: un estilo
  // en línea no se puede anular en el celular sin !important.
  /** Producto · Ud/caja · Costo · Tend. · Est. · Surt. · Exist. red · XYZ · En camino · Reorden
   *  · Máx · Σ Ped. · Σ Piezas · $ Pedido · Valor venta · Valor exist.
   *  ⚠️ Se cuenta a mano y hay que moverlo al agregar una columna: con el número corto, la fila
   *  del acordeón y el vacío dejan de abarcar la tabla y se ve un corte. */
  readonly wbColCount = 17;   // [PQ.129] +«Traspaso»


  // ── RA-PRO.47 — DESGLOSE POR SUCURSAL (el acordeón) ──────────────────
  // Las sucursales dejaron de ser columnas y bajaron acá. El dato es el MISMO que alimentaba esas
  // columnas (`r.cells`), así que no cuesta un request extra y la tabla de arriba no puede
  // contradecir al desglose: los totales del renglón son la suma de estos renglones.

  /** Renglones de compra por sucursal, por producto. Se rearma sólo cuando cambia la página. */
  private readonly branchBuyMap = computed(() => {
    const names = this.whName();
    const meta = this.whMeta();
    const added = this.addedBranches();
    const m = new Map<string, BranchBuy[]>();
    // [RA-PRO.54] Sobre la página abierta Y los productos seleccionados de otras páginas: la
    // requisición y el PDF globales necesitan sus renglones aunque no estén a la vista.
    for (const r of this.knownRows().values()) {
      const out: BranchBuy[] = [];
      for (const [code, c] of Object.entries(r.cells ?? {})) {
        if (code === 'GENERAL') continue;   // defensivo: el agregado de red no es una sucursal
        // `[RA.45D]` El sugerido sale YA TOPADO a 45 días de cobertura. El tope va acá y no en el
        // backend a propósito: es el redondeo a caja cerrada lo que rompe la regla (el motor por
        // construcción nunca pasa la cobertura que se le pidió), y el redondeo vive de este lado.
        const sd = roundSeedConTope(
          Number(c.ped) || 0, Number(r.uxc) || 1,
          Number(c.exis) || 0, Number(c.vta) || 0, !!c.rung,
        );
        out.push({
          code, name: names.get(code) || '',
          vta: Number(c.vta) || 0,
          exis: Number(c.exis) || 0,
          seed: sd.cajas,
          seedUnit: sd.unit,
          tope: sd.motivo,
          sugeridoCrudo: sd.sugerido,
          diasTope: sd.dias,
          // Sin costo por celda (feed viejo) se cae al del producto, que es el `max` entre
          // almacenes: sobrevalúa, pero es lo que ya publicaba la pantalla. No se inventa 0.
          cc: Number(c.cc ?? r.caja_cost) || 0,
          // [PQ.162] Sin tasa en la celda se toma la del producto: es la misma en las 9 sucursales salvo 1 SKU.
          imp: c.imp != null ? Number(c.imp) : (r.imp != null ? Number(r.imp) : null),
          rung: c.rung ?? null,
          nat: Number(c.nat) || 0,
          natu: this.natLabel(c.natu),
          natuRaw: (c.natu || '').trim(),
          hub: !!meta.get(code)?.hub,
          mx: c.mx == null ? null : Number(c.mx),
          rop: c.rop == null ? null : Number(c.rop),
          sr: !!c.sr,
          fp: c.fp == null ? null : Number(c.fp),
          added: false,
        });
      }
      // [RA-PRO.64] Las que el comprador agregó a mano. Si una recarga trae la celda real (ya hay
      // existencia o venta), manda la real y la agregada se descarta: nunca dos renglones iguales.
      for (const code of added[r.product_id] ?? []) {
        if (out.some((b) => b.code === code)) continue;
        out.push({
          code, name: names.get(code) || '',
          vta: 0, exis: 0, seed: 0, seedUnit: 'caja',
          // `[RA.45D]` Una sucursal agregada a mano no trae venta, así que NO hay cobertura que
          // medir: el tope se declara `sin_medir`, no `null`. `null` significaría "el sugerido
          // cabía bajo el tope", que es una afirmación — y acá no se midió nada.
          tope: 'sin_medir', sugeridoCrudo: 0, diasTope: null,
          // Sin celda no hay costo de ESE almacén: se usa el del producto (el max entre almacenes,
          // mismo respaldo que ya aplica arriba a una celda sin `cc`). No se inventa 0.
          cc: Number(r.caja_cost) || 0,
          imp: r.imp != null ? Number(r.imp) : null,
          rung: null, nat: 0, natu: 'u', natuRaw: '',
          hub: !!meta.get(code)?.hub,
          // Sin venta no hay pico que frenar: el motor no la vio.
          fp: null,
          mx: null, rop: null, added: true,
        });
      }
      // "Por orden de mayor venta". Con el feed de ventas caído la venta es 0 en todas, así que
      // desempata por existencia y después por código: el orden queda estable, nunca al azar.
      out.sort((a, b) => b.vta - a.vta || b.exis - a.exis || a.code.localeCompare(b.code));
      m.set(r.product_id, out);
    }
    return m;
  });
  branchBuys(r: WorkbookRow): BranchBuy[] { return this.branchBuyMap().get(r.product_id) ?? []; }

  // ── [RA-PRO.64] SUCURSALES SIN HISTORIA ──────────────────────────────
  // El workbook sólo manda los almacenes con existencia, venta o algo en camino
  // (`stock_pz > 0 OR daily_pieces > 0 OR transit_cajas > 0`). Eso deja fuera justo el caso de
  // "abrir" un producto en una plaza que nunca lo tuvo (83185 en Zamora Centro, medido 2026-10-01):
  // el comprador no tenía dónde capturarlo. Se agrega del lado del cliente, en cero, y entra a la
  // requisición como cualquier otro renglón. No se cambia el backend para no engordar cada fila con
  // todos los almacenes en cero de todo el catálogo.
  private readonly addedBranches = signal<Record<string, string[]>>({});   // product_id → códigos
  /** Almacenes que se pueden agregar: los del filtro de sucursales (o todos), sin rutas y sin los
   *  que ya están en el desglose. */
  addableBranches(r: WorkbookRow): { label: string; value: string }[] {
    const present = new Set(this.branchBuys(r).map((b) => b.code));
    const only = this.wbWarehouses.length ? new Set(this.wbWarehouses) : null;
    return (this.filters()?.warehouses ?? [])
      .filter((w) => w.kind !== 'truck' && !present.has(w.code) && (!only || only.has(w.id)))
      .map((w) => ({ label: this.sucNom(w.code), value: w.code }));
  }
  addBranch(r: WorkbookRow, code: string | null): void {
    if (!code) return;
    this.addedBranches.update((m) => {
      const cur = m[r.product_id] ?? [];
      return cur.includes(code) ? m : { ...m, [r.product_id]: [...cur, code] };
    });
    this.addPick.update((m) => ({ ...m, [r.product_id]: null }));
  }
  removeBranch(r: WorkbookRow, code: string): void {
    this.addedBranches.update((m) => ({ ...m, [r.product_id]: (m[r.product_id] ?? []).filter((c) => c !== code) }));
    // Lo capturado en ese renglón se va con él: si no, sumaría a la requisición sin verse.
    this.buyQty.update((m) => { const n = { ...m }; delete n[this.bk(r.product_id, code)]; return n; });
  }
  /** Valor del selector "Agregar sucursal" por producto (se limpia al agregar). */
  readonly addPick = signal<Record<string, string | null>>({});
  pickOf(pid: string): string | null { return this.addPick()[pid] ?? null; }

  /** Leyendas del renglón: lo que FALTA, dicho con palabras (no un cero que se lea "urge"). */
  branchFlags(b: BranchBuy): string[] {
    if (b.rung) return ['sin sugerido · pide a mano'];   // [PQ.80]
    const out: string[] = [];
    if (!(b.exis > 0)) out.push('sin existencia');
    if (!(b.vta > 0)) out.push('sin venta');
    if (b.mx == null) out.push('sin mínimo');
    // `[PQ.44]` D33: arriba de su punto de reorden el motor no sugiere nada (como la mesa). Se dice
    // SÓLO cuando frenó algo que sí faltaba (la marca `sr` del motor): arriba del reorden está la
    // mitad de las celdas (12,579 de 25,241) y a casi todas ya no les falta nada.
    if (b.sr) out.push('arriba del reorden');
    return out;
  }

  // ── [RA-PRO.69] PEDIDO TÍPICO DEL PROVEEDOR (antes RA-PRO.66 "mínimo") ─────
  // ⚠️ RA-PRO.66 lo publicó como "pedido mínimo" y NO lo es: `min_order_*` lo DERIVA
  // `import-supplier-params.js` (RA-PRO.10) del historial — el pedido típico del almacén principal
  // del proveedor —, y no hay columna que separe lo capturado de lo derivado. Se dice lo que es y se
  // compara contra lo que llevas de ESE proveedor en las filas cargadas. No se rellena nada.
  /**
   * `[RA-PERF.7]` Lo que llevas, agrupado por proveedor: **un barrido por tick**, no uno por fila.
   *
   * Esto vivía DENTRO de `pedidoTipico(r)`, que el template llama una vez por fila abierta: cada
   * llamada recorría `knownRows()` entero evaluando `sumCajas` + `sumValor` en cada renglón, o sea
   * O(filas²) para publicar un dato que es el MISMO para todas las filas del mismo proveedor.
   */
  private readonly porProveedor = computed(() => {
    this.tickN();
    const m = new Map<string, { cajas: number; monto: number; productos: number }>();
    for (const row of this.knownRows().values()) {
      if (!row.supplier_id || !this.vaASuLinea(row)) continue;   // [PQ.203] lo que se compra a otro no cuenta para la línea
      const c = this.sumCajas(row);
      if (!(c > 0)) continue;
      const g = m.get(row.supplier_id) ?? { cajas: 0, monto: 0, productos: 0 };
      g.cajas += c; g.monto += this.sumValorCI(row); g.productos++;   // [PQ.164] el mínimo se mide con impuestos
      m.set(row.supplier_id, g);
    }
    return m;
  });
  pedidoTipico(r: WorkbookRow): PedidoTipicoEval & { supplierName: string; productos: number } | null {
    if (!r.supplier_id || !this.vaASuLinea(r)) return null;   // [PQ.203] del elegido no se sabe: «sin dato»
    const s = (this.filters()?.suppliers ?? []).find((x) => x.id === r.supplier_id);
    if (!s) return null;
    const g = this.porProveedor().get(r.supplier_id) ?? SIN_PEDIDO;
    const e = evaluarPedidoTipico(g.cajas, g.monto, s.min_order_boxes, s.min_order_amount);
    return e.nivel === 'sin_dato' ? null : { ...e, supplierName: s.name, productos: g.productos };
  }
  pedidoTipicoTxt(e: PedidoTipicoEval): string {
    const f = (v: number) => (e.criterio === 'monto' ? this.money(v) : `${Math.round(v).toLocaleString('es-MX')} cj`);
    return `${f(e.llevas)} de ${f(e.tipico ?? 0)}`;
  }
  pedidoTipicoTitle(e: PedidoTipicoEval & { supplierName: string; productos: number }): string {
    return `Pedido típico de ${e.supplierName}: ${this.pedidoTipicoTxt(e).split(' de ')[1]} — es el promedio de sus pedidos `
      + 'en su almacén principal, calculado del historial de compras (Compras › Proveedores). NO es un mínimo que el '
      + `proveedor exija. Llevas ${this.pedidoTipicoTxt(e).split(' de ')[0]} en ${e.productos} producto(s) de este `
      + 'proveedor, contando sólo las filas cargadas en pantalla (la página abierta y las marcadas).';
  }

  // ── [RA-PRO.68] UNIDADES DE MAYOR A MENOR (regla de Cotización) ──────
  // [RA-PRO.70] La escalera REAL de unidades de cada producto (1, 2 o 3), de la que salen las
  // etiquetas, los botones de captura y la columna "Unidad". Ver escaleraUnidades().
  private escInput(r: WorkbookRow) {
    return {
      u1: r.unidad_base, u2: r.unidad_u2, u3: r.unidad_u3, f2: r.unidad_f2, f3: r.unidad_f3,
      uxc: Number(r.uxc), boxSize: r.box_size, packSize: r.pack_size,
    };
  }
  private readonly escMap = computed(() => {
    const m = new Map<string, UnidadEscalera[]>();
    for (const r of this.knownRows().values()) m.set(r.product_id, escaleraUnidades(this.escInput(r)));
    return m;
  });
  escOf(r: WorkbookRow): UnidadEscalera[] {
    return this.escMap().get(r.product_id) ?? escaleraUnidades(this.escInput(r));
  }
  /** La escalera de MAYOR a menor, que es como se leen los botones (cj · paq · pz). */
  escMayorAMenor(r: WorkbookRow): UnidadEscalera[] { return [...this.escOf(r)].reverse(); }
  /** Columna "Unidad" de la fila: lo que trae la unidad mayor, en la base ("20 kg", "14 paq × 10 pz"). */
  unidadFilaTxt(r: WorkbookRow): string {
    const e = this.escOf(r);
    if (e.length === 1) return e[0].abr;
    return `${e[e.length - 1].factor.toLocaleString('es-MX')} ${e[0].abr}`;
  }
  unidadFilaTitle(r: WorkbookRow): string {
    const e = this.escOf(r);
    if (e.length === 1) return `Artículo de una sola unidad (${e[0].nombre.toLowerCase()}): el pedido se cuenta en ${e[0].abr}.`;
    return `Unidades del artículo, de mayor a menor: ${[...e].reverse().map((u) => `${u.nombre} (${u.factor} ${e[0].abr})`).join(' · ')}.`;
  }
  private readonly etMap = computed(() => {
    const m = new Map<string, EtiquetaUnidades>();
    for (const r of this.knownRows().values()) m.set(r.product_id, etiquetaUnidades(this.escInput(r)));
    return m;
  });
  /** `[PQ.72]` La unidad que comparten todos los renglones, o `null`: sumar cajas con kilos no da un número. */
  unidadComun(items: ReadonlyArray<{ r: WorkbookRow }>): string | null {
    const u = new Set(items.map((it) => this.etOf(it.r).mayor));
    return u.size === 1 ? [...u][0] : null;
  }
  etOf(r: WorkbookRow): EtiquetaUnidades {
    return this.etMap().get(r.product_id) ?? etiquetaUnidades(this.escInput(r));
  }
  /** "1 cj = 140 pz · 14 paq × 10 pz" — "kg (unidad única)" cuando el artículo tiene una sola. */
  equivTxt(r: WorkbookRow): string {
    const e = this.escOf(r);
    const base = e[0], mayor = e[e.length - 1];
    if (e.length === 1) return `${base.nombre.toLowerCase()} (unidad única)`;
    const txt = `1 ${mayor.abr} = ${mayor.factor.toLocaleString('es-MX')} ${base.abr}`;
    return e.length === 3 ? `${txt} · ${mayor.factor / e[1].factor} ${e[1].abr} × ${e[1].factor} ${base.abr}` : txt;
  }
  /** Cantidad del renglón en texto de mayor a menor, para el tooltip del campo de captura. */
  qtyTxt(r: WorkbookRow, b: BranchBuy): string { return textoUnidades(this.qtyOf(r, b), Number(r.uxc), this.etOf(r)); }

  // ── [RA-PRO.67] MARGEN DE HOY Y VENTA PERDIDA ────────────────────────
  margenTxt(r: WorkbookRow): string | null {
    const m = r.signals?.margin;
    if (!m || m.margen_pct == null) return null;
    const rango = m.margen_min != null && m.margen_max != null && m.margen_max - m.margen_min >= 0.5
      ? ` (${m.margen_min.toFixed(1)}–${m.margen_max.toFixed(1)})` : '';
    return `margen ${m.margen_pct.toFixed(1)}%${rango}`;
  }
  /** "esta compra +17.2%" — sólo cuando el costo de este pedido mueve el margen ≥ 1 punto. */
  margenCompraTxt(r: WorkbookRow): string | null {
    const m = r.signals?.margin;
    if (!m || m.margen_compra_pct == null) return null;
    if (m.margen_pct != null && Math.abs(m.margen_compra_pct - m.margen_pct) < 1) return null;
    return `esta compra ${m.margen_compra_pct >= 0 ? '+' : ''}${m.margen_compra_pct.toFixed(1)}%`;
  }
  margenCompraTitle(r: WorkbookRow): string {
    const m = r.signals?.margin;
    const pag = m?.margen_pagado_pct != null
      ? ` Con lo que REALMENTE se pagó en las compras recibidas (última el ${(m.ultima_compra || '—').split('-').reverse().join('/')}) el margen sería ${m.margen_pagado_pct.toFixed(1)}%.`
      : '';
    return 'Margen sobre costo de LO QUE ESTÁS COMPRANDO: precio de la ficha sin impuesto contra el costo de caja de '
      + `este pedido (${this.money(Number(r.caja_cost))} la caja: el precio de lista del proveedor en Kepler, el que toma la orden de compra).`
      + pag
      + ' El margen de "hoy" usa el costo de reposición de Kepler, que arrastra compras anteriores'
      + (m?.margen_pct != null ? ` (${m.margen_pct.toFixed(1)}%).` : '.')
      + ' Para decidir esta compra importa la lista —si el proveedor la respeta—; para saber si lo que ya está en el piso pierde, el de hoy.';
  }
  /**
   * La lista del proveedor y lo pagado difieren ≥ 5 % en COSTO: hay que confirmar el precio.
   * La razón de costos sale de los dos márgenes: (1 + m_lista) / (1 + m_pagado) = pagado / lista.
   * Medido 2026-10-02 sobre los 500 SKUs de más venta: mediana 1.0000 (192 cuadran al centavo),
   * p75 1.04. Con un umbral de 2 puntos de margen salía en la MITAD de las filas —ruido normal entre
   * lista y factura—; con 5 % de costo, en 116 de 500, que sí son diferencias para negociar.
   */
  precioDesfasado(r: WorkbookRow): boolean {
    const m = r.signals?.margin;
    if (m?.margen_compra_pct == null || m.margen_pagado_pct == null) return false;
    const razon = (1 + m.margen_compra_pct / 100) / (1 + m.margen_pagado_pct / 100);
    return razon >= 1.05 || razon <= 0.95;
  }
  precioDesfaseTxt(r: WorkbookRow): string {
    const m = r.signals?.margin;
    const p = m?.margen_pagado_pct ?? 0;
    return `confirmar precio: pagado ${p >= 0 ? '+' : ''}${p.toFixed(1)}%`;
  }
  margenTitle(r: WorkbookRow): string {
    const m = r.signals?.margin;
    if (!m) return '';
    const sobreVenta = m.margen_pct != null ? (m.margen_pct / (100 + m.margen_pct)) * 100 : null;
    return 'Margen de hoy SOBRE EL COSTO, el mismo de Compras › Costo estándar: precio de la ficha sin impuesto ÷ costo de '
      + 'reposición − 1, ponderado por la venta de 30 días de cada sucursal.'
      + (m.precio_ficha != null && m.costo_reposicion_base != null
        ? ` Precio de ficha ${this.money(m.precio_ficha)} · costo de reposición ${this.money(m.costo_reposicion_base)} por ${this.etOfBaseNombre(r)}.` : '')
      + (sobreVenta != null ? ` Sobre la venta equivale a ${sobreVenta.toFixed(1)}%.` : '')
      + (m.sucursales_bajo_costo ? ` ⚠️ ${m.sucursales_bajo_costo} sucursal(es) venden BAJO COSTO al precio de hoy.` : '');
  }
  private etOfBaseNombre(r: WorkbookRow): string { return this.etOf(r).base; }
  bajoCosto(r: WorkbookRow): boolean { return (r.signals?.margin?.sucursales_bajo_costo ?? 0) > 0; }
  /** Insignia de la fila: "bajo costo" sólo si ESTA compra también pierde (o no se puede medir). */
  costoFlag(r: WorkbookRow): { txt: string; cls: string } | null {
    const m = r.signals?.margin;
    if (!m) return null;
    const compra = m.margen_compra_pct;
    if (compra != null && compra < 0) return { txt: 'compra bajo costo', cls: 'pr-bflag-bad' };
    if (!this.bajoCosto(r)) return null;
    return compra != null ? { txt: 'costo bajó', cls: '' } : { txt: 'bajo costo', cls: 'pr-bflag-bad' };
  }
  /** Venta perdida de la ventana (las dos fuentes por separado; no se suman). */
  perdida(r: WorkbookRow): { wincaja: number; mostrador: number; total: number } | null {
    const l = r.signals?.lost;
    if (!l) return null;
    const w = l.wincaja.importe, f = l.mostrador.importe_estimado;
    return (w > 0 || l.mostrador.reportes > 0) ? { wincaja: w, mostrador: f, total: w + f } : null;
  }
  perdidaTitle(r: WorkbookRow): string {
    const l = r.signals?.lost;
    if (!l) return '';
    const fecha = (s: string | null) => (s ? s.split('-').reverse().join('/') : '—');
    const partes: string[] = [`Venta perdida desde el ${fecha(l.desde)}.`];
    if (l.wincaja.reportes) {
      const ver = l.wincaja.reportes - l.wincaja.reportes_sin_verificar;
      partes.push(`Faltantes registrados en caja (Wincaja): ${this.money(l.wincaja.importe)} en ${ver} reporte(s) verificados, último el ${fecha(l.wincaja.ultimo_dato)}.`);
      if (l.wincaja.reportes_sin_verificar) {
        partes.push(`${l.wincaja.reportes_sin_verificar} reporte(s) más NO se suman: su importe no cuadra con el precio de la ficha (cantidad e importe en unidades distintas, sobre todo en el CEDIS).`);
      }
    }
    if (l.mostrador.reportes) {
      partes.push(`Reportes de mostrador "agotado" (Tienda › Faltantes): ${l.mostrador.reportes}, ${this.money(l.mostrador.importe_estimado)} estimado, último el ${fecha(l.mostrador.ultimo)}.`);
    }
    partes.push('⚠️ Kepler NO registra faltantes: Wincaja dejó de anotarlos en cada plaza al pasar a Kepler (la última, el 30/09/2026). '
      + 'Que no aparezca venta perdida después de esa fecha no quiere decir que no falte: la única fuente viva es el reporte de mostrador.');
    return partes.join(' ');
  }
  /**
   * `[RA-PEND.1]` Lo que YA se requisó de este SKU por esta misma pantalla, y nadie aprobó todavía.
   * ⛔ No se descuenta del sugerido: una requisición pendiente puede no aprobarse nunca, y restarla
   * dejaría de pedir lo que sí hace falta. Se MUESTRA, que es lo que el comprador necesita para
   * decidir entre volver a pedir o ir a destrabar la que ya existe.
   */
  pendiente(r: WorkbookRow): { cajas: number; documentos: number; dias: number | null } | null {
    const p = r.signals?.pendiente;
    return p && p.cajas > 0 ? { cajas: p.cajas, documentos: p.documentos, dias: p.dias } : null;
  }
  pendienteTitle(r: WorkbookRow): string {
    const p = r.signals?.pendiente;
    if (!p) return '';
    const suc = Object.entries(p.por_sucursal)
      .sort((a, b) => b[1].cajas - a[1].cajas)
      .map(([c, v]) => `${this.sucNom(c)}: ${v.cajas}`).join(' · ');
    const partes = [
      `${p.cajas} caja(s) de este producto ya están en ${p.documentos} requisición(es) SIN APROBAR.`,
    ];
    if (p.desde) {
      partes.push(`La más vieja es del ${p.desde.split('-').reverse().join('/')}${p.dias != null ? ` — ${p.dias} días esperando` : ''}.`);
    }
    if (suc) partes.push(`Por sucursal — ${suc}.`);
    if (p.documentos > 1) {
      partes.push('⚠️ Más de un documento: ya se pidió lo mismo más de una vez. Conviene destrabar las que hay antes de armar otra.');
    }
    // ⚠️ [RA.TR] Esta frase contrastaba "la requisición pendiente NO se descuenta, pero la OC SÍ".
    // La segunda mitad dejó de ser cierta el 2026-10-09 (política `ignorar`), y un contraste con
    // una mitad falsa es peor que no decir nada: afirma que algo más SÍ se está restando.
    partes.push('⛔ El sugerido NO lo descuenta, a propósito: una requisición pendiente no es mercancía comprometida '
      + '—puede no aprobarse nunca— y restarla dejaría de pedir lo que sí hace falta. ⛔ Hoy el motor TAMPOCO descuenta '
      + 'las órdenes de compra abiertas (columna "En camino"), por el mismo motivo: en Kepler la OC se captura al recibir. '
      + 'Las dos columnas se SUMAN a lo que pidas; revísalas antes de armar.');
    return partes.join(' ');
  }

  /** Banderas por sucursal que vienen de las señales: bajo costo y venta perdida. */
  branchSignalFlags(r: WorkbookRow, b: BranchBuy): { txt: string; cls: string; title: string }[] {
    const out: { txt: string; cls: string; title: string }[] = [];
    // `[PQ.95]` El freno, en la sucursal donde aplicó: explica por qué «Pedir» salió chico.
    if (b.fp != null) out.push({ txt: 'fin de pico', cls: '', title: finPicoSucursalTitle(this.sucNom(b.code), b.vta, b.fp, this.etOf(r).mayor) });
    const m = r.signals?.margin?.por_sucursal?.[b.code];
    if (m?.bc) out.push({ txt: 'bajo costo', cls: 'pr-bflag-bad', title: `En ${this.sucNom(b.code)} se vende bajo costo al precio de hoy (margen ${m.m?.toFixed(1) ?? '—'}% sobre costo).` });
    const net = r.signals?.margin?.margen_pct;
    if (m?.m != null && net != null && !m.bc && Math.abs(m.m - net) >= 2) {
      out.push({ txt: `margen ${m.m.toFixed(1)}%`, cls: '', title: `El margen de ${this.sucNom(b.code)} se aparta del de la red (${net.toFixed(1)}%): su precio de ficha o su costo son distintos.` });
    }
    const lw = r.signals?.lost?.wincaja.por_sucursal?.[b.code];
    const lm = r.signals?.lost?.mostrador.por_sucursal?.[b.code];
    const imp = (lw?.importe ?? 0) + (lm?.importe ?? 0);
    if (imp > 0 || (lm?.reportes ?? 0) > 0) {
      out.push({ txt: `perdió ${dineroCorto(imp)}`, cls: 'pr-bflag-warn', title: this.perdidaTitle(r) });
    }
    // `[RA-PEND.1]` La repetición se decide POR SUCURSAL: el mismo SKU puede estar pedido dos veces
    // en Abastos y ninguna en Padre Hidalgo, y una insignia de red sola no dice en cuál capturar.
    const pq = r.signals?.pendiente?.por_sucursal?.[b.code];
    if (pq && pq.cajas > 0) {
      out.push({
        txt: `requisado ${pq.cajas} cj${pq.documentos > 1 ? ` ×${pq.documentos}` : ''}`,
        cls: pq.documentos > 1 ? 'pr-bflag-bad' : 'pr-bflag-pend',
        title: this.pendienteTitle(r),
      });
    }
    // `[RA.45D]` El tope de 45 días. Va como insignia y no como nota al pie porque es la única
    // señal de la pantalla que EXPLICA UN NÚMERO MÁS CHICO: sin ella, el comprador ve un sugerido
    // que no cuadra con la cobertura que conoce y lo sube a mano, que es justo lo que la regla
    // viene a evitar. `sin_medir` NO se pinta: no se tocó nada, no hay nada que explicar.
    if (b.tope === 'recortado') {
      out.push({ txt: `tope ${TOPE_COBERTURA_DIAS} d`, cls: 'pr-bflag-pend', title: this.topeTitle(b) });
    } else if (b.tope === 'ya_pasa_sin_pedir' || b.tope === 'no_cabe') {
      out.push({ txt: 'no pedir', cls: 'pr-bflag-bad', title: this.topeTitle(b) });
    }
    return out;
  }

  /**
   * `[RA.45D]` La frase del tope. Sale del mismo helper puro que decidió el recorte, así que no
   * puede describir otra cosa que lo que pasó.
   */
  topeTitle(b: BranchBuy): string {
    return textoTope(
      { cajas: b.seed, unit: b.seedUnit, sugerido: b.sugeridoCrudo, dias: b.diasTope, diasHoy: this.diasHoy(b), motivo: b.tope },
      TOPE_COBERTURA_DIAS,
    );
  }

  // ── [RA-PRO.65] V30d / MÁX y la PELÍCULA DE 12 MESES ─────────────────
  /** Celda "V30d / Máx": cuánto vende en 30 días contra el máximo dinámico de ese almacén. */
  vtaMaxTitle(b: BranchBuy): string {
    const mx = b.mx == null ? 'sin máximo (no tiene política de reorden)' : `máximo ${b.mx.toFixed(1)} cajas`;
    return `Venta 30 d: ${b.vta.toFixed(1)} cajas · ${mx}. Clic para ver la venta por mes.`;
  }
  readonly monthly = signal<{ key: string; title: string; mx: number | null; vta: number | null; loading: boolean; error: boolean; data: MonthlySalesResponse | null } | null>(null);
  private readonly monthlyCache = new Map<string, MonthlySalesResponse>();
  private monthlyKey: string | null = null;
  onMonthlyHide(): void { this.monthlyKey = null; this.volverFoco(); }
  openMonthly(ev: Event, r: WorkbookRow, b: BranchBuy | null, op: Popover): void {
    this.recordarFoco();
    const code = b?.code ?? null;
    const key = r.product_id + '|' + (code ?? 'RED');
    const target = ev.currentTarget as HTMLElement;
    // Mismo indicador otra vez = cerrar (como un globo normal).
    if (this.monthlyKey === key && op.overlayVisible()) { op.hide(); this.monthlyKey = null; return; }
    this.monthlyKey = key;
    const title = `${r.sku} · ${code ? this.sucNom(code) : 'toda la red'}`;
    const cached = this.monthlyCache.get(key);
    // `vta` = lo que muestra la columna V30d (demanda x 30). Viaja al globo para poder mostrar las
    // DOS medidas: sin eso, el globo decia 1.1 al lado de una celda que decia 0.8 (medido en
    // pantalla el 2026-10-02 con el 95436 en Canindo) y parecia un error, no dos medidas distintas.
    this.monthly.set({ key, title, mx: b?.mx ?? null, vta: b?.vta ?? null, loading: !cached, error: false, data: cached ?? null });
    if (op.overlayVisible()) { op.hide(); setTimeout(() => op.show(ev, target)); } else op.show(ev, target);
    if (cached) return;
    this.api.monthlySales(r.product_id, code ?? undefined).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => {
        this.monthlyCache.set(key, d);
        if (this.monthly()?.key === key) this.monthly.update((m) => m && ({ ...m, loading: false, data: d }));
      },
      error: () => { if (this.monthly()?.key === key) this.monthly.update((m) => m && ({ ...m, loading: false, error: true })); },
    });
  }
  /** Los últimos 13 meses (12 cerrados + el en curso) con su mismo mes del año anterior. */
  monthlyBars(): { mes: string; label: string; venta: number; cajas: number | null; parcial: boolean; ly: number; lyCajas: number | null; actual: boolean }[] {
    const d = this.monthly()?.data;
    if (!d) return [];
    const by = new Map(d.months.map((m) => [m.mes, m]));
    const now = new Date();
    // Tipado explícito: un `[]` suelto es "arreglo que evoluciona" y el chequeo de check:pantalla
    // (TS2345, «not assignable to never») no lo sigue.
    const out: ReturnType<ComprasPedidoRealComponent['monthlyBars']> = [];
    const MESES =['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    for (let i = 12; i >= 0; i--) {
      const dt = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const k = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const kl = `${dt.getFullYear() - 1}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const m = by.get(k), l = by.get(kl);
      out.push({
        mes: k, label: MESES[dt.getMonth()] + (dt.getMonth() === 0 ? ` ${String(dt.getFullYear()).slice(2)}` : ''),
        venta: m?.venta ?? 0, cajas: m ? m.cajas : 0, parcial: !!m?.cajas_parcial,
        ly: l?.venta ?? 0, lyCajas: l ? l.cajas : null, actual: i === 0,
      });
    }
    return out;
  }
  /** Altura de barra en % del mes más alto de la ventana (este año o el anterior). */
  barPct(v: number): number {
    const max = Math.max(1, ...this.monthlyBars().flatMap((b) => [b.venta, b.ly]));
    return Math.round((v / max) * 100);
  }
  hasPartialMonths(): boolean { return this.monthlyBars().some((b) => b.parcial) || !!this.monthly()?.data?.window?.v30_parcial; }
  lyMotivo(m: string | null | undefined): string {
    return m === 'peldano_no_medido' ? 'el año anterior no tiene la unidad medida' : 'sin venta registrada el año anterior';
  }

  // [RA-PRO.51] El redondeo del sugerido vive en `../pedido-redondeo` (probado sin montar Angular,
  // y con guardia contra `uxc = 0` que la versión embebida no tenía). Ver `roundSeed`.

  /**
   * Rótulo de la unidad nativa, para la celda.
   *
   * ⚠️ 65 de las 552 celdas marcadas traen un rótulo que es un NÚMERO ('500', '250'): Kepler ahí
   * no guarda el nombre de la unidad sino el GRAMAJE de la bolsa. Concatenarlo sin más daba
   * "298 500", que no se lee como nada. En ese caso la cantidad va con "u" y el gramaje queda en
   * el tooltip, que es donde cabe la explicación completa.
   */
  private natLabel(raw: string | undefined): string {
    const v = (raw || '').trim();
    if (!v) return 'u';
    return /^[\d.]+$/.test(v) ? 'u' : v.toLowerCase();
  }
  bRungTitle(b: BranchBuy): string {
    // Acá sí entra el gramaje completo: el tooltip tiene lugar para decir "unidades de 500".
    const u = /^[\d.]+$/.test(b.natuRaw) ? `unidades de ${b.natuRaw}` : b.natu;
    const dir = b.rung === 'x1_inflada'
      ? 'el divisor de cajas es más chico de lo que el costo justifica (la valuación saldría inflada)'
      : 'el divisor de cajas es más grande de lo que el costo justifica (la valuación saldría corta)';
    return `No se puede convertir a cajas ni pedir acá: ${dir}. Lo que sí es verdad: hay `
      + `${b.nat.toLocaleString('es-MX')} ${u} en este almacén. Restar demanda − existencia `
      + 'mezclaría peldaños y el sugerido saldría mal. Se compara el divisor contra lo que se pagó '
      + 'por unidad de stock; el detalle está en la bandeja de hallazgos.';
  }

  /**
   * `[PQ.79]` ¿Ninguna sucursal del renglón se pudo calcular? Entonces sus totales NO son cero: no se
   * midieron, y se pintan «—». Caso real (2026-11-05, 59059 NARANJA BOLI CHICO): las 5 sucursales con
   * peldaño en contra y la pantalla decía «0 cj · $0 · Exist. red 0» con 939 paquetes en la red.
   */
  sinCalcular(r: WorkbookRow): boolean {
    const bs = this.branchBuys(r);
    return bs.length > 0 && bs.every((b) => !!b.rung);
  }
  /** `[PQ.80]` Lo PEDIDO es «—» sólo si no se calculó Y nadie capturó a mano: lo capturado es un hecho. */
  pedidoSinCalcular(r: WorkbookRow): boolean { return this.sinCalcular(r) && !(this.sumCajas(r) > 0); }
  sinCalcularTitle(r: WorkbookRow): string {
    const bs = this.branchBuys(r);
    const n = bs.filter((b) => b.rung).length;
    if (!n) return '';
    const cuales = n === bs.length ? `Ninguna de las ${n} sucursales` : `${n} de ${bs.length} sucursales no`;
    return `${cuales} se pudo calcular: el divisor de cajas no cuadra con lo que se pagó por unidad. `
      + 'No es cero: la existencia está en su unidad suelta dentro del desglose. Suele ser una entrada '
      + 'de compra capturada en otra unidad en Kepler (piezas como paquetes).';
  }

  /** Existencia de RED en cajas = Σ de las sucursales con el peldaño verificado (U.2). */
  exisRed(r: WorkbookRow): number {
    return this.branchBuys(r).reduce((s, b) => s + (b.rung ? 0 : b.exis), 0);
  }
  exisRedTitle(r: WorkbookRow): string {
    const n = r.almacenes_sin_valuar || 0;
    if (!n) return 'Existencia sumada de todas las sucursales, en cajas. El desglose está al abrir la fila.';
    return `Suma sólo las sucursales con el peldaño de unidad verificado. ${n} `
      + `${n === 1 ? 'almacén queda' : 'almacenes quedan'} fuera porque su divisor de cajas no cuadra `
      + 'con lo que se pagó: ahí la existencia se muestra en su unidad suelta, dentro del desglose.';
  }

  // ── cantidad editable POR SUCURSAL ───────────────────────────────────
  // Canónico = CAJAS, siempre. El selector cj/pz del renglón sólo cambia cómo se escribe: los días
  // de inventario y el valor se calculan con las cajas, así que nunca se mezclan unidades.
  private readonly buyQty = signal<Record<string, number>>({});                  // 'pid|code' → CAJAS
  // [RA-PRO.70] La unidad de captura se guarda como su FACTOR en unidades base (1 = la base, uxc =
  // la mayor, 10 = el paquete de KINDER…): así sirve para artículos de 1, 2 o 3 unidades.
  private readonly buyUnit = signal<Record<string, number>>({});
  private bk(pid: string, code: string): string { return pid + '|' + code; }

  /** Cantidad en CAJAS: lo que el usuario escribió, o el sugerido del motor si no tocó nada. */
  qtyOf(r: WorkbookRow, b: BranchBuy): number {
    const ov = this.buyQty()[this.bk(r.product_id, b.code)];
    // [PQ.80] Con el peldano en contra no hay sugerido, pero lo que el comprador escribe SÍ cuenta.
    if (b.rung) return ov ?? 0;
    return ov === undefined ? b.seed : ov;
  }
  /** Factor (en unidades base) de la unidad en que se captura el renglón. */
  unitOfBranch(r: WorkbookRow, b: BranchBuy): number {
    const elegida = this.buyUnit()[this.bk(r.product_id, b.code)];
    if (elegida !== undefined && this.escOf(r).some((u) => u.factor === elegida)) return elegida;
    // Sin elección del usuario, se captura en la unidad en que vino propuesto el sugerido:
    // cajas cerradas (la mayor) o, si no llega a media caja, la base.
    return b.seedUnit === 'pieza' ? 1 : (Number(r.uxc) || 1);
  }
  setUnitBranch(r: WorkbookRow, b: BranchBuy, factor: number): void {
    this.buyUnit.update((m) => ({ ...m, [this.bk(r.product_id, b.code)]: factor }));
    this.soltarUnidadTraspaso(r, b.code);
  }
  /** La unidad en que se captura el renglón (para rótulos). */
  unitLabelBranch(r: WorkbookRow, b: BranchBuy): string {
    const f = this.unitOfBranch(r, b);
    return this.escOf(r).find((u) => u.factor === f)?.abr ?? this.etOf(r).mayor;
  }
  /** Factor cajas → unidad de captura del renglón: cuántas de ESA unidad trae una caja. */
  private bFactor(r: WorkbookRow, b: BranchBuy): number {
    return (Number(r.uxc) || 1) / (this.unitOfBranch(r, b) || 1);
  }
  dispOf(r: WorkbookRow, b: BranchBuy): number { return this.qtyOf(r, b) * this.bFactor(r, b); }
  setDispOf(r: WorkbookRow, b: BranchBuy, v: number | string): void {
    const cajas = Math.max(0, Number(v) || 0) / (this.bFactor(r, b) || 1);
    this.buyQty.update((m) => ({ ...m, [this.bk(r.product_id, b.code)]: cajas }));
    if (cajas > 0) this.marcarAlEditar(r);
    this.marcarSucio();
  }

  /**
   * `[RA-UX.3]` **Escribir una cantidad MARCA el producto.**
   *
   * La requisición y el PDF globales sólo toman lo marcado (`selRows`). Antes, editar no marcaba:
   * si ya había algo marcado, el aviso «marca los productos…» desaparecía y lo que se escribía en
   * un producto sin marcar se quedaba fuera del pedido sin que nada lo dijera. Escribir una
   * cantidad es la declaración más clara de «esto lo quiero pedir». Desmarcar sigue siendo posible
   * y lo que quede escrito sin marcar se avisa en la barra (`sinMarcar`).
   */
  private marcarAlEditar(r: WorkbookRow): void {
    if (this.quitados().has(r.product_id)) this.quitados.update((q) => { const n = new Set(q); n.delete(r.product_id); return n; });
    if (this.selected().has(r.product_id)) return;
    this.rowCache.update((m) => new Map(m).set(r.product_id, r));   // sobrevive al cambio de página
    this.selected.update((s) => new Set(s).add(r.product_id));
  }

  /** `[RA-UX.3]` Productos con alguna cantidad escrita > 0 que NO están marcados. */
  readonly sinMarcar = computed<{ total: number; cargados: number } | null>(() => {
    const sel = this.selected();
    const q = this.quitados();   // [RA-UX.9] lo que la persona sacó a propósito no se le reclama
    const known = this.knownRows();
    const pids = this.pidsEscritos();
    let total = 0, cargados = 0;
    for (const pid of pids) {
      if (sel.has(pid) || q.has(pid)) continue;
      total++;
      if (known.has(pid)) cargados++;
    }
    return total ? { total, cargados } : null;
  });
  /** Productos con cantidad escrita > 0 (las llaves de `buyQty` son `producto|sucursal`). */
  private pidsEscritos(): Set<string> {
    const out = new Set<string>();
    for (const [k, v] of Object.entries(this.buyQty())) {
      if (Number(v) > 0) out.add(k.slice(0, k.lastIndexOf('|')));
    }
    return out;
  }
  /** Marca los escritos-sin-marcar que esta consulta tiene cargados (los demás no se pueden armar). */
  marcarEscritos(): void {
    const known = this.knownRows();
    const s = new Set(this.selected());
    const cache = new Map(this.rowCache());
    for (const pid of this.pidsEscritos()) {
      const r = known.get(pid);
      if (r) { s.add(pid); cache.set(pid, r); }
    }
    this.rowCache.set(cache);
    this.selected.set(s);
    this.quitados.set(new Set());
  }

  // ── `[RA-UX.9]` LA REQUISICIÓN EN ARMADO (el carrito) ─────────────────────────────────────
  // Era un botón «Requisición» por producto que GENERABA al instante una requisición sólo de
  // ese producto, y aparte una casilla por fila que alimentaba «Requisiciones (N)» de la barra:
  // dos caminos para lo mismo, y el obvio (el botón grande del desglose) era el que partía el
  // pedido en lotes sueltos. Ahora hay UNO: el producto se agrega a la requisición en armado y
  // todo se genera junto. La casilla de la fila y el botón del desglose son la misma cosa.
  //
  // ⚠️ El carrito ES `selected` (+ `rowCache`): no se inventa otra estructura. Lo que se genera,
  // se exporta y se imprime sigue saliendo de `selRows()`, como antes.

  readonly carritoAbierto = signal(false);
  /**
   * Lo que la persona QUITÓ a propósito. No es un estado de negocio: sólo apaga el aviso de
   * «escrito y no está en la requisición» para lo que ella misma sacó — ese aviso es para lo que
   * se quedó afuera SIN querer (un borrador recuperado), y gritarle por su propia decisión le
   * enseña a ignorarlo.
   */
  private readonly quitados = signal<Set<string>>(new Set());

  agregarARequisicion(r: WorkbookRow): void { this.marcarAlEditar(r); this.guardarBorrador(); }
  quitarDeRequisicion(pid: string): void {
    const s = new Set(this.selected()); s.delete(pid); this.selected.set(s);
    this.quitados.update((q) => new Set(q).add(pid));
    this.queryEligible.set(null);   // «todo agregado» ya no describe la requisición
    this.guardarBorrador();
  }
  /** Vaciar es destructivo para la requisición (no para las cantidades): pregunta. */
  pedirVaciar(): void {
    const n = this.selected().size;
    this.confirm.confirm({
      header: '¿Vaciar la requisición?',
      message: `Se quitan ${n === 1 ? '1 producto' : n + ' productos'}. Las cantidades que escribiste se conservan: puedes volver a agregarlos.`,
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: 'Sí, vaciar', rejectLabel: 'Seguir armando',
      acceptButtonStyleClass: 'p-button-danger', rejectButtonStyleClass: 'p-button-text',
      defaultFocus: 'reject',
      accept: () => { this.clearSel(); this.carritoAbierto.set(false); },
    });
  }
  generarDesdeCarrito(): void { this.carritoAbierto.set(false); this.buildReq(); }

  /**
   * La requisición en armado, por proveedor. Cada producto con lo que de verdad lleva (cajas, $,
   * sucursales con cantidad y traspaso) — la misma cuenta que usa `buildReq`, no otra.
   * `entran` cuenta lo que tiene algo que generar: un producto marcado y en cero no genera nada.
   */
  readonly carrito = computed(() => {
    this.tickN();   // los traspasos editan `URow.qty` en sitio y avisan con tick()
    const minimos = new Map(this.minimosFaltantes().map((m) => [m.id, m]));
    type Item = { r: WorkbookRow; cajas: number; valor: number; traspaso: number; sucursales: number; entra: boolean; pendiente: boolean; costo: string | null; sinConfirmar: boolean; seCaptura: boolean };
    const grupos = new Map<string, { id: string; nombre: string; items: Item[]; cajas: number; valor: number; sinCosto: number; porElegir: boolean; minimo: string | null }>();
    let valor = 0, traspaso = 0, entran = 0, pendientes = 0, porCompletar = 0;
    const rows = this.selRows();
    for (const r of rows) {
      const cajas = this.sumCajas(r);
      const v = this.sumValorCI(r);   // [PQ.162] lo que se va a pagar
      const tr = this.prodTr(r.product_id);
      const sucursales = this.branchBuys(r).filter((b) => this.qtyOf(r, b) > 0).length;
      const entra = cajas > 0 || tr > 0;
      // [PQ.203] Sin proveedor o sin costo no hay importe que sumar: se cuenta aparte.
      const ca = cajas > 0 && this.comprarA.abierta(r) ? this.resumenComprarA(r) : null;
      const pendiente = !!ca && ca.estado !== 'ok';
      // Lo que se captura a mano se queda arriba aunque ya tenga su costo: así no brinca al teclearlo y se puede revisar.
      const seCaptura = !!ca && (pendiente || ca.motivo != null);
      if (ca?.estado === 'falta' || ca?.estado === 'sin_proveedor') porCompletar++;
      const prov = this.provDe(r);
      const id = prov?.id || 'none';
      let g = grupos.get(id);
      if (!g) {
        const m = minimos.get(id);
        const porElegir = !prov && this.comprarA.abierta(r);
        g = { id, nombre: prov?.name || (porElegir ? 'Falta elegir proveedor' : 'Sin proveedor'), items: [], cajas: 0, valor: 0, sinCosto: 0, porElegir, minimo: m ? this.textoMinimo(m) : null };
        grupos.set(id, g);
      }
      g.items.push({ r, cajas, valor: v, traspaso: tr, sucursales, entra, pendiente, seCaptura,
        costo: ca && !seCaptura ? textoCosto(ca) : null, sinConfirmar: !!ca && !seCaptura && !ca.confirmado });
      g.cajas += cajas;
      if (pendiente) { pendientes++; g.sinCosto++; } else { g.valor += v; valor += v; }
      traspaso += tr; if (entra) entran++;
    }
    // Lo que se captura, primero y por nombre: con el importe, cada costo tecleado movería la lista.
    const cap = (g: { items: Item[] }) => Number(g.items.some((i) => i.seCaptura));
    const lista = [...grupos.values()].sort((a, b) => cap(b) - cap(a) || Number(b.porElegir) - Number(a.porElegir)
      || (cap(a) ? a.nombre.localeCompare(b.nombre) : b.valor - a.valor));
    for (const g of lista) g.items.sort((a, b) => Number(b.seCaptura) - Number(a.seCaptura)
      || (a.seCaptura ? a.r.nombre.localeCompare(b.r.nombre) : b.valor - a.valor));
    return { grupos: lista, productos: rows.length, proveedores: lista.filter((g) => !g.porElegir).length, valor, traspaso, entran, pendientes, porCompletar };
  });
  readonly carritoSub = computed(() => {
    const c = this.carrito();
    if (!c.productos) return null;
    return `${c.productos} producto${c.productos === 1 ? '' : 's'} · ${c.proveedores} proveedor${c.proveedores === 1 ? '' : 'es'} · comprar ${this.money(c.valor)} con impuestos`
      + (c.traspaso > 0 ? ` · traspaso ${this.money(c.traspaso)} con impuestos` : '')
      + (c.pendientes ? ` · ${c.pendientes} sin proveedor o costo` : '');
  });

  /**
   * Días de inventario con lo que se pida: (existencia + pedido) ÷ (venta 30 d ÷ 30.4).
   * 30.4 es el convenio de días del mes que ya usa el comprador en su Excel.
   * Sin venta NO hay cobertura que calcular → null, que la pantalla pinta "—". Un 0 se leería
   * "urge" y un número enorme se leería "sobra"; las dos serían mentira.
   */
  diasInv(r: WorkbookRow, b: BranchBuy): number | null { return diasInventario(b.exis, b.vta, this.qtyOf(r, b), !!b.rung); }
  diasLabel(d: number | null): string {
    if (d == null) return '—';
    return d >= 999 ? '+999 d' : `${Math.round(d)} d`;
  }
  diasTitle(r: WorkbookRow, b: BranchBuy): string {
    if (b.rung) return 'No se puede calcular: el peldaño de unidad de este almacén no está verificado.';
    if (!(b.vta > 0)) return 'Sin venta en los últimos 30 días en esta sucursal: no hay cobertura que calcular.';
    const q = this.qtyOf(r, b);
    const base = `(${b.exis.toFixed(1)} de existencia + ${q.toFixed(1)} de pedido) ÷ (${b.vta.toFixed(1)} de venta 30 d ÷ 30.4 días)`;
    // `[RA.45D]` Si el comprador subió la cantidad a mano por encima del tope, se le dice acá — el
    // tope gobierna lo que el motor SUGIERE, no prohíbe capturar. Pero un número que pasa la regla
    // sin decirlo es peor que no tener regla.
    const d = this.diasInv(r, b);
    if (d != null && d > TOPE_COBERTURA_DIAS) {
      return `${base}. ⚠️ Queda con ${Math.round(d)} días, por encima del tope de ${TOPE_COBERTURA_DIAS}.`;
    }
    return base;
  }

  // ── totales del renglón de producto (los de arriba) ──────────────────
  // Son la SUMA VIVA del desglose: es lo que hace que la columna Σ Ped. y el $ Pedido digan lo
  // mismo que se va a ordenar. Antes venían del servidor y no se movían al editar.
  sumCajas(r: WorkbookRow): number { return this.branchBuys(r).reduce((s, b) => s + this.qtyOf(r, b), 0); }
  sumPiezas(r: WorkbookRow): number { return this.sumCajas(r) * (Number(r.uxc) || 1); }
  sumValor(r: WorkbookRow): number { return this.branchBuys(r).reduce((s, b) => s + this.qtyOf(r, b) * this.ccOf(r, b), 0); }
  /**
   * `[PQ.162]` Lo que se va a PAGAR (Edgar, 2026-11-27: «se paga con impuestos… para no sobrecomprar»):
   * el valor de cada sucursal más el IVA y el IEPS de su ficha en Kepler, con la fórmula con que la OC
   * arma su total. `sumValor` se queda SIN: es lo que se guarda en la requisición, lo que Kepler escribe
   * en el renglón y contra lo que se mide el mínimo del proveedor (capturado sin saber su base).
   */
  valorCI(r: WorkbookRow, b: BranchBuy): number { return conImpuestos(this.qtyOf(r, b) * this.ccOf(r, b), b.imp); }

  // ── `[PQ.203]` A QUIÉN SE LE COMPRA (sólo las líneas encendidas) ─────────────
  /** El costo de caja del renglón, sin impuestos: el del proveedor elegido. Mientras falta, el de la mesa (y no se genera). */
  ccOf(r: WorkbookRow, b: BranchBuy): number {
    if (!this.comprarA.abierta(r)) return b.cc;
    const c = this.comprarA.costo(r.product_id, this.whIdByCode().get(b.code));
    return c.estado === 'ok' ? c.costo : b.cc;
  }
  /** De dónde sale el costo de `ccOf`: lo dice el PDF. */
  private origenCosto(r: WorkbookRow, b: BranchBuy): OrigenCosto {
    const c = this.comprarA.abierta(r) ? this.comprarA.costo(r.product_id, this.whIdByCode().get(b.code)) : null;
    return c?.estado === 'ok' ? c.fuente : 'ficha';
  }
  /** A nombre de quién sale la compra. `null` = sin proveedor, o falta elegirlo. */
  provDe(r: WorkbookRow): ProveedorRef | null {
    if (this.comprarA.abierta(r)) return this.comprarA.proveedor(r.product_id);
    return r.supplier_id ? { id: r.supplier_id, name: r.supplier_name || '' } : null;
  }
  /** El elegido, cuando no es la línea. */
  otroProveedor(r: WorkbookRow): ProveedorRef | null {
    const p = this.comprarA.abierta(r) ? this.comprarA.proveedor(r.product_id) : null;
    return p && p.id !== r.supplier_id ? p : null;
  }
  /** Sin elegir todavía no va a nadie: no cuenta para el pedido típico de la línea. */
  private vaASuLinea(r: WorkbookRow): boolean { return this.provDe(r)?.id === r.supplier_id; }
  /** Con cantidad, juzga esas sucursales; sin ella, todas: el costo se puede ver antes de pedir. */
  resumenComprarA(r: WorkbookRow): ResumenComprarA {
    const bs = this.branchBuys(r), con = bs.filter((b) => this.qtyOf(r, b) > 0), ids = this.whIdByCode();
    return resumir((con.length ? con : bs).map((b) => this.comprarA.costo(r.product_id, ids.get(b.code))));
  }
  private readonly proveedoresTodos = computed<ProveedorRef[]>(() => (this.filters()?.suppliers ?? []).map((s) => ({ id: s.id, name: s.name })));
  /** Se arma una vez por lectura: el selector reinicia su lista si recibe otro arreglo en cada vuelta. */
  private readonly opcionesMap = computed(() => {
    const m = new Map<string, GrupoProveedores[]>();
    for (const r of this.filasComprarA()) m.set(r.product_id, this.comprarA.opciones(r, this.proveedoresTodos()));
    return m;
  });
  private readonly sinOpciones: GrupoProveedores[] = [];
  opcionesComprarA(r: WorkbookRow): GrupoProveedores[] { return this.opcionesMap().get(r.product_id) ?? this.sinOpciones; }
  /** Los productos de una línea encendida que están abiertos o en la requisición: los únicos de los que se pide el dato. */
  private readonly filasComprarA = computed(() => {
    const sel = this.selected(), ab = this.wbOpen();
    return [...this.knownRows().values()].filter((r) => (sel.has(r.product_id) || ab.has(r.product_id)) && this.comprarA.abierta(r));
  });
  private readonly pideComprarA = effect(() => {
    const ids = this.whIdByCode(), pares: { product_id: string; warehouse_id: string }[] = [];
    for (const r of this.filasComprarA()) {
      for (const b of this.branchBuys(r)) { const w = ids.get(b.code); if (w) pares.push({ product_id: r.product_id, warehouse_id: w }); }
    }
    if (pares.length) this.comprarA.pedir(pares);
  });

  private buscarProveedor(grupos: readonly GrupoProveedores[], id: string): ProveedorRef | null {
    for (const g of grupos) { const x = g.items.find((i) => i.value === id); if (x) return { id, name: x.label }; }
    return null;
  }
  elegirProveedor(r: WorkbookRow, id: string, enRequisicion = false): void {
    const p = this.buscarProveedor(this.opcionesComprarA(r), id);
    if (!p) return;
    this.comprarA.elegir([r.product_id], p);
    this.cambiando.set(null);
    this.marcarSucio();
    // En la requisición el producto se muda al grupo del elegido: el foco se va con él, y si falta el costo, ahí.
    const costo = this.resumenComprarA(r).estado === 'falta' ? '-c' : '';
    if (enRequisicion) afterNextRender(() => document.getElementById('cax-' + r.product_id + costo)?.focus(), { injector: this.injector });
  }
  /** El producto completo que la persona abrió para cambiarle el proveedor. */
  private readonly cambiando = signal<string | null>(null);
  editaProveedor(r: WorkbookRow): boolean { return this.cambiando() === r.product_id; }
  cambiarProveedor(r: WorkbookRow): void {
    this.cambiando.set(r.product_id);
    afterNextRender(() => document.getElementById('cax-' + r.product_id)?.focus(), { injector: this.injector });
  }
  /** Lleva al siguiente producto sin proveedor o sin costo; si ya no hay, al botón de generar. */
  irAlQueFalta(desde?: string): void {
    if (!this.carritoAbierto()) this.abrirCarrito();
    // Espera a que se pinte y a que el cajón, al abrirse, termine de tomar el foco.
    afterNextRender(() => setTimeout(() => {
      const items = this.carrito().grupos.flatMap((g) => g.items);
      const i = desde ? items.findIndex((x) => x.r.product_id === desde) : -1;
      const sig = [...items.slice(i + 1), ...items.slice(0, i + 1)].find((x) => x.pendiente);
      const id = sig && 'cax-' + sig.r.product_id;
      const el = sig ? document.getElementById(id + '-c') ?? document.getElementById(id!) : document.querySelector<HTMLElement>('.pr-cart-generar button');
      el?.focus();
      el?.scrollIntoView?.({ block: 'center' });
    }), { injector: this.injector });
  }
  capturarCosto(r: WorkbookRow, monto: number | null): void { this.comprarA.capturar(r.product_id, monto); this.marcarSucio(); }

  /** Lo que se está preguntando en «comprar todo a»: si la persona dice que no, el selector regresa a lo que había. */
  private readonly ordenEnDuda = signal<{ linea: string; id: string } | null>(null);
  readonly ordenesCompletas = computed(() => {
    const m = new Map<string, WorkbookRow[]>();
    for (const r of this.selRows()) if (r.supplier_id && this.comprarA.abierta(r)) (m.get(r.supplier_id) ?? m.set(r.supplier_id, []).get(r.supplier_id)!).push(r);
    const duda = this.ordenEnDuda();
    return [...m].map(([id, rs]) => {
      const provs = new Set(rs.map((r) => this.comprarA.proveedor(r.product_id)?.id ?? null));
      return {
        id, nombre: rs[0].supplier_name || '', productos: rs.length, opciones: this.comprarA.opcionesDeLinea(rs[0], this.proveedoresTodos()),
        valor: duda?.linea === id ? duda.id : provs.size === 1 ? [...provs][0] : null,
      };
    });
  });
  /** D57 y su escenario 17: reemplazar lo elegido producto por producto se pregunta antes. */
  elegirOrdenCompleta(linea: string, id: string): void {
    const o = this.ordenesCompletas().find((x) => x.id === linea);
    const p = o && this.buscarProveedor(o.opciones, id);
    if (!p) return;
    const pids = this.selRows().filter((r) => r.supplier_id === linea).map((r) => r.product_id);
    const cambia = pids.filter((pid) => { const e = this.comprarA.loEligio(pid); return !!e && e.id !== id; }).length;
    const aplicar = () => { this.ordenEnDuda.set(null); this.comprarA.elegir(pids, p); this.marcarSucio(); };
    // Todos al mismo, elegidos juntos: no hay trabajo por producto que perder.
    if (!cambia || new Set(pids.map((pid) => this.comprarA.loEligio(pid)?.id)).size === 1) { aplicar(); return; }
    this.ordenEnDuda.set({ linea, id });
    this.confirm.confirm({
      header: '¿Cambiar de proveedor todos los productos?',
      message: `Ya elegiste otro proveedor en ${cambia === 1 ? '1 producto' : cambia + ' productos'}. Se reemplaza por ${p.name}.`,
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: 'Cambiar todos', rejectLabel: 'Dejar como está', rejectButtonStyleClass: 'p-button-text', defaultFocus: 'reject',
      accept: aplicar, reject: () => this.ordenEnDuda.set(null),
    });
  }
  sumValorCI(r: WorkbookRow): number { return this.branchBuys(r).reduce((s, b) => s + this.valorCI(r, b), 0); }
  cajaCI(r: WorkbookRow): number { return conImpuestos(Number(r.caja_cost) || 0, r.imp); }
  /** `[PQ.162]` Alguna sucursal con pedido no tiene tasa en Kepler: su monto va sin impuestos y se dice. */
  sinTasa(r: WorkbookRow): boolean { return this.branchBuys(r).some((b) => this.qtyOf(r, b) > 0 && b.imp == null); }
  /** `[PQ.162]` La tasa de un renglón de la requisición: la de la celda de su almacén, o la del producto. */
  private impDe(productId: string, warehouseId?: string | null): number | null | undefined {
    const row = this.knownRows().get(productId);
    if (!row) return undefined;
    const code = warehouseId ? this.whCode().get(warehouseId) : undefined;
    const c = code ? row.cells?.[code]?.imp : undefined;
    return c != null ? Number(c) : (row.imp != null ? Number(row.imp) : null);
  }

  // ── cejitas del desglose ─────────────────────────────────────────────
  private readonly detTab = signal<Record<string, 'buy' | 'tr'>>({});
  tabOf(pid: string): 'buy' | 'tr' { return this.detTab()[pid] ?? 'buy'; }
  setTab(pid: string, t: 'buy' | 'tr'): void { this.detTab.update((m) => ({ ...m, [pid]: t })); }
  /** Sólo los traspasos del producto (la cejita de traspasos queda como estaba). */
  // `[RA-PERF.7]` Lee del índice (`trasMap`), no vuelve a filtrar `urows` en cada llamada.
  // Devolver SIEMPRE la MISMA referencia cuando está vacío evita que el `@for` del template
  // se reconstruya en cada pasada por recibir un arreglo nuevo que contiene lo mismo: nada.
  trasRows(pid: string): URow[] { return this.trasMap().get(pid) ?? SIN_FILAS; }

  /** code → warehouse_id, para armar la requisición desde las celdas (que vienen por código). */
  private readonly whIdByCode = computed(() => {
    const m = new Map<string, string>();
    for (const w of this.filters()?.warehouses ?? []) m.set(w.code, w.id);
    return m;
  });

  // ── RA-PRO.48 — ZONA DE COMPRA y ENTREGA (directo a la sucursal vs consolidado en un CEDIS) ──
  // La zona y la bandera de CEDIS salen de la TABLA (`purchase_zone` / `is_purchase_hub`, mig
  // 20260910120000), no de un mapa de códigos acá: dar de alta un almacén o mover el CEDIS de una
  // zona tiene que ser editar un dato, no tocar y desplegar código. Es la regla que el propio
  // workbook declara ("Cero códigos hardcodeados").

  /** Metadatos por código de almacén: nombre, zona de compra, si es CEDIS y su orden. */
  private readonly whMeta = computed(() => {
    const m = new Map<string, { name: string; zone: string; hub: boolean; order: number }>();
    for (const w of this.filters()?.warehouses ?? []) {
      m.set(w.code, {
        name: w.name,
        zone: (w.purchase_zone || '').trim() || 'Sin zona',
        hub: !!w.is_purchase_hub,
        order: w.display_order == null ? 98 : Number(w.display_order),
      });
    }
    return m;
  });
  /** Los CEDIS donde se puede consolidar una compra, en el orden en que se muestran los almacenes. */
  readonly cedisList = computed(() => (this.filters()?.warehouses ?? [])
    .filter((w) => w.is_purchase_hub)
    .map((w) => ({ code: w.code, name: w.name, order: w.display_order == null ? 98 : Number(w.display_order) }))
    .sort((a, b) => a.order - b.order || a.code.localeCompare(b.code)));
  /** El CEDIS de una zona (el almacén marcado como hub dentro de ella). */
  private hubOfZone(zone: string): { code: string; name: string; order: number } | null {
    for (const w of this.filters()?.warehouses ?? []) {
      if (w.is_purchase_hub && ((w.purchase_zone || '').trim() || 'Sin zona') === zone) {
        return { code: w.code, name: w.name, order: w.display_order == null ? 98 : Number(w.display_order) };
      }
    }
    return null;
  }

  /**
   * Los renglones del producto, agrupados por ZONA. Dentro de cada zona siguen ordenados por venta
   * (la regla del desglose); las zonas se ordenan por el `display_order` de su CEDIS — así, mover
   * una zona de lugar es editar ese campo desde el admin, sin tocar esto.
   */
  private readonly branchZoneMap = computed(() => {
    const meta = this.whMeta();
    const m = new Map<string, ZoneGroup[]>();
    for (const [pid, rows] of this.branchBuyMap()) {
      const byZone = new Map<string, BranchBuy[]>();
      for (const b of rows) {
        const z = meta.get(b.code)?.zone || 'Sin zona';
        const arr = byZone.get(z); if (arr) arr.push(b); else byZone.set(z, [b]);
      }
      const out: ZoneGroup[] = [];
      for (const [zone, rs] of byZone) {
        const hub = this.hubOfZone(zone);
        out.push({ zone, hubCode: hub?.code ?? null, hubName: hub?.name ?? '', order: hub?.order ?? 99, rows: rs });
      }
      out.sort((a, b) => a.order - b.order || a.zone.localeCompare(b.zone));
      m.set(pid, out);
    }
    return m;
  });
  branchZones(r: WorkbookRow): ZoneGroup[] { return this.branchZoneMap().get(r.product_id) ?? []; }
  /**
   * ¿Vale la pena pintar los encabezados de zona? Si la migración 20260910120000 todavía no corrió,
   * ningún almacén trae `purchase_zone` y TODO cae en "Sin zona": un encabezado único que no agrupa
   * nada y encima se lee como si la pantalla estuviera rota. En ese caso no se pinta y la tabla
   * queda como estaba, ordenada por venta.
   */
  showZones(r: WorkbookRow): boolean {
    const zs = this.branchZones(r);
    return zs.length > 1 || (zs.length === 1 && zs[0].zone !== 'Sin zona');
  }

  /**
   * Dónde se entrega cada renglón. `null` (el default) = el proveedor entrega DIRECTO en la
   * sucursal. Un código = la compra se CONSOLIDA en ese CEDIS y después baja por traspaso.
   */
  private readonly buyDeliver = signal<Record<string, string | null>>({});
  deliverOf(r: WorkbookRow, b: BranchBuy): string | null { return this.buyDeliver()[this.bk(r.product_id, b.code)] ?? null; }
  isConsolidated(r: WorkbookRow, b: BranchBuy): boolean { return !!this.deliverOf(r, b); }
  private setDeliver(r: WorkbookRow, b: BranchBuy, code: string | null): void {
    this.buyDeliver.update((m) => ({ ...m, [this.bk(r.product_id, b.code)]: code }));
    this.marcarSucio();
  }
  setDirect(r: WorkbookRow, b: BranchBuy): void { this.setDeliver(r, b, null); }
  /** Al marcar Consolidado se propone el CEDIS de SU zona; si esa sucursal ya es el CEDIS, el primero que no sea ella. */
  setConsolidated(r: WorkbookRow, b: BranchBuy): void {
    if (this.isConsolidated(r, b)) return;
    const zone = this.whMeta().get(b.code)?.zone ?? 'Sin zona';
    const hub = this.hubOfZone(zone);
    const target = hub && hub.code !== b.code ? hub.code : (this.cedisFor(b)[0]?.code ?? null);
    if (target) this.setDeliver(r, b, target);
  }
  setDeliverTo(r: WorkbookRow, b: BranchBuy, code: string): void { this.setDeliver(r, b, code || null); }
  /** Atajos de zona: con 4 sucursales por zona, marcar una por una es trabajo de más. */
  zoneAllDirect(r: WorkbookRow, z: ZoneGroup): void {
    this.buyDeliver.update((m) => {
      const n = { ...m }; for (const b of z.rows) n[this.bk(r.product_id, b.code)] = null; return n;
    });
    this.marcarSucio();
  }
  private zoneAllToHubCode(r: WorkbookRow, z: ZoneGroup, hubCode: string): void {
    this.buyDeliver.update((map) => {
      const n = { ...map };
      // El almacén destino no se consolida en sí mismo: se queda directo.
      for (const b of z.rows) n[this.bk(r.product_id, b.code)] = b.code === hubCode ? null : hubCode;
      return n;
    });
    this.marcarSucio();
  }
  zoneAllToHub(r: WorkbookRow, z: ZoneGroup): void {
    if (!z.hubCode) return;
    this.zoneAllToHubCode(r, z, z.hubCode);
  }
  /**
   * El CEDIS PRINCIPAL de la empresa (hoy `00`, y se llama **«CEDIS»** a secas desde la mig
   * 20261001120000 — pasó por *Cedis Oficinas* → *CEDIS BPIRAPUATO* → *CEDIS Irapuato*; los dos del
   * medio nombraban el `.mdb` de Wincaja y su plaza, y esa fuente se retiró con el corte a Kepler
   * del 2026-09-30): el de compra cuyo código cae en
   * el grupo 'CEDIS' del orden canónico de `@megadulces/contracts`. No se clava '00' acá: los
   * alias de esa plaza viven en el contrato, y sólo cuenta si además está marcado como CEDIS de
   * compra (`is_purchase_hub`); si no, el atajo no se pinta.
   */
  readonly mainCedis = computed(() => {
    const g = WAREHOUSE_DISPLAY_ORDER.find((x) => x.label === 'CEDIS');
    return g ? this.cedisList().find((c) => g.codes.includes(c.code)) ?? null : null;
  });
  /** ¿Pintar "todo a 00" en esta zona? No, si el CEDIS de la zona YA es el principal (sería repetir el botón). */
  showZoneToMain(z: ZoneGroup): boolean {
    const m = this.mainCedis();
    return !!m && z.hubCode !== m.code;
  }
  /** CEDIS elegibles para este renglón: todos menos él mismo (consolidarse en sí mismo no es nada). */
  cedisFor(b: BranchBuy): { code: string; name: string }[] { return this.cedisList().filter((cd) => cd.code !== b.code); }
  /**
   * Las mismas opciones ya en la forma que consume `p-select`, **memoizadas por sucursal**.
   * Sin el caché, cada ciclo de detección de cambios construiría un arreglo nuevo y `p-select`
   * lo vería como otra lista: parpadeo del overlay y trabajo de más en una tabla que puede tener
   * decenas de renglones abiertos. Se invalida cuando cambia la lista de CEDIS.
   */
  private cedisOptsCache = new Map<string, { label: string; value: string }[]>();
  private cedisOptsKey: string | null = null;
  cedisOpts(b: BranchBuy): { label: string; value: string }[] {
    const key = this.cedisList().map((c) => c.code).join(',');
    if (key !== this.cedisOptsKey) { this.cedisOptsCache = new Map(); this.cedisOptsKey = key; }
    let v = this.cedisOptsCache.get(b.code);
    if (!v) {
      v = this.cedisFor(b).map((cd) => ({ label: `→ ${this.sucNom(cd.code)}`, value: cd.code }));
      this.cedisOptsCache.set(b.code, v);
    }
    return v;
  }
  /**
   * Nombre del CEDIS para la cortinilla. El almacén de Morelia se llama `Almacén Morelia Abastos
   * (30)` en la tabla: dentro de un desplegable angosto ese prefijo y ese sufijo son ruido que
   * empuja fuera lo único que se lee ("Morelia Abastos"). Se recortan SOLO para mostrar; el nombre
   * real no se toca en ningún lado.
   */
  cedisLabel(name: string): string {
    return (name || '').replace(/^Almac[eé]n\s+/i, '').replace(/\s*\(\d+\)\s*$/, '').trim() || name;
  }
  deliverTitle(r: WorkbookRow, b: BranchBuy): string {
    const to = this.deliverOf(r, b);
    if (!to) return 'El proveedor entrega directo en esta sucursal. No genera traspaso.';
    return `La compra se entrega en ${this.sucNom(to)}. Al armar la requisición se genera además `
      + `un traspaso ${this.sucNom(to)} → ${this.sucNom(b.code)} por esa misma cantidad.`;
  }

  /**
   * ACUSE DE ENTREGA — el punto de la pantalla. La palomita dice qué marcaste; esto dice qué se le
   * va a pedir al proveedor: cuánto llega a cada CEDIS y cuánto va directo a cada sucursal.
   */
  entregas(r: WorkbookRow): Entrega[] {
    const m = new Map<string, Entrega>();
    for (const b of this.branchBuys(r)) {
      const q = this.qtyOf(r, b);
      if (!(q > 0)) continue;
      const to = this.deliverOf(r, b);
      const code = to ?? b.code;
      const e = m.get(code) ?? { code, name: to ? this.nameOf(to) : b.name, direct: !to, cajas: 0, valor: 0 };
      // Un mismo CEDIS puede recibir de varias sucursales: si alguna es directa y otra consolidada
      // sobre el mismo código, manda "consolidado" (es el caso del renglón que ES el CEDIS).
      if (to) e.direct = false;
      e.cajas += q; e.valor += this.valorCI(r, b);   // [PQ.194] la misma base que el total del producto
      m.set(code, e);
    }
    return [...m.values()].sort((a, b) => Number(a.direct) - Number(b.direct) || b.valor - a.valor);
  }
  /**
   * `[RA-PRO.52]` Cantidad del acuse en lo que se le pide al proveedor: cajas cerradas + piezas
   * sueltas ("6 cj 6 pz"), no una fracción de caja ("6.5 cj") que nadie puede surtir.
   * Sin factor de caja válido se muestra como antes, en cajas con decimal.
   */
  entregaQty(r: WorkbookRow, e: Entrega): string { return textoUnidades(e.cajas, Number(r.uxc), this.etOf(r)); }
  // ── [RA-PRO.59] Vista de CELULAR (vertical) ───────────────────────────────────────────────
  // El acomodo (columnas ocultas, desglose en tarjetas) lo hace el CSS con el mismo corte
  // (`@media (max-width: 40rem)`). Esta señal sólo sirve para lo que el CSS no puede cambiar: el
  // TEXTO de los botones ("PDF del producto" no cabe en un celular). Tableta y escritorio quedan
  // por encima del corte y no cambian. Se actualiza sola al girar el teléfono.
  private static readonly CORTE_CELULAR = '(max-width: 40rem)';
  private readonly mqCelular = typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia(ComprasPedidoRealComponent.CORTE_CELULAR) : null;
  readonly compacto = signal(this.mqCelular?.matches ?? false);
  private readonly mqListener = (e: MediaQueryListEvent) => this.compacto.set(e.matches);
  /**
   * `[RA-NEG.2]` El desglose vive en una celda que abarca TODAS las columnas de la tabla de arriba
   * (~82rem). Si esa tabla desplaza en horizontal, el panel de negociación quedaría fuera de la
   * vista. Se publica el ancho VISIBLE del contenedor como `--pr-vis-w` y el desglose lo usa con
   * `position: sticky; left: 0`. Sin `ResizeObserver` (pruebas) no se publica y queda como antes.
   */
  private readonly wbScroll = viewChild<ElementRef<HTMLElement>>('wbScroll');
  /** `[PQ.28]` La ventana «Lo pedido»: se refresca al generar para que su conteo no mienta. */
  private readonly loPedidoRef = viewChild(LoPedidoComponent);
  private readonly hostEl = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly anchoVisible = effect((onCleanup) => {
    const el = this.wbScroll()?.nativeElement;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => this.hostEl.nativeElement.style.setProperty('--pr-vis-w', el.clientWidth + 'px'));
    ro.observe(el);
    onCleanup(() => ro.disconnect());
  });
  private readonly mqCleanup = (() => {
    this.mqCelular?.addEventListener('change', this.mqListener);
    return this.destroyRef.onDestroy(() => this.mqCelular?.removeEventListener('change', this.mqListener));
  })();
  /** En celular la barra de abajo muestra un resumen corto; al tocarlo se abre el detalle. */
  readonly bulkOpen = signal(false);
  readonly dineroCorto = dineroCorto;

  // ── [RA-PRO.54] SELECCIÓN de productos para la requisición y el PDF globales ─────────────
  // El comprador marca lo que va a pedir. La casilla general marca TODOS los productos de la
  // consulta (todas las páginas) que tienen pedido. Las cantidades editadas no se pierden al
  // paginar (viven por producto × sucursal), así que un producto marcado en otra página sale
  // con lo que se capturó. Cambiar de filtro es otro universo: la selección se limpia.
  readonly selected = signal<Set<string>>(new Set());
  /** Renglones de productos seleccionados que no están en la página abierta. */
  private readonly rowCache = signal<Map<string, WorkbookRow>>(new Map());
  /** `[PQ.17]` SKU para rotular un bloqueo del plan; si la fila no está en caché, el id corto. */
  skuDe(productId: string): string {
    const r = this.rowCache().get(productId);
    return r?.sku ? String(r.sku) : String(productId).slice(0, 8);
  }
  /** Productos con pedido de TODA la consulta, cuando ya se trajeron con la casilla general. */
  private readonly queryEligible = signal<string[] | null>(null);
  readonly selAllBusy = signal(false);

  /** Página abierta + renglones guardados de otras páginas (la página abierta manda). */
  private readonly knownRows = computed(() => {
    const m = new Map(this.rowCache());
    for (const r of this.wbRows()) m.set(r.product_id, r);
    return m;
  });
  private readonly selRows = computed(() => {
    const k = this.knownRows();
    return [...this.selected()].map((id) => k.get(id)).filter((r): r is WorkbookRow => !!r);
  });
  /** Sólo cuentan los marcados que HOY tienen pedido (si alguno se editó a 0, se cae solo). */
  readonly selCount = computed(() => this.selRows().filter((r) => this.sumCajas(r) > 0).length);
  readonly selValor = computed(() => this.selRows().reduce((s, r) => s + this.sumValor(r), 0));

  /**
   * `[RA-DYN.U3]` Los proveedores de la selección que NO llegan a su pedido mínimo.
   *
   * Un mínimo es del PROVEEDOR y se cumple con la canasta entera: por eso se agrupa acá y no se
   * resuelve por renglón en el servidor, donde daría un número sin significado. Mismo criterio y
   * mismo grano que `minBoxesWarn()` de Existencia Crítica.
   *
   * ⛔ **No se divide por `factor_purchase`**, como sí hace la pantalla hermana. `sumCajas()` ya
   * viene en cajas (el servidor divide por el factor del almacén antes de mandarlo), así que
   * dividir otra vez sería contar dos veces. Allá funciona porque —medido contra prod el
   * 2026-10-01— `catalog.products.factor_purchase` vale **1 o NULL en los 14,872 productos**
   * (min = max = 1): la división es un no-op. El día que alguien cargue el factor real, esa
   * pantalla empieza a reportar 1/6 de las cajas que hay y a gritar en falso.
   *
   * ⚠️ Un mínimo sin capturar es `null` y la fila NO entra: ausencia de dato no es "no hay
   * mínimo". Hoy 263 de los 321 proveedores del plan tienen mínimo en cajas y 287 en pesos.
   */
  readonly minimosFaltantes = computed<{ id: string; nombre: string; cajas: number; minCajas: number | null;
    monto: number; minMonto: number | null; faltanCajas: number; faltanMonto: number }[]>(() => {
    const porProv = new Map<string, { nombre: string; cajas: number; monto: number;
      minCajas: number | null; minMonto: number | null }>();
    // [RA-DYN.U3] Los minimos salen del CATALOGO de proveedores, no de la fila del workbook.
    // Traerlos en cada renglon los repetiria ~33 mil veces para un dato que es del PROVEEDOR;
    // el backend los dejo de mandar ahi y los puso en /filters, al lado del que ya viajaba
    // (RA-PRO.66, el mismo camino que usa supplierMin() mas arriba).
    const catalogo = this.filters()?.suppliers ?? [];
    for (const r of this.selRows()) {
      const cajas = this.sumCajas(r);
      if (!r.supplier_id || cajas <= 0 || !this.vaASuLinea(r)) continue;
      const s = catalogo.find((x) => x.id === r.supplier_id);
      const minCajas = Number(s?.min_order_boxes) > 0 ? Number(s?.min_order_boxes) : null;
      const minMonto = Number(s?.min_order_amount) > 0 ? Number(s?.min_order_amount) : null;
      if (minCajas === null && minMonto === null) continue;   // sin mínimo capturado: no se inventa
      const cur = porProv.get(r.supplier_id)
        ?? { nombre: r.supplier_name || '—', cajas: 0, monto: 0, minCajas, minMonto };
      cur.cajas += cajas;
      cur.monto += this.sumValorCI(r);   // [PQ.164] el mínimo se mide con impuestos
      porProv.set(r.supplier_id, cur);
    }
    return [...porProv.entries()]
      .map(([id, v]) => ({
        id, nombre: v.nombre, cajas: v.cajas, minCajas: v.minCajas, monto: v.monto, minMonto: v.minMonto,
        faltanCajas: v.minCajas !== null ? Math.max(0, v.minCajas - v.cajas) : 0,
        faltanMonto: v.minMonto !== null ? Math.max(0, v.minMonto - v.monto) : 0,
      }))
      .filter((v) => v.faltanCajas > 0 || v.faltanMonto > 0)
      .sort((a, b) => b.faltanMonto - a.faltanMonto);
  });

  /**
   * Cuando falta UN solo proveedor, la frase completa — armada acá, no en la plantilla.
   *
   * ⚠️ Se dice como HECHO, no como alarma. No llegar al mínimo es el estado normal la mayor
   * parte del tiempo: no se le compra a cada proveedor todos los días, y el pedido se va
   * acumulando. Gritar ahí enseña a ignorar el aviso justo el día que importa.
   */
  minimoResumen(): string {
    const v = this.minimosFaltantes()[0];
    return v ? this.textoMinimo(v) : '';
  }
  /** La frase de un proveedor bajo su pedido típico. La comparten la barra y el cajón. */
  private textoMinimo(v: { nombre: string; cajas: number; minCajas: number | null; monto: number; minMonto: number | null; faltanCajas: number }): string {
    if (v.faltanCajas > 0) {
      return `${v.nombre}: ${Math.floor(v.cajas)} de ${Math.round(v.minCajas || 0)} cajas de su pedido típico`;
    }
    return `${v.nombre}: ${this.money(v.monto)} de ${this.money(v.minMonto || 0)} de su pedido típico`;
  }

  /** El detalle de todos, para el tooltip. */
  minimoDetalle(): string {
    // [RA-PRO.69] El valor es el pedido TÍPICO que Compras › Proveedores deriva del historial, no
    // un mínimo que el proveedor exija: se dice así para que no empuje a comprar de más.
    return 'Pedido típico = promedio de los pedidos de cada proveedor en su almacén principal, calculado del historial de compras. No es un mínimo exigido.\n'
      + this.minimosFaltantes().map((v) => {
      const partes: string[] = [];
      if (v.faltanCajas > 0) partes.push(`${Math.floor(v.cajas)} de ${Math.round(v.minCajas || 0)} cajas`);
      if (v.faltanMonto > 0) partes.push(`${this.money(v.monto)} de ${this.money(v.minMonto || 0)}`);
      return `${v.nombre}: ${partes.join(' · ')}`;
    }).join('\n');
  }
  readonly selState = computed<'none' | 'some' | 'all'>(() => {
    const sel = this.selected();
    if (!sel.size) return 'none';
    const all = this.queryEligible();
    return all && all.length && all.every((id) => sel.has(id)) ? 'all' : 'some';
  });

  isSel(r: WorkbookRow): boolean { return this.selected().has(r.product_id); }
  toggleSel(r: WorkbookRow): void {
    const s = new Set(this.selected());
    if (s.has(r.product_id)) {
      s.delete(r.product_id);
      this.quitados.update((q) => new Set(q).add(r.product_id));   // [RA-UX.9] la sacó a propósito
    } else {
      s.add(r.product_id);
      this.rowCache.update((m) => new Map(m).set(r.product_id, r));   // sobrevive al cambio de página
      this.quitados.update((q) => { const n = new Set(q); n.delete(r.product_id); return n; });
    }
    this.selected.set(s);
  }
  clearSel(): void {
    const sacados = this.selected();
    this.quitados.update((q) => new Set(Array.from(q).concat(Array.from(sacados))));   // [RA-UX.9] vaciar también es a propósito
    this.selected.set(new Set());
  }
  // `[RA-BORR.1]` Acá vivía `resetSel()`, que vaciaba selección + caché de renglones en cada cambio
  // de filtro. Se retira con su llamador: ahora lo marcado sobrevive, y lo único que de verdad
  // caduca con la consulta (`queryEligible`) se limpia en su sitio.

  /** Casilla general: si ya está todo marcado, limpia; si no, trae TODA la consulta con pedido y la marca. */
  toggleSelAll(ev?: Event): void {
    // El clic ya palomeó la casilla nativa. Se regresa a lo que dice el estado y que lo pinte el
    // binding: si la consulta falla o no hay nada que pedir, el estado no cambia, Angular no ve
    // diferencia y la casilla se quedaría palomeada sin nada seleccionado.
    const input = ev?.target as HTMLInputElement | undefined;
    if (input) { input.checked = this.selState() === 'all'; input.indeterminate = this.selState() === 'some'; }
    if (this.selState() === 'all') { this.clearSel(); return; }
    if (this.selAllBusy()) return;
    this.selAllBusy.set(true);
    const pageSize = 1000;
    const acc: WorkbookRow[] = [];
    const fin = (ok: boolean) => {
      this.selAllBusy.set(false);
      if (!ok) {
        this.toast.add({ severity: 'error', summary: 'Error', detail: 'No se pudo traer la consulta completa. Intenta de nuevo.' });
        return;
      }
      this.rowCache.update((m) => { const n = new Map(m); for (const r of acc) n.set(r.product_id, r); return n; });
      // "Tiene pedido" se decide con lo que ve el comprador (sugerido redondeado o lo que editó),
      // no con el número del servidor: por eso se filtra DESPUÉS de meterlos al modelo.
      const ids = [...this.knownRows().values()].filter((r) => this.sumCajas(r) > 0).map((r) => r.product_id);
      this.queryEligible.set(ids);
      this.selected.set(new Set(ids));
      if (!ids.length) this.toast.add({ severity: 'info', summary: 'Nada que pedir', detail: 'Ningún producto de la consulta tiene pedido al proveedor.' });
    };
    const pagina = (page: number) => {
      this.api.workbook({ ...this.wbQuery(), scope: 'needed', page, pageSize })
        .pipe(catchError(() => of(null as WorkbookResponse | null)), takeUntilDestroyed(this.destroyRef))
        .subscribe((res) => {
          if (!res) { fin(false); return; }
          acc.push(...res.rows);
          // Tope defensivo: 50 páginas de 1000 = 50k productos. Si el total del servidor viniera mal, no se queda pidiendo páginas sin fin.
          if (res.rows.length === pageSize && acc.length < res.total && page < 50) pagina(page + 1);
          else fin(true);
        });
    };
    pagina(1);
  }

  // ── [RA-PRO.53] PDF "Orden de requisición" del producto ──────────────────────────────────
  // Se arma con lo que está en pantalla (ediciones incluidas) y se dibuja en el navegador:
  // no escribe nada, por eso el PDF sale como BORRADOR sin folio.
  readonly pdfBusy = signal(false);

  // ── [RA-PRO.57] Botones − / + del pedido (celular y tableta) ──────────────────────────────
  // Un toque = un paso (`pasoCantidad`, en la unidad de captura). Mantener presionado repite: tras
  // 400 ms, un paso cada 90 ms. Se usa `pointerdown` (no `click`) para que el primer paso sea
  // inmediato y el mismo gesto sirva para repetir; soltar, salir del botón o cancelar lo corta.
  private stepDelay: ReturnType<typeof setTimeout> | null = null;
  private stepTimer: ReturnType<typeof setInterval> | null = null;
  private readonly stepCleanup = this.destroyRef.onDestroy(() => this.stepStop());

  stepStart(r: WorkbookRow, b: BranchBuy, d: 1 | -1, ev: PointerEvent): void {
    ev.preventDefault();   // que el toque no enfoque el campo ni abra el teclado
    this.stepStop();
    const paso = () => this.setDispOf(r, b, pasoCantidad(this.dispOf(r, b), d));
    paso();
    this.stepDelay = setTimeout(() => { this.stepTimer = setInterval(paso, 90); }, 400);
  }
  stepStop(): void {
    if (this.stepDelay) { clearTimeout(this.stepDelay); this.stepDelay = null; }
    if (this.stepTimer) { clearInterval(this.stepTimer); this.stepTimer = null; }
  }

  /** Cuándo se consultaron los datos que imprime el PDF (null si todavía no hay carga). */
  private datosAl(): Date | null { const t = this.loadedAt(); return t ? new Date(t) : null; }

  /** Días de inventario SIN el pedido: lo que aguanta la sucursal hoy (misma regla que `diasInv`). */
  private diasHoy(b: BranchBuy): number | null { return diasInventario(b.exis, b.vta, 0, !!b.rung); }

  private reqPdfData(r: WorkbookRow): ReqPdfData {
    const uxc = Number(r.uxc);
    const et = this.etOf(r);
    const txt = (cajas: number) => textoUnidades(cajas, uxc, et);
    const rows = this.branchBuys(r).filter((b) => this.qtyOf(r, b) > 0);
    const fila = (b: BranchBuy, seQueda = false): ReqPdfFila => ({
      qtyTxt: txt(this.qtyOf(r, b)),
      destino: `${this.sucNom(b.code)}${seQueda ? ' (se queda)' : ''}`,
      vta: b.vta, exis: b.exis,
      diasActual: this.diasHoy(b), diasCon: this.diasInv(r, b),
      valor: this.valorCI(r, b),   // [PQ.164]
    });

    // Un bloque por CEDIS que recibe consolidado (su propia sucursal "se queda", el resto baja por
    // traspaso) y uno para lo que el proveedor entrega directo. La regla vive en `repartoProducto`
    // (probada sin Angular); acá sólo se le ponen nombres y días.
    const entregas = this.entregas(r);
    const grupos: ReqPdfGrupo[] = repartoProducto(
      rows.map((b) => ({ b, branchCode: b.code, entregaCode: this.deliverOf(r, b), cajas: this.qtyOf(r, b) })),
    ).map((g) => ({
      titulo: g.receptor
        ? `${g.receptor} · ${this.nameOf(g.receptor)} recibe ${txt(g.cajas)} y reparte así:`
        : 'Entrega directa del proveedor en cada sucursal:',
      filas: g.filas.map((f) => fila(f.item.b, f.seQueda)),
    }));

    const cajas = this.sumCajas(r);
    const importe = this.sumValorCI(r);   // [PQ.164]
    const costos = new Set(rows.map((b) => Math.round(this.ccOf(r, b) * 100)));

    const avisos: string[] = [];
    const sinCalc = this.branchBuys(r).filter((b) => b.rung).length;
    if (sinCalc) {
      avisos.push(`${sinCalc} almacén${sinCalc === 1 ? '' : 'es'} sin pedido calculado: su divisor de cajas `
        + 'no cuadra con lo que se pagó al proveedor. Revisar antes de comprar; el total puede venir corto.');
    }
    if (this.pendientesComprarA([r]).length) avisos.push(AVISO_SIN_COMPLETAR);
    const tran = Number(r.transito_cajas) || 0;
    if (tran > 0) {
      avisos.push(`Hay ${txt(tran)} en órdenes de compra abiertas que todavía no llegan. Confirmar con el proveedor antes de duplicar el pedido.`);
    }

    return {
      emitido: new Date(),
      datosAl: this.datosAl(),
      elaboro: this.auth.user()?.username || 'Compras',
      coberturaDias: this.coberturaSucursal ? this.coberturaCorta() : this.coverage,
      producto: {
        sku: r.sku, nombre: r.nombre, proveedor: this.provDe(r)?.name || '',
        uxc, unidad: this.unidadBase(r),
        transitoTxt: tran > 0 ? txt(tran) : null, origenes: [...new Set(rows.map((b) => this.origenCosto(r, b)))],
      },
      resumen: {
        pedidoTxt: txt(cajas),
        precio: precioPorCaja(rows.map((b) => ({ cajas: this.qtyOf(r, b), costoCaja: this.ccOf(r, b) }))),   // [PQ.195]
        precioVaria: costos.size > 1,
        importe,
        entregas: entregas.map((e) => ({ code: e.code, name: e.name })),
      },
      grupos,
      nTraspasos: this.traspasosGenerados(r),
      avisos,
    };
  }

  /** [RA-PRO.54] Datos del PDF global: los renglones de compra de lo marcado, agrupados por proveedor. */
  private reqGlobalPdfData(): ReqGlobalPdfData {
    const lineas: LineaCompra[] = this.buyLines().map((l) => {
      const to = l.toCode ?? l.b.code;
      return {
        supplierId: this.provDe(l.r)?.id ?? null, supplierName: this.provDe(l.r)?.name || (this.comprarA.abierta(l.r) ? 'Falta elegir proveedor' : ''),
        productId: l.r.product_id, sku: l.r.sku, nombre: l.r.nombre,
        uxc: Number(l.r.uxc), unidad: this.unidadBase(l.r), et: this.etOf(l.r),
        branchCode: l.b.code, branchName: l.b.name,
        entregaCode: to, entregaName: l.toCode ? this.nameOf(to) : l.b.name,
        cajas: l.qty, valor: this.valorCI(l.r, l.b), costoCaja: this.ccOf(l.r, l.b),   // [PQ.164] · [PQ.195]
        origenCosto: this.origenCosto(l.r, l.b),
      };
    });
    const avisos: string[] = [];
    const sinCalc = this.selRows().reduce((s, r) => s + this.branchBuys(r).filter((b) => b.rung).length, 0);
    if (sinCalc) {
      avisos.push(`${sinCalc} renglón(es) sucursal-producto sin pedido calculado: su divisor de cajas no cuadra con lo `
        + 'que se pagó al proveedor. Revisar antes de comprar; esos totales pueden venir cortos.');
    }
    if (this.pendientesComprarA(this.selRows()).length) avisos.push(AVISO_SIN_COMPLETAR);
    // [PQ.203] Un pedido con productos de otra línea no se compara contra el típico de ese proveedor.
    const conOtraLinea = new Set(this.selRows().map((r) => this.otroProveedor(r)?.id));
    const n = this.selCount();
    return {
      emitido: new Date(),
      datosAl: this.datosAl(),
      elaboro: this.auth.user()?.username || 'Compras',
      coberturaDias: this.coberturaSucursal ? this.coberturaCorta() : this.coverage,
      alcance: `${n} producto${n === 1 ? '' : 's'} seleccionado${n === 1 ? '' : 's'}`,
      // [RA-PRO.69] Cada hoja lleva el pedido TÍPICO de su proveedor como referencia (no mínimo).
      hojas: agruparPorProveedor(lineas).map((h) => {
        const s = (this.filters()?.suppliers ?? []).find((x) => x.id === h.supplierId);
        const e = evaluarPedidoTipico(h.cajas, h.valor, s?.min_order_boxes, s?.min_order_amount);
        return e.nivel === 'sin_dato' || conOtraLinea.has(h.supplierId ?? undefined) ? h : { ...h, tipico: e };
      }),
      avisos,
    };
  }

  async printReqGlobalPdf(): Promise<void> {
    if (this.pdfBusy() || !this.selCount()) return;
    this.pdfBusy.set(true);
    try {
      await generarRequisicionGlobalPdf(this.reqGlobalPdfData());
    } catch {
      this.toast.add({ severity: 'error', summary: 'Error', detail: 'No se pudo generar el PDF.' });
    } finally {
      this.pdfBusy.set(false);
    }
  }

  async printReqPdf(r: WorkbookRow): Promise<void> {
    if (this.pdfBusy()) return;
    this.pdfBusy.set(true);
    try {
      await generarRequisicionPdf(this.reqPdfData(r));
    } catch {
      this.toast.add({ severity: 'error', summary: 'Error', detail: 'No se pudo generar el PDF.' });
    } finally {
      this.pdfBusy.set(false);
    }
  }

  /** Cuántos traspasos CEDIS→sucursal va a generar este producto. Se avisa ANTES de armar. */
  traspasosGenerados(r: WorkbookRow): number {
    return this.branchBuys(r).filter((b) => {
      const to = this.deliverOf(r, b);
      return !!to && to !== b.code && this.qtyOf(r, b) > 0;
    }).length;
  }

  /** U.2 — por qué el pedido de red puede venir corto: hay almacenes que no se pudieron calcular. */
  pedidoTitle(r: WorkbookRow): string {
    const n = r.almacenes_sin_pedido || 0;
    if (!n) return '';
    return `Este total NO incluye ${n} almacén${n > 1 ? 'es' : ''}: ahí el costo de compra contradice `
      + 'el divisor con el que se lee la existencia, así que restar demanda − existencia mezclaría '
      + 'peldaños y el sugerido saldría mal. Falta pedido, no es que no haga falta comprar.';
  }
  valorExisTitle(r: WorkbookRow): string {
    if (!r.almacenes_sin_valuar) return 'Dinero inmovilizado en existencia: existencia × costo de caja.';
    const n = r.almacenes_sin_valuar;
    const arb = r.valor_exis_arbitrado
      ? ` Contra lo pagado rondarían ${this.money(r.valor_exis_arbitrado)}, pero es una referencia `
        + 'para revisar, no una cifra publicable.'
      : '';
    return `${n} ${n === 1 ? 'almacén' : 'almacenes'} con el peldaño de unidad sin verificar: su `
      + `existencia NO se valúa acá para no publicar un número que el costo contradice.${arb}`;
  }
  /** ABC por producto (del motor por-sucursal) → etiqueta en el renglón del Excel. */
  private readonly abcMap = computed(() => {
    const m = new Map<string, string>();
    for (const u of this.urows()) if (u.abc_class && !m.has(u.product_id)) m.set(u.product_id, u.abc_class);
    return m;
  });
  abcOf(pid: string): string | null { return this.abcMap().get(pid) ?? null; }
  /**
   * RA-PRO.47 — el override de unidad (RA-PRO.28) es POR PRODUCTO, así que su botón sube al
   * renglón del producto. Antes colgaba de los renglones de compra del desglose, que eran de grano
   * red: al bajar el desglose a sucursales el diálogo se habría quedado sin puerta de entrada.
   */
  private readonly unitRefMap = computed(() => {
    const m = new Map<string, PurchaseSuggestionRow>();
    for (const u of this.urows()) {
      if (u.type !== 'comprar' || !u.buy) continue;
      const src = u.unit_source;
      // `[PQ.105]` 'kepler' = la caja la dice la ficha de Kepler de esa sucursal: el ajuste manual no
      // la mueve, así que ofrecer el diálogo afirmaría algo que el motor ya no hace.
      if (!src || src === 'catalog' || src === 'kepler') continue;
      if (!m.has(u.product_id)) m.set(u.product_id, u.buy);
    }
    return m;
  });
  unitRefOf(pid: string): PurchaseSuggestionRow | null { return this.unitRefMap().get(pid) ?? null; }
  // RA-PRO.33 — unidades: pz/caja (uxc) + paquete (solo multipacks). Map product_id → {uxc, pack, packs}.
  // `[PQ.128]` De TODO lo conocido (página abierta + marcados de otras páginas o filtros), no sólo de
  // la página: el freno de fracciones del plan lee de aquí y, fuera de la página, el factor valía 0 —
  // aide_piceno (2026-11-17) buscó «15114» y el lote se frenó por 6 renglones de otros productos
  // capturados en piezas enteras. La página abierta sigue mandando (`knownRows`).
  private readonly packByProduct = computed(() => {
    const m = new Map<string, { uxc: number; pack: number | null; packs: number | null }>();
    for (const r of this.knownRows().values()) m.set(r.product_id, { uxc: Number(r.uxc) || 1, pack: r.pack_size ?? null, packs: r.packs_per_box ?? null });
    return m;
  });
  packOf(pid: string): { uxc: number; pack: number | null; packs: number | null } | null { return this.packByProduct().get(pid) ?? null; }

  // RA-PRO.33 — unidad de PEDIDO por producto (caja/paquete/pieza). Canónico interno = CAJAS (u.qty);
  // el input muestra/edita en la unidad elegida y convierte. paquete solo si el producto es multipack.
  readonly orderUnit = signal<Record<string, 'caja' | 'paquete' | 'pieza'>>({});
  unitOf(pid: string): 'caja' | 'paquete' | 'pieza' { return this.orderUnit()[pid] ?? 'caja'; }
  setUnit(pid: string, u: 'caja' | 'paquete' | 'pieza'): void {
    this.orderUnit.update((m) => ({ ...m, [pid]: u }));
    for (const t of this.trasRows(pid)) t.en = this.unitBase(pid);   // `[PQ.197]` lo que se ve es lo que sale
  }
  unitLabelShort(pid: string): string { const u = this.unitOf(pid); return u === 'pieza' ? 'pz' : u === 'paquete' ? 'paq' : 'caja'; }
  /**
   * RA-PRO.46 — el rótulo de la unidad base LO DICE KEPLER (`kdii.c11`), no lo escribimos nosotros.
   * Antes acá decía "pz" fijo y mentía en todo lo que se vende a granel: el azúcar 99029 se mide en
   * 500 g (rótulo `500`), no en piezas. Sin dato, se muestra "u" — genérico honesto, no "pz" falso.
   */
  unidadBase(r: WorkbookRow): string { return (r.unidad_base || '').trim().toLowerCase() || 'u'; }
  /**
   * Pseudo-producto CONTABLE de Kepler, no mercancía: "DEVOLUCIONES 16%", "DESCUENTO A FACTURA",
   * "TIEMPO AIRE", "VENTAS AL 0 %"…
   *
   * El criterio NO se inventó acá: `unidad = 'SER'` ya es la identificación canónica en el repo —
   * `catalogo-interno.service.ts` la usa como `FILTRO_SERVICIOS` con el comentario "kdii mezcla
   * pseudo-productos contables (unidad 'SER') … traen existencias absurdas", y
   * `receiving-session.service.ts` la usa para separar renglones de servicio de los de mercancía.
   *
   * ⚠️ Por qué se MARCA y no se esconde: el workbook pagina en el SERVIDOR, así que filtrar del
   * lado del cliente dejaría huecos en las páginas y mentiría el total del paginador. Marcar es lo
   * único honesto que puede hacer el frontend. **El arreglo de fondo es excluirlos en la query del
   * workbook** (mismo `<> 'SER'` que ya usan los otros dos módulos) — queda declarado como
   * pendiente de backend, ver DESIGN.md → Decisions Log 2026-09-14.
   */
  /** `[PQ.37]` Ver sólo los agotados que vendían, o volver a la lista. Excluye «Solo con pedido»:
   *  un agotado entra con sugerido cero y ese filtro lo volvería a esconder. */
  setAgotados(on: boolean): void {
    this.wbAgotados.set(on);
    if (on) this.wbScopeNeeded.set(false);
    this.wbFirst.set(0);
    this.loadWorkbook();
  }

  /** `[PQ.37]` «última venta 3 jun 2026», o «sin venta registrada». */
  ultimaVentaTexto(r: WorkbookRow): string {
    if (!r.ultima_venta) return 'sin venta registrada';
    const [y, m, d] = r.ultima_venta.slice(0, 10).split('-').map(Number);
    return 'última venta ' + new Date(y, m - 1, d).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  esContable(r: WorkbookRow): boolean { return (r.unidad_base || '').trim().toUpperCase() === 'SER'; }
  unidadTitle(r: WorkbookRow): string {
    const u = (r.unidad_base || '').trim();
    return u ? `${r.uxc} ${u} por caja (unidad declarada en Kepler)` : `${r.uxc} unidades por caja — Kepler no declara la unidad`;
  }
  /**
   * ADR-055 — la existencia se muestra en CAJAS (la unidad más grande), y el tooltip declara la
   * cantidad suelta con el rótulo que da el ERP dueño del almacén: la unidad base de Kepler en las
   * sucursales, la unidad de venta de Wincaja en MD-30/MD-32/00 (que es el PAQUETE en los
   * multipack). Sin factor de caja la celda ya viene igual a la cantidad suelta.
   */
  deadUnitsTitle(r: { on_hand: number; box_factor?: number; base_label?: string }): string {
    const bf = Number(r.box_factor) || 1;
    const u = (r.base_label || '').trim() || 'u';
    const n = Math.round(Number(r.on_hand) || 0).toLocaleString('es-MX');
    return bf > 1 ? `${n} ${u} sueltas · ${bf} ${u} por caja` : `${n} ${u} — sin factor de caja`;
  }
  /**
   * `[RA.VA.4]` ¿el costo de esta fila tiene TESTIGO? — ADR-056: lo débil se DECLARA.
   *
   * El costo sale del resolvedor canónico `analytics.v_erp_unit_cost` (VERDAD_ABSOLUTA §5), que
   * publica su propia procedencia. `kepler_kdik` y `wincaja_costo_promedio` están arbitrados
   * contra el ERP; lo que cae al CATÁLOGO o se queda sin costo no lo está — y el catálogo es
   * justo el que inflaba el inmovilizado un 26 %. Esas filas llevan asterisco.
   */
  private static readonly DEAD_COSTO_CON_TESTIGO = ['kepler_kdik', 'wincaja_costo_promedio'];
  deadCostoDebil(r: { cost_source?: string }): boolean {
    return !ComprasPedidoRealComponent.DEAD_COSTO_CON_TESTIGO.includes(r.cost_source || '');
  }
  deadCostTitle(r: { unit_cost: number; base_label?: string; box_factor?: number; cost_source?: string; cost_veredicto?: string | null }): string {
    const u = (r.base_label || '').trim() || 'u';
    const base = `Costo de una caja (${(Number(r.unit_cost) || 0).toFixed(2)} por ${u} × ${Number(r.box_factor) || 1})`;
    const origen = `Origen: ${r.cost_source || 'sin_costo'}${r.cost_veredicto ? ` · ${r.cost_veredicto}` : ''}.`;
    return this.deadCostoDebil(r)
      ? `${base}. ${origen} * Sin testigo del ERP: el costo viene del catálogo o falta, y el catálogo suele venir inflado.`
      : `${base}. ${origen}`;
  }
  /** Unidades base de la unidad elegida: pieza = 1, paquete = las que trae, caja = `uxc`. */
  private unitBase(pid: string): number {
    const u = this.unitOf(pid), uxc = this.packOf(pid)?.uxc || 1;
    return u === 'pieza' ? 1 : u === 'paquete' ? basePorPaquete(uxc, this.packOf(pid)?.packs) : uxc;
  }
  /** Cantidad mostrada en la unidad elegida (u.qty vive en CAJAS de la sucursal que recibe, `[PQ.197]`). */
  dispQty(u: URow): number { return u.qty * porCaja(this.unitBase(u.product_id), this.cajasDe(u)); }
  setDispQty(u: URow, v: number | string): void {
    u.en = this.unitBase(u.product_id);
    u.qty = Math.max(0, Number(v) || 0) / porCaja(u.en, this.cajasDe(u));
    // `[RA-UX.3]` Igual que en la compra: el traspaso escrito entra al armado global sólo marcado.
    const r = u.qty > 0 ? this.knownRows().get(u.product_id) : undefined;
    if (r) this.marcarAlEditar(r);
    this.onQtyEdit();
  }
  /** Tipos de acción presentes por producto (compra/traspaso/sobre) → tags de color en el renglón. */
  private readonly typesByProduct = computed(() => {
    const m = new Map<string, Set<UType>>();
    for (const u of this.urows()) { let s = m.get(u.product_id); if (!s) m.set(u.product_id, s = new Set()); s.add(u.type); }
    return m;
  });
  prodTypes(pid: string): UType[] {
    const s = this.typesByProduct().get(pid);
    return s ? (['comprar', 'traspaso', 'sobre'] as UType[]).filter((t) => s.has(t)) : [];
  }

  // Semáforo de existencia como CHIP (como en "por sucursal"): rojo=sin stock · amarillo=bajo (necesita
  // pedido) · verde=sano. Tabla principal: por plaza (exis + ped). Detalle: por almacén (según la acción).
  existSev(exis: number, ped: number): Sev {
    if (!(exis > 0)) return 'danger';
    return ped > 0 ? 'warn' : 'success';
  }
  existTitle(exis: number, ped: number): string {
    if (!(exis > 0)) return 'Sin stock';
    return ped > 0 ? 'Bajo — requiere pedido' : 'Sano';
  }
  existSevU(u: URow): Sev {
    if (u.type === 'sobre') return 'success';
    return u.on_hand > 0 ? 'warn' : 'danger';
  }
  existTitleU(u: URow): string {
    if (u.type === 'sobre') return 'Sobrestock (sano/de más)';
    return u.on_hand > 0 ? 'Bajo — requiere ' + (u.type === 'traspaso' ? 'traspaso' : 'compra') : 'Sin stock';
  }
  // RA-PRO.32.1 — Fila EXPANDIBLE (acordeón) que UNIFICA "por sucursal" en la Vista Excel: al abrir un
  // SKU se despliega INLINE toda su info por sucursal reusando el MISMO motor de la vista consolidada
  // (comprar/traspaso/sobrestock, ABC, señal de cobertura, déficit, origen del traspaso, cantidad
  // editable) con su COLORIMETRÍA. Varias filas abiertas a la vez. Los URows viven en this.urows (se
  // cargan junto con el workbook, sin filtro de almacén, para que el detalle vea todas las sucursales).
  private readonly wbOpen = signal<Set<string>>(new Set());
  readonly detailReady = signal(false);   // ¿ya llegó el modelo por-sucursal (urows)?
  isOpen(r: WorkbookRow): boolean { return this.wbOpen().has(r.product_id); }
  toggleRow(r: WorkbookRow): void {
    const s = new Set(this.wbOpen());
    if (s.has(r.product_id)) s.delete(r.product_id); else s.add(r.product_id);
    this.wbOpen.set(s);
    if (s.has(r.product_id)) { this.mostrarDesglose(r.product_id); this.cargarNegociacion(r.product_id); }
  }
  /**
   * `[RA-UX.8]` Enter y Espacio abren la fila, como un botón. Sólo si la tecla nació en la FILA:
   * antes era `(keyup.enter)` en el `<tr>`, así que un Enter sobre «En camino» o sobre la unidad
   * abría su diálogo Y además abría/cerraba la fila por burbujeo.
   */
  onRowKey(ev: KeyboardEvent, r: WorkbookRow): void {
    if (ev.target !== ev.currentTarget) return;
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    ev.preventDefault();   // Espacio no desplaza la página
    this.toggleRow(r);
  }
  /** `[RA-UX.8]` Flechas entre las pestañas del desglose, sin tocar el tab stop de los filtros. */
  onTabsKey(ev: KeyboardEvent): void {
    const k = ev.key;
    if (k !== 'ArrowRight' && k !== 'ArrowLeft' && k !== 'Home' && k !== 'End') return;
    const items = Array.from((ev.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('button:not([disabled])'));
    if (!items.length) return;
    const cur = Math.max(0, items.indexOf(document.activeElement as HTMLButtonElement));
    const next = k === 'Home' ? 0 : k === 'End' ? items.length - 1
      : k === 'ArrowRight' ? (cur + 1) % items.length : (cur - 1 + items.length) % items.length;
    ev.preventDefault();
    items[next].focus();
  }
  /**
   * `[RA-PERF.7]` Índice producto → sus filas por sucursal, ya ordenadas: **un barrido por tick,
   * no uno por llamada.**
   *
   * Antes `detailRows(pid)` filtraba y ordenaba `urows()` COMPLETO en cada invocación, y el
   * template la llama **7 veces por fila abierta** (`trasRows` ×4 + `prodTr` ×3). Con `urows` de
   * hasta 3,000 renglones (3 endpoints × `pageSize: 1000`) y 20 filas expandidas, eso son
   * **140 barridos ≈ 420,000 iteraciones por pasada de detección de cambios**, más 140 arreglos
   * intermedios que el recolector tiene que limpiar. Y como `onQtyEdit()` llama `tick()`,
   * **cada tecla en una cantidad pagaba la factura entera**.
   *
   * Es el mismo patrón que `branchBuyMap` ya usa 1,100 líneas más arriba en este archivo: agrupar
   * una vez, leer por clave. ⚠️ Devuelve el arreglo COMPARTIDO del mapa — nadie debe mutarlo
   * (hoy los dos consumidores sólo filtran y reducen).
   */
  private readonly detailMap = computed(() => {
    this.tickN();
    return agruparPorProducto(this.urows(), (a, b) =>
      this.typeOrder[a.type] - this.typeOrder[b.type] || compareWarehouseCodes(a.warehouse_code, b.warehouse_code));
  });
  /** `[RA-PERF.7]` Sólo los traspasos, también indexados: `trasRows` se llama 4 veces por fila. */
  private readonly trasMap = computed(() => filtrarPorTipo(this.detailMap(), 'traspaso'));
  /** Filas por-sucursal (comprar/traspaso/sobre) del producto, ordenadas acción→sucursal
   *  (sucursal en el orden canónico PH · MA · MM · 8ESQ · LPA · YUR · CAN · Zamora · CEDIS). */
  detailRows(pid: string): URow[] { return this.detailMap().get(pid) ?? SIN_FILAS; }
  prodTr(pid: string): number { return this.trasRows(pid).reduce((s, u) => s + u.qty * u.unit_cost_ci, 0); }   // [PQ.164]

  // ── [RA-NEG.2] EL DESGLOSE COMPACTO ─────────────────────────────────────────────────────────
  // Pedido del PM (2026-10-22): «¿es posible hacer que todo entre en una interfaz sin necesidad de
  // hacer scroll?» y «solo en los enunciados, arranquemos en pocas palabras qué debe hacer». La
  // maqueta aprobada es `docs/IMPLEMENTACION/FASES/prototipos/pedido-desglose-compacta.html`.

  /** Traspasos de cada producto, por sucursal: lo que le LLEGA (y desde dónde) y lo que MANDA. */
  private readonly trasSucMap = computed(() => {
    const m = new Map<string, Map<string, { entra: number; sale: number; de: string; a: string }>>();
    for (const [pid, rows] of this.trasMap()) {
      const porSuc = new Map<string, { entra: number; sale: number; deS: Set<string>; aS: Set<string> }>();
      const g = (c: string) => { let x = porSuc.get(c); if (!x) { x = { entra: 0, sale: 0, deS: new Set(), aS: new Set() }; porSuc.set(c, x); } return x; };
      for (const u of rows) {
        const q = Number(u.qty) || 0;
        if (!(q > 0)) continue;
        const dst = g(u.warehouse_code); dst.entra += q; if (u.from_code) dst.deS.add(this.sucNom(u.from_code));
        if (u.from_code) { const src = g(u.from_code); src.sale += q; src.aS.add(this.sucNom(u.warehouse_code)); }
      }
      const out = new Map<string, { entra: number; sale: number; de: string; a: string }>();
      for (const [c, x] of porSuc) out.set(c, { entra: x.entra, sale: x.sale, de: [...x.deS].join(' y '), a: [...x.aS].join(', ') });
      m.set(pid, out);
    }
    return m;
  });
  trasSuc(r: WorkbookRow, code: string): { entra: number; sale: number; de: string; a: string } | null {
    return this.trasSucMap().get(r.product_id)?.get(code) ?? null;
  }
  prodTrCajas(pid: string): number { return this.trasRows(pid).reduce((s, u) => s + (Number(u.qty) || 0), 0); }

  // ── [PQ.129] EL TRASPASO JUNTO A LO QUE SE PIDE ─────────────────────────────────────────────
  // Pedido del PM (2026-11-17): «la accesibilidad a los traspasos es muy complicada, necesito verlo en
  // la interfaz principal junto a lo que pediré». Antes, para ver un traspaso había que abrir el
  // producto; para cambiarlo, además, pulsar «Traspasos (n)» —otra tabla, en otra unidad— y volver.
  // Ahora: la lista dice cuánto llega por traspaso al lado de «$ Pedido» (0 clics) y el desglose lo
  // cambia en el mismo renglón que «Pedir», en la misma unidad (1 clic: abrir el producto).

  /** Productos de la página cuya lista de traspasos va en camino, y los que no respondió. */
  private readonly trasPend = signal<ReadonlySet<string>>(new Set());
  private readonly trasFallo = signal<ReadonlySet<string>>(new Set());

  /** Qué dice la columna «Traspaso» de la lista. ⛔ «nada» sólo con la lista medida: sin ella, «—» mentiría. */
  trasFilaEstado(r: WorkbookRow): 'hay' | 'nada' | 'cargando' | 'sin-medir' {
    const pid = r.product_id;
    if (this.trasFallo().has(pid)) return 'sin-medir';
    if (!this.detailReady() || this.trasPend().has(pid)) return 'cargando';
    if (this.trTotal() === null) return 'sin-medir';   // la lista de traspasos no respondió al cargar
    return this.prodTrCajas(pid) > 0 ? 'hay' : 'nada';
  }
  trasFilaTitle(r: WorkbookRow): string {
    switch (this.trasFilaEstado(r)) {
      case 'cargando': return 'Leyendo los traspasos de este producto…';
      case 'sin-medir': return 'La lista de traspasos no respondió: no se sabe si este producto tiene traspaso. Vuelve a cargar la página.';
      case 'nada': return 'Sin traspaso sugerido para este producto.';
    }
    const cj = this.etOf(r).mayor;
    const partes = this.trasRows(r.product_id).filter((u) => (Number(u.qty) || 0) > 0)
      .map((u) => `${this.sucNom(u.warehouse_code)} recibe ${uno(u.qty)} ${cj} de ${this.sucNom(u.from_code)}`);
    return `${partes.join(' · ')} · ${this.money(this.prodTr(r.product_id))}. Abre el producto para cambiarlo, junto a «Pedir».`;
  }
  /** El traspaso que le llega a esa sucursal, si viene de UN solo origen: ése se cambia en el renglón. */
  trasDe(r: WorkbookRow, code: string): URow | null {
    const filas = this.trasRows(r.product_id).filter((u) => u.warehouse_code === code && !!u.from_code);
    return filas.length === 1 ? filas[0] : null;
  }
  /** El traspaso en la unidad del renglón (la de «Pedir»); `u.qty` vive en CAJAS. */
  trasDispOf(r: WorkbookRow, b: BranchBuy, u: URow): number { return (Number(u.qty) || 0) * porCaja(this.unitOfBranch(r, b), this.cajasDe(u)); }
  setTrasDispOf(r: WorkbookRow, b: BranchBuy, u: URow, v: number | string): void {
    u.en = this.unitOfBranch(r, b);
    u.qty = Math.max(0, Number(v) || 0) / porCaja(u.en, this.cajasDe(u));
    // `[RA-UX.3]` Igual que «Pedir»: escribir un traspaso marca el producto para el armado.
    if (u.qty > 0) this.marcarAlEditar(r);
    this.onQtyEdit();
  }
  /** `[PQ.197]` La caja de esta pantalla (la más grande de la red) y la de la sucursal que recibe. */
  private cajasDe(u: URow): CajasDeTraspaso {
    return { mayor: this.packOf(u.product_id)?.uxc || u.uxc, cajaDestino: u.uxc };
  }
  /** Cambiar la unidad del renglón vuelve a decidir en qué sale su traspaso, aunque ya se hubiera tecleado. */
  private soltarUnidadTraspaso(r: WorkbookRow, code: string): void {
    const u = this.trasDe(r, code);
    if (u) u.en = undefined;
  }
  /**
   * `[PQ.197]` **Sale en la unidad que la pantalla muestra**: la del control donde se tecleó; si no se tecleó, la
   * que se eligió en el renglón; y si nadie la tocó, en cajas, que es como se sugiere.
   */
  private traspasoLevantado(u: URow): UnidadLevantada {
    const r = this.knownRows().get(u.product_id);
    const c = this.cajasDe(u), esc = r ? this.escOf(r) : [];
    // La del renglón, sólo si este traspaso se ve ahí y la unidad sigue en la escalera (como `unitOfBranch`).
    const enRenglon = r && this.trasDe(r, u.warehouse_code) === u ? this.buyUnit()[this.bk(u.product_id, u.warehouse_code)] : undefined;
    const elegida = esc.some((x) => x.factor === enRenglon) ? enRenglon : undefined;
    return levantadaEnMesa(u.qty, u.en ?? elegida ?? c.mayor, esc, c);
  }
  trasCeldaTitle(r: WorkbookRow, b: BranchBuy, u: URow): string {
    const cajas = Number(u.qty) || 0;
    return `Le llegan ${uno(cajas)} ${this.etOf(r).mayor} desde ${this.sucNom(u.from_code)} (${this.money(cajas * u.unit_cost_ci)}). `
      + `Se cambia en ${this.unitLabelBranch(r, b)}, la misma unidad que «Pedir». 0 = no traspasar.`;
  }
  /**
   * Traspasos que NO se pueden cambiar en el renglón de su sucursal: la sucursal no está en el desglose,
   * no se pudo calcular (peldaño en contra) o le llega de dos orígenes. Para ésos queda la tabla aparte:
   * todo traspaso se alcanza.
   */
  /** `[PQ.129.2]` ¿El renglón tiene caja de traspaso junto a «Pedir»? (con el peldaño en contra no la hay). */
  trasEditable(r: WorkbookRow, b: BranchBuy): boolean { return !b.rung && !!this.trasDe(r, b.code); }
  /** `[PQ.129.2]` ¿Algún renglón del desglose tiene las dos cajas? Sólo entonces se dice cómo cruzar. */
  hayTrasEditable(r: WorkbookRow): boolean { return this.filasDesglose(r).some((b) => this.trasEditable(r, b)); }
  trasFueraDeTabla(r: WorkbookRow): number {
    const enRenglon = new Set(this.filasDesglose(r).filter((b) => !b.rung).map((b) => b.code));
    return this.trasRows(r.product_id)
      .filter((u) => !(enRenglon.has(u.warehouse_code) && this.trasDe(r, u.warehouse_code) === u)).length;
  }

  /** Cuántos días aguanta HOY lo que hay (sin pedido ni traspaso): lo que DECIDE y ordena la lista. */
  diasHoyDe(b: BranchBuy): number | null { return this.diasHoy(b); }
  durCls(d: number): string { return d < 15 ? 'pr-dur-bad' : d < 30 ? 'pr-dur-warn' : 'pr-dur-ok'; }
  durPct(d: number): number { return Math.max(4, Math.min(100, (d / 45) * 100)); }
  /** Con lo que se pida Y el traspaso: (existencia + pedido + lo que llega − lo que manda) ÷ venta diaria. */
  quedaDias(r: WorkbookRow, b: BranchBuy): number | null {
    const t = this.trasSuc(r, b.code);
    return diasInventario(b.exis + (t?.entra ?? 0) - (t?.sale ?? 0), b.vta, this.qtyOf(r, b), !!b.rung);
  }
  quedaTitle(r: WorkbookRow, b: BranchBuy): string {
    if (!(b.vta > 0)) return 'Sin venta en los últimos 30 días en esta sucursal: no hay cobertura que calcular.';
    const t = this.trasSuc(r, b.code), q = this.qtyOf(r, b);
    const tr = t ? (t.entra > 0 ? ` + ${t.entra.toFixed(1)} que llegan por traspaso` : '') + (t.sale > 0 ? ` − ${t.sale.toFixed(1)} que manda` : '') : '';
    return `(${b.exis.toFixed(1)} de existencia + ${q.toFixed(1)} de pedido${tr}) ÷ (${b.vta.toFixed(1)} de venta 30 d ÷ 30.4 días)`;
  }

  /** Las sucursales en el orden en que se decide: la que menos aguanta, arriba. Sin venta, al final. */
  private readonly filasUrgMap = computed(() => {
    const m = new Map<string, BranchBuy[]>();
    for (const [pid, rows] of this.branchBuyMap()) {
      m.set(pid, [...rows].sort((a, b) => {
        const da = this.diasHoy(a), db = this.diasHoy(b);
        if (da == null && db == null) return b.vta - a.vta;
        if (da == null) return 1;
        if (db == null) return -1;
        return da - db || b.vta - a.vta;
      }));
    }
    return m;
  });
  filasDesglose(r: WorkbookRow): BranchBuy[] { return this.filasUrgMap().get(r.product_id) ?? []; }
  totVta(r: WorkbookRow): number { return this.branchBuys(r).reduce((s, b) => s + (b.rung ? 0 : b.vta), 0); }
  totExis(r: WorkbookRow): number { return this.branchBuys(r).reduce((s, b) => s + (b.rung ? 0 : b.exis), 0); }

  /** «30 días · compran Padre Hidalgo y Morelia Abastos · 4 por traspaso» */
  resumenDesglose(r: WorkbookRow): string {
    const compran = this.filasDesglose(r).filter((b) => this.qtyOf(r, b) > 0).map((b) => this.sucNom(b.code));
    const porTras = this.filasDesglose(r).filter((b) => (this.trasSuc(r, b.code)?.entra ?? 0) > 0).length;
    const quien = !compran.length ? 'ninguna sucursal compra'
      : compran.length <= 2 ? 'compra' + (compran.length > 1 ? 'n ' : ' ') + compran.join(' y ')
        : `compran ${compran.length} sucursales`;
    return `${this.coberturaCorta()} · ${quien}` + (porTras ? ` · ${porTras} por traspaso` : '');
  }

  // ── Las acciones: verbo + qué + la cifra que lo justifica ────────────────────────────────
  private readonly negMap = signal<Map<string, { estado: 'cargando' | 'listo' | 'error'; d?: PedidoNegociacionDto }>>(new Map());
  negOf(pid: string): { estado: 'cargando' | 'listo' | 'error'; d?: PedidoNegociacionDto } | null { return this.negMap().get(pid) ?? null; }
  /** Se pide al ABRIR el producto, una vez; el servidor guarda lo pesado una hora. */
  cargarNegociacion(pid: string, forzar = false): void {
    const cur = this.negMap().get(pid);
    if (cur && !forzar && cur.estado !== 'error') return;
    this.negMap.update((m) => new Map(m).set(pid, { estado: 'cargando' }));
    this.api.negociacion(pid).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => this.negMap.update((m) => new Map(m).set(pid, { estado: 'listo', d })),
      error: () => this.negMap.update((m) => new Map(m).set(pid, { estado: 'error' })),
    });
  }
  private readonly perms = inject(PermissionsService);
  private puede(p: Permission): boolean { return this.perms.has(p); }
  /** `[PQ.28]` D1: con esto, «Generar» es enviar a Kepler. Mismo criterio que el backend (clave exacta). */
  get puedeAutorizar(): boolean { return this.perms.has(Permission.COMPRAS_REQUISICIONES_AUTORIZAR); }
  /**
   * `[PQ.31]` Lo aprobado, sin prometer lo que no va a pasar. Auditoría 2026-10-29: decía «N
   * aprobadas y en camino a Kepler» contando traspasos cuya escritura está apagada (0 de 9
   * sucursales encendidas). El servidor dice cuántos no salen; si no lo pudo medir, se declara.
   * `[PQ.198]` Tampoco «en camino»: el lote contesta antes de terminar de mandar, y un traspaso puede topar el
   * día de quien surte. Se dice que se están mandando y dónde se ve lo que no salga.
   */
  textoAprobadas(aprobadas: number | null, sinEscritura: number | null): string {
    const n = aprobadas ?? 0;
    if (sinEscritura === null) return `${n} aprobada(s); no se pudo confirmar si los traspasos salen a Kepler`;
    const van = n - sinEscritura;
    const partes = [`${van} aprobada(s): se están mandando a Kepler, y lo que no salga lo ves en «Lo pedido»`];
    if (sinEscritura > 0) partes.push(`${sinEscritura} traspaso(s) aprobado(s) que no salen: su escritura a Kepler está apagada`);
    return partes.join(' · ');
  }
  /** Cada enlace del panel pide el permiso de SU pantalla: un enlace que lleva a «sin acceso» no ayuda. */
  readonly negLinks = computed<EnlacesNegociacion>(() => ({
    costos: this.puede(Permission.COMPRAS_COSTO_ESTANDAR_VER),
    descuentos: this.puede(Permission.COMPRAS_DESCUENTOS_VER),
    proveedores: this.puede(Permission.COMPRAS_PROVEEDORES_VER),
  }));
  /**
   * `[RA-NEG.3]` El detalle del panel de negociación, en un panel lateral DENTRO del pedido. Antes «Historial ›» y
   * «Descuentos ›» eran rutas: salir del pedido perdía la requisición en armado (pedido del PM, 2026-10-22).
   */
  readonly negDetalle = signal<{ pid: string; vista: 'historial' | 'descuentos' } | null>(null);
  readonly negDetalleDto = computed(() => { const x = this.negDetalle(); return x ? this.negOf(x.pid)?.d ?? null : null; });
  abrirDetalle(pid: string, vista: 'historial' | 'descuentos'): void { this.recordarFoco(); this.negDetalle.set({ pid, vista }); }
  cerrarDetalle(abierto: boolean): void { if (!abierto) { this.negDetalle.set(null); this.volverFoco(); } }
  negDetalleTitulo(): string {
    const d = this.negDetalleDto(), x = this.negDetalle();
    if (!d || !x) return '';
    return x.vista === 'historial' ? 'Historial y costos' : 'Descuentos del proveedor';
  }

  /** «$667 K de $1.28 M» — el pedido típico que ya publica la fila. */
  /**
   * `[PQ.75]` Las dos cifras por separado. Antes era «$686 mil de $241 mil» en una sola línea, y en la
   * auditoría nivel A no se entendía cuál era el típico ni qué se comparaba con qué.
   */
  tipicoCorto(r: WorkbookRow): { tipico: string; llevas: string } | null {
    const pt = this.pedidoTipico(r);
    if (!pt) return null;
    const f = (v: number) => (pt.criterio === 'monto' ? this.dineroCorto(v) : `${Math.round(v).toLocaleString('es-MX')} cj`);
    return { tipico: f(pt.tipico ?? 0), llevas: f(pt.llevas) };
  }

  /**
   * Las acciones del producto. Las dos primeras salen de la pantalla (lo que viene en camino y el
   * traspaso que ya cubre); las demás, del contrato (`accionesNegociacion`), con la MISMA regla que
   * su prueba. Ninguna se inventa: si falta el dato que la justifica, no aparece.
   */
  accionesDe(r: WorkbookRow): AccionDesglose[] {
    const out: AccionDesglose[] = [];
    // `[PQ.95]` Primero lo que EXPLICA el número: qué regla lo movió y por qué, en texto a la vista
    // (un `title` no cuenta como dicho: sin mouse no existe).
    const fp = accionFinPico(this.frenadas(r));
    if (fp) out.push({ clave: 'finpico', ...fp, boton: null, detalle: null });
    if (r.temporada) out.push({ clave: 'temporada', ...accionTemporada(r.temporada), boton: null, detalle: null });
    const enCamino = Number(r.transito_cajas) || 0;
    if (enCamino > 0) {
      out.push({ clave: 'revisa', verbo: 'Revisa', que: `${this.cj1(enCamino)} cj en camino`, por: '(no se restan del pedido)', tono: 'warn', boton: 'transito', detalle: null });
    }
    const cubiertas = this.porDescontar(r);
    if (cubiertas.length) {
      out.push({ clave: 'nocompres', verbo: 'No compres', tono: 'info', boton: 'descontar', detalle: null,
        que: cubiertas.length === 1 ? `en ${this.sucNom(cubiertas[0].code)}` : `para ${cubiertas.length} sucursales`,
        por: '(les llega por traspaso)' });
    }
    const n = this.negOf(r.product_id);
    if (n?.estado === 'listo' && n.d) {
      for (const a of accionesNegociacion(n.d, (c) => this.sucNom(c))) {
        out.push({ clave: a.clave, verbo: a.verbo, que: a.que, por: a.por, tono: a.tono, boton: null, detalle: a.detalle });
      }
    }
    return out;
  }
  private cj1(v: number): string { return (Math.round(v * 10) / 10).toLocaleString('es-MX'); }

  // ── `[PQ.95]` La etiqueta del freno (plan PQ §19.3) ─────────────────────────────────────────
  // La regla de cuál manda y lo que dice cada texto viven en `pedido-freno.ts`, con su spec.
  /** La etiqueta del renglón: UNA, la que manda, o `null` si no hay freno. */
  frenoFila(r: WorkbookRow): { txt: string; cls: string; title: string } | null {
    const e = etiquetaFreno(r.temporada ?? null, this.frenadas(r));
    return e ? { txt: e.txt, cls: e.tono === 'warn' ? 'pr-bflag-warn' : '', title: e.title } : null;
  }
  /** Las sucursales donde frenó el fin de pico, por nombre y en el orden del desglose. */
  private frenadas(r: WorkbookRow): string[] {
    return this.branchBuys(r).filter((b) => b.fp != null).map((b) => this.sucNom(b.code));
  }

  /**
   * «No compres para N sucursales» → resta de lo que se pide lo que ya le llega por traspaso.
   * ⛔ Es un CLIC, no una regla: el sugerido del motor no cambia solo. Lo decide quien compra, a la
   * vista, y se puede volver a editar.
   */
  descontarTraspaso(r: WorkbookRow): void {
    const filas = this.porDescontar(r);
    if (!filas.length) return;
    const cambios: Record<string, number> = {};
    for (const b of filas) {
      const entra = this.trasSuc(r, b.code)?.entra ?? 0;
      cambios[this.bk(r.product_id, b.code)] = Math.max(0, Math.round((this.qtyOf(r, b) - entra) * 100) / 100);
    }
    const n = filas.length;
    this.buyQty.update((m) => ({ ...m, ...cambios }));
    // Cada sucursal se descuenta UNA vez: un segundo clic restaría el mismo traspaso otra vez.
    this.descontados.update((d) => { const x = new Set(d); for (const k of Object.keys(cambios)) x.add(k); return x; });
    this.marcarSucio();
    this.toast.add({ severity: 'info', summary: 'Traspaso descontado', detail: `${n} sucursal${n === 1 ? '' : 'es'}: se resta lo que le llega por traspaso. Puedes volver a editar.` });
  }

  /** Sucursales con pedido a las que les llega traspaso y que todavía no se descontaron. */
  private readonly descontados = signal<Set<string>>(new Set());
  private porDescontar(r: WorkbookRow): BranchBuy[] {
    const d = this.descontados();
    return this.branchBuys(r).filter((b) => (this.trasSuc(r, b.code)?.entra ?? 0) > 0 && this.qtyOf(r, b) > 0 && !d.has(this.bk(r.product_id, b.code)));
  }

  // ── Entrega y unidad, UNA vez por producto (la maqueta); «Por sucursal» abre el detalle ─────
  private readonly detalleSuc = signal<Set<string>>(new Set());
  verDetalle(pid: string): boolean { return this.detalleSuc().has(pid); }
  toggleDetalle(pid: string): void {
    this.detalleSuc.update((s) => { const n = new Set(s); if (n.has(pid)) n.delete(pid); else n.add(pid); return n; });
  }
  hayConsolidado(r: WorkbookRow): boolean { return this.branchBuys(r).some((b) => this.qtyOf(r, b) > 0 && this.isConsolidated(r, b)); }

  /** Un «todo en…» por CEDIS de compra: el principal primero, los regionales en su orden. */
  private entregaHubOpts(): { label: string; value: EntregaModo }[] {
    const main = this.mainCedis();
    const out: { label: string; value: EntregaModo }[] = [];
    if (main) out.push({ label: 'todo en ' + this.sucNom(main.code), value: 'cedis' });
    for (const h of this.cedisList()) {
      if (main && h.code === main.code) continue;
      out.push({ label: 'todo en ' + this.sucNom(h.code), value: `hub:${h.code}` as EntregaModo });
    }
    return out;
  }

  /**
   * Todo renglón con cantidad cuenta, porque se va a pedir: también el de unidad sin verificar (`rung`) al que
   * el comprador le escribió. Sin cantidad, ése y el agregado a mano no dicen nada de dónde se entrega.
   */
  private cuentaEnEntrega(r: WorkbookRow, b: BranchBuy): boolean { return (!b.rung && !b.added) || this.qtyOf(r, b) > 0; }
  /** ¿Alguna zona del producto tiene CEDIS? Sin ninguno, «cada zona en su CEDIS» no se ofrece. */
  private hayZonaConCedis(r: WorkbookRow): boolean { return this.branchZones(r).some((z) => !!z.hubCode); }
  /**
   * ¿Lo que hay hoy en el producto cumple ese modo? Un producto puede cumplir VARIOS a la vez (si sólo se
   * vende en Morelia Abastos, «directo» y «todo en Morelia Abastos» son lo mismo), así que «¿se salió de
   * la norma?» se pregunta acá y no comparando el nombre que devuelve `entregaModo`.
   */
  private coincideConModo(r: WorkbookRow, modo: EntregaModo): boolean {
    const filas = this.branchBuys(r).filter((b) => this.cuentaEnEntrega(r, b));
    if (modo === 'directo') return filas.every((b) => !this.isConsolidated(r, b));
    if (modo === 'zona') {
      return this.branchZones(r).every((z) => z.rows.filter((b) => this.cuentaEnEntrega(r, b)).every((b) =>
        this.deliverOf(r, b) === (!z.hubCode || b.code === z.hubCode ? null : z.hubCode)));
    }
    const hubCode = modo === 'cedis' ? this.mainCedis()?.code : (modo.startsWith('hub:') ? modo.slice(4) : null);
    if (!hubCode) return false;
    return filas.every((b) => this.deliverOf(r, b) === (b.code === hubCode ? null : hubCode));
  }

  /** El modo que describe lo que hay hoy: todo directo, cada zona en su CEDIS, todo en un CEDIS, o mezclado. */
  entregaModo(r: WorkbookRow): EntregaModo {
    // Si cumple varios, se dice el que la persona eligió: escoger «cada zona en su CEDIS» y leer «todo en
    // Canindo» parece que no hizo caso. Sólo mientras siga siendo cierto.
    const elegido = this.entregaElegida()[r.product_id];
    if (elegido && (elegido !== 'zona' || this.hayZonaConCedis(r)) && this.coincideConModo(r, elegido)) return elegido;
    if (this.coincideConModo(r, 'directo')) return 'directo';
    if (this.coincideConModo(r, 'cedis')) return 'cedis';
    if (this.coincideConModo(r, 'zona')) return 'zona';
    return this.entregaHubOpts().find((o) => this.coincideConModo(r, o.value))?.value ?? 'mixto';
  }
  /** Lo último que se eligió en «Entrega» por producto. No decide nada: sólo desempata el nombre. */
  private readonly entregaElegida = signal<Record<string, EntregaModo>>({});
  private entregaOptsCache = new Map<string, { label: string; value: EntregaModo }[]>();
  entregaOpts(r: WorkbookRow): { label: string; value: EntregaModo }[] {
    const main = this.mainCedis();
    const hubs = this.cedisList().map((c) => c.code).join(',');
    const conHub = this.hayZonaConCedis(r);
    const key = r.product_id + '|' + (main?.code ?? '') + '|' + hubs + '|' + conHub + '|' + (this.entregaModo(r) === 'mixto');
    let v = this.entregaOptsCache.get(key);
    if (!v) {
      v = [{ label: 'directo a cada sucursal', value: 'directo' }];
      if (conHub) v.push({ label: 'cada zona en su CEDIS', value: 'zona' });
      v.push(...this.entregaHubOpts());
      v.push({ label: 'por sucursal…', value: 'mixto' });
      this.entregaOptsCache.set(key, v);
    }
    return v;
  }
  setEntregaModo(r: WorkbookRow, v: EntregaModo): void {
    if (v === 'mixto') { if (!this.verDetalle(r.product_id)) this.toggleDetalle(r.product_id); return; }
    const hubCode = v === 'cedis' ? (this.mainCedis()?.code ?? null) : (v.startsWith('hub:') ? v.slice(4) : null);
    this.entregaElegida.update((m) => ({ ...m, [r.product_id]: v }));
    for (const z of this.branchZones(r)) {
      if (v === 'directo') this.zoneAllDirect(r, z);
      else if (v === 'zona') { if (z.hubCode) this.zoneAllToHub(r, z); else this.zoneAllDirect(r, z); }
      else if (hubCode) this.zoneAllToHubCode(r, z, hubCode);
    }
  }
  /** La unidad de captura del producto: la de todas las sucursales, o «por sucursal» si difieren. */
  unidadModo(r: WorkbookRow): number | 'mixto' {
    const fs = new Set(this.branchBuys(r).map((b) => this.unitOfBranch(r, b)));
    return fs.size === 1 ? [...fs][0] : 'mixto';
  }
  private unidadOptsCache = new Map<string, { label: string; value: number | 'mixto' }[]>();
  unidadOpts(r: WorkbookRow): { label: string; value: number | 'mixto' }[] {
    const key = r.product_id + '|' + (this.unidadModo(r) === 'mixto');
    let v = this.unidadOptsCache.get(key);
    if (!v) {
      v = this.escMayorAMenor(r).map((u) => ({ label: u.nombre.toLowerCase(), value: u.factor as number | 'mixto' }));
      if (this.unidadModo(r) === 'mixto') v.push({ label: 'por sucursal…', value: 'mixto' });
      this.unidadOptsCache.set(key, v);
    }
    return v;
  }
  /**
   * `[PQ.90]` — **La entrega y la unidad son del PEDIDO, no del renglón.**
   *
   * Lo pidió Edgar el 2026-11-07 mirando la pantalla: *«tienen que poner configuración individual
   * por línea de algo que puede ser configuración global»*. Medido en prod sobre 60 días:
   *
   * | puntos de entrega por lote | lotes | % |
   * |---|---:|---:|
   * | **1** | 219 | **82.0 %** |
   * | 2 | 23 | 8.6 % |
   * | 3 o más | 25 | 9.4 % |
   *
   * Y por proveedor: **59.1 % entrega siempre en el mismo lugar**. O sea que elegirlo producto por
   * producto **no decidía nada en 8 de cada 10 lotes**: era clic.
   *
   * ⛔ El control por producto NO se quita — es el 18 % restante, y es la excepción que hace útil
   * al global. Lo que cambia es cuál es el camino normal.
   *
   * ⚠️ `entregaModo` se DERIVA del estado por sucursal: no hay dónde guardar «el modo del pedido».
   * Por eso esto aplica el modo a lo que está en el carrito y además recuerda lo elegido, para
   * marcar después qué producto se salió de la norma. No inventa un estado que el modelo no tiene.
   */
  readonly entregaGlobal = signal<EntregaModo | null>(null);
  readonly unidadGlobal = signal<'mayor' | 'menor' | null>(null);

  /**
   * ⚠️ La unidad global va por PELDAÑO (el más grande / el más chico), no por factor: cada producto
   * tiene su propia escalera y un factor fijo no significa lo mismo en dos productos. Elegir «12»
   * globalmente sería inventar una equivalencia que el catálogo no declara (ADR-055).
   */
  readonly unidadGlobalOpts = [
    { label: 'la unidad más grande (caja)', value: 'mayor' as const },
    { label: 'la más chica (pieza)', value: 'menor' as const },
  ];

  /** Las opciones que TODOS los productos del carrito pueden cumplir; si una no aplica, no se ofrece. */
  entregaGlobalOpts(): { label: string; value: EntregaModo }[] {
    const filas = this.carritoRows();
    const conHub = filas.some((r) => this.hayZonaConCedis(r));
    const v: { label: string; value: EntregaModo }[] = [{ label: 'directo a cada sucursal', value: 'directo' }];
    if (conHub) v.push({ label: 'cada zona en su CEDIS', value: 'zona' });
    v.push(...this.entregaHubOpts());
    return v;
  }

  /** Los productos que hoy tienen cantidad en el carrito: el universo sobre el que manda el global. */
  private carritoRows(): WorkbookRow[] {
    return this.selRows().filter((r) => this.branchBuys(r).some((b) => this.qtyOf(r, b) > 0));
  }

  /**
   * `[PQ.194]` La entrega y la unidad elegidas son de ESTE pedido. Si se quedan puestas al terminarlo, el
   * siguiente dice «todo en Morelia Abastos» mientras sus productos salen directo a cada sucursal.
   */
  private olvidarNorma(): void {
    this.entregaGlobal.set(null); this.unidadGlobal.set(null); this.entregaElegida.set({});
  }

  aplicarEntregaGlobal(v: EntregaModo): void {
    this.entregaGlobal.set(v);
    for (const r of this.carritoRows()) this.setEntregaModo(r, v);
  }

  aplicarUnidadGlobal(v: 'mayor' | 'menor'): void {
    this.unidadGlobal.set(v);
    for (const r of this.carritoRows()) {
      const esc = this.escMayorAMenor(r);          // ya viene de mayor a menor
      const u = v === 'mayor' ? esc[0] : esc[esc.length - 1];
      if (u) this.setUnidadModo(r, u.factor as number);
    }
  }

  /**
   * Cuántos productos del carrito quedaron con una entrega distinta a la del pedido.
   * ⛔ Devuelve `0` cuando no hay global elegido: sin norma no hay excepción, y dibujar un conteo
   * ahí afirmaría que alguien se salió de algo que nadie fijó (ADR-056).
   */
  difieren(): number {
    const g = this.entregaGlobal();
    if (!g) return 0;
    return this.carritoRows().filter((r) => !this.coincideConModo(r, g)).length;
  }

  /** Lleva al primero que difiere y lo abre: el número denuncia y además resuelve (DESIGN Q.4). */
  verPrimerDiferente(): void {
    const g = this.entregaGlobal();
    if (!g) return;
    const r = this.carritoRows().find((x) => !this.coincideConModo(x, g));
    if (!r) return;
    // ⚠️ `isOpen`/`toggleRow` son los nombres reales de esta pantalla. Los que había inventado
    // (`expandido`/`toggleFila`) compilaban en la plantilla y fallaban en runtime.
    if (!this.isOpen(r)) this.toggleRow(r);
    if (!this.verDetalle(r.product_id)) this.toggleDetalle(r.product_id);
  }

  setUnidadModo(r: WorkbookRow, v: number | 'mixto'): void {
    if (v === 'mixto') { if (!this.verDetalle(r.product_id)) this.toggleDetalle(r.product_id); return; }
    this.buyUnit.update((m) => {
      const n = { ...m };
      for (const b of this.branchBuys(r)) n[this.bk(r.product_id, b.code)] = v;
      return n;
    });
    for (const b of this.branchBuys(r)) this.soltarUnidadTraspaso(r, b.code);
  }

  // RA-PRO.47 — el toggle Englobar/Desglosar se retiró: ya no hay columnas por sucursal que abrir
  // o cerrar. La consulta pide SIEMPRE grano sucursal, porque es lo que alimenta el desglose.

  // RA-PRO.36.2 — filtros SERVER-SIDE (aplican sobre TODO el dataset, no la página cargada).
  readonly fIad = signal<'all' | 'accel' | 'decel'>('all');   // RA-PRO.36 filtro de tendencia
  toggleOnlyOver(): void {
    const on = !this.wbOnlyOver();
    this.wbOnlyOver.set(on);
    // sobrestock suele NO tener pedido → apagar "Solo con pedido" para que aparezcan.
    if (on && this.wbScopeNeeded()) this.wbScopeNeeded.set(false);
    this.loadWorkbook();
  }
  toggleIad(mode: 'accel' | 'decel'): void { this.fIad.set(this.fIad() === mode ? 'all' : mode); this.loadWorkbook(); }
  /**
   * `[PQ.95]` «Con freno». Apaga «Solo con pedido» igual que el sobrestock: un freno suele dejar la
   * sucursal en cero (el RICOLINO 88022, frenado en 6, sólo pide en 2), y con los dos puestos lo
   * frenado desaparecería justo cuando se quiere ver.
   */
  toggleFreno(): void {
    const on = !this.wbFreno();
    this.wbFreno.set(on);
    if (on && this.wbScopeNeeded()) this.wbScopeNeeded.set(false);
    this.loadWorkbook();
  }

  // RA-PRO.36 — IAD (Índice de Aceleración de Demanda): etiqueta/severidad/tooltip por SKU.
  private readonly IAD_BANDS: Record<string, { txt: string; sev: Sev }> = {
    accel_extra:  { txt: '▲▲', sev: 'success' },
    accel:        { txt: '▲',  sev: 'success' },
    accel_leve:   { txt: '▲',  sev: 'success' },
    estable:      { txt: '═',  sev: 'secondary' },
    desacel_leve: { txt: '▼',  sev: 'warn' },
    desacel:      { txt: '▼',  sev: 'warn' },
    desacel_extra:{ txt: '▼▼', sev: 'danger' },
  };
  // Postgres numeric → llega como STRING en el JSON. SIEMPRE Number()-coercionar antes de .toFixed()/
  // comparar (mismo patrón que money()). Sin esto: "n.toFixed is not a function" rompe el render.
  iadLabel(r: WorkbookRow): string {
    const b = this.IAD_BANDS[r.iad_band ?? ''];
    const v = Number(r.iad ?? 0);
    return `${b?.txt ?? ''} ${v > 0 ? '+' : ''}${v.toFixed(2)}`.trim();
  }
  iadSev(r: WorkbookRow): Sev { return this.IAD_BANDS[r.iad_band ?? '']?.sev ?? 'secondary'; }

  // ── RA-PRO.44 — "En camino": las OCs abiertas del SKU ────────────────
  tranVisible = false;
  readonly tranLoading = signal(false);
  readonly tranError = signal(false);
  readonly tranRows = signal<InTransitOc[]>([]);
  readonly tranProduct = signal<{ sku: string; nombre: string } | null>(null);
  readonly tranLead = signal<number | null>(null);
  readonly tranDescuenta = signal(0);          // `[RA.TR]` — cajas que el motor sí resta (hoy: 0)
  /**
   * `[RA.TR]` El motivo que manda el servidor. Arranca vacío a propósito: si el endpoint no lo
   * trae, la pantalla no inventa una explicación — prefiere no decir nada antes que decir algo
   * que ya no sea cierto.
   */
  readonly tranAviso = signal('');
  tranTotalCajas = computed(() => this.tranRows().reduce((s, o) => s + (Number(o.cajas) || 0), 0));
  tranTotalValor = computed(() => this.tranRows().reduce((s, o) => s + (Number(o.valor) || 0), 0));
  tranGap = computed(() => Math.max(0, this.tranTotalCajas() - this.tranDescuenta()));

  /** `[PQ.53]` La fila del último «ver órdenes», para que el error tenga «Reintentar». */
  private tranFila: WorkbookRow | null = null;

  openTransit(r: WorkbookRow): void {
    this.recordarFoco();
    this.tranFila = r;
    this.cargarTransito(r);
  }
  reintentarTransito(): void {
    if (this.tranFila) this.cargarTransito(this.tranFila);
  }
  private cargarTransito(r: WorkbookRow): void {
    this.tranProduct.set({ sku: r.sku, nombre: r.nombre });
    this.tranRows.set([]); this.tranError.set(false); this.tranLoading.set(true); this.tranVisible = true;
    this.api.inTransit(r.product_id)
      .pipe(catchError(() => of(null as InTransitResponse | null)), takeUntilDestroyed(this.destroyRef))
      .subscribe((res) => {
        this.tranLoading.set(false);
        if (!res) { this.tranError.set(true); return; }   // NO tragar el error: se avisa (DESIGN §Ing.UI 6)
        this.tranRows.set(res.rows ?? []);
        this.tranLead.set(res.lead_days ?? null);
        this.tranDescuenta.set(Number(res.descuenta_cajas ?? 0));
        this.tranAviso.set(res.aviso_transito ?? '');
        if (res.product) this.tranProduct.set(res.product);
      });
  }
  /**
   * Antigüedad de la OC. `[RA.TR]` Ya no decide cuánto pesa —hoy no se descuenta nada— pero sigue
   * siendo lo que le dice al comprador si vale la pena contar con ella: medido el 2026-10-08,
   * una OC de más de 60 días llega el 9.8% de las veces, y una de menos de 3 el 86.2%.
   */
  edadCls(o: InTransitOc): string {
    const d = Number(o.dias_abierta) || 0;
    return d > 30 ? 'pr-edad pr-edad-bad' : d > 14 ? 'pr-edad pr-edad-warn' : 'pr-edad';
  }
  edadTitle(o: InTransitOc): string {
    const d = Number(o.dias_abierta) || 0;
    if (d > 60) return 'Más de 60 días abierta: de éstas llega el 9.8%. 151 de las 394 OC abiertas están así — conviene cerrarla o reclamarla.';
    if (d > 30) return 'Más de un mes abierta: históricamente sólo una de cada cinco llega.';
    if (d > 14) return 'Más de dos semanas abierta: cerca de la mitad de éstas ya no se surte.';
    return 'Orden reciente: de éstas llega entre el 76% y el 86%. Es la que de verdad conviene mirar antes de volver a pedir.';
  }
  /** Semáforo de llegada: vencida (debió llegar) · esta semana · más adelante. */
  llegaSev(o: InTransitOc): Sev {
    const d = Math.ceil((new Date(o.llega_aprox).getTime() - Date.now()) / 86400000);
    return d < 0 ? 'danger' : d <= 7 ? 'warn' : 'info';
  }
  llegaTitle(o: InTransitOc): string {
    const d = Math.ceil((new Date(o.llega_aprox).getTime() - Date.now()) / 86400000);
    const base = o.llega_estimada ? 'Estimado (fecha de la orden + tiempo de surtido del proveedor)' : 'Fecha comprometida';
    return d < 0 ? `${base} — lleva ${-d} día(s) de retraso` : `${base} — en ${d} día(s)`;
  }

  // RA-PRO.41 — estacionalidad (el Pedido ya la trae puesta; el chip la hace visible).
  seasonOn(r: WorkbookRow): boolean { const v = Number(r.season_ratio ?? 1); return v !== 1 && v > 0; }
  seasonLabel(r: WorkbookRow): string { return '×' + Number(r.season_ratio ?? 1).toFixed(2); }
  seasonSev(r: WorkbookRow): Sev { return Number(r.season_ratio ?? 1) > 1 ? 'warn' : 'info'; }
  seasonTitle(r: WorkbookRow): string {
    const v = Number(r.season_ratio ?? 1);
    // `[PQ.95]` La razón de esta columna ya no trae el freno: el servidor la calcula sólo con las sucursales
    // SIN fin de pico. Si hay alguna frenada, se dice aparte, con su etiqueta en el renglón.
    const src: Record<string, string> = { sku: 'historia del propio SKU', cat: 'historia de su categoría', global: 'estación de toda la red' };
    const fp = Number(r.fin_pico_n) || 0;
    const aparte = fp > 0 ? ` En ${fp === 1 ? '1 sucursal' : `${fp} sucursales`} el fin de pico pide con menos: lo dice la etiqueta del renglón.` : '';
    return `Los próximos 30 días venden ×${v.toFixed(2)} vs los últimos 30 (${src[r.season_src ?? ''] ?? 'historia'}). El Pedido ya lo incluye.${aparte}`;
  }
  /** `[PQ.95]` Sin factor que mostrar: mes plano, o todas las sucursales frenadas por fin de pico (no es lo mismo). */
  seasonVacioTitle(r: WorkbookRow): string {
    return (Number(r.fin_pico_n) || 0) > 0 && r.season_ratio == null
      ? 'Todas sus sucursales con venta están frenadas por fin de pico: lo dice la etiqueta del renglón.'
      : 'Mes plano — la estacionalidad no mueve el pedido';
  }
  // `[RA-DYN.U7]` — cumplimiento del proveedor. `[PQ.169]` D49 (Edgar, 2026-11-27): ya NO multiplica
  // el Pedido — «si la cobertura pide 30, lo hace en base a 30». El chip queda como dato para
  // negociar con el proveedor, y el texto lo dice para que nadie busque el ×1.30 que ya no está.
  fillOn(r: WorkbookRow): boolean { const v = Number(r.fill_rate); return r.fill_rate != null && v > 0 && v < 0.9995; }
  fillLabel(r: WorkbookRow): string { return Math.round(Number(r.fill_rate) * 100) + '%'; }
  fillSev(r: WorkbookRow): Sev { return Number(r.fill_rate) < 0.85 ? 'danger' : 'warn'; }
  fillTitle(r: WorkbookRow): string {
    if (r.fill_rate == null) {
      return 'Surtido sin medir — este proveedor no llega a 25 renglones de orden-vs-vale en la ventana, '
        + 'o su nombre está repetido en el catálogo.';
    }
    const pct = Number(r.fill_rate) * 100;
    if (pct >= 99.95) return 'Surte completo: la orden y el vale coinciden en el histórico.';
    return `Histórico: de cada $100 pedidos a este proveedor entrega $${pct.toFixed(1)}. `
      + 'El Pedido NO se infla por esto: pide lo que dice la cobertura, y lo que no llegue vuelve a salir en el siguiente pedido. '
      + 'Ojo: Kepler no distingue un renglón que NOSOTROS cancelamos de uno que el proveedor no surtió.';
  }
  iadTitle(r: WorkbookRow): string {
    if (r.iad == null) {
      const m: Record<string, string> = {
        insufficient_history: 'Menos de 60 días de historia',
        insufficient_sales: 'Menos de 20 días con venta en 60d',
        no_prior: 'Sin base de comparación (periodo anterior en cero)',
      };
      return `Información insuficiente — ${m[r.iad_status ?? ''] ?? 'sin datos'}`;
    }
    const band: Record<string, string> = {
      accel_extra: 'Aceleración extraordinaria', accel: 'Aceleración relevante', accel_leve: 'Aceleración ligera',
      estable: 'Demanda estable', desacel_leve: 'Desaceleración ligera', desacel: 'Desaceleración relevante',
      desacel_extra: 'Desaceleración extraordinaria',
    };
    const iad = Number(r.iad), z30v = r.iad_z_short != null ? Number(r.iad_z_short) : null, zYv = r.iad_z_seasonal != null ? Number(r.iad_z_seasonal) : null;
    const z30 = z30v != null ? `corto 30v30 ${z30v > 0 ? '+' : ''}${z30v}` : 'corto n/d';
    const zY = r.iad_has_seasonal && zYv != null ? ` · estacional ${zYv > 0 ? '+' : ''}${zYv}` : ' · sin base estacional';
    return `${band[r.iad_band ?? ''] ?? ''} (IAD ${iad > 0 ? '+' : ''}${iad}) — ${z30}${zY}`;
  }

  cBuy = signal(true);
  cTr = signal(true);
  cOver = signal(true);

  fSupplier: string | null = null;
  fBrand: string | null = null;                                       // filtro de marca (igual que /comercial/salidas)
  fWarehouse: string | null = null;
  fCategory: string | null = null;                                    // RA-PRO.12 — categoría de compra
  search = '';
  coverage = 30;
  /** `[PQ.44]` D25 (PM, 2026-11-04): por default cada sucursal pide con la cobertura de su mesa (21 o
   *  30 días). Escribir un número o elegir un atajo la fija igual para todas, y la barra lo dice. */
  coberturaSucursal = true;
  /** `[PQ.44]` La cobertura con la que salió cada columna en la última consulta, según el backend. */
  private readonly cobCols = signal<Record<string, number> | null>(null);

  // Condensado por sucursal (colapso MANUAL — PrimeNG 18 no trae grupos colapsables): signal para
  // que displayRows() reaccione. Vacío = TODAS colapsadas por default. Clic en el chevron despliega.
  private readonly expandedGroups = signal<Record<string, boolean>>({});
  // Ref ESTABLE (no objeto literal en el template → evita ExpressionChanged/loop de CD).
  readonly tableStyle = { 'min-width': '78rem' };
  readonly deadTableStyle = { 'min-width': '60rem' };
  readonly cicloTableStyle = { 'min-width': '62rem' };
  isExpanded(code: string): boolean { return !!this.expandedGroups()[code]; }
  toggle(code: string): void { this.expandedGroups.update((m) => ({ ...m, [code]: !m[code] })); }
  expandAll(): void { const e: Record<string, boolean> = {}; this.subs().forEach((_g, code) => (e[code] = true)); this.expandedGroups.set(e); }
  collapseAll(): void { this.expandedGroups.set({}); }
  /** trackBy estable → p-table reusa el DOM al expandir/colapsar (aplica solo el delta, no re-crea todas las filas). */
  rowKey = (_i: number, r: URow | { __header: true; warehouse_code: string }): string =>
    (r as { __header?: boolean }).__header
      ? 'h:' + r.warehouse_code
      : (r as URow).type + ':' + (r as URow).product_id + ':' + r.warehouse_code;

  private readonly filters = signal<ReplenishmentFilters | null>(null);
  supplierOpts = computed(() => (this.filters()?.suppliers ?? []).map((s) => ({ label: s.name, value: s.id })));
  brandOpts = computed(() => (this.filters()?.brands ?? []).map((b) => ({ label: b.name, value: b.id })));
  // Categorías salen del MISMO payload de /filters (que ya las trae) en vez de un GET aparte a
  // /categories: ese endpoint exige COMPRAS_CATEGORIAS_VER — permiso que esta ruta NO pide — así
  // que un rol con solo COMPRAS_PEDIDO_VER recibía 403 y el filtro quedaba vacío para siempre.
  categoryOpts = computed(() => (this.filters()?.categories ?? []).map((c) => ({ label: c.name, value: c.id })));
  warehouseOpts = computed(() => (this.filters()?.warehouses ?? []).map((w) => ({ label: this.sucNom(w.code), value: w.id })));
  private readonly whName = computed(() => {
    const m = new Map<string, string>();
    for (const w of this.filters()?.warehouses ?? []) m.set(w.code, w.name);
    return m;
  });
  nameOf(code: string): string { return this.whName().get(code) || (code === '—' ? 'Sin almacén / red' : ''); }
  /**
   * `[SUC.2]` Una sucursal se NOMBRA, no se numera (PM, 2026-10-22: «jamás debemos usar terminologías como
   * 01 o 00, siempre por nombre»). El mismo resolvedor que la pipe `sucursal` (`[SUC.1]`), para que la
   * plantilla, los títulos, el plan y las notas que se guardan digan lo mismo. Si no conoce el código
   * lo devuelve tal cual: un código que se ve se arregla; un nombre equivocado se cree.
   */
  sucNom(code: string | null | undefined): string { return warehouseName(code) || String(code ?? ''); }

  ngOnInit(): void {
    // Lookups de los filtros. NUNCA tragar el error (DESIGN §Ing.UI 6): si esto falla en
    // silencio, los selects quedan vacíos y la pantalla se ve "sin menús" sin decir por qué.
    // `[RA.CAP]` La deuda por acreedor se trae UNA vez al abrir la pantalla (402 filas, 231 ms
    // medidos contra prod) y después se cruza en memoria al cambiar de proveedor: pedirla en cada
    // cambio de filtro sería un viaje por clic para un dato que se mueve una vez al día.
    this.cargarDeuda();
    this.cargarAvisoCiclo();
    this.comprarA.cargarLineas();
    this.api.filters().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (f) => this.filters.set(f),
      error: (e) => this.toast.add({
        severity: 'error', summary: 'Filtros no disponibles', life: 8000,
        detail: e?.status === 403
          ? 'Tu rol no tiene permiso para leer proveedores/marcas/sucursales.'
          : (e?.error?.message || 'No se pudieron cargar proveedor / marca / sucursal.'),
      }),
    });
    this.restoreFilters();
    // `[RA-BORR.2]` ANTES de la primera carga: así el pedido recuperado ya está puesto cuando
    // llegan las filas, y no se ve un parpadeo del sugerido del motor pisado medio segundo después.
    this.restaurarBorrador();
    // Q.4 — hidratación por query-params, DESPUÉS de restoreFilters para que el link gane sobre
    // el localStorage. Es lo que hace navegable "todo dato accionable a su lugar de arreglo con
    // el filtro puesto": Existencia manda acá con ?search=<sku>. Sin esto el enlace no hacía nada
    // (esta pantalla no leía ActivatedRoute en absoluto).
    const qp = this.route.snapshot.queryParamMap;
    const qSearch = qp.get('search');
    if (qSearch) this.search = qSearch;
    const qWh = qp.get('warehouse_ids');
    if (qWh) this.wbWarehouses = qWh.split(',').map((c) => c.trim()).filter(Boolean);
    // `[PQ.3.5]` Desde el Calendario de compras («Abrir en Pedido»): el proveedor y las sucursales de la
    // regla, ya puestos. Sin `warehouse_ids` (regla corporativa) son TODAS: no se hereda la selección guardada.
    const qSup = qp.get('supplier_id');
    if (qSup) {
      this.fSupplier = qSup;
      if (!qWh) this.wbWarehouses = [];
      this.mode.set('pedido');
    }
    if (this.mode() === 'muerto') this.loadDead();
    else if (this.mode() === 'sobrante') this.loadSobrante();
    else if (this.mode() === 'pedido') this.loadWorkbook();
    else if (this.mode() === 'ciclo') this.loadWorklist();
    // (2026-09-14) Acá vivía un setInterval de 60s que refrescaba la etiqueta "hace N min" a mano.
    // `app-freshness-pill` trae el suyo (15s, limpiado en su propio DestroyRef), así que éste
    // quedó sin consumidor y se retira: un timer por minuto que no pinta nada es trabajo puro.
  }

  // Persistencia de filtros en localStorage → se mantienen al recargar / navegar / cambiar de pestaña.
  private readonly FKEY = 'compras-pedido-filters:v1';
  private saveFilters(): void {
    this.filtrosRev.update((n) => n + 1);
    try {
      localStorage.setItem(this.FKEY, JSON.stringify({
        mode: this.mode(), fSupplier: this.fSupplier, fBrand: this.fBrand, fCategory: this.fCategory, fWarehouse: this.fWarehouse,
        search: this.search, coverage: this.coverage, coberturaSucursal: this.coberturaSucursal, cBuy: this.cBuy(), cTr: this.cTr(), cOver: this.cOver(),
        wbWarehouses: this.wbWarehouses, wbScopeNeeded: this.wbScopeNeeded(),
      }));
    } catch { /* localStorage no disponible */ }
  }
  private restoreFilters(): void {
    try {
      const raw = localStorage.getItem(this.FKEY);
      if (!raw) return;
      const s = JSON.parse(raw);
      // 'consolidado'/'excel' (versiones previas de 3 pestañas) migran a la única 'pedido'.
      if (s.mode === 'muerto') this.mode.set('muerto');
      else if (s.mode === 'flujo') this.mode.set('flujo');
      else if (s.mode === 'ciclo') this.mode.set('ciclo');
      else if (s.mode === 'sobrante') this.mode.set('sobrante');
      else if (s.mode === 'pedido' || s.mode === 'consolidado' || s.mode === 'excel') this.mode.set('pedido');
      if ('fSupplier' in s) this.fSupplier = s.fSupplier;
      if ('fBrand' in s) this.fBrand = s.fBrand;
      if ('fCategory' in s) this.fCategory = s.fCategory;
      if ('fWarehouse' in s) this.fWarehouse = s.fWarehouse;
      if (typeof s.search === 'string') this.search = s.search;
      if (typeof s.coverage === 'number') this.coverage = s.coverage;
      // `[PQ.44]` Un filtro guardado antes de D25 con otra cobertura la conserva fija; si no, cada sucursal.
      if (typeof s.coberturaSucursal === 'boolean') this.coberturaSucursal = s.coberturaSucursal;
      else if (typeof s.coverage === 'number' && s.coverage !== ComprasPedidoRealComponent.COVERAGE_DEF) this.coberturaSucursal = false;
      if (typeof s.cBuy === 'boolean') this.cBuy.set(s.cBuy);
      if (typeof s.cTr === 'boolean') this.cTr.set(s.cTr);
      if (typeof s.cOver === 'boolean') this.cOver.set(s.cOver);
      if (Array.isArray(s.wbWarehouses)) this.wbWarehouses = s.wbWarehouses;
      if (typeof s.wbScopeNeeded === 'boolean') this.wbScopeNeeded.set(s.wbScopeNeeded);
    } catch { /* JSON inválido */ }
  }

  setMode(m: Mode): void {
    if (this.mode() === m) return;
    this.mode.set(m);
    if (m === 'muerto') this.loadDead();
    else if (m === 'sobrante') this.loadSobrante();
    else if (m === 'pedido') this.loadWorkbook();
    else if (m === 'ciclo') this.loadWorklist();
    // 'flujo' se carga solo (su componente).
  }

  /** RA-PRO.32 — carga la réplica del workbook (fila por SKU, columnas por punto de compra) +, en
   * paralelo, el modelo por-sucursal (compra/traspaso/sobrestock) que alimenta el detalle expandible. */
  /** Cambio de filtro → reinicia a la página 1 y recarga (workbook + enriquecimiento). */
  loadWorkbook(): void { this.wbFirst.set(0); this.fetchWorkbookPage(true); }

  /** Cambio de página (p-paginator) → solo trae la página; NO recarga el enriquecimiento (mismos filtros). */
  onWbPage(e: PaginatorState): void {
    const first = e.first ?? 0, rows = e.rows ?? 20;
    if (first === this.wbFirst() && rows === this.wbPageSize()) return;
    this.wbFirst.set(first); this.wbPageSize.set(rows);
    this.fetchWorkbookPage(false);
  }

  /**
   * RA-PRO.36.1/36.2 — Carga UNA página del workbook. SECUENCIAL (no 4 queries en paralelo que
   * saturaban Railway): el workbook (20 filas) corre solo primero → matriz interactiva rápido; luego,
   * SOLO en cambio de filtro (reloadEnrichment), las 3 fuentes por-sucursal (tags + detalle) cargan en
   * segundo plano. Paginar NO re-dispara el enriquecimiento (cubre los top ~1000 productos del filtro).
   */
  private fetchWorkbookPage(reloadEnrichment: boolean): void {
    const gen = ++this.reqGen;
    this.loading.set(true); this.error.set(false); this.saveFilters();
    this.coverageAplicada = this.coberturaSucursal ? null : this.coverage;
    // `[RA-UX.8]` Acá vivía `wbOpen.set(new Set())`: cambiar de página o de filtro —o generar una
    // requisición, que recarga— cerraba todo lo que el comprador tenía abierto. El conjunto está
    // indexado por producto, así que lo que no está en la página simplemente no se pinta.
    if (reloadEnrichment) {
      this.detailReady.set(false);
      this.trTotal.set(undefined); this.ovTotal.set(undefined);
      this.trasPend.set(new Set()); this.trasFallo.set(new Set());
      // `[RA-BORR.1]` ⛔ **ACÁ SE BORRABA EL PEDIDO, Y ÉSE ERA EL ACCIDENTE.**
      //
      // Vivían un `buyQty.set({})` + `buyUnit` + `buyDeliver` + `resetSel()` + `dirty.set(false)`,
      // con el argumento de que "cambio de filtro = otro universo". **No lo es:** las cantidades
      // están indexadas por `producto|sucursal`, llaves que NO cambian al filtrar — tanto, que el
      // propio código ya conservaba todo al PAGINAR, por esa misma razón. Lo único que un filtro
      // mueve es el *sugerido*, y una cantidad escrita a mano le gana a un sugerido por definición:
      // para eso se escribió.
      //
      // El costo era doble, y la segunda mitad es la que lo volvía invisible: `dirty.set(false)` en
      // la misma línea **apagaba las dos protecciones que ya existían** —el `unsavedChangesGuard` de
      // la ruta y el `beforeunload`— así que la pantalla no podía avisar ni queriendo. Medido el
      // 2026-10-08: **18 sitios llaman `loadWorkbook()`** (cada chip, el selector de cobertura, el
      // buscador, proveedor, marca, categoría, sucursales, cambiar de pestaña…), o sea 18 formas de
      // perder el trabajo sin una pregunta. Lo capturado típico son 7 renglones, p90 13 y 190 el
      // mayor de 686 pedidos reales.
      //
      // ⚠️ `queryEligible` SÍ se limpia: es "los productos con pedido de TODA la consulta", y la
      // consulta sí cambió. Lo marcado y su caché de renglones se conservan, que es lo que permite
      // armar una canasta de varios proveedores sin perder lo de antes.
      this.queryEligible.set(null);
    }
    this.api.workbook({
      ...this.wbQuery(),
      page: Math.floor(this.wbFirst() / this.wbPageSize()) + 1, pageSize: this.wbPageSize(),
    }).pipe(catchError(() => of(null as WorkbookResponse | null)), takeUntilDestroyed(this.destroyRef))
      .subscribe((r) => {
        if (gen !== this.reqGen) return;   // llegó tarde: otra consulta ya la reemplazó
        this.loading.set(false);
        // `[RA-PERF.8]` Una consulta que falló NO deja en pantalla la frescura de la anterior:
        // sería la edad de un dato que ya no se está mostrando.
        if (!r) { this.error.set(true); this.wbRows.set([]); this.frescura.set(FRESCURA_SIN_MEDIR); this.wbFrenos.set(null); return; }
        this.wbRows.set(r.rows); this.wbTotals.set(r.totals); this.wbTotal.set(r.total);
        this.wbFrenos.set(r.frenos ?? null);
        this.cobCols.set(r.coverage_mode === 'sucursal' ? (r.cobertura_columnas ?? null) : null);
        this.wbRung.set(r.unit_rung ?? null);
        this.wbAgotadosN.set(r.agotados_con_venta ?? null);
        this.frescura.set(r.freshness ?? FRESCURA_SIN_MEDIR);
        this.loadedAt.set(Date.now());
        // `[PQ.76]` El enriquecimiento (traspasos, sobrestock, ABC) se pide para los productos de la
        // PÁGINA, no para «los primeros 500 de la red»: el servidor topaba ahí y se sumaban como si
        // fueran el total. Al cambiar de filtro se pide la página más lo marcado; al paginar, sólo
        // lo que falte, y se AGREGA (reconstruir borraría las cantidades de traspaso ya editadas).
        if (!reloadEnrichment) {
          const faltan = [...new Set(r.rows.map((x) => x.product_id))].filter((p) => !this.enriquecidos.has(p));
          if (faltan.length) {
            // `[PQ.129]` Mientras viaja, la columna «Traspaso» dice «…», no «—» (que se lee «no hay traspaso»).
            this.trasPend.update((s) => new Set([...s, ...faltan]));
            this.fetchConsolidated(true, faltan).pipe(takeUntilDestroyed(this.destroyRef)).subscribe((res) => {
              if (gen !== this.reqGen) return;
              this.trasPend.update((s) => { const n = new Set(s); faltan.forEach((p) => n.delete(p)); return n; });
              if (!res.buy || !res.tr || !res.ov) { this.trasFallo.update((s) => new Set([...s, ...faltan])); return; }
              this.agregarEnriquecimiento(res.buy.rows, res.tr.rows, res.ov.rows);
              faltan.forEach((p) => this.enriquecidos.add(p));
            });
          }
        }
        if (reloadEnrichment) {
          const pids = [...new Set([...r.rows.map((x) => x.product_id), ...[...this.selected()].slice(0, 300)])];
          // Página vacía: igual se piden los totales (los KPIs son del filtro), pero sin renglones.
          // Una lista vacía de productos el servidor la lee como «sin filtro» y mandaría los 500
          // primeros de la red; un id que no existe trae sólo el renglón testigo con los totales.
          this.fetchConsolidated(true, pids.length ? pids : [NINGUN_PRODUCTO]).pipe(takeUntilDestroyed(this.destroyRef)).subscribe((res) => {
            if (gen !== this.reqGen) return;   // idem: el enriquecimiento de una consulta vieja
            this.buyRows.set(res.buy?.rows ?? []); this.trRows.set(res.tr?.rows ?? []); this.ovRows.set(res.ov?.rows ?? []);
            this.enriquecidos = new Set(res.buy && res.tr && res.ov ? pids : []);
            // Los KPIs son del filtro completo: el total del servidor, no la suma de lo que viajó.
            // Una lista que no respondió se declara (null), no se dibuja en cero.
            this.trTotal.set(res.tr ? Number(res.tr.total_valor) || 0 : null);
            this.ovTotal.set(res.ov ? Number(res.ov.total_valor) || 0 : null);
            this.rebuild(); this.detailReady.set(true);
          });
        }
      });
  }

  /** Los filtros de la consulta del workbook, sin paginar. Lo usan la página y la casilla "seleccionar todo". */
  private wbQuery() {
    const iad = this.fIad();
    return {
      supplier_id: this.fSupplier || undefined, brand_id: this.fBrand || undefined, category_id: this.fCategory || undefined, search: this.search.trim() || undefined,
      coverage_days: this.coberturaSucursal ? undefined : this.coverage,
      coverage_mode: this.coberturaSucursal ? ('sucursal' as const) : undefined,
      scope: this.wbScopeNeeded() ? ('needed' as const) : undefined,
      warehouse_ids: this.wbWarehouses.length ? this.wbWarehouses : undefined, group: 'branch' as const,
      iad: iad === 'all' ? undefined : iad,
      only_overstock: this.wbOnlyOver() || undefined,
      agotados: this.wbAgotados() || undefined,
      freno: this.wbFreno() || undefined,
    };
  }

  /** forkJoin de las 3 fuentes por-sucursal. ignoreWarehouse=true (Vista Excel) trae todas las sucursales. */
  private fetchConsolidated(ignoreWarehouse: boolean, product_ids?: string[]) {
    const wh = ignoreWarehouse ? undefined : (this.fWarehouse || undefined);
    const sup = this.fSupplier || undefined, s = this.search.trim() || undefined, cat = this.fCategory || undefined;
    const brand = this.fBrand || undefined;
    // `[PQ.76]` Con `product_ids` el servidor no topa en 500: trae todos los renglones de esos productos.
    const pageSize = product_ids ? 5000 : 1000;
    // `[PQ.171]` Los traspasos, de la MISMA selección de sucursales que el pedido (la que recibe o la que
    // manda). Antes venía la red entera: la lista decía «+8 cj» y en las sucursales elegidas no estaban,
    // caían en «Ver N traspasos más» (reporte de Compras, 2026-11-30).
    const sel = ignoreWarehouse && this.wbWarehouses.length ? this.wbWarehouses : undefined;
    return forkJoin({
      buy: this.api.purchaseSuggestion({ supplier_id: sup, brand_id: brand, category_id: cat, warehouse_id: wh, scope: 'needed', search: s, coverage_days: this.coverage, pageSize, product_ids })
        .pipe(catchError(() => of(null as PurchaseSuggestionResponse | null))),
      tr: this.api.transferSuggestion({ warehouse_id: wh, warehouse_ids: sel, supplier_id: sup, brand_id: brand, category_id: cat, search: s, coverage_days: this.coverage, pageSize, product_ids })
        .pipe(catchError(() => of(null as TransferSuggestionResponse | null))),
      // `[PQ.172]` El sobrestock, también de las sucursales elegidas (antes, toda la red).
      ov: this.api.overstock({ warehouse_id: wh, warehouse_ids: sel, supplier_id: sup, brand_id: brand, category_id: cat, search: s, over_days: 90, pageSize, product_ids })
        .pipe(catchError(() => of(null as OverstockResponse | null))),
    });
  }

  /** `[PQ.76]` Una cifra que sale de una lista: cargando, no medida o el total del servidor. Nunca un 0 inventado. */
  private kpiDeLista(label: string, v: number | null | undefined, sub: string, tone?: MetricTone): MetricStripItem {
    // `format: 'text'` explícito. El strip ya pinta como texto lo que no es número (`isText`), así que
    // no es lo que evita el 0; lo que lo evita es no devolver nunca un número inventado.
    if (v === undefined) return { label, value: '…', format: 'text', tone: 'muted', sub: 'cargando' };
    if (v === null) return { label, value: '—', format: 'text', tone: 'muted', sub: 'no se pudo medir' };
    return { label, value: v, format: 'currency', tone, sub };
  }

  pedidoKpi(): MetricStripItem[] {
    const t = this.wbTotals();
    return [
      // [PQ.162] Lo que se va a pagar. Un backend anterior no trae pedido_ci: entonces se dice sin IVA.
      t.pedido_ci != null
        ? { label: 'A comprar', value: t.pedido_ci, format: 'currency', tone: 'brand',
            sub: 'con IVA e IEPS · venta × cobertura' + (t.pedido_sin_tasa ? ` · ${t.pedido_sin_tasa} sin tasa en Kepler` : '') }
        : { label: 'A comprar', value: t.pedido, format: 'currency', tone: 'brand', sub: 'sin IVA · venta × cobertura' },
      // `[PQ.76]` Total del filtro completo (el del servidor). Antes era la suma de los primeros 500
      // renglones: medido el 2026-11-05, $3.5 M de $5.0 M en traspasos y $9.5 M de $13.2 M en sobrestock.
      // [PQ.171] Del mismo alcance que «A comprar». No sólo sale del CEDIS: Padre Hidalgo, Canindo y Morelia Abastos también mandan.
      this.kpiDeLista('A traspasar', this.trTotal(), (this.wbWarehouses.length ? 'que reciben o mandan tus sucursales' : 'en toda la red') + ' · con impuestos'),
      // [PQ.172] Del mismo alcance: antes sumaba el inmovilizado de toda la red aunque eligieras sucursales.
      this.kpiDeLista('Sobrestock', this.ovTotal(), 'inmovilizado ' + (this.wbWarehouses.length ? 'en tus sucursales' : 'en toda la red') + ' · con impuestos', 'warn'),
      // [PQ.74] «SKUs» salió: el paginador dice cuántos productos hay.
      // `[PQ.38]` Los dos operandos de «Días de existencia», a la vista y con los mismos filtros que
      // la tabla: la venta va A PRECIO (suma de «Valor venta»), la existencia AL COSTO (suma de
      // «Valor exist.»). Si hay almacenes sin valuar (U.2) la bajada lo dice: el total es parcial.
      { label: 'Valor venta', value: t.venta, format: 'currency', sub: 'últimos 30 días, a precio con IVA' },
      { label: 'Valor existencia', value: t.exis, format: 'currency', sub: this.valorExisSub() },
      // `[RA-PRO.49]` El par: lo que HAY y lo que se BUSCA, uno al lado del otro. Suelto, "Cobertura
      // 30 días objetivo" no dice si estamos arriba o abajo de la meta; el número de al lado es el
      // que lo contesta. Va ANTES del objetivo porque se lee "tengo N, quiero M".
      // El guion sólo llega a la pantalla si además se declara `format: 'text'`. Sin eso el strip
      // toma la rama numérica y `Number('—') || 0` lo pinta como **0** — justo el cero que este
      // KPI documenta que nunca hay que dibujar (ADR-056), y encima con la bajada diciendo
      // "sin demanda medida" al lado. Mismo patrón que ya usa `vendor-history` para km/h.
      // ⚠️ (2026-11-05, PQ.74) Ya no es así: `isText()` del strip pinta como texto todo valor que no
      // sea número, con o sin `format`. El `format: 'text'` se deja por explícito, no porque evite un 0.
      this.diasInventario() == null
        ? { label: 'Días de existencia', value: '—', format: 'text', sub: this.diasInventarioSub() }
        : { label: 'Días de existencia', value: this.diasInventario()!, sub: `${this.diasInventarioSub()} · objetivo ${this.objetivoCorto()}` },
      // [PQ.74] «Cobertura» salió como cifra aparte: el selector de cobertura la dice con su nota, y
      // el objetivo quedó en la bajada de «Días de existencia», que es con lo que se compara.
    ];
  }

  /**
   * `[RA-PRO.49]` **Días de inventario en existencia** de lo filtrado.
   *
   * `inventario al costo ÷ (venta 30d al costo ÷ 30.4)`. Es un cociente de DINERO a propósito, por
   * dos razones medidas:
   *   1. **La unidad se cancela.** Sumar cajas de SKUs distintos mezcla una caja de chicles con
   *      una de azúcar; el dinero es el árbitro (ADR-059). Y arriba y abajo va el MISMO
   *      `caja_cost`, así que el margen también se cancela — por eso el denominador es la venta
   *      **al costo** y no `venta` (que está a precio y devolvería los días cortos por el margen).
   *   2. **Cubre las mismas celdas.** El backend gatea las dos sumas con el mismo veredicto de
   *      peldaño (U.2), así que no se divide el inventario de un universo entre la venta de otro.
   *
   * `null` cuando no hay demanda medida — nunca `0` ni `∞` (ADR-056).
   *
   * **El divisor es 30.4, el mismo que la columna "Días inv." del desglose** (decisión de Edgar,
   * 2026-09-15): es el convenio de días del mes que el comprador ya usa en su Excel. Se eligió
   * por encima de 30 porque los dos números que la pantalla MUESTRA en días tienen que poder
   * compararse entre sí — el de arriba con el de cada sucursal. La diferencia es 1.3%, así que
   * lo que se gana no es precisión sino que nadie tenga que preguntarse por qué no cuadran.
   *
   * ⚠️ Queda una divergencia, y es a propósito: el filtro "Con sobrestock" del backend sigue
   * cortando con `exis × 30 / vta > 90`. Es un UMBRAL de filtro, no un número en pantalla, así
   * que no se compara con nada a la vista.
   */
  diasInventario(): number | null {
    const t = this.wbTotals();
    const ventaDiaria = t.venta_costo == null ? 0 : t.venta_costo / 30.4;
    if (!(ventaDiaria > 0) || !(t.exis > 0)) return null;
    return Math.round(t.exis / ventaDiaria);
  }

  /**
   * La bajada DICE por qué no hay número, en vez de dejar un guion sin explicación — y las **tres
   * ausencias llevan etiquetas distintas** (ADR-059 regla 4), porque piden trabajos distintos:
   *   · `undefined` → la API que respondió no manda el campo (build viejo / sin redesplegar).
   *   · `null`      → la API sí respondió: no hay demanda medida (revisar el feed del fact).
   *   · sin existencia valuada → hay demanda pero el inventario no se pudo valuar (peldaño, U.2).
   * Fundirlas en un "sin datos" manda a revisar el lugar equivocado.
   */
  /** `[PQ.38]` Al costo; si el peldaño dejó SKUs sin valuar, el total no los incluye y se dice. */
  valorExisSub(): string {
    const g = this.rungGap();
    return g ? `con impuestos · faltan ${g.skus} SKU por valuar` : 'con impuestos, hoy';
  }

  diasInventarioSub(): string {
    const t = this.wbTotals();
    if (t.venta_costo === undefined) return 'dato no disponible';
    if (t.venta_costo === null) return 'sin demanda medida';
    if (!(t.exis > 0)) return 'sin existencia valuada';
    // La etiqueta ya dice "Días de existencia", así que la bajada no la repite: dice de CUÁNDO
    // es el número, que es lo que lo hace comparable con el objetivo de al lado.
    return 'lo que hay hoy';
  }

  /** Opciones del segmented de cobertura. Los mismos 14/30/45 que eran chips sueltos. */
  /** `[RA-FIX.4]` La conversión cajas→piezas, expuesta para la plantilla: una sola definición
   *  (vive en `pedido-redondeo.ts`) para el acuse en pantalla y para las dos exportaciones. */
  readonly piezasDeCajas = piezasDeCajas;

  readonly coverageOpts: SegOption[] = [
    // `[PQ.44]` D25: la base es la cobertura de cada sucursal (la de su mesa); los días la fijan para todas.
    { label: 'Cada sucursal', value: 'suc' },
    { label: '14d', value: '14' }, { label: '30d', value: '30' }, { label: '45d', value: '45' },
  ];
  /** Vista. Era un role="tablist" sin tabpanel; ahora radiogroup con teclado. */
  readonly modeOpts: SegOption[] = [
    { label: 'Ciclo', value: 'ciclo' }, { label: 'Pedido', value: 'pedido' },
    // `[RA.SOB]` Va PEGADA a Pedido y antes de Stock muerto: es la otra cara de la misma decisión
    // (qué comprar se decide mirando qué sobra), mientras que Stock muerto es un universo distinto
    // —lo que no tiene política de reorden— y no se lee en el mismo momento.
    { label: 'Sobrante', value: 'sobrante' },
    { label: 'Stock muerto', value: 'muerto' }, { label: 'Flujo', value: 'flujo' },
  ];

  /** Valor por default de la cobertura — el mismo que arranca `coverage`. */
  private static readonly COVERAGE_DEF = 30;

  /**
   * Cuántos filtros están puestos. Se muestra en el botón Limpiar y decide si existe: sin filtros
   * el botón no aparece (un "Limpiar" permanentemente deshabilitado es ruido, no información).
   * La cobertura cuenta sólo si NO está en su valor por default.
   */
  /**
   * `[RA-UX.10]` Revisión de los filtros. ⛔ `filtrosActivos` es un `computed` que lee campos que NO
   * son signals (`fSupplier`, `search`, `coverage`…): sin una dependencia que cambie, se quedaba con el
   * primer valor y «Limpiar (n)» no aparecía al elegir un proveedor. Se sube en `saveFilters()`, que
   * corre en cada consulta — o sea, cada vez que un filtro cambia de verdad.
   */
  private readonly filtrosRev = signal(0);
  readonly filtrosActivos = computed(() => {
    this.filtrosRev();
    let n = 0;
    if (this.fSupplier) n++;
    if (this.fBrand) n++;
    if (this.fCategory) n++;
    if (this.wbWarehouses.length) n++;
    if (this.search.trim()) n++;
    if (!this.coberturaSucursal) n++;
    if (this.wbScopeNeeded()) n++;
    if (this.wbOnlyOver()) n++;
    if (this.wbFreno()) n++;
    if (this.wbAgotados()) n++;
    if (this.fIad() !== 'all') n++;
    return n;
  });

  // ── `[RA-UX.10]` La segunda fila de filtros ──────────────────────────────────────────────
  /** Los filtros que viven en «Más filtros». Con alguno puesto, la fila no se esconde. */
  readonly masActivos = computed(() => {
    this.filtrosRev();
    let n = 0;
    if (this.fBrand) n++;
    if (this.fCategory) n++;
    if (this.wbWarehouses.length) n++;
    if (this.wbOnlyOver()) n++;
    if (this.wbFreno()) n++;
    if (this.fIad() !== 'all') n++;
    return n;
  });
  /** `null` = la persona no la tocó: se abre sola si hay algo puesto ahí. */
  readonly masFiltrosAbierto = signal<boolean | null>(null);
  readonly mostrarMas = computed(() => this.masFiltrosAbierto() ?? this.masActivos() > 0);
  /** El porqué del aviso de «sin valuar», a un clic. */
  readonly rungAbierto = signal(false);

  // ── `[RA-UX.10]` El foco vuelve a quien abrió ──────────────────────────────────────────
  // Medido en vivo: al cerrar «En camino» con Escape el foco caía en <body> — quien navega con
  // teclado perdía su lugar en la tabla y tenía que volver a tabular desde arriba (43 Tabs).
  private focoPrevio: HTMLElement | null = null;
  private recordarFoco(): void {
    const el = (typeof document !== 'undefined' ? document.activeElement : null) as HTMLElement | null;
    // Desde dentro del cajón de la requisición, el que vuelve es el botón que lo abrió.
    const enCajon = el?.closest?.('.sp-panel');
    this.focoPrevio = enCajon ? (document.querySelector('.pr-cart-btn') as HTMLElement | null) : (el && el !== document.body ? el : null);
  }
  volverFoco(): void {
    const el = this.focoPrevio;
    this.focoPrevio = null;
    if (el && el.isConnected) setTimeout(() => el.focus(), 0);
  }
  abrirCarrito(): void { this.recordarFoco(); this.carritoAbierto.set(true); }
  cerrarCarrito(abierto: boolean): void { this.carritoAbierto.set(abierto); this.cambiando.set(null); if (!abierto) this.volverFoco(); }

  /**
   * `[RA-UX.10]` Abrir un producto lo MUESTRA. Medido en vivo: el desglose nacía debajo del borde y
   * detrás de la barra — se veían 60 px de 355, y el clic parecía no haber hecho nada. Se desplaza
   * lo mínimo para que entre entero (`scroll-margin` le deja lugar a la barra fija).
   */
  private mostrarDesglose(pid: string): void {
    afterNextRender(() => {
      const el = typeof document !== 'undefined' ? document.getElementById('pr-exp-' + pid) : null;
      if (!el || typeof el.scrollIntoView !== 'function') return;
      const quieto = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({ block: 'nearest', behavior: quieto ? 'auto' : 'smooth' });
    }, { injector: this.injector });
  }

  /** Deja la pantalla como recién abierta y recarga una sola vez. */
  limpiarFiltros(): void {
    this.fSupplier = null; this.fBrand = null; this.fCategory = null;
    this.wbWarehouses = []; this.search = '';
    this.coverage = ComprasPedidoRealComponent.COVERAGE_DEF;
    this.coberturaSucursal = true;
    this.wbScopeNeeded.set(false);
    this.wbOnlyOver.set(false);
    this.wbFreno.set(false);
    this.wbAgotados.set(false);
    this.fIad.set('all');
    this.toolbarIdx.set(0);
    this.masFiltrosAbierto.set(null);
    this.loadWorkbook();
  }

  /**
   * Roving tabindex del toolbar de filtros (patrón WAI-ARIA `toolbar`): el grupo entero es UN tab
   * stop y las flechas mueven el foco dentro. Es el mismo criterio que `app-segmented` (SM.30):
   * cinco paradas de tabulador seguidas obligan a cruzarlas todas para llegar a la tabla.
   *
   * A diferencia de un radiogroup, acá el foco NO selecciona: son toggles independientes, así que
   * moverse con flechas no debe activarlos. Se activa con Enter/Espacio, que es el default del
   * `<button>` y por eso no hay que interceptarlo.
   */
  // ⚠️ La guarda de la rueda (scrollear sobre un input numérico enfocado cambiaba su valor) vivía
  // acá y se fue a `libs/ui-web` — `installNumberWheelGuard`, un listener por app en `main.ts`.
  // Esta pantalla no era la única expuesta: eran 30 archivos y sólo ésta estaba cubierta. Un
  // handler por componente se olvida en el siguiente, que es exactamente cómo se llegó a 29 sin
  // guarda. Ver DESIGN.md D.5.

  /**
   * Teclado de la columna de captura: **las flechas MUEVEN ENTRE CAMPOS, no incrementan.**
   *
   * `input[type=number]` usa ↑↓ para sumar/restar de a uno, y eso choca de frente con lo que
   * necesita una columna de captura: bajar al siguiente renglón. Gana bajar. Razones:
   *  · Ley de Jakob — esto es una tabla y el usuario ya sabe Excel: en una columna de números las
   *    flechas cambian de celda. Reinventar eso frena a quien captura todo el día.
   *  · El valor se escribe, no se incrementa: pedir 24 cajas a golpe de flecha son 24 pulsaciones.
   *  · El spinner ya se retiró (D.5), así que el incremento ni siquiera tiene affordance visual.
   *
   *   ↑ ↓            campo anterior / siguiente de la columna
   *   Enter          siguiente (Shift+Enter: anterior) — el gesto de Excel
   *   ← →            [RA-PRO.57] restar / sumar un paso (Compras lo pidió para ajustar sin teclear;
   *                  con decimales cae al entero, ver `pasoCantidad`). Se pierde mover el cursor
   *                  dentro del número, que casi no se usa: al llegar el valor ya está seleccionado.
   *   Alt + ↑ ↓      el mismo paso, para quien ya lo usaba
   *
   * En celular y tableta el paso tiene botones − / + (ver `stepStart`).
   *
   * Al llegar se hace `select()`: teclear reemplaza, que es lo que espera quien viene capturando.
   * El recorrido usa el orden del DOM de los `.pr-qty` visibles, así que cruza filas abiertas en
   * el mismo orden en que se ven.
   */
  onQtyKey(ev: KeyboardEvent): void {
    // [PQ.129.2] Ctrl + ← → cambia a la caja de al lado del mismo renglón (Traspaso ↔ Pedir). Va primero:
    // con Ctrl, `pasoPorTecla` no da paso, así que no compiten.
    if (moverEnRenglon(ev, '.pr-qty, .pr-qty-tr')) return;
    const el = ev.target as HTMLInputElement;
    const up = ev.key === 'ArrowUp';
    const down = ev.key === 'ArrowDown';
    const enter = ev.key === 'Enter';
    // [RA-PRO.57] ← → (y Alt + ↑ ↓) suman o restan un paso en la unidad de captura. Qué tecla hace
    // qué lo decide `pasoPorTecla` (probada); con modificadores queda lo nativo.
    const bump = pasoPorTecla(ev);
    if (bump) {
      ev.preventDefault();
      el.value = String(pasoCantidad(Number(el.value), bump));
      el.dispatchEvent(new Event('input', { bubbles: true }));   // que ngModel se entere
      el.select();                                                // teclear sigue reemplazando
      return;
    }
    if (!up && !down && !enter) return;

    const fields = Array.from(
      // [PQ.129] Cada columna es su propia cadena: Enter en «Pedir» va al «Pedir» de abajo, y en un traspaso,
      // al traspaso de abajo. Mezclarlas metía un traspaso en medio de la captura del pedido.
      document.querySelectorAll<HTMLInputElement>((el.classList.contains('pr-qty-tr') ? '.pr-qty-tr' : '.pr-qty') + ':not([disabled]):not([readonly])'),
    ).filter((n) => n.offsetParent !== null);       // sólo los visibles (hay tabs colapsadas)
    const i = fields.indexOf(el);
    if (i < 0) return;

    const dir = up || (enter && ev.shiftKey) ? -1 : 1;
    const next = fields[i + dir];
    ev.preventDefault();                            // corta el incremento nativo del ↑↓
    if (!next) return;                              // en el borde no hace nada (no da la vuelta:
    next.focus();                                   // dar la vuelta en captura desorienta)
    next.select();
  }

  readonly toolbarIdx = signal(0);
  onToolbarKey(ev: KeyboardEvent): void {
    const k = ev.key;
    if (k !== 'ArrowRight' && k !== 'ArrowLeft' && k !== 'Home' && k !== 'End') return;
    const host = ev.currentTarget as HTMLElement;
    const items = Array.from(host.querySelectorAll<HTMLButtonElement>('button:not([disabled])'));
    if (!items.length) return;
    const cur = Math.max(0, items.indexOf(document.activeElement as HTMLButtonElement));
    const next = k === 'Home' ? 0
      : k === 'End' ? items.length - 1
      : k === 'ArrowRight' ? (cur + 1) % items.length
      : (cur - 1 + items.length) % items.length;
    ev.preventDefault();
    this.toolbarIdx.set(next);
    items[next].focus();
  }
  /**
   * Preset de cobertura. Llama `loadWorkbook()` —NO `loadAll()`— para conservar exactamente el
   * comportamiento que tenían los chips: el preset recarga el workbook, no el resto de la pantalla.
   * (Este método existía desde antes llamando a `loadAll()` y no lo invocaba nadie: código muerto.)
   */
  setCoverage(d: string | number): void {
    if (d === 'suc') { this.coberturaSucursal = true; this.loadWorkbook(); return; }
    const n = typeof d === 'number' ? d : parseInt(d, 10);
    if (!Number.isFinite(n)) return;
    this.coberturaSucursal = false;
    this.coverage = n;
    this.loadWorkbook();
  }
  /** `[PQ.44]` Escribir un número fija la cobertura para todas; vaciar el campo no cambia nada. */
  coberturaTecleada(v: number | null): void {
    if (v == null) return;
    this.coverage = v;
    this.coberturaSucursal = false;
    this.coberturaLuego();
  }
  /** Días → sucursales: los que usó el backend o, con cobertura fija, la tabla de la mesa por columna. */
  private diasPorSucursal(): Map<number, string[]> {
    const cols = this.cobCols();
    const codes = cols ? Object.keys(cols)
      : [...new Set(this.wbRows().flatMap((r) => Object.keys(r.cells ?? {})))].filter((c) => c !== 'GENERAL');
    const m = new Map<number, string[]>();
    for (const c of codes) {
      const d = cols?.[c] ?? coberturaAutoabasto(c);
      m.set(d, [...(m.get(d) ?? []), this.sucNom(c)]);
    }
    return m;
  }
  /** «la de cada sucursal (21 o 30 días)» o «45 días». Para la tarjeta, el resumen, el PDF y la exportación. */
  /** `[PQ.74]` El objetivo en pocas letras, junto a «Días de existencia»: «30 d» o «21 o 30 d». */
  objetivoCorto(): string {
    if (!this.coberturaSucursal) return `${this.coverageAplicada ?? this.coverage} d`;
    const dias = [...this.diasPorSucursal().keys()].sort((a, b) => a - b);
    return dias.length ? `${dias.join(' o ')} d` : 'el de cada sucursal';
  }
  coberturaCorta(): string {
    if (!this.coberturaSucursal) return `${this.coverageAplicada ?? this.coverage} días`;
    const dias = [...this.diasPorSucursal().keys()].sort((a, b) => a - b);
    return dias.length ? `la de cada sucursal (${dias.join(' o ')} días)` : 'la de cada sucursal';
  }
  /** La línea de la barra: con qué cobertura sale, y si difiere de la que usa cada mesa. */
  coberturaNota(): string {
    const m = this.diasPorSucursal();
    if (this.coberturaSucursal) {
      const g = [...m.entries()].sort((a, b) => a[1].length - b[1].length);
      if (g.length < 2) return g.length ? `Todas con ${g[0][0]} d, la de su mesa.` : 'Cada sucursal con la cobertura de su mesa.';
      const [chico, ...resto] = g;
      return `Como en su mesa: ${chico[0]} d en ${chico[1].join(', ')}; ${resto.map(([d]) => d + ' d').join(', ')} en las demás.`;
    }
    const dias = [...m.keys()].sort((a, b) => a - b);
    return dias.some((d) => d !== this.coverage)
      ? `Calculado con ${this.coverage} d para todas; en su mesa cada sucursal pide con ${dias.join(' o ')} d.`
      : '';
  }
  // ── `[RA-UX.6]` Filtros que reaccionan solos ────────────────────────────────────────────────
  // La búsqueda sólo corría con Enter (sin botón ni pista: escribir y esperar no hacía nada, y
  // borrar el texto no volvía a la lista completa) y la cobertura sólo al perder el foco (con − / +
  // el campo decía 31 d y la tabla seguía en 30). Ahora las dos se aplican al detenerse; Enter y
  // salir del campo las aplican YA. `reqGen` ya descarta las respuestas viejas.
  private static readonly RESPIRO_MS = 500;
  private buscarTimer: ReturnType<typeof setTimeout> | null = null;
  private coberturaTimer: ReturnType<typeof setTimeout> | null = null;
  /** La cobertura con la que se pidió la tabla que está en pantalla. */
  private coverageAplicada: number | null = null;
  private readonly filtrosCleanup = this.destroyRef.onDestroy(() => {
    if (this.buscarTimer) clearTimeout(this.buscarTimer);
    if (this.coberturaTimer) clearTimeout(this.coberturaTimer);
  });

  buscarLuego(): void {
    if (this.buscarTimer) clearTimeout(this.buscarTimer);
    this.buscarTimer = setTimeout(() => this.buscarYa(), ComprasPedidoRealComponent.RESPIRO_MS);
  }
  /** Aplica la búsqueda en la vista abierta: cada pestaña tiene su propia consulta. */
  buscarYa(): void {
    if (this.buscarTimer) { clearTimeout(this.buscarTimer); this.buscarTimer = null; }
    switch (this.mode()) {
      case 'pedido': this.loadWorkbook(); break;
      case 'ciclo': this.loadWorklist(); break;
      case 'muerto': this.loadDead(); break;
      case 'sobrante': if (this.sobLente() === 'compra') this.loadPostmortem(); else this.loadSobrante(); break;
      default: break;   // 'flujo' no tiene buscador
    }
  }
  coberturaLuego(): void {
    if (this.coberturaTimer) clearTimeout(this.coberturaTimer);
    this.coberturaTimer = setTimeout(() => this.coberturaYa(), ComprasPedidoRealComponent.RESPIRO_MS);
  }
  coberturaYa(): void {
    if (this.coberturaTimer) { clearTimeout(this.coberturaTimer); this.coberturaTimer = null; }
    // `[PQ.44]` En «cada sucursal» el campo está vacío: salir de él no cambia nada que recargar.
    if (this.coberturaSucursal) return;
    const n = Number(this.coverage);
    // Campo vacío o fuera de rango a medio teclear: no se pide nada con un número que nadie quiso.
    if (!Number.isFinite(n) || n < 1 || n > 120) return;
    if (n === this.coverageAplicada) return;
    this.loadWorkbook();
  }

  tick(): void { this.tickN.update((n) => n + 1); }

  /** Carga las 3 fuentes (compra needed / traspasos / sobrestock) y arma el modelo unificado. */
  loadAll(): void {
    this.loading.set(true); this.error.set(false); this.saveFilters();
    this.fetchConsolidated(false).pipe(takeUntilDestroyed(this.destroyRef)).subscribe((res) => {
      this.loading.set(false);
      if (!res.buy && !res.tr && !res.ov) { this.error.set(true); this.buyRows.set([]); this.trRows.set([]); this.ovRows.set([]); this.rebuild(); return; }
      this.buyRows.set(res.buy?.rows ?? []);
      this.trRows.set(res.tr?.rows ?? []);
      this.ovRows.set(res.ov?.rows ?? []);
      this.rebuild(); this.detailReady.set(true);
    });
  }

  /** Reconstruye el modelo unificado (una sola vez por carga; qty editable persiste en cada URow). */
  private rebuild(): void {
    this.urows.set(this.aURows(this.buyRows(), this.trRows(), this.ovRows()));
    this.sellarCarga();
  }

  /**
   * `[PQ.76]` Agrega las listas de productos que todavía no estaban (una página nueva) SIN
   * reconstruir lo cargado: `rebuild()` crea renglones nuevos y perdería las cantidades de
   * traspaso que el comprador ya editó en otra página.
   */
  private agregarEnriquecimiento(buy: PurchaseSuggestionRow[], tr: TransferSuggestionRow[], ov: OverstockRow[]): void {
    this.buyRows.update((a) => [...a, ...buy]);
    this.trRows.update((a) => [...a, ...tr]);
    this.ovRows.update((a) => [...a, ...ov]);
    this.urows.update((u) => [...u, ...this.aURows(buy, tr, ov)]);
    this.tick();
  }

  private aURows(buyRows: PurchaseSuggestionRow[], trRows: TransferSuggestionRow[], ovRows: OverstockRow[]): URow[] {
    const out: URow[] = [];
    for (const r of buyRows) {
      out.push({
        type: 'comprar', product_id: r.product_id, sku: r.sku, nombre: r.nombre,
        warehouse_code: r.warehouse_code || '—', warehouse_id: r.warehouse_id ?? null,
        supplier_id: r.supplier_id ?? null, supplier_name: r.supplier_name ?? null,
        from_code: null, from_warehouse_id: null, to_warehouse_id: null,
        uxc: Number(r.uxc) || 1, unit_cost: Number(r.unit_cost) || 0,
        unit_cost_ci: conImpuestos(Number(r.unit_cost) || 0, this.impDe(r.product_id, r.warehouse_id)),
        qty: Math.round(Number(r.suggested_units) || 0), editable: true,
        on_hand: Number(r.on_hand_units) || 0, cover: r.days_cover ?? null, sell_daily: Number(r.sell_daily_cajas) || 0,
        deficit: 0, surplus: 0, days_on_hand: null,
        fill_rate: r.fill_rate ?? null, abc_class: r.abc_class ?? null, unit_source: r.unit_source, buy: r,
      });
    }
    for (const r of trRows) {
      out.push({
        type: 'traspaso', product_id: r.product_id, sku: r.sku, nombre: r.nombre,
        warehouse_code: r.to_code || '—', warehouse_id: r.to_warehouse_id ?? null,
        supplier_id: null, supplier_name: r.supplier_name ?? null,
        from_code: r.from_code ?? null, from_warehouse_id: r.from_warehouse_id ?? null, to_warehouse_id: r.to_warehouse_id ?? null,
        uxc: Number(r.uxc) || 1, unit_cost: Number(r.unit_cost) || 0,
        unit_cost_ci: Number(r.unit_cost_ci ?? r.unit_cost) || 0,
        qty: Math.round(Number(r.transfer_cajas) || 0), editable: true,
        on_hand: 0, cover: null, sell_daily: 0, deficit: Number(r.deficit_cajas) || 0, surplus: 0, days_on_hand: null,
        fill_rate: null, abc_class: null, unit_source: undefined, buy: null,
      });
    }
    for (const r of ovRows) {
      out.push({
        type: 'sobre', product_id: r.product_id, sku: r.sku, nombre: r.nombre,
        warehouse_code: r.warehouse_code || '—', warehouse_id: r.warehouse_id ?? null,
        supplier_id: null, supplier_name: r.supplier_name ?? null,
        from_code: null, from_warehouse_id: null, to_warehouse_id: null,
        uxc: Number(r.uxc) || 1, unit_cost: Number(r.unit_cost) || 0, unit_cost_ci: Number(r.unit_cost) || 0,
        qty: Math.round(Number(r.surplus_cajas) || 0), editable: false,
        on_hand: Number(r.on_hand_cajas) || 0, cover: null, sell_daily: 0, deficit: 0,
        surplus: Number(r.surplus_cajas) || 0, days_on_hand: r.days_on_hand ?? null,
        fill_rate: null, abc_class: null, unit_source: undefined, buy: null,
      });
    }
    return out;
  }

  /** Lo que `rebuild()` hacía después de armar los renglones. */
  private sellarCarga(): void {
    this.tick();
    this.loadedAt.set(Date.now());   // sella frescura
    // `[RA-BORR.1]` Datos frescos NO quiere decir "sin ediciones pendientes": desde que el cambio
    // de filtro dejó de borrar lo capturado, puede haber cantidades escritas a mano que sobreviven
    // a esta recarga. Apagar `dirty` acá dejaría mudo al guard de la ruta y al `beforeunload`
    // justo cuando hay trabajo que perder — que es la mitad silenciosa del defecto de arriba.
    if (!Object.keys(this.buyQty()).length) this.dirty.set(false);
  }

  private readonly typeOrder: Record<UType, number> = { comprar: 0, traspaso: 1, sobre: 2 };
  /** Lista plana filtrada por chips y ORDENADA por sucursal (para el rowGroup subheader), en el
   *  orden canónico de tiendas compartido con el backend (@megadulces/contracts). */
  flatRows = computed<URow[]>(() => {
    const show = { comprar: this.cBuy(), traspaso: this.cTr(), sobre: this.cOver() } as Record<UType, boolean>;
    return this.urows()
      .filter((r) => show[r.type])
      .sort((a, b) => compareWarehouseCodes(a.warehouse_code, b.warehouse_code) || this.typeOrder[a.type] - this.typeOrder[b.type] || (b.qty * b.unit_cost) - (a.qty * a.unit_cost));
  });

  /** Subtotales por sucursal (código → $ comprar/traspaso/sobre + cajas). */
  /** `[PQ.76]` Los productos de la página: la barra dice «En esta página» y suma sólo éstos. */
  private readonly paginaPids = computed(() => new Set(this.wbRows().map((r) => r.product_id)));
  private readonly subs = computed(() => {
    this.tickN();
    const m = new Map<string, Grp>();
    const pag = this.paginaPids();
    for (const r of this.flatRows()) {
      if (!pag.has(r.product_id)) continue;
      const g = m.get(r.warehouse_code) ?? { code: r.warehouse_code, name: this.nameOf(r.warehouse_code), buy: 0, tr: 0, over: 0, buyCj: 0, trCj: 0, n: 0 };
      const val = r.qty * r.unit_cost_ci;   // [PQ.164]
      if (r.type === 'comprar') { g.buy += val; g.buyCj += r.qty; }
      else if (r.type === 'traspaso') { g.tr += val; g.trCj += r.qty; }
      else g.over += val;
      g.n++;
      m.set(r.warehouse_code, g);
    }
    return m;
  });
  grp(code: string): Grp | undefined { return this.subs().get(code); }
  grpCount = computed(() => this.subs().size);

  // Renglones de la tabla: por cada sucursal un __header (siempre visible) y, si está EXPANDIDA,
  // sus productos debajo. Colapso manual (PrimeNG 18 no tiene expandableRowGroups). flatRows ya
  // viene ordenado por warehouse_code → los grupos quedan contiguos (Map preserva orden de inserción).
  readonly displayRows = computed<Array<URow | { __header: true; warehouse_code: string }>>(() => {
    const exp = this.expandedGroups();
    const byGroup = new Map<string, URow[]>();
    for (const r of this.flatRows()) {
      const arr = byGroup.get(r.warehouse_code);
      if (arr) arr.push(r); else byGroup.set(r.warehouse_code, [r]);
    }
    const out: Array<URow | { __header: true; warehouse_code: string }> = [];
    for (const [code, rows] of byGroup) {
      out.push({ __header: true, warehouse_code: code });
      if (exp[code]) out.push(...rows);
    }
    return out;
  });
  // RA-PRO.47 — la compra de la barra sale del MISMO desglose que el botón Requisición ordena, así
  // que decir y hacer no se pueden separar. Alcance = los productos de ESTA página (que es lo que
  // el botón global arma); el KPI "A comprar" de arriba es el total del filtro completo, server-side.
  totBuy = computed(() => this.wbRows().reduce((s, r) => s + this.sumValorCI(r), 0));   // [PQ.162]
  totBuyCajas = computed(() => this.wbRows().reduce((s, r) => s + this.sumCajas(r), 0));
  totTr = computed(() => { let s = 0; this.subs().forEach((g) => (s += g.tr)); return s; });
  totOver = computed(() => { let s = 0; this.subs().forEach((g) => (s += g.over)); return s; });
  totCajas = computed(() => {
    let tr = 0; this.subs().forEach((g) => (tr += g.trCj));
    return this.totBuyCajas() + tr;
  });

  loadDead(): void {
    const gen = ++this.reqGen;
    this.loading.set(true); this.saveFilters();
    this.api.deadStock({ search: this.search.trim() || undefined, pageSize: 200 })
      .pipe(catchError(() => of(null)), takeUntilDestroyed(this.destroyRef))
      .subscribe((r) => {
        if (gen !== this.reqGen) return;
        this.loading.set(false); this.deadRows.set(r?.rows ?? []); this.deadValue.set(Number(r?.total_value) || 0); this.loadedAt.set(Date.now());
      });
  }

  // ── `[RA.PM]` La autopsia de la compra: qué pedimos que no volvió a salir ─────────────────
  /**
   * Pedido de Edgar (2026-10-09): *"comparar las compras con pedidos que se hayan quedado en stock
   * o no hayan rendido como se pensaba, para aprender esos pedidos y no volverlos a repetir"*.
   *
   * ⭐ Vive DENTRO de la pestaña Sobrante, como una segunda lente, porque las dos responden la
   * misma pregunta desde distinto lado: *Sobrante* mira el inventario de hoy y pregunta cuánto
   * lleva parado; *Autopsia* mira la compra y pregunta si volvió a salir. Separarlas en dos
   * pestañas obligaría a acordarse de abrir las dos.
   *
   * ⛔ Lo FISCAL no es la espina — el CFDI no tiene SKU. El porqué, medido, está en la migración
   * `20261009133029`; acá sólo se consume.
   */
  readonly sobLente = signal<'existencia' | 'compra'>('existencia');
  readonly pmVeredictos = signal<PostmortemVeredicto[]>([]);
  readonly pmRows = signal<PostmortemRow[]>([]);
  readonly pmTotal = signal(0);
  readonly pmComprado = signal(0);
  readonly pmSinResolver = signal(0);
  /** `null` = no se pudo leer. ⛔ NO se cae a "hoy": sería afirmar una frescura que no se midió. */
  readonly pmComputedOn = signal<string | null>(null);
  readonly pmVeredicto = signal<string | null>(null);
  /** ⚠️ Separado de `pmRows().length === 0`: "no pude leer" y "no hay nada" son cosas distintas. */
  readonly pmError = signal(false);

  setLente(l: 'existencia' | 'compra'): void {
    if (this.sobLente() === l) return;
    this.sobLente.set(l);
    l === 'compra' ? this.loadPostmortem() : this.loadSobrante();
  }

  loadPostmortem(): void {
    const gen = ++this.reqGen;
    this.loading.set(true); this.pmError.set(false); this.saveFilters();
    this.api.postmortem({
      supplier_id: this.fSupplier || undefined,
      warehouse_ids: this.wbWarehouses.length ? this.wbWarehouses : undefined,
      search: this.search.trim() || undefined,
      veredicto: this.pmVeredicto() ?? undefined,
      pageSize: 200,
    }).pipe(catchError(() => of(null)), takeUntilDestroyed(this.destroyRef))
      .subscribe((r) => {
        if (gen !== this.reqGen) return;
        this.loading.set(false);
        if (!r) { this.pmError.set(true); this.pmRows.set([]); this.pmVeredictos.set([]); return; }
        this.pmVeredictos.set(r.veredictos ?? []);
        this.pmRows.set(r.rows ?? []);
        this.pmTotal.set(Number(r.total) || 0);
        this.pmComprado.set(Number(r.total_comprado) || 0);
        this.pmSinResolver.set(Number(r.total_sin_resolver) || 0);
        this.pmComputedOn.set(r.computed_on ?? null);
        this.loadedAt.set(Date.now());
      });
  }

  pickVeredicto(v: string): void {
    this.pmVeredicto.set(this.pmVeredicto() === v ? null : v);
    this.loadPostmortem();
  }

  /**
   * El color del mosaico. ⭐ `sin_resolver` va NEUTRO: no es un veredicto de desempeño, es la
   * declaración de que el documento no dice a qué plaza iba la mercancía. Pintarlo de rojo diría
   * que esa compra salió mal, cuando lo que pasa es que no se puede juzgar.
   */
  pmCls(v: PostmortemVeredicto): string {
    if (v.veredicto === 'sin_resolver') return 'pr-sob-mute';
    if (v.veredicto === 'nunca_salio') return 'pr-sob-bad';
    if (v.veredicto === 'salio_poco') return 'pr-sob-warn';
    return 'pr-sob-ok';
  }

  pmTitle(v: PostmortemVeredicto): string {
    if (v.veredicto === 'sin_resolver') {
      return `${v.pares} pares por ${this.money(v.comprado)} donde el documento de entrada NO dice a qué plaza iba `
        + 'la mercancía. No se puede juzgar si rindió: se DECLARA, no se reparte a ojo.';
    }
    return `${v.pares} pares · se compraron ${this.money(v.comprado)} y volvieron a salir `
      + `${this.money(v.salido)}. Hoy quedan ${this.money(v.en_piso)} en piso.`;
  }

  /** Rotación como texto. `null` no es 0: es que no se pudo calcular. */
  pmRot(r: PostmortemRow): string {
    return r.rotacion == null ? '—' : `${Math.round(r.rotacion * 100)}%`;
  }

  // ── `[RA.CAP]` Lo que YA le debemos al proveedor que se está por pedir ────────────────────
  /**
   * Punto 3 de los tres de Edgar: *"el pedido en algún momento se hará bajo análisis también el
   * presupuesto de pago y capacidad de pago"*.
   *
   * ⛔ **La capacidad de pago no existe y es un bloqueo humano, no técnico.** Medido el
   * 2026-10-09: `budget.daily_capacity` tiene 22 filas **de septiembre** (vencidas),
   * `payment_calendar_lots`, `financial_commitments` y `supplier_payment_obligations` en **0**.
   * Sin eso el pedido NO se puede condicionar a lo que se puede pagar, y dibujar un tope con una
   * capacidad inventada sería peor que no tenerlo.
   *
   * ⭐ **La otra mitad sí tiene dato**: lo que ya le debemos. No decide por el comprador — le pone
   * enfrente que le va a pedir medio millón a alguien a quien ya le debe dos vencidos.
   */
  private readonly deudaMap = signal<Map<string, DeudaAcreedor>>(new Map());
  readonly deudaAl = signal('');
  /** ⚠️ Separado del mapa vacío: "no pude leer" y "no le debemos a nadie" son cosas distintas. */
  readonly deudaError = signal(false);

  private cargarDeuda(): void {
    this.api.deudaPorProveedor()
      .pipe(catchError(() => of(null)), takeUntilDestroyed(this.destroyRef))
      .subscribe((r) => {
        if (!r) { this.deudaError.set(true); return; }
        this.deudaMap.set(new Map((r.acreedores ?? []).map((a) => [a.codigo.trim(), a])));
        this.deudaAl.set(r.al ?? '');
      });
  }

  /** El código de acreedor del proveedor elegido. `null` si no hay proveedor o no trae código. */
  private supCode(): string | null {
    if (!this.fSupplier) return null;
    const s = (this.filters()?.suppliers ?? []).find((x) => x.id === this.fSupplier);
    return s?.code?.trim() || null;
  }

  /** La deuda del proveedor elegido. `null` = sin proveedor, sin cruce, o no se pudo leer. */
  deudaProv(): DeudaAcreedor | null {
    if (this.deudaError()) return null;
    const c = this.supCode();
    return c ? this.deudaMap().get(c) ?? null : null;
  }

  /**
   * ⭐ Hay un proveedor elegido pero NO casa con ningún acreedor, o no trae código.
   *
   * ⛔ Se DECLARA en vez de callarse: callarse se lee como "no le debemos nada", que es una
   * afirmación — y acá no se midió. Son 7 de los 281 proveedores del pedido (2.5%).
   * ⚠️ `deudaError` NO entra acá: si la llamada falló, el silencio es correcto hasta que haya dato.
   */
  deudaSinCruce(): boolean {
    if (this.deudaError() || !this.fSupplier || !this.deudaMap().size) return false;
    const c = this.supCode();
    return !c || !this.deudaMap().has(c);
  }

  // ── `[RA.SOB]` SOBRANTE: dónde está parado el inventario, y qué pedimos que se quedó ──────
  /**
   * Punto 2 de los tres de Edgar: *"necesito analices que productos pedimos y se quedaron en
   * stock"*. Dos preguntas que se leen juntas: la tira de arriba dice **dónde está parado el
   * dinero** por tramo de cobertura, y la tabla **qué de eso lo compramos y nunca salió**.
   *
   * ⛔ La tira y la tabla salen de la MISMA consulta del backend (un solo CTE), así que no pueden
   * decir cosas distintas del mismo SKU.
   */
  readonly sobTramos = signal<SobranteTramo[]>([]);
  readonly sobRows = signal<SobranteRow[]>([]);
  readonly sobTotal = signal(0);
  readonly sobValor = signal(0);
  readonly sobQuedadoValor = signal(0);
  readonly sobVentana = signal(90);
  /** ⚠️ Separado de `sobRows().length === 0`: "no pude leer" y "no hay nada" son dos cosas. */
  readonly sobError = signal(false);
  /** Tramo seleccionado en la tira. `null` = todos. */
  readonly sobTramo = signal<string | null>(null);
  /** Default `true`: la pregunta de Edgar es lo que se quedó, no todo el inventario. */
  readonly sobSoloQuedado = signal(true);

  loadSobrante(): void {
    const gen = ++this.reqGen;
    this.loading.set(true); this.sobError.set(false); this.saveFilters();
    this.api.sobrante({
      supplier_id: this.fSupplier || undefined,
      warehouse_ids: this.wbWarehouses.length ? this.wbWarehouses : undefined,
      search: this.search.trim() || undefined,
      tramo: this.sobTramo() ?? undefined,
      solo_quedado: this.sobSoloQuedado(),
      pageSize: 200,
    }).pipe(catchError(() => of(null)), takeUntilDestroyed(this.destroyRef))
      .subscribe((r) => {
        if (gen !== this.reqGen) return;
        this.loading.set(false);
        if (!r) { this.sobError.set(true); this.sobRows.set([]); this.sobTramos.set([]); return; }
        this.sobTramos.set(r.tramos ?? []);
        this.sobRows.set(r.rows ?? []);
        this.sobTotal.set(Number(r.total) || 0);
        this.sobValor.set(Number(r.total_valor) || 0);
        this.sobQuedadoValor.set(Number(r.total_quedado_valor) || 0);
        this.sobVentana.set(Number(r.ventana_dias) || 90);
        this.loadedAt.set(Date.now());
      });
  }

  /** Clic en un mosaico de la tira: filtra la tabla a ese tramo, y el mismo clic lo quita. */
  pickTramo(t: string): void {
    this.sobTramo.set(this.sobTramo() === t ? null : t);
    this.loadSobrante();
  }

  toggleSoloQuedado(): void {
    this.sobSoloQuedado.set(!this.sobSoloQuedado());
    this.loadSobrante();
  }

  /** Qué parte del total representa un tramo, para el ancho de su barra. */
  sobPct(t: SobranteTramo): number {
    const tot = this.sobValor();
    return tot > 0 ? Math.round(t.valor * 1000 / tot) / 10 : 0;
  }

  /**
   * El color del mosaico. ⭐ `no_vende` va en NEUTRO: no es un tramo bueno ni malo, es la
   * declaración de que esa vara no aplica ahí. Pintarlo de rojo diría que el CEDIS tiene un
   * problema de rotación cuando lo que pasa es que no vende, distribuye.
   */
  sobCls(t: SobranteTramo): string {
    if (t.tramo === 'no_vende') return 'pr-sob-mute';
    if (t.tramo === 'sin_venta' || t.tramo === 'mas_1_anio') return 'pr-sob-bad';
    if (t.tramo === 'd180_365' || t.tramo === 'd90_180') return 'pr-sob-warn';
    return 'pr-sob-ok';
  }

  sobTramoTitle(t: SobranteTramo): string {
    if (t.tramo === 'no_vende') {
      return `${t.pares} pares en almacenes que NO venden al público (el CEDIS distribuye, no vende). `
        + 'Su cobertura no se puede medir con la venta: se DECLARA, no se cuenta como inventario parado.';
    }
    const q = t.quedado > 0
      ? ` De eso, ${t.quedado} lo compramos en los últimos ${this.sobVentana()} días y no ha salido nada (${this.money(t.quedado_valor)}).`
      : '';
    return `${t.pares} pares (${t.skus} SKUs) por ${this.money(t.valor)}, el ${this.sobPct(t)}% del inventario.${q}`;
  }

  /** La etiqueta de días de un renglón. `null` no es 0: es que no hay venta con qué medir. */
  sobDias(r: SobranteRow): string {
    return r.cover_days == null ? 'sin medir' : `${r.cover_days} d`;
  }

  // ── `[RA-CICLO.1]` EL CUÁNDO: a quién le toca pedir hoy ──────────────────────────────────
  /**
   * El ciclo NO se recalcula acá. `commercial.replenishment_channel` lo deriva el nocturno de las
   * entregas reales de Kepler, y `worklist` lo publica desde RA-PRO.8 con el MISMO `cadenceTarget()`
   * que alimenta el Pedido — por eso el "Sugerido" de esta tabla y el de la otra coinciden en vez
   * de ser dos fórmulas que se parecen.
   */
  readonly wlRows = signal<WorklistRow[]>([]);
  readonly wlLoading = signal(false);
  /** ⚠️ Separado de `wlRows().length === 0`: "no pude leer" y "no hay canales" son dos cosas, y
   *  pintarlas iguales deja al comprador creyendo que está al día cuando lo que pasó fue un 500. */
  readonly wlError = signal(false);
  readonly wlVia = signal<'purchase' | 'transfer'>('purchase');
  readonly wlSoloVencidos = signal(false);
  wlSearch = '';
  private readonly wlKpiRaw = signal<{ total: number; vencidos: number; hoy: number; prox7: number } | null>(null);

  readonly viaOpts: SegOption[] = [
    { label: 'Compra', value: 'purchase' }, { label: 'Traspaso', value: 'transfer' },
  ];
  setWlVia(v: 'purchase' | 'transfer'): void { if (this.wlVia() === v) return; this.wlVia.set(v); this.loadWorklist(); }

  /**
   * Los tres números con los que arranca el día. Mientras no se haya podido leer se DECLARAN sin
   * medir (ADR-056): un `0 vencidos` dibujado sobre una consulta que falló dice exactamente lo
   * contrario de lo que pasa.
   */
  readonly cicloKpi = computed<MetricStripItem[]>(() => {
    const k = this.wlKpiRaw();
    if (!k) {
      const sm = { label: '', value: '—', format: 'text' as const, sub: 'sin medir' };
      return [{ ...sm, label: 'Vencidos' }, { ...sm, label: 'Toca hoy' }, { ...sm, label: 'Próximos 7 días' }, { ...sm, label: 'Canales activos' }];
    }
    return [
      { label: 'Vencidos', value: k.vencidos, tone: k.vencidos > 0 ? 'bad' : 'ok', sub: 'la fecha ya pasó' },
      { label: 'Toca hoy', value: k.hoy, tone: k.hoy > 0 ? 'warn' : 'default', sub: 'pedir hoy' },
      { label: 'Próximos 7 días', value: k.prox7, sub: 'se vienen' },
      { label: 'Canales activos', value: k.total, tone: 'muted', sub: this.wlVia() === 'purchase' ? 'sucursal × proveedor' : 'bajadas desde CEDIS' },
    ];
  });

  loadWorklist(): void {
    // `[PQ.4]` La agenda comparte los filtros del ciclo: se recarga con ellos. Lleva SU propio
    // contador de generación (`agGen`): si usara `reqGen`, pedir la agenda invalidaría la
    // respuesta del worklist y los KPI quedarían «sin medir» para siempre.
    if (this.wlVista() === 'proveedores') this.loadAgenda();
    const gen = ++this.reqGen;
    this.wlLoading.set(true); this.wlError.set(false); this.saveFilters();
    this.api.worklist({
      via: this.wlVia(),
      status: this.wlSoloVencidos() ? 'due' : undefined,
      search: this.wlSearch.trim() || undefined,
      warehouse_ids: this.wbWarehouses.length ? this.wbWarehouses : undefined,
      pageSize: 500,
    }).pipe(catchError(() => of(null)), takeUntilDestroyed(this.destroyRef))
      .subscribe((r) => {
        if (gen !== this.reqGen) return;
        this.wlLoading.set(false);
        if (!r) { this.wlError.set(true); this.wlRows.set([]); this.wlKpiRaw.set(null); return; }
        this.wlRows.set(r.rows ?? []);
        this.wlKpiRaw.set({ total: Number(r.total) || 0, vencidos: Number(r.vencidos) || 0, hoy: Number(r.hoy) || 0, prox7: Number(r.prox7) || 0 });
        this.loadedAt.set(Date.now());
      });
  }

  // ── `[PQ.5]` El CUÁNDO, enfrente del Pedido · `[PQ.3.24]` lo dice el Calendario (DC35) ─────────────────
  private readonly calendarioApi = inject(CalendarioComprasService);
  /** El aviso de hoy: con regla (Calendario) y sin regla (ciclo por canal, sin confirmar). `null` = todavía no se midió. */
  readonly avisoCal = signal<AvisoCalendario | null>(null);
  readonly avisoCalError = signal(false);
  /** «Abrir el Calendario» sólo a quien tiene una de sus tres llaves: a los demás la ruta les daría 403. */
  get puedeVerCalendario(): boolean {
    return this.perms.hasAny(Permission.COMPRAS_CALENDARIO_VER, Permission.COMPRAS_CALENDARIO_GESTIONAR, Permission.COMPRAS_CALENDARIO_CICLO);
  }
  cargarAvisoCiclo(): void {
    this.avisoCalError.set(false);
    this.calendarioApi.aviso()
      .pipe(catchError(() => of(null)), takeUntilDestroyed(this.destroyRef))
      .subscribe((r) => {
        if (!r) { this.avisoCal.set(null); this.avisoCalError.set(true); return; }
        this.avisoCal.set(r);
      });
  }
  /** «1 proveedor» · «130 proveedores». */
  provs(n: number): string { return n === 1 ? '1 proveedor' : `${n.toLocaleString('es-MX')} proveedores`; }

  /** `days_to_due` viene del servidor: <0 vencido · 0 hoy · >0 falta. */
  atrasoTxt(r: AtrasoDe): string {
    const d = r.days_to_due;
    if (d == null) return 'sin fecha';
    if (d < 0) return `${-d} d tarde`;
    if (d === 0) return 'hoy';
    return `en ${d} d`;
  }
  atrasoSev(r: AtrasoDe): Sev {
    const d = r.days_to_due;
    if (d == null) return 'secondary';
    if (d < 0) return 'danger';
    if (d === 0) return 'warn';
    return d <= 7 ? 'info' : 'secondary';
  }
  atrasoTitle(r: AtrasoDe): string {
    if (r.days_to_due == null) return 'Este canal no tiene fecha de próximo pedido: le falta cadencia derivada de sus entregas.';
    const base = r.cadence_days != null && r.last_delivery_date
      ? `Última entrega ${r.last_delivery_date.split('-').reverse().join('/')} + cadencia ${r.cadence_days} d.`
      : 'Fecha derivada de la cadencia del canal.';
    const lead = r.lead_time_days != null
      ? ` El proveedor tarda ${r.lead_time_days} d en surtir, así que pedir hoy llega en ~${r.lead_time_days} d.`
      : '';
    return base + lead;
  }

  /**
   * El puente entre el CUÁNDO y el CUÁNTO: deja el Pedido abierto con ese proveedor y esa sucursal
   * ya filtrados. Sin esto el comprador leería la fecha acá y tendría que volver a buscar al
   * proveedor a mano en la otra pestaña, que es justo la fricción que hizo que nadie usara la
   * pantalla anterior.
   */
  irAPedido(r: WorklistRow): void {
    this.fSupplier = r.supplier_id || null;
    if (r.warehouse_id) this.wbWarehouses = [r.warehouse_id];
    this.setMode('pedido');
  }

  // ── `[PQ.4]` La agenda por proveedor ───────────────────────────────────────────────────
  readonly wlVista = signal<'proveedores' | 'canales'>('proveedores');
  readonly wlVistaOpts: SegOption[] = [{ label: 'Proveedores', value: 'proveedores' }, { label: 'Canales', value: 'canales' }];
  readonly agRows = signal<AgendaProveedorRow[]>([]);
  readonly agLoading = signal(false);
  readonly agError = signal(false);
  setWlVista(v: 'proveedores' | 'canales'): void {
    if (this.wlVista() === v) return;
    this.wlVista.set(v);
    if (v === 'proveedores' && !this.agRows().length && !this.agError()) this.loadAgenda();
  }
  private agGen = 0;
  loadAgenda(): void {
    const gen = ++this.agGen;
    this.agLoading.set(true); this.agError.set(false);
    this.api.worklistProveedores({
      via: this.wlVia(),
      status: this.wlSoloVencidos() ? 'due' : undefined,
      search: this.wlSearch.trim() || undefined,
      warehouse_ids: this.wbWarehouses.length ? this.wbWarehouses : undefined,
    }).pipe(catchError(() => of(null)), takeUntilDestroyed(this.destroyRef))
      .subscribe((r) => {
        if (gen !== this.agGen) return;
        this.agLoading.set(false);
        if (!r) { this.agError.set(true); this.agRows.set([]); return; }
        this.agRows.set(r.rows ?? []);
      });
  }
  /** Las sucursales que ya tocan, POR NOMBRE, con su atraso. Nunca «01» (regla del PM). */
  sucursalesTocan(r: AgendaProveedorRow): string {
    return (r.sucursales_tocan ?? []).map((s) => {
      const d = Number(s.days_to_due) || 0;
      return `${this.sucNom(s.code)}${d < 0 ? ` (${-d} d tarde)` : ' (hoy)'}`;
    }).join(' · ');
  }
  /** «Armar» desde la agenda: el proveedor y TODAS sus sucursales que tocan, puestos en el Pedido. */
  irAPedidoProveedor(r: AgendaProveedorRow): void {
    this.fSupplier = r.supplier_id || null;
    const ids = (r.sucursales_tocan ?? []).map((s) => s.id).filter(Boolean);
    if (ids.length) this.wbWarehouses = ids;
    this.setMode('pedido');
  }
  /** `[PQ.4]` Cruce 1: cuando el total del encabezado supera lo que la lista trajo, se declara. */
  readonly wlTope = computed<{ mostrados: number; total: number } | null>(() => {
    const k = this.wlKpiRaw(); const n = this.wlRows().length;
    return k && k.total > n && n > 0 ? { mostrados: n, total: k.total } : null;
  });

  /** RA-PRO.33 — XLSX del stock muerto (capital inmovilizado). */
  exportDead(): void {
    const rows = this.deadRows();
    if (!rows.length) { this.toast.add({ severity: 'warn', summary: 'Nada que exportar' }); return; }
    const lines: PedidoExportLine[] = rows.map((r) => ({
      warehouse_code: r.warehouse_code, supplier_name: r.supplier_name,
      // ADR-055 — en CAJAS, igual que la pantalla; el costo va por caja para que cuadre.
      sku: r.sku, nombre: r.nombre, on_hand: Number(r.on_hand_cajas) || 0,
      unit_cost: Number(r.caja_cost) || 0, line_cost: Number(r.dead_value) || 0,
    }));
    this.dl.set(true);
    this.api.exportPedidoXlsx({
      title: 'Stock muerto — capital inmovilizado',
      basis: `${rows.length} productos · ${this.money(this.deadValue())} inmovilizado`,
      multi_warehouse: true, lines,
    }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (resp) => { this.dl.set(false); saveXlsxResponse(resp, 'stock-muerto.xlsx'); },
      error: () => { this.dl.set(false); this.toast.add({ severity: 'error', summary: 'Error', detail: 'No se pudo exportar.' }); },
    });
  }

  // ── etiquetas / severidades ──────────────────────────────────────────
  typeLabel(t: UType): string { return t === 'comprar' ? 'comprar' : t === 'traspaso' ? 'traspaso' : 'sobre'; }
  typeSev(t: UType): Sev { return t === 'comprar' ? 'success' : t === 'traspaso' ? 'info' : 'warn'; }
  abcSev(c: string | null): Sev { return c === 'A' ? 'success' : c === 'B' ? 'info' : 'secondary'; }
  unitLabel(src: string | undefined): string { return src === 'granel' ? 'granel' : src === 'revisar' ? 'revisar unidad' : src === 'manual' ? 'unidad fija' : ''; }
  /**
   * `[RA.45D]` El corte de arriba pasó de 90 a **45 días**, que es el tope que el motor ahora
   * respeta. Dejarlo en 90 habría pintado en verde una cobertura de 60 días en la misma pantalla
   * que se niega a pedirla — el semáforo contradiciendo a la regla que acaba de aplicar.
   *
   * ⚠️ Esto pinta MÁS renglones en azul, y no es un efecto colateral: es el hallazgo. Medido el
   * 2026-10-08, **8,023 de 15,927 pares SKU×almacén (50.4%) ya pasan los 45 días sin pedir nada**
   * — $36,290,904 de inventario. La pantalla deja de taparlo.
   *
   * `info` (azul) y no `danger`: sobra inventario, no falta. El rojo es de los agotados, y un
   * color que significa dos cosas deja de significar cualquiera.
   */
  coverSev(d: number | null): Sev { if (d == null) return 'secondary'; if (d < 7) return 'danger'; if (d < 30) return 'warn'; if (d > TOPE_COBERTURA_DIAS) return 'info'; return 'success'; }

  // ── override de unidad de venta ──────────────────────────────────────
  unitVisible = false;
  unitRow = signal<PurchaseSuggestionRow | null>(null);
  unitSaving = signal(false);
  ovSuf: number | null = null;
  ovBf: number | null = null;
  openUnit(r: PurchaseSuggestionRow): void {
    this.recordarFoco();
    this.unitRow.set(r);
    // [PQ.200] El granel en bolsa guarda kg por bolsa (0.25): con «> 1» el diálogo reabría vacío y
    // Guardar borraba el factor (el pedido salía 4 veces más chico). Sólo el 1 se deja vacío, como antes.
    const suf = Number(r.stock_unit_factor);
    this.ovSuf = r.unit_source === 'manual' && suf > 0 && suf !== 1 ? suf : null;
    this.ovBf = r.unit_source === 'manual' ? Number(r.uxc) || null : null;
    this.unitVisible = true;
  }
  saveUnit(): void {
    const r = this.unitRow(); if (!r) return;
    this.unitSaving.set(true);
    this.api.setProductUnitOverride(r.product_id, {
      pieces_per_unit: this.ovSuf != null && Number(this.ovSuf) > 0 ? Number(this.ovSuf) : null,
      box_factor: this.ovBf != null && Number(this.ovBf) > 0 ? Number(this.ovBf) : null,
    }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => { this.unitSaving.set(false); this.unitVisible = false; this.toast.add({ severity: 'success', summary: 'Unidad actualizada', detail: r.sku }); this.mode() === 'muerto' ? this.loadDead() : this.loadWorkbook(); },
      error: (e) => { this.unitSaving.set(false); this.toast.add({ severity: 'error', summary: 'Error', detail: e?.error?.message || 'No se pudo guardar.' }); },
    });
  }
  clearUnit(): void { this.ovSuf = null; this.ovBf = null; this.saveUnit(); }

  // ── requisiciones (por sucursal o global) ────────────────────────────
  /** Arma requisición(es) del scope: compra → agrupa por (proveedor × almacén); traspaso → por (destino × origen). */
  /**
   * Los renglones que no van en cajas, en la nota. `[PQ.197]` Del mismo dato que se guarda (`order_*`), no del
   * botón de la tabla: la ficha de la requisición muestra cajas y esto dice en qué se pidió.
   */
  private unitNote(rs: Array<{ sku: string; u: UnidadLevantada }>, uxcDe: (i: number) => number): string {
    const parts = rs.filter((x, i) => x.u.factor !== uxcDe(i)).map((x) => `${x.sku} = ${x.u.cantidad} ${abreviaturaDeUnidad(x.u.unidad)}`);
    return parts.length ? ` · unidad de pedido: ${parts.join(', ')}` : '';
  }
  /** `[PQ.197]` Las tres columnas que dicen en qué se levantó el renglón de un traspaso. */
  private enQueSeLevanto(u: UnidadLevantada): Pick<CreateRequisitionLine, 'order_qty' | 'order_uom' | 'order_uom_factor'> {
    return { order_qty: u.cantidad, order_uom: u.unidad, order_uom_factor: u.factor };
  }

  /**
   * RA-PRO.47 — líneas de COMPRA a ordenar: salen del desglose por sucursal (lo que el comprador
   * ve y editó), no del motor de grano red. Se saltan las sucursales con el peldaño sin verificar
   * (`qtyOf` ya devuelve 0 ahí): la tabla dice que no se puede calcular y la orden tiene que decir
   * lo mismo — antes la tabla retenía el número y la requisición lo mandaba igual.
   */
  private buyLines(pid?: string, code?: string) {
    const ids = this.whIdByCode();
    const out: Array<{
      r: WorkbookRow; b: BranchBuy; qty: number;
      wh: string | undefined;                       // la sucursal que NECESITA la mercancía
      /** RA-PRO.48 — dónde la ENTREGA el proveedor. null = la misma sucursal. */
      toCode: string | null; toWh: string | undefined;
    }> = [];
    // [RA-PRO.54] Un producto (botón del desglose) o, en global, SÓLO los productos marcados —
    // antes era "la página abierta", que no es algo que el comprador elija.
    const known = this.knownRows();
    const scope = pid ? [known.get(pid)].filter((r): r is WorkbookRow => !!r) : this.selRows();
    for (const r of scope) {
      for (const b of this.branchBuys(r)) {
        if (code && b.code !== code) continue;
        const qty = this.qtyOf(r, b);
        if (!(qty > 0)) continue;
        // Consolidar en la propia sucursal no es consolidar: cuenta como entrega directa.
        const to = this.deliverOf(r, b);
        const toCode = to && to !== b.code ? to : null;
        out.push({ r, b, qty, wh: ids.get(b.code), toCode, toWh: toCode ? ids.get(toCode) : undefined });
      }
    }
    return out;
  }

  buildReq(code?: string, pid?: string): void {
    const all = this.buyLines(pid, code);
    // Una línea consolidada necesita DOS almacenes resueltos (el CEDIS que recibe y la sucursal
    // que la va a recibir en el traspaso); una directa, sólo el suyo.
    const buyL = all.filter((l) => l.wh && (!l.toCode || l.toWh));
    const sinWh = all.length - buyL.length;
    const tr = (pid ? this.urows() : this.flatRows())
      .filter((r) => (!code || r.warehouse_code === code) && (pid ? r.product_id === pid : this.selected().has(r.product_id))
        && r.type === 'traspaso' && r.editable && Number(r.qty) > 0);
    if (!buyL.length && !tr.length) { this.toast.add({ severity: 'warn', summary: 'Nada que armar', detail: 'No hay cantidades > 0 en el scope.' }); return; }
    // El código de almacén tiene que resolver a un id o la línea no se puede mandar. Se avisa en
    // vez de perderla en silencio (pasaría si /filters falló y los lookups quedaron vacíos).
    if (sinWh) {
      this.toast.add({ severity: 'warn', life: 8000, summary: 'Sucursales sin identificar',
        detail: `${sinWh} renglón(es) quedan fuera: no se pudo resolver su almacén. Recarga la página.` });
    }

    // `[PQ.203]` Sin proveedor o sin costo no hay requisición: se completa en el cajón, que los trae primero.
    const faltan = this.pendientesComprarA([...new Set(buyL.map((l) => l.r))]).length;
    if (faltan) {
      this.toast.add({ severity: 'warn', life: 8000, summary: faltan === 1 ? 'Falta completar 1 producto' : `Falta completar ${faltan} productos`,
        detail: 'Elige a quién se le compra y captura el costo donde se pide.' });
      this.abrirCarrito();
      return;
    }
    const provId = (r: WorkbookRow) => this.provDe(r)?.id ?? null;

    const dtos: CreateRequisitionDto[] = [];
    // RA-PRO.48 — la COMPRA se agrupa por (proveedor × dónde ENTREGA el proveedor), no por la
    // sucursal que la necesita. Consolidar significa exactamente eso: una sola entrega en el CEDIS.
    const buyGroups = new Map<string, typeof buyL>();
    for (const l of buyL) {
      const k = `${provId(l.r) || 'none'}|${l.toWh ?? l.wh}`;
      (buyGroups.get(k) ?? buyGroups.set(k, []).get(k)!).push(l);
    }
    // `[RQ.8]` Dónde quedó cada compra dentro de `dtos`, para que su bajada la pueda señalar.
    const idxCompra = new Map<string, number>();
    for (const [k, ls] of buyGroups) {
      const consol = ls.filter((l) => l.toCode);
      const nota = consol.length
        ? ` — consolidado: ${[...new Set(consol.map((l) => this.sucNom(l.b.code)))].join(', ')} bajan por traspaso`
        : '';
      idxCompra.set(k, dtos.length);
      dtos.push({
        warehouse_id: (ls[0].toWh ?? ls[0].wh)!, supplier_id: provId(ls[0].r), source_type: 'supplier',
        notes: `Demand-driven (venta × cobertura ${this.coberturaCorta()}) — por sucursal${nota}`,
        lines: ls.map<CreateRequisitionLine>((l) => ({
          product_id: l.r.product_id, supplier_id: provId(l.r), source_type: 'supplier',
          // `[RA-FIX.1]` La sucursal del renglón del desglose — el dato que el comprador capturó
          // y que hasta hoy se tiraba. `l.wh` es quién la NECESITA; el encabezado lleva `toWh`,
          // que es dónde ENTREGA el proveedor. En una compra directa son el mismo almacén; en una
          // consolidada no, y ésa es justamente la que no se podía reconstruir.
          destination_warehouse_id: l.wh ?? null,
          on_hand: l.b.exis, suggested_qty: l.b.seed, final_qty: l.qty, unit_cost: this.ccOf(l.r, l.b),
          ...this.fuenteDelCosto(l.r, l.wh),
        })),
      });
    }
    // RA-PRO.48 — y el TRASPASO que la consolidación implica. El schema ya lo expresa
    // (`source_type='branch'` + `source_warehouse_id`), así que no hace falta columna nueva: la
    // mercancía llega al CEDIS y baja, que es lo que físicamente pasa. Se agrupa por (destino × CEDIS).
    const bajadas = new Map<string, typeof buyL>();
    for (const l of buyL) {
      if (!l.toCode) continue;
      const k = `${l.wh}|${l.toWh}`;
      (bajadas.get(k) ?? bajadas.set(k, []).get(k)!).push(l);
    }
    for (const ls of bajadas.values()) {
      // `[RQ.8]` La bajada APUNTA a la compra que la originó, por índice dentro de este arreglo
      // (los ids todavía no existen: los resuelve el servidor al insertar). Antes la liga vivía
      // sólo en `notes` como texto libre — 197 traspasos por $7.12M que no se podían rastrear.
      //
      // ⚠️ SÓLO cuando la bajada viene de UN proveedor. La bajada se agrupa por (destino × CEDIS),
      // así que puede juntar productos de varios proveedores que consolidan en el mismo CEDIS;
      // ahí no hay UNA compra que la origine y apuntar a la primera sería inventar la liga. Se
      // deja `null` y el detalle lo declara. ⛔ La otra salida —partir también la bajada por
      // proveedor— multiplicaría los documentos, que es justo lo que esta fase vino a bajar.
      const provs = new Set(ls.map((l) => provId(l.r) || 'none'));
      const compraIdx = provs.size === 1
        ? idxCompra.get(`${[...provs][0]}|${ls[0].toWh}`)
        : undefined;
      dtos.push({
        warehouse_id: ls[0].wh!, supplier_id: null, source_type: 'branch', source_warehouse_id: ls[0].toWh!,
        link_to: compraIdx ?? null,
        notes: `Bajada de compra consolidada ${this.sucNom(ls[0].toCode)} → ${this.sucNom(ls[0].b.code)}`,
        lines: ls.map<CreateRequisitionLine>((l) => ({
          product_id: l.r.product_id, source_type: 'branch', source_warehouse_id: l.toWh!,
          // `[RA-FIX.1]` En un traspaso el destino coincide con el encabezado, y se escribe igual:
          // la columna significa lo mismo en los dos tipos — "quién necesita esta cantidad" — y
          // una columna que sólo se llena a veces obliga a un `CASE` en cada consulta.
          destination_warehouse_id: l.wh ?? null,
          suggested_qty: l.qty, final_qty: l.qty, unit_cost: this.ccOf(l.r, l.b),
          // `[PQ.197]` La bajada sale en la unidad del renglón de «Pedir», que es donde se capturó.
          ...this.enQueSeLevanto(levantadaEnMesa(l.qty, this.unitOfBranch(l.r, l.b), this.escOf(l.r),
            { mayor: Number(l.r.uxc) || 1, cajaDestino: Number(l.r.uxc) || 1 })),
        })),
      });
    }
    const trGroups = new Map<string, URow[]>();
    for (const r of tr) { const k = `${r.to_warehouse_id}|${r.from_warehouse_id}`; (trGroups.get(k) ?? trGroups.set(k, []).get(k)!).push(r); }
    for (const rs of trGroups.values()) {
      const en = rs.map((r) => ({ sku: r.sku, u: this.traspasoLevantado(r) }));
      dtos.push({
        warehouse_id: rs[0].to_warehouse_id!, supplier_id: null, source_type: 'branch', source_warehouse_id: rs[0].from_warehouse_id,
        notes: 'Traspaso CEDIS→sucursal (déficit × cobertura)' + this.unitNote(en, (i) => rs[i].uxc),
        lines: rs.map<CreateRequisitionLine>((r, i) => ({
          product_id: r.product_id, source_type: 'branch', source_warehouse_id: r.from_warehouse_id,
          destination_warehouse_id: r.to_warehouse_id ?? null,   // `[RA-FIX.1]` quién la necesita
          suggested_qty: r.qty, final_qty: r.qty, unit_cost: r.unit_cost,
          ...this.enQueSeLevanto(en[i].u),
        })),
      });
    }
    if (!dtos.length) return;
    // `[RQ.8]` NO SE CREA NADA TODAVÍA: primero se muestra qué va a salir.
    //
    // Medido en prod sobre 82 generaciones reales: promedio 8.2 documentos por «Armar», mediana 6
    // y **117 en el peor**. El botón decía «Requisiciones (50)» y ese 50 eran PRODUCTOS marcados,
    // no documentos — nadie podía saber si ese clic iba a crear 6 o 117. Acá se para y se enseña.
    this.repetido.set(null);   // `[RA-UX.1b]` plan nuevo: el aviso del anterior no aplica
    this.recordarFoco();
    this.plan.set(dtos);
    this.planVisible = true;
  }

  /** `[PQ.203]` Los que se piden y todavía no tienen proveedor o costo. */
  private pendientesComprarA(rs: readonly WorkbookRow[]): WorkbookRow[] {
    return rs.filter((r) => this.comprarA.abierta(r) && this.sumCajas(r) > 0 && this.resumenComprarA(r).estado !== 'ok');
  }
  private fuenteDelCosto(r: WorkbookRow, wh: string | undefined): Pick<CreateRequisitionLine, 'supplier_cost_source'> {
    const c = this.comprarA.abierta(r) ? this.comprarA.costo(r.product_id, wh) : null;
    return c?.estado === 'ok' ? { supplier_cost_source: c.fuente } : {};
  }

  /** `[RQ.8]` Lo que el próximo clic va a crear. Vacío = no hay nada en vuelo. */
  readonly plan = signal<CreateRequisitionDto[]>([]);
  planVisible = false;

  /** El desglose que se muestra ANTES de crear, armado del mismo arreglo que se va a mandar. */
  readonly planResumen = computed(() => {
    const d = this.plan();
    const compras = d.filter((x) => x.source_type !== 'branch');
    const traspasos = d.filter((x) => x.source_type === 'branch');
    const monto = (xs: CreateRequisitionDto[]) =>
      xs.reduce((s, x) => s + x.lines.reduce((t, l) => t + Number(l.final_qty || 0) * Number(l.unit_cost || 0), 0), 0);
    // [PQ.162] La compra se paga con impuestos: cada renglón con la tasa de su almacén. El traspaso
    // también va con impuestos desde [PQ.164] («todo es con impuestos»). Un renglón sin tasa (o fuera de las filas cargadas) entra sin
    // impuestos y se CUENTA.
    let sinTasa = 0;
    const montoCI = (xs: CreateRequisitionDto[]) => xs.reduce((s, x) => s + x.lines.reduce((t, l) => {
      const imp = this.impDe(l.product_id, x.warehouse_id);
      if (imp == null && Number(l.final_qty) > 0) sinTasa++;
      return t + conImpuestos(Number(l.final_qty || 0) * Number(l.unit_cost || 0), imp);
    }, 0), 0);
    const montoCompra = montoCI(compras);
    const codigo = (id?: string | null) => (id && this.sucNom(this.whCode().get(id))) || '—';
    return {
      total: d.length,
      compras: compras.length, traspasos: traspasos.length,
      renglones: d.reduce((s, x) => s + x.lines.length, 0),
      montoCompra, montoTraspaso: montoCI(traspasos), monto: monto(d), sinTasa,
      proveedores: new Set(compras.map((x) => x.supplier_id || 'none')).size,
      // Lo que el comprador pregunta y la pantalla nunca contestó: DÓNDE entrega y A DÓNDE baja.
      entregas: [...new Set(compras.map((x) => codigo(x.warehouse_id)))].sort(),
      destinos: [...new Set(traspasos.map((x) => codigo(x.warehouse_id)))].sort(),
      ligadas: traspasos.filter((x) => typeof x.link_to === 'number').length,
      // `[PQ.197]` En qué van a salir: es lo que lee quien surte, y aquí es donde todavía se puede corregir.
      unidades: unidadesDelPlan(traspasos.flatMap((x) => x.lines.filter((l) => Number(l.final_qty) > 0).map((l) => l.order_uom))),
      ...this.enCaminoDelPlan(compras),
    };
  });

  /**
   * `[RA.TR.2]` — **Lo que YA VIENE de los productos que se están por comprar.**
   *
   * ⛔ Hasta acá, el único momento en que alguien decide gastar dinero no decía una palabra del
   * tránsito. Y con la política vigente (`ignorar`) el sugerido **no lo resta**, así que lo que
   * se confirma se SUMA a lo que ya está en viaje.
   *
   * Medido en prod el 2026-10-10: **4,496 renglones** donde el motor sugiere comprar
   * **$8,541,081** mientras ya vienen **$22,994,527**. No es un caso de borde: es la mayoría.
   *
   * ⚠️ Es a grano de PRODUCTO (red), no de sucursal: `transito_cajas` es lo único que la pantalla
   * tiene cargado, y `BranchBuy` no trae tránsito. Se rotula como red para no sugerir una
   * precisión que el dato no da — y lo que no se puede medir no se dibuja (ADR-056): un producto
   * que no esté en las filas cargadas cuenta como NO MEDIDO, no como cero.
   */
  private enCaminoDelPlan(compras: CreateRequisitionDto[]): { trCajas: number; trValor: number; trSinDato: number } {
    const known = this.knownRows();
    const pids = new Set<string>();
    for (const x of compras) for (const l of x.lines) if (Number(l.final_qty) > 0) pids.add(l.product_id);
    let trCajas = 0, trValor = 0, trSinDato = 0;
    for (const pid of pids) {
      const r = known.get(pid);
      if (!r) { trSinDato++; continue; }
      const cj = Number(r.transito_cajas ?? 0);
      if (!(cj > 0)) continue;
      trCajas += cj;
      trValor += conImpuestos(cj * (Number(r.caja_cost) || 0), r.imp);   // [PQ.162]
    }
    return { trCajas, trValor, trSinDato };
  }

  /** `[RA-PEND.2]` Tope del servidor (`createRequisitionBatch`). Acá se vuelve visible ANTES del clic. */
  static readonly MAX_DOCS = 300;

  /**
   * `[RA-PEND.2]` LAS MISMAS REGLAS QUE EL SERVIDOR, antes de gastar el clic.
   *
   * Medido en prod el 2026-10-07: **9 de los 15 «Armar» del día fallaron**, todos en ~12 ms —o
   * sea una validación rechazando, no un timeout ni la red—. El lote es todo-o-nada, así que lo
   * único que recibía el comprador era "No se creó NINGUNA requisición" después de haber armado
   * la selección entera.
   *
   * No se adivina cuál regla fue: se replican las cuatro que el servidor aplica
   * (`insertRequisition` + el tope del lote) y se dicen acá, con el documento señalado. Si el
   * servidor igual rechaza por otra cosa, ahora su mensaje dice cuál documento fue.
   */
  readonly planBloqueos = computed<string[]>(() => {
    const d = this.plan();
    const out: string[] = [];
    if (d.length > ComprasPedidoRealComponent.MAX_DOCS) {
      out.push(`Son ${d.length} documentos y el máximo por lote es ${ComprasPedidoRealComponent.MAX_DOCS}. `
        + 'Quita productos de la requisición (o filtra por proveedor) y genera en dos tandas.');
    }
    const codigo = (id?: string | null) => (id && this.sucNom(this.whCode().get(id))) || id || '—';
    d.forEach((x, i) => {
      const quien = `documento ${i + 1} (${x.source_type === 'branch' ? 'traspaso' : 'compra'} en ${codigo(x.warehouse_id)})`;
      const lineas = (x.lines || []).filter((l) => Number(l.final_qty) > 0);
      if (!x.warehouse_id) out.push(`El ${quien} no tiene almacén resuelto. Recarga la página.`);
      if (!lineas.length) out.push(`El ${quien} se queda sin renglones con cantidad > 0.`);
      // El servidor exige UN proveedor por requisición de compra y UN origen por traspaso: si el
      // agrupado del front se rompiera, acá se ve antes de que tire el lote entero.
      if (x.source_type !== 'branch' && new Set(lineas.map((l) => l.supplier_id || 'none')).size > 1) {
        out.push(`El ${quien} mezcla más de un proveedor.`);
      }
      if (x.source_type === 'branch' && !x.source_warehouse_id) out.push(`El ${quien} no dice desde dónde sale.`);
      // `[PQ.17]` D23: una cantidad que no es ni cajas enteras ni PIEZAS enteras no se puede
      // escribir en Kepler (el adaptador escribe cajas enteras en CJA y piezas enteras en la
      // unidad base). Se frena ACÁ, antes de generar, y se dice cuáles: redondear en silencio
      // cambiaría lo que la persona decidió. Misma regla que `fraccion-caja.ts` (piezasEnteras).
      // `[PQ.197]` DT32: el traspaso que dice su unidad se juzga en ELLA, con la misma regla que el servidor.
      const levantadas = lineas.map((l) => ({ l, u: x.source_type === 'branch' ? unidadLevantadaDe(l) : null }));
      const mal = levantadas.filter((y) => y.u && rechazoUnidadLevantada(y.u));
      if (mal.length) {
        const cuales = mal.slice(0, 4).map((y) => `${this.skuDe(y.l.product_id)}: ${hastaTres(y.u!.cantidad)} ${abreviaturaDeUnidad(y.u!.unidad)}`).join(', ');
        out.push(`El ${quien} pide fracciones en ${mal.length} renglón(es) (${cuales}${mal.length > 4 ? '…' : ''}). Sólo los kg llevan decimales: pídelo en una unidad más chica.`);
      }
      const frac = levantadas.filter((y) => !y.u).map((y) => y.l).filter((l) => {
        const cajas = Number(l.final_qty);
        if (!Number.isFinite(cajas) || cajas === Math.round(cajas)) return false;
        const uxc = this.packOf(l.product_id)?.uxc ?? 0;
        const pz = piezasDeCajas(cajas, uxc); // [RA-FIX.4] la conversión vive en pedido-redondeo.ts
        return !(uxc > 0 && Math.round(pz) > 0 && Math.abs(pz - Math.round(pz)) <= 0.02);
      });
      if (frac.length) {
        const skus = frac.slice(0, 4).map((l) => this.skuDe(l.product_id)).join(', ');
        out.push(`El ${quien} trae ${frac.length} renglón(es) que no son cajas enteras ni piezas enteras (${skus}${frac.length > 4 ? '…' : ''}): Kepler no los acepta así. Déjalos en cajas o piezas completas.`);
      }
    });
    return out.slice(0, 6);
  });

  /** code → id está en `whId`; acá el camino inverso, para rotular el plan. */
  private readonly whCode = computed(() => {
    const m = new Map<string, string>();
    for (const w of this.filters()?.warehouses ?? []) m.set(w.id, w.code);
    return m;
  });

  cancelarPlan(): void { this.planVisible = false; this.plan.set([]); this.repetido.set(null); }

  /**
   * `[PQ.36]` Renglones que piden 4 veces o más lo sugerido (y al menos 2 cajas de más): la huella de
   * una cantidad tecleada en piezas o paquetes que se guardó en cajas. Medido el 2026-10-30:
   * RQ-2026-01694 pidió 50 cj de TUENI (8 pz/cj = 400 pz, $36,660) con 10 sugeridas, y ya es OC en
   * Kepler. Se nombra el producto con su equivalencia en piezas para que el error se VEA.
   */
  readonly planSospechas = computed<Array<{ key: string; texto: string }>>(() => {
    const out: Array<{ key: string; texto: string }> = [];
    for (const d of this.plan()) {
      for (const l of d.lines || []) {
        const fin = Number(l.final_qty) || 0, sug = Number(l.suggested_qty) || 0;
        if (!(sug > 0) || fin < 4 * sug || fin - sug < 2) continue;
        const r = this.knownRows().get(l.product_id);
        const uxc = Number(r?.uxc) || 1;
        // [RA-FIX.4] la conversión vive en pedido-redondeo.ts
        const eq = uxc > 1 ? ` = ${Math.round(piezasDeCajas(fin, uxc)).toLocaleString('es-MX')} ${r ? this.unidadBase(r) : 'u'}` : '';
        out.push({
          key: `${d.warehouse_id}|${l.product_id}|${d.source_type}`,
          texto: `${r ? `${r.sku} ${r.nombre}` : l.product_id}: ${fin.toLocaleString('es-MX', { maximumFractionDigits: 2 })} cajas${eq} (sugerido ${sug.toLocaleString('es-MX', { maximumFractionDigits: 2 })})${d.source_type === 'branch' ? ' · traspaso' : ''}`,
        });
      }
    }
    return out;
  });

  /**
   * `[PQ.36]` La unidad de captura de la COMPRA, una para todo el producto: la de sus sucursales si
   * todas coinciden; `null` si quedaron mezcladas (se dice, no se elige una por ellas).
   */
  unidadProducto(r: WorkbookRow): number | null {
    const bs = this.branchBuys(r).filter((b) => !b.rung);
    if (!bs.length) return null;
    const f = this.unitOfBranch(r, bs[0]);
    return bs.every((b) => this.unitOfBranch(r, b) === f) ? f : null;
  }
  setUnidadProducto(r: WorkbookRow, factor: number): void {
    for (const b of this.branchBuys(r)) this.setUnitBranch(r, b, factor);
  }

  /**
   * `[RA-UX.1b]` Lo que contestó el servidor cuando el lote repite renglones de compra que la misma
   * persona ya generó en la última hora (409 `LOTE_REPETIDO`). Mientras tenga valor, el diálogo lo
   * dice ARRIBA del botón y el botón cambia a «Generar de todos modos». `null` = no se frenó nada.
   */
  readonly repetido = signal<string | null>(null);

  /**
   * `[RQ.8]` Manda el lote COMPLETO en una sola llamada.
   *
   * Antes eran N peticiones sueltas en paralelo: si una fallaba, quedaba medio pedido creado y el
   * aviso decía «error parcial» sin decir cuál. Ahora o entran todas o no entra ninguna, y vuelven
   * con un folio de lote con el que se puede hablar de ellas.
   */
  confirmarPlan(): void {
    const dtos = this.plan();
    if (!dtos.length) return;
    // `[RA-UX.1b]` Si el servidor ya avisó que es repetido, este clic ES la confirmación.
    const aSabiendas = this.repetido() !== null;
    this.saving.set(true);
    this.api.createRequisitionBatch(dtos, aSabiendas).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.saving.set(false);
        this.planVisible = false; this.plan.set([]); this.repetido.set(null);
        // `[RA-UX.1]` Lo que se acaba de armar SALE de la pantalla: cantidades, unidades, entregas y
        // marcas de esos productos. Antes todo quedaba igual y el botón seguía armado con la misma
        // selección. Medido en prod el 2026-10-21: 9 de 106 lotes repetían a otro de la misma
        // persona a 1.2 min de mediana (control a +7 días: 0), y en 5 pares las dos copias seguían
        // vivas — 93 renglones, $264,619, dos de ellos ya con OC las dos veces.
        const n = this.limpiarArmado(dtos);
        const nombre = r.batch_folio ? `Lote ${r.batch_folio}` : `${r.total} requisición(es)`;
        // `[PQ.14]` El lazo no se corta: el toast se va solo y no lleva a ningún lado. Lo generado
        // queda a la vista, con su lote, hasta que la persona lo cierre o vaya a la bandeja.
        const auto = r.aprobacion?.automatica ? r.aprobacion : null;
        this.ultimoLote.set({ nombre, compras: r.compras, traspasos: r.traspasos, batch_folio: r.batch_folio ?? null,
          aprobadas: auto ? auto.aprobadas : null, fallas: auto ? auto.fallas : [],
          sinEscritura: auto ? (auto.traspasos_sin_escritura ?? null) : null });
        this.toast.add({
          severity: auto && auto.fallas.length ? 'warn' : 'success', life: 12000,
          summary: `${nombre}: ${r.compras} compra(s) + ${r.traspasos} traspaso(s)`,
          detail: (auto
            ? `${this.textoAprobadas(auto.aprobadas, auto.traspasos_sin_escritura ?? null)}${auto.fallas.length ? `; ${auto.fallas.length} quedaron por aprobar (el motivo está en el aviso de arriba)` : ''}. `
            : `Quedan ESPERANDO APROBACIÓN en Compras › Requisiciones — hasta entonces no se le pide nada a nadie. `)
            + `${n === 1 ? 'El producto armado se quitó' : `Los ${n} productos armados se quitaron`} de la requisición en armado; en la lista aparecen como «ya requisado».`,
        });
        this.loPedidoRef()?.refrescar();
        this.mode() === 'muerto' ? this.loadDead() : this.loadWorkbook();
      },
      error: (e) => {
        this.saving.set(false);
        // `[RA-UX.1b]` No es una falla: es el servidor preguntando. Se dice en el diálogo, junto al
        // botón, y no en un toast que se va solo.
        if (e?.status === 409 && e?.error?.code === 'LOTE_REPETIDO') {
          this.repetido.set(String(e.error.message || 'Este lote repite lo que ya generaste hace poco.'));
          return;
        }
        // [PQ.203] Un costo o una línea que cambió con la pantalla abierta: se vuelve a leer para el siguiente intento.
        if (e?.status === 400) this.comprarA.refrescar();
        // No se cierra el diálogo: lo que se intentó sigue a la vista para poder reintentar.
        this.toast.add({
          severity: 'error', life: 15000, summary: 'No se creó NINGUNA requisición',
          detail: (e?.error?.message || 'Error del servidor') + ' — el lote entero se revirtió, no quedó nada a medias.',
        });
      },
    });
  }

  /** Query del workbook = MISMOS filtros que la tabla en pantalla (group=desglosar/englobar,
   *  proveedor, categoría, búsqueda, cobertura, sucursales, tendencia, sobrestock). Sin page. */
  private currentWbQuery() {
    const iad = this.fIad();
    return {
      supplier_id: this.fSupplier || undefined, brand_id: this.fBrand || undefined, category_id: this.fCategory || undefined, search: this.search.trim() || undefined,
      coverage_days: this.coberturaSucursal ? undefined : this.coverage,
      coverage_mode: this.coberturaSucursal ? 'sucursal' : undefined,
      scope: this.wbScopeNeeded() ? 'needed' : undefined,
      warehouse_ids: this.wbWarehouses.length ? this.wbWarehouses : undefined, group: 'branch',
      iad: iad === 'all' ? undefined : iad, only_overstock: this.wbOnlyOver() || undefined,
      freno: this.wbFreno() || undefined,
    } as const;
  }

  /** "XLSX" = la tabla en pantalla (workbook) en UN archivo unificado: hoja "Todos" (plano) +
   *  una hoja por proveedor. Hereda desglosar/englobar + TODOS los filtros (se re-consulta
   *  server-side sin paginar). Los drills (por sucursal / por producto del acordeón) siguen
   *  usando el pedido editable (flatRows) — ver `exportScope(code, pid)`. */
  /**
   * `[RA-UX.2]` El XLSX de la barra global dice QUÉ exporta.
   *
   * Era un solo botón «XLSX» que bajaba el SUGERIDO del servidor para todo el filtro, sin una sola
   * de las cantidades capturadas. Medido en prod el 2026-10-21: el 80.1 % de los renglones de
   * compra armados (2,081 de 2,597) NO son el sugerido — o sea que el archivo describía otro pedido.
   * Con productos marcados exporta lo marcado CON lo escrito (el mismo universo que la requisición
   * y el PDF); sin nada marcado, lo dice en el rótulo.
   */
  xlsxLabel(): string {
    if (this.compacto()) return '';
    const n = this.selCount();
    return n > 0 ? `XLSX (${n})` : 'XLSX sugerido';
  }
  xlsxTitle(): string {
    const n = this.selCount();
    return n > 0
      ? `Exportar los ${n} producto(s) de la requisición en armado, con las cantidades que escribiste.`
      : 'Exportar el SUGERIDO del sistema para todo el filtro (hoja Todos + una por proveedor). No lleva cantidades escritas: agrega productos a la requisición para exportar tu pedido.';
  }
  xlsxGlobal(): void {
    if (this.selCount() > 0) this.exportScope();
    else this.exportWorkbook();
  }

  exportWorkbook(): void {
    if (!this.wbRows().length) {
      this.toast.add({ severity: 'warn', summary: 'Nada que exportar', detail: 'No hay productos con los filtros actuales.' });
      return;
    }
    this.dl.set(true);
    this.api.exportWorkbookXlsx(this.currentWbQuery())
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (resp) => { this.dl.set(false); saveXlsxResponse(resp, 'pedido.xlsx'); },
        error: () => { this.dl.set(false); this.toast.add({ severity: 'error', summary: 'Error', detail: 'No se pudo exportar.' }); },
      });
  }

  /** Exporta XLSX del scope editable (compra + traspaso con qty > 0). Drill: code = una sucursal,
   *  pid = un solo producto (desde el acordeón) — mantiene las cantidades editadas. */
  exportScope(code?: string, pid?: string): void {
    // RA-PRO.47 — la compra sale del desglose por sucursal (lo que está en pantalla y se editó);
    // los traspasos siguen saliendo del motor de traspasos, que sí es por almacén.
    const buyL = this.buyLines(pid, code);
    const tr = (pid ? this.urows() : this.flatRows())
      .filter((r) => (!code || r.warehouse_code === code) && (pid ? r.product_id === pid : this.selected().has(r.product_id))
        && r.type === 'traspaso' && r.editable && Number(r.qty) > 0);
    if (!buyL.length && !tr.length) { this.toast.add({ severity: 'warn', summary: 'Nada que exportar' }); return; }
    const lines: PedidoExportLine[] = [
      ...buyL.map<PedidoExportLine>((l) => ({
        warehouse_code: l.b.code, supplier_name: this.provDe(l.r)?.name ?? null,
        // RA-PRO.48 — el XLSX tiene que decir dónde entregar, que es media instrucción al proveedor.
        deliver_to: l.toCode,
        sku: l.r.sku, nombre: l.r.nombre, abc_class: this.abcOf(l.r.product_id),
        sell_daily: l.b.vta / 30.4, days_cover: this.diasInv(l.r, l.b),
        on_hand: l.b.exis, in_transit: l.r.transito_cajas ?? undefined, suggested_qty: l.b.seed,
        uxc: l.r.uxc, cajas: l.qty, piezas: piezasDeCajas(l.qty, l.r.uxc), unit_cost: this.ccOf(l.r, l.b), line_cost: l.qty * this.ccOf(l.r, l.b),
      })),
      ...tr.map<PedidoExportLine>((r) => ({
        warehouse_code: r.warehouse_code, supplier_name: `TRASPASO desde ${this.sucNom(r.from_code)}`,
        sku: r.sku, nombre: r.nombre, abc_class: r.abc_class,
        sell_daily: r.sell_daily, days_cover: r.cover, deficit: r.deficit || undefined,
        on_hand: r.on_hand, suggested_qty: r.qty,
        uxc: r.uxc, cajas: r.qty, piezas: piezasDeCajas(r.qty, r.uxc), unit_cost: r.unit_cost, line_cost: r.qty * r.unit_cost,
      })),
    ];
    this.dl.set(true);
    const first = buyL[0]?.r ?? tr[0];
    const scopeName = pid ? (first?.nombre || 'producto') : code ? this.sucNom(code) : 'toda la red';
    const fileTag = pid ? (first?.sku || 'producto') : code || 'global';
    this.api.exportPedidoXlsx({ title: `Pedido por sucursal — ${scopeName}`, basis: `cobertura ${this.coberturaCorta()}`, multi_warehouse: true, lines })
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (resp) => { this.dl.set(false); saveXlsxResponse(resp, `pedido-${fileTag}.xlsx`); },
        error: () => { this.dl.set(false); this.toast.add({ severity: 'error', summary: 'Error', detail: 'No se pudo exportar.' }); },
      });
  }

  private _mc = 0;
  private _mcReset = false;
  private _mcAvisado = false;
  money(v: number | string | null | undefined): string {
    // `[RA-PERF.6]` DIAGNÓSTICO del "Maximum call stack" de esta pantalla. El volumen normal
    // (expandir todo) llama money() muchas veces pero con stack CORTO; la recursión lo llama con
    // stack HONDO y re-entrante. Se cuenta por tick (reset en microtask) y sólo tras muchas
    // llamadas se mide, para no pagar la captura en el camino caliente.
    //
    // ⛔ Acá vivía un guard que NO PODÍA DISPARAR NUNCA: medía
    //      (new Error().stack || '').split('\n').length > 300
    //    y `Error.stackTraceLimit` vale 10 por default en V8, sin subirse en ningún lado del repo.
    //    Medido el 2026-10-07: con 500 marcos reales esa expresión devuelve 11. O sea que el
    //    testigo del crash llevaba desde el 2026-07-30 sin poder ver nada, y por eso la causa
    //    nunca se identificó. El detalle y las dos señales que lo reemplazan, en pedido-recursion.
    if (!this._mcReset) { this._mcReset = true; queueMicrotask(() => { this._mc = 0; this._mcReset = false; }); }
    if (++this._mc > 800) {
      const d = analizarStack(capturarStack());
      if (d.recursion && !this._mcAvisado) {
        this._mcAvisado = true;   // una vez por carga: diagnosticar, no inundar
        const ctx = {
          marcos: d.marcos, vueltas: d.vueltas, cima: d.cima, arg: String(v), calls: this._mc,
          mode: this.mode(), flat: this.flatRows().length, disp: this.displayRows().length,
          wb: this.wbRows().length, dead: this.deadRows().length, urows: this.urows().length,
          abiertas: this.wbOpen().size,
        };
        // eslint-disable-next-line no-console
        console.error('[pedido][RECURSION]', ctx);
        // ⚠️ El throw de abajo muere DENTRO de una expresión de template: lo come el ErrorHandler
        // de Angular y nunca salió del navegador. Medido: en 30 días hay 1 solo evento kind=error
        // en prod y es de /portal/login. Por eso el reporte va por el canal de telemetría acá.
        this.uso.reportarIncidente('pedido_recursion', ctx);
      }
      // Se corta igual para no congelar la pestaña (el motivo original del guard).
      if (d.recursion) throw new Error('[pedido] recursion guard @money marcos=' + d.marcos + ' vueltas=' + d.vueltas + ' mode=' + this.mode());
    }
    return (Number(v ?? 0) || 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });
  }
}
