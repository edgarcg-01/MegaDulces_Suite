import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, NgZone, OnInit, afterNextRender, computed, inject, signal, viewChild,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ToastModule } from 'primeng/toast';
import { MessageService } from 'primeng/api';
import type {
  PresaleReviewAddition,
  PresaleReviewDetail,
  PresaleReviewInboxResponse,
  PresaleReviewInboxRow,
  PresaleReviewLine,
  PresaleReviewSearchHit,
} from '@megadulces/contracts';
import { coincideBusqueda } from '@megadulces/ui-web';
import type { PresaleReviewSwap } from '@megadulces/contracts';
import { MOTIVOS_AGREGAR_EN_CAJA, MOTIVOS_CAJA, MOTIVO_CAJA_POR_OMISION, NOTA_MOTIVO_MAX } from '@megadulces/contracts';
import { MotivoChipsComponent } from '../shared/motivo-chips.component';
import { JustificantesComponent } from '../shared/justificantes.component';
import { camposDeMotivo, motivoDe, motivosIncompletos, pidenMotivoEnCaja, type MotivoLinea } from '../shared/motivos-preventa';
import { PresaleReviewService } from '../presale-review.service';
import { AuthService } from '../../../core/services/auth.service';
import { agruparPorVendedor } from '../pedidos-por-vendedor';
import { deVendedor, etiquetaDia, pendientesDeOtrosDias, sumarDiasIso, vendedoresDe } from '../pedidos-por-dia';
import { FormsModule } from '@angular/forms';
import { DatePickerModule } from 'primeng/datepicker';
import { SegmentedComponent, type SegOption } from '../../../shared/components/segmented/segmented.component';
import { diaMxDe, todayMx } from '../../../core/utils/mx-date';
import { encuestarVisible } from '../../../core/utils/poll-visible';
import { irConservandoPanel } from '../../../core/panel/ir-conservando-panel';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { UsoService } from '../../../core/services/uso.service';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import {
  type Accion,
  type Identificacion,
  type ProgresoPedido,
  alEscanear,
  aplicar,
  lecturaEscaner,
  cantidadTexto,
  cuerpoDeCierre,
  deshacer,
  diasSinRevisar,
  esPesable,
  leerConteo,
  puedeCambiarse,
  puedeQuedarse,
  noHubo,
  progresoInicial,
  sanearProgreso,
  renglonActual,
  resuelto,
  resueltos,
  textoAtraso,
  filtraLaLista,
  sePuedeEscanear,
  cuentaPiezaPorPieza,
  puedeQuitarse,
  preguntaCantidad,
  textoPideQuitar,
  motivoAlQuitar,
  sumaAlAgregar,
} from '../revision-caja';
import { coincidenciaDeCodigo, folioDeLectura, topeEnUnidad, type PresaleReviewPlace, type PresaleReviewAddCandidate, type PresaleSubstituteCandidate, type PresaleSubstituteUnit } from '@megadulces/contracts';
import { motivoHttp } from '../shared/http-motivo';
import { esFolioDeSuite, type DatosEtiquetaPedido } from '../pedido-etiqueta-impresion';
import type { PapelExtra } from '../../comercial/ticket-venta';
import { cuantasValidas, nivelesDeEspera } from '../lugares-espera';
import { EtiquetaPedidoService } from '../etiqueta-pedido.service';
import { AvisoCajaRutaComponent } from '../components/aviso-caja-ruta.component';
import { CobrarKeplerComponent } from '../components/cobrar-kepler.component';
import { TicketDelPedidoComponent } from '../components/ticket-del-pedido.component';
import { botonDe, campoActivo, escribeFueraDelCampo, moverCon, teclaDe } from '../teclas-revision';
import { PermissionsService } from '../../../core/services/permissions.service';
import { tocarSenal, type Reproductor } from '../../../shared/senal-de-escaneo';
import { Permission } from '../../../core/constants/permissions';

/** Cada cuánto se vuelve a pedir la bandeja mientras se ve: así llegan solos los pedidos que el surtidor termina. */
const REFRESCO_MS = 20_000;
/** Lo que lleva revisado cada pedido se guarda en el navegador: si se recarga la página no se pierde. */
const LLAVE = 'mcp10:revision:';
/**
 * `[MCP.10.2]` Lo guardado: el avance, los motivos elegidos y la cantidad a medio escribir, con QUIÉN lo hizo (`de`): sobrevive
 * a la sesión vencida, y en una PC compartida el conteo de una cajera no puede pasar por el de otra. Sin `de` = de antes.
 */
type AvanceGuardado = ProgresoPedido & {
  de?: string | null; motivos?: Record<string, MotivoLinea>; conteo?: { key: string; texto: string; por: Identificacion } | null;
  porQuitar?: string | null;
  /** `[MCP.77]` Lo agregado en caja: sobrevive a una recarga como lo demás del avance. */
  agregados?: AgregadoCaja[];
};

/** `[MCP.77]` D1: un producto que la caja agrega aunque no faltara nada, con su motivo. */
interface AgregadoCaja {
  product_id: string; product_name: string; sku: string | null; unit: string; factor: number; contado: number; por: Identificacion;
  motivo: MotivoLinea;
}
const MOTIVO_AGREGAR_POR_OMISION = 'cliente_lo_pidio';

const pesos = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const hora = new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit', hour12: false });

/**
 * `[MCP.10]` **Revisión de pedidos** en caja: antes de cobrar, la cajera revisa cada pedido de
 * preventa surtido, producto por producto, contra lo que le entregó el surtidor.
 *
 * Decisiones (David, 2026-10-29, sobre la maqueta v7):
 *  · un producto a la vez, resaltado y en grande (las cajeras son personas mayores);
 *  · lo normal es un toque, «Está bien»; si faltó y Kepler dice que hay, ella se lo pide al surtidor
 *    y confirma «Ya se completó» (no hay pantalla del surtidor: todo pasa aquí);
 *  · «No coincide» / «Trajo otra cantidad» con − y + grandes; «Seguir con otro» mientras espera;
 *    «← Anterior» para deshacer; los otros pedidos se pueden tocar para cambiar;
 *  · al terminar, el pedido de la Suite queda con lo que se va a cobrar y la vendedora recibe aviso.
 *
 * `[MCP.10.2]` (David, 2026-11-09): el surtidor acomoda el carrito por cómo es el producto (lo blando
 * arriba, lo duro abajo), no en el orden del pedido. Los demás productos de la lista se pueden TOCAR:
 * el que la cajera tiene en la mano pasa a revisarse. Sigue siendo uno a la vez y en grande.
 *
 * `[MCP.10.3]` (David, 2026-11-09): con lector, se ESCANEA lo que se tiene en la mano: si el renglón es de
 * una unidad, el escaneo ya lo confirma; si no, lo pone en grande; si no es del pedido, lo dice. Sin
 * lector (o un producto sin código) se toca en la lista, que ahora pone lo pendiente arriba.
 *
 * `[MCP.31]` (David, 2026-11-24): se quitan «Está bien» y «Ya se completó». Lo revisado se ESCANEA.
 * `[MCP.42]` (David, 2026-12-09): escanear, escribir el SKU o buscar sólo IDENTIFICA; la cajera teclea SIEMPRE
 * cuántos vienen (casilla vacía, Enter guarda, sin botón que lo dé por bueno) y se cobra lo contado. Se fueron
 * «Marcar bien a mano» y «Ya se completó (a mano)»: escanear una pieza ya no cobra lo pedido.
 * `[MCP.32]` La cajera imprime la etiqueta del pedido en el ticket de 80 mm. `[MCP.33]` Escanear la etiqueta
 * de un pedido (QR o barras) lo abre, desde la lista o desde otro pedido.
 */
/** `[MCP.54]` «N1 · E03 · piso» — lo que se imprime y se muestra. `null` si no hubo lugar asignado. */
export function textoLugar(p: PresaleReviewPlace | null | undefined): string | null {
  if (!p || !p.code || p.nivel == null) return null;
  return `N${p.nivel} · ${p.code} · ${p.tier === 'piso' ? 'piso' : 'repisa'}`;
}

/** `[MCP.77]` El modo escáner se recuerda en el equipo: el celular con lector lo deja puesto. */
const LLAVE_MODO_ESCANER = 'rv-modo-escaner';
function leerModoEscaner(): boolean {
  try { return typeof localStorage !== 'undefined' && localStorage.getItem(LLAVE_MODO_ESCANER) === '1'; } catch { return false; }
}

@Component({
  selector: 'app-almacen-revision-preventa',
  standalone: true,
  imports: [CommonModule, FormsModule, ToastModule, DatePickerModule, SegmentedComponent, LoadStateComponent, FreshnessPillComponent, MetricStripComponent, MotivoChipsComponent, AvisoCajaRutaComponent, JustificantesComponent, CobrarKeplerComponent, TicketDelPedidoComponent],
  // [MCP.57] Todo con teclado: cada botón dice su tecla.
  host: { '(document:keydown)': 'alTeclado($event)', '(window:beforeunload)': 'alCerrarVentana($event)' },
  providers: [MessageService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="surf-page in rv-page">
      <p-toast position="top-center"></p-toast>
      <p class="rv-oculto" role="status" aria-live="polite">{{ anuncio() }}</p>
      <!-- [MCP.54] Dónde dejar el último pedido revisado: a la vista (también con el siguiente abierto) hasta el próximo cierre. -->
      @if (ultimoLugar(); as u) {
        <div class="rv-lugar" [class.rv-lugar-sin]="!u.conLugar" role="status">
          <i class="pi pi-map-marker" aria-hidden="true"></i>
          <span><span class="rv-mono">{{ u.folio }}</span> · {{ u.conLugar ? 'déjalo en' : '' }} <strong>{{ u.texto }}</strong></span>
          <button type="button" class="rv-btn rv-btn-sm" (click)="ultimoLugar.set(null)" aria-label="Ya lo acomodé">Ya lo acomodé</button>
        </div>
      }

      @if (!abierto()) {
        <header class="rv-top">
          <div class="rv-top-mid">
            <h1 class="rv-h1">Revisión de pedidos</h1>
            <span class="rv-sub">Antes de cobrar, revisa cada pedido que terminó el surtidor.</span>
          </div>
          <!-- [MCP.57] A la mano de la caja: las guías que arma quien reparte y los tickets de cualquier día. -->
          <div class="rv-ir">
            <button type="button" class="rv-btn rv-btn-sm" data-tecla="Alt+G" aria-keyshortcuts="Alt+G" (click)="ir('/almacen/pedidos/guias')"><i class="pi pi-truck" aria-hidden="true"></i> Guías de carga</button>
            @if (puedeVerTickets) {
              <button type="button" class="rv-btn rv-btn-sm" data-tecla="Alt+T" aria-keyshortcuts="Alt+T" (click)="ir('/comercial/tickets')"><i class="pi pi-receipt" aria-hidden="true"></i> Tickets</button>
            }
          </div>
          <app-freshness-pill measures="fetch" [since]="cargadoEn()" [staleAfterSec]="60"></app-freshness-pill>
        </header>

      }

      <!-- [MCP.71] D-71.9: la caja se abre en Tienda › Cajas abiertas. Aquí sólo el aviso, a quien la abre, cuando no deja cobrar. -->
      @if (puedeAbrirCaja && !abierto()) { <app-aviso-caja-ruta /> }

      @if (!abierto()) {
        @if (bandeja()) {
          <app-metric-strip [items]="metricas()" [instant]="true" ariaLabel="Pedidos de preventa en caja"></app-metric-strip>
        }

        @if (bandeja()?.truncated) {
          <div class="rv-banda" role="status">
            <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
            <span>Hay {{ bandeja()!.pending }} pedidos sin revisar y aquí se ven los primeros {{ porRevisar().length }}. Revisa los de arriba y la lista se recorre.</span>
          </div>
        }

        @if (bandeja()?.scope === 'ninguno') {
          <div class="rv-banda" role="status">
            <i class="pi pi-info-circle" aria-hidden="true"></i>
            <span>Tu usuario no tiene una sucursal asignada. Pide que te la asignen en Administración › Personas.</span>
          </div>
        }

        <!-- [MCP.24] Un día a la vez, por el día en que se SURTIÓ: Hoy abre siempre; Ayer y el calendario, aparte. -->
        <div class="rv-dias">
          <app-segmented [options]="pestanas()" [value]="pestana()" ariaLabel="Día de surtido"
                         (valueChange)="elegirPestana($any($event))"></app-segmented>
          <p-datepicker [ngModel]="null" (ngModelChange)="elegirFecha($event)" [maxDate]="maxCalendario" [showIcon]="true"
                        [readonlyInput]="true" dateFormat="dd/mm/yy" placeholder="Otro día" appendTo="body"
                        ariaLabel="Ver los pedidos surtidos otro día"></p-datepicker>
        </div>
        <!-- [MCP.24] Lo que quedó sin revisar de otros días no se mezcla con hoy, pero tampoco se esconde. -->
        @if (pestana() === 'hoy' && atrasados().length) {
          <section class="rv-atras" aria-label="Sin revisar de días anteriores">
            <p class="rv-atras-t"><i class="pi pi-history" aria-hidden="true"></i>
              {{ totalAtrasados() === 1 ? '1 pedido sin revisar' : totalAtrasados() + ' pedidos sin revisar' }} de días anteriores</p>
            <div class="rv-atras-dias">
              @for (a of atrasados(); track a.fecha) {
                <button type="button" class="rv-atras-d" (click)="irADia(a.fecha)">{{ etiqueta(a.fecha) }} · {{ a.n }}</button>
              }
            </div>
          </section>
        }
        <!-- [MCP.24] Por vendedor: «Todos» conserva los encabezados; uno deja sólo los suyos. -->
        @if (opcionesVendedor().length > 2) {
          <app-segmented [options]="opcionesVendedor()" [value]="vendedorEfectivo() ?? ''" ariaLabel="Vendedor"
                         (valueChange)="vendedor.set($any($event) || null)"></app-segmented>
        }

        <!-- [MCP.33] La etiqueta del pedido (QR o barras) abre ese pedido; también se teclea el folio. -->
        <div class="rv-etq-scan">
          <label class="rv-scan-l" for="rv-etq-in"><i class="pi pi-qrcode" aria-hidden="true"></i> Escanea la etiqueta del pedido</label>
          <input id="rv-etq-in" class="rv-scan-in" type="text" autocomplete="off" enterkeyhint="go"
                 placeholder="o escribe el folio, p. ej. PD-2026-00138" (keydown.enter)="alEnterEtiqueta($event)" />
          @if (avisoEtiqueta(); as a) {
            <p class="rv-scan-msg rv-scan-mal" role="status"><i class="pi pi-times" aria-hidden="true"></i><span>{{ a }}</span></p>
          }
          <!-- [MCP.57] No está en la lista (otro día o ya entregado): se busca su ticket para reimprimirlo. -->
          @if (folioFuera(); as f) { <app-ticket-del-pedido [folio]="f" [enfocar]="true" [puedeCobrar]="puedeCobrarEnKepler" [puedeImprimir]="puedeVerTickets" (cobrar)="abrir($event)"></app-ticket-del-pedido> }
        </div>

        <app-load-state [loading]="cargandoVista()" [error]="errorVista()" [isEmpty]="vistaLista() && !delDia().length"
                        emptyIcon="pi-check-circle" [emptyTitle]="vacioTitulo()"
                        emptyHint="Cuando el surtidor termine un pedido de preventa, va a aparecer aquí solo."
                        (retry)="recargarVista()">
          <!-- [MCP.14] Los pedidos a revisar separados por vendedor y, dentro, en orden de folio. -->
          <div class="rv-lista">
            @for (g of grupos(); track g.vendedor) {
              <h2 class="rv-grupo"><i class="pi pi-user" aria-hidden="true"></i> {{ g.vendedor }}
                <span class="rv-grupo-n">· {{ g.pedidos.length === 1 ? '1 pedido' : g.pedidos.length + ' pedidos' }}</span></h2>
            @for (p of g.pedidos; track p.order_id) {
              <button type="button" class="rv-card" [class.rv-card-atrasado]="!!atraso(p)" (click)="abrir(p.order_id)">
                @if (atraso(p); as a) { <span class="rv-atraso"><i class="pi pi-clock" aria-hidden="true"></i> {{ a }}</span> }
                <span class="rv-card-r1">
                  <strong class="rv-cliente">{{ p.customer_name || p.code }}</strong>
                  @if (p.pick_outcome === 'con_faltantes') { <span class="rv-chip rv-chip-warn">Faltó algo</span> }
                  <!-- [MCP.38] Que la nota existe se sabe desde la lista; el texto se lee al abrir el pedido. -->
                  @if (p.instructions) { <span class="rv-chip rv-chip-nota"><i class="pi pi-comment" aria-hidden="true"></i> Con nota del vendedor</span> }
                </span>
                <span class="rv-card-r2">
                  <span class="rv-folio">{{ p.code }}</span>
                  <span>{{ p.lines === 1 ? '1 producto' : p.lines + ' productos' }}</span>
                  <span>surtió {{ p.finished.name }} · {{ horaDe(p.finished.at) }}</span>
                </span>
                <span class="rv-card-go">Revisar <i class="pi pi-arrow-right" aria-hidden="true"></i></span>
              </button>
            }
            }
          </div>
          @if (revisadosVista().length) {
            <h2 class="rv-h2">Revisados</h2>
            @if (puedeCobrarEnKepler) { <p class="rv-sub">Toca uno para cobrarlo en Kepler o ver su ticket.</p> }
            <ul class="rv-hechos">
              @for (p of revisadosVista(); track p.order_id) {
                <!-- [MCP.69] Quien cobra lo vuelve a abrir: antes, un pedido revisado sin cobrar no tenía por dónde entrar. -->
                @if (puedeCobrarEnKepler) {
                  <li><button type="button" class="rv-hecho rv-hecho-b" (click)="abrir(p.order_id)"><span>{{ p.customer_name || p.code }} · {{ p.code }}</span>
                    <span>{{ p.reviewed?.name }} · {{ horaDe(p.reviewed?.at) }} <i class="pi pi-arrow-right" aria-hidden="true"></i></span></button></li>
                } @else {
                <li class="rv-hecho"><span>{{ p.customer_name || p.code }} · {{ p.code }}</span>
                  <span>{{ p.reviewed?.name }} · {{ horaDe(p.reviewed?.at) }}</span></li>
                }
              }
            </ul>
          }
        </app-load-state>

        <!-- [MCP.54] Lugares de espera, al pie y cerrado: lo primero son los pedidos. -->
        <section class="rv-lug" aria-labelledby="rv-lug-t">
          <button type="button" class="rv-lug-tog" id="rv-lug-t" [attr.aria-expanded]="verLugares()" aria-controls="rv-lug-cuerpo" (click)="alternarLugares()">
            <i class="pi" [class.pi-chevron-right]="!verLugares()" [class.pi-chevron-down]="verLugares()" aria-hidden="true"></i>
            Lugares de espera
            <span class="rv-sub">dónde se deja cada pedido revisado</span>
          </button>
          @if (verLugares()) {
            <div id="rv-lug-cuerpo" class="rv-lug-cuerpo">
              @switch (lugares()?.estado) {
                @case ('cargando') { <p class="rv-sub" role="status">Cargando los lugares…</p> }
                @case ('error') {
                  <p class="rv-lug-err" role="alert">{{ lugares()!.error }}
                    <button type="button" class="rv-btn rv-btn-sm" (click)="cargarLugares()">Reintentar</button></p>
                }
                @case ('listo') {
                  @if (sinLugares()) {
                    <p class="rv-sub">Todavía no hay lugares de espera: al revisar, la pantalla dice «déjalo donde siempre».{{ puedeDarDeAltaLugares ? '' : ' Pide a Gerencia que los dé de alta.' }}</p>
                  }
                  <ul class="rv-lug-niveles">
                    @for (n of lugares()!.niveles; track n.nivel) {
                      <li class="rv-lug-nivel">
                        <span class="rv-lug-n">N{{ n.nivel }} · {{ n.tier === 'piso' ? 'piso' : 'repisa' }}</span>
                        <span class="rv-sub">{{ n.tier === 'piso' ? 'pedidos con caja, bulto o cubeta' : 'pedidos que van en bolsa' }}</span>
                        @if (n.lugares.length) {
                          <span>{{ n.lugares.length }} {{ n.lugares.length === 1 ? 'lugar' : 'lugares' }} · {{ n.pedidos }} {{ n.pedidos === 1 ? 'pedido esperando' : 'pedidos esperando' }}</span>
                          <span class="rv-lug-codigos">
                            @for (l of n.lugares; track l.id) { <span class="rv-lug-cod"><span class="rv-mono">{{ l.code }}</span> · {{ l.pedidos }}</span> }
                          </span>
                        } @else {
                          <span class="rv-sub">Sin lugares</span>
                        }
                      </li>
                    }
                  </ul>
                  @if (puedeDarDeAltaLugares) {
                    <div class="rv-lug-alta">
                      <span class="rv-lug-n">Dar de alta</span>
                      <app-segmented [options]="opcionesNivel" [value]="'' + altaNivel()" ariaLabel="Nivel"
                                     (valueChange)="altaNivel.set($any(+$event)); altaConfirmar.set(false)"></app-segmented>
                      <label class="rv-lug-cuantas">Cuántos
                        <input type="text" inputmode="numeric" maxlength="2" class="rv-mono" [value]="altaTexto()"
                               (input)="altaTexto.set($any($event.target).value); altaConfirmar.set(false)" aria-describedby="rv-lug-ayuda" />
                      </label>
                      @if (altaConfirmar()) {
                        <button type="button" class="rv-btn rv-btn-ok" [disabled]="dandoDeAlta()" (click)="darDeAltaLugares()">
                          Sí, dar de alta {{ altaCuantas() }} en N{{ altaNivel() }}
                        </button>
                        <button type="button" class="rv-btn" (click)="altaConfirmar.set(false)">Cancelar</button>
                      } @else {
                        <button type="button" class="rv-btn" [disabled]="altaCuantas() === null" (click)="darDeAltaLugares()">Dar de alta</button>
                      }
                      <span id="rv-lug-ayuda" class="rv-sub">{{ altaCuantas() === null ? 'De 1 a 20 a la vez.' : 'Toman los siguientes códigos libres (E01 a E99). Todavía no se pueden quitar desde aquí: revisa bien el nivel.' }}</span>
                    </div>
                  }
                }
              }
            </div>
          }
        </section>
      } @else {
        <!-- ─────────── UN PEDIDO ─────────── -->
        <header class="rv-top">
          <button type="button" class="rv-volver" data-tecla="Alt+←" aria-keyshortcuts="Alt+ArrowLeft" (click)="cerrarDetalle()" aria-label="Volver a la lista de pedidos">
            <i class="pi pi-arrow-left" aria-hidden="true"></i>
          </button>
          <div class="rv-top-mid">
            <h1 class="rv-h1">{{ detalle()?.order?.customer_name || detalle()?.order?.code || 'Pedido' }}</h1>
            @if (detalle(); as d) { <span class="rv-sub rv-folio">{{ d.order.code }} · surtió {{ d.order.finished.name }}</span> }
          </div>
          <!-- [MCP.32] La etiqueta del pedido (QR + barras) en la impresora de tickets de la caja. -->
          @if (detalle(); as d) {
            @if (esFolioDeSuite(d.order.code)) {
              <button type="button" class="rv-btn rv-btn-sm rv-etq" data-tecla="F10" aria-keyshortcuts="F10" [disabled]="imprimiendo()" (click)="imprimirEtiqueta(d)">
                <i class="pi pi-print" aria-hidden="true"></i> Etiqueta
              </button>
            }
          }
        </header>

        <app-load-state [loading]="cargandoDetalle()" [error]="errorDetalle()" [isEmpty]="false" (retry)="abrir(abierto()!, false)">
          @if (detalle(); as d) {
            <!-- [MCP.18] Por qué cambió antes de llegar a caja: lo que corrigió la vendedora y lo que quitó el surtidor. -->
            <app-justificantes [items]="d.justifications" idBase="rv-jf"></app-justificantes>
            <!-- [MCP.38] La nota del vendedor, en una línea y sin recuadro: se lee, pero no le gana al escaneo (David, 2026-12-04;
                 revierte la parte de MCP.10.3 que la quitaba). -->
            @if (d.order.instructions; as nota) {
              <p class="rv-nota" role="note"><i class="pi pi-comment" aria-hidden="true"></i><span><b>Nota del vendedor:</b> {{ nota }}</span></p>
            }
            @if (d.order.state === 'revisado') {
              <div class="rv-fin">
                <b>Este pedido ya se revisó</b>
                <span>{{ d.order.reviewed?.name }} · {{ horaDe(d.order.reviewed?.at) }}</span>
              </div>
              <!-- [MCP.40.3.1] Quien tiene la clave cobra aquí el pedido ya revisado: la Suite escribe el ticket en Kepler. -->
              @if (puedeCobrarEnKepler) {
                <app-cobrar-kepler [orderId]="d.order.order_id" [cliente]="d.order.customer_name || ''" [etiqueta]="papelParaCobro(d.order.order_id)" (etiquetaTomada)="alTomarEtiqueta()" (cobrado)="alCobrarEnKepler(d, $event)"></app-cobrar-kepler>
                <!-- [MCP.77.4] La etiqueta espera al cobro para salir con el ticket: se dice, para que no la busque en la impresora. -->
                @if (etiquetaParaCobro()?.orderId === d.order.order_id) {
                  <p class="rv-nota" role="note"><i class="pi pi-print" aria-hidden="true"></i><span>La etiqueta del pedido sale junto con el ticket al cobrar. Si no lo cobras, sale al dejar el pedido.</span></p>
                }
                <!-- [MCP.40.3.1] Al terminar la revisión se queda aquí para cobrar; de aquí se sigue. -->
                @if (otros()[0]; as sig) {
                  <button type="button" class="rv-btn" data-tecla="F9" aria-keyshortcuts="F9" (click)="abrir(sig.order_id)">Seguir con el siguiente · {{ sig.code }}</button>
                } @else {
                  <button type="button" class="rv-btn" data-tecla="F9" aria-keyshortcuts="F9" (click)="cerrarDetalle()">Volver a la lista</button>
                }
              } @else if (puedeVerTickets) {
                <app-ticket-del-pedido [folio]="d.order.code" [aPeticion]="true"></app-ticket-del-pedido>
              }
            } @else {
              <!-- [MCP.57] En la computadora, dos columnas: lo que se revisa a la izquierda y la lista siempre a la vista. -->
              <div class="rv-dos">
              <div class="rv-izq">
              <div class="rv-prog">
                <div class="rv-barra" aria-hidden="true"><span [style.width.%]="pct()"></span></div>
                <b>Producto {{ numeroActual() }} de {{ d.lines.length }}</b>
              </div>
              <!-- [MCP.10.3] El lector escribe aquí; también se escribe a mano: código, SKU o nombre. Si el campo
                   pierde el foco se dice: un escaneo perdido no avisa. -->
              <div class="rv-scan" [class.rv-contando]="!!editando()">
                <div class="rv-scan-cab">
                  <label class="rv-scan-l" for="rv-scan-in"><i class="pi pi-barcode" aria-hidden="true"></i> {{ modoEscaner() ? 'Escanea cada producto: cada lectura suma' : 'Escanea o escribe: código, SKU o nombre' }}</label>
                  <!-- [MCP.77] Modo escáner: el celular con lector integrado; cada lectura cuenta y no se abre el teclado. -->
                  <button type="button" class="rv-modo" [attr.aria-pressed]="modoEscaner()" (click)="cambiarModoEscaner()">
                    <i class="pi" [class.pi-check-square]="modoEscaner()" [class.pi-stop]="!modoEscaner()" aria-hidden="true"></i> Sólo escáner
                  </button>
                </div>
                <input #escaner id="rv-scan-in" class="rv-scan-in" type="text" [attr.inputmode]="modoEscaner() ? 'none' : 'search'" autocomplete="off" enterkeyhint="search"
                       (input)="alEscribir($event)" (keydown.enter)="alEnter($event)" (keydown.escape)="limpiarBusqueda()" />
                <label class="rv-scan-off" for="rv-scan-in">El lector no está listo: toca aquí antes de escanear.</label>
                @if (!hayCodigos()) {
                  <p class="rv-scan-sin"><i class="pi pi-info-circle" aria-hidden="true"></i> No se pudieron leer los códigos de Kepler de este pedido: busca por SKU o nombre, o tócalo en la lista.</p>
                }
                @if (avisoEscaneo(); as a) {
                  <p class="rv-scan-msg" [class.rv-scan-ok]="a.tono === 'ok'" [class.rv-scan-warn]="a.tono === 'warn'" [class.rv-scan-mal]="a.tono === 'mal'">
                    <i class="pi" [class.pi-check]="a.tono === 'ok'" [class.pi-times]="a.tono === 'mal'" [class.pi-info-circle]="a.tono === 'info' || a.tono === 'warn'" aria-hidden="true"></i>
                    <span>{{ a.texto }}</span>
                  </p>
                }
                <!-- [MCP.10.3] Lo que no es de este pedido se busca en los otros por revisar de la sucursal. -->
                @if (otrosPedidos(); as o) {
                  @if (o.estado === 'buscando') {
                    <p class="rv-scan-msg"><i class="pi pi-spin pi-spinner" aria-hidden="true"></i><span>«{{ o.q }}» no está en este pedido. Buscando en los otros pedidos por revisar…</span></p>
                  } @else if (o.estado === 'error') {
                    <p class="rv-scan-msg rv-scan-warn"><i class="pi pi-info-circle" aria-hidden="true"></i><span>«{{ o.q }}» no está en este pedido y no pude buscar en los otros. Revisa la conexión e inténtalo otra vez.</span></p>
                  } @else if (!o.hits.length) {
                    <p class="rv-scan-msg rv-scan-mal"><i class="pi pi-times" aria-hidden="true"></i><span>«{{ o.q }}» no está en este pedido ni en los otros por revisar{{ o.truncated ? ' (busqué sólo en los primeros)' : '' }}. Apártalo, o agrégalo si el cliente lo quiere.</span></p>
                  } @else {
                    <p class="rv-scan-msg rv-scan-warn"><i class="pi pi-info-circle" aria-hidden="true"></i><span>«{{ o.q }}» no es de este pedido. Está en {{ o.hits.length === 1 ? 'este otro' : 'estos ' + o.hits.length }}:</span></p>
                    <ul class="rv-hits">
                      @for (h of o.hits; track h.order_id + '|' + h.product_name) {
                        <li>
                          <button type="button" class="rv-hit" (click)="abrirDesdeBusqueda(h)">
                            <span class="rv-hit-n">{{ h.customer_name || h.code }}<small>{{ h.code }}{{ h.seller_name ? ' · ' + h.seller_name : '' }} · {{ h.product_name }}</small></span>
                            <span class="rv-hit-go">Abrir <i class="pi pi-arrow-right" aria-hidden="true"></i></span>
                          </button>
                        </li>
                      }
                    </ul>
                    @if (o.truncated) { <p class="rv-scan-sin">Hay más coincidencias: escribe más del nombre para acotar.</p> }
                  }
                }
                <!-- [MCP.77] D1: lo leído que no viene en el pedido se puede agregar ahí mismo, sin esperar al final. -->
                @if (otrosPedidos(); as o) {
                  @if (o.estado !== 'buscando' && !agregando()) {
                    <button type="button" class="rv-btn rv-btn-sm" (click)="agregarLoLeido(o.q)"><i class="pi pi-plus" aria-hidden="true"></i> El cliente lo quiere: agregarlo al pedido</button>
                  }
                }
              </div>
              @if (actual() && (agregando() || agregados().length)) {
                <ng-container *ngTemplateOutlet="bloqueAgregar"></ng-container>
              }
              @if (progreso().hist.length && !editando()) {
                <button type="button" class="rv-btn rv-btn-atras" data-tecla="F7" aria-keyshortcuts="F7" (click)="anterior()"><i class="pi pi-arrow-left" aria-hidden="true"></i> Anterior</button>
              }

              @if (actual(); as l) {
                @if (editando(); as e) {
                  <!-- [MCP.42] Identificado el producto, la cajera TECLEA cuántos vienen. La casilla nace vacía: no hay
                       número que aceptar con Enter, ni botón que lo dé por bueno sin contar. -->
                  <section tabindex="-1" class="rv-actual" aria-live="polite">
                    <span class="rv-flecha">▶ REVISANDO · CONTAR</span>
                    <span class="rv-nombre">{{ l.product_name }}</span>
                    @if (l.sku) { <span class="rv-sku">SKU {{ l.sku }}</span> }
                    @if (l.substitutes_for) { <span class="rv-en-lugar"><i class="pi pi-sync" aria-hidden="true"></i> En lugar de {{ l.substitutes_for }} · lo cambió el surtidor</span> }
                    @if (l.removal_request; as rq) { <span class="rv-pide-quitar"><i class="pi pi-flag" aria-hidden="true"></i> {{ textoPideQuitar(rq) }}{{ porQuitar() === l.key ? '. Se va a quitar: no se cobra.' : '. Cuéntalo y luego «Quitar del pedido».' }}</span> }
                    <span class="rv-cant">Deben ser <span class="rv-mono">{{ cantidadTexto(l.ordered, l.unit) }}</span></span>
                    <label class="rv-pregunta" for="rv-conteo">{{ porQuitar() === l.key ? '¿Cuántos devuelves?' : '¿Cuántos vienen?' }} <small>en {{ unidadTexto(2, l.unit) }}</small></label>
                    <input #conteo id="rv-conteo" class="rv-conteo-in" type="text" autocomplete="off" enterkeyhint="done"
                           [attr.inputmode]="esPesable(l.unit) ? 'decimal' : 'numeric'" [value]="e.texto"
                           [attr.aria-invalid]="errorConteo(l) ? 'true' : null" [attr.aria-describedby]="errorConteo(l) ? 'rv-conteo-err' : null"
                           (input)="alTeclearConteo($event)" (keydown.enter)="alEnterConteo($event, l)" (keydown.escape)="cancelarConteo()" />
                    @if (errorConteo(l); as msg) {
                      <p id="rv-conteo-err" class="rv-scan-msg rv-scan-mal"><i class="pi pi-times" aria-hidden="true"></i><span>{{ msg }}</span></p>
                    } @else {
                      <p class="rv-conteo-tip">{{ porQuitar() === l.key ? 'Escribe cuántos hay, aunque falten, y presiona Enter: se quita del pedido.' : 'Escribe el número y presiona Enter.' }}</p>
                    }
                    <button type="button" class="rv-btn" (click)="cancelarConteo()">Cancelar</button>
                  </section>
                } @else if (estadoDe(l) === 'por_revisar') {
                  <section tabindex="-1" class="rv-actual">
                    <span class="rv-flecha">▶ REVISANDO</span>
                    <span class="rv-nombre">{{ l.product_name }}</span>
                    @if (l.sku) { <span class="rv-sku">SKU {{ l.sku }}</span> }
                    @if (l.substitutes_for) { <span class="rv-en-lugar"><i class="pi pi-sync" aria-hidden="true"></i> En lugar de {{ l.substitutes_for }} · lo cambió el surtidor</span> }
                    @if (l.removal_request; as rq) { <span class="rv-pide-quitar"><i class="pi pi-flag" aria-hidden="true"></i> {{ textoPideQuitar(rq) }}.</span> }
                    <span class="rv-cant">Deben ser <span class="rv-mono">{{ cantidadTexto(l.ordered, l.unit) }}</span></span>
                    <!-- [MCP.65] El vendedor pidió quitarlo: se quita desde aquí, sin buscar el botón en «Ya revisados». -->
                    @if (l.removal_request) {
                      @if (porQuitar() === l.key) {
                        <span class="rv-falta">{{ textoPorQuitar(l) }}</span>
                        <button type="button" class="rv-btn rv-btn-sm" data-tecla="Alt+R" aria-keyshortcuts="Alt+R" (click)="marcarPorQuitar(null)">No quitar</button>
                      } @else {
                        <button type="button" class="rv-btn rv-btn-sm rv-btn-mal" data-tecla="Alt+R" aria-keyshortcuts="Alt+R" (click)="quitarPedido(l)">Quitar del pedido</button>
                      }
                    }
                    <!-- [MCP.42] Ni «Está bien» ni «a mano»: se identifica y se cuenta, siempre. -->
                    @if (cuentaPiezaPorPieza(l)) {
                      <!-- [MCP.54] Lo corto se cuenta escaneando cada pieza. -->
                      <span class="rv-espera rv-escanea"><i class="pi pi-barcode" aria-hidden="true"></i> Escanea cada pieza: son {{ l.ordered }}. Si no vino nada, presiona «No vino nada» y escribe 0.</span>
                      <!-- [MCP.63] El de adelante no sale en la lista: sin este botón no había dónde escribir el 0. -->
                      <button type="button" class="rv-btn rv-btn-sm" data-tecla="Alt+N" aria-keyshortcuts="Alt+N" (click)="elegir(l)">No vino nada</button>
                    } @else if (sePuedeEscanear(l)) {
                      <span class="rv-espera rv-escanea"><i class="pi pi-barcode" aria-hidden="true"></i> Escanéalo o escribe su SKU, y luego cuántos vienen.</span>
                    } @else {
                      <span class="rv-espera">{{ hayCodigos() ? 'Este producto no tiene código de barras.' : 'No se pudieron leer los códigos de Kepler.' }} Escribe su SKU o búscalo, y luego cuántos vienen.</span>
                    }
                  </section>
                } @else if (estadoDe(l) === 'falta') {
                  <section tabindex="-1" class="rv-actual rv-actual-falta">
                    <span class="rv-flecha">▶ REVISANDO · FALTÓ{{ marca(l)?.despues ? ' · SIGUE ESPERANDO' : '' }}</span>
                    <span class="rv-nombre">{{ l.product_name }}</span>
                    @if (l.sku) { <span class="rv-sku">SKU {{ l.sku }}</span> }
                    @if (l.substitutes_for) { <span class="rv-en-lugar"><i class="pi pi-sync" aria-hidden="true"></i> En lugar de {{ l.substitutes_for }} · lo cambió el surtidor</span> }
                    @if (l.removal_request; as rq) { <span class="rv-pide-quitar"><i class="pi pi-flag" aria-hidden="true"></i> {{ textoPideQuitar(rq) }}.</span> }
                    @if (marca(l)?.contado == null) {
                      <span class="rv-falta">Se pidieron {{ l.ordered }} y el surtidor dejó {{ l.picked }}: faltan {{ cantidadTexto(faltan(l), l.unit) }}</span>
                    } @else if (marca(l)?.escaneos != null) {
                      <span class="rv-falta">Escaneaste {{ marca(l)!.escaneos }} de {{ l.ordered }}: faltan {{ cantidadTexto(faltan(l), l.unit) }}. Si vienen más, escanea la siguiente pieza.</span>
                    } @else {
                      <span class="rv-falta">Se pidieron {{ l.ordered }} y contaste {{ marca(l)!.contado }}: faltan {{ cantidadTexto(faltan(l), l.unit) }}</span>
                    }
                    <!-- [MCP.73] Se vende lo que hay: se pregunta si el cliente quiere esa cantidad. Antes la salida era «No hay», que se leía como «nada». -->
                    @if (preguntaCantidad(marca(l)) && porQuitar() !== l.key && cambiando()?.key !== l.key && otraUnidad()?.key !== l.key) {
                      <span class="rv-pregunta">¿El cliente se lleva sólo {{ cantidadTexto(marca(l)!.contado!, l.unit) }}?</span>
                      <button type="button" class="rv-btn rv-btn-ok" data-tecla="F8" aria-keyshortcuts="F8" (click)="hacer(l, { tipo: 'nohay' })">Sí, cobrar {{ cantidadTexto(marca(l)!.contado!, l.unit) }}</button>
                      @if (l.removal_request) {
                        <button type="button" class="rv-btn rv-btn-sm rv-btn-mal" data-tecla="Alt+R" aria-keyshortcuts="Alt+R" (click)="quitarPedido(l)">Quitar del pedido</button>
                      } @else {
                        <button type="button" class="rv-btn rv-btn-sm rv-btn-mal" data-tecla="Alt+R" aria-keyshortcuts="Alt+R" (click)="quitar(l)">No, quitarlo del pedido</button>
                      }
                    }
                    <span class="rv-hay" [class.rv-hay-no]="l.stock?.state !== 'con_existencia'">{{ textoExistencia(l) }}</span>
                    <!-- [MCP.42] Lo que trae el surtidor se vuelve a identificar y se cuenta TODO lo que hay: no se completa de un toque. -->
                    @if (!l.restorable) {
                      <span class="rv-espera">Este producto se quitó del pedido al surtir y ya no se puede agregar desde aquí. Avísale a la vendedora.</span>
                    }
                    @if (marca(l)?.contado == null) {
                      <span class="rv-espera">Primero {{ sePuedeEscanear(l) ? 'escanéalo o escribe su SKU' : 'escribe su SKU o búscalo' }}, y cuenta lo que vino (si no vino nada, escribe 0).</span>
                    } @else if (l.restorable) {
                      <span class="rv-espera">{{ preguntaCantidad(marca(l)) ? '¿Hay más? ' : '' }}Pídele al surtidor {{ cantidadTexto(faltan(l), l.unit) }}. Cuando te lo traiga, {{ sePuedeEscanear(l) ? 'escanéalo' : 'búscalo' }} y escribe cuántos vienen en total.</span>
                    }
                    <!-- [MCP.46] Cambiar lo que faltó por otro producto que sí está: se identifica y se cuenta como cualquiera. -->
                    @if (cambiando(); as cb) {
                      @if (cb.key === l.key) {
                        <div class="rv-cambio" role="group" [attr.aria-label]="'Cambiar ' + l.product_name + ' por otro producto'">
                          @if (cb.elegido; as e) {
                            <!-- [MCP.49] La unidad en que viene lo que se pone: la que la cajera tiene en la mano. -->
                            @if (e.c.units.length > 1) {
                              <div class="rv-unidades" role="radiogroup" [attr.aria-label]="'Unidad de ' + e.c.product_name">
                                @for (u of e.c.units; track u.unit) {
                                  <button type="button" role="radio" class="rv-unidad" [class.on]="u.unit === e.unit" [attr.aria-checked]="u.unit === e.unit"
                                          (pointerdown)="$event.preventDefault()" (click)="unidadDeSustituto(u)">
                                    {{ u.unit }}@if (u.factor > 1) { <small>de {{ u.factor }}</small> }@if (u.price != null) { <small>{{ u.price | currency:'MXN':'symbol-narrow':'1.2-2' }}</small> }
                                  </button>
                                }
                              </div>
                            }
                            <label class="rv-pregunta" for="rv-sus-conteo">¿Cuántos de {{ e.c.product_name }} pones? <small>en {{ unidadTexto(2, e.unit) }}</small></label>
                            <input #susConteo id="rv-sus-conteo" class="rv-conteo-in" type="text" autocomplete="off" enterkeyhint="done"
                                   [attr.inputmode]="esPesable(e.unit) ? 'decimal' : 'numeric'" [value]="cb.texto"
                                   (input)="alTeclearSus($event)" (keydown.enter)="guardarSustituto($event, l)" (keydown.escape)="cancelarCambio()" />
                            @if (errorSus(); as msg) { <p class="rv-scan-msg rv-scan-mal"><i class="pi pi-times" aria-hidden="true"></i><span>{{ msg }}</span></p> }
                            @else { <p class="rv-conteo-tip">Escribe el número y presiona Enter.</p> }
                          } @else {
                            <label class="rv-scan-l" for="rv-sus-q"><i class="pi pi-sync" aria-hidden="true"></i> ¿Qué pones en lugar de {{ l.product_name }}?</label>
                            <input #susQ id="rv-sus-q" class="rv-scan-in" type="text" inputmode="search" autocomplete="off" enterkeyhint="search"
                                   placeholder="Escanéalo, escribe el SKU o el nombre" (keydown.enter)="buscarSustituto($event)" (keydown.escape)="cancelarCambio()" />
                            @if (cb.estado === 'buscando') {
                              <p class="rv-scan-msg"><i class="pi pi-spin pi-spinner" aria-hidden="true"></i><span>Buscando…</span></p>
                            } @else if (cb.estado === 'error') {
                              <p class="rv-scan-msg rv-scan-warn"><i class="pi pi-info-circle" aria-hidden="true"></i><span>{{ cb.error }}</span></p>
                            } @else if (!cb.candidatos.length) {
                              <p class="rv-scan-msg"><i class="pi pi-info-circle" aria-hidden="true"></i><span>{{ cb.q ? 'Nada coincide con «' + cb.q + '» (con precio en esta sucursal).' : 'Sin sugerencias: escanéalo o busca por nombre.' }}</span></p>
                            } @else {
                              <ul class="rv-hits">
                                @for (c of cb.candidatos; track c.product_id) {
                                  <li>
                                    <button type="button" class="rv-hit" (click)="elegirSustituto(c)">
                                      <span class="rv-hit-n">{{ c.product_name }}<small>{{ c.sku ? 'SKU ' + c.sku : '' }}@if (c.units[0]; as u) { · {{ u.price != null ? (u.price | currency:'MXN':'symbol-narrow':'1.2-2') + ' / ' + u.unit + ' (precio de Kepler)' : u.unit }} }</small></span>
                                      <span class="rv-hit-go">Poner <i class="pi pi-arrow-right" aria-hidden="true"></i></span>
                                    </button>
                                  </li>
                                }
                              </ul>
                            }
                          }
                          <button type="button" class="rv-btn rv-btn-sm" (click)="cancelarCambio()">Cancelar</button>
                        </div>
                      }
                    }
                    <!-- [MCP.50] No llegó la caja completa y vienen paquetes o piezas del MISMO producto. -->
                    @if (otraUnidad(); as ou) {
                      @if (ou.key === l.key) {
                        <div class="rv-cambio" role="group" [attr.aria-label]="'Contar ' + l.product_name + ' en otra unidad'">
                          @if (ou.estado === 'buscando') {
                            <p class="rv-scan-msg"><i class="pi pi-spin pi-spinner" aria-hidden="true"></i><span>Buscando sus otras presentaciones…</span></p>
                          } @else if (ou.estado === 'error') {
                            <p class="rv-scan-msg rv-scan-warn"><i class="pi pi-info-circle" aria-hidden="true"></i><span>{{ ou.error }}</span></p>
                          } @else if (!ou.units.length) {
                            <p class="rv-scan-msg"><i class="pi pi-info-circle" aria-hidden="true"></i><span>{{ l.product_name }} no tiene una presentación más chica que {{ l.unit }} con precio en esta sucursal.</span></p>
                          } @else {
                            <span class="rv-scan-l">¿En qué viene lo que llegó de {{ l.product_name }}?</span>
                            <div class="rv-unidades" role="radiogroup" [attr.aria-label]="'Unidad de ' + l.product_name">
                              @for (u of ou.units; track u.unit) {
                                <button type="button" role="radio" class="rv-unidad" [class.on]="u.unit === ou.elegida?.unit" [attr.aria-checked]="u.unit === ou.elegida?.unit"
                                        (pointerdown)="$event.preventDefault()" (click)="elegirOtraUnidad(u)">
                                  {{ u.unit }}@if (u.factor > 1) { <small>de {{ u.factor }}</small> }@if (u.price != null) { <small>{{ u.price | currency:'MXN':'symbol-narrow':'1.2-2' }}</small> }
                                </button>
                              }
                            </div>
                            @if (ou.elegida; as u) {
                              <label class="rv-pregunta" for="rv-ou-conteo">¿Cuántos {{ unidadTexto(2, u.unit) }} vienen? <small>caben hasta {{ topeOtraUnidad(l, u) }}</small></label>
                              <input #ouConteo id="rv-ou-conteo" class="rv-conteo-in" type="text" autocomplete="off" enterkeyhint="done"
                                     [attr.inputmode]="esPesable(u.unit) ? 'decimal' : 'numeric'" [value]="ou.texto"
                                     (input)="alTeclearOtraUnidad($event)" (keydown.enter)="guardarOtraUnidad($event, l)" (keydown.escape)="cancelarOtraUnidad()" />
                              @if (errorOtraUnidad(l); as msg) { <p class="rv-scan-msg rv-scan-mal"><i class="pi pi-times" aria-hidden="true"></i><span>{{ msg }}</span></p> }
                              @else { <p class="rv-conteo-tip">Escribe el número y presiona Enter.</p> }
                            }
                          }
                          <button type="button" class="rv-btn rv-btn-sm" (click)="cancelarOtraUnidad()">Cancelar</button>
                        </div>
                      }
                    }
                    @if (porQuitar() === l.key) { <span class="rv-falta">{{ textoPorQuitar(l) }}</span> }
                    <div class="rv-btns3">
                      @if (l.removal_request && (porQuitar() === l.key ? !!marca(l)?.contado : marca(l)?.contado == null)) {
                        <button type="button" class="rv-btn rv-btn-sm rv-btn-mal" data-tecla="Alt+R" aria-keyshortcuts="Alt+R" (click)="quitarPedido(l)">Quitar del pedido</button>
                      }
                      @if (porQuitar() === l.key) { <button type="button" class="rv-btn rv-btn-sm" (click)="marcarPorQuitar(null)">No quitar</button> }
                      <button type="button" class="rv-btn rv-btn-sm" data-tecla="F9" aria-keyshortcuts="F9" (click)="hacer(l, { tipo: 'despues' })">Seguir con otro</button>
                      @if (marca(l)?.contado == null && cuentaPiezaPorPieza(l)) {
                        <button type="button" class="rv-btn rv-btn-sm" data-tecla="Alt+N" aria-keyshortcuts="Alt+N" (click)="elegir(l)">No vino nada</button>
                      }
                      @if (puedeCambiarse(l, marca(l)) && cambiando()?.key !== l.key) {
                        <button type="button" class="rv-btn rv-btn-sm" data-tecla="Alt+C" aria-keyshortcuts="Alt+C" (click)="abrirCambio(l)">Cambiar por otro producto</button>
                      }
                      @if (puedeCambiarse(l, marca(l)) && l.factor > 1 && otraUnidad()?.key !== l.key) {
                        <button type="button" class="rv-btn rv-btn-sm" data-tecla="Alt+U" aria-keyshortcuts="Alt+U" (click)="abrirOtraUnidad(l)">Contar en otra unidad</button>
                      }
                      @if (marca(l)?.contado === 0) {
                        <button type="button" class="rv-btn rv-btn-sm rv-btn-mal" data-tecla="F8" aria-keyshortcuts="F8" (click)="hacer(l, { tipo: 'nohay' })">No hay</button>
                      }
                    </div>
                  </section>
                } @else if (estadoDe(l) === 'sobra') {
                  <section tabindex="-1" class="rv-actual rv-actual-sobra">
                    <span class="rv-flecha">▶ REVISANDO · VINO DE MÁS</span>
                    <span class="rv-nombre">{{ l.product_name }}</span>
                    @if (l.sku) { <span class="rv-sku">SKU {{ l.sku }}</span> }
                    @if (l.substitutes_for) { <span class="rv-en-lugar"><i class="pi pi-sync" aria-hidden="true"></i> En lugar de {{ l.substitutes_for }} · lo cambió el surtidor</span> }
                    @if (l.removal_request; as rq) { <span class="rv-pide-quitar"><i class="pi pi-flag" aria-hidden="true"></i> {{ textoPideQuitar(rq) }}.</span> }
                    <span class="rv-sobra">Se pidieron {{ l.ordered }} y contaste {{ marca(l)!.vienen }}: sobran {{ cantidadTexto(sobran(l), l.unit) }}</span>
                    <!-- [MCP.73] La misma pregunta cuando vino de más; las respuestas son los dos botones de abajo. -->
                    @if (puedeQuedarse(l, marca(l))) { <span class="rv-pregunta">¿El cliente quiere los {{ cantidadTexto(marca(l)!.vienen, l.unit) }}?</span> }
                    <span class="rv-espera">{{ puedeQuedarse(l, marca(l)) ? 'Si no, devuélvele' : 'Devuélvele' }} {{ cantidadTexto(sobran(l), l.unit) }} al surtidor. Si contaste mal, {{ sePuedeEscanear(l) ? 'escanéalo' : 'búscalo' }} otra vez y vuelve a contar.</span>
                    @if (l.removal_request) { <button type="button" class="rv-btn rv-btn-sm rv-btn-mal" data-tecla="Alt+R" aria-keyshortcuts="Alt+R" (click)="quitarPedido(l)">Quitar del pedido</button> }
                    <button type="button" class="rv-btn rv-btn-ok" data-tecla="F4" aria-keyshortcuts="F4" (click)="hacer(l, { tipo: 'devuelto' })">Ya los devolví <i class="pi pi-check" aria-hidden="true"></i></button>
                    <!-- [MCP.46] Para que la venta no se pierda: el cliente se queda con lo de más y se cobra todo lo contado. -->
                    @if (puedeQuedarse(l, marca(l))) {
                      <button type="button" class="rv-btn" data-tecla="Alt+Q" aria-keyshortcuts="Alt+Q" (click)="hacer(l, { tipo: 'quedar' })">Se queda con lo de más</button>
                    }
                  </section>
                }
              } @else {
                <div class="rv-fin">
                  <b>Pedido revisado <i class="pi pi-check" aria-hidden="true"></i></b>
                  @if (faltantes().length) {
                    <span class="rv-aviso">No se cobra lo que no hubo:
                      @for (x of faltantes(); track x.line.key; let ult = $last) { {{ cantidadTexto(x.faltan, x.line.unit) }} de {{ x.line.product_name }}{{ ult ? '.' : ', ' }} }
                    </span>
                  } @else if (!quitados().length) {
                    <span>Todos los productos están bien.</span>
                  }
                  <!-- [MCP.55] Lo quitado se dice aparte: llegó, no se cobra y se devuelve. -->
                  @if (quitados().length) {
                    <span class="rv-aviso">Se quita del pedido y se devuelve al almacén:
                      @for (x of quitados(); track x.key; let ult = $last) { {{ cantidadTexto(marca(x)?.contado ?? 0, x.unit) }} de {{ x.product_name }}{{ ult ? '.' : ', ' }} }
                    </span>
                  }
                  <!-- [MCP.18] Lo que la CAJA deja por debajo de lo surtido lleva su porqué (ya viene «No venía en el carrito»). -->
                  @for (l of pidenMotivo(); track l.key) {
                    <div class="rv-motivo">
                      <b>{{ l.product_name }}</b>
                      <app-motivo-chips [opciones]="motivosCaja" [valor]="motivoDeLinea(l.key)" [idBase]="'rv-mot-' + $index"
                                        [etiqueta]="'Por qué no se cobra todo de ' + l.product_name" (cambio)="ponerMotivo(l.key, $event)"></app-motivo-chips>
                    </div>
                  }
                  <ng-container *ngTemplateOutlet="bloqueAgregar"></ng-container>
                  @if (esFolioDeSuite(d.order.code)) {
                    <button type="button" class="rv-btn" [disabled]="imprimiendo()" (click)="imprimirEtiqueta(d)">
                      <i class="pi pi-print" aria-hidden="true"></i> Imprimir la etiqueta del pedido
                    </button>
                  }
                  <!-- [MCP.78] Un producto duplicado sin clave de Kepler que tiene versión activa: se cambia por ella aquí mismo. -->
                  @for (l of porCambiar(); track l.key) {
                    <p class="rv-aviso-clave" role="status"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
                      «{{ l.product_name }}» es un producto duplicado, sin clave de Kepler: cámbialo por su versión activa, «{{ l.active_version?.product_name }}» (SKU {{ l.active_version?.sku }}). La cantidad y el precio no cambian.
                      <button type="button" class="rv-btn rv-btn-version" (click)="cambiarPorVersion(l)"><i class="pi pi-sync" aria-hidden="true"></i> Cambiar por su versión activa</button></p>
                  }
                  @for (l of marcadosParaCambiar(); track l.key) {
                    <p class="rv-items-tip" role="status"><i class="pi pi-sync" aria-hidden="true"></i>
                      «{{ l.product_name }}» se cobra como «{{ l.active_version?.product_name }}» (SKU {{ l.active_version?.sku }}).
                      <button type="button" class="rv-btn rv-btn-sm" (click)="deshacerCambioDeVersion(l)">Deshacer</button></p>
                  }
                  <!-- [MCP.40.2.2] Lo que no tiene clave de Kepler no se puede cobrar: se dice ANTES de terminar, cuando aún se puede quitar. -->
                  @if (puedeCobrarEnKepler && sinClaveKepler().length) {
                    <p class="rv-aviso-clave" role="status"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
                      {{ sinClaveKepler().length === 1 ? 'Un producto no tiene' : sinClaveKepler().length + ' productos no tienen' }} clave de Kepler: {{ nombresSinClave() }}.
                      Con {{ sinClaveKepler().length === 1 ? 'él' : 'ellos' }} no se puede cobrar en Kepler: quítalo del pedido o cobra este pedido a mano en Kepler.</p>
                  }
                  <button type="button" class="rv-btn rv-btn-ok" data-tecla="F4" aria-keyshortcuts="F4" [disabled]="trabajando() || motivosSinCompletar().length > 0" (click)="terminar(d)">
                    @if (trabajando()) { <i class="pi pi-spin pi-spinner" aria-hidden="true"></i> }
                    {{ puedeCobrarEnKepler ? 'Terminar la revisión y cobrar' : 'Terminar y seguir con el siguiente' }}
                  </button>
                </div>
              }

              </div>
              <aside class="rv-der" aria-label="Productos del pedido">
              <!-- [MCP.10.2] Lo que falta revisar se toca: el carrito no viene en el orden del pedido. -->
              <!-- [MCP.10.3] Pendientes arriba y lo revisado aparte: menos que leer y menos que bajar. -->
              @if (pendientesTotal() > 0) {
                <h2 class="rv-items-h">Por revisar · {{ filtrando() ? pendientesOtros().length + ' de ' + pendientesTotal() : pendientesTotal() }}</h2>
                @if (filtrando()) {
                  <p class="rv-items-tip">
                    {{ pendientesOtros().length ? 'Coinciden con «' + filtro().trim() + '».' : 'Ninguno de los que faltan coincide con «' + filtro().trim() + '»: presiona Enter para buscarlo en los otros pedidos.' }}
                    <button type="button" class="rv-limpiar" (click)="limpiarBusqueda()">Ver todos</button>
                  </p>
                } @else {
                  <p class="rv-items-tip">¿Tienes otro en la mano? Escanéalo o escríbelo arriba, o tócalo aquí. <span class="rv-solo-teclado">Con teclado: ↓ para bajar y Enter para contarlo.</span></p>
                }
                <ul class="rv-items">
                  @for (x of pendientesOtros(); track x.key) {
                    <li>
                      <button type="button" class="rv-item rv-item-tocar" (click)="elegir(x)">
                        <ng-container *ngTemplateOutlet="renglon; context: { $implicit: x }"></ng-container>
                        <i class="pi pi-chevron-right" aria-hidden="true"></i>
                      </button>
                    </li>
                  }
                </ul>
              }
              @if (revisadosLista().length) {
                <h2 class="rv-items-h">Ya revisados · {{ revisadosLista().length }}</h2>
                <ul class="rv-items">
                  @for (x of revisadosLista(); track x.key) {
                    <li class="rv-item" [class.rv-item-ok]="!noSeCobra(x)" [class.rv-item-no]="noSeCobra(x)">
                      <ng-container *ngTemplateOutlet="renglon; context: { $implicit: x }"></ng-container>
                      <!-- [MCP.55] Llegó pero ya no se quiere: se quita con su motivo, y se puede deshacer. -->
                      @if (puedeQuitarse(marca(x))) {
                        <button type="button" class="rv-btn rv-btn-sm" (click)="quitar(x)" [attr.aria-label]="'Quitar del pedido ' + x.product_name">Quitar del pedido</button>
                      } @else if (estadoDe(x) === 'quitado') {
                        <button type="button" class="rv-btn rv-btn-sm" (click)="noQuitar(x)" [attr.aria-label]="'No quitar ' + x.product_name">No quitar</button>
                      }
                    </li>
                  }
                </ul>
              }
              <ng-template #renglon let-x>
                <span class="rv-item-n">
                  @if (noSeCobra(x)) { <i class="pi pi-times" aria-hidden="true"></i> }
                  @else if (resuelto(marca(x))) { <i class="pi pi-check" aria-hidden="true"></i> }
                  {{ x.product_name }}{{ marca(x)?.despues && !resuelto(marca(x)) ? ' · esperando al surtidor' : '' }}
                  @if (x.sku) { <span class="rv-sku">SKU {{ x.sku }}</span> }
                  @else if (x.active_version && cambiarAVersion()[x.key]) { <span class="rv-sku">Se cobra como {{ x.active_version.product_name }} · SKU {{ x.active_version.sku }}</span> }
                  @else if (puedeCobrarEnKepler && estadoDe(x) !== 'quitado' && estadoDe(x) !== 'nohay') { <span class="rv-sin-clave"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> Sin clave de Kepler</span> }
                  @if (x.substitutes_for) { <span class="rv-en-lugar"><i class="pi pi-sync" aria-hidden="true"></i> En lugar de {{ x.substitutes_for }}</span> }
                  @if (x.removal_request && estadoDe(x) !== 'quitado') { <span class="rv-pide-quitar"><i class="pi pi-flag" aria-hidden="true"></i> {{ textoPideQuitar(x.removal_request) }}</span> }
                </span>
                <span class="rv-mono">{{ textoRenglon(x) }}</span>
              </ng-template>
              </aside>
              </div>
            }
          }
        </app-load-state>

        @if (otros().length) {
          <div class="rv-otros">
            <span>Otros pedidos por revisar (toca uno para cambiar):</span>
            <div class="rv-otros-fila">
              @for (p of otros(); track p.order_id) {
                <button type="button" class="rv-pill" (click)="abrir(p.order_id)">{{ p.customer_name || p.code }}</button>
              }
            </div>
          </div>
        }
      }
    </div>
    <!-- [MCP.77] D1: «Agregar un producto», el mismo bloque al final de la revisión y a la mitad (lo leído que no es del pedido). -->
    <ng-template #bloqueAgregar>
          <!-- [MCP.77] D1: el cliente quiere algo más o aceptó un cambio: se agrega con su motivo y su precio de Kepler. -->
          @if (agregados().length) {
            <div class="rv-agregados" role="group" aria-label="Productos agregados en caja">
              <span class="rv-aviso">Se agrega al pedido:</span>
              <ul class="rv-hits">
                @for (a of agregados(); track a.product_id; let i = $index) {
                  <li class="rv-agregado">
                    <span class="rv-hit-n">{{ cantidadTexto(a.contado, a.unit) }} de {{ a.product_name }}<small>{{ motivoAgregarTxt(a.motivo) }}</small></span>
                    <button type="button" class="rv-btn rv-btn-sm rv-btn-mal" (click)="quitarAgregado(i)" [attr.aria-label]="'Quitar ' + a.product_name + ' de lo agregado'">Quitar</button>
                  </li>
                }
              </ul>
            </div>
          }
          @if (agregando(); as ag) {
            <div class="rv-cambio" role="group" aria-label="Agregar un producto al pedido">
              @if (ag.elegido; as e) {
                @if (e.c.units.length > 1) {
                  <div class="rv-unidades" role="radiogroup" [attr.aria-label]="'Unidad de ' + e.c.product_name">
                    @for (u of e.c.units; track u.unit) {
                      <button type="button" role="radio" class="rv-unidad" [class.on]="u.unit === e.unit" [attr.aria-checked]="u.unit === e.unit"
                              (pointerdown)="$event.preventDefault()" (click)="unidadAgregar(u)">
                        {{ u.unit }}@if (u.factor > 1) { <small>de {{ u.factor }}</small> }@if (u.price != null) { <small>{{ u.price | currency:'MXN':'symbol-narrow':'1.2-2' }}</small> }
                      </button>
                    }
                  </div>
                }
                <!-- [MCP.77] D2: con «Sólo escáner», cada lectura suma lo que trae su código (pieza o caja); teclear sigue abajo. -->
                @if (modoEscaner()) {
                  <label class="rv-scan-l" for="rv-ag-lee"><i class="pi pi-barcode" aria-hidden="true"></i> Escanea cada {{ e.c.product_name }}: cada lectura suma</label>
                  <input id="rv-ag-lee" class="rv-scan-in" type="text" inputmode="none" autocomplete="off" enterkeyhint="done"
                         (keydown.enter)="leerAlAgregar($event)" (keydown.escape)="cancelarAgregar()" />
                  @if (ag.lectura; as lx) {
                    <p class="rv-scan-msg" [class.rv-scan-ok]="lx.tono === 'ok'" [class.rv-scan-warn]="lx.tono === 'warn'" role="status">
                      <i class="pi" [class.pi-check]="lx.tono === 'ok'" [class.pi-info-circle]="lx.tono === 'warn'" aria-hidden="true"></i><span>{{ lx.texto }}</span>
                    </p>
                  }
                }
                <label class="rv-pregunta" for="rv-ag-conteo">¿Cuántos de {{ e.c.product_name }} agregas? <small>en {{ unidadTexto(2, e.unit) }}</small></label>
                <input id="rv-ag-conteo" class="rv-conteo-in" type="text" autocomplete="off" enterkeyhint="done"
                       [attr.inputmode]="esPesable(e.unit) ? 'decimal' : 'numeric'" [value]="ag.texto"
                       (input)="alTeclearAgregar($event)" (keydown.enter)="guardarAgregado($event)" (keydown.escape)="cancelarAgregar()" />
                @if (errorAgregar(); as msg) { <p class="rv-scan-msg rv-scan-mal"><i class="pi pi-times" aria-hidden="true"></i><span>{{ msg }}</span></p> }
                <div class="rv-motivo">
                  <b>¿Por qué se agrega?</b>
                  <app-motivo-chips [opciones]="motivosAgregar" [valor]="ag.motivo" [idBase]="'rv-ag-mot'"
                                    [etiqueta]="'Por qué se agrega ' + e.c.product_name" (cambio)="motivoDeAgregar($event)"></app-motivo-chips>
                </div>
                <button type="button" class="rv-btn rv-btn-ok" [disabled]="!!errorAgregar() || !ag.texto.trim() || motivoAgregarIncompleto()" (click)="guardarAgregado($event)">Agregar al pedido</button>
              } @else {
                <label class="rv-scan-l" for="rv-ag-q"><i class="pi pi-plus" aria-hidden="true"></i> ¿Qué agregas al pedido?</label>
                <input id="rv-ag-q" class="rv-scan-in" type="text" [attr.inputmode]="modoEscaner() ? 'none' : 'search'" autocomplete="off" enterkeyhint="search"
                       placeholder="Escanéalo, escribe el SKU o el nombre" (keydown.enter)="buscarAgregar($event)" (keydown.escape)="cancelarAgregar()" />
                @if (ag.estado === 'buscando') {
                  <p class="rv-scan-msg"><i class="pi pi-spin pi-spinner" aria-hidden="true"></i><span>Buscando…</span></p>
                } @else if (ag.estado === 'error') {
                  <p class="rv-scan-msg rv-scan-warn"><i class="pi pi-info-circle" aria-hidden="true"></i><span>{{ ag.error }}</span></p>
                } @else if (ag.q && !ag.candidatos.length) {
                  <p class="rv-scan-msg"><i class="pi pi-info-circle" aria-hidden="true"></i><span>Nada coincide con «{{ ag.q }}» con precio en esta sucursal, o ya está en el pedido.</span></p>
                } @else if (ag.candidatos.length) {
                  <ul class="rv-hits">
                    @for (c of ag.candidatos; track c.product_id) {
                      <li>
                        <button type="button" class="rv-hit" (click)="elegirAgregar(c)">
                          <span class="rv-hit-n">{{ c.product_name }}<small>{{ c.sku ? 'SKU ' + c.sku : '' }}@if (c.units[0]; as u) { · {{ u.price != null ? (u.price | currency:'MXN':'symbol-narrow':'1.2-2') + ' / ' + u.unit + ' (precio de Kepler)' : u.unit }} }{{ c.stock_state === 'sin_dato' ? ' · existencia sin dato' : '' }}</small></span>
                          <span class="rv-hit-go">Agregar <i class="pi pi-arrow-right" aria-hidden="true"></i></span>
                        </button>
                      </li>
                    }
                  </ul>
                }
              }
              <button type="button" class="rv-btn rv-btn-sm" (click)="cancelarAgregar()">Cancelar</button>
            </div>
          } @else {
            <button type="button" class="rv-btn" (click)="abrirAgregar()"><i class="pi pi-plus" aria-hidden="true"></i> Agregar un producto</button>
          }
    </ng-template>
  `,
  styles: [`
    :host { display: block; container-type: inline-size; }
    .rv-page { max-width: 100rem; }
    .rv-oculto { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
    .rv-top { display: flex; align-items: center; gap: var(--sp-3); margin-bottom: var(--sp-3); }
    .rv-top-mid { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    /* [GP.RF.12] Cuatro niveles de letra (la auditoría contó hasta 9 a la vista): 40 el número que se cuenta,
       20 título y producto, 18 encabezados/estados/cliente/cantidad, 14 el texto. Antes también 16 y 13,
       que casi no se distinguían de 18 y 14 y diluían la jerarquía. Se subió, nada se achicó. */
    .rv-h1 { margin: 0; font-size: var(--fs-h2); font-weight: 800; line-height: 1.2; }
    .rv-h2 { margin: var(--sp-5) 0 var(--sp-2); font-size: var(--fs-lg); font-weight: 800; }
    .rv-sub { font-size: var(--fs-body); color: var(--text-muted); }
    .rv-folio, .rv-mono { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
    .rv-lug { margin-top: var(--sp-5); border-top: 1px solid var(--border-color); padding-top: var(--sp-3); }
    .rv-lug-tog { display: flex; align-items: baseline; gap: var(--sp-2); min-height: var(--tap-min); background: none; border: 0; padding: 0;
      color: var(--text-main); font-size: var(--fs-lg); font-weight: 800; cursor: pointer; }
    .rv-lug-tog:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; }
    .rv-lug-cuerpo { display: grid; gap: var(--sp-3); margin-top: var(--sp-2); }
    .rv-lug-err { color: var(--bad-soft-fg); display: flex; gap: var(--sp-2); align-items: center; }
    .rv-lug-niveles { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--sp-2); }
    .rv-lug-nivel { display: flex; flex-wrap: wrap; gap: var(--sp-1) var(--sp-3); align-items: baseline; padding: var(--sp-2) 0; border-bottom: 1px solid var(--border-color); }
    .rv-lug-n { font-weight: 800; }
    .rv-lug-codigos { display: flex; flex-wrap: wrap; gap: var(--sp-2); width: 100%; }
    .rv-lug-cod { padding: 0 var(--sp-2); border: 1px solid var(--border-color); border-radius: var(--r-md); }
    .rv-lug-alta { display: flex; flex-wrap: wrap; gap: var(--sp-2) var(--sp-3); align-items: center; }
    .rv-lug-cuantas { display: flex; gap: var(--sp-2); align-items: center; }
    .rv-lug-cuantas input { width: 4rem; min-height: var(--tap-min); padding: 0 var(--sp-2); border: 1px solid var(--border-color); border-radius: var(--r-md);
      background: var(--card-bg); color: var(--text-main); font-size: var(--fs-lg); text-align: center; }
    .rv-lug-cuantas input:focus-visible { outline: none; border-color: var(--action); }
    .rv-lugar { display: flex; align-items: center; gap: var(--sp-2); padding: var(--sp-2) var(--sp-3); margin-bottom: var(--sp-3);
      border-radius: var(--r-md); border: 1px solid var(--ok-fg); background: var(--ok-soft-bg); color: var(--ok-soft-fg); font-size: var(--fs-lg); }
    /* [MCP.54] El texto se lleva el ancho; «Ya lo acomodé» mide lo que su texto (el width:100% de .rv-btn aplastaba
       el aviso a una palabra por renglón) y en el teléfono baja a su propio renglón (ver @container). */
    .rv-lugar { flex-wrap: wrap; }
    .rv-lugar > span { flex: 1 1 14rem; }
    .rv-lugar > .rv-btn-sm { flex: none; width: auto; min-height: var(--tap-min); }
    .rv-lugar-sin { border-color: var(--info-fg); background: var(--info-soft-bg); color: var(--info-soft-fg); font-size: var(--fs-body); }
    .rv-banda { display: flex; align-items: center; gap: var(--sp-2); padding: var(--sp-2) var(--sp-3); margin-bottom: var(--sp-3);
      border-radius: var(--r-md); border: 1px solid var(--warn-fg); color: var(--warn-soft-fg); font-size: var(--fs-body); } /* [GP.RF.13] texto: el tono para texto (el de relleno no llega a 4.5:1). */
    .rv-volver { min-width: var(--tap-min); min-height: var(--tap-min); border: 1px solid var(--border-color); border-radius: var(--r-md);
      background: var(--card-bg); color: var(--text-main); cursor: pointer; font-size: var(--fs-lg); }
    .rv-lista { display: flex; flex-direction: column; gap: var(--sp-2); }
    /* [MCP.14] El vendedor encabeza su grupo de pedidos. */
    .rv-grupo { display: flex; align-items: center; gap: var(--sp-2); margin: var(--sp-3) 0 0; font-size: var(--fs-lg); font-weight: 800; color: var(--text-main); }
    /* [MCP.24] Un día a la vez; lo de otros días, aparte y por día; el vendedor, arriba. */
    .rv-dias { display: flex; align-items: center; gap: var(--sp-2); flex-wrap: wrap; }
    .rv-atras { display: flex; flex-direction: column; gap: var(--sp-2); padding: var(--sp-2) var(--sp-3); border: 1px solid var(--warn-fg);
      border-radius: var(--r-md); background: var(--card-bg); }
    .rv-atras-t { margin: 0; display: flex; align-items: center; gap: var(--sp-2); font-size: var(--fs-body); font-weight: 700; color: var(--text-main); }
    .rv-atras-t i { color: var(--text-muted); }
    .rv-atras-dias { display: flex; flex-wrap: wrap; gap: var(--sp-1); }
    .rv-atras-d { min-height: var(--tap-min); padding: 0 var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-pill);
      background: var(--card-bg); color: var(--text-main); font: inherit; font-size: var(--fs-body); font-weight: 600; cursor: pointer; font-variant-numeric: tabular-nums; }
    .rv-atras-d:hover { background: var(--surface-hover); }
    .rv-atras-d:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .rv-grupo:first-child { margin-top: 0; }
    .rv-grupo-n { font-weight: 500; color: var(--text-muted); }
    .rv-card { display: flex; flex-direction: column; gap: var(--sp-1); width: 100%; text-align: left; cursor: pointer;
      padding: var(--sp-4); border: 1px solid var(--border-color); border-radius: var(--r-lg); background: var(--card-bg); color: var(--text-main); }
    .rv-card:hover { background: var(--surface-hover); }
    .rv-card-atrasado { border-left: 4px solid var(--warn-fg); }
    .rv-atraso { display: inline-flex; align-items: center; gap: var(--sp-1); align-self: flex-start; font-size: var(--fs-body); font-weight: 800; color: var(--warn-soft-fg); }
    .rv-card-r1 { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-2); }
    .rv-cliente { font-size: var(--fs-lg); line-height: 1.2; }
    .rv-card-r2 { display: flex; flex-wrap: wrap; gap: var(--sp-1) var(--sp-3); font-size: var(--fs-body); color: var(--text-muted); }
    .rv-card-go { align-self: flex-end; font-weight: 800; font-size: var(--fs-lg); color: var(--action); }
    .rv-chip { border-radius: var(--r-pill); padding: var(--sp-1) var(--sp-3); font-size: var(--fs-body); font-weight: 800; white-space: nowrap; }
    .rv-chip-warn { background: var(--warn-soft-bg); color: var(--warn-soft-fg); }
    .rv-chip-nota { display: inline-flex; align-items: center; gap: var(--sp-1); background: var(--surface-2); color: var(--text-main); font-weight: 700; }
    .rv-nota { display: flex; align-items: baseline; gap: var(--sp-2); margin: 0 0 var(--sp-3); padding: var(--sp-2) var(--sp-3);
      border-left: 3px solid var(--border-color); color: var(--text-main); font-size: var(--fs-body); line-height: 1.4; white-space: pre-line; overflow-wrap: anywhere; }
    .rv-nota .pi { color: var(--text-muted); }
    .rv-hechos { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-1); }
    .rv-hecho { display: flex; justify-content: space-between; flex-wrap: wrap; gap: var(--sp-2); padding: var(--sp-2) var(--sp-3);
      border-radius: var(--r-md); background: var(--ok-soft-bg); color: var(--ok-soft-fg); font-size: var(--fs-body); }
    .rv-hecho-b { width: 100%; min-height: 3rem; align-items: center; border: 0; font-family: inherit; text-align: left; cursor: pointer; }
    .rv-hecho-b:focus-visible { outline: 3px solid var(--focus-ring); outline-offset: 2px; }
    .rv-prog { display: flex; align-items: center; gap: var(--sp-3); flex-wrap: wrap; margin-bottom: var(--sp-3); }
    .rv-barra { flex: 1; min-width: 7rem; height: 0.75rem; background: var(--surface-border); border-radius: var(--r-pill); overflow: hidden; }
    .rv-barra span { display: block; height: 100%; background: var(--ok-fg); transition: width 250ms ease; }
    .rv-prog b { font-size: var(--fs-lg); white-space: nowrap; }
    .rv-actual { display: flex; flex-direction: column; gap: var(--sp-3); padding: var(--sp-4); border: 4px solid var(--info-fg);
      border-radius: var(--r-xl); background: var(--info-soft-bg); margin-bottom: var(--sp-3); }
    .rv-actual-falta { border-color: var(--warn-fg); background: var(--warn-soft-bg); }
    .rv-actual-sobra { border-color: var(--action); background: var(--card-bg); }
    /* [GP.RF.13] Sobre el azul claro de la tarjeta, --info-fg daba 4.24:1 (medido); --info-soft-fg, 7.15. */
    .rv-flecha { font-size: var(--fs-body); font-weight: 800; letter-spacing: .02em; color: var(--info-soft-fg); }
    /* [GP.RF.13] texto: el tono para texto (el de relleno no llega a 4.5:1). */ .rv-actual-falta .rv-flecha { color: var(--warn-soft-fg); }
    .rv-actual-sobra .rv-flecha { color: var(--action); }
    .rv-nombre { font-size: var(--fs-h2); font-weight: 800; line-height: 1.2; }
    /* [VTK.15] El SKU siempre a la vista: con él se busca en Kepler al cobrar. */
    .rv-sku { display: block; font-family: var(--font-mono); font-size: var(--fs-body); font-weight: 600; color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .rv-item .rv-sku { font-size: var(--fs-body); font-weight: 500; }
    /* [MCP.13] El surtidor puso este producto en lugar de otro que no hubo. */
    .rv-pide-quitar { display: inline-flex; align-items: center; gap: var(--sp-1); font-size: var(--fs-body); font-weight: 700; color: var(--warn-soft-fg); }
    .rv-sin-clave { display: inline-flex; align-items: center; gap: var(--sp-1); font-size: var(--fs-body); font-weight: 700; color: var(--warn-soft-fg); }
    .rv-btn-version { margin-left: var(--sp-2); }
    .rv-aviso-clave { margin: 0; padding: var(--sp-2) var(--sp-3); border-radius: var(--radius-md); background: var(--warn-soft-bg); color: var(--warn-soft-fg); font-weight: 600; }
    .rv-en-lugar { display: inline-flex; align-items: center; gap: var(--sp-1); font-size: var(--fs-body); font-weight: 700; color: var(--info-fg); }
    .rv-cant, .rv-pregunta { font-size: var(--fs-lg); font-weight: 700; }
    .rv-falta { font-size: var(--fs-lg); font-weight: 800; color: var(--warn-soft-fg); }
    .rv-sobra { font-size: var(--fs-lg); font-weight: 800; color: var(--action); }
    .rv-hay { font-size: var(--fs-body); font-weight: 700; color: var(--ok-soft-fg); }
    .rv-hay-no { color: var(--text-muted); }
    .rv-espera { font-size: var(--fs-lg); font-weight: 800; color: var(--text-main); }
    .rv-btn { display: flex; align-items: center; justify-content: center; gap: var(--sp-2); min-height: 3.5rem; width: 100%;
      padding: 0 var(--sp-4); border-radius: var(--r-lg); border: 2px solid var(--border-color); background: var(--card-bg);
      color: var(--text-main); font-size: var(--fs-lg); font-weight: 800; cursor: pointer; }
    .rv-btn:focus-visible, .rv-card:focus-visible, .rv-pill:focus-visible, .rv-volver:focus-visible, .rv-item-tocar:focus-visible {
      outline: 3px solid var(--focus-ring); outline-offset: 2px; }
    .rv-btn[data-tecla]::after { content: attr(data-tecla); padding: 0 var(--sp-2); border: 1px solid currentColor; border-radius: var(--r-md);
      font-family: var(--font-mono); font-size: var(--fs-sm); font-weight: 600; white-space: nowrap; }
    @media (pointer: coarse) { .rv-btn[data-tecla]::after { content: none; } }
    .rv-btn:disabled { cursor: not-allowed; opacity: .6; }
    /* [GP.RF.13] «Está bien» llevaba blanco sobre --ok-fg: 3.30:1 (medido en el navegador). Con --ok-soft-fg, 7.13. */
    .rv-btn-ok { background: var(--ok-soft-fg); border-color: var(--ok-soft-fg); color: var(--card-bg); }
    .rv-btn-sm { min-height: 3.25rem; font-size: var(--fs-body); }
    .rv-btn-mal { color: var(--bad-fg); border-color: var(--bad-border); }
    .rv-btn-atras { width: auto; align-self: flex-start; min-height: 3.25rem; font-size: var(--fs-body); margin-bottom: var(--sp-3); }
    .rv-btns3 { display: grid; grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr)); gap: var(--sp-2); }
    /* [MCP.42] La cantidad se TECLEA: casilla grande, con número de caja de cobro, sin flechas. */
    .rv-pregunta small { font-size: var(--fs-body); font-weight: 600; color: var(--text-muted); }
    .rv-conteo-in { min-height: 4.5rem; width: 100%; padding: 0 var(--sp-4); border: 2px solid var(--border-color); border-radius: var(--r-lg);
      background: var(--card-bg); color: var(--text-main); font-family: var(--font-mono); font-size: var(--fs-display); font-weight: 700; text-align: center; }
    .rv-conteo-in:focus-visible { outline: none; border-color: var(--action); }
    .rv-conteo-in[aria-invalid='true'] { border-color: var(--bad-fg); }
    .rv-conteo-tip { margin: 0; font-size: var(--fs-body); color: var(--text-muted); }
    /* [MCP.46] El panel de «Cambiar por otro producto», dentro de la tarjeta del faltante. */
    .rv-cambio { display: grid; gap: var(--sp-3); padding: var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-lg); background: var(--card-bg); }
    /* [MCP.49][MCP.50] La unidad en que viene: botones grandes, la elegida con el color de acción. */
    .rv-unidades { display: flex; flex-wrap: wrap; gap: var(--sp-2); }
    .rv-unidad { display: inline-flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; min-width: 6rem;
      min-height: var(--tap-min); padding: var(--sp-2) var(--sp-3); border: 2px solid var(--border-color); border-radius: var(--r-lg);
      background: var(--card-bg); color: var(--text-main); font-weight: 800; font-size: var(--fs-body); cursor: pointer; }
    .rv-unidad small { font-weight: 500; font-size: var(--fs-sm); color: var(--text-muted); }
    .rv-unidad.on { border-color: var(--action); box-shadow: inset 0 0 0 1px var(--action); }
    .rv-unidad:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; }
    .rv-fin { display: flex; flex-direction: column; gap: var(--sp-2); align-items: stretch; text-align: center; padding: var(--sp-4);
      border-radius: var(--r-xl); background: var(--ok-soft-bg); color: var(--ok-soft-fg); margin-bottom: var(--sp-3); font-size: var(--fs-body); }
    .rv-fin b { font-size: var(--fs-lg); }
    .rv-aviso { color: var(--bad-fg); font-weight: 800; font-size: var(--fs-lg); }
    /* [MCP.18] El porqué de lo que la caja no cobra, uno por producto. */
    .rv-motivo { align-self: stretch; text-align: left; padding-top: var(--sp-2); border-top: 1px solid var(--border-color); }
    .rv-items { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-2); }
    .rv-item { display: flex; justify-content: space-between; align-items: center; gap: var(--sp-3); padding: var(--sp-2) var(--sp-3);
      border-radius: var(--r-md); border: 1px solid var(--border-color); color: var(--text-muted); font-size: var(--fs-body); }
    .rv-item-n { flex: 1; min-width: 0; }
    .rv-item-ok { border-color: transparent; background: var(--ok-soft-bg); color: var(--ok-soft-fg); }
    .rv-item-no { border-color: transparent; background: var(--bad-soft-bg); color: var(--bad-soft-fg); }
    /* [MCP.55] Con «Quitar del pedido» en la fila: el nombre se lleva el ancho, la cantidad no se parte y el botón
       mide lo que su texto (el width:100% de .rv-btn aplastaba el nombre a una palabra por renglón). */
    .rv-item { flex-wrap: wrap; }
    .rv-item-n { flex: 1 1 14rem; }
    .rv-item > .rv-mono { flex: none; white-space: nowrap; font-weight: 700; }
    .rv-item > .rv-btn-sm { flex: none; width: auto; min-height: var(--tap-min); }
    /* [MCP.10.2] Lo que falta revisar es un botón: se toca el que se tiene en la mano. */
    .rv-items-tip { margin: 0 0 var(--sp-2); font-size: var(--fs-body); font-weight: 700; color: var(--text-main); }
    .rv-item-tocar { width: 100%; min-height: var(--tap-min); text-align: left; cursor: pointer; border-width: 2px;
      background: var(--card-bg); color: var(--text-main); font-family: inherit; }
    .rv-item-tocar:hover { background: var(--surface-hover); }
    .rv-item-tocar .pi-chevron-right { color: var(--text-muted); }
    .rv-actual { scroll-margin-top: var(--sp-6); }
    .rv-items-h { margin: var(--sp-4) 0 var(--sp-1); font-size: var(--fs-lg); font-weight: 800; color: var(--text-main); }
    /* [MCP.10.3] El campo del lector. Sin foco se pone ámbar y lo dice: el escáner escribiría en ningún lado. */
    .rv-scan { display: flex; flex-direction: column; gap: var(--sp-1); margin-bottom: var(--sp-3); scroll-margin-top: var(--sp-6); }
    .rv-agregados { display: flex; flex-direction: column; gap: var(--sp-1); }
    .rv-agregado { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-2); }
    .rv-scan-cab { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-2); flex-wrap: wrap; }
    .rv-modo { display: inline-flex; align-items: center; gap: var(--sp-1); min-height: var(--tap-min); padding: 0 var(--sp-3); border: 1px solid var(--border-color);
      border-radius: var(--r-md); background: transparent; color: var(--text-main); font-size: var(--fs-body); cursor: pointer; }
    .rv-modo[aria-pressed='true'] { border-color: var(--action); color: var(--action); font-weight: 700; }
    .rv-scan-l { display: flex; align-items: center; gap: var(--sp-2); font-size: var(--fs-body); font-weight: 700; color: var(--text-main); }
    .rv-scan-in { min-height: var(--tap-min); padding: 0 var(--sp-3); border: 2px solid var(--border-color); border-radius: var(--r-md);
      background: var(--card-bg); color: var(--text-main); font-family: var(--font-mono); font-size: var(--fs-lg); }
    /* Sin el anillo naranja global de los campos (David, 2026-11-09): el foco del lector se marca con el borde
       oscuro, por dentro. El foco sigue a la vista (pre-vuelo 6), sólo que sin sombra alrededor. */
    .rv-scan-in:focus { outline: none !important; }
    .rv-scan-in:focus-visible { border-color: var(--text-main); box-shadow: inset 0 0 0 1px var(--text-main); }
    .rv-scan-off { display: none; font-size: var(--fs-body); font-weight: 700; color: var(--warn-soft-fg); cursor: pointer; }
    .rv-scan:not(:focus-within) .rv-scan-off { display: block; }
    .rv-scan:not(:focus-within) .rv-scan-in { border-color: var(--warn-fg); }
    /* [MCP.42] Mientras se cuenta, el foco está (a propósito) en la casilla de la cantidad: no es un lector perdido. */
    .rv-scan.rv-contando .rv-scan-off { display: none; }
    .rv-scan.rv-contando .rv-scan-in { border-color: var(--border-color); }
    .rv-scan-msg { display: flex; align-items: center; gap: var(--sp-2); margin: 0; font-size: var(--fs-lg); font-weight: 800; color: var(--text-main); }
    .rv-scan-ok { color: var(--ok-soft-fg); }
    .rv-scan-warn { color: var(--warn-soft-fg); }
    .rv-scan-mal { color: var(--bad-fg); }
    .rv-scan-sin { display: flex; align-items: center; gap: var(--sp-2); margin: 0; font-size: var(--fs-body); color: var(--text-muted); }
    /* [MCP.33] El campo de la etiqueta del pedido, en la lista: mismo campo que el del producto. */
    .rv-etq-scan { display: flex; flex-direction: column; gap: var(--sp-1); margin: var(--sp-2) 0 var(--sp-3); }
    /* [MCP.32] «Etiqueta» en el encabezado del pedido: secundario, a la derecha. */
    .rv-etq { margin-left: auto; flex: none; width: auto; }
    /* [MCP.31] La instrucción que reemplaza a «Está bien». */
    .rv-escanea { display: flex; align-items: center; gap: var(--sp-2); font-weight: 700; }
    /* En celular no hay lector que se pierda: ahí el campo es un buscador y no se le exige el foco. */
    @media (pointer: coarse) {
      .rv-scan:not(:focus-within) .rv-scan-off { display: none; }
      .rv-scan:not(:focus-within) .rv-scan-in { border-color: var(--border-color); }
    }
    .rv-hits { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-2); }
    .rv-hit { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3); width: 100%; min-height: var(--tap-min);
      padding: var(--sp-2) var(--sp-3); text-align: left; cursor: pointer; border: 2px solid var(--border-color); border-radius: var(--r-md);
      background: var(--card-bg); color: var(--text-main); font-family: inherit; font-size: var(--fs-body); }
    .rv-hit:hover { background: var(--surface-hover); }
    .rv-hit:focus-visible, .rv-limpiar:focus-visible { outline: 3px solid var(--focus-ring); outline-offset: 2px; }
    .rv-hit-n { flex: 1; min-width: 0; font-weight: 800; }
    .rv-hit-n small { display: block; font-weight: 500; color: var(--text-muted); }
    .rv-hit-go { font-weight: 800; color: var(--action); white-space: nowrap; }
    .rv-limpiar { margin-left: var(--sp-2); min-height: var(--tap-min); padding: 0 var(--sp-3); border: 1px solid var(--border-color);
      border-radius: var(--r-pill); background: var(--card-bg); color: var(--text-main); font-family: inherit; font-size: var(--fs-body); font-weight: 700; cursor: pointer; }
    .rv-otros { display: flex; flex-direction: column; gap: var(--sp-2); margin-top: var(--sp-4); font-size: var(--fs-body); color: var(--text-muted); }
    .rv-otros-fila { display: flex; flex-wrap: wrap; gap: var(--sp-2); }
    .rv-pill { min-height: var(--tap-min); padding: 0 var(--sp-4); border-radius: var(--r-pill); border: 2px solid var(--border-color);
      background: var(--card-bg); color: var(--text-main); font-size: var(--fs-body); font-weight: 700; cursor: pointer; }
    /* Angosto (teléfono o panel con el menú abierto): el nombre baja un escalón y los tres botones se apilan. */
    @container (max-width: 30rem) {
      .rv-nombre { font-size: var(--fs-lg); }
      .rv-btns3 { grid-template-columns: minmax(0, 1fr); }
      .rv-actual { padding: var(--sp-3); }
      /* [MCP.55] En el teléfono, «Quitar del pedido» baja a su propio renglón, a todo lo ancho, para el pulgar. */
      .rv-item > .rv-btn-sm, .rv-lugar > .rv-btn-sm { flex-basis: 100%; }
    }
    /* [MCP.57] La pantalla usa el ancho de la computadora (antes, una franja de 46rem). Lo que se lee o se escribe de
       corrido conserva un ancho cómodo; lo que crece son las listas. */
    .rv-ir { display: flex; flex-wrap: wrap; gap: var(--sp-2); }
    .rv-ir .rv-btn-sm { width: auto; min-height: max(2.75rem, var(--tap-min)); }
    .rv-etq-scan, .rv-fin { max-width: 60rem; }
    .rv-dos, .rv-izq, .rv-der { min-width: 0; }
    @media (pointer: coarse) { .rv-solo-teclado { display: none; } }
    @container (max-width: 48rem) { .rv-top { flex-wrap: wrap; } .rv-top-mid { flex: 1 1 14rem; } }
    @container (min-width: 60rem) {
      .rv-lista { display: grid; grid-template-columns: repeat(auto-fill, minmax(24rem, 1fr)); }
      .rv-grupo { grid-column: 1 / -1; }
      .rv-dos { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); gap: var(--sp-5); align-items: start; }
      .rv-izq { position: sticky; top: var(--sp-3); }
      .rv-der .rv-items-h:first-child { margin-top: 0; }
      .rv-dos:has(> .rv-der:empty) { grid-template-columns: minmax(0, 60rem); }
      app-cobrar-kepler { display: block; max-width: 60rem; }
      .rv-fin ~ .rv-btn { max-width: 60rem; }
    }
    @media (prefers-reduced-motion: reduce) { .rv-barra span { transition: none; } }
  `],
})
export class AlmacenRevisionPreventaComponent implements OnInit {
  private readonly api = inject(PresaleReviewService);
  /** `[MCP.36]` Imprime la etiqueta con la liga del pedido en el QR (o con el folio solo, si la liga no llegó). */
  private readonly etiquetas = inject(EtiquetaPedidoService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly toast = inject(MessageService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly zone = inject(NgZone);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly uso = inject(UsoService);
  /**
   * `[MCP.40.3.1]` La clave EXPLÍCITA: el servidor va sin god-mode (`@SinGodMode`), así que a un administrador sin la
   * clave no se le ofrece un panel que le contestaría 403.
   */
  readonly puedeCobrarEnKepler = inject(PermissionsService).hasExplicit(Permission.PREVENTA_COBRAR_EN_KEPLER);
  /** `[MCP.71]` La encargada que abre la caja de la ruta. Explícita por lo mismo: el servidor va sin god-mode. */
  readonly puedeAbrirCaja = inject(PermissionsService).hasExplicit(Permission.PREVENTA_ABRIR_CAJA_KEPLER);

  // ── [MCP.54] Lugares de espera: N1 piso (lleva caja), N2–N3 repisa (va en bolsa) ─────────────────────────────
  /** Quien administra las ubicaciones (D-54.5: Gerencia) da de alta; los demás sólo ven. */
  /** `[MCP.57]` Historial y reimpresión de tickets viven en Comercial › Tickets de venta: sin su clave no se ofrecen. */
  readonly puedeVerTickets = inject(PermissionsService).has(Permission.COMMERCIAL_TICKETS_VER);
  /** `[MCP.57]` El folio escaneado que no está en la lista: se busca su ticket. */
  readonly folioFuera = signal<string | null>(null);
  readonly puedeDarDeAltaLugares = inject(PermissionsService).has(Permission.ALMACEN_UBICACIONES_GESTIONAR);
  readonly verLugares = signal(false);
  readonly lugares = signal<{ estado: 'cargando' | 'listo' | 'error'; error?: string; niveles: ReturnType<typeof nivelesDeEspera> } | null>(null);
  readonly altaNivel = signal<1 | 2 | 3>(1);
  readonly altaTexto = signal('1');
  readonly altaConfirmar = signal(false);
  readonly dandoDeAlta = signal(false);
  readonly altaCuantas = computed(() => cuantasValidas(this.altaTexto()));
  readonly opcionesNivel = [
    { value: '1', label: 'N1 · piso' },
    { value: '2', label: 'N2 · repisa' },
    { value: '3', label: 'N3 · repisa' },
  ];
  readonly sinLugares = computed(() => (this.lugares()?.niveles ?? []).every((n) => !n.lugares.length));

  alternarLugares(): void {
    const abrir = !this.verLugares();
    this.verLugares.set(abrir);
    if (abrir) this.cargarLugares();
  }

  cargarLugares(): void {
    this.lugares.set({ estado: 'cargando', niveles: this.lugares()?.niveles ?? [] });
    this.api.places().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => this.lugares.set({ estado: 'listo', niveles: nivelesDeEspera(r.data) }),
      error: (e) => this.lugares.set({ estado: 'error', error: mensaje(e, 'No se pudieron cargar los lugares de espera.'), niveles: [] }),
    });
  }

  /** Primer toque: pide confirmar (dar de alta no se deshace desde aquí). Segundo: los da de alta. */
  darDeAltaLugares(): void {
    const n = this.altaCuantas();
    if (n === null || this.dandoDeAlta()) return;
    if (!this.altaConfirmar()) { this.altaConfirmar.set(true); return; }
    this.dandoDeAlta.set(true);
    this.api.addPlaces(this.altaNivel(), n).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.dandoDeAlta.set(false);
        this.altaConfirmar.set(false);
        this.lugares.set({ estado: 'listo', niveles: nivelesDeEspera(r.data) });
        const t = `Se dieron de alta en N${this.altaNivel()}: ${(r.added ?? []).join(', ')}. Ponle a cada lugar su letrero con ese código.`;
        this.toast.add({ severity: 'success', summary: t, life: 9000 });
        this.anuncio.set(t);
      },
      error: (e) => {
        this.dandoDeAlta.set(false);
        this.altaConfirmar.set(false);
        this.toast.add({ severity: 'error', summary: mensaje(e, 'No se pudieron dar de alta los lugares.'), life: 8000 });
      },
    });
  }
  /** `[GP.RF.42]` Cuándo se abrió el pedido y si la revisión venía guardada: dos causas candidatas de un rechazo. */
  private abiertoEn = 0;
  private retomado = false;
  private readonly escanerInput = viewChild<ElementRef<HTMLInputElement>>('escaner');
  /** `[MCP.33]` Por qué no se abrió lo escaneado en el campo de la etiqueta (lista). */
  readonly avisoEtiqueta = signal<string | null>(null);
  /** `[MCP.32]` Mientras se arma la etiqueta (el QR se baja la primera vez): un toque, una impresión. */
  readonly imprimiendo = signal(false);
  /**
   * `[MCP.77.4]` La etiqueta del pedido recién revisado espera al cobro para salir en el mismo envío que el ticket (el dev,
   * 2026-12-21: «quiero que salgan al mismo tiempo»). Sólo para quien cobra aquí; quien no cobra la recibe al terminar (MCP.51).
   * `papel` es `null` mientras se arma (la liga tarda hasta 4 s): si se cobra antes, la etiqueta sale sola al dejar el pedido.
   */
  readonly etiquetaParaCobro = signal<{ orderId: string; datos: DatosEtiquetaPedido; papel: PapelExtra | null } | null>(null);
  readonly sePuedeEscanear = sePuedeEscanear;
  readonly cuentaPiezaPorPieza = cuentaPiezaPorPieza;
  readonly puedeQuitarse = puedeQuitarse;
  readonly preguntaCantidad = preguntaCantidad;
  readonly textoPideQuitar = textoPideQuitar;
  /** `[MCP.55]` Lo que se quitó del pedido aunque llegó. */
  readonly quitados = computed(() => (this.detalle()?.lines ?? []).filter((l) => this.progreso().marcas[l.key]?.estado === 'quitado'));

  /**
   * `[MCP.55]` «Quitar del pedido»: llegó pero ya no se quiere. Se marca con el motivo que casi siempre es
   * («Lo pidió quitar el vendedor o el cliente»), que se puede cambiar abajo antes de terminar. Se deshace con
   * «No quitar» o con «Anterior».
   */
  quitar(l: PresaleReviewLine): void {
    if (!puedeQuitarse(this.marca(l))) return;
    this.hacer(l, { tipo: 'quitar' });
    this.alQuitar(l);
  }

  /** `[MCP.65]` El renglón que se va a quitar en cuanto se cuente (el vendedor pidió quitarlo). */
  readonly porQuitar = signal<string | null>(null);

  /** Se guarda con el avance: si la página se recarga a medio conteo, el producto se sigue quitando. */
  marcarPorQuitar(key: string | null): void {
    this.porQuitar.set(key);
    this.guardarAvance();
  }

  textoPorQuitar(l: PresaleReviewLine): string {
    if (!cuentaPiezaPorPieza(l)) return 'Se va a quitar: escanéalo y escribe cuántos devuelves. No se cobra.';
    return this.marca(l)?.contado
      ? 'Se va a quitar: escanea las demás piezas que devuelves. Si ya no hay más, «Quitar del pedido».'
      : 'Se va a quitar: escanea cada pieza que devuelves. No se cobra.';
  }

  /**
   * `[MCP.65]` «Quitar del pedido» en la tarjeta del producto que el vendedor pidió quitar (David, 2026-12-16). Ya contado,
   * se quita en el acto; si no, pide cuántos se devuelven y se quita con ese mismo Enter. Se sigue contando: lo contado es lo
   * que regresa al almacén, y el servidor lo exige (`[MCP.55]`).
   */
  quitarPedido(l: PresaleReviewLine): void {
    if (!l.removal_request) return;
    this.marcarPorQuitar(l.key);
    if (this.quitarSiYaSeConto(l)) return;
    this.elegido.set(l.key);
    if (!cuentaPiezaPorPieza(l)) this.abrirConteo(l, 'busqueda');
    else this.listoParaEscanear();
    this.anuncio.set(`${l.product_name}: se va a quitar. ${cuentaPiezaPorPieza(l) ? 'Escanea cada pieza que devuelves.' : 'Escribe cuántos devuelves.'}`);
  }

  /** `conElConteo`: se quita con el mismo Enter (o la misma última pieza) que lo contó, y «Anterior» deshace los dos juntos. */
  private quitarSiYaSeConto(l: PresaleReviewLine, conElConteo = false): boolean {
    if (this.porQuitar() !== l.key || !((this.marca(l)?.contado ?? 0) > 0)) return false;
    this.porQuitar.set(null);
    this.hacer(l, { tipo: 'quitar_pedido', conElConteo });
    if (this.estadoDe(l) !== 'quitado') return false;
    this.alQuitar(l);
    return true;
  }

  private alQuitar(l: PresaleReviewLine): void {
    // [MCP.56] Si el vendedor lo pidió, lo que dijo viaja como nota del motivo.
    if (!this.motivosLinea()[l.key]) this.ponerMotivo(l.key, motivoAlQuitar(l.removal_request, NOTA_MOTIVO_MAX));
    const t = `${l.product_name}: se quita del pedido. No se cobra; devuelve ${cantidadTexto(this.marca(l)?.contado ?? 0, l.unit)} al almacén.`;
    this.avisoEscaneo.set(null); // «2 de 3, escanea la siguiente» ya no aplica.
    this.anuncio.set(t);
    this.toast.add({ severity: 'info', summary: t, life: 6000 });
  }

  /** `[MCP.55]` Deshace «Quitar del pedido»: vuelve a lo que se contó. */
  noQuitar(l: PresaleReviewLine): void {
    const m = this.marca(l);
    if (m?.estado !== 'quitado' || m.contado == null) return;
    // Pieza por pieza, el servidor exige los escaneos: se conservan.
    this.hacer(l, { tipo: 'contar', vienen: m.contado, por: m.por ?? 'busqueda', escaneos: m.escaneos });
  }
  /** `[MCP.54]` Dónde dejar el último pedido revisado: se queda a la vista hasta el siguiente cierre. */
  readonly ultimoLugar = signal<{ folio: string; texto: string; conLugar: boolean } | null>(null);
  readonly esFolioDeSuite = esFolioDeSuite;

  readonly bandeja = signal<PresaleReviewInboxResponse | null>(null);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly cargadoEn = signal<Date | null>(null);
  readonly anuncio = signal('');

  readonly abierto = signal<string | null>(null);
  readonly detalle = signal<PresaleReviewDetail | null>(null);
  readonly cargandoDetalle = signal(false);
  readonly errorDetalle = signal<string | null>(null);
  readonly trabajando = signal(false);
  readonly progreso = signal<ProgresoPedido>({ marcas: {}, hist: [] });
  /** El − / + abierto sobre el producto actual. */
  /** `[MCP.42]` El producto ya identificado que se está contando: lo tecleado (vacío al abrir) y cómo se identificó. */
  readonly editando = signal<{ key: string; texto: string; por: Identificacion } | null>(null);
  readonly esPesable = esPesable;
  private readonly conteoInput = viewChild<ElementRef<HTMLInputElement>>('conteo');
  /** `[MCP.10.2]` El producto que la cajera tocó en la lista; `null` = el que sigue en el pedido. */
  readonly elegido = signal<string | null>(null);
  /** `[MCP.10.3]` Qué pasó con el último escaneo, junto al campo del lector. */
  readonly avisoEscaneo = signal<{ tono: 'ok' | 'info' | 'warn' | 'mal'; texto: string } | null>(null);
  /** `[MCP.10.3]` Lo que se va escribiendo en el buscador (filtra «Por revisar»). */
  readonly filtro = signal('');
  /** `[MCP.10.3]` Lo que no es de este pedido, buscado en los otros por revisar de la sucursal. */
  readonly otrosPedidos = signal<{ estado: 'buscando' | 'listo' | 'error'; q: string; hits: PresaleReviewSearchHit[]; truncated: boolean } | null>(null);
  /** `[MCP.10.3]` Al abrir desde «está en otro pedido», lo que hay que volver a buscar ahí. */
  private buscarAlAbrir: string | null = null;

  readonly porRevisar = computed<PresaleReviewInboxRow[]>(() => (this.bandeja()?.data ?? []).filter((p) => p.state === 'por_revisar'));
  readonly revisados = computed<PresaleReviewInboxRow[]>(() => (this.bandeja()?.data ?? []).filter((p) => p.state === 'revisado'));
  // ── [MCP.24] Un día a la vez (el día en que se SURTIÓ, hora de México) y por vendedor ──
  // `porRevisar` sigue siendo TODO lo pendiente: de ahí salen las métricas y la búsqueda en otros pedidos.
  readonly pestana = signal<'ayer' | 'hoy' | 'dia'>('hoy');
  readonly diaElegido = signal<string | null>(null);
  readonly bandejaDia = signal<PresaleReviewInboxResponse | null>(null);
  readonly cargandoDia = signal(false);
  readonly errorDia = signal<string | null>(null);
  readonly vendedor = signal<string | null>(null);
  /** La caja revisa lo ya surtido: el calendario llega hasta hoy. */
  readonly maxCalendario = new Date();
  readonly hoy = computed(() => this.bandeja()?.today ?? todayMx());
  readonly pestanas = computed<SegOption[]>(() => {
    const hoy = this.hoy();
    const deHoy = this.porRevisar().filter((p) => diaMxDe(p.finished.at) === hoy).length;
    const opciones: SegOption[] = [{ value: 'ayer', label: 'Ayer' }, { value: 'hoy', label: `Hoy · ${deHoy}` }];
    const d = this.diaElegido();
    if (this.pestana() === 'dia' && d) opciones.push({ value: 'dia', label: this.etiqueta(d) });
    return opciones;
  });
  readonly enDia = computed(() => this.pestana() !== 'hoy');
  /** Los pedidos del día que se ve, antes de elegir vendedor. Hoy = lo surtido hoy (pendiente o revisado). */
  readonly delDia = computed<PresaleReviewInboxRow[]>(() => {
    if (this.enDia()) return this.bandejaDia()?.data ?? [];
    const hoy = this.hoy();
    return (this.bandeja()?.data ?? []).filter((p) => diaMxDe(p.finished.at) === hoy);
  });
  /** Lo que quedó sin revisar de otros días, por día (el más reciente primero). */
  readonly atrasados = computed(() => pendientesDeOtrosDias(this.porRevisar(), (p) => diaMxDe(p.finished.at), () => true, this.hoy()));
  readonly totalAtrasados = computed(() => this.atrasados().reduce((s, a) => s + a.n, 0));
  readonly opcionesVendedor = computed<SegOption[]>(() => {
    const vs = vendedoresDe(this.delDia(), (p) => p.finished?.at);
    return [{ value: '', label: `Todos · ${this.delDia().length}` }, ...vs.map((v) => ({ value: v.vendedor, label: `${v.vendedor} · ${v.n}` }))];
  });
  readonly vendedorEfectivo = computed(() => {
    const v = this.vendedor();
    return v && this.opcionesVendedor().some((o) => o.value === v) ? v : null;
  });
  readonly porRevisarVista = computed(() => deVendedor(this.delDia().filter((p) => p.state === 'por_revisar'), this.vendedorEfectivo()));
  readonly revisadosVista = computed(() => deVendedor(this.delDia().filter((p) => p.state === 'revisado'), this.vendedorEfectivo()));
  readonly cargandoVista = computed(() => (this.enDia() ? this.cargandoDia() : this.cargando() && !this.bandeja()));
  readonly errorVista = computed(() => (this.enDia() ? this.errorDia() : this.error()));
  readonly vistaLista = computed(() => (this.enDia() ? !!this.bandejaDia() : !!this.bandeja()));
  readonly vacioTitulo = computed(() => {
    if (!this.enDia()) return 'No hay pedidos surtidos hoy por revisar';
    return this.pestana() === 'ayer' ? 'Ayer no se surtió nada que revisar' : `Nada surtido el ${this.etiqueta(this.diaElegido() ?? '')}`;
  });
  /** `[MCP.14]` Por vendedor (el que el surtidor terminó primero arriba) y en orden de folio. */
  readonly grupos = computed(() => agruparPorVendedor(this.porRevisarVista(), (p) => p.finished?.at));
  readonly metricas = computed<MetricStripItem[]>(() => {
    const pend = this.porRevisar();
    const conFalta = pend.filter((p) => p.pick_outcome === 'con_faltantes').length;
    const atrasados = pend.filter((p) => !!this.atraso(p)).length;
    return [
      { label: 'Por revisar', value: this.bandeja()?.pending ?? pend.length, format: 'number', tone: pend.length ? 'warn' : 'ok', sub: atrasados ? (atrasados === 1 ? '1 de días anteriores' : atrasados + ' de días anteriores') : pend.length ? 'antes de cobrar' : 'todo al día' },
      { label: 'Con faltantes', value: conFalta, format: 'number', tone: conFalta ? 'warn' : 'default', sub: 'el surtidor no tuvo todo' },
      { label: 'Revisados', value: this.revisados().length, format: 'number', sub: 'último día' },
    ];
  });
  readonly otros = computed(() => {
    const id = this.abierto();
    return this.porRevisar().filter((p) => p.order_id !== id);
  });
  readonly actual = computed<PresaleReviewLine | null>(() => {
    const d = this.detalle();
    const p = this.progreso();
    const e = this.elegido();
    return d ? renglonActual(d.lines, p, e) : null;
  });
  /** `[MCP.10.2]` Lo que falta revisar además del que está en grande: se puede tocar. */
  readonly pendientesTodos = computed<PresaleReviewLine[]>(() => {
    const d = this.detalle();
    const p = this.progreso();
    const a = this.actual();
    return d ? d.lines.filter((l) => l.key !== a?.key && !resuelto(p.marcas[l.key])) : [];
  });
  readonly pendientesTotal = computed(() => this.pendientesTodos().length);
  /** `[MCP.10.3]` ¿Lo escrito está filtrando la lista? Si sí, la lista lo DICE («2 de 9»), no se ve como si fueran todos. */
  readonly filtrando = computed(() => filtraLaLista(this.filtro()));
  /** `[MCP.10.3]` Lo pendiente que coincide con lo escrito (código, SKU o nombre, con el buscador compartido). */
  readonly pendientesOtros = computed<PresaleReviewLine[]>(() => {
    const todos = this.pendientesTodos();
    const f = this.filtro();
    return filtraLaLista(f) ? todos.filter((l) => coincideBusqueda(f, l.product_name, l.sku)) : todos;
  });
  /** `[MCP.10.3]` Lo ya revisado va aparte, abajo: no estorba al buscar lo que falta. */
  readonly revisadosLista = computed<PresaleReviewLine[]>(() => {
    const d = this.detalle();
    const p = this.progreso();
    return d ? d.lines.filter((l) => resuelto(p.marcas[l.key])) : [];
  });
  /** `[MCP.10.3]` ¿Llegaron los códigos de Kepler? Si no, se DECLARA y se revisa tocando en la lista. */
  readonly hayCodigos = computed(() => (this.detalle()?.lines ?? []).some((l) => l.codes !== undefined));
  readonly pct = computed(() => {
    const d = this.detalle();
    const p = this.progreso();
    return d && d.lines.length ? Math.round((resueltos(d.lines, p) / d.lines.length) * 100) : 0;
  });
  readonly numeroActual = computed(() => {
    const d = this.detalle();
    const p = this.progreso();
    return d ? Math.min(resueltos(d.lines, p) + 1, d.lines.length) : 0;
  });
  readonly faltantes = computed(() => {
    const d = this.detalle();
    const p = this.progreso();
    return d ? noHubo(d.lines, p) : [];
  });
  /** `[MCP.18]` El motivo elegido por renglón que la caja deja con menos; sin tocar = «No venía en el carrito». */
  readonly motivosLinea = signal<Record<string, MotivoLinea>>({});
  readonly motivosCaja = MOTIVOS_CAJA;
  /** `[MCP.18]` Sólo lo que la CAJA deja por debajo de lo surtido pide motivo (lo del surtido ya trae el suyo). */
  readonly pidenMotivo = computed(() => {
    const d = this.detalle();
    const p = this.progreso();
    return d ? pidenMotivoEnCaja(d.lines, p) : [];
  });
  /** [MCP.40.2.2] Renglones que quedan en el pedido y no tienen clave de Kepler: el ticket no se puede escribir con ellos. */
  readonly sinClaveKepler = computed<PresaleReviewLine[]>(() => {
    const d = this.detalle();
    const p = this.progreso();
    // [MCP.78] Lo que tiene versión activa no entra aquí: tiene su propio aviso, con el botón para cambiarlo.
    return d ? d.lines.filter((l) => !l.sku?.trim() && !l.active_version && !['nohay', 'quitado'].includes(p.marcas[l.key]?.estado ?? '')) : [];
  });
  readonly nombresSinClave = computed(() => this.sinClaveKepler().map((l) => l.product_name).join(', '));
  /** `[MCP.78]` Los renglones que la caja ya marcó para cambiar por su versión activa (por `key`, que es el id del renglón). */
  readonly cambiarAVersion = signal<Record<string, true>>({});
  /** `[MCP.78]` Los renglones duplicados que siguen en el pedido y todavía no se marcan para cambiar. */
  readonly porCambiar = computed<PresaleReviewLine[]>(() => {
    const d = this.detalle();
    const p = this.progreso();
    const c = this.cambiarAVersion();
    return d ? d.lines.filter((l) => !!l.active_version && !c[l.key] && !['nohay', 'quitado'].includes(p.marcas[l.key]?.estado ?? '')) : [];
  });
  /** `[MCP.78]` Lo marcado para cambiar que sigue en el pedido: se dice arriba de «Terminar», con su «Deshacer». */
  readonly marcadosParaCambiar = computed<PresaleReviewLine[]>(() => {
    const d = this.detalle();
    return d ? d.lines.filter((l) => this.cambiosAVersion(d).some((c) => c.key === l.key)) : [];
  });
  cambiarPorVersion(l: PresaleReviewLine): void {
    if (!l.active_version) return;
    this.cambiarAVersion.update((c) => ({ ...c, [l.key]: true }));
    this.anuncio.set(`«${l.product_name}» se cobra como «${l.active_version.product_name}». Se guarda al terminar la revisión.`);
  }
  deshacerCambioDeVersion(l: PresaleReviewLine): void {
    this.cambiarAVersion.update((c) => { const n = { ...c }; delete n[l.key]; return n; });
    this.anuncio.set(`«${l.product_name}» ya no se cambia.`);
  }
  /** `[MCP.78]` Lo que viaja al terminar: sólo lo marcado que sigue en el pedido. */
  private cambiosAVersion(d: PresaleReviewDetail): PresaleReviewSwap[] {
    const c = this.cambiarAVersion();
    const p = this.progreso();
    return d.lines
      .filter((l) => l.active_version && c[l.key] && !['nohay', 'quitado'].includes(p.marcas[l.key]?.estado ?? ''))
      .map((l) => ({ key: l.key, product_id: (l.active_version as NonNullable<PresaleReviewLine['active_version']>).product_id }));
  }
  readonly motivosSinCompletar = computed(() => {
    const m = this.motivosLinea();
    return motivosIncompletos(m, this.pidenMotivo().map((l) => l.key), MOTIVOS_CAJA, MOTIVO_CAJA_POR_OMISION);
  });

  motivoDeLinea(key: string): MotivoLinea {
    return motivoDe(this.motivosLinea(), key, MOTIVO_CAJA_POR_OMISION);
  }

  ponerMotivo(key: string, m: MotivoLinea): void {
    this.motivosLinea.update((x) => ({ ...x, [key]: m }));
    this.guardarAvance();
  }

  readonly resuelto = resuelto;
  readonly cantidadTexto = cantidadTexto;
  /** Sólo la unidad ("paquetes") para debajo del número grande del − / +. */
  unidadTexto(n: number, u: string): string { return cantidadTexto(n, u).split(" ").slice(1).join(" "); }

  ngOnInit(): void {
    this.cargar();
    // [MCP.77.4] Salir de Revisión por el menú sin cobrar: la etiqueta pendiente sale igual.
    this.destroyRef.onDestroy(() => this.soltarEtiquetaPendiente());
    if (!this.route.snapshot?.queryParamMap?.get('pedido')) this.enfocarEtiqueta();
    encuestarVisible(REFRESCO_MS, () => this.cargar(true), { destroyRef: this.destroyRef, zone: this.zone });
    // `?pedido=<id>` abre el pedido; volver atrás en el navegador regresa a la lista.
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((q) => {
      const id = q.get('pedido');
      // [MCP.69] «Atrás» del navegador a medio cobro: se regresa al pedido que se está cobrando.
      if (id !== this.abierto() && this.ocupadoCobrando()) {
        void this.router.navigate([], { relativeTo: this.route, queryParams: { pedido: this.abierto() } });
        return;
      }
      if (id && id !== this.abierto()) this.abrir(id, false);
      if (!id && this.abierto()) this.limpiarDetalle();
    });
  }

  cargar(silencioso = false): void {
    if (!silencioso) this.cargando.set(true);
    this.api.inbox().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (b) => {
        const antes = new Set((this.bandeja()?.data ?? []).map((r) => r.order_id));
        const nuevos = this.bandeja() ? b.data.filter((r) => r.state === 'por_revisar' && !antes.has(r.order_id)) : [];
        this.bandeja.set(b);
        this.cargadoEn.set(new Date());
        this.cargando.set(false);
        this.error.set(null);
        if (nuevos.length) {
          const t = nuevos.length === 1 ? `Llegó un pedido para revisar: ${nuevos[0].customer_name || nuevos[0].code}` : `Llegaron ${nuevos.length} pedidos para revisar`;
          this.toast.add({ severity: 'info', summary: t, life: 6000 });
          this.anuncio.set(t);
        }
      },
      error: (e) => { this.cargando.set(false); this.error.set(mensaje(e, 'No se pudo cargar la lista de pedidos.')); },
    });
  }

  abrir(orderId: string, navegar = true): void {
    if (navegar && this.ocupadoCobrando()) return;
    if (navegar) { this.router.navigate([], { relativeTo: this.route, queryParams: { pedido: orderId } }); return; }
    this.soltarEtiquetaPendiente(orderId);
    this.abierto.set(orderId);
    this.detalle.set(null);
    // [MCP.18] Las llaves «borrado:N» se repiten entre pedidos: los motivos son de UN pedido.
    this.motivosLinea.set({});
    this.editando.set(null);
    this.elegido.set(null);
    this.porQuitar.set(null);
    this.avisoEscaneo.set(null);
    this.otrosPedidos.set(null);
    this.filtro.set('');
    const campo = this.escanerInput()?.nativeElement;
    if (campo) campo.value = '';
    this.errorDetalle.set(null);
    this.cargandoDetalle.set(true);
    this.api.detail(orderId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => {
        const guardado = this.leerGuardado(d);
        this.retomado = guardado != null;
        this.abiertoEn = Date.now();
        // [MCP.42] Un progreso de antes del conteo obligatorio se sanea: lo «resuelto» sin conteo se vuelve a contar.
        this.progreso.set(guardado ? sanearProgreso(d.lines, guardado) : progresoInicial(d.lines));
        this.motivosLinea.set(guardado?.motivos ?? {});
        this.agregados.set(Array.isArray(guardado?.agregados) ? guardado!.agregados : []);
        this.agregando.set(null);
        const pq = guardado?.porQuitar;
        if (pq && d.lines.some((x) => x.key === pq && x.removal_request) && !resuelto(this.progreso().marcas[pq])) this.porQuitar.set(pq);
        this.detalle.set(d);
        this.cargandoDetalle.set(false);
        this.listoParaEscanear();
        // La cantidad que se quedó a medio escribir al recargar vuelve a su casilla, sin guardarse sola.
        const c = guardado?.conteo;
        const l = c?.texto ? d.lines.find((x) => x.key === c.key) : undefined;
        if (c && l && !resuelto(this.progreso().marcas[l.key])) {
          this.elegido.set(l.key);
          this.abrirConteo(l, c.por, c.texto);
        }
        // [MCP.10.3] Se abrió desde «está en otro pedido»: se vuelve a buscar aquí lo mismo.
        const q = this.buscarAlAbrir;
        this.buscarAlAbrir = null;
        if (q) this.escanear(q);
      },
      error: (e) => { this.cargandoDetalle.set(false); this.errorDetalle.set(mensaje(e, 'No se pudo abrir el pedido.')); },
    });
  }

  /**
   * `[MCP.57]` A otra pantalla de la Suite, **sin tirar la pantalla partida** (`[MT.5.4]`).
   *
   * ⛔ Antes le pasaba al Router la URL en texto, y eso cierra el panel lateral: Angular parsea ese texto como el
   * arbol de rutas COMPLETO, asi que lo que no este escrito ahi deja de existir — y el panel no esta escrito ahi.
   * (El nombre de ese metodo no se escribe aqui a proposito: el candado lo busca por texto y no distingue un
   * comentario de una llamada, asi que nombrarlo volveria a poner la pantalla en la lista.) Lo sufren
   * los dos botones de esta pantalla, «Guias de carga» (Alt+G) y «Tickets» (Alt+T): quien tenga el panel abierto y
   * los apriete lo pierde. `irConservandoPanel` reinyecta el grupo del panel en el arbol del destino; si el destino
   * trae panel propio, gana el destino.
   */
  ir(ruta: string): void { if (this.ocupadoCobrando()) return; void irConservandoPanel(this.router, ruta); }

  private readonly panelCobro = viewChild(CobrarKeplerComponent);
  /**
   * `[MCP.69]` Mientras Kepler escribe el ticket no se sale del pedido: la cajera se iba sin saber si se cobró y sin el
   * papel. Dice por qué no se mueve. Si la red se colgara, el menú de la Suite sigue abierto.
   */
  private ocupadoCobrando(): boolean {
    if (!this.panelCobro()?.cobrando()) return false;
    const t = 'Espera: se está cobrando en Kepler. En cuanto termine puedes cambiar de pedido.';
    this.toast.add({ severity: 'info', summary: t, life: 4000 });
    this.anuncio.set(t);
    return true;
  }

  /** `[MCP.69]` Cerrar o recargar a medio cobro: el navegador pregunta. */
  alCerrarVentana(ev: BeforeUnloadEvent): void {
    // [MCP.77.4] Una etiqueta esperando al cobro no sale si se recarga o se cierra (no hay onDestroy): se pregunta antes.
    if (this.panelCobro()?.cobrando() || this.etiquetaParaCobro()) ev.preventDefault();
  }

  /**
   * `[MCP.57]` El teclado aprieta los MISMOS botones que se ven. Con un diálogo abierto (confirmar el cobro) no hace
   * nada: ahí mandan Tab, Enter y Esc, y el foco nace en «Cancelar».
   */
  alTeclado(ev: KeyboardEvent): void {
    if (ev.defaultPrevented || document.querySelector('.p-dialog')) return;
    const raiz = this.host.nativeElement;
    const en = ev.target instanceof HTMLElement ? ev.target : null;
    const dentro = !!en && (raiz.contains(en) || en === document.body);
    if (!dentro) return;
    const t = teclaDe(ev);
    if (t === 'F2') { const c = campoActivo(raiz); if (c) { ev.preventDefault(); c.focus(); } return; }
    if (t) { const b = botonDe(raiz, t); if (b) { ev.preventDefault(); b.click(); } return; }
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      const a = moverCon(raiz, en, ev.key === 'ArrowDown');
      if (a) { ev.preventDefault(); a.focus(); }
      return;
    }
    // El lector escribió con el foco en un botón: la primera letra ya cae en el campo.
    if (escribeFueraDelCampo(ev, en)) campoActivo(raiz)?.focus();
  }

  /** `[MCP.57]` En la lista, la pistola queda lista para el QR sin tocar el mouse (en celular no: abriría el teclado). */
  private enfocarEtiqueta(): void {
    afterNextRender(() => {
      if (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) return;
      this.host.nativeElement.querySelector<HTMLInputElement>('#rv-etq-in')?.focus({ preventScroll: true });
    }, { injector: this.injector });
  }

  cerrarDetalle(): void {
    if (this.ocupadoCobrando()) return;
    this.router.navigate([], { relativeTo: this.route, queryParams: {} });
  }

  marca(l: PresaleReviewLine) { return this.progreso().marcas[l.key]; }
  estadoDe(l: PresaleReviewLine) { return this.progreso().marcas[l.key]?.estado ?? 'por_revisar'; }
  faltan(l: PresaleReviewLine): number { return +(l.ordered - (this.marca(l)?.vienen ?? l.picked)).toFixed(3); }
  sobran(l: PresaleReviewLine): number { return +((this.marca(l)?.vienen ?? l.picked) - l.ordered).toFixed(3); }

  hacer(l: PresaleReviewLine, a: Accion): void {
    this.cambiar(aplicar(this.progreso(), l, a));
    // [MCP.10.2] Lo tocado se suelta al resolverlo o al dejarlo esperando: sigue el primero pendiente.
    if (a.tipo === 'despues' || resuelto(this.progreso().marcas[l.key])) this.elegido.set(null);
    this.anunciarSiguiente();
    // [MCP.10.3] El botón tocado se lleva el foco: se le regresa al lector para el siguiente escaneo.
    this.listoParaEscanear();
  }

  /** `[MCP.10.3]` Lo que se va escribiendo filtra «Por revisar» (salvo la ráfaga de dígitos del lector). */
  alEscribir(ev: Event): void {
    this.filtro.set((ev.target as HTMLInputElement).value);
  }

  /** `[MCP.10.3]` «Ver todos» o Esc: vacía el buscador y quita lo encontrado en otros pedidos. */
  limpiarBusqueda(): void {
    const campo = this.escanerInput()?.nativeElement;
    if (campo) campo.value = '';
    this.filtro.set('');
    this.otrosPedidos.set(null);
    this.listoParaEscanear();
  }

  /**
   * `[MCP.10.3]` Enter (el lector lo manda solo). El campo se limpia al instante para el siguiente escaneo,
   * salvo cuando lo escrito es un nombre con varias coincidencias: ahí se queda para que la lista las muestre.
   */
  alEnter(ev: Event): void {
    ev.preventDefault();
    const campo = ev.target as HTMLInputElement;
    if (this.escanear(campo.value)) {
      campo.value = '';
      this.filtro.set('');
    }
  }

  /**
   * `[MCP.10.3]` Lo escaneado o escrito: confirma, señala, avisa o lo busca en los otros pedidos. Nunca cambia
   * nada que no sea de este pedido. Devuelve si el campo se debe limpiar.
   */
  escanear(texto: string): boolean {
    const d = this.detalle();
    if (!d || d.order.state === 'revisado') return true;
    const q = String(texto ?? '').trim();
    if (this.modoEscaner()) return this.leerConEscaner(d.lines, q);
    // [MCP.42] Escanear (o escribir SKU o nombre) sólo IDENTIFICA: el producto se abre para que la cajera teclee
    // cuántos vienen. Hasta aquí un escaneo marcaba «bien» o «completo» con lo PEDIDO, y cobraba lo que no llegó.
    const { escaneo } = alEscanear(d.lines, this.progreso(), q);
    if (escaneo.tipo === 'vacio') return true;
    this.editando.set(null);
    this.otrosPedidos.set(null);
    let aviso: { tono: 'ok' | 'info' | 'warn' | 'mal'; texto: string };
    let limpiar = true;
    switch (escaneo.tipo) {
      case 'identificado': {
        const l = escaneo.line;
        this.elegido.set(l.key);
        // [MCP.54] Lo corto se cuenta escaneando cada pieza: cada lectura del código suma una.
        if (cuentaPiezaPorPieza(l)) {
          if (escaneo.por === 'codigo') {
            this.hacer(l, { tipo: 'pieza' });
            const n = this.marca(l)?.escaneos ?? 0;
            // [MCP.65] Se escaneó todo lo que pedía el renglón y se iba a quitar: se quita con esa última pieza.
            if (n >= l.ordered && this.quitarSiYaSeConto(l, true)) return true;
            aviso = { tono: n >= l.ordered ? 'ok' : 'info', texto: `${l.product_name}: ${n} de ${l.ordered}.${n < l.ordered ? ' Escanea la siguiente pieza.' : ''}` };
          } else {
            aviso = { tono: 'warn', texto: `${l.product_name}: son ${l.ordered} o menos; escanea el código de cada pieza.` };
          }
          this.avisoEscaneo.set(aviso);
          this.anuncio.set(aviso.texto);
          return true;
        }
        this.abrirConteo(l, escaneo.por);
        aviso = { tono: 'info', texto: `${l.product_name}: escribe cuántos vienen y presiona Enter.` };
        this.avisoEscaneo.set(aviso);
        this.anuncio.set(aviso.texto);
        return true;
      }
      case 'ya_revisado':
        aviso = { tono: 'warn', texto: `${escaneo.line.product_name} ya lo revisaste.` };
        break;
      case 'varios':
        if (escaneo.match === 'nombre') {
          limpiar = false;
          aviso = { tono: 'warn', texto: `${escaneo.lines.length} productos coinciden con «${q}»: toca el correcto en la lista.` };
        } else {
          aviso = { tono: 'warn', texto: `«${q}» es de ${escaneo.lines.length} productos de este pedido: toca el correcto en la lista.` };
        }
        break;
      case 'no_es': {
        // [MCP.33] No es un producto de este pedido: ¿es la etiqueta de un pedido?
        const folio = folioDeLectura(q);
        if (folio) {
          const msg = this.abrirPorFolio(folio);
          if (msg) {
            this.avisoEscaneo.set({ tono: 'warn', texto: msg });
            this.anuncio.set(msg);
          }
          return true;
        }
        this.avisoEscaneo.set(null);
        this.buscarEnOtros(q);
        this.enfocarActual();
        return true;
      }
      default:
        return true;
    }
    this.avisoEscaneo.set(aviso);
    this.anuncio.set(aviso.texto);
    this.enfocarActual();
    return limpiar;
  }

  /** `[MCP.77]` La cajera con lector integrado: sólo escanea. Se recuerda por equipo, no por persona. */
  readonly modoEscaner = signal<boolean>(leerModoEscaner());
  private readonly reproductor: Reproductor = { audio: null };

  cambiarModoEscaner(): void {
    const v = !this.modoEscaner();
    this.modoEscaner.set(v);
    try { localStorage.setItem(LLAVE_MODO_ESCANER, v ? '1' : '0'); } catch { /* sin almacenamiento: dura lo que la pantalla */ }
    this.editando.set(null);
    this.avisoEscaneo.set(null);
    const campo = this.escanerInput()?.nativeElement;
    if (campo) campo.focus({ preventScroll: true });
  }

  /**
   * `[MCP.77]` Una lectura en modo escáner: SUMA lo que trae el código (`lecturaEscaner`) y lo dice con sonido,
   * vibración y texto. Lo que no puede sumar (sin factor, pesable) abre el conteo como siempre: ahí sí hay teclado.
   */
  private leerConEscaner(lines: PresaleReviewLine[], q: string): boolean {
    const r = lecturaEscaner(lines, q);
    if (r.tipo === 'vacio') return true;
    this.editando.set(null);
    this.otrosPedidos.set(null);
    let aviso: { tono: 'ok' | 'info' | 'warn' | 'mal'; texto: string };
    switch (r.tipo) {
      case 'suma': {
        const l = r.line;
        this.elegido.set(l.key);
        this.cambiar(aplicar(this.progreso(), l, { tipo: 'leido', n: r.n }));
        const n = this.marca(l)?.contado ?? 0;
        const estado = this.estadoDe(l);
        const cuenta = `${cantidadTexto(n, l.unit)} de ${cantidadTexto(l.ordered, l.unit)}`;
        if (estado === 'sobra') aviso = { tono: 'warn', texto: `${l.product_name}: ${cuenta}. Sobra.` };
        else if (n >= l.ordered) aviso = { tono: 'ok', texto: `${l.product_name}: ${cuenta}. Completo.` };
        else aviso = { tono: 'info', texto: `${l.product_name}: ${cuenta}.` };
        tocarSenal(estado === 'sobra' ? 'pregunta' : n >= l.ordered ? 'anotado' : 'reconocido', this.reproductor);
        if (resuelto(this.progreso().marcas[l.key])) this.elegido.set(null);
        break;
      }
      case 'no_suma': {
        const l = r.line;
        this.elegido.set(l.key);
        if (r.motivo === 'sin_factor' || esPesable(l.unit)) {
          // Se identifica y se cuenta con teclado: el pesable (D2) y el código que no dice cuántas trae.
          this.abrirConteo(l, 'codigo');
          aviso = { tono: 'info', texto: `${l.product_name}: escribe cuántos vienen y presiona Enter.` };
          tocarSenal('reconocido', this.reproductor);
        } else {
          aviso = { tono: 'warn', texto: `${l.product_name}: ${r.texto}` };
          tocarSenal('pregunta', this.reproductor);
        }
        break;
      }
      case 'varios':
        aviso = { tono: 'warn', texto: `Ese código es de ${r.lines.length} productos de este pedido: toca el correcto en la lista.` };
        tocarSenal('pregunta', this.reproductor);
        break;
      case 'no_es': {
        const folio = folioDeLectura(q);
        if (folio) {
          const msg = this.abrirPorFolio(folio);
          if (msg) aviso = { tono: 'warn', texto: msg };
          else return true;
          break;
        }
        aviso = { tono: 'mal', texto: `«${q}» no es de este pedido. No se sumó: apártalo, o agrégalo si el cliente lo quiere.` };
        tocarSenal('error', this.reproductor);
        this.buscarEnOtros(q);
        break;
      }
      default:
        return true;
    }
    this.avisoEscaneo.set(aviso);
    this.anuncio.set(aviso.texto);
    this.listoParaEscanear();
    return true;
  }

  /**
   * `[MCP.33]` Enter en el campo de la etiqueta (lista). Lo que no es etiqueta de pedido o no está en la lista
   * lo DICE; un pedido encontrado se abre. El campo se limpia siempre para la siguiente lectura.
   */
  alEnterEtiqueta(ev: Event): void {
    ev.preventDefault();
    const campo = ev.target as HTMLInputElement;
    const q = campo.value.trim();
    campo.value = '';
    if (!q) return;
    const folio = folioDeLectura(q);
    this.folioFuera.set(null);
    const msg = folio ? this.abrirPorFolio(folio) : `«${q}» no es la etiqueta de un pedido. Escanea el QR o el código de barras de la etiqueta.`;
    // [MCP.57] De otro día o ya entregado: quien puede ver tickets lo reimprime; sin la clave, el aviso de siempre.
    if (msg && folio && (this.puedeVerTickets || this.puedeCobrarEnKepler) && !this.enLista(folio)) { this.avisoEtiqueta.set(null); this.folioFuera.set(folio); return; }
    this.avisoEtiqueta.set(msg);
    if (msg) this.anuncio.set(msg);
  }

  /**
   * `[MCP.33]` Abre el pedido de ese folio si está en lo que esta caja ve (la bandeja viva o el día abierto).
   * Devuelve el aviso si no se pudo abrir; `null` si se abrió.
   */
  abrirPorFolio(folio: string): string | null {
    const actual = this.detalle()?.order;
    if (actual?.code === folio) return `Ya estás en el pedido ${folio}.`;
    const p = this.enLista(folio);
    if (!p) return `${folio} no está en los pedidos por revisar de tu sucursal (ni en el día que estás viendo).`;
    this.avisoEtiqueta.set(null);
    this.anuncio.set(`Abriendo ${folio}: ${p.customer_name || 'cliente sin nombre'}.`);
    this.abrir(p.order_id);
    return null;
  }

  private enLista(folio: string): PresaleReviewInboxRow | undefined {
    return [...(this.bandeja()?.data ?? []), ...(this.bandejaDia()?.data ?? [])].find((x) => x.code === folio);
  }

  /** `[MCP.32]` La etiqueta del pedido en la impresora de tickets (80 mm). */
  imprimirEtiqueta(d: PresaleReviewDetail, lugar?: PresaleReviewPlace | null): void {
    if (this.imprimiendo()) return;
    this.imprimiendo.set(true);
    // [MCP.77.4] Imprimirla a mano ya la entrega: no vuelve a salir con el ticket.
    if (this.etiquetaParaCobro()?.orderId === d.order.order_id) this.etiquetaParaCobro.set(null);
    this.etiquetas.imprimir(
      this.datosEtiqueta(d, lugar),
      () => { this.imprimiendo.set(false); this.listoParaEscanear(); },
    ).then((r) => {
      if (r === 'sin_liga') this.toast.add({ severity: 'warn', summary: 'La etiqueta salió sin la liga: la cámara del celular no abrirá el pedido (la pistola sí). Reimprímela cuando vuelva la red.', life: 8000 });
    }).catch(() => {
      this.imprimiendo.set(false);
      this.toast.add({ severity: 'error', summary: 'No se pudo armar la etiqueta. Inténtalo otra vez.', life: 6000 });
    });
  }

  private datosEtiqueta(d: PresaleReviewDetail, lugar?: PresaleReviewPlace | null): DatosEtiquetaPedido {
    const o = d.order;
    return { folio: o.code, cliente: o.customer_name, vendedor: o.seller_name, entrega: o.requested_delivery_date, productos: d.lines.length, lugar: textoLugar(lugar) };
  }

  /** `[MCP.77.4]` Al terminar la revisión: quien cobra aquí la recibe con el ticket; quien no, al momento (MCP.51). */
  private etiquetaAlTerminar(d: PresaleReviewDetail, lugar?: PresaleReviewPlace | null): void {
    if (!this.puedeCobrarEnKepler) { this.imprimirEtiqueta(d, lugar); return; }
    const orderId = d.order.order_id;
    this.soltarEtiquetaPendiente(orderId);
    const datos = this.datosEtiqueta(d, lugar);
    this.etiquetaParaCobro.set({ orderId, datos, papel: null });
    // Por promesa también lo que falla al llamarlo: cualquier falla cae en el camino de siempre (`catch`).
    Promise.resolve().then(() => this.etiquetas.armar(datos)).then((r) => {
      if (this.etiquetaParaCobro()?.orderId !== orderId) return;
      this.etiquetaParaCobro.set({ orderId, datos, papel: r.papel });
      if (r.liga === 'sin_liga') this.toast.add({ severity: 'warn', summary: 'La etiqueta va a salir sin la liga: la cámara del celular no abrirá el pedido (la pistola sí). Reimprímela cuando vuelva la red.', life: 8000 });
    }).catch(() => {
      // No se pudo armar: no se espera al cobro, se intenta como siempre (y si falla, lo dice).
      if (this.etiquetaParaCobro()?.orderId !== orderId) return;
      this.etiquetaParaCobro.set(null);
      this.imprimirEtiqueta(d, lugar);
    });
  }

  papelParaCobro(orderId: string): PapelExtra | null {
    const p = this.etiquetaParaCobro();
    return p && p.orderId === orderId ? p.papel : null;
  }

  /** `[MCP.77.4]` El cobro se la llevó: sale con el ticket (o sola, si el ticket no sale). */
  alTomarEtiqueta(): void {
    this.etiquetaParaCobro.set(null);
  }

  /** `[MCP.77.4]` Se deja el pedido sin cobrarlo: la etiqueta sale ahora. Nunca se queda un pedido revisado sin etiqueta. */
  private soltarEtiquetaPendiente(salvo?: string): void {
    const p = this.etiquetaParaCobro();
    if (!p || p.orderId === salvo) return;
    this.etiquetaParaCobro.set(null);
    this.etiquetas.imprimir(p.datos).catch(() => undefined);
  }

  /** `[MCP.10.3]` Lo abre y vuelve a buscar ahí lo mismo, para que quede señalado sin escanear otra vez. */
  abrirDesdeBusqueda(h: PresaleReviewSearchHit): void {
    this.buscarAlAbrir = this.otrosPedidos()?.q ?? null;
    this.abrir(h.order_id);
  }

  /** `[MCP.10.3]` ¿En qué otro pedido por revisar está? Una respuesta tardía de otro pedido no se pinta. */
  private buscarEnOtros(q: string): void {
    const desde = this.abierto();
    this.otrosPedidos.set({ estado: 'buscando', q, hits: [], truncated: false });
    this.anuncio.set(`«${q}» no está en este pedido. Buscando en los otros pedidos por revisar.`);
    this.api.search(q).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        if (this.abierto() !== desde) return;
        const hits = r.data.filter((h) => h.order_id !== desde);
        this.otrosPedidos.set({ estado: 'listo', q, hits, truncated: r.truncated });
        this.anuncio.set(hits.length ? `«${q}» está en otro pedido: ${hits.map((h) => h.customer_name || h.code).join(', ')}.` : `«${q}» no está en ningún pedido por revisar.`);
      },
      error: () => {
        if (this.abierto() !== desde) return;
        this.otrosPedidos.set({ estado: 'error', q, hits: [], truncated: false });
      },
    });
  }

  /**
   * `[MCP.10.2]` La cajera toca en la lista el producto que tiene en la mano. `[MCP.42]` Tocarlo es BUSCARLO: lo
   * identifica (como `busqueda`) y abre «¿Cuántos vienen?». No lo marca: la cantidad la teclea ella.
   */
  elegir(x: PresaleReviewLine): void {
    if (resuelto(this.marca(x))) return;
    this.elegido.set(x.key);
    this.abrirConteo(x, 'busqueda');
    this.anuncio.set(cuentaPiezaPorPieza(x)
      ? `${x.product_name}: escanea cada pieza. Si no vino nada, escribe 0.`
      : `${x.product_name}: escribe cuántos vienen.`);
  }

  /** `[MCP.42]` Abre la casilla de la cantidad VACÍA (nunca con lo pedido ni lo surtido) y le da el foco. */
  private abrirConteo(l: PresaleReviewLine, por: Identificacion, texto = ''): void {
    this.editando.set({ key: l.key, texto, por });
    afterNextRender(() => {
      const campo = this.conteoInput()?.nativeElement;
      campo?.scrollIntoView?.({ block: 'center' });
      campo?.focus({ preventScroll: true });
    }, { injector: this.injector });
  }

  alTeclearConteo(ev: Event): void {
    const e = this.editando();
    if (e) this.editando.set({ ...e, texto: (ev.target as HTMLInputElement).value });
    this.guardarAvance();
  }

  /** `[MCP.42]` ¿Lo tecleado es un código o SKU de algún producto de este pedido? (el lector, no una cantidad). */
  private readonly esCodigoDelPedido = (t: string): boolean =>
    (this.detalle()?.lines ?? []).some((x) => coincidenciaDeCodigo(t, x.codes ?? [], x.sku ?? null) !== null);

  private leer(l: PresaleReviewLine) {
    return leerConteo(this.editando()?.texto ?? '', l.unit, this.esCodigoDelPedido);
  }

  /** `[MCP.42]` Lo tecleado, leído; `null` si todavía no hay nada que guardar. */
  conteoListo(l: PresaleReviewLine): number | null {
    const r = this.leer(l);
    if (!r || !('n' in r)) return null;
    // [MCP.54] Pieza por pieza sólo se teclea el 0 («no vino»); lo que vino se cuenta escaneando.
    return cuentaPiezaPorPieza(l) && r.n > 0 ? null : r.n;
  }

  errorConteo(l: PresaleReviewLine): string | null {
    const r = this.leer(l);
    if (r && 'n' in r && r.n > 0 && cuentaPiezaPorPieza(l)) return `Son ${l.ordered} o menos: escanea cada pieza. Aquí sólo se escribe 0 si no vino.`;
    return r && 'error' in r ? r.error : null;
  }

  /**
   * `[MCP.42]` Enter en la casilla de la cantidad. Si lo que llegó es un código (el lector escribió ahí el del
   * siguiente producto), no es una cantidad: se cancela este conteo y se trata como escaneo.
   */
  alEnterConteo(ev: Event, l: PresaleReviewLine): void {
    ev.preventDefault();
    const r = this.leer(l);
    if (r && 'codigo' in r) {
      this.editando.set(null);
      this.escanear(r.codigo);
      return;
    }
    this.guardarConteo(l);
  }

  guardarConteo(l: PresaleReviewLine): void {
    const e = this.editando();
    const n = this.conteoListo(l);
    if (!e || n === null) return;
    this.editando.set(null);
    this.avisoEscaneo.set(null);
    this.hacer(l, { tipo: 'contar', vienen: n, por: e.por });
    if (this.quitarSiYaSeConto(l, true)) return;
    if (this.porQuitar() === l.key) this.marcarPorQuitar(null); // Contó 0: no vino, se sigue como faltante.
    // Contado y todavía falta: queda al frente para pedirlo al surtidor o confirmar «No hay».
    if (this.estadoDe(l) === 'falta' || this.estadoDe(l) === 'sobra') this.elegido.set(l.key);
    // [MCP.73] Quien usa lector de pantalla también oye la pregunta.
    if (preguntaCantidad(this.marca(l))) this.anuncio.set(`${l.product_name}: ¿el cliente se lleva sólo ${cantidadTexto(n, l.unit)}?`);
  }

  // ── [MCP.46] Cambiar un faltante por otro producto, para que la venta no se pierda ─────────────────────────
  /** El faltante que se está cambiando: lo buscado, los candidatos (el buscador del surtidor) y el elegido a contar. */
  readonly cambiando = signal<{
    key: string; q: string; estado: 'buscando' | 'listo' | 'error'; error?: string;
    candidatos: PresaleSubstituteCandidate[]; elegido?: { c: PresaleSubstituteCandidate; unit: string; factor: number; por: Identificacion }; texto: string;
  } | null>(null);
  readonly puedeCambiarse = puedeCambiarse;
  readonly puedeQuedarse = puedeQuedarse;

  /** Abre el panel con las sugerencias del buscador (mismo nombre o proveedor, con precio y sin estar agotado). */
  abrirCambio(l: PresaleReviewLine): void {
    this.editando.set(null);
    this.otraUnidad.set(null);
    this.cambiando.set({ key: l.key, q: '', estado: 'buscando', candidatos: [], texto: '' });
    this.pedirSustitutos(l.key, '');
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLInputElement>('#rv-sus-q')?.focus({ preventScroll: true }), { injector: this.injector });
  }

  private pedirSustitutos(key: string, q: string): void {
    const d = this.detalle();
    if (!d) return;
    this.api.substitutes(d.order.order_id, key, q).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        const cb = this.cambiando();
        if (!cb || cb.key !== key) return;
        // Lo escaneado o el SKU exacto se elige solo (se tiene en la mano); el nombre deja escoger.
        const unico = q && r.data.length === 1 && (r.data[0].sku === q.trim() || /^\d{8,}$/.test(q.trim())) ? r.data[0] : null;
        this.cambiando.set({ ...cb, estado: 'listo', candidatos: r.data });
        if (unico) this.elegirSustituto(unico);
      },
      error: (e) => {
        const cb = this.cambiando();
        if (cb && cb.key === key) this.cambiando.set({ ...cb, estado: 'error', error: motivoHttp(e, 'buscar el producto') });
      },
    });
  }

  buscarSustituto(ev: Event): void {
    ev.preventDefault();
    const cb = this.cambiando();
    const q = (ev.target as HTMLInputElement).value.trim();
    if (!cb || !q) return;
    this.cambiando.set({ ...cb, q, estado: 'buscando', candidatos: [] });
    this.pedirSustitutos(cb.key, q);
  }

  /** Elige el producto que se pone en lugar del faltante y pide cuántos (casilla vacía, como siempre). */
  elegirSustituto(c: PresaleSubstituteCandidate): void {
    const cb = this.cambiando();
    // [MCP.49] Arranca en la unidad del renglón que faltó si el sustituto la tiene (antes, siempre la primera).
    const propia = this.detalle()?.lines.find((x) => x.key === cb?.key)?.unit?.trim().toUpperCase();
    const u = c.units.find((x) => x.unit === propia) ?? c.units[0];
    if (!cb || !u) return;
    const q = cb.q.trim();
    const por: Identificacion = q && c.sku === q ? 'sku' : /^\d{8,}$/.test(q) ? 'codigo' : 'busqueda';
    this.cambiando.set({ ...cb, elegido: { c, unit: u.unit, factor: u.factor, por }, texto: '' });
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLInputElement>('#rv-sus-conteo')?.focus({ preventScroll: true }), { injector: this.injector });
  }

  alTeclearSus(ev: Event): void {
    const cb = this.cambiando();
    if (cb) this.cambiando.set({ ...cb, texto: (ev.target as HTMLInputElement).value });
  }

  errorSus(): string | null {
    const cb = this.cambiando();
    if (!cb?.elegido) return null;
    const r = leerConteo(cb.texto, cb.elegido.unit);
    if (r && 'codigo' in r) return 'Eso parece un código, no una cantidad.';
    if (r && 'n' in r && r.n <= 0) return 'Pon al menos uno.';
    return r && 'error' in r ? r.error : null;
  }

  guardarSustituto(ev: Event, l: PresaleReviewLine): void {
    ev.preventDefault();
    const cb = this.cambiando();
    if (!cb?.elegido) return;
    const r = leerConteo(cb.texto, cb.elegido.unit);
    if (!r || !('n' in r) || r.n <= 0) return;
    const e = cb.elegido;
    this.cambiando.set(null);
    this.hacer(l, { tipo: 'sustituir', sustituto: {
      product_id: e.c.product_id, product_name: e.c.product_name, sku: e.c.sku, unit: e.unit, factor: e.factor, contado: r.n, por: e.por,
    } });
    this.anuncio.set(`${l.product_name}: en su lugar van ${cantidadTexto(r.n, e.unit)} de ${e.c.product_name}.`);
  }

  /** `[MCP.49]` Cambia la unidad de lo que se pone; lo tecleado se queda y el foco vuelve a la cantidad. */
  unidadDeSustituto(u: PresaleSubstituteUnit): void {
    const cb = this.cambiando();
    if (!cb?.elegido) return;
    this.cambiando.set({ ...cb, elegido: { ...cb.elegido, unit: u.unit, factor: u.factor } });
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLInputElement>('#rv-sus-conteo')?.focus({ preventScroll: true }), { injector: this.injector });
  }

  // ── [MCP.77] D1: agregar un producto que no venía en el pedido (el cliente lo pidió o aceptó un cambio) ───────
  readonly motivosAgregar = MOTIVOS_AGREGAR_EN_CAJA;
  readonly agregados = signal<AgregadoCaja[]>([]);
  readonly agregando = signal<{
    q: string; estado: 'inicio' | 'buscando' | 'listo' | 'error'; error?: string; candidatos: PresaleReviewAddCandidate[];
    elegido?: { c: PresaleReviewAddCandidate; unit: string; factor: number; por: Identificacion }; texto: string; motivo: MotivoLinea;
    /** `[MCP.77]` D2: lo escaneado, en piezas (ausente = se tecleó) y qué dijo la última lectura. */
    piezas?: number; lectura?: { tono: 'ok' | 'warn'; texto: string } | null;
  } | null>(null);

  abrirAgregar(): void {
    this.agregando.set({ q: '', estado: 'inicio', candidatos: [], texto: '', motivo: { reason: MOTIVO_AGREGAR_POR_OMISION, note: '' } });
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLInputElement>('#rv-ag-q')?.focus({ preventScroll: true }), { injector: this.injector });
  }

  cancelarAgregar(): void {
    this.agregando.set(null);
    this.listoParaEscanear();
  }

  buscarAgregar(ev: Event): void {
    ev.preventDefault();
    const d = this.detalle();
    const ag = this.agregando();
    const campo = ev.target as HTMLInputElement;
    if (!d || !ag || campo.value.trim().length < 2) return;
    const q = campo.value.trim();
    campo.value = '';
    this.buscarParaAgregar(q);
  }

  /** `[MCP.77]` D1: lo escaneado o escrito que no viene en el pedido: se abre «Agregar» con eso ya buscado. */
  agregarLoLeido(q: string): void {
    this.otrosPedidos.set(null);
    this.avisoEscaneo.set(null);
    this.agregando.set({ q: '', estado: 'inicio', candidatos: [], texto: '', motivo: { reason: MOTIVO_AGREGAR_POR_OMISION, note: '' } });
    this.buscarParaAgregar(q);
  }

  private buscarParaAgregar(q: string): void {
    const d = this.detalle();
    const ag = this.agregando();
    if (!d || !ag || q.length < 2) return;
    this.agregando.set({ ...ag, q, estado: 'buscando', candidatos: [] });
    this.api.addCandidates(d.order.order_id, q).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        const x = this.agregando();
        if (!x || x.q !== q) return;
        // Lo que ya se agregó no se ofrece otra vez: se cuenta en lo agregado.
        const ya = new Set(this.agregados().map((a) => a.product_id));
        const data = r.data.filter((c) => !ya.has(c.product_id));
        this.agregando.set({ ...x, estado: 'listo', candidatos: data });
        // Lo escaneado o el SKU exacto se elige solo (se tiene en la mano); el nombre deja escoger.
        const unico = data.length === 1 && (data[0].sku === q || /^\d{8,}$/.test(q)) ? data[0] : null;
        if (unico) {
          this.elegirAgregar(unico);
          // [MCP.77] D2: con «Sólo escáner», la lectura que lo encontró ya es la primera pieza (o caja).
          if (this.modoEscaner() && /^\d{8,}$/.test(q)) this.aplicarLecturaAgregar(q);
        }
      },
      error: (e) => {
        const x = this.agregando();
        if (x && x.q === q) this.agregando.set({ ...x, estado: 'error', error: motivoHttp(e, 'buscar el producto') });
      },
    });
  }

  elegirAgregar(c: PresaleReviewAddCandidate): void {
    const ag = this.agregando();
    const u = c.units[0];
    if (!ag || !u) return;
    const por: Identificacion = c.sku === ag.q ? 'sku' : /^\d{8,}$/.test(ag.q) ? 'codigo' : 'busqueda';
    this.agregando.set({ ...ag, elegido: { c, unit: u.unit, factor: u.factor, por }, texto: '', piezas: undefined, lectura: null });
    // [MCP.77] D2: con «Sólo escáner» el foco va al lector (cada lectura suma); si no, a teclear cuántos.
    const campo = this.modoEscaner() ? '#rv-ag-lee' : '#rv-ag-conteo';
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLInputElement>(campo)?.focus({ preventScroll: true }), { injector: this.injector });
  }

  unidadAgregar(u: PresaleSubstituteUnit): void {
    const ag = this.agregando();
    if (!ag?.elegido) return;
    this.agregando.set({ ...ag, elegido: { ...ag.elegido, unit: u.unit, factor: u.factor }, piezas: undefined, lectura: null });
  }

  alTeclearAgregar(ev: Event): void {
    const ag = this.agregando();
    // Teclear manda: lo escaneado deja de contar aparte.
    if (ag) this.agregando.set({ ...ag, texto: (ev.target as HTMLInputElement).value, piezas: undefined, lectura: null });
  }

  /** `[MCP.77]` D2: una lectura del lector mientras se agrega (el campo no abre teclado). */
  leerAlAgregar(ev: Event): void {
    ev.preventDefault();
    const campo = ev.target as HTMLInputElement;
    const q = campo.value.trim();
    campo.value = '';
    if (q) this.aplicarLecturaAgregar(q);
  }

  /** Suma lo que trae el código leído (D2.1), o dice por qué no (D2.2, D2.3). Lo de antes, en piezas: lo escaneado o lo tecleado. */
  private aplicarLecturaAgregar(q: string): void {
    const ag = this.agregando();
    const e = ag?.elegido;
    if (!ag || !e) return;
    const t = ag.texto.trim() ? leerConteo(ag.texto, e.unit) : null;
    const antes = ag.piezas ?? (t && 'n' in t && t.n > 0 ? t.n * e.factor : 0);
    const r = sumaAlAgregar(e.c, antes, q);
    if (r.tipo === 'no_suma') {
      this.agregando.set({ ...ag, lectura: { tono: 'warn', texto: r.texto } });
      this.anuncio.set(r.texto);
      tocarSenal('pregunta', this.reproductor);
      return;
    }
    const txt = `${cantidadTexto(r.cantidad, r.unit)} de ${e.c.product_name}.`;
    this.agregando.set({ ...ag, elegido: { ...e, unit: r.unit, factor: r.factor, por: 'codigo' }, texto: String(r.cantidad), piezas: r.piezas, lectura: { tono: 'ok', texto: txt } });
    this.anuncio.set(txt);
    tocarSenal('reconocido', this.reproductor);
  }

  motivoDeAgregar(m: MotivoLinea): void {
    const ag = this.agregando();
    if (ag) this.agregando.set({ ...ag, motivo: m });
  }

  motivoAgregarIncompleto(): boolean {
    const ag = this.agregando();
    return !!ag && motivosIncompletos({ x: ag.motivo }, ['x'], MOTIVOS_AGREGAR_EN_CAJA, MOTIVO_AGREGAR_POR_OMISION).length > 0;
  }

  errorAgregar(): string | null {
    const ag = this.agregando();
    if (!ag?.elegido || !ag.texto.trim()) return null;
    const r = leerConteo(ag.texto, ag.elegido.unit);
    if (r && 'codigo' in r) return 'Eso parece un código, no una cantidad.';
    if (r && 'n' in r && r.n <= 0) return 'Pon al menos uno.';
    return r && 'error' in r ? r.error : null;
  }

  guardarAgregado(ev: Event): void {
    ev.preventDefault();
    const ag = this.agregando();
    if (!ag?.elegido || this.motivoAgregarIncompleto()) return;
    const r = leerConteo(ag.texto, ag.elegido.unit);
    if (!r || !('n' in r) || r.n <= 0) return;
    const e = ag.elegido;
    this.agregados.update((xs) => [...xs, {
      product_id: e.c.product_id, product_name: e.c.product_name, sku: e.c.sku, unit: e.unit, factor: e.factor, contado: r.n, por: e.por, motivo: ag.motivo,
    }]);
    this.agregando.set(null);
    this.guardarAvance();
    this.anuncio.set(`Se agregan ${cantidadTexto(r.n, e.unit)} de ${e.c.product_name} al pedido.`);
    this.listoParaEscanear();
  }

  quitarAgregado(i: number): void {
    this.agregados.update((xs) => xs.filter((_, j) => j !== i));
    this.guardarAvance();
  }

  motivoAgregarTxt(m: MotivoLinea): string {
    const l = MOTIVOS_AGREGAR_EN_CAJA.find((x) => x.key === m.reason)?.label ?? m.reason;
    return m.note.trim() ? `${l}: ${m.note.trim()}` : l;
  }

  // ── [MCP.50] Contar el MISMO producto en una presentación más chica (no llegó la caja completa) ─────────────
  readonly otraUnidad = signal<{
    key: string; estado: 'buscando' | 'listo' | 'error'; error?: string; units: PresaleSubstituteUnit[]; elegida?: PresaleSubstituteUnit; texto: string;
  } | null>(null);

  abrirOtraUnidad(l: PresaleReviewLine): void {
    const d = this.detalle();
    if (!d) return;
    this.cambiando.set(null);
    this.editando.set(null);
    this.otraUnidad.set({ key: l.key, estado: 'buscando', units: [], texto: '' });
    this.api.otherUnits(d.order.order_id, l.key).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        const ou = this.otraUnidad();
        if (!ou || ou.key !== l.key) return;
        // Con una sola presentación no se pregunta cuál: ya se sabe.
        this.otraUnidad.set({ ...ou, estado: 'listo', units: r.units, elegida: r.units.length === 1 ? r.units[0] : undefined });
        if (r.units.length === 1) this.enfocarOtraUnidad();
      },
      error: (e) => {
        const ou = this.otraUnidad();
        if (ou && ou.key === l.key) this.otraUnidad.set({ ...ou, estado: 'error', error: motivoHttp(e, 'leer sus otras presentaciones') });
      },
    });
  }

  elegirOtraUnidad(u: PresaleSubstituteUnit): void {
    const ou = this.otraUnidad();
    if (!ou) return;
    this.otraUnidad.set({ ...ou, elegida: u });
    this.enfocarOtraUnidad();
  }

  private enfocarOtraUnidad(): void {
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLInputElement>('#rv-ou-conteo')?.focus({ preventScroll: true }), { injector: this.injector });
  }

  /** Cuántas caben de lo que faltó, en la unidad elegida: la misma regla que el servidor y que Surtir. */
  topeOtraUnidad(l: PresaleReviewLine, u: PresaleSubstituteUnit): number {
    return topeEnUnidad(this.faltan(l) * Number(l.factor), u);
  }

  alTeclearOtraUnidad(ev: Event): void {
    const ou = this.otraUnidad();
    if (ou) this.otraUnidad.set({ ...ou, texto: (ev.target as HTMLInputElement).value });
  }

  errorOtraUnidad(l: PresaleReviewLine): string | null {
    const ou = this.otraUnidad();
    if (!ou?.elegida || !ou.texto.trim()) return null;
    const r = leerConteo(ou.texto, ou.elegida.unit);
    if (r && 'codigo' in r) return 'Eso parece un código, no una cantidad.';
    if (r && 'error' in r) return r.error;
    if (r && 'n' in r) {
      if (r.n <= 0) return 'Pon al menos uno.';
      const tope = this.topeOtraUnidad(l, ou.elegida);
      if (r.n > tope) return `De lo que faltó caben ${tope} ${ou.elegida.unit}.`;
    }
    return null;
  }

  guardarOtraUnidad(ev: Event, l: PresaleReviewLine): void {
    ev.preventDefault();
    const ou = this.otraUnidad();
    if (!ou?.elegida || !l.product_id || this.errorOtraUnidad(l)) return;
    const r = leerConteo(ou.texto, ou.elegida.unit);
    if (!r || !('n' in r) || r.n <= 0) return;
    const u = ou.elegida;
    this.otraUnidad.set(null);
    this.hacer(l, { tipo: 'sustituir', sustituto: {
      product_id: l.product_id, product_name: l.product_name, sku: l.sku ?? null, unit: u.unit, factor: u.factor, contado: r.n, por: null, mismo: true,
    } });
    this.anuncio.set(`${l.product_name}: van ${cantidadTexto(r.n, u.unit)} en lugar de ${l.unit} completa.`);
  }

  cancelarOtraUnidad(): void {
    this.otraUnidad.set(null);
    this.listoParaEscanear();
  }

  cancelarCambio(): void {
    this.cambiando.set(null);
    this.listoParaEscanear();
  }

  cancelarConteo(): void {
    this.editando.set(null);
    this.marcarPorQuitar(null);
    this.listoParaEscanear();
  }

  anterior(): void {
    const hist = this.progreso().hist;
    const ultimo = hist[hist.length - 1]?.key ?? null;
    this.porQuitar.set(null);
    this.cambiar(deshacer(this.progreso()));
    // [MCP.10.2] Regresa a ESE producto, aunque antes en la lista haya otros pendientes.
    this.elegido.set(ultimo);
    this.anuncio.set('Regresaste al producto anterior.');
    this.listoParaEscanear();
  }

  textoExistencia(l: PresaleReviewLine): string {
    const s = l.stock;
    if (!s || s.state === 'sin_dato') return 'No se pudo saber si hay en el sistema.';
    if (s.state === 'agotado') return 'El sistema dice que no hay.';
    if (s.state === 'no_se_maneja') return 'El sistema dice que esta sucursal no lo maneja.';
    return s.qty == null ? 'El sistema dice que sí hay.' : `El sistema dice que sí hay (${cantidadTexto(s.qty, l.unit)}).`;
  }

  /** `[MCP.73]` Nada de este renglón se cobra. Lo que llegó incompleto y el cliente aceptó SÍ se cobra: no va en rojo. */
  noSeCobra(x: PresaleReviewLine): boolean {
    const m = this.marca(x);
    return m?.estado === 'quitado' || (m?.estado === 'nohay' && (!x.restorable || !((m.contado ?? 0) > 0)));
  }

  textoRenglon(x: PresaleReviewLine): string {
    const m = this.marca(x);
    if (m?.estado === 'nohay' && !this.noSeCobra(x)) return `${m.vienen} de ${x.ordered} · se cobra lo que hay`;
    if (m?.estado === 'nohay') return `${m.vienen} de ${x.ordered} · no hubo`;
    // [MCP.55]
    if (m?.estado === 'quitado') return `quitado · devuelve ${cantidadTexto(m.contado ?? 0, x.unit)}`;
    return cantidadTexto(x.ordered, x.unit);
  }

  /** `[MCP.40.3.1]` El ticket quedó escrito y ligado: se dice y se refresca la bandeja (el pedido ya no espera cobro). */
  alCobrarEnKepler(d: PresaleReviewDetail, folio: string): void {
    const t = `${d.order.code} cobrado en Kepler: ticket ${folio}`;
    // [MCP.77.4] Si se cobró antes de que la etiqueta estuviera lista, sale ahora (sola).
    this.soltarEtiquetaPendiente();
    this.toast.add({ severity: 'success', summary: t, life: 7000 });
    this.anuncio.set(t);
    this.cargar(true);
  }

  terminar(d: PresaleReviewDetail): void {
    let cuerpo;
    try {
      cuerpo = cuerpoDeCierre(d.lines, this.progreso());
    } catch (e) {
      this.toast.add({ severity: 'warn', summary: (e as Error).message, life: 6000 });
      return;
    }
    // [MCP.18] El justificante va sólo en lo que la caja deja por debajo de lo surtido.
    const conMotivo = new Set(this.pidenMotivo().map((l) => l.key));
    // [MCP.46] Sin perder lo demás del cuerpo (los productos puestos en lugar de un faltante).
    cuerpo = { ...cuerpo, lines: cuerpo.lines.map((x) => (conMotivo.has(x.key) ? { ...x, ...camposDeMotivo(this.motivoDeLinea(x.key)) } : x)) };
    // [MCP.77] D1: lo agregado en caja viaja aparte, con su motivo; el servidor pone la unidad y el precio de Kepler.
    const adds: PresaleReviewAddition[] = this.agregados().map((a) => {
      const m = camposDeMotivo(a.motivo);
      return { product_id: a.product_id, quantity: a.contado, qty_unit: a.unit, qty_factor: a.factor, identified_by: a.por, reason: m.reason, reason_note: m.reason_note ?? null };
    });
    if (adds.length) cuerpo = { ...cuerpo, additions: adds };
    // [MCP.78] Los duplicados que la caja cambia por su versión activa.
    const swaps = this.cambiosAVersion(d);
    if (swaps.length) cuerpo = { ...cuerpo, swaps };
    this.trabajando.set(true);
    this.api.finish(d.order.order_id, cuerpo).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.trabajando.set(false);
        this.borrarGuardado(d.order.order_id);
        const cambio = r.review.total_after !== r.review.total_before;
        const t = cambio
          ? `${d.order.code} revisado. Total a cobrar: ${this.dinero(r.review.total_after)}`
          : `${d.order.code} revisado. Total a cobrar: ${this.dinero(r.review.total_after)} (sin cambios)`;
        this.toast.add({ severity: 'success', summary: t, life: 7000 });
        this.anuncio.set(t);
        // [MCP.54] Dónde dejarlo: a la vista hasta el siguiente cierre, y en la etiqueta.
        const lugar = r.review.place ?? null;
        const tl = textoLugar(lugar);
        this.ultimoLugar.set({ folio: d.order.code, texto: tl ?? lugar?.note ?? 'Déjalo donde siempre.', conLugar: !!tl });
        if (tl) this.anuncio.set(`${t}. Déjalo en ${tl}.`);
        // [MCP.51] Revisado = sale sola la etiqueta del pedido (QR + barras), sin tocar «Etiqueta» (el dev, 2026-12-14).
        // [MCP.77.4] Si quien revisa cobra aquí, espera al cobro y sale con el ticket.
        this.etiquetaAlTerminar(d, lugar);
        // [MCP.40.3.1] Quien cobra en Kepler se queda en el pedido ya revisado: ahí está «Cobrar en Kepler».
        // Antes saltaba al siguiente y el botón no se veía nunca sin volver a abrirlo desde la lista.
        if (this.puedeCobrarEnKepler) {
          this.cargar(true);
          this.abrir(d.order.order_id, false);
          return;
        }
        const sig = this.otros()[0];
        this.cargar(true);
        if (sig) this.abrir(sig.order_id);
        else this.cerrarDetalle();
      },
      error: (e) => this.revisarCierre(d, e, conMotivo.size),
    });
  }

  /**
   * `[GP.RF.46]` Un cierre rechazado puede estar hecho: medido en prod el 2026-11-20, 3 «ya lo revisó … a las 10:30» en
   * 9 s, de la misma persona sobre el mismo pedido (el primer toque sí se guardó; la pantalla no avanzaba y volvió a
   * tocar). Con 409, 5xx o sin respuesta se relee el pedido: si ya quedó revisado, se borra lo guardado en el celular y
   * se sigue con el siguiente diciendo quién lo revisó; si no, el error de siempre. Como `[GP.RF.44]` en Surtir.
   */
  private revisarCierre(d: PresaleReviewDetail, e: unknown, bajados: number): void {
    const status = Number((e as { status?: unknown })?.status ?? 0) || 0;
    const fallo = () => {
      this.trabajando.set(false);
      this.reportarRechazo(d, e, bajados);
      this.toast.add({ severity: 'error', summary: mensaje(e, 'No se pudo terminar la revisión.'), life: 8000 });
    };
    if (status !== 0 && status !== 409 && status < 500) return fallo();
    this.api.detail(d.order.order_id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (x) => {
        const r = x.order.reviewed;
        if (!r) return fallo();
        this.trabajando.set(false);
        this.reportarRechazo(d, e, bajados, true);
        this.borrarGuardado(d.order.order_id);
        const quien = r.user_id === this.auth.user()?.sub ? 'lo revisaste tú' : `lo revisó ${r.name}`;
        const txt = `${d.order.code} ya está revisado: ${quien} a las ${hora.format(new Date(r.at))}.`;
        this.toast.add({ severity: 'info', summary: txt, life: 7000 });
        this.anuncio.set(txt);
        // [MCP.51] Si el primer toque fue suyo, la respuesta se perdió y la etiqueta no salió: sale ahora. Si lo
        // revisó otra caja, la imprimió esa caja.
        if (r.user_id === this.auth.user()?.sub) this.etiquetaAlTerminar(d);
        // [MCP.69] La misma regla de `terminar()`: quien cobra se queda aquí; saltar al siguiente lo dejaba sin cobrar.
        if (this.puedeCobrarEnKepler) {
          this.cargar(true);
          this.abrir(d.order.order_id, false);
          return;
        }
        const sig = this.otros()[0];
        this.cargar(true);
        if (sig) this.abrir(sig.order_id);
        else this.cerrarDetalle();
      },
      error: () => fallo(),
    });
  }

  /**
   * `[GP.RF.42]` Un cierre rechazado en caja deja su MOTIVO, como Surtir ([GP.RF.23]). Medido en prod
   * (30 días al 2026-11-14): la caja vio rechazados 20 de 187 cierres (10.7 %, todos 4xx) y el motivo
   * no quedaba en ningún lado: el servidor no lo guarda y el aviso dura 8 s. Va por el canal de
   * incidentes (`kind: 'error'`): el código, el mensaje del servidor y lo que separa las causas
   * candidatas —otra caja ya lo revisó (cuánto llevaba abierto), una revisión guardada de antes
   * (retomado), renglones bajados con su motivo—. Nada de lo que la persona escribe.
   */
  private reportarRechazo(d: PresaleReviewDetail, e: unknown, bajados: number, yaGuardado?: boolean): void {
    const status = Number((e as { status?: unknown })?.status ?? 0) || 0;
    this.uso.reportarIncidente('revision_cierre_rechazado', {
      accion: 'revisar_terminar',
      status,
      motivo: mensaje(e, '').slice(0, 300),
      order_id: d.order.order_id,
      renglones: d.lines.length,
      bajados,
      retomado: this.retomado,
      minutos_abierto: this.abiertoEn ? Math.round((Date.now() - this.abiertoEn) / 60000) : null,
      // [GP.RF.46] Sólo cuando se releyó: true = ya estaba revisado (rechazo falso).
      ...(yaGuardado === undefined ? {} : { ya_guardado: yaGuardado }),
    });
  }

  /** «Sin revisar · hace N días» si el surtidor lo terminó antes de hoy; si es de hoy, nada. */
  /** `[MCP.24]` «Ayer» pide ese día al servidor; «Hoy» es la bandeja viva. */
  elegirPestana(p: 'ayer' | 'hoy' | 'dia'): void {
    if (p === 'ayer') { this.irADia(sumarDiasIso(this.hoy(), -1)); return; }
    if (p === 'dia') return;
    this.pestana.set('hoy');
    this.diaElegido.set(null);
  }
  elegirFecha(d: Date | null): void {
    if (!(d instanceof Date) || Number.isNaN(d.getTime())) return;
    this.irADia(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
  }
  /** `[MCP.24]` Abre lo surtido un día, revisado o no. */
  irADia(fecha: string): void {
    if (fecha === this.hoy()) { this.elegirPestana('hoy'); return; }
    this.pestana.set(fecha === sumarDiasIso(this.hoy(), -1) ? 'ayer' : 'dia');
    this.diaElegido.set(fecha);
    this.cargarDia(fecha);
  }
  recargarVista(): void {
    const d = this.diaElegido();
    if (this.enDia() && d) this.cargarDia(d);
    else this.cargar();
  }
  private cargarDia(fecha: string): void {
    this.bandejaDia.set(null);
    this.errorDia.set(null);
    this.cargandoDia.set(true);
    this.api.inbox(fecha).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (b) => {
        if (this.diaElegido() !== fecha) return;
        this.bandejaDia.set(b);
        this.cargandoDia.set(false);
      },
      error: (e) => {
        if (this.diaElegido() !== fecha) return;
        this.cargandoDia.set(false);
        this.errorDia.set(mensaje(e, 'No se pudieron cargar los pedidos de ese día.'));
      },
    });
  }
  etiqueta(fecha: string): string {
    return fecha ? etiquetaDia(fecha, this.hoy()) : '';
  }

  atraso(p: PresaleReviewInboxRow): string | null {
    const hoy = this.bandeja()?.today;
    return hoy ? textoAtraso(diasSinRevisar(p.finished.at, hoy)) : null;
  }

  dinero(n: number | string | null | undefined): string { return pesos.format(Number(n) || 0); }
  horaDe(iso: string | null | undefined): string { return iso ? hora.format(new Date(iso)) : ''; }

  private cambiar(p: ProgresoPedido): void {
    this.progreso.set(p);
    this.guardarAvance();
  }

  private guardarAvance(): void {
    const id = this.abierto();
    if (!id) return;
    const a: AvanceGuardado = { ...this.progreso(), de: this.auth.user()?.sub ?? null, motivos: this.motivosLinea(), conteo: this.editando(), porQuitar: this.porQuitar(), agregados: this.agregados() };
    try { localStorage.setItem(LLAVE + id, JSON.stringify(a)); } catch { /* sin almacenamiento: sólo se pierde al recargar */ }
  }

  /**
   * `[MCP.10.2]` Tras tocar uno de abajo de la lista, el producto en grande queda arriba, fuera de la
   * vista en un pedido largo: se lleva la vista y el foco ahí (el botón tocado ya no existe).
   */
  private enfocarActual(): void {
    afterNextRender(() => {
      const raiz = this.host.nativeElement;
      // [MCP.10.3] Con lector, arriba queda el campo (con el aviso del escaneo) y debajo el producto en grande.
      (raiz.querySelector<HTMLElement>('.rv-scan') ?? raiz.querySelector<HTMLElement>('.rv-actual'))?.scrollIntoView?.({ block: 'start' });
      this.enfocarLector(raiz);
    }, { injector: this.injector });
  }

  /** `[MCP.10.3]` Deja el foco en el campo del lector, sin mover la vista. */
  private listoParaEscanear(): void {
    afterNextRender(() => this.enfocarLector(this.host.nativeElement), { injector: this.injector });
  }

  private enfocarLector(raiz: HTMLElement): void {
    // En celular (dedo, sin lector) no se le da el foco al campo: abriría el teclado en cada toque.
    const tactil = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    const campo = this.escanerInput()?.nativeElement;
    // [MCP.77] En modo escáner el campo no abre teclado (inputmode none): el foco se le queda siempre.
    if (campo && (!tactil || this.modoEscaner())) campo.focus({ preventScroll: true });
    else raiz.querySelector<HTMLElement>('.rv-actual')?.focus({ preventScroll: true });
  }

  private anunciarSiguiente(): void {
    const l = this.actual();
    this.anuncio.set(l ? `Ahora revisa: ${l.product_name}` : 'Pedido revisado. Ya puedes terminar.');
  }

  /** Lo guardado sólo vale si es del mismo pedido tal como está hoy (mismos renglones). */
  private leerGuardado(d: PresaleReviewDetail): AvanceGuardado | null {
    try {
      const raw = localStorage.getItem(LLAVE + d.order.order_id);
      if (!raw) return null;
      const p = JSON.parse(raw) as AvanceGuardado;
      if (p?.de && p.de !== this.auth.user()?.sub) return null;
      const keys = d.lines.map((l) => l.key);
      return p?.marcas && keys.every((k) => p.marcas[k]) && Object.keys(p.marcas).length === keys.length ? p : null;
    } catch {
      return null;
    }
  }

  private borrarGuardado(orderId: string): void {
    try { localStorage.removeItem(LLAVE + orderId); } catch { /* nada que borrar */ }
  }

  private limpiarDetalle(): void {
    this.soltarEtiquetaPendiente();
    this.abierto.set(null);
    this.folioFuera.set(null);
    this.enfocarEtiqueta();
    this.detalle.set(null);
    this.editando.set(null);
    this.elegido.set(null);
    this.porQuitar.set(null);
    this.avisoEscaneo.set(null);
    this.otrosPedidos.set(null);
    this.filtro.set('');
    this.buscarAlAbrir = null;
    this.progreso.set({ marcas: {}, hist: [] });
    this.motivosLinea.set({});
    this.agregados.set([]);
    this.agregando.set(null);
  }
}

function mensaje(e: unknown, def: string): string {
  const m = (e as { error?: { message?: string | string[] } })?.error?.message;
  return Array.isArray(m) ? m.join(' · ') : m || def;
}
