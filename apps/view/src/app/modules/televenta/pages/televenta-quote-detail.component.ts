import { ChangeDetectionStrategy, Component, ElementRef, HostListener, Injector, OnInit, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { ToastModule } from 'primeng/toast';
import { ProgressSpinnerModule } from 'primeng/progressspinner';
import { SelectModule } from 'primeng/select';
import { TextareaModule } from 'primeng/textarea';
import { DialogModule } from 'primeng/dialog';
import { RadioButtonModule } from 'primeng/radiobutton';
import { AutoCompleteModule } from 'primeng/autocomplete';
import { DatePickerModule } from 'primeng/datepicker';
import { InputTextModule } from 'primeng/inputtext';
import { isoLocalDate } from '../../../shared/util/date-presets.util';
import { ConfirmationService, MessageService } from 'primeng/api';
import { atajoDeTecla } from '../../../shared/util/atajos-teclado.util';
import { Subject, debounceTime, distinctUntilChanged, switchMap, catchError, of } from 'rxjs';
import { escalera, factorDe, type Presentacion } from '@megadulces/ui-web';
import {
  QuotesService,
  QuoteDetail,
  QuoteLine,
  QuoteCatalogRow,
  PricedLine,
  Rung,
  nombreUnidadBase,
  abrevUnidadBase,
  opcionesUnidad,
  unidadDelEscaneo,
  unidadInicial,
  piezaSoloEnPisoDe,
  paqueteDeCaja,
  desglose,
  parseCantidad,
  etiquetaFuentePrecio,
  descuentoDelMecanismo,
  type OpcionUnidad,
  type PasoDesglose,
  type QuoteCheck,
  type QuoteCheckLine,
  type DireccionEntrega,
  type DireccionesCotizacion,
  type CambiosCabecera,
  gramosDeBase,
  unidadBaseLegible,
  unidadBaseDesglose,
  textoHay,
  type QuoteOrigin,
  type WholesaleCustomer,
  ORIGENES_COTIZACION,
} from '../quotes.service';
import {
  exportQuotePdf,
  exportQuoteXlsx,
  fechaVigencia,
  type QuoteDeliverableData,
} from '../quote-deliverable-export';
import { LARGO_NOTA_CIERRE, MOTIVOS_CIERRE_COTIZACION, NOTA_PIEZA_SOLO_EN_PISO, totalesCotizacion, type MotivoCierreCotizacion } from '@megadulces/contracts';
import { desgloseDescuento, pasosDelPrecio, explicacionDelPrecio, precioSinRedondear } from '../quote-discount-breakdown';
import { ContextHelpComponent } from '../../../shared/context-help/context-help.component';
import { QuoteLinesTableComponent, type RenglonTabla, type CambioCantidad } from '../components/quote-lines-table.component';
import { UltimoAgregadoComponent, textoAgregado, verRenglonEnLista, type UltimoAgregado } from '../../../shared/components/ultimo-agregado/ultimo-agregado.component';
import { QuoteTrackingComponent, marcaRenglon } from '../components/quote-tracking.component';
import type { CambioContraCotizacion, SeguimientoCotizacion } from '../quotes.service';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { branchName } from '../../../core/constants/store-branches';
import { PrecioListaToggleComponent } from '../components/precio-lista-toggle.component';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';

/**
 * `[COT.1b]` — El renglon de una cotizacion.
 *
 * ── Por que existe ──────────────────────────────────────────────────────────────────────────
 * El motor de precio se entrego en COT.1 (`price-preview`, `POST /:id/lines`, `DELETE`) y
 * NINGUNA pantalla lo llamaba: hasta hoy una cotizacion solo se podia armar por HTTP directo.
 * Y la mesa era un callejon sin salida — `getOne` existia en el servicio y ninguna fila se
 * podia abrir.
 *
 * ── Lo que esta pantalla NO hace, a proposito ───────────────────────────────────────────────
 * ⛔ **No propone precio.** El body dice que y cuanto, nunca a cuanto: el vendedor no puede
 * inventar un descuento (decision de Direccion, 2026-09-22) y el endpoint ni siquiera acepta
 * `unit_price`. Por eso el buscador consulta `price-preview` y muestra el desglose ANTES de
 * agregar: el operador ve el precio, no lo escribe.
 *
 * ── La unidad ───────────────────────────────────────────────────────────────────────────────
 * El peldano (`base` | `pack` | `box`) cambia el precio, asi que se elige explicitamente y se
 * GUARDA con el renglon (sello `qty_unit`/`qty_factor`). La aritmetica es la misma de
 * `/vendor/take-order`, ahora compartida en `libs/ui-web` — no una segunda copia.
 *
 * Superficie Operations (DESIGN.md): tabla densa, sin ilustraciones, sin Fraunces.
 */

/** Los tres peldanos, con el rotulo que entiende una persona. */
const PELDANOS: Array<{ rung: Rung; label: string }> = [
  { rung: 'base', label: 'Pieza' },
  { rung: 'pack', label: 'Paquete' },
  { rung: 'box', label: 'Caja' },
];

@Component({
  selector: 'app-televenta-quote-detail',
  standalone: true,
  imports: [
    PrecioListaToggleComponent,
    CommonModule,
    FormsModule,
    RouterModule,
    ButtonModule,
    TableModule,
    TagModule,
    ToastModule,
    ProgressSpinnerModule,
    SelectModule,
    TextareaModule,
    DialogModule,
    RadioButtonModule,
    AutoCompleteModule,
    DatePickerModule,
    InputTextModule,
    FreshnessPillComponent,
    QuoteLinesTableComponent,
    UltimoAgregadoComponent,
    QuoteTrackingComponent,
    ContextHelpComponent,
  ],
  providers: [MessageService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-toast position="top-center"></p-toast>

    <section class="section">
      @if (cargando()) {
        <a routerLink="/telemarketing/cotizaciones" class="back">
          <i class="pi pi-arrow-left" aria-hidden="true"></i> Cotizaciones
        </a>
        <div class="loading" aria-live="polite"><p-progressspinner styleClass="w-12 h-12"></p-progressspinner></div>
      } @else if (error()) {
        <a routerLink="/telemarketing/cotizaciones" class="back">
          <i class="pi pi-arrow-left" aria-hidden="true"></i> Cotizaciones
        </a>
        <div class="aviso aviso-bad" role="alert">
          <i class="pi pi-exclamation-triangle" aria-hidden="true"></i><span>{{ error() }}</span>
        </div>
      } @else if (cot(); as q) {
        <!-- COT.18: cabecera de UNA línea, como el alta (COT.16). Excel/PDF viven en el riel. -->
        <header class="page-head">
          <a routerLink="/telemarketing/cotizaciones" class="back">
            <i class="pi pi-arrow-left" aria-hidden="true"></i> Cotizaciones
          </a>
          <span class="crumb-sep" aria-hidden="true">/</span>
          <h1>{{ q.code }}</h1>
          <span class="head-cliente">{{ q.recipient_name }}</span>
          <p-tag [value]="estadoLabel(q.status)" [severity]="estadoTono(q.status)"></p-tag>
        </header>

        <!-- Zona de trabajo (izquierda) + riel fijo (derecha: totales, entregables, asistente IA) -->
        <div class="layout">
        <div class="work">

        <!-- [E.27] La cotización contra Kepler HOY: si un precio cambió desde que se cotizó, se dice
             con el total de hoy; un borrador vigente se puede re-cotizar, lo demás es de su fecha. -->
        @if (revision(); as r) {
          @if (r.price_changed || (r.repriceable && r.tax_missing)) {
            <div class="aviso" [class.aviso-bad]="r.repriceable && r.price_changed > 0" role="status">
              <i class="pi pi-sync" aria-hidden="true"></i>
              <span>
                @if (r.price_changed) {
                  <b>{{ r.price_changed }} renglón(es) cambiaron de precio en Kepler</b> desde que se cotizó:
                  hoy el total sería {{ r.total_now | currency:'MXN':'symbol-narrow':'1.2-2' }} (guardado {{ r.total_saved | currency:'MXN':'symbol-narrow':'1.2-2' }}).
                }
                @if (r.tax_missing) {
                  {{ r.tax_missing }} renglón(es) con impuesto estimado: se cotizaron antes de guardar el IVA/IEPS de cada producto.
                }
                @if (r.historical) { Es un documento de su fecha: sus precios no se cambian. }
              </span>
              @if (r.repriceable && editable()) {
                <button pButton size="small" class="aviso-accion" [disabled]="guardando()" (click)="pedirRecotizar(r)">
                  <span class="p-button-icon pi pi-refresh" aria-hidden="true"></span>
                  <span class="p-button-label">Re-cotizar a precios de hoy</span>
                </button>
              }
            </div>
          }
        } @else if (revisionError(); as e) {
          <div class="aviso aviso-bad" role="alert">
            <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
            <span>No se pudo comparar con Kepler: {{ e }} Se muestra lo guardado.</span>
          </div>
        }

        <!-- Las condiciones CONGELADAS, en una tira. Un precio tiene que ser explicable, y estas
             son la mitad de la explicacion: el descuento del cliente entra sobre el subtotal. -->
        <div class="card terms-line">
          <!-- [COT.23] El día en que se cotizó: la vigencia sola no dice desde cuándo corre. -->
          <span class="tl"><span class="tl-lbl">Cotizada:</span> <b>{{ fechaCorta(q.quote_date) }}</b></span>
          <span class="tl-sep" aria-hidden="true"></span>
          <span class="tl"><span class="tl-lbl">Sucursal:</span> <b>{{ q.source_branch ? nombreSucursal(q.source_branch) : '—' }}</b></span>
          <span class="tl-sep" aria-hidden="true"></span>
          <span class="tl"><span class="tl-lbl">Descuento cliente:</span>
            @if (num(q.terms_discount_pct) !== null) {
              <b class="t-strong">{{ num(q.terms_discount_pct) }}%</b>
            } @else {
              <!-- NULL no es 0%: el ERP no lo tiene configurado, que no es haber decidido no darlo. -->
              <span class="t-none">sin configurar</span>
            }
          </span>
          <span class="tl-sep" aria-hidden="true"></span>
          <span class="tl"><span class="tl-lbl">Plazo:</span> <b>{{ q.terms_payment_days !== null ? q.terms_payment_days + ' días' : '—' }}</b></span>
          <span class="tl-sep" aria-hidden="true"></span>
          <span class="tl"><span class="tl-lbl">Vigencia:</span> <b [class.vencida]="q.days_to_expiry < 0">{{ fechaCorta(q.valid_until) }}</b> <span class="t-sub">{{ vigenciaHint(q) }}</span></span>
          <span class="tl-sep" aria-hidden="true"></span>
          <span class="tl"><span class="tl-lbl">Condiciones:</span> {{ fuenteTerms(q.terms_source) }}</span>
          <!-- [COT.55] Solo precio 1 (sin mayoreo): en el borrador se mueve aquí y re-cotiza; enviada sólo se dice. -->
          @if (editable()) {
            <span class="tl-sep" aria-hidden="true"></span>
            <app-precio-lista-toggle class="tl"
              [valor]="q.list_price_only === true"
              [delCliente]="listaCliente()"
              [puede]="puedePrecioLista()"
              [ocupado]="guardandoLista()"
              (cambiar)="cambiarListaSola($event)"
              (fijarCliente)="fijarListaCliente(q)"
            />
          } @else if (q.list_price_only) {
            <span class="tl-sep" aria-hidden="true"></span>
            <span class="tl"><span class="tl-lbl">Precio:</span> <b>sólo precio 1, sin mayoreo</b></span>
          }
          @if (vendedorAsignado(q); as vend) {
            <span class="tl-sep" aria-hidden="true"></span>
            <span class="tl"><i class="pi pi-user tl-ico" aria-hidden="true"></i><span class="tl-lbl">Vendedor:</span> <b>{{ vend }}</b></span>
          }
          <!-- [COT.34] Mientras no esté en Kepler, todo lo de la cabecera se corrige aquí. -->
          @if (cabeceraEditable()) {
            <p-button class="tl-editar" label="Editar datos" icon="pi pi-pencil" size="small" [text]="true"
              (onClick)="abrirEdicion(q)" ariaLabel="Editar cliente, dirección, vendedor, vigencia, origen y contacto" />
            <!-- [COT.52] Sin pedido, se cierra con su motivo: es lo único que dice por qué se perdió la venta. -->
            <p-button class="tl-editar" label="Cerrar sin pedido" icon="pi pi-times-circle" size="small" [text]="true"
              severity="secondary" (onClick)="abrirCierre()" ariaLabel="Cerrar la cotización sin pedido y decir por qué" />
          }
        </div>

        <!-- [COT.34] Editar la cabecera del borrador. La sucursal no se cambia: precios, existencias,
             cliente y direcciones son de ella. -->
        <p-dialog header="Editar datos de la cotización" [visible]="edAbierta()" (visibleChange)="edAbierta.set($event)"
          [modal]="true" [draggable]="false" [style]="{ width: 'min(40rem, 96vw)' }" appendTo="body">
          <div class="ed-form" (keydown.control.enter)="guardarEdicion()">
            <div class="ed-grupo">
              <span class="ed-lbl">Cliente de Kepler <span class="t-sub">({{ nombreSucursal(q.source_branch) }})</span></span>
              @if (edCliente() && !edBuscando()) {
                <div class="ed-cliente">
                  <b class="mono">{{ edCliente()!.code }}</b> <span>{{ edCliente()!.name }}</span>
                  <p-button label="Cambiar cliente" icon="pi pi-search" size="small" [text]="true" (onClick)="edBuscando.set(true)" />
                </div>
              } @else {
                <p-autocomplete
                  inputId="edCliente"
                  [ngModel]="edTermino"
                  (ngModelChange)="edTermino = $any($event) && $any($event).name ? '' : $event"
                  [suggestions]="edResultados()"
                  (completeMethod)="buscarClienteEd($event.query)"
                  (onSelect)="elegirClienteEd($event.value)"
                  optionLabel="name"
                  [delay]="250"
                  [minQueryLength]="1"
                  [autoOptionFocus]="true"
                  [showEmptyMessage]="true"
                  [fluid]="true"
                  appendTo="body"
                  placeholder="Código, nombre o RFC del cliente…"
                  ariaLabel="Buscar el cliente de Kepler"
                >
                  <ng-template #item let-c>
                    <span><b class="mono">{{ c.customer_code }}</b> {{ c.name }}</span>
                  </ng-template>
                  <ng-template #empty>Ningún cliente de {{ nombreSucursal(q.source_branch) }} coincide.</ng-template>
                </p-autocomplete>
                @if (edCliente()) {
                  <p-button label="Dejar el cliente que tenía" size="small" [text]="true" (onClick)="edBuscando.set(false)" />
                }
              }
            </div>

            @if (edCliente()) {
              <div class="ed-grupo">
                <label class="ed-lbl" for="edDir">Entregar en</label>
                @if (edDirecciones(); as dd) {
                  @if (dd.length) {
                    <p-select inputId="edDir" [options]="edOpcionesDir()" optionValue="key" optionLabel="etiqueta" [ngModel]="edDireccion()" (ngModelChange)="edDireccion.set($event)"
                      [showClear]="true" placeholder="Sin elegir (se pide antes de mandar a Kepler)" appendTo="body" [fluid]="true">
                      <ng-template #selectedItem let-o>{{ etiquetaDireccion(o) }}</ng-template>
                      <ng-template #item let-o>{{ etiquetaDireccion(o) }}@if (o.ruta) { <span class="t-sub"> · ruta {{ o.ruta }}</span> }</ng-template>
                    </p-select>
                  } @else {
                    <span class="t-sub">El cliente no tiene direcciones de entrega en Kepler: se entrega en su domicilio.</span>
                  }
                } @else {
                  <span class="t-sub">Leyendo direcciones…</span>
                }
              </div>
            }

            <div class="ed-fila">
              <div class="ed-grupo">
                <label class="ed-lbl" for="edVend">Vendedor</label>
                <p-select inputId="edVend" [options]="edVendedores()" optionValue="code" optionLabel="etiqueta" [ngModel]="edVendedor()"
                  (ngModelChange)="edVendedor.set($event)" [filter]="true" filterBy="etiqueta" [showClear]="true" placeholder="Sin vendedor" appendTo="body" [fluid]="true" />
              </div>
              <div class="ed-grupo">
                <label class="ed-lbl" for="edVig">Vigencia hasta</label>
                <p-datepicker inputId="edVig" [(ngModel)]="edVigencia" [minDate]="hoy" dateFormat="dd/mm/yy" [showIcon]="true" appendTo="body" [fluid]="true" />
              </div>
            </div>

            <div class="ed-grupo">
              <label class="ed-lbl" for="edOrigen">Origen</label>
              <p-select inputId="edOrigen" [options]="origenes" optionValue="value" optionLabel="label" [(ngModel)]="edOrigen" appendTo="body" [fluid]="true" />
            </div>

            <div class="ed-fila ed-fila-3">
              <div class="ed-grupo">
                <label class="ed-lbl" for="edCNom">Contacto</label>
                <input pInputText id="edCNom" [(ngModel)]="edContactoNombre" autocomplete="off" />
              </div>
              <div class="ed-grupo">
                <label class="ed-lbl" for="edCTel">Teléfono</label>
                <input pInputText id="edCTel" [(ngModel)]="edContactoTel" inputmode="tel" autocomplete="off" />
              </div>
              <div class="ed-grupo">
                <label class="ed-lbl" for="edCMail">Correo</label>
                <input pInputText id="edCMail" [(ngModel)]="edContactoMail" inputmode="email" autocomplete="off" />
              </div>
            </div>

            <div class="ed-grupo">
              <label class="ed-lbl" for="edLista">Mensaje original o lista del cliente</label>
              <textarea pTextarea id="edLista" rows="3" [(ngModel)]="edLista"></textarea>
            </div>

            <div class="ed-pie">
              <span class="t-sub">Atajos: <kbd>Ctrl</kbd>+<kbd>Enter</kbd> guarda · <kbd>Esc</kbd> cierra sin guardar</span>
              <p-button label="Cancelar" severity="secondary" [text]="true" (onClick)="edAbierta.set(false)" [disabled]="edGuardando()" />
              <p-button label="Guardar cambios" icon="pi pi-check" (onClick)="guardarEdicion()" [loading]="edGuardando()" />
            </div>
          </div>
        </p-dialog>

        <!-- [COT.52] Cerrar sin pedido. El motivo decide si cuenta como venta perdida (rechazada: el
             cliente no compró) o como baja nuestra (cancelada: prueba u otro). -->
        <p-dialog header="Cerrar sin pedido" [visible]="cierreAbierto()" (visibleChange)="cierreAbierto.set($event)"
          [modal]="true" [draggable]="false" [style]="{ width: 'min(30rem, 96vw)' }" appendTo="body">
          <div class="ed-form">
            <p class="t-sub">{{ q.code }} · ya no se podrá editar ni mandar a Kepler.</p>
            <div class="cierre-motivos" role="radiogroup" aria-label="¿Por qué no hubo pedido?">
              <span class="ed-lbl">¿Por qué no hubo pedido?</span>
              @for (m of MOTIVOS_CIERRE; track m.codigo) {
                <label class="cierre-m" [class.is-sel]="cierreMotivo() === m.codigo" [attr.for]="'cierre-' + m.codigo">
                  <p-radiobutton name="motivoCierre" [value]="m.codigo" [ngModel]="cierreMotivo()"
                    (ngModelChange)="cierreMotivo.set($event)" [inputId]="'cierre-' + m.codigo" />
                  <span>{{ m.etiqueta }}</span>
                </label>
              }
            </div>
            <div class="ed-grupo">
              <label class="ed-lbl" for="cierreNota">Detalle {{ cierreMotivo() === 'otro' ? '(obligatorio)' : '(opcional)' }}</label>
              <textarea pTextarea id="cierreNota" rows="2" [maxlength]="LARGO_NOTA_CIERRE" [ngModel]="cierreNota()"
                (ngModelChange)="cierreNota.set($event)" placeholder="Ej.: le dieron la caja $5 más barata"></textarea>
            </div>
            <div class="ed-pie">
              <p-button label="Volver" severity="secondary" [text]="true" (onClick)="cierreAbierto.set(false)" [disabled]="cerrando()" />
              <p-button label="Cerrar cotización" icon="pi pi-check" (onClick)="cerrarSinPedido(q)" [loading]="cerrando()"
                [disabled]="!puedeCerrar()" />
            </div>
          </div>
        </p-dialog>

        @if (q.status !== 'draft') {
          <div class="aviso" role="note">
            <i class="pi pi-lock" aria-hidden="true"></i>
            <span>
              Esta cotizacion esta <strong>{{ estadoLabel(q.status).toLowerCase() }}</strong>, asi que
              sus renglones ya no se tocan. Una cotizacion enviada que cambia es otra version, no la misma.
            </span>
          </div>
        } @else if (!editable()) {
          <!-- COT.19: borrador, pero de una sucursal en la que este usuario no puede escribir. -->
          <div class="aviso" role="note">
            <i class="pi pi-lock" aria-hidden="true"></i>
            <span>
              Puedes ver esta cotización, pero es de <strong>{{ nombreSucursal(q.source_branch) }}</strong> y tu
              alcance no incluye editar ahí.
            </span>
          </div>
        }

        <!-- ── MÓDULO: Captura manual ─────────────────────────────────────────────── -->
        @if (editable()) {
          <div class="card captura-card">
            <div class="captura-body">
              <!-- COT.18: el título comparte fila con el buscador (antes: encabezado + subtítulo +
                   etiqueta = 3 renglones antes de poder escribir). -->
              <!-- [E.29] Como el alta: la lista se abre al teclear, se cierra con Esc o al salir. -->
              <div class="search-step" (focusout)="alSalirDelBuscador($event)">
                <label class="captura-lbl" for="prodSearchInput">
                  <i class="pi pi-plus-circle" aria-hidden="true"></i> Agregar artículo
                </label>
                <div class="search-input-wrap">
                  <i class="pi pi-search search-ico" aria-hidden="true"></i>
                  <input
                    id="prodSearchInput"
                    #buscadorArticulo
                    type="search"
                    class="input search-prod-input"
                    [(ngModel)]="termino"
                    (ngModelChange)="onTermino($event)"
                    (focus)="onFoco()"
                    (keydown.escape)="catalogoAbierto.set(false)"
                    (keydown.arrowdown)="$event.preventDefault(); moverResaltado(1)"
                    (keydown.arrowup)="$event.preventDefault(); moverResaltado(-1)"
                    (keydown.enter)="$event.preventDefault(); elegirResaltado()"
                    [placeholder]="tactil ? 'Código de barras, SKU o nombre' : 'Escribe código SKU, código de barras o nombre del producto · ↑↓ y Enter eligen'"
                    enterkeyhint="search"
                    autocomplete="off"
                    autocorrect="off"
                    spellcheck="false"
                    [disabled]="guardando()"
                  />
                  @if (buscando()) {
                    <i class="pi pi-spin pi-spinner search-spinner" aria-hidden="true"></i>
                  }
                </div>

                <!-- Desplegable ordenado por orden alfabético del nombre del producto -->
                @if (catalogoAbierto() && resultados().length > 0) {
                  <ul class="cat-dropdown" role="listbox" aria-label="Productos de la sucursal en orden alfabético">
                    @for (p of resultados(); track p.sku; let i = $index) {
                      <li>
                        <button
                          type="button"
                          class="cat-row"
                          role="option"
                          [attr.aria-selected]="i === resaltado()"
                          [class.cat-row-active]="i === resaltado()"
                          (mouseenter)="resaltado.set(i)"
                          (click)="elegir(p)"
                        >
                          <div class="cat-col-nom">
                            <strong class="cat-nom">{{ p.name || p.sku }}</strong>
                            @if (p.content) { <span class="cat-cont">({{ p.content }})</span> }
                          </div>
                          <div class="cat-col-meta">
                            <span class="cat-sku">{{ p.sku }}</span>
                            @if (p.barcode) { <span class="cat-bc">EAN: {{ p.barcode }}</span> }
                            <span class="cat-un">{{ baseLegible(p) }}</span>
                            <!-- [COT.29] La existencia desde la búsqueda, en la unidad base de Kepler. -->
                            <span class="cat-exist" [class.cat-exist-sin]="existenciaDe(p.sku) === 0">{{ textoExistencia(p) }}</span>
                          </div>
                          <div class="cat-col-precio">
                            <span class="cat-precio-val">{{ dinero(p.piece_price) }}</span>
                            <!-- [COT.27] $0.01 = regalo de promoción de Kepler; la condición está en el nombre. -->
                            <span class="cat-precio-lbl">{{ p.precio_simbolico ? 'regalo de promoción' : 'base' }}</span>
                          </div>
                        </button>
                      </li>
                    }
                  </ul>
                } @else if (catalogoAbierto() && termino.trim().length > 0 && !buscando()) {
                  <p class="search-hint">
                    Ningún producto de {{ nombreSucursal(cot()?.source_branch ?? null) }} coincide con <strong>«{{ termino }}»</strong>.
                    <!-- [BU.6.1] La corrección viene del vocabulario de la sucursal y sólo si con ella hay artículos. -->
                    @if (sugerencia(); as s) {
                      ¿Quisiste decir <button type="button" class="link-sugerencia" (click)="usarSugerencia(s)">{{ s }}</button>?
                    } @else {
                      Puedes guardarlo como no casado para registrar la demanda rechazada.
                    }
                  </p>
                }
              </div>

              <!-- Producto seleccionado ("descargado") -->
              @if (elegido(); as e) {
                <div class="descargado-box">
                  <div class="descargado-header">
                    <div class="descargado-tag">
                      <i class="pi pi-check-circle" aria-hidden="true"></i>
                      <span>Artículo seleccionado</span>
                    </div>
                    <button type="button" class="btn-change-prod" (click)="limpiarEleccion()" [disabled]="guardando()">
                      <i class="pi pi-pencil" aria-hidden="true"></i> Cambiar artículo
                    </button>
                  </div>

                  <div class="descargado-info">
                    <strong class="descargado-name">{{ e.name || e.sku }}</strong>
                    <div class="descargado-pills">
                      <span class="pill-meta">SKU: <b>{{ e.sku }}</b></span>
                      @if (e.barcode) { <span class="pill-meta">EAN: {{ e.barcode }}</span> }
                      @if (e.content) { <span class="pill-meta">Contenido: {{ e.content }}</span> }
                      <span class="pill-meta">Unidad base: <b>{{ e.sold_by_kg ? 'Kilogramo' : (gramosDeBase(e) ? baseLegible(e) : (e.unit_base || 'Pieza')) }}</b></span>
                    </div>
                  </div>

                  <!-- Unidades de MENOR a MAYOR (izq → der), sólo las que el ERP declara, con el
                       nombre real de la base (Paquete, Kilo, Pieza…) — mismo criterio que el alta. -->
                  <div class="pregunta-seccion">
                    @if (opcionesUnidad(e).length > 1) {
                      <span class="pregunta-lbl">¿En qué unidad lo pide?</span>
                    } @else {
                      <span class="pregunta-lbl">Unidad de venta</span>
                    }
                    <div class="unit-toggle-group" role="group" aria-label="Unidad de venta del artículo">
                      @for (o of opcionesUnidad(e); track o.rung) {
                        <button
                          type="button"
                          class="unit-toggle-btn"
                          [class.unit-toggle-active]="rung() === o.rung"
                          [attr.aria-pressed]="rung() === o.rung"
                          (click)="setRung(o.rung)"
                          [disabled]="guardando()"
                        >
                          <!-- [COT.56] La elegida lleva palomita: no depende sólo del color del borde. -->
                          <i class="pi {{ rung() === o.rung ? 'pi-check-circle' : o.icono }}" aria-hidden="true"></i>
                          <span class="unit-title">{{ o.titulo }}</span>
                          <span class="unit-sub">{{ o.detalle }}</span>
                          @if (o.rung === rung() && previa()?.volume_tier; as vt) {
                            <span class="unit-badge-mayoreo">
                              Mayoreo: {{ dinero(vt.price) }} (desde {{ vt.min_qty }})
                            </span>
                          }
                        </button>
                      }
                    </div>
                    <!-- [COT.58] Sin el botón Pieza, se dice por qué: no es que el producto no la tenga. -->
                    @if (piezaEnPiso(e)) {
                      <span class="unit-nota"><i class="pi pi-info-circle" aria-hidden="true"></i> {{ notaPiezaEnPiso }}</span>
                    }
                  </div>

                  <!-- CONTROL TÁCTIL DE CANTIDAD (MOBILE 16:9 - Sin teclado en pantalla) -->
                  <div class="touch-qty-seccion">
                    <span class="pregunta-lbl">Cantidad de {{ labelUnidadActiva() }}s:</span>

                    <div class="touch-stepper">
                      <button
                        type="button"
                        class="btn-touch-step btn-minus"
                        (click)="ajustarCantidad(-1)"
                        [disabled]="cantidad <= 1 || guardando()"
                        aria-label="Restar una unidad"
                      >
                        <i class="pi pi-minus" aria-hidden="true"></i>
                      </button>

                      <div class="touch-qty-readout">
                        <!-- [COT.33] La cantidad se TECLEA: con sólo −/+ y presets, 37 costaba 8 pulsaciones. -->
                        <input
                          #cantidadInput
                          type="text"
                          class="qty-num qty-num-input"
                          [value]="cantidad"
                          (input)="onCantidadTecleada($any($event.target).value)"
                          (keydown.enter)="$event.preventDefault(); agregarConEnter()"
                          (keydown.escape)="$event.preventDefault(); limpiarEleccion()"
                          (focus)="$any($event.target).select()"
                          [attr.inputmode]="admiteFraccionElegido() ? 'decimal' : 'numeric'"
                          [disabled]="guardando()"
                          [attr.aria-label]="'Cantidad en ' + labelUnidadActiva()"
                        />
                        <span class="qty-lbl">{{ labelUnidadActiva() }}{{ cantidad > 1 ? (rung() === 'box' ? 's' : (rung() === 'base' && e.sold_by_kg ? '' : 's')) : '' }}</span>
                      </div>

                      <button
                        type="button"
                        class="btn-touch-step btn-plus"
                        (click)="ajustarCantidad(1)"
                        [disabled]="guardando()"
                        aria-label="Sumar una unidad"
                      >
                        <i class="pi pi-plus" aria-hidden="true"></i>
                      </button>
                    </div>

                    <!-- Presets táctiles para no desplegar teclado en pantalla -->
                    <div class="touch-presets" role="group" aria-label="Incrementos rápidos de cantidad">
                      <button type="button" class="preset-btn" (click)="setCantidad(1)" [class.preset-active]="cantidad === 1" [disabled]="guardando()">1</button>
                      <button type="button" class="preset-btn" (click)="ajustarCantidad(5)" [disabled]="guardando()">+5</button>
                      <button type="button" class="preset-btn" (click)="ajustarCantidad(10)" [disabled]="guardando()">+10</button>
                      <button type="button" class="preset-btn" (click)="ajustarCantidad(25)" [disabled]="guardando()">+25</button>
                      <button type="button" class="preset-btn" (click)="ajustarCantidad(50)" [disabled]="guardando()">+50</button>
                      <button type="button" class="preset-btn" (click)="ajustarCantidad(100)" [disabled]="guardando()">+100</button>
                    </div>
                  </div>

                  <!-- PREVIA DEL PRECIO Y DESCUENTOS POR VOLUMEN -->
                  @if (cotizando()) {
                    <div class="previa-loading">
                      <i class="pi pi-spin pi-spinner" aria-hidden="true"></i> Consultando precio y escaleras de volumen en ERP...
                    </div>
                  } @else if (previa(); as p) {
                    <div class="previa-card" [class.previa-card-bad]="p.unit_price === null">
                      <div class="previa-top">
                        <div class="previa-unit-box">
                          <span class="previa-label">Precio unitario calculado</span>
                          @if (p.unit_price !== null) {
                            <div class="previa-price-row">
                              <span class="previa-amount">{{ p.unit_price | currency:'MXN':'symbol-narrow':'1.2-4' }}</span>
                              <span class="previa-unit-sub">/ {{ p.unit_label || labelUnidadActiva() }}</span>
                              @if (p.unit_factor && p.unit_factor > 1) {
                                <span class="previa-menor-sub">({{ p.unit_factor }} {{ abrevBase(elegido()) }} {{ (p.unit_price / p.unit_factor) | currency:'MXN':'symbol-narrow':'1.2-2' }})</span>
                              }
                            </div>
                          } @else {
                            <span class="previa-none">Sin precio en esta sucursal</span>
                          }
                        </div>

                        <div class="previa-total-box">
                          <span class="previa-label">Importe del renglón</span>
                          @if (p.line_total !== null) {
                            <span class="previa-total-amount">{{ p.line_total | currency:'MXN':'symbol-narrow':'1.2-2' }}</span>
                          } @else {
                            <span class="previa-none">—</span>
                          }
                        </div>

                        <div class="previa-action-box">
                          <button
                            pButton
                            class="btn-agregar-inline"
                            [disabled]="!puedeAgregar() || guardando()"
                            (click)="agregar()"
                          >
                            <span class="p-button-icon p-button-icon-left pi pi-plus-circle" aria-hidden="true"></span>
                            <span class="p-button-label">Agregar a la cotización</span>
                          </button>
                        </div>
                      </div>

                      <!-- AVISO DESTACADO DE ESCALÓN DE VOLUMEN (ERP kdpv_prod_util) -->
                      @if (p.volume_tier; as vt) {
                        @if (cantidad < vt.min_qty) {
                          <div class="banner-oportunidad-volumen">
                            <div class="b-vol-left">
                              <i class="pi pi-sparkles b-vol-icon" aria-hidden="true"></i>
                              <div class="b-vol-text">
                                <strong class="b-vol-title">¡Descuento por volumen disponible en {{ labelUnidadActiva() }}!</strong>
                                <span class="b-vol-desc">
                                  A partir de <b>{{ vt.min_qty }} {{ labelUnidadActiva() }}s</b> el precio baja de
                                  <span class="strikethrough">{{ dinero(p.list_price) }}</span> a <b>{{ dinero(vt.price) }}</b>
                                  (Ahorro de <b>{{ dinero((p.list_price || 0) - vt.price) }}</b> por {{ labelUnidadActiva() }}).
                                </span>
                              </div>
                            </div>
                            <button
                              type="button"
                              class="btn-aplicar-volumen"
                              (click)="setCantidad(vt.min_qty)"
                              [disabled]="guardando()"
                            >
                              <i class="pi pi-check" aria-hidden="true"></i>
                              Aplicar {{ vt.min_qty }} {{ labelUnidadActiva() }}s con mayoreo
                            </button>
                          </div>
                        } @else {
                          <div class="banner-volumen-exito">
                            <div class="b-vol-left">
                              <i class="pi pi-check-circle b-vol-icon-ok" aria-hidden="true"></i>
                              <div class="b-vol-text">
                                <strong class="b-vol-title">✅ PRECIO DE MAYOREO POR VOLUMEN APLICADO</strong>
                                <span class="b-vol-desc">
                                  Precio lista: <span class="strikethrough">{{ dinero(p.list_price) }}</span> →
                                  Con descuento por volumen: <b>{{ dinero(p.unit_price) }}</b> / {{ p.unit_label || labelUnidadActiva() }}
                                  @if (p.unit_factor && p.unit_factor > 1) {
                                    ({{ p.unit_factor }} {{ abrevBase(elegido()) }} {{ (p.unit_price! / p.unit_factor) | currency:'MXN':'symbol-narrow':'1.2-2' }})
                                  }
                                  · Ahorro total: <b>{{ dinero(((p.list_price || 0) - (p.unit_price || 0)) * cantidad) }}</b>
                                </span>
                              </div>
                            </div>
                          </div>
                        }
                      } @else if (esDescuentoVolumen()) {
                        <div class="banner-volumen">
                          <i class="pi pi-bolt" aria-hidden="true"></i>
                          <span><strong>Descuento por volumen activo</strong> para {{ cantidad }} {{ labelUnidadActiva() }}s</span>
                        </div>
                      }

                      @for (s of p.applied; track s.step) {
                        <div class="p-step-row">
                          <span class="step-tag">{{ s.step }}</span>
                          <span class="step-detail">{{ s.detail }}</span>
                          @if (s.before !== null && s.after !== null && s.before !== s.after) {
                            <span class="step-delta">{{ s.before | currency:'MXN':'symbol-narrow':'1.2-2' }} → {{ s.after | currency:'MXN':'symbol-narrow':'1.2-2' }}</span>
                          }
                        </div>
                      }

                      @if (p.free_goods) {
                        <div class="banner-regalo">
                          <i class="pi pi-gift" aria-hidden="true"></i>
                          <span>Regalo del ERP: <strong>{{ p.free_goods.quantity }} de {{ p.free_goods.sku }}</strong></span>
                        </div>
                      }

                      @for (na of p.not_applied; track na.mechanism) {
                        @if (na.mechanism !== 'volumen' || !p.volume_tier) {
                          <div class="p-step-row p-step-hint">
                            <span class="step-tag step-tag-hint">Escalón</span>
                            <span class="step-detail">{{ na.reason }}</span>
                          </div>
                        }
                      }

                      @if (p.unpriced_reason) {
                        <p class="p-why-bad">{{ p.unpriced_reason }}</p>
                      }
                    </div>
                  }
                </div>
              } @else {
                <!-- Botón secundario para guardar sin casar si buscó y no encontró -->
                @if (termino.trim().length > 0) {
                  <div class="sin-casar-box">
                    <button
                      pButton
                      severity="secondary"
                      [outlined]="true"
                      [disabled]="guardando()"
                      (click)="agregarSinCasar()"
                    >
                      <span class="p-button-label">Guardar "{{ termino }}" como no casado (demanda)</span>
                    </button>
                    <span class="sin-casar-hint">
                      Si el cliente lo pidió y no existe en catálogo, queda registrado como demanda rechazada.
                    </span>
                  </div>
                }
              }
              <!-- [COT.46] Lo que acaba de entrar, donde está la vista (el renglón cae al final de la lista). -->
              <app-ultimo-agregado [info]="ultimoAgregado()" (ver)="verRenglon($event)" />
              <!-- [COT.33] Agregar sin mouse; los atajos se escriben, no se adivinan. -->
              <p class="atajos">
                Teclado: <kbd>/</kbd> buscar artículo · <kbd>↑</kbd><kbd>↓</kbd> y <kbd>Enter</kbd> eligen ·
                <kbd>Alt</kbd>+<kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> unidad · <kbd>Enter</kbd> agrega · <kbd>Esc</kbd> cambia de artículo ·
                en los renglones <kbd>↑</kbd><kbd>↓</kbd> cambian de renglón y <kbd>Tab</kbd> llega a quitar
              </p>
            </div>
          </div>
        }

        <!-- ── Los renglones agregados ─────────────────────────────────────────────────── -->
        <!-- [UIM.2] Apilado por campos: las 9 columnas son campos de UN renglon. -->
        <div class="card table-card dt-scope">
          <div class="card-head">
            <h2>Renglones</h2>
            <app-context-help topic="cotizacion-descuentos" />
            <span class="badge-count">{{ q.lines.length }}</span>
            @if (revision()?.stock_as_of; as al) {
              <app-freshness-pill measures="data" [since]="al" label="Existencia"></app-freshness-pill>
            }
          </div>
          @if (!q.lines.length) {
            <div class="empty">
              <p class="empty-title">Esta cotización todavía no tiene renglones.</p>
              <p class="empty-hint">Busca artículos arriba, en "Agregar artículo", y agrégalos uno a uno.</p>
            </div>
          } @else {
            <!-- [E.29] La misma tabla que la bandeja del alta: se ve igual antes y después de crear. -->
            <app-quote-lines-table
              [renglones]="renglonesVista()"
              [bloqueado]="guardando()"
              [clientePct]="num(q.terms_discount_pct) || null"
              [titulo]="'Renglones de la cotización ' + q.code"
              [ordenInicial]="editable() ? 'reciente' : 'captura'"
              [marcado]="ultimoAgregado()?.id ?? null"
              [destello]="destelloRenglon()"
              (cantidad)="onCantidadTabla($event)"
              (quitar)="onQuitarTabla($event)"
            />
          }
        </div>
        </div>

        <!-- ── Riel fijo: totales del SERVIDOR, entregables y asistente IA ──────────────────── -->
        <aside class="rail" aria-label="Resumen de la cotización">
          <div class="card rail-card">
            <div class="rail-totales">
              @if (impuestos(); as t) {
                <div class="tot-row"><span>Subtotal sin impuestos ({{ q.lines.length }} renglones)</span><b>{{ t.subtotal | currency:'MXN':'symbol-narrow':'1.2-2' }}</b></div>
                <div class="tot-row"><span>IVA</span><b>{{ t.iva | currency:'MXN':'symbol-narrow':'1.2-2' }}</b></div>
                <div class="tot-row"><span>IEPS</span><b>{{ t.ieps | currency:'MXN':'symbol-narrow':'1.2-2' }}</b></div>
              }
              <div class="tot-row tot-final"><span>Total</span><b>{{ num(q.total) | currency:'MXN':'symbol-narrow':'1.2-2' }}</b></div>
              @if (num(q.terms_discount_pct)) {
                <p class="tot-nota">
                  Incluye el {{ num(q.terms_discount_pct) }}% del cliente, calculado sobre la suma y repartido
                  en el importe de cada renglón; el precio unitario es el de Kepler, antes del %.
                </p>
              }
              @if (impuestos()?.impuesto_asumido) {
                <p class="tot-nota">
                  Impuesto estimado en {{ impuestos()?.impuesto_asumido }} renglón(es): IVA 16 % asumido,
                  porque se cotizaron antes de que se guardara la tasa de cada producto.
                </p>
              }
            </div>
            <!-- [E.27] De dónde sale el descuento, mecanismo por mecanismo. Cierra exacto contra el importe.
                 [E.28] Sin «unidad mayor»: Kepler cobra la presentación capturada, no prorratea solo. -->
            @if (desglose(); as d) {
              <div class="rail-totales rail-desglose" aria-label="Desglose del descuento">
                <div class="tot-row"><span><b>Desglose del descuento</b></span></div>
                <div class="tot-row"><span>Precio de lista</span><b>{{ d.lista | currency:'MXN':'symbol-narrow':'1.2-2' }}</b></div>
                @if (d.volumen > 0) {
                  <div class="tot-row"><span>Por volumen</span><b>− {{ d.volumen | currency:'MXN':'symbol-narrow':'1.2-2' }}</b></div>
                } @else if (d.volumen < 0) {
                  <div class="tot-row"><span>Tramo de volumen más caro que la lista</span><b>+ {{ -d.volumen | currency:'MXN':'symbol-narrow':'1.2-2' }}</b></div>
                }
                @if (d.promocion) {
                  <div class="tot-row"><span>Por promoción</span><b>− {{ d.promocion | currency:'MXN':'symbol-narrow':'1.2-2' }}</b></div>
                }
                @if (d.sin_desglose) {
                  <div class="tot-row"><span>Sin desglose ({{ d.renglones_sin_desglose }} renglón(es))</span><b>− {{ d.sin_desglose | currency:'MXN':'symbol-narrow':'1.2-2' }}</b></div>
                }
                @if (d.redondeo) {
                  <div class="tot-row"><span>Redondeo a centavos</span><b>{{ d.redondeo | currency:'MXN':'symbol-narrow':'1.2-2' }}</b></div>
                }
                <div class="tot-row"><span>Importe de los artículos</span><b>{{ d.importe | currency:'MXN':'symbol-narrow':'1.2-2' }}</b></div>
                @if (impuestos(); as t) {
                  @if (t.descuento) {
                    <div class="tot-row"><span>Descuento del cliente ({{ t.descuento_pct }}%)</span><b>− {{ t.descuento | currency:'MXN':'symbol-narrow':'1.2-2' }}</b></div>
                  }
                }
                @if (d.renglones_sin_desglose) {
                  <p class="tot-nota">Los renglones sin desglose cambiaron de precio en Kepler desde que se cotizaron: re-cotiza para ver de dónde sale cada descuento.</p>
                }
              </div>
            }
            <!-- [COT.7] Aceptar = armar el Pedido Telemarketing en Kepler. Con el pedido escrito, en
                 este mismo lugar queda su folio: la liga cotización → pedido se ve donde se decidió. -->
            @if (q.kepler_folio) {
              <div class="rail-kepler kepler-ok" role="status">
                <i class="pi pi-check-circle" aria-hidden="true"></i>
                <span>Pedido en Kepler <b class="mono">{{ documentoPedido() ?? q.kepler_folio }}</b> · {{ nombreSucursal(q.kepler_sucursal ?? q.source_branch) }}</span>
              </div>
              @if (direccionElegida(); as d) {
                <p class="tot-nota dir-fija">Entrega en {{ etiquetaDireccion(d) }}</p>
              }
              @if (q.order_notes) {
                <p class="tot-nota dir-fija">Observaciones: {{ q.order_notes }}</p>
              }
              <!-- [GP.9.1] Lo que pasó después: surtido, checado, embarque y factura, sin llamarle al almacén. -->
              <app-quote-tracking [quoteId]="q.id" (leido)="onSeguimiento($event)" />
            } @else if (aceptable()) {
              <div class="rail-kepler">
                <!-- [COT.26] A dónde va el pedido decide la ruta que lo entrega (Dir. envío en Kepler).
                     Con una sola dirección no se pregunta; con varias, no se acepta sin elegir. -->
                @if (direcciones(); as dd) {
                  @if (dd.direcciones.length > 1) {
                    <label class="dir-lbl" for="dirEntrega">Entregar en <span class="t-sub">({{ dd.direcciones.length }} direcciones en Kepler)</span></label>
                    <p-select
                      inputId="dirEntrega"
                      class="dir-select"
                      [options]="opcionesDireccion()"
                      optionValue="key"
                      optionLabel="etiqueta"
                      [ngModel]="dd.elegida"
                      (ngModelChange)="elegirDireccion($event)"
                      placeholder="Elige a dónde se entrega…"
                      [invalid]="!dd.elegida"
                      [disabled]="guardandoDireccion() || enviandoKepler()"
                      appendTo="body"
                    >
                      <ng-template #selectedItem let-o>{{ etiquetaDireccion(o) }}</ng-template>
                      <ng-template #item let-o>
                        <span class="dir-opt">
                          <b>{{ o.ciudad || 'Sin ciudad' }}</b> · {{ o.calle || 'sin calle' }}
                          @if (o.ruta) { <span class="t-sub">ruta {{ o.ruta }}</span> }
                        </span>
                      </ng-template>
                    </p-select>
                  } @else if (dd.direcciones.length === 1) {
                    <p class="tot-nota dir-fija">Entrega en {{ etiquetaDireccion(dd.direcciones[0]) }}</p>
                  } @else {
                    <!-- Sin direcciones en kdudent Kepler pone Dir. envío 0 (el domicilio del cliente). -->
                    <p class="tot-nota dir-fija">Sin dirección de entrega en Kepler: se entrega en el domicilio del cliente.</p>
                  }
                }
                <!-- [COT.28] Lo que el almacén y la ruta tienen que saber; va a «Comentarios» del pedido
                     (renglones 2 y 3 de Kepler, 60 + 60). Se guarda al salir del campo. -->
                <label class="dir-lbl" for="obsPedido">Observaciones del pedido <span class="t-sub">(van a Comentarios en Kepler)</span></label>
                <textarea
                  pTextarea
                  id="obsPedido"
                  class="obs-txt"
                  rows="2"
                  [maxlength]="LARGO_OBS"
                  [ngModel]="obsTexto()"
                  (ngModelChange)="obsTexto.set($event)"
                  (blur)="guardarObservaciones()"
                  [disabled]="enviandoKepler()"
                  placeholder="Ej.: cobrar al entregar · entregar antes de las 10"
                ></textarea>
                <span class="t-sub obs-cont" aria-live="polite">
                  {{ obsTexto().length }}/{{ LARGO_OBS }}@if (guardandoObs()) { · guardando… } @else if (obsSucio()) { · sin guardar }
                </span>
                <button pButton type="button" class="btn-kepler" [disabled]="enviandoKepler() || faltaDireccion()" (click)="pedirEnviarKepler(q)">
                  <span class="p-button-icon p-button-icon-left pi" [class.pi-send]="!enviandoKepler()"
                        [class.pi-spinner]="enviandoKepler()" [class.pi-spin]="enviandoKepler()" aria-hidden="true"></span>
                  <span class="p-button-label">{{ enviandoKepler() ? 'Armando el pedido…' : 'Aceptar y armar pedido en Kepler' }}</span>
                </button>
                @if (keplerRechazo(); as k) {
                  <div class="aviso aviso-bad kepler-rechazo" role="alert">
                    <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
                    <div>
                      <b>{{ k.mensaje }}</b>
                      @if (k.motivos.length) {
                        <ul>@for (m of k.motivos; track m) { <li>{{ m }}</li> }</ul>
                      }
                    </div>
                  </div>
                } @else if (q.kepler_error) {
                  <p class="tot-nota">Último intento no salió: {{ q.kepler_error }}</p>
                }
              </div>
            }
            <div class="rail-actions">
              <div class="rail-export">
                <button
                  pButton
                  severity="success"
                  [outlined]="true"
                  type="button"
                  class="btn-export-xlsx"
                  [disabled]="!q.lines.length || exportando()"
                  (click)="descargarXlsx()"
                  title="Descargar entregable en Excel (.xlsx)"
                >
                  <span class="p-button-icon p-button-icon-left pi pi-file-excel" aria-hidden="true"></span>
                  <span class="p-button-label">Excel</span>
                </button>
                <button
                  pButton
                  severity="danger"
                  [outlined]="true"
                  type="button"
                  class="btn-export-pdf"
                  [disabled]="!q.lines.length || exportando()"
                  (click)="descargarPdf()"
                  title="Descargar entregable formal en PDF"
                >
                  <span class="p-button-icon p-button-icon-left pi pi-file-pdf" aria-hidden="true"></span>
                  <span class="p-button-label">PDF</span>
                </button>
              </div>
            </div>
            @if (q.customer_request) {
              <details class="cruda">
                <summary>La lista del cliente, como llegó</summary>
                <pre>{{ q.customer_request }}</pre>
              </details>
            }
          </div>

          <div class="ia-placeholder" role="note">
            <h3><i class="pi pi-sparkles" aria-hidden="true"></i> Asistente de ventas IA</h3>
            <p>Aquí aparecerán sugerencias para esta cotización: productos que el cliente suele llevar, oportunidades de volumen y qué le falta a su canasta.</p>
            <span class="ia-tag">Próximamente</span>
          </div>
        </aside>
        </div>
      }
    </section>
  `,
  styles: [
    `
      /* COT.18: mismo esqueleto que el alta (COT.16) — pantalla apaisada, zona de trabajo + riel
         fijo a la derecha, cada línea vertical cuenta. Bajo 1100px el riel baja debajo. */
      .section { padding: 0.6rem 1rem 1rem; max-width: 1600px; margin: 0 auto; }
      .page-head { display: flex; align-items: center; gap: 0.6rem; margin-bottom: 0.5rem; flex-wrap: wrap; }
      .page-head h1 { font-size: 1.05rem; font-weight: 700; margin: 0; font-family: var(--font-mono, monospace); }
      .head-cliente { font-size: var(--fs-body); font-weight: 600; color: var(--text-main); }
      .crumb-sep { color: var(--text-faint); }
      .back { display: inline-flex; gap: 0.3rem; align-items: center; font-size: var(--fs-xs); color: var(--text-muted); text-decoration: none; }
      .back:hover { color: var(--text-main); }
      .back:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; border-radius: 4px; }

      .layout { display: grid; grid-template-columns: minmax(0, 1fr) 340px; gap: 0.75rem; align-items: start; }
      .work { display: flex; flex-direction: column; gap: 0.6rem; min-width: 0; }
      .rail { position: sticky; top: 0.6rem; display: flex; flex-direction: column; gap: 0.6rem; }
      @media (max-width: 68.75rem) {
        .layout { grid-template-columns: 1fr; }
        .rail { position: static; }
      }
      .card { background: var(--card-bg); border: 1px solid var(--border-color); border-radius: 8px; box-shadow: 0 1px 3px rgba(0,0,0,0.03); }
      .card-head {
        display: flex; align-items: center; gap: 0.6rem; padding: 0.4rem 0.65rem; min-height: 38px;
        border-bottom: 1px solid var(--border-color); background: var(--surface-ground, #fafafa);
      }
      .card-head h2 { font-size: var(--fs-body); font-weight: 700; margin: 0; }
      .badge-count { font-size: var(--fs-xs); background: var(--surface-ground); padding: 2px 6px; border-radius: 9999px; font-weight: 600; color: var(--text-muted); }

      /* Excel/PDF son p-button severity success/danger: el tema de PrimeNG los colorea en claro y oscuro. */
      .btn-export-xlsx, .btn-export-pdf { font-weight: 600; justify-content: center; }

      /* Riel: totales (del servidor), entregables, lista del cliente y asistente IA */
      .rail-card { display: flex; flex-direction: column; }
      .rail-totales { padding: 0.65rem 0.75rem 0.5rem; display: flex; flex-direction: column; gap: 0.15rem; }
      .tot-row { display: flex; justify-content: space-between; gap: 1rem; font-size: var(--fs-sm); color: var(--text-muted); }
      .tot-row b { color: var(--text-main); font-variant-numeric: tabular-nums; text-align: right; }
      .tot-final { font-size: var(--fs-body); font-weight: 700; color: var(--text-main); border-top: 1px solid var(--border-color); padding-top: 0.35rem; margin-top: 0.2rem; align-items: baseline; }
      .tot-final b { font-weight: 800; font-size: 1.3rem; color: var(--action); }
      .tot-nota { margin: 0.35rem 0 0; font-size: 0.7rem; color: var(--text-muted); }
      .rail-actions { padding: 0.5rem 0.75rem 0.65rem; border-top: 1px solid var(--border-color); }
      .rail-export { display: grid; grid-template-columns: 1fr 1fr; gap: 0.4rem; }
      /* [COT.7] La acción primaria de la pantalla: una sola, ancho completo, sobre los entregables. */
      .rail-kepler { padding: 0.6rem 0.75rem; border-top: 1px solid var(--border-color); display: flex; flex-direction: column; gap: 0.45rem; }
      .btn-kepler { width: 100%; justify-content: center; font-weight: 700; }
      .kepler-ok { flex-direction: row; align-items: center; gap: 0.45rem; font-size: var(--fs-sm); color: var(--text-main); }
      .kepler-ok i { color: var(--ok-fg); }
      .kepler-rechazo { margin: 0; font-size: var(--fs-xs); }
      .dir-lbl { font-size: var(--fs-xs); font-weight: 600; color: var(--text-main); }
      .dir-select { width: 100%; }
      .dir-opt { display: flex; gap: 0.35rem; align-items: baseline; flex-wrap: wrap; }
      .dir-fija { margin: 0; }
      .obs-txt { width: 100%; resize: vertical; font-size: var(--fs-sm); }
      .obs-cont { align-self: flex-end; font-size: var(--fs-xs); }
      .kepler-rechazo ul { margin: 0.25rem 0 0; padding-left: 1.1rem; }
      .ia-placeholder {
        border: 1px dashed var(--ember-border, rgba(240, 90, 40, 0.3)); border-radius: 8px; padding: 0.7rem 0.75rem;
        background: var(--ember-soft, rgba(248, 180, 0, 0.12));
      }
      .ia-placeholder h3 { margin: 0 0 0.25rem; font-size: var(--fs-sm); font-weight: 700; display: flex; align-items: center; gap: 0.35rem; }
      .ia-placeholder h3 i { color: var(--action); }
      .ia-placeholder p { margin: 0; font-size: var(--fs-xs); color: var(--text-muted); }
      .ia-tag {
        display: inline-block; margin-top: 0.45rem; font-size: var(--fs-nano); font-weight: 700; letter-spacing: 0.05em;
        text-transform: uppercase; color: var(--action); background: var(--card-bg); border-radius: 9999px; padding: 1px 8px;
      }

      .loading { display: flex; justify-content: center; padding: 3rem 0; }
      .aviso { display: flex; gap: 0.5rem; align-items: flex-start; margin: 0; padding: 0.5rem 0.75rem;
               border: 1px solid var(--border-color); border-left-width: 3px; border-radius: 8px;
               background: var(--card-bg); font-size: var(--fs-sm); color: var(--text-muted); }
      .aviso i { color: var(--action); margin-top: 0.1rem; }
      .aviso-bad { border-left-color: var(--bad-fg); }
      .aviso-bad i { color: var(--bad-fg); }
      .aviso-accion { margin-left: auto; flex-shrink: 0; }
      /* [E.27] existencia que no alcanza, y los pasos del precio bajo la etiqueta */
      .rail-desglose { margin-top: 0.5rem; padding-top: 0.5rem; border-top: 1px solid var(--border-color); }

      /* Condiciones congeladas en UNA tira (antes 5–6 tarjetas de ~75 px de alto) */
      .terms-line {
        display: flex; align-items: center; flex-wrap: wrap; gap: 0.25rem 0.6rem;
        padding: 0.4rem 0.75rem; font-size: var(--fs-xs); color: var(--text-main);
      }
      .tl { display: inline-flex; align-items: baseline; gap: 0.25rem; white-space: nowrap; font-variant-numeric: tabular-nums; }
      .tl-lbl { color: var(--text-muted); }
      .tl-ico { color: var(--text-muted); font-size: 0.7rem; align-self: center; }
      .tl-sep { width: 1px; height: 0.85rem; background: var(--border-color); }
      .t-strong { font-weight: 700; color: var(--text-main); }
      .t-none { font-style: italic; color: var(--text-muted); }
      .t-sub { font-size: 0.7rem; color: var(--text-muted); }
      .vencida { color: var(--bad-fg); font-weight: 600; }

      /* ── Agregar artículo: etiqueta y buscador en la misma fila ────────────── */
      .captura-card { overflow: visible; }
      .captura-body { padding: 0.5rem 0.65rem; }
      .search-step {
        position: relative; display: grid; grid-template-columns: auto minmax(0, 1fr);
        align-items: center; column-gap: 0.6rem;
      }
      .captura-lbl {
        font-size: var(--fs-body); font-weight: 700; color: var(--text-main); white-space: nowrap;
        display: inline-flex; align-items: center; gap: 0.35rem;
      }
      .captura-lbl i { color: var(--action); }
      .search-input-wrap { position: relative; display: flex; align-items: center; }
      .search-ico { position: absolute; left: 0.65rem; color: var(--text-muted); font-size: var(--fs-sm); pointer-events: none; }
      .search-spinner { position: absolute; right: 0.65rem; color: var(--action); font-size: var(--fs-sm); }
      .input.search-prod-input { padding-left: 2rem; font-size: var(--fs-sm); min-height: 34px; border-radius: 6px; width: 100%; }
      .search-hint { grid-column: 2; }

      /* Desplegable: debajo del buscador (columna 2), no debajo de la etiqueta */
      .cat-dropdown {
        grid-column: 2; grid-row: 1;
        position: absolute; top: calc(100% + 4px); left: 0; right: 0; z-index: 30;
        list-style: none; margin: 0; padding: 0; max-height: 18rem; overflow-y: auto;
        border: 1px solid var(--border-color); border-radius: 8px; background: var(--card-bg);
        box-shadow: 0 8px 24px rgba(0,0,0,0.12);
      }
      .cat-dropdown li + li { border-top: 1px solid var(--border-color); }
      .cat-row {
        width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 0.75rem;
        padding: 0.6rem 0.85rem; background: none; border: 0; cursor: pointer; text-align: left;
        color: var(--text-main); font-size: var(--fs-sm);
      }
      .cat-row:hover, .cat-row-active { background: var(--hover-bg); }
      .cat-col-nom { flex: 1 1 auto; min-width: 0; }
      .cat-nom { font-size: var(--fs-body); display: inline-block; }
      .cat-cont { color: var(--text-muted); font-size: var(--fs-xs); margin-left: 0.35rem; }
      .cat-col-meta { display: flex; gap: 0.5rem; font-size: var(--fs-xs); color: var(--text-muted); flex: 0 0 auto; }
      .cat-sku { font-family: var(--font-mono, monospace); font-weight: 600; }
      .cat-bc { font-variant-numeric: tabular-nums; }
      .cat-un { font-weight: 600; background: var(--surface-ground); padding: 1px 4px; border-radius: 4px; }
      .cat-exist { font-weight: 600; color: var(--text-main); }
      .cat-exist-sin { color: var(--bad-fg); }
      .cat-col-precio { text-align: right; flex: 0 0 5.5rem; display: flex; flex-direction: column; }
      .cat-precio-val { font-weight: 700; font-size: var(--fs-body); font-variant-numeric: tabular-nums; }
      .cat-precio-lbl { font-size: 0.65rem; color: var(--text-muted); }
      .search-hint { font-size: var(--fs-sm); color: var(--text-muted); margin: 0.5rem 0 0; }
      /* [COT.49] Igual que en el alta: el nombre largo se parte en su columna (no se encima con el
         SKU) y, en angosto, la etiqueta sube y el buscador y su lista toman todo el ancho; cada
         artículo en dos líneas (nombre arriba; SKU · unidad · existencia abajo; precio a la
         derecha). El EAN sigue a la vista al elegir el artículo. */
      .cat-nom { overflow-wrap: anywhere; }
      .captura-card { scroll-margin-top: var(--sp-2, 0.5rem); }
      @media (max-width: 40rem) {
        .search-step { grid-template-columns: minmax(0, 1fr); row-gap: 0.35rem; }
        .cat-dropdown { grid-column: 1; grid-row: 2; }
        .search-hint { grid-column: 1; }
        .cat-row {
          display: grid; grid-template-columns: minmax(0, 1fr) auto;
          grid-template-areas: 'nom precio' 'meta precio';
          align-items: start; gap: 0.2rem 0.75rem; min-height: 44px;
        }
        .cat-col-nom { grid-area: nom; }
        .cat-col-meta { grid-area: meta; flex-wrap: wrap; row-gap: 0.15rem; }
        .cat-col-precio { grid-area: precio; }
        .cat-bc { display: none; }
      }
      /* [BU.6.1] La sugerencia: enlace en el color del texto (el --action no da contraste de texto chico). */
      .link-sugerencia {
        background: none; border: 0; padding: 0; font: inherit; font-weight: 600; color: var(--text);
        text-decoration: underline; cursor: pointer;
      }
      .link-sugerencia:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; border-radius: 2px; }

      /* Tarjeta de producto descargado */
      /* COT.18: la tarjeta pasa de una columna alta a filas que se acomodan (unidad · cantidad ·
         precio + Agregar en una fila cuando hay ancho). */
      .descargado-box {
        background: var(--surface-ground); border: 1px solid var(--border-color);
        border-radius: 8px; padding: 0.55rem 0.7rem; margin-top: 0.5rem;
        display: flex; flex-wrap: wrap; align-items: flex-end; gap: 0.5rem 0.9rem;
      }
      /* Fila 1: nombre + datos + "Cambiar artículo". Fila 2: unidad · cantidad. Fila 3: precio. */
      .descargado-info { order: 0; flex: 1 1 60%; }
      .descargado-box > .descargado-header { order: 1; flex: 0 0 auto; margin-left: auto; }
      .descargado-box > .pregunta-seccion, .descargado-box > .touch-qty-seccion { order: 2; }
      .descargado-box > .previa-card, .descargado-box > .previa-loading { order: 3; flex: 1 1 100%; }
      .descargado-header { display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; }
      .descargado-tag {
        display: inline-flex; align-items: center; gap: 0.35rem; font-size: var(--fs-xs);
        font-weight: 700; color: var(--ok-fg, #15803d); text-transform: uppercase; letter-spacing: 0.03em;
      }
      .btn-change-prod {
        background: none; border: 0; color: var(--action); cursor: pointer; font-size: var(--fs-sm);
        font-weight: 600; display: inline-flex; align-items: center; gap: 0.25rem; padding: 0.2rem 0.4rem;
      }
      .btn-change-prod:hover { text-decoration: underline; }

      /* Nombre + datos en un renglón: la primera fila de la tarjeta */
      /* El nombre ya dice cuál está elegido: la etiqueta "Artículo seleccionado" sobra. */
      .descargado-header .descargado-tag { display: none; }
      .descargado-info { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0.25rem 0.6rem; }
      .descargado-name { font-size: var(--fs-body); font-weight: 700; color: var(--text-main); }
      .descargado-pills { display: flex; gap: 0.35rem; flex-wrap: wrap; }
      .pill-meta { font-size: var(--fs-micro); color: var(--text-muted); background: var(--card-bg); padding: 0.1rem 0.4rem; border-radius: 4px; border: 1px solid var(--border-color); }
      .pill-meta b { color: var(--text-main); }

      /* Unidad de venta: botones en línea, de menor a mayor */
      .pregunta-seccion { display: flex; flex-direction: column; gap: 0.2rem; }
      .pregunta-lbl { font-size: var(--fs-micro); font-weight: 600; color: var(--text-muted); }
      .unit-toggle-group { display: flex; gap: 0.35rem; flex-wrap: wrap; }
      .unit-toggle-btn {
        display: inline-flex; align-items: center; gap: 0.3rem;
        padding: 0.3rem 0.6rem; border-radius: 6px; border: 1.5px solid var(--border-color);
        background: var(--card-bg); cursor: pointer; min-height: 34px; text-align: left;
        transition: border-color 0.15s, background-color 0.15s;
      }
      .unit-toggle-btn i { font-size: var(--fs-sm); color: var(--text-muted); }
      .unit-toggle-btn:hover { border-color: var(--action); }
      /* [COT.56] La elegida, con contorno rojo de 2 px (como el buscador con foco), sin mover el botón. */
      .unit-toggle-active {
        border-color: var(--action); box-shadow: inset 0 0 0 0.5px var(--action);
        background: color-mix(in srgb, var(--action) 8%, transparent);
      }
      .unit-toggle-active .unit-sub { color: var(--text-main); }
      .unit-toggle-active i { color: var(--action); }
      .unit-title { font-weight: 700; font-size: var(--fs-sm); color: var(--text-main); }
      .unit-sub { font-size: var(--fs-micro); color: var(--text-muted); }
      .unit-nota { font-size: var(--fs-xs); color: var(--text-muted); display: inline-flex; align-items: center; gap: var(--sp-1); }

      /* Cantidad: stepper + incrementos en una fila */
      .touch-qty-seccion { display: flex; flex-wrap: wrap; align-items: center; gap: 0.2rem 0.5rem; }
      .touch-qty-seccion .pregunta-lbl { flex: 1 1 100%; }
      .touch-stepper { display: flex; align-items: center; gap: 0.3rem; }
      .btn-touch-step {
        width: 34px; height: 34px; flex: none; border-radius: 6px; border: 1px solid var(--border-color);
        background: var(--card-bg); font-size: 1.15rem; font-weight: 700; color: var(--text-main);
        cursor: pointer; display: inline-flex; align-items: center; justify-content: center;
        user-select: none; -webkit-tap-highlight-color: transparent;
      }
      .btn-touch-step:active { background: var(--hover-bg); transform: scale(0.96); }
      .btn-touch-step:disabled { opacity: 0.4; cursor: not-allowed; }
      /* [COT.56] El recuadro de la cantidad, remarcado (2 px). */
      .touch-qty-readout {
        min-width: 5.5rem; height: 34px; padding: 0 0.5rem; border-radius: 6px; border: 2px solid var(--text-muted);
        background: var(--card-bg); display: flex; align-items: baseline; justify-content: center; gap: 0.3rem;
        font-variant-numeric: tabular-nums; line-height: 32px;
      }
      .qty-num { font-size: var(--fs-lg); font-weight: var(--fw-black); color: var(--text-main); }
      /* [COT.33] La cantidad tecleable conserva el aspecto de la lectura que reemplaza. */
      /* [COT.34] Editar la cabecera del borrador. */
      .tl-editar { margin-left: auto; }
      .ed-form { display: flex; flex-direction: column; gap: 0.75rem; }
      .ed-grupo { display: flex; flex-direction: column; gap: 0.25rem; min-width: 0; }
      .ed-fila { display: grid; grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr)); gap: 0.75rem; }
      .ed-lbl { font-size: var(--fs-xs); font-weight: 600; color: var(--text-muted); }
      .ed-cliente { display: flex; align-items: center; flex-wrap: wrap; gap: 0.5rem; }
      .ed-pie { display: flex; align-items: center; flex-wrap: wrap; justify-content: flex-end; gap: 0.5rem; padding-top: 0.5rem; border-top: 1px solid var(--border-color); }
      .ed-pie .t-sub { margin-right: auto; }
      /* [COT.52] Los motivos de cierre: cada uno es un renglón entero para el dedo (44 px). */
      .cierre-motivos { display: flex; flex-direction: column; gap: 0.25rem; }
      .cierre-m { display: flex; align-items: center; gap: 0.6rem; min-height: 44px; padding: 0 0.6rem; border: 1px solid var(--border-color); border-radius: var(--radius-md, 8px); cursor: pointer; }
      .cierre-m.is-sel { border-color: var(--action); }
      .ed-pie kbd { font-family: var(--font-mono, monospace); font-size: var(--fs-micro); padding: 0 0.3rem; border: 1px solid var(--surface-border); border-radius: 4px; }
      .qty-num-input { width: 5rem; text-align: center; font-variant-numeric: tabular-nums; background: transparent; border: 1px solid var(--surface-border); border-radius: 6px; padding: 0.15rem 0.3rem; font-family: inherit; }
      .qty-num-input:focus-visible { outline: 2px solid var(--action); outline-offset: 1px; }
      /* [COT.33] Los atajos, escritos donde se usan (DESIGN §10.7). */
      .atajos { margin: 0.5rem 0 0; font-size: var(--fs-xs); color: var(--text-muted); line-height: 1.7; }
      .atajos kbd { font-family: var(--font-mono, monospace); font-size: var(--fs-micro); padding: 0 0.3rem; border: 1px solid var(--surface-border); border-radius: 4px; background: var(--surface-ground); color: var(--text-main); }
      /* [COT.49] En el celular no hay Alt ni flechas: los atajos sólo con teclado y mouse. */
      @media (hover: none) and (pointer: coarse) { .atajos { display: none; } }
      .qty-lbl { font-size: var(--fs-sm); color: var(--text-main); text-transform: uppercase; font-weight: var(--fw-black); }

      .touch-presets { display: flex; gap: 0.25rem; flex-wrap: wrap; }
      .preset-btn {
        min-height: 30px; padding: 0.2rem 0.5rem; border-radius: 6px; border: 1px solid var(--border-color);
        background: var(--card-bg); font-size: var(--fs-sm); font-weight: 600; cursor: pointer; color: var(--text-muted);
      }
      .preset-btn:hover, .preset-btn:active { background: var(--hover-bg); color: var(--text-main); }
      .preset-active { background: var(--action); color: var(--action-ink, #fff); border-color: var(--action); }

      /* Previa del precio y volumen */
      .previa-loading { font-size: var(--fs-sm); color: var(--text-muted); padding: 0.5rem 0; }
      .previa-card {
        border-radius: 6px; padding: 0.45rem 0.7rem; border: 1px solid var(--border-color);
        border-left: 3px solid var(--ok-fg, #15803d); background: var(--card-bg);
      }
      .previa-card-bad { border-left-color: var(--bad-fg, #dc2626); }
      .previa-top { display: flex; justify-content: space-between; align-items: center; gap: 0.5rem 1.25rem; flex-wrap: wrap; }
      .previa-unit-box { flex: 0 1 auto; }
      .previa-total-box { flex: 0 1 auto; }
      .previa-action-box { margin-left: auto; display: flex; align-items: center; }
      .btn-agregar-inline {
        min-height: 34px; font-size: var(--fs-sm); font-weight: 700; border-radius: 6px;
        padding: 0.35rem 1rem; white-space: nowrap; box-shadow: 0 1px 3px rgba(0,0,0,0.08);
      }
      @media (max-width: 40rem) {
        .previa-action-box { width: 100%; margin-left: 0; margin-top: 0.4rem; }
        .btn-agregar-inline { width: 100%; justify-content: center; }
      }
      .previa-label { font-size: 0.7rem; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.03em; display: block; }
      .previa-price-row { display: flex; align-items: baseline; gap: 0.35rem; }
      /* [COT.56] El precio (ya con mayoreo o promoción) es lo más grande de la franja. */
      .previa-amount { font-size: var(--fs-h2); font-weight: var(--fw-black); font-variant-numeric: tabular-nums; color: var(--text-main); }
      .previa-unit-sub { font-size: var(--fs-xs); color: var(--text-muted); }
      .previa-menor-sub { font-size: var(--fs-xs); color: var(--text-muted); font-weight: 600; margin-left: 0.25rem; }
      .previa-total-amount { font-size: 1.05rem; font-weight: 800; color: var(--text-main); font-variant-numeric: tabular-nums; }
      .previa-none { font-size: var(--fs-body); font-style: italic; color: var(--bad-fg); }

      /* Oportunidad de volumen. Sin azul (DESIGN.md): tokens de acción, como el alta (COT.16). */
      .banner-oportunidad-volumen {
        display: flex; justify-content: space-between; align-items: center; gap: 0.5rem 0.75rem;
        padding: 0.35rem 0.6rem; background: var(--ember-soft, rgba(248, 180, 0, 0.12));
        border: 1px dashed var(--ember-border, rgba(240, 90, 40, 0.35));
        border-radius: 6px; font-size: var(--fs-xs); color: var(--text-main); margin: 0.4rem 0 0; flex-wrap: wrap;
      }
      .b-vol-left { display: flex; align-items: center; gap: 0.4rem; flex: 1 1 280px; }
      .b-vol-icon { font-size: var(--fs-body); color: var(--action); flex-shrink: 0; }
      .b-vol-icon-ok { font-size: var(--fs-body); color: var(--ok-fg, #15803d); flex-shrink: 0; }
      .b-vol-text { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0.1rem 0.4rem; }
      .b-vol-title { font-weight: 700; color: var(--text-main); }
      .b-vol-desc { font-size: var(--fs-xs); color: var(--text-muted); }
      .strikethrough { text-decoration: line-through; opacity: 0.65; margin: 0 0.2rem; }
      .btn-aplicar-volumen {
        background: var(--action); color: var(--action-ink, #fff); border: 0; border-radius: 6px;
        padding: 0.3rem 0.7rem; font-size: var(--fs-xs); font-weight: 700;
        cursor: pointer; display: inline-flex; align-items: center; gap: 0.3rem; white-space: nowrap;
      }
      .btn-aplicar-volumen:hover { filter: brightness(0.95); }

      .banner-volumen-exito {
        display: flex; align-items: center; gap: 0.4rem; padding: 0.35rem 0.6rem;
        background: var(--ok-soft-bg); border: 1px solid var(--ok-border); border-radius: 6px;
        font-size: var(--fs-xs); color: var(--ok-soft-fg); margin: 0.4rem 0 0;
      }

      .unit-badge-mayoreo {
        font-size: var(--fs-micro); font-weight: 700; color: var(--ok-soft-fg); background: var(--ok-soft-bg);
        padding: 2px 6px; border-radius: 4px; display: inline-block; margin-top: 0.2rem;
      }

      .banner-volumen {
        display: flex; align-items: center; gap: 0.4rem; padding: 0.4rem 0.65rem;
        background: var(--ok-soft-bg); border: 1px solid var(--ok-border);
        border-radius: 6px; font-size: var(--fs-sm); color: var(--ok-soft-fg); margin: 0.5rem 0;
      }
      .banner-regalo {
        display: flex; align-items: center; gap: 0.4rem; padding: 0.4rem 0.65rem;
        background: var(--info-soft-bg); border: 1px solid var(--info-border);
        border-radius: 6px; font-size: var(--fs-sm); color: var(--info-soft-fg); margin: 0.5rem 0;
      }
      .p-step-row { display: flex; align-items: center; gap: 0.5rem; font-size: var(--fs-xs); margin-top: 0.25rem; flex-wrap: wrap; }
      .step-tag { font-weight: 700; color: var(--text-main); }
      .step-detail { color: var(--text-muted); }
      .step-delta { font-variant-numeric: tabular-nums; font-weight: 600; color: var(--ok-fg, #15803d); }
      .p-why-bad { color: var(--bad-fg, #dc2626); font-size: var(--fs-xs); margin: 0.3rem 0 0; }

      /* Precio + desglose en UNA línea (antes 3: precio, "(12 PAQ", "$78.56)") */
      .p-unit-cell { display: flex; align-items: baseline; justify-content: flex-end; gap: 0.35rem; white-space: nowrap; }
      .p-unit-main { font-weight: 700; }
      .p-unit-sub-breakdown { font-size: var(--fs-micro); color: var(--text-muted); font-weight: 500; }

      .sin-casar-box { margin-top: 0.5rem; display: flex; flex-wrap: wrap; align-items: center; gap: 0.3rem 0.6rem; }
      .sin-casar-hint { font-size: var(--fs-xs); color: var(--text-muted); }

      /* Tabla de renglones */
      /* [E.29] La tabla de renglones es app-quote-lines-table (compartida con el alta): su CSS vive allá. */
      .table-card { overflow-x: auto; }
      .p-name { display: inline-block; max-width: 22rem; overflow: hidden; text-overflow: ellipsis; vertical-align: bottom; }

      .empty { padding: 1.5rem 1rem; text-align: center; }
      .empty-title { margin: 0 0 0.35rem; font-weight: 600; }
      .empty-hint { margin: 0; font-size: var(--fs-sm); color: var(--text-muted); }

      /* La lista del cliente, plegada en el riel */
      .cruda { padding: 0.45rem 0.75rem 0.55rem; border-top: 1px solid var(--border-color); font-size: var(--fs-xs); }
      .cruda summary { cursor: pointer; color: var(--text-muted); }
      .cruda pre { margin: 0.35rem 0 0; max-height: 14rem; overflow: auto; white-space: pre-wrap; font-family: var(--font-mono, monospace); font-size: var(--fs-xs); color: var(--text-muted); }

      .input { width: 100%; padding: 0.45rem 0.7rem; box-sizing: border-box; border: 1px solid var(--border-color);
               border-radius: 6px; font-size: var(--fs-body); background: var(--card-bg); color: var(--text-main); min-height: 36px; }
      .input:focus-visible { outline: 2px solid var(--action); outline-offset: 1px; }

    `,
  ],
})
export class TeleventaQuoteDetailComponent implements OnInit {
  private readonly svc = inject(QuotesService);
  private readonly injector = inject(Injector);
  private readonly toast = inject(MessageService);
  private readonly confirm = inject(ConfirmationService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  /** [E.29] El alta pide el papel al crear (?descargar=pdf|xlsx): se descarga UNA vez, ya con folio. */
  private descargarAlCargar: 'pdf' | 'xlsx' | null = null;

  readonly peldanos = PELDANOS;

  readonly cot = signal<QuoteDetail | null>(null);

  // ── [COT.55] Solo precio 1 (sin mayoreo) ──────────────────────────────────────────────────
  private readonly perms = inject(PermissionsService);
  readonly puedePrecioLista = computed(() => this.perms.has(Permission.COMMERCIAL_QUOTES_PRECIO_LISTA));
  /** El valor por defecto del cliente; null = sin cliente de Kepler o no se pudo leer. */
  readonly listaCliente = signal<boolean | null>(null);
  readonly guardandoLista = signal(false);

  /** Se mueve en el borrador: el servidor pide el permiso, guarda y re-cotiza los renglones. */
  cambiarListaSola(v: boolean): void {
    const q = this.cot();
    if (!q || !this.puedePrecioLista() || (q.list_price_only === true) === v) return;
    this.guardandoLista.set(true);
    this.svc.editarCabecera(this.id, { list_price_only: v }).subscribe({
      next: () => {
        this.guardandoLista.set(false);
        this.toast.add({ severity: 'success', summary: v ? 'Sólo precio 1, sin mayoreo' : 'Con mayoreo', detail: 'Los renglones se volvieron a cotizar.' });
        this.recargar(true);
      },
      error: (err) => {
        this.guardandoLista.set(false);
        this.toast.add({ severity: 'error', summary: 'No se cambió el precio', detail: err?.error?.message || 'El servidor no respondió.' });
        this.recargar(true); // el interruptor vuelve a lo que de verdad tiene la cotización
      },
    });
  }

  /** «Dejarlo así para este cliente»: sus cotizaciones nuevas ya nacen así (ésta no cambia). */
  fijarListaCliente(q: QuoteDetail): void {
    const cliente = q.erp_customer_code?.trim();
    if (!cliente || !q.source_branch || !this.puedePrecioLista()) return;
    this.guardandoLista.set(true);
    this.svc.fijarPrecioListaCliente(q.source_branch, cliente, q.list_price_only === true).subscribe({
      next: (v) => {
        this.guardandoLista.set(false);
        this.listaCliente.set(v.list_price_only);
        this.toast.add({ severity: 'success', summary: 'Guardado para el cliente', detail: (q.erp_customer_name || cliente) + ': ' + (v.list_price_only ? 'sólo precio 1, sin mayoreo.' : 'con mayoreo.') });
      },
      error: (err) => {
        this.guardandoLista.set(false);
        this.toast.add({ severity: 'error', summary: 'No se guardó para el cliente', detail: err?.error?.message || 'Intenta de nuevo.' });
      },
    });
  }

  private cargarListaCliente(q: QuoteDetail): void {
    const cliente = q.erp_customer_code?.trim();
    if (!cliente || !q.source_branch || q.status !== 'draft') { this.listaCliente.set(null); return; }
    this.svc.precioListaCliente(q.source_branch, cliente).subscribe({
      next: (v) => this.listaCliente.set(v.list_price_only),
      error: () => this.listaCliente.set(null),
    });
  }

  /**
   * `[E.25]` Subtotal, IVA e IEPS con la tasa de CADA renglón: la misma función del servidor
   * (`recalcTotals`) y del papel. Antes el riel mostraba «Impuestos» calculados al 16 % sobre todo.
   */
  readonly impuestos = computed(() => {
    const q = this.cot();
    if (!q) return null;
    return totalesCotizacion(
      q.lines.map((l) => (this.num(l.unit_price) === null ? null : Number(l.line_total) || 0)),
      this.num(q.terms_discount_pct),
      q.lines.map((l) => ({ iva: this.num(l.iva_rate), ieps: this.num(l.ieps_rate) })),
    );
  });
  readonly cargando = signal(true);
  readonly error = signal<string | null>(null);
  readonly guardando = signal(false);
  readonly cotizando = signal(false);
  readonly previa = signal<PricedLine | null>(null);
  readonly rung = signal<Rung>('base');

  /** El catálogo de la sucursal, ordenado alfabéticamente por nombre de producto. */
  readonly resultados = signal<QuoteCatalogRow[]>([]);

  // ── [COT.29] La existencia desde que se busca: la MISMA lectura que la tabla de renglones
  // (GET /stock, unidad base de Kepler), así «hay N» dice lo mismo antes y después de agregar. ──
  readonly existenciaBusqueda = signal<Map<string, number | null> | null>(null);
  private existenciaPedida = 0;

  private pedirExistenciaBusqueda(branch: string | null | undefined, rows: QuoteCatalogRow[]): void {
    const n = ++this.existenciaPedida;
    this.existenciaBusqueda.set(null);
    if (!branch || !rows.length) return;
    this.svc.stock(branch, rows.map((r) => r.sku)).subscribe({
      next: (s) => {
        if (n !== this.existenciaPedida) return; // llegó tarde: ya hay otra búsqueda
        this.existenciaBusqueda.set(new Map(s.items.map((i) => [i.sku, i.base_qty])));
      },
      // Sin la lectura no se inventa un cero: la fila dice que no se pudo saber.
      error: () => { if (n === this.existenciaPedida) this.existenciaBusqueda.set(new Map()); },
    });
  }

  /** undefined = todavía no llega · null = Kepler no tiene ese SKU en la sucursal (sin dato, no es cero). */
  existenciaDe(sku: string): number | null | undefined {
    const m = this.existenciaBusqueda();
    if (!m) return undefined;
    return m.has(sku) ? m.get(sku) ?? null : null;
  }

  textoExistencia(p: QuoteCatalogRow): string {
    const q = this.existenciaDe(p.sku);
    if (q === undefined) return 'existencia…';
    if (q === null) return 'sin dato de existencia';
    if (q <= 0) return 'sin existencia';
    return textoHay(q, p);
  }

  readonly buscando = signal(false);
  /** `[BU.6.1]` «¿Quisiste decir…?» de la última búsqueda sin resultados; null = nada que sugerir. */
  readonly sugerencia = signal<string | null>(null);
  readonly catalogoAbierto = signal(false);
  readonly elegido = signal<QuoteCatalogRow | null>(null);
  /** El buscador de artículo: al agregar un renglón el cursor vuelve acá para el siguiente. */
  private readonly buscadorArticulo = viewChild<ElementRef<HTMLInputElement>>('buscadorArticulo');
  /** [COT.49] Pantalla de dedo: el buscador dice lo justo y, al tocarlo, sube para que la lista quepa. */
  readonly tactil = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  /** [COT.33] El campo de cantidad del artículo elegido: recibe el cursor al elegir. */
  private readonly cantidadInput = viewChild<ElementRef<HTMLInputElement>>('cantidadInput');
  /** [COT.33] Renglón resaltado de la lista de artículos (↑/↓ + Enter), como en el alta. */
  readonly resaltado = signal(0);
  /** [E.20] Fracción sólo si el artículo se pesa y se cotiza en su unidad base. */
  readonly admiteFraccionElegido = computed(() => !!this.elegido()?.sold_by_kg && this.rung() === 'base');
  /** [E.29] El foco está en el buscador: sólo entonces una respuesta puede abrir la lista. */
  private buscadorEnFoco = false;

  termino = '';
  cantidad = 1;

  private id = '';
  private readonly previa$ = new Subject<void>();
  private readonly buscar$ = new Subject<void>();

  // COT.19: editable = borrador Y el usuario puede escribir en su sucursal. `branch_writable`
  // ausente (API vieja) se trata como `true`: el servidor valida igual y responde 403.
  readonly editable = computed(() => this.cot()?.status === 'draft' && this.cot()?.branch_writable !== false);

  /**
   * `[GP.9.3]` Lo que el pedido de Kepler ya no trae igual, por SKU, leído por el seguimiento. Con él la
   * tabla marca el renglón: la tabla y el seguimiento cuentan el mismo universo (auditoría 2026-11-13).
   */
  readonly cambiosPedido = signal<Map<string, CambioContraCotizacion>>(new Map());
  /** El pedido con su nombre de documento (`UD4001-0001346`), el mismo que usa el seguimiento. */
  readonly documentoPedido = signal<string | null>(null);

  onSeguimiento(s: SeguimientoCotizacion): void {
    this.cambiosPedido.set(new Map((s.cambios ?? []).map((c) => [c.sku, c])));
    this.documentoPedido.set(s.pedido?.documento ?? null);
  }

  /** [E.29] Los renglones como los pinta la tabla compartida con el alta (app-quote-lines-table). */
  readonly renglonesVista = computed<RenglonTabla[]>(() => {
    const q = this.cot();
    if (!q) return [];
    const cambios = this.cambiosPedido();
    const editable = this.editable();
    const revisando = this.revisando();
    this.revisionPorRenglon(); // dependencia explícita: la existencia llega después de la cotización
    // Con % de cliente, el importe del renglón es el de la hoja (mismo reparto, Σ = total).
    const t = this.impuestos();
    const netos = t && (this.num(q.terms_discount_pct) ?? 0) > 0 ? t.netos : null;
    return q.lines.map((l, i) => {
      const rv = this.revisionDe(l);
      const existencia: RenglonTabla['existencia'] = l.parent_line_number !== null ? null
        : rv ? (rv.stock && rv.stock.in_line_unit !== null
          ? { cantidad: rv.stock.in_line_unit, unidad: rv.stock.line_unit || rv.stock.base_unit || '', faltan: this.faltante(rv) }
          : 'sin-dato')
        : revisando ? 'cargando' : null;
      return {
        id: l.id,
        numero: l.line_number,
        nombre: l.product_name || l.requested_text || '—',
        sku: l.product_id ? l.product_sku : null,
        sinCasar: !l.product_id,
        regaloDe: l.parent_line_number,
        notaRegalo: null,
        unidad: l.qty_unit,
        factor: this.num(l.qty_factor),
        cantidad: this.num(l.quantity) ?? 0,
        editable,
        admiteFraccion: this.admiteFraccionLinea(l),
        existencia,
        lista: this.num(l.list_price),
        precio: this.num(l.unit_price),
        desglose: this.desgloseDeLinea(l),
        fuente: l.price_source,
        dtoPct: descuentoDelMecanismo(this.num(l.list_price), this.num(l.unit_price), l.price_source),
        pasos: this.pasosDe(l),
        explicacion: this.explicacionDe(l),
        importe: this.num(l.line_total),
        neto: netos ? netos[i] : null,
        enPedido: l.parent_line_number === null && l.product_sku ? marcaRenglon(cambios.get(l.product_sku)) : null,
        // A lista, lo guardado basta; con descuento, los pasos de hoy sólo si el precio no cambió.
        sinRedondear: l.price_source === 'list' ? this.num(l.list_price)
          : rv?.now && !rv.price_changed ? precioSinRedondear(rv.now.applied) : null,
      };
    });
  });

  onCantidadTabla(e: CambioCantidad): void {
    const l = this.cot()?.lines.find((x) => x.id === e.id);
    if (l) this.pedirCambio(l, e.input);
  }

  onQuitarTabla(id: string): void {
    const l = this.cot()?.lines.find((x) => x.id === id);
    if (l) this.quitar(l);
  }

  /** [E.27] La cotización contra Kepler HOY (precio, pasos del descuento, existencia). No escribe. */
  readonly revision = signal<QuoteCheck | null>(null);
  readonly revisando = signal(false);
  readonly revisionError = signal<string | null>(null);
  readonly revisionPorRenglon = computed(() => new Map((this.revision()?.lines ?? []).map((x) => [x.line_id, x])));

  /**
   * [E.27] El descuento por mecanismo. Los pasos de un renglón sólo cuentan si el motor de hoy
   * reproduce su precio guardado; si Kepler lo movió, va a «sin desglose» con lo guardado.
   */
  readonly desglose = computed(() => {
    const q = this.cot();
    const rev = this.revision();
    const porRenglon = this.revisionPorRenglon();
    if (!q || !rev) return null;
    return desgloseDescuento(
      q.lines.filter((l) => l.parent_line_number === null).map((l) => {
        const rv = porRenglon.get(l.id);
        return {
          quantity: Number(l.quantity) || 0,
          unit_price: this.num(l.unit_price),
          list_price: this.num(l.list_price),
          line_total: this.num(l.unit_price) === null ? null : Number(l.line_total) || 0,
          pasos: rv?.now && !rv.price_changed ? rv.now.applied : null,
        };
      }),
    );
  });
  readonly puedeAgregar = computed(() => !!this.previa() && this.previa()!.unit_price !== null);

  ngOnInit(): void {
    this.id = this.route.snapshot.paramMap.get('id') || '';
    const pedido = this.route.snapshot.queryParamMap.get('descargar');
    this.descargarAlCargar = pedido === 'pdf' || pedido === 'xlsx' ? pedido : null;
    this.previa$
      .pipe(
        debounceTime(300),
        switchMap(() => {
          const q = this.cot();
          const sku = this.elegido()?.sku ?? '';
          const qty = Number(this.cantidad);
          if (!q?.source_branch || !sku || !Number.isFinite(qty) || qty <= 0) {
            this.cotizando.set(false);
            return of(null);
          }
          this.cotizando.set(true);
          return this.svc
            .pricePreview({ branch: q.source_branch, sku, quantity: qty, rung: this.rung(), list_price_only: q.list_price_only === true })
            .pipe(
              catchError((err) => {
                this.toast.add({
                  severity: err?.status === 403 ? 'warn' : 'error',
                  summary: err?.status === 403 ? 'Sin permiso' : 'No se pudo cotizar',
                  detail: err?.error?.message || 'El motor de precio no respondió.',
                });
                return of(null);
              }),
            );
        }),
        distinctUntilChanged(),
      )
      .subscribe((p) => {
        this.previa.set(p);
        this.cotizando.set(false);
      });

    this.buscar$
      .pipe(
        debounceTime(250),
        switchMap(() => {
          const branch = this.cot()?.source_branch;
          if (!branch) {
            this.buscando.set(false);
            return of([] as QuoteCatalogRow[]);
          }
          this.buscando.set(true);
          return this.svc.searchCatalog(branch, this.termino.trim(), 50).pipe(
            catchError((err) => {
              this.toast.add({
                severity: err?.status === 403 ? 'warn' : 'error',
                summary: err?.status === 403 ? 'Sin permiso' : 'No se pudo buscar',
                detail: err?.error?.message || 'El catálogo de la sucursal no respondió.',
              });
              return of([] as QuoteCatalogRow[]);
            }),
          );
        }),
      )
      .subscribe((rows) => {
        // [BU.5.1] El ORDEN lo pone el servidor, como en el alta (COT.16): aciertos exactos, después qué
        // tan bien coincide («el rey» antes que REYMA) y después lo más vendido. Aquí se re-ordenaba
        // alfabético y eso deshacía las dos cosas.
        const ordenados = rows;
        this.resultados.set(ordenados);
        this.pedirSugerencia(this.termino.trim(), ordenados.length);
        this.resaltado.set(0);
        this.pedirExistenciaBusqueda(this.cot()?.source_branch, ordenados);
        this.buscando.set(false);
        // [E.29] Sólo si la persona sigue en el buscador: una respuesta tardía no la reabre encima.
        this.catalogoAbierto.set(this.buscadorEnFoco);

        const t = this.termino.trim();
        // [COT.42] o de cualquier casilla de Kepler (scan_factor), y entonces con la unidad de esa casilla.
        if (ordenados.length === 1 && t && (ordenados[0].sku.toUpperCase() === t.toUpperCase() || ordenados[0].barcode === t || ordenados[0].scan_factor != null)) {
          this.elegir(ordenados[0]);
          const u = unidadDelEscaneo(ordenados[0]);
          if (u === 'sin-opcion') {
            this.toast.add({ severity: 'warn', summary: 'Unidad del código', detail: `El código es de un empaque de ${ordenados[0].scan_factor} que no tiene precio en esta sucursal: elige la unidad.` });
          } else if (u) {
            // Aquí elegir() no reinicia la unidad: también la pieza se pone explícita.
            this.setRung(u);
          }
        }
      });

    this.recargar();
  }

  /**
   * @param silencioso [E.20] true = refresca los datos SIN el estado de carga global. Después de
   * editar un renglón, el spinner desmontaba la página entera (y con ella el buscador al que
   * `volverAlBuscador` quería regresar).
   */
  recargar(silencioso = false): void {
    if (!silencioso) this.cargando.set(true);
    this.svc.getOne(this.id).subscribe({
      next: (q) => {
        this.cot.set(q);
        this.cargarListaCliente(q); // [COT.55]
        this.resolverAgregado(q);
        this.error.set(null);
        this.revisar();
        this.cargarDirecciones(q);
        // No pisar lo que se está tecleando si la recarga llega a media captura.
        if (!this.obsSucio()) this.obsTexto.set(q.order_notes ?? '');
        this.obsGuardada.set(q.order_notes ?? null);
        this.cargando.set(false);
        const pedido = this.descargarAlCargar;
        if (pedido) {
          this.descargarAlCargar = null;
          // Fuera de la URL: recargar la página no vuelve a descargar.
          this.router.navigate([], { relativeTo: this.route, queryParams: { descargar: null }, queryParamsHandling: 'merge', replaceUrl: true });
          void (pedido === 'pdf' ? this.descargarPdf() : this.descargarXlsx());
        }
      },
      error: (err) => {
        this.cargando.set(false);
        this.error.set(
          err?.status === 404
            ? 'Esa cotización no existe o fue borrada.'
            : err?.error?.message || 'No se pudo abrir la cotización.',
        );
      },
    });
  }

  onTermino(_v: string): void {
    this.elegido.set(null);
    this.previa.set(null);
    this.buscar$.next();
  }

  /**
   * `[BU.6.1]` Sin resultados, se pregunta al servidor si hay una corrección («gomtas» → «gomitas»);
   * él sólo la da si con ella SÍ hay artículos. Si mientras tanto se siguió tecleando, se descarta.
   */
  private pedirSugerencia(termino: string, resultados: number): void {
    this.sugerencia.set(null);
    const suc = this.cot()?.source_branch;
    if (resultados > 0 || !suc || termino.length < 3) return;
    this.svc.registrarBusqueda({ branch: suc, term: termino, results: 0 }); // [COT.53] no trajo nada
    this.svc.suggestCatalog(suc, termino).pipe(catchError(() => of({ suggestion: null }))).subscribe((r) => {
      if (this.termino.trim() === termino) this.sugerencia.set(r.suggestion);
    });
  }

  /** `[BU.6.1]` Clic en la sugerencia: se busca eso, con el cursor en el buscador. */
  usarSugerencia(s: string): void {
    this.termino = s;
    this.onTermino(s);
    this.buscadorArticulo()?.nativeElement.focus();
  }

  /** Entrar al campo NO abre la lista (E.29): se abre al teclear. */
  onFoco(): void {
    this.buscadorEnFoco = true;
    // [COT.49] En el celular, el buscador sube arriba de la vista para que la lista quepa entre él
    // y el teclado (como en el alta). Sin animación: un solo salto.
    if (this.tactil) {
      this.buscadorArticulo()?.nativeElement.closest('.captura-card')?.scrollIntoView({ block: 'start', behavior: 'auto' });
    }
  }

  /** Salir del buscador cierra la lista; moverse a una opción de la lista, no. */
  alSalirDelBuscador(e: FocusEvent): void {
    const destino = e.relatedTarget as Node | null;
    if (destino && (e.currentTarget as HTMLElement).contains(destino)) return;
    this.buscadorEnFoco = false;
    this.catalogoAbierto.set(false);
  }

  elegir(p: QuoteCatalogRow): void {
    // [COT.53] Qué se escribió y qué se eligió, en qué lugar de la lista (anónimo).
    const suc = this.cot()?.source_branch;
    const lista = this.resultados();
    const lugar = lista.findIndex((x) => x.sku === p.sku) + 1;
    if (suc && lugar > 0) {
      this.svc.registrarBusqueda({ branch: suc, term: this.termino, chosen_sku: p.sku, position: lugar, results: lista.length });
    }
    this.elegido.set(p);
    // [COT.58] La unidad que ya estaba se conserva si este artículo la ofrece; si no (la pieza de un
    // pieza · paquete · caja), arranca en la menor que sí ofrece.
    this.rung.set(unidadInicial(p, this.rung()));
    this.catalogoAbierto.set(false);
    this.previa$.next();
    // [COT.33] Elegido el artículo, el cursor pasa a la cantidad (con el 1 seleccionado).
    afterNextRender(() => this.cantidadInput()?.nativeElement.focus(), { injector: this.injector });
  }

  // ── [COT.52] Cerrar sin pedido, con motivo ──────────────────────────────────────────────
  readonly MOTIVOS_CIERRE = MOTIVOS_CIERRE_COTIZACION;
  readonly LARGO_NOTA_CIERRE = LARGO_NOTA_CIERRE;
  readonly cierreAbierto = signal(false);
  readonly cierreMotivo = signal<MotivoCierreCotizacion | null>(null);
  readonly cierreNota = signal('');
  readonly cerrando = signal(false);
  /** Con «otro» hace falta decir cuál; los demás se cierran con el puro motivo. */
  readonly puedeCerrar = computed(() => {
    const m = this.cierreMotivo();
    return !!m && (m !== 'otro' || !!this.cierreNota().trim()) && !this.cerrando();
  });

  abrirCierre(): void {
    this.cierreMotivo.set(null);
    this.cierreNota.set('');
    this.cierreAbierto.set(true);
  }

  cerrarSinPedido(q: { id: string }): void {
    const motivo = this.cierreMotivo();
    if (!motivo || !this.puedeCerrar()) return;
    this.cerrando.set(true);
    this.svc.close(q.id, { motivo, nota: this.cierreNota().trim() || null }).subscribe({
      next: (r) => {
        this.cerrando.set(false);
        this.cierreAbierto.set(false);
        this.toast.add({
          severity: 'success',
          summary: r.status === 'rejected' ? 'Cotización perdida' : 'Cotización cancelada',
          detail: `${r.code} queda cerrada con su motivo.`,
        });
        this.recargar(true);
      },
      error: (err) => {
        this.cerrando.set(false);
        this.toast.add({ severity: 'error', summary: 'No se cerró', detail: err?.error?.message || 'Intenta de nuevo.' });
      },
    });
  }

  // ── [COT.34] Editar la cabecera del borrador ─────────────────────────────────────────────
  readonly origenes = ORIGENES_COTIZACION;
  readonly hoy = new Date(new Date().setHours(0, 0, 0, 0));
  /** Mientras no esté en Kepler y se pueda escribir en su sucursal. */
  readonly cabeceraEditable = computed(() => {
    const q = this.cot();
    return !!q && !q.kepler_folio && (q.status === 'draft' || q.status === 'sent') && q.branch_writable !== false;
  });
  readonly edAbierta = signal(false);
  readonly edGuardando = signal(false);
  readonly edCliente = signal<{ code: string; name: string } | null>(null);
  readonly edBuscando = signal(false);
  readonly edResultados = signal<WholesaleCustomer[]>([]);
  readonly edDirecciones = signal<DireccionEntrega[] | null>(null);
  /** [COT.38] Con rótulo de texto: sin `optionLabel` el lector de pantalla oía «[object Object]». */
  readonly edOpcionesDir = computed(() => (this.edDirecciones() ?? []).map((d) => ({ ...d, etiqueta: this.etiquetaDireccion(d) })));
  readonly edDireccion = signal<string | null>(null);
  readonly edVendedores = signal<Array<{ code: string; etiqueta: string; name: string }>>([]);
  readonly edVendedor = signal<string | null>(null);
  edTermino = '';
  edVigencia: Date | null = null;
  edOrigen: QuoteOrigin = 'telemarketing';
  edContactoNombre = '';
  edContactoTel = '';
  edContactoMail = '';
  edLista = '';
  private edDirPedida = 0;
  private edOriginal: { cliente: string | null; direccion: string | null; vendedor: string | null; vigencia: string; origen: QuoteOrigin; nombre: string; tel: string; mail: string; lista: string } | null = null;

  abrirEdicion(q: QuoteDetail): void {
    const cliente = q.erp_customer_code?.trim() || null;
    this.edCliente.set(cliente ? { code: cliente, name: q.erp_customer_name || cliente } : null);
    this.edBuscando.set(!cliente);
    this.edTermino = '';
    this.edResultados.set([]);
    this.edDireccion.set(this.direcciones()?.elegida ?? null);
    this.edVendedor.set(q.salesperson_code?.trim() || null);
    this.edVigencia = q.valid_until ? new Date(q.valid_until.slice(0, 10) + 'T00:00:00') : null;
    this.edOrigen = q.origin;
    this.edContactoNombre = q.contact_name ?? '';
    this.edContactoTel = q.contact_phone ?? '';
    this.edContactoMail = q.contact_email ?? '';
    this.edLista = q.customer_request ?? '';
    this.edOriginal = {
      cliente, direccion: this.edDireccion(), vendedor: this.edVendedor(), vigencia: q.valid_until?.slice(0, 10) ?? '',
      origen: q.origin, nombre: this.edContactoNombre, tel: this.edContactoTel, mail: this.edContactoMail, lista: this.edLista,
    };
    this.cargarDireccionesEd(cliente);
    const suc = q.source_branch;
    if (suc) {
      this.svc.listSalespersons(suc).pipe(catchError(() => of([] as Array<{ code: string; name: string }>))).subscribe((l) => {
        const lista = l.map((v) => ({ ...v, etiqueta: `${v.code} — ${v.name}` }));
        // El que ya tenía se conserva aunque ya no esté en el padrón: no se borra en silencio.
        const actual = this.edVendedor();
        if (actual && !lista.some((v) => v.code === actual)) lista.unshift({ code: actual, name: q.salesperson_name ?? '', etiqueta: `${actual} — ${q.salesperson_name ?? 'fuera del padrón'}` });
        this.edVendedores.set(lista);
      });
    }
    this.edAbierta.set(true);
  }

  buscarClienteEd(t: string): void {
    const suc = this.cot()?.source_branch;
    if (!suc) return;
    this.svc.searchWholesaleCustomers((t || '').trim(), 20, suc, true)
      .pipe(catchError(() => of([] as WholesaleCustomer[])))
      .subscribe((r) => this.edResultados.set(r));
  }

  elegirClienteEd(c: WholesaleCustomer): void {
    this.edCliente.set({ code: c.customer_code, name: c.name });
    this.edBuscando.set(false);
    this.edTermino = '';
    this.edDireccion.set(null); // las direcciones son del cliente: la anterior no aplica
    this.cargarDireccionesEd(c.customer_code);
  }

  private cargarDireccionesEd(cliente: string | null): void {
    const n = ++this.edDirPedida;
    this.edDirecciones.set(null);
    const suc = this.cot()?.source_branch;
    if (!cliente || !suc) { this.edDirecciones.set([]); return; }
    this.svc.direccionesDeCliente(suc, cliente).subscribe({
      next: (d) => { if (n === this.edDirPedida) this.edDirecciones.set(d); },
      error: () => { if (n === this.edDirPedida) this.edDirecciones.set([]); },
    });
  }

  guardarEdicion(): void {
    const o = this.edOriginal;
    if (!o || this.edGuardando()) return;
    const c: CambiosCabecera = {};
    const cliente = this.edCliente()?.code ?? null;
    if (cliente !== o.cliente) c.erp_customer_code = cliente;
    if (cliente !== o.cliente || this.edDireccion() !== o.direccion) c.delivery_address_key = this.edDireccion();
    if (this.edVendedor() !== o.vendedor) {
      c.salesperson_code = this.edVendedor();
      c.salesperson_name = this.edVendedores().find((v) => v.code === this.edVendedor())?.name ?? null;
    }
    const vig = this.edVigencia ? isoLocalDate(this.edVigencia) : '';
    if (vig && vig !== o.vigencia) c.valid_until = vig;
    if (this.edOrigen !== o.origen) c.origin = this.edOrigen;
    if (this.edContactoNombre.trim() !== o.nombre.trim()) c.contact_name = this.edContactoNombre.trim() || null;
    if (this.edContactoTel.trim() !== o.tel.trim()) c.contact_phone = this.edContactoTel.trim() || null;
    if (this.edContactoMail.trim() !== o.mail.trim()) c.contact_email = this.edContactoMail.trim() || null;
    if (this.edLista.trim() !== o.lista.trim()) c.customer_request = this.edLista.trim() || null;
    if (!Object.keys(c).length) { this.edAbierta.set(false); return; }
    this.edGuardando.set(true);
    this.svc.editarCabecera(this.id, c).subscribe({
      next: () => {
        this.edGuardando.set(false);
        this.edAbierta.set(false);
        this.toast.add({ severity: 'success', summary: 'Datos guardados', detail: c.erp_customer_code !== undefined ? 'Cliente cambiado: sus condiciones se leyeron de Kepler.' : 'La cotización quedó actualizada.' });
        this.recargar(true);
      },
      error: (err) => {
        this.edGuardando.set(false);
        this.toast.add({ severity: 'error', summary: 'No se guardaron los cambios', detail: err?.error?.message || 'El servidor no respondió.' });
      },
    });
  }

  /** [COT.33] ↑/↓ en el buscador mueven el resaltado de la lista sin soltar el teclado. */
  moverResaltado(delta: number): void {
    const n = this.resultados().length;
    if (!n) return;
    this.catalogoAbierto.set(true);
    this.resaltado.set((this.resaltado() + delta + n) % n);
  }

  /** [COT.33] Enter en el buscador elige el resaltado (o el primero). */
  elegirResaltado(): void {
    const r = this.resultados();
    if (r.length) this.elegir(r[this.resaltado()] ?? r[0]);
  }

  /** [COT.33] La cantidad tecleada, con la misma lectura que el alta (parseCantidad). */
  onCantidadTecleada(valor: string): void {
    const q = parseCantidad(valor, this.admiteFraccionElegido());
    if (q === null) return; // lo tecleado todavía no es una cantidad: se conserva la anterior
    this.cantidad = q;
    this.previa$.next();
  }

  agregarConEnter(): void {
    if (this.puedeAgregar() && !this.guardando()) this.agregar();
  }

  /** [COT.33] «/» lleva al buscador (fuera de un campo) y Alt+1/2/3 eligen la unidad. */
  @HostListener('document:keydown', ['$event'])
  onTecla(ev: KeyboardEvent): void {
    if (!this.editable()) return;
    const a = atajoDeTecla(ev);
    if (!a) return;
    if (a.tipo === 'buscar') { ev.preventDefault(); this.volverAlBuscador(); return; }
    const e = this.elegido();
    const o = e && a.tipo === 'unidad' ? this.opcionesUnidad(e)[a.indice] : undefined;
    if (o) { ev.preventDefault(); this.setRung(o.rung); }
  }

  limpiarEleccion(): void {
    this.elegido.set(null);
    this.previa.set(null);
    // [E.29] Vuelve al buscador; la lista se abre cuando se teclee, no sola.
    this.volverAlBuscador();
  }

  setRung(r: Rung): void {
    this.rung.set(r);
    this.previa$.next();
  }

  ajustarCantidad(delta: number): void {
    const actual = Number(this.cantidad) || 1;
    this.cantidad = Math.max(1, actual + delta);
    this.previa$.next();
  }

  setCantidad(val: number): void {
    this.cantidad = Math.max(1, Math.floor(val));
    this.previa$.next();
  }

  /** Unidades del artículo de MENOR a MAYOR (Pieza 1 · Paquete 10 · Caja 140). */
  opcionesUnidad(e: QuoteCatalogRow): OpcionUnidad[] {
    return opcionesUnidad(e);
  }

  /** `[COT.58]` La pieza del artículo se vende sólo en piso: se dice junto a las unidades. */
  piezaEnPiso(e: QuoteCatalogRow): boolean {
    return piezaSoloEnPisoDe(e);
  }
  readonly notaPiezaEnPiso = NOTA_PIEZA_SOLO_EN_PISO;

  /** Abreviatura de la unidad base para el desglose ("12 PAQ $41.82"), nunca "PZS" fijo. */
  abrevBase(e: QuoteCatalogRow | null): string {
    return e ? unidadBaseDesglose(e) : abrevUnidadBase(null, false);
  }

  /** [COT.38] «500 g» si el ERP prueba los gramos; si no, KG/PAQ/PZA. */
  baseLegible(e: QuoteCatalogRow): string {
    return unidadBaseLegible(e);
  }

  /** [COT.38] Para la plantilla: ¿el ERP prueba los gramos de la base? */
  gramosDeBase(e: QuoteCatalogRow): number | null {
    return gramosDeBase(e);
  }

  /** "Padre Hidalgo" para la tira de condiciones (mismo catálogo que rotula el entregable). */
  nombreSucursal(code: string | null): string {
    return branchName(code);
  }

  /** [E.29] dd/mm/aaaa, como el papel (antes la vigencia salía en AAAA-MM-DD). */
  fechaCorta(iso: string | null | undefined): string {
    return fechaVigencia(iso).texto;
  }

  /** Lo mismo, para un renglón ya guardado (la unidad base viene del JOIN del detalle). */
  baseDeLinea(l: QuoteLine): string {
    return abrevUnidadBase(l.product_unit_base, !!l.product_sold_by_kg);
  }

  /**
   * El peldaño en que quedó guardado el renglón. BTO/CUB son unidad mayor SÓLO con factor > 1:
   * 13 SKUs los tienen como unidad BASE (15143 nace BTO a $89.39 sin caja) — mismo criterio que
   * `isUnidadMayor` del entregable.
   */
  rungDeLinea(l: QuoteLine): Rung {
    const u = (l.qty_unit || '').toUpperCase();
    if (['CJA', 'CAJA'].includes(u)) return 'box';
    if (['BTO', 'BULTO', 'CUB', 'CUBETA'].includes(u) && (this.num(l.qty_factor) ?? 0) > 1) return 'box';
    // [COT.30] Una unidad con factor que no es la mayor es la intermedia (KG de 2 del 70500), no la
    // base: tomarla por base la repreciaba al precio del medio kilo.
    if ((this.num(l.qty_factor) ?? 0) > 1) return 'pack';
    return l.qty_unit === 'PAQ' || l.qty_unit === 'Paquete' ? 'pack' : 'base';
  }

  /** Paquete dentro de la caja del renglón, si cabe exacto (la unidad del medio, COT.17). */
  paqueteDeLinea(l: QuoteLine): number | null {
    return this.rungDeLinea(l) === 'box' ? paqueteDeCaja(this.num(l.qty_factor), this.num(l.product_pack_size)) : null;
  }

  /** "$121.86/PAQ · $12.19/PZA" de un renglón guardado, con su precio congelado. */
  desgloseDeLinea(l: QuoteLine): PasoDesglose[] {
    const precio = this.num(l.unit_price);
    return precio === null ? [] : desglose(precio, this.num(l.qty_factor), this.baseDeLinea(l), this.paqueteDeLinea(l));
  }

  labelUnidadActiva(): string {
    const e = this.elegido();
    if (!e) return 'Pieza';
    return opcionesUnidad(e).find((o) => o.rung === this.rung())?.titulo ?? nombreUnidadBase(e.unit_base, e.sold_by_kg);
  }

  esDescuentoVolumen(): boolean {
    const p = this.previa();
    if (!p) return false;
    if (p.price_source === 'volume_qty' || p.price_source === 'volume_amount' || p.price_source === 'promo_qty') return true;
    return p.applied.some(
      (s) =>
        s.step.toLowerCase().includes('volumen') ||
        s.step.toLowerCase().includes('promo') ||
        s.source.toLowerCase().includes('volume') ||
        (s.before !== null && s.after !== null && s.after < s.before),
    );
  }

  /** `[COT.46]` Lo último que entró a la lista (la confirmación bajo el buscador y la franja del renglón). */
  readonly ultimoAgregado = signal<UltimoAgregado | null>(null);
  /** `[COT.46]` El renglón resaltado un momento por «Ver en la lista». */
  readonly destelloRenglon = signal<string | null>(null);
  /** `[COT.46]` Lo agregado, esperando la recarga para saber qué renglón es (el que no estaba antes). */
  private pendienteAgregado: { antes: Set<string>; nombre: string; detalle: string } | null = null;

  private idsRenglones(): Set<string> {
    return new Set((this.cot()?.lines ?? []).map((l) => l.id));
  }

  /** `[COT.46]` Con la cotización recargada: el renglón nuevo es el que no estaba (y no es regalo). */
  private resolverAgregado(q: { lines: QuoteLine[] }): void {
    const p = this.pendienteAgregado;
    if (!p) return;
    this.pendienteAgregado = null;
    const nuevo = q.lines.find((l) => !p.antes.has(l.id) && l.parent_line_number === null);
    this.ultimoAgregado.set({ id: nuevo?.id ?? null, numero: nuevo?.line_number ?? null, nombre: p.nombre, detalle: p.detalle, sumado: false });
  }

  /**
   * `[COT.46]`/`[COT.47]` «Ver en la lista»: resalta el renglón, baja a él y deja el cursor en su
   * cantidad. El resaltado dura 1.5 s DESPUÉS de llegar; el contador evita que dos clics seguidos se pisen.
   */
  async verRenglon(id: string): Promise<void> {
    const vez = ++this.vecesVer;
    this.destelloRenglon.set(id);
    await verRenglonEnLista(id);
    setTimeout(() => { if (this.vecesVer === vez) this.destelloRenglon.set(null); }, 1500);
  }
  private vecesVer = 0;

  agregar(): void {
    if (this.guardando() || !this.elegido()) return;
    this.guardando.set(true);
    const itemNom = this.elegido()?.name || this.elegido()?.sku || 'Artículo';
    const unidadNom = this.labelUnidadActiva();
    const qty = Number(this.cantidad);
    const antes = this.idsRenglones();

    this.svc
      .addLine(this.id, { sku: this.elegido()!.sku, quantity: qty, rung: this.rung() })
      .subscribe({
        next: (res) => {
          // [COT.46] La confirmación va bajo el buscador; su número sale de la recarga (el renglón nuevo).
          this.pendienteAgregado = { antes, nombre: itemNom, detalle: textoAgregado(qty, unidadNom, res?.priced?.line_total ?? null) };
          this.limpiarAlta();
          this.recargar(true);
          this.guardando.set(false);
          this.volverAlBuscador();
        },
        error: (err) => this.falla(err, 'No se pudo agregar el renglón'),
      });
  }

  agregarSinCasar(): void {
    if (this.guardando()) return;
    this.guardando.set(true);
    const antes = this.idsRenglones();
    const texto = this.termino.trim();
    this.svc
      .addLine(this.id, { requested_text: texto, quantity: Number(this.cantidad) })
      .subscribe({
        next: () => {
          this.pendienteAgregado = { antes, nombre: texto, detalle: 'sin precio: queda como demanda que no manejamos' };
          this.limpiarAlta();
          this.recargar(true);
          this.guardando.set(false);
          this.volverAlBuscador();
        },
        error: (err) => this.falla(err, 'No se pudo guardar el renglón'),
      });
  }

  /** [E.20] Fracción sólo en lo que se pesa y en su unidad base (antes Math.floor: 2.5 kg → 2). */
  admiteFraccionLinea(l: QuoteLine): boolean {
    return !!l.product_sold_by_kg && this.rungDeLinea(l) === 'base';
  }

  pedirCambio(l: QuoteLine, input: HTMLInputElement): void {
    const actual = this.numOr0(l.quantity);
    const qty = parseCantidad(input.value, this.admiteFraccionLinea(l));
    if (qty === null) {
      // Lo que no se entiende no se guarda: el campo vuelve a la cantidad que sí tiene el renglón.
      input.value = String(actual);
      this.toast.add({
        severity: 'warn',
        summary: 'Cantidad no válida',
        detail: this.admiteFraccionLinea(l)
          ? 'Escribe una cantidad mayor que cero, por ejemplo 2.5.'
          : 'Escribe una cantidad entera mayor que cero.',
      });
      return;
    }
    if (qty === actual) return;
    this.guardando.set(true);
    this.svc.updateLine(this.id, l.id, { quantity: qty }).subscribe({
      next: (r) => {
        this.guardando.set(false);
        const p = r.priced;
        if (p && p.unit_price !== null && this.numOr0(l.unit_price) !== p.unit_price) {
          this.toast.add({
            severity: 'info',
            summary: 'El precio se movió',
            detail: `${p.name || p.sku}: ahora ${p.unit_price} (${this.fuenteLabel(p.price_source)}).`,
          });
        }
        this.recargar(true);
      },
      error: (err) => {
        this.falla(err, 'No se pudo cambiar la cantidad');
        this.recargar(true);
      },
    });
  }

  quitar(l: QuoteLine): void {
    if (this.guardando()) return;
    this.guardando.set(true);
    this.svc.removeLine(this.id, l.id).subscribe({
      next: () => {
        this.guardando.set(false);
        // [COT.46] Quitado un renglón, la confirmación del último agregado ya no es confiable.
        this.ultimoAgregado.set(null);
        this.toast.add({
          severity: 'info',
          summary: 'Renglón quitado',
          detail: `Se quitó el renglón ${l.line_number}: ${l.product_name || l.requested_text || 'sin nombre'}.`,
        });
        this.recargar(true);
      },
      error: (err) => this.falla(err, 'No se pudo quitar el renglón'),
    });
  }

  /**
   * El cursor vuelve al buscador para escanear/escribir el siguiente sin tocar el mouse. Sin
   * abrir la lista: taparía los renglones recién recargados; al teclear se abre sola.
   * `afterNextRender` porque el input está `[disabled]` mientras se guarda: hay que esperar a que
   * la pantalla lo vuelva a habilitar, si no el `focus()` cae sobre un control deshabilitado.
   */
  private volverAlBuscador(): void {
    afterNextRender(() => this.buscadorArticulo()?.nativeElement.focus(), { injector: this.injector });
  }

  private limpiarAlta(): void {
    this.termino = '';
    this.cantidad = 1;
    this.previa.set(null);
    this.elegido.set(null);
    this.resultados.set([]);
    this.catalogoAbierto.set(false);
    this.rung.set('base');
  }

  private falla(err: { status?: number; error?: { message?: string } }, summary: string): void {
    this.guardando.set(false);
    this.toast.add({
      severity: err?.status === 403 ? 'warn' : 'error',
      summary: err?.status === 403 ? 'Sin permiso' : summary,
      detail: err?.error?.message || 'Error de red.',
    });
  }

  num(v: number | string | null | undefined): number | null {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  private numOr0(v: number | string | null | undefined): number { return this.num(v) ?? 0; }

  /** [E.27] Compara la cotización contra Kepler HOY. Si falla, la pantalla lo dice y muestra lo guardado. */
  revisar(): void {
    this.revisando.set(true);
    this.svc.check(this.id).subscribe({
      next: (r) => {
        this.revision.set(r);
        this.revisionError.set(null);
        this.revisando.set(false);
      },
      error: (err) => {
        this.revision.set(null);
        this.revisionError.set(err?.error?.message || 'el servidor no respondió.');
        this.revisando.set(false);
      },
    });
  }

  revisionDe(l: QuoteLine): QuoteCheckLine | null {
    return this.revisionPorRenglon().get(l.id) ?? null;
  }

  /** [E.27] Cuánto falta de existencia para surtir el renglón (en su unidad); 0 = alcanza o no se sabe. */
  faltante(rv: QuoteCheckLine): number {
    const hay = rv.stock?.in_line_unit;
    return hay === null || hay === undefined ? 0 : Math.max(0, Math.round((rv.quantity - hay) * 100) / 100);
  }

  /** [E.27] Los pasos del precio de hoy, sólo si reproducen el precio guardado (si no, no lo explican). */
  pasosDe(l: QuoteLine): string {
    const rv = this.revisionDe(l);
    if (!rv?.now || rv.price_changed) return '';
    return pasosDelPrecio(rv.now.applied, (n) => this.dinero(n));
  }

  /** [E.29] Qué descuento es, concreto; como los pasos, sólo si el precio de hoy es el guardado. */
  explicacionDe(l: QuoteLine): string {
    const rv = this.revisionDe(l);
    if (!rv?.now || rv.price_changed) return '';
    return explicacionDelPrecio(rv.now.applied);
  }

  // ── [COT.7] Aceptar → Pedido Telemarketing en Kepler ─────────────────────────────────────────
  /** Sin folio todavía, en borrador o enviada, con renglones, y en una sucursal donde puede escribir. */
  readonly aceptable = computed(() => {
    const q = this.cot();
    return !!q && !q.kepler_folio && (q.status === 'draft' || q.status === 'sent')
      && q.branch_writable !== false && q.lines.length > 0;
  });
  readonly enviandoKepler = signal(false);
  readonly keplerRechazo = signal<{ mensaje: string; motivos: string[] } | null>(null);

  // ── [COT.28] Observaciones del pedido (→ «Comentarios» c25/c26 en Kepler) ────────────────────
  readonly LARGO_OBS = 120;
  readonly obsTexto = signal('');
  private readonly obsGuardada = signal<string | null>(null);
  readonly guardandoObs = signal(false);
  /** Lo tecleado difiere de lo guardado (comparado como lo normaliza el servidor). */
  readonly obsSucio = computed(() => (this.obsTexto().replace(/\s+/g, ' ').trim() || null) !== this.obsGuardada());

  private obsPendiente: Promise<boolean> | null = null;

  /**
   * Guarda si hay cambios. Devuelve la MISMA promesa mientras un guardado está en vuelo: aceptar
   * espera a que termine, o el pedido saldría a Kepler con las observaciones de antes.
   */
  guardarObservaciones(): Promise<boolean> {
    if (this.obsPendiente) return this.obsPendiente;
    if (!this.obsSucio()) return Promise.resolve(true);
    this.guardandoObs.set(true);
    this.obsPendiente = new Promise<boolean>((resolve) => {
      this.svc.fijarObservaciones(this.id, this.obsTexto()).subscribe({
        next: (r) => {
          this.obsGuardada.set(r.order_notes);
          this.obsTexto.set(r.order_notes ?? '');
          resolve(true);
        },
        // Lo tecleado se queda en el campo: no se pierde por un error del servidor.
        error: (err) => { this.falla(err, 'No se guardaron las observaciones'); resolve(false); },
      });
    }).finally(() => { this.guardandoObs.set(false); this.obsPendiente = null; });
    return this.obsPendiente;
  }

  // ── [COT.26] Dirección de entrega (kdudent → Dir. envío del pedido) ─────────────────────────
  readonly direcciones = signal<DireccionesCotizacion | null>(null);
  /** [COT.38] Las del riel, con rótulo de texto para el lector de pantalla. */
  readonly opcionesDireccion = computed(() => (this.direcciones()?.direcciones ?? []).map((d) => ({ ...d, etiqueta: this.etiquetaDireccion(d) })));
  readonly guardandoDireccion = signal(false);
  /** Con varias direcciones y ninguna elegida no se acepta: vacía, Kepler la manda a la 1. */
  readonly faltaDireccion = computed(() => {
    const d = this.direcciones();
    return !!d && d.direcciones.length > 1 && !d.elegida;
  });
  readonly direccionElegida = computed(() => {
    const d = this.direcciones();
    return d?.direcciones.find((x) => x.key === d.elegida) ?? null;
  });

  etiquetaDireccion(d: DireccionEntrega | null | undefined): string {
    if (!d) return '';
    return [d.ciudad, d.calle].filter(Boolean).join(' · ') || 'dirección ' + d.key;
  }

  private cargarDirecciones(q: QuoteDetail): void {
    if (!q.erp_customer_code) { this.direcciones.set(null); return; }
    this.svc.direccionesEntrega(this.id).subscribe({
      next: (d) => this.direcciones.set(d),
      // Sin la lista no se bloquea el botón: el servidor aplica el mismo freno al aceptar.
      error: () => this.direcciones.set(null),
    });
  }

  elegirDireccion(key: string | null): void {
    if (this.guardandoDireccion()) return;
    const antes = this.direcciones();
    this.guardandoDireccion.set(true);
    this.svc.fijarDireccionEntrega(this.id, key).subscribe({
      next: (d) => { this.guardandoDireccion.set(false); this.direcciones.set(d); this.keplerRechazo.set(null); },
      error: (err) => {
        this.guardandoDireccion.set(false);
        this.direcciones.set(antes ? { ...antes } : null);
        this.falla(err, 'No se guardó la dirección');
      },
    });
  }

  pedirEnviarKepler(q: QuoteDetail): void {
    this.confirm.confirm({
      header: 'Aceptar y armar el pedido en Kepler',
      message:
        'Se escribe en el Kepler de ' + this.nombreSucursal(q.source_branch) + ' un Pedido Telemarketing en estado CREADO para '
        + q.recipient_name + ' por ' + this.dinero(q.total) + ', y la cotización queda aceptada. '
        + 'Kepler factura el precio que se escribe: confirma que el cliente aceptó este total.'
        + (this.obsTexto().trim() ? ' Observaciones: «' + this.obsTexto().replace(/\s+/g, ' ').trim() + '».' : ''),
      icon: 'pi pi-send',
      acceptLabel: 'Sí, armar el pedido',
      rejectLabel: 'Cancelar',
      acceptButtonStyleClass: 'p-button-sm',
      rejectButtonStyleClass: 'p-button-text p-button-sm',
      accept: () => this.enviarKepler(),
    });
  }

  private enviarKepler(): void {
    // Idempotencia visual: deshabilitado en el primer clic; el servidor además reclama la cotización.
    if (this.enviandoKepler()) return;
    this.enviandoKepler.set(true);
    this.keplerRechazo.set(null);
    // COT.28: primero quedan guardadas las observaciones; si no se pudieron guardar, no sale.
    void this.guardarObservaciones().then((ok) => {
      if (!ok) { this.enviandoKepler.set(false); return; }
      this.enviarKeplerYa();
    });
  }

  private enviarKeplerYa(): void {
    this.svc.enviarAKepler(this.id).subscribe({
      next: (res) => {
        this.enviandoKepler.set(false);
        this.toast.add({
          severity: 'success',
          summary: res.ya_estaba ? 'El pedido ya estaba en Kepler' : 'Pedido armado en Kepler',
          detail: 'Folio ' + res.kepler.folio + ' en ' + this.nombreSucursal(res.kepler.sucursal) + '.',
        });
        this.recargar(true);
      },
      error: (err) => {
        this.enviandoKepler.set(false);
        if (err?.status === 403) { this.falla(err, 'Sin permiso'); return; }
        const b = err?.error ?? {};
        this.keplerRechazo.set({
          mensaje: (typeof b.message === 'string' && b.message) || 'El servidor no respondió.',
          motivos: Array.isArray(b.motivos) ? b.motivos : [],
        });
      },
    });
  }

  pedirRecotizar(r: QuoteCheck): void {
    this.confirm.confirm({
      header: 'Re-cotizar a precios de hoy',
      message:
        'Los ' + r.lines.length + ' renglones se vuelven a cotizar con los precios, volúmenes y promociones de Kepler de hoy, '
        + 'y se guarda el IVA/IEPS de cada producto. El total pasa de ' + this.dinero(r.total_saved) + ' a '
        + this.dinero(r.total_now) + '.',
      icon: 'pi pi-refresh',
      acceptLabel: 'Sí, re-cotizar',
      rejectLabel: 'Cancelar',
      acceptButtonStyleClass: 'p-button-sm',
      rejectButtonStyleClass: 'p-button-text p-button-sm',
      accept: () => this.recotizar(),
    });
  }

  private recotizar(): void {
    this.guardando.set(true);
    this.svc.reprice(this.id).subscribe({
      next: (res) => {
        this.guardando.set(false);
        this.toast.add({
          severity: 'success',
          summary: 'Re-cotizada a precios de hoy',
          detail: res.changed + ' de ' + res.lines + ' renglones cambiaron de precio.',
        });
        this.recargar(true);
      },
      error: (err) => {
        this.guardando.set(false);
        this.toast.add({ severity: 'error', summary: 'No se re-cotizó', detail: err?.error?.message || 'El servidor no respondió.' });
      },
    });
  }

  dinero(v: number | string | null | undefined): string {
    const n = this.num(v);
    return n === null ? '—' : n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
  }

  fuenteLabel(s: string): string { return etiquetaFuentePrecio(s); }

  fuenteTerms(s: string): string {
    if (s === 'kepler_kdud') return 'Congeladas del ERP';
    if (s === 'manual') return 'Capturadas a mano';
    return 'Sin registrar';
  }

  estadoLabel(s: string): string {
    const m: Record<string, string> = {
      draft: 'Borrador', sent: 'Enviada', accepted: 'Aceptada',
      rejected: 'Rechazada', expired: 'Vencida', cancelled: 'Cancelada',
    };
    return m[s] ?? s;
  }
  estadoTono(s: string): 'success' | 'info' | 'warn' | 'danger' | 'secondary' {
    const m: Record<string, 'success' | 'info' | 'warn' | 'danger' | 'secondary'> = {
      draft: 'secondary', sent: 'info', accepted: 'success',
      rejected: 'danger', expired: 'warn', cancelled: 'secondary',
    };
    return m[s] ?? 'secondary';
  }

  vigenciaHint(q: QuoteDetail): string {
    if (q.status !== 'draft' && q.status !== 'sent') return '';
    if (q.days_to_expiry < 0) return `venció hace ${Math.abs(q.days_to_expiry)} d`;
    if (q.days_to_expiry === 0) return 'vence hoy';
    return `en ${q.days_to_expiry} d`;
  }

  vendedorAsignado(q: QuoteDetail): string | null {
    if (!q.notes) return null;
    const m = q.notes.match(/Vendedor(?: asignado| de seguimiento)?:?\s*([^\n;]+)/i);
    return m ? m[1].trim() : null;
  }

  protected escaleraDe(units: readonly Presentacion[] | null): Presentacion[] { return escalera(units); }
  protected factor(p: Presentacion | null): number { return factorDe(p); }

  // ── Generación de Entregables (XLSX / PDF) ───────────────────────────────────
  exportando = signal(false);
  exportandoTipo = signal<'xlsx' | 'pdf' | null>(null);

  obtenerDatosEntregable(q: QuoteDetail): QuoteDeliverableData {
    const sucursalCod = q.source_branch || ''; // COT.19: sin sucursal no se inventa la 01
    const items = q.lines.map((l) => ({
      // El SKU real primero; `requested_text` sólo cuando el renglón NO casó con el catálogo
      // (que es el único caso en que esa columna tiene algo).
      sku: l.product_sku || l.requested_text || 'ART',
      name: l.product_name || l.requested_text || 'Artículo',
      barcode: l.product_barcode ?? null,
      content: l.product_content ?? null,
      unit_label: l.qty_unit || 'PZA',
      rung: this.rungDeLinea(l),
      factor: this.num(l.qty_factor),
      base_unit: this.baseDeLinea(l),
      pack_size: this.paqueteDeLinea(l),
      quantity: Number(l.quantity) || 1,
      unit_price: this.num(l.unit_price),
      line_total: Number(l.line_total) || 0,
      iva_rate: this.num(l.iva_rate),
      ieps_rate: this.num(l.ieps_rate),
      price_source: this.fuenteLabel(l.price_source),
      // [E.29] La lista: con ella el papel desglosa el descuento del producto, como la pantalla.
      list_price: this.num(l.list_price),
      free_goods: null,
      // [E.19] El regalo del ERP se imprime «Regalo», no $0.00. Y ya no viaja un descuento por
      // renglón: el de volumen/promo YA está en `unit_price`, y pasarlo lo aplicaba dos veces
      // (auditoría C2: 123 renglones de 18 cotizaciones impresos $8,539.97 por debajo).
      regalo: l.price_source === 'free_goods',
    }));

    // [E.19] El papel hace la MISMA cuenta que el servidor y se niega a salir si no reproduce el
    // total guardado. Antes restaba el descuento a un subtotal que ya lo traía y no traía IVA (C1).
    const estado: QuoteDeliverableData['estado'] =
      q.status === 'cancelled' ? 'cancelada'
      : (q.status === 'draft' || q.status === 'sent') && q.days_to_expiry < 0 ? 'vencida'
      : 'vigente';

    return {
      // Esta cotización YA existe: su folio es lo primero que va al papel.
      quoteCode: q.code,
      customerCode: q.customer_code || q.erp_customer_code || null,
      customerName: q.recipient_name || q.erp_customer_name || 'CLIENTE',
      customerPhone: q.contact_phone || null,
      customerEmail: q.contact_email || null,
      branchCode: sucursalCod,
      branchName: branchName(sucursalCod),
      salespersonCode: q.salesperson_code || null,
      // [E.19] El vendedor viaja en su columna; la regex sobre `notes` nunca lo encontraba.
      salespersonName: q.salesperson_name || this.vendedorAsignado(q) || null,
      quoteDate: q.quote_date || new Date(),
      validUntil: q.valid_until,
      items,
      discountPct: this.num(q.terms_discount_pct),
      paymentDays: this.num(q.terms_payment_days),
      totalGuardado: this.num(q.total),
      estado,
      // Notas PARA EL CLIENTE. ⛔ No `customer_request`: es el mensaje crudo que pegó el operador.
      notes: q.notes || null,
      // [E.29] Control: versión (última modificación), quién la elaboró (el nombre; el usuario si el
      // API todavía no lo manda) y el pedido en que se convirtió.
      actualizada: q.updated_at ?? null,
      elaboro: q.created_by_name || q.created_by_username || null,
      orderCode: q.order_code || null,
    };
  }

  async descargarXlsx(): Promise<void> {
    const q = this.cot();
    if (!q || !q.lines.length || this.exportando()) return;

    this.exportando.set(true);
    this.exportandoTipo.set('xlsx');
    try {
      const data = this.obtenerDatosEntregable(q);
      await exportQuoteXlsx(data);
      this.toast.add({
        severity: 'success',
        summary: 'Excel generado',
        detail: 'El archivo .xlsx de la cotización se descargó correctamente.',
      });
    } catch (err: any) {
      this.toast.add({
        severity: 'error',
        summary: 'Error al exportar Excel',
        detail: err?.message || 'Ocurrió un error al generar la hoja de cálculo.',
      });
    } finally {
      this.exportando.set(false);
      this.exportandoTipo.set(null);
    }
  }

  async descargarPdf(): Promise<void> {
    const q = this.cot();
    if (!q || !q.lines.length || this.exportando()) return;

    this.exportando.set(true);
    this.exportandoTipo.set('pdf');
    try {
      const data = this.obtenerDatosEntregable(q);
      await exportQuotePdf(data);
      this.toast.add({
        severity: 'success',
        summary: 'PDF generado',
        detail: 'El archivo PDF formal de la cotización se descargó correctamente.',
      });
    } catch (err: any) {
      this.toast.add({
        severity: 'error',
        summary: 'Error al exportar PDF',
        detail: err?.message || 'Ocurrió un error al generar el archivo PDF.',
      });
    } finally {
      this.exportando.set(false);
      this.exportandoTipo.set(null);
    }
  }
}

