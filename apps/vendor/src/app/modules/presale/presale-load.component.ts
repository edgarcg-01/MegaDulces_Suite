import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, HostListener, OnInit, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, Subject, Subscription, catchError, forkJoin, of, switchMap, timer } from 'rxjs';
import { SelectModule } from 'primeng/select';
import { coincideBusqueda, normalizarBusqueda } from '@megadulces/ui-web';
import { MEDIO_EN_ENTREGA_TXT, hojaDeLiquidacion, importeEstricto, sumaMedios, warehouseName } from '@megadulces/contracts';
import type {
  HojaLiquidacion,
  LoadGuide,
  MedioEnEntrega,
  MediosDeclarados,
  LoadGuideOrderRow,
  PresaleCandidate,
  PresaleFieldOrderDetail,
  PresaleFieldResponse,
  PresaleGuideSearchResponse,
  PresaleOrderRow,
  PresaleStage,
} from '@megadulces/contracts';
import { PresaleLoadService, type SucursalDeReparto } from './presale-load.service';
import { esSinSenal } from '../../core/http/sin-senal';
import { separar } from './rezagados.util';
import { hoyMx } from '../vendor/mis-pedidos-dia';
import { avisoGrupo, companeros, esDeGrupo, juntarGrupos, recoleccion } from './presale-grupos.util';

const ETAPA: Partial<Record<PresaleStage, string>> = {
  por_surtir: 'Por surtir',
  en_surtido: 'En surtido',
  en_caja: 'En caja',
  cobrado: 'Cobrado',
};

const money = (n: number | null | undefined): string =>
  '$' + Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** `[MCP.40.4.7]` La última sucursal que eligió quien reparte para varias: la siguiente vez ya no se le pregunta. */
export const SUCURSAL_GUARDADA = 'md.llevar.sucursal';

/** Lo que el servidor acepta en una carga (`MAX_POR_CARGA`). */
const MAX_POR_VEZ = 80;

const dm = (v: string | null | undefined): string => {
  if (!v) return '—';
  const [, m, d] = v.slice(0, 10).split('-');
  return d + '/' + m;
};

/**
 * `[MCP.5]` Llevar pedidos (Fase MCP, ADR-089): el repartidor o el vendedor elige en su celular los
 * pedidos de preventa que se lleva. Quedan en su guía de carga de hoy (una por ruta), y la cajera la
 * imprime para que la firme (D8).
 *
 * Pescar NO entrega ni cobra: sólo dice quién se lleva qué.
 *
 * `[MCP.6]` En una guía ya impresa, cada pedido se entrega aquí: el repartidor elige el documento
 * de Kepler que entrega (el más parecido al pedido arriba), dice si fue completo o con diferencia y
 * cuánto cobró en efectivo y en transferencia. Si no se pudo, registra el motivo y el pedido queda
 * libre para otro día. Nada de esto factura ni mueve inventario: el cobro ya ocurrió en Kepler.
 *
 * `[MCP.40.4.7]` Quién lleva qué (regla de negocio, 2026-12-13): el repartidor, los pedidos de todos los vendedores
 * de su sucursal; el del CEDIS, que da servicio a todas, elige primero la sucursal y ve los de ésa; el vendedor que
 * reparte, sólo los suyos. Las sucursales salen de su alcance (`me/scope`): con una sola no hay nada que elegir; con
 * varias, se le propone la que eligió la vez pasada (se recuerda en el teléfono) o la de su ficha, y si ninguna está
 * en su alcance, elige. «Mis guías de hoy» no se recorta: son todas las suyas.
 */
@Component({
  selector: 'app-presale-load',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule, SelectModule],
  template: `
    <div class="pl" [class.pl-dentro]="enPedidos()">
      @if (!enPedidos()) {
      <div class="pl-head">
        <div>
          <h1>Llevar pedidos</h1>
          <p class="sub">Elige los pedidos que te llevas. Quedan en tu guía de hoy y la caja la imprime para que la firmes.</p>
        </div>
        <button type="button" class="pl-refresh" [class.spinning]="loading()" [disabled]="loading()" (click)="actualizar()" aria-label="Actualizar"><i class="pi pi-refresh" aria-hidden="true"></i></button>
      </div>
      }

      @if (err(); as e) { <div class="pl-msg bad" role="alert">{{ e }}</div> }
      @if (msg(); as m) { <div class="pl-msg" [class.bad]="m.mal" role="status">{{ m.texto }}</div> }

      <div [attr.inert]="entregaId() ? '' : null">
      @if (loading() && !data()) {
        <div class="pl-skel" aria-busy="true"><div></div><div></div><div></div></div>
      } @else if (data(); as d) {
        <!-- [MCP.80] En «Pedidos» va primero lo que puede llevar; las guías, debajo. Sin pedidos por llevar, las guías suben. -->
        @if (!dia() && !pedidosPrimero()) { <ng-container [ngTemplateOutlet]="guias"></ng-container> }
        <ng-template #guias>
        @if (enPedidos()) {
          <h2 class="pl-h2">{{ buscandoGuias() ? 'Mis guías' : 'Mis guías de hoy' }}</h2>
          <!-- [MCP.84] Las de cualquier día, por palabras. Mientras busca, los resultados toman el lugar de las de hoy. -->
          <input class="pl-q" type="search" [ngModel]="qGuia()" (ngModelChange)="buscarGuia($event)" maxlength="80" enterkeyhint="search" autocomplete="off"
                 placeholder="Buscar guía: folio, cliente o fecha" aria-label="Buscar en tus guías de cualquier día" />
          @if (buscandoGuias()) {
            <div aria-live="polite">
            @if (errGuias(); as e) {
              <div class="pl-msg bad">{{ e }} <button type="button" class="pl-quitar" (click)="rebuscarGuias()">Reintentar</button></div>
            } @else if (guiasHalladas(); as r) {
              @for (g of r.data; track g.id) {
                <details class="pl-guia pl-hallada" [class.impresa]="g.status !== 'abierta'" [open]="r.data.length === 1">
                  <summary>
                    <span class="pl-o-main"><b class="mono">{{ g.folio }}</b>
                      <span class="pl-hallada-s">{{ fechaGuia(g.business_date) }} · {{ nombreSucursal(g.branch) }}</span>
                      <span class="pl-hallada-s">{{ enCarga(g.orders) }} {{ enCarga(g.orders) === 1 ? 'pedido' : 'pedidos' }} · <span class="num">{{ money(g.total) }}</span></span></span>
                    <span class="pl-tag" [class.ok]="g.status !== 'abierta'">{{ estadoGuia(g) }}</span>
                    <i class="pi pi-chevron-down" aria-hidden="true"></i>
                  </summary>
                  <ng-container *ngTemplateOutlet="cuerpo; context: { $implicit: g }"></ng-container>
                </details>
              } @empty { <p class="pl-src muted pl-sin">Ninguna guía tuya tiene «{{ qGuia().trim() }}». Prueba con menos palabras.</p> }
              @if (r.truncated) { <p class="pl-src muted pl-sin">Se muestran las {{ r.limit }} más recientes. Escribe otra palabra para encontrar la que buscas.</p> }
            } @else { <p class="pl-src muted pl-sin">Buscando…</p> }
            </div>
          } @else if (!d.mine.length) { <p class="pl-src muted pl-sin">Hoy no llevas guías.</p> }
        } @else if (d.mine.length) { <h2 class="pl-h2">Mis guías de hoy</h2> }
        @if (d.mine.length && !buscandoGuias()) {
          @if (porRecolectar().length) {
            <div class="pl-rec" role="note">
              <i class="pi pi-directions" aria-hidden="true"></i>
              <div>
                @for (r of porRecolectar(); track r.branch) {
                  <div><b>Recolectar en {{ nombreSucursal(r.branch) }}: {{ r.productos }} {{ r.productos === 1 ? 'producto' : 'productos' }}</b><span class="muted"> · {{ r.pedidos }} {{ r.pedidos === 1 ? 'pedido' : 'pedidos' }}@if (r.grupos.length) { de <span class="mono">{{ r.grupos.join(', ') }}</span> }</span></div>
                }
                <span class="muted">Partes de pedidos agrupados: pasa por ellas a esa sucursal. Todo el cobro se entrega en la caja del pedido.</span>
              </div>
            </div>
          }
          @for (g of d.mine; track g.id) {
            <section class="pl-guia" [class.impresa]="g.status !== 'abierta'">
              <div class="pl-guia-h">
                <div><b class="mono">{{ g.folio }}</b><span class="muted"> · {{ g.sales_route }} · {{ nombreSucursal(g.branch) }}</span></div>
                <span class="pl-tag" [class.ok]="g.status !== 'abierta'">{{ estadoGuia(g) }}</span>
              </div>
              <ng-container *ngTemplateOutlet="cuerpo; context: { $implicit: g }"></ng-container>
            </section>
          }
        }
        </ng-template>
        <ng-template #cuerpo let-g>
              @for (o of ordenados(g.orders); track o.order_id) {
                <div class="pl-guia-o" [class.hecho]="o.status !== 'cargado'">
                  <div class="pl-o-main">
                    <div class="pl-o-id"><span class="pl-o-cli">{{ o.customer_name || '—' }}</span><span class="mono muted">{{ o.code }}</span>@if (avisoGuia(o, g); as av) { <span class="pl-grp">{{ av }}</span> }</div>
                    @if (o.status === 'entregado') {
                      <div class="pl-o-cobro">
                        <span class="pl-chip ok" [class.dif]="o.delivery_outcome === 'con_diferencia'">{{ o.delivery_outcome === 'con_diferencia' ? 'Entregado con diferencia' : 'Entregado' }}</span>
                        <span class="num">{{ cobroTexto(o.cash_amount, o.transfer_amount, o.declared_media) }}</span>
                      </div>
                    } @else if (o.status !== 'cargado') {
                      <div class="pl-o-cobro">
                        <span class="pl-chip">{{ o.status === 'regreso' ? 'Regresó a caja' : 'No se entregó' }}</span>
                        @if (o.removed_reason) { <span class="muted">{{ o.removed_reason }}</span> }
                      </div>
                    } @else if (o.order_cancelled) {
                      <div class="pl-o-cobro"><span class="pl-chip bad-chip">Pedido cancelado: no lo entregues, regrésalo a caja</span></div>
                    }
                  </div>
                  <span class="num" [class.tachado]="o.status === 'no_entregado' || o.status === 'regreso' || o.order_cancelled">{{ money(o.document_total ?? o.total) }}</span>
                  @if (g.status === 'abierta') {
                    <button type="button" class="pl-quitar" [disabled]="!!ocupado()" (click)="quitar(o.order_id)" [attr.aria-label]="'Quitar ' + o.code">Quitar</button>
                  } @else if (o.status === 'cargado' && !o.order_cancelled) {
                    @if (!cobroDirecto(o)) {
                    <button type="button" class="pl-entregar" [disabled]="!!ocupado()" (click)="abrirEntrega(o.order_id)" [attr.aria-label]="'Entregar ' + o.code">Entregar</button>
                    }
                  }
                </div>
                @if (g.status !== 'abierta' && o.status === 'cargado' && !o.order_cancelled) {
                  @if (cobroDirecto(o); as t) {
                    <!-- [MCP.81] No se puede deshacer desde aquí: se confirma en el mismo lugar. -->
                    <div class="pl-dir">
                      @if (confirmando() === o.order_id) {
                        <b role="status">¿Te pagó {{ money(t) }} en efectivo?</b>
                        <button type="button" class="pl-entregar" [disabled]="!!ocupado()" (click)="entregarEnEfectivo(o)">{{ ocupado() === 'entregar' ? 'Guardando…' : 'Sí, entregado' }}</button>
                        <button type="button" class="pl-quitar" [disabled]="!!ocupado()" (click)="confirmando.set(null)">No</button>
                      } @else {
                        <button type="button" class="pl-entregar" [disabled]="!!ocupado()" (click)="confirmando.set(o.order_id)" [attr.aria-label]="'Entregado ' + o.code + ', cobré ' + money(t)">Entregado · cobré {{ money(t) }}</button>
                        <button type="button" class="pl-quitar" [disabled]="!!ocupado()" (click)="abrirEntrega(o.order_id)" [attr.aria-label]="'Otra forma de pago o no se entregó: ' + o.code">Otro…</button>
                      }
                    </div>
                  }
                }
              }
              <div class="pl-guia-f">
                <span>{{ enCarga(g.orders) }} {{ enCarga(g.orders) === 1 ? 'pedido' : 'pedidos' }} · <b class="num">{{ money(g.total) }}</b></span>
                @if (enPedidos() && g.status !== 'abierta' && hojas().get(g.id); as h) {
                  <span><b>{{ entregados(g.orders) }} de {{ enCarga(g.orders) }} entregados</b> · <span class="num">{{ money(h.cobrado) }}</span> cobrados</span>
                }
                <span class="muted">{{ g.status === 'liquidada' ? 'Liquidada en caja (' + (g.liquidation?.folio ?? '') + ').' : g.status === 'impresa' ? pendientesTexto(g.orders) : 'Pide en caja que la impriman para firmarla.' }}</span>
              </div>
              @if (g.status !== 'abierta' && hojas().get(g.id); as h) {
                <details class="pl-hoja">
                  <summary>Mi hoja de liquidación · entregas <b class="num">{{ money(h.cobrado) }}</b></summary>
                  <div class="pl-hoja-r"><span>Efectivo</span><b class="num">{{ money(h.efectivo) }}</b></div>
                  @if (h.transferencia.total) { <div class="pl-hoja-r"><span>Transferencias · {{ h.transferencia.pedidos }}</span><b class="num">{{ money(h.transferencia.total) }}</b></div> }
                  @for (m of mediosHoja; track m) {
                    @if (h.medios[m].total) { <div class="pl-hoja-r"><span>{{ medioHoja(m) }} · {{ h.medios[m].pedidos }}</span><b class="num">{{ money(h.medios[m].total) }}</b></div> }
                  }
                  <div class="pl-hoja-r pl-hoja-t"><span>Tickets de Kepler de lo entregado</span><b class="num">{{ money(h.tickets) }}</b></div>
                  <p class="pl-hoja-v" [class.bad]="h.diferencia !== null && h.diferencia !== 0">{{ veredictoHoja(h) }}</p>
                  @if (h.regresa.pedidos) { <div class="pl-hoja-r"><span>Regresa a caja · {{ h.regresa.pedidos }} {{ h.regresa.pedidos === 1 ? 'pedido' : 'pedidos' }}</span><b class="num">{{ money(h.regresa.total) }}</b></div> }
                  @if (h.por_entregar) { <p class="pl-src">Te {{ h.por_entregar === 1 ? 'falta 1 pedido' : 'faltan ' + h.por_entregar + ' pedidos' }} por entregar: la hoja cambia al entregarlos.</p> }
                  <p class="pl-src">Es lo que dices que cobraste. En caja cuentan lo que entregas y lo comparan contra los tickets de Kepler.</p>
                </details>
              }
        </ng-template>

        <!-- [MCP.91] Al ver otro día: sólo lo cobrado de ese día que todavía no va en una guía. Si no hay, no estorba. -->
        @if (!dia() || cobradosDelDia().length || eligeSucursal()) {
        <h2 class="pl-h2">{{ dia() ? 'Cobrados sin guía · ' + cobradosDelDia().length : enPedidos() ? 'Llevar pedidos' : 'Para llevar' }}</h2>
        @if (eligeSucursal()) {
          <!-- [MCP.40.4.7] Quien reparte para varias sucursales (el CEDIS) elige a cuál da servicio, y ve los pedidos de ésa. -->
          <label class="pl-suc-l" for="pl-suc">Sucursal a la que das servicio</label>
          <p-select inputId="pl-suc" [options]="opcionesSucursal()" optionLabel="label" optionValue="value"
                    [ngModel]="sucursal()" (ngModelChange)="elegirSucursal($event)"
                    placeholder="Elige la sucursal" appendTo="body" panelStyleClass="pl-suc-panel"></p-select>
        }
        @if (!enPedidos() || d.source !== 'propios') { <p class="pl-src muted" role="status">{{ fuenteTexto() }}</p> }
        @if (faltaElegir()) {
          <div class="pl-empty"><i class="pi pi-building" aria-hidden="true"></i><span>Elige la sucursal a la que vas a dar servicio.</span></div>
        } @else if (cambiando()) {
          <div class="pl-skel" aria-busy="true"><div></div><div></div></div>
        } @else if (dia()) {
          @for (p of cobradosDelDia(); track p.id) { <ng-container *ngTemplateOutlet="renglon; context: { $implicit: p }"></ng-container> }
        } @else {
        @if (d.available.length > 6) {
          <input class="pl-q" type="search" [ngModel]="q()" (ngModelChange)="q.set($event)" placeholder="Buscar cliente, folio o ruta" aria-label="Buscar cliente, folio o ruta" />
        }
        @if (!visibles().length) {
          <div class="pl-empty"><i class="pi pi-inbox" aria-hidden="true"></i><span>{{ d.available.length ? 'Ningún pedido con esa búsqueda.' : vacioTexto() }}</span></div>
        }
        @if (enPedidos()) {
          <!-- [MCP.80] Dentro de «Pedidos»: lo cobrado a la vista; lo que sigue en el almacén, plegado con su conteo. -->
          @if (visibles().length) {
            <h3 class="pl-h3">Listos para llevar · {{ listos().length }}</h3>
            @for (p of listos(); track p.id) { <ng-container *ngTemplateOutlet="renglon; context: { $implicit: p }"></ng-container> }
            @if (!listos().length) { <p class="pl-src muted">Ninguno cobrado todavía.</p> }
          }
          @if (enAlmacen().length) {
            <details class="pl-alm" [open]="!!q()">
              <summary>Todavía en el almacén · {{ enAlmacen().length }} <i class="pi pi-chevron-down" aria-hidden="true"></i></summary>
              @for (p of enAlmacen(); track p.id) { <ng-container *ngTemplateOutlet="renglon; context: { $implicit: p }"></ng-container> }
            </details>
          }
        } @else {
        @for (grupo of grupos(); track grupo.ruta) {
          <div class="pl-ruta">{{ grupo.ruta }} <span class="muted">· {{ grupo.pedidos.length }}</span></div>
          @for (p of grupo.pedidos; track p.id) { <ng-container *ngTemplateOutlet="renglon; context: { $implicit: p }"></ng-container> }
        }
        }
        }
        }
        @if (!dia() && pedidosPrimero()) { <ng-container [ngTemplateOutlet]="guias"></ng-container> }
      }

      </div>
      <ng-template #renglon let-p>
            <label class="pl-card" [class.on]="elegidos().has(p.id)">
              <input type="checkbox" [checked]="elegidos().has(p.id)" (change)="toggle(p.id)" [attr.aria-label]="'Llevar ' + p.code" />
              <div class="pl-card-b">
                <div class="pl-card-t"><span class="pl-o-cli">{{ p.customer_name || '—' }}</span><b class="num">{{ money(p.link?.total ?? p.total) }}</b></div>
                <div class="pl-card-s">
                  <span class="mono">{{ p.code }}</span>
                  <span [class.bad]="p.due === 'vencido'">entrega {{ dm(p.requested_delivery_date) }}{{ p.due === 'vencido' ? ' · vencido' : p.due === 'hoy' ? ' · hoy' : '' }}</span>
                  @if (enPedidos() && p.stage === 'cobrado' ? null : etapa(p.stage); as e) { <span class="pl-chip">{{ e }}</span> }
                  @if (p.link) { <span class="pl-chip ok">Doc. {{ p.link.folio_digital }}</span> }
                </div>
                @if (aviso(p); as av) {
                  <div class="pl-card-s"><span class="pl-chip warn">{{ av }}</span>@if (p.group_code && p.group_code !== p.code) { <span>parte de <span class="mono">{{ p.group_code }}</span></span> } @else { <span>se llevan juntos</span> }</div>
                }
              </div>
            </label>
      </ng-template>

      @if (entregaId()) {
        <div class="pl-sheet" role="dialog" aria-modal="true" aria-labelledby="pl-sheet-t">
          <div class="pl-sheet-h">
            <h2 id="pl-sheet-t" tabindex="-1" #sheetTitle>{{ modo() === 'no' ? 'No se pudo entregar' : 'Entregar pedido' }}</h2>
            <button type="button" class="pl-refresh" (click)="cerrarEntrega()" aria-label="Cerrar"><i class="pi pi-times" aria-hidden="true"></i></button>
          </div>
          @if (errEntrega(); as e) { <div class="pl-msg bad" role="alert">{{ e }}</div> }
          @if (!detalle()) {
            @if (!errEntrega()) { <div class="pl-skel" aria-busy="true"><div></div><div></div></div> }
          } @else if (detalle(); as d) {
            <div class="pl-det">
              <div class="pl-card-t"><span class="pl-o-cli">{{ d.order.customer_name || '—' }}</span><span class="mono">{{ d.order.code }}</span></div>
              <div class="pl-card-s"><span>Guía <span class="mono">{{ d.guide.folio }}</span></span><span>{{ d.order.sales_route || 'Sin ruta' }}</span></div>
              <details class="pl-lines">
                <summary>{{ d.lines.length }} {{ d.lines.length === 1 ? 'producto' : 'productos' }} del pedido</summary>
                @for (l of d.lines; track $index) {
                  <div class="pl-line"><span class="pl-o-main">{{ l.description || l.sku || '—' }}</span><span class="num">{{ l.quantity }} {{ l.unit || '' }}</span></div>
                }
              </details>
            </div>

            @if (modo() === 'entregar') {
              <h3 class="pl-h3">Documento de Kepler que entregas</h3>
              @if (!opciones().length) {
                <div class="pl-msg bad">{{ sinDocumentoTexto(d) }}</div>
              } @else if (d.order.link) {
                <p class="pl-src">La caja ya ligó este documento. Si no es el que entregas, pide en caja que lo corrijan antes de confirmar.</p>
              } @else if (!folio()) {
                <p class="pl-src">Elige el documento que le entregas al cliente.</p>
              }
              @for (c of opciones(); track c.folio_digital) {
                <label class="pl-card" [class.on]="folio() === c.folio_digital" [class.off]="!!c.linked_to_order_code">
                  <input type="radio" name="pl-doc" [checked]="folio() === c.folio_digital" [disabled]="!!c.linked_to_order_code" (change)="elegirDocumento(c.folio_digital)" [attr.aria-label]="'Documento ' + c.folio_digital" />
                  <div class="pl-card-b">
                    <div class="pl-card-t"><span class="mono">{{ c.folio_digital }}</span><b class="num">{{ c.total === null ? '—' : money(c.total) }}</b></div>
                    <div class="pl-card-s">
                      <span>{{ dm(c.fecha) }}{{ c.caja !== null ? ' · caja ' + c.caja : '' }}</span>
                      @if (c.order_products) { <span>{{ c.shared_products }} de {{ c.order_products }} productos del pedido</span> }
                      @if (c.linked_to_order_code) { <span class="bad">Ya es del pedido {{ c.linked_to_order_code }}</span> }
                      @else if (d.order.link?.folio_digital === c.folio_digital) { <span class="pl-chip ok">Ligado en caja</span> }
                    </div>
                  </div>
                </label>
              }

              <h3 class="pl-h3">¿Cómo se entregó?</h3>
              <div class="pl-seg" role="group" aria-label="Resultado de la entrega">
                <button type="button" [attr.aria-pressed]="outcome() === 'completo'" [class.on]="outcome() === 'completo'" (click)="outcome.set('completo')">Completo</button>
                <button type="button" [attr.aria-pressed]="outcome() === 'con_diferencia'" [class.on]="outcome() === 'con_diferencia'" (click)="outcome.set('con_diferencia')">Con diferencia</button>
              </div>
              @if (outcome() === 'con_diferencia') {
                <textarea class="pl-q pl-ta" rows="2" maxlength="500" [ngModel]="nota()" (ngModelChange)="nota.set($event)" placeholder="Qué fue diferente (faltó, sobró, se rechazó…)" aria-label="Qué fue diferente"></textarea>
              }

              <h3 class="pl-h3">¿Cómo te pagó?</h3>
              @if (totalDoc(); as t) {
                <div class="pl-medios" role="group" aria-label="Cómo te pagó el cliente">
                  <button type="button" [attr.aria-pressed]="pagoCon() === 'efectivo'" [class.on]="pagoCon() === 'efectivo'" (click)="pagoTodo('efectivo', t)">Efectivo<span class="num">{{ money(t) }}</span></button>
                  @for (m of mediosRuta(); track m) {
                    @if (m !== 'cheques') {
                      <button type="button" [attr.aria-pressed]="pagoCon() === m" [class.on]="pagoCon() === m" (click)="pagoTodo(m, t)">{{ medioHoja(m) }}<span class="num">{{ money(t) }}</span></button>
                    }
                  }
                  <button type="button" [attr.aria-pressed]="pagoCon() === 'partes'" [class.on]="pagoCon() === 'partes'" (click)="pagoPartes()">Parte y parte<span>u otro medio</span></button>
                </div>
              }
              @if (pagoCon() && pagoCon() !== 'partes') {
                <p class="pl-src">{{ pagoTexto() }} Si fue de otra forma, toca «Parte y parte».</p>
              }
              @if (!totalDoc() || pagoCon() === 'partes') {
              <div class="pl-pago">
                <label>Efectivo<input class="pl-q num" type="number" inputmode="decimal" min="0" max="9999999.99" step="0.01" placeholder="0.00" [ngModel]="efectivo()" (ngModelChange)="efectivo.set($event)" /></label>
                <label>Transferencia<input class="pl-q num" type="number" inputmode="decimal" min="0" max="9999999.99" step="0.01" placeholder="0.00" [ngModel]="transf()" (ngModelChange)="transf.set($event)" /></label>
                @for (m of mediosRuta(); track m) {
                  <label>{{ medioHoja(m) }}<input class="pl-q num" type="number" inputmode="decimal" min="0" max="9999999.99" step="0.01" placeholder="0.00" [ngModel]="medios()[m] ?? null" (ngModelChange)="setMedio(m, $event)" /></label>
                }
              </div>
              }
              @if (num(transf()) > 0) {
                <input class="pl-q" type="text" maxlength="60" [ngModel]="ref()" (ngModelChange)="ref.set($event)" placeholder="Referencia de la transferencia" aria-label="Referencia de la transferencia" />
              }
              @if (cuadreTexto(); as t) { <p class="pl-src" [class.bad]="t.mal">{{ t.texto }}</p> }

              <button type="button" class="pl-go" [disabled]="!!faltaEntrega() || !!ocupado()" (click)="confirmarEntrega()">
                {{ ocupado() === 'entregar' ? 'Guardando…' : faltaEntrega() || 'Confirmar entrega' }}
              </button>
              <button type="button" class="pl-link" (click)="modo.set('no')">No se pudo entregar</button>
            } @else {
              <p class="pl-src">El pedido sale de tu guía y queda libre para salir otro día.</p>
              <textarea class="pl-q pl-ta" rows="3" maxlength="500" [ngModel]="motivo()" (ngModelChange)="motivo.set($event)" placeholder="Por qué no se entregó (cerrado, no estaba, no lo quiso…)" aria-label="Por qué no se entregó"></textarea>
              <button type="button" class="pl-go bad-bg" [disabled]="motivo().trim().length < 5 || !!ocupado()" (click)="confirmarNoEntregado()">
                {{ ocupado() === 'no' ? 'Guardando…' : motivo().trim().length < 5 ? 'Escribe el motivo' : 'Registrar que no se entregó' }}
              </button>
              <button type="button" class="pl-link" (click)="modo.set('entregar')">Volver a entregar</button>
            }
          }
        </div>
      }

      @if (elegidos().size && !entregaId()) {
        <div class="pl-bar">
          <button type="button" class="pl-go" [disabled]="!!ocupado()" (click)="llevar()">
            {{ ocupado() === 'cargar' ? 'Cargando…' : enPedidos() ? verboGuia() + ' · ' + elegidos().size + (elegidos().size === 1 ? ' pedido' : ' pedidos') + ' · ' + money(totalSel()) : 'Llevar ' + elegidos().size + (elegidos().size === 1 ? ' pedido' : ' pedidos') + ' · ' + money(totalSel()) }}
          </button>
        </div>
      }
    </div>
  `,
  styles: [`
    :host { display:block; }
    .pl { padding:.9rem 1rem 7rem; max-width:720px; margin:0 auto; }
    /* [MCP.80] Dentro de «Pedidos» el margen lo pone esa pantalla. */
    :host([hidden]) { display:none; }
    .pl-dir { display:flex; flex-wrap:wrap; align-items:center; gap:.4rem; padding:.1rem 0 .6rem; }
    .pl-dir b { flex:1 1 100%; font-size:var(--fs-sm); }
    .pl-dir button { min-height:2.75rem; }
    .pl-dir .pl-entregar { flex:1; }
    .pl-guia-o:has(+ .pl-dir) { border-bottom:0; }
    .pl-dir + .pl-guia-o { border-top:1px dashed var(--border-color); }
    .pl.pl-dentro { padding:0; max-width:none; margin-bottom:var(--sp-4); }
    .pl-alm summary { min-height:2.75rem; display:flex; align-items:center; cursor:pointer; font-size:var(--fs-body); font-weight:600; }
    .pl-alm summary { justify-content:space-between; }
    .pl-alm[open] summary .pi { transform:rotate(180deg); }
    .pl-alm summary:focus-visible { outline:2px solid var(--action-ring); outline-offset:2px; }
    .pl-head { display:flex; justify-content:space-between; align-items:flex-start; gap:.75rem; }
    .pl-head h1 { margin:0; font-size:var(--fs-h2); font-weight:700; }
    .sub { margin:.2rem 0 0; font-size:var(--fs-sm); color:var(--text-muted); }
    .pl-refresh { width:2.5rem; height:2.5rem; border-radius:999px; border:1px solid var(--border-color); background:var(--card-bg); color:var(--text-main); flex:none; }
    .pl-refresh.spinning i { animation:pl-spin .9s linear infinite; }
    @keyframes pl-spin { to { transform:rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) { .pl-refresh.spinning i { animation:none; } }
    .pl-h2 { font-size:var(--fs-h3); font-weight:700; margin:1.1rem 0 .45rem; }
    .pl-src { font-size:var(--fs-xs); margin:-.25rem 0 .5rem; }
    .pl-suc-l { display:block; font-size:var(--fs-sm); font-weight:600; margin:0 0 .3rem; }
    /* Al crecer a 44 px el texto se quedaba arriba (visto en la captura): se centra. */
    p-select { width:100%; min-height:2.75rem; margin-bottom:.6rem; align-items:center; }
    .pl-msg { margin:.6rem 0; padding:.6rem .75rem; border-radius:10px; background:var(--card-bg); border:1px solid var(--border-color); font-size:var(--fs-sm); }
    .pl-msg.bad, .bad { color:var(--bad-fg); }
    .pl-msg.bad { border-left:3px solid var(--bad-fg); }
    .pl-guia { border:1px solid var(--border-color); border-left:3px solid var(--warn-fg); border-radius:12px; background:var(--card-bg); padding:.6rem .75rem; margin-bottom:.6rem; }
    .pl-guia.impresa { border-left-color:var(--ok-fg); }
    .pl-hallada > summary { min-height:2.75rem; display:flex; align-items:center; gap:.5rem; cursor:pointer; list-style:none; font-size:var(--fs-body); }
    .pl-hallada > summary::-webkit-details-marker { display:none; }
    .pl-hallada[open] > summary .pi { transform:rotate(180deg); }
    .pl-hallada > summary:focus-visible { outline:2px solid var(--focus-ring); outline-offset:2px; }
    .pl-hallada-s { display:block; font-size:var(--fs-xs); color:var(--text-muted); }
    .pl-sin { margin:.25rem 0 .75rem; }
    .pl-guia-h { display:flex; justify-content:space-between; align-items:center; gap:.5rem; font-size:var(--fs-body); }
    .pl-tag { font-size:var(--fs-micro); font-weight:700; padding:.15rem .5rem; border-radius:999px; background:var(--warn-soft-bg); color:var(--warn-soft-fg); }
    .pl-tag.ok { background:var(--ok-soft-bg); color:var(--ok-soft-fg); }
    .pl-guia-o { display:flex; align-items:center; gap:.5rem; padding:.4rem 0; border-bottom:1px dashed var(--border-color); font-size:var(--fs-sm); }
    .pl-o-main { flex:1; min-width:0; }
    .pl-o-id { display:flex; flex-direction:column; min-width:0; }
    .pl-o-id .pl-o-cli { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .pl-o-id .mono { font-size:var(--fs-xs); }
    .pl-o-cli { font-weight:600; }
    .pl-quitar { border:1px solid var(--border-color); background:transparent; color:var(--text-main); border-radius:8px; padding:.35rem .6rem; font-size:var(--fs-xs); min-height:2.25rem; }
    .pl-guia-f { display:flex; justify-content:space-between; gap:.5rem; flex-wrap:wrap; font-size:var(--fs-xs); padding-top:.45rem; }
    .pl-q { width:100%; height:2.75rem; border:1px solid var(--border-color); border-radius:10px; padding:0 .75rem; background:var(--card-bg); color:var(--text-main); font-size:var(--fs-body); margin-bottom:.5rem; }
    .pl-ruta { font-size:var(--fs-xs); font-weight:700; text-transform:uppercase; letter-spacing:.04em; margin:.8rem 0 .35rem; }
    .pl-card { display:flex; gap:.65rem; align-items:flex-start; border:1px solid var(--border-color); border-radius:12px; background:var(--card-bg); padding:.7rem .75rem; margin-bottom:.45rem; cursor:pointer; }
    .pl-card.on { border-color:var(--action); box-shadow:0 0 0 1px var(--action); }
    .pl-card input { width:1.3rem; height:1.3rem; margin-top:.1rem; accent-color:var(--action); flex:none; }
    .pl-card-b { flex:1; min-width:0; display:flex; flex-direction:column; gap:.25rem; }
    .pl-card-t { display:flex; justify-content:space-between; gap:.5rem; font-size:var(--fs-body); }
    .pl-card-t .pl-o-cli { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .pl-card-s { display:flex; flex-wrap:wrap; gap:.25rem .6rem; font-size:var(--fs-xs); color:var(--text-muted); align-items:center; }
    .pl-chip { padding:.05rem .45rem; border-radius:999px; background:var(--hover-bg); color:var(--text-main); }
    .pl-chip.ok { background:var(--ok-soft-bg); color:var(--ok-soft-fg); }
    .pl-chip.ok.dif { background:var(--warn-soft-bg); color:var(--warn-soft-fg); }
    .pl-chip.bad-chip { background:var(--bad-soft-bg); color:var(--bad-fg); }
    .pl-chip.warn { background:var(--warn-soft-bg); color:var(--warn-soft-fg); }
    .pl-grp { font-size:var(--fs-xs); color:var(--warn-soft-fg); }
    .pl-rec { display:flex; gap:.6rem; align-items:flex-start; border:1px solid var(--border-color); border-left:3px solid var(--warn-fg); border-radius:12px; background:var(--card-bg); padding:.6rem .75rem; margin-bottom:.6rem; font-size:var(--fs-sm); }
    .pl-rec > div { display:flex; flex-direction:column; gap:.2rem; min-width:0; }
    .pl-rec .pi { color:var(--warn-soft-fg); margin-top:.15rem; }
    .pl-rec .muted { font-size:var(--fs-xs); }
    .pl-empty { display:flex; flex-direction:column; align-items:center; gap:.4rem; padding:1.5rem; color:var(--text-muted); text-align:center; font-size:var(--fs-body); }
    .pl-skel { display:flex; flex-direction:column; gap:.5rem; margin-top:1rem; }
    .pl-skel div { height:4.5rem; border-radius:12px; background:var(--hover-bg); }
    .pl-bar { position:fixed; left:0; right:0; bottom:calc(3.6rem + env(safe-area-inset-bottom)); padding:.6rem 1rem; background:linear-gradient(transparent, var(--layout-bg) 30%); }
    .pl-go { width:100%; max-width:720px; display:block; margin:0 auto; min-height:3rem; border:0; border-radius:12px; background:var(--action); color:var(--action-ink); font-weight:700; font-size:var(--fs-h3); }
    .pl-go:disabled { opacity:.6; }
    .pl-card:focus-within, .pl-go:focus-visible, .pl-quitar:focus-visible, .pl-refresh:focus-visible { outline:2px solid var(--action-ring); outline-offset:2px; }
    .pl-guia-o.hecho { opacity:.8; }
    .tachado { text-decoration:line-through; color:var(--text-muted); }
    .pl-total { width:100%; min-height:2.75rem; margin-bottom:.5rem; border:1px dashed var(--action); border-radius:10px; background:transparent; color:var(--text-main); font-size:var(--fs-body); font-weight:600; }
    .pl-total:focus-visible, .pl-sheet-h h2:focus-visible { outline:2px solid var(--action-ring); outline-offset:2px; }
    .pl-o-cobro { display:flex; flex-wrap:wrap; gap:.2rem .4rem; align-items:center; margin-top:.15rem; font-size:var(--fs-xs); }
    .pl-entregar { border:0; background:var(--action); color:var(--action-ink); border-radius:8px; padding:.35rem .75rem; font-size:var(--fs-sm); font-weight:700; min-height:2.5rem; flex:none; }
    .pl-sheet { position:fixed; inset:0; z-index:40; overflow-y:auto; background:var(--layout-bg); padding:.9rem 1rem calc(6rem + env(safe-area-inset-bottom)); }
    .pl-sheet > * { max-width:720px; margin-left:auto; margin-right:auto; }
    .pl-sheet-h { display:flex; justify-content:space-between; align-items:center; gap:.75rem; }
    .pl-sheet-h h2 { margin:0; font-size:var(--fs-h2); font-weight:700; }
    .pl-det { border:1px solid var(--border-color); border-radius:12px; background:var(--card-bg); padding:.7rem .75rem; margin-top:.75rem; display:flex; flex-direction:column; gap:.3rem; }
    .pl-lines summary { font-size:var(--fs-sm); cursor:pointer; padding:.3rem 0; min-height:2.25rem; display:flex; align-items:center; }
    .pl-line { display:flex; gap:.5rem; font-size:var(--fs-xs); padding:.25rem 0; border-top:1px dashed var(--border-color); }
    .pl-h3 { font-size:var(--fs-body); font-weight:700; margin:1rem 0 .45rem; }
    .pl-card.off { opacity:.55; cursor:not-allowed; }
    .pl-seg { display:flex; gap:.4rem; }
    .pl-seg button { flex:1; min-height:2.75rem; border:1px solid var(--border-color); border-radius:10px; background:var(--card-bg); color:var(--text-main); font-size:var(--fs-body); font-weight:600; }
    .pl-seg button.on { border-color:var(--action); box-shadow:0 0 0 1px var(--action); }
    .pl-ta { height:auto; padding:.6rem .75rem; margin-top:.5rem; font-family:inherit; resize:vertical; }
    .pl-pago { display:grid; grid-template-columns:1fr 1fr; gap:.5rem; }
    .pl-medios { display:grid; grid-template-columns:repeat(auto-fit, minmax(6.5rem, 1fr)); gap:.4rem; margin-bottom:.5rem; }
    .pl-medios button { min-height:3rem; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:.1rem; border:1px solid var(--border-color); border-radius:10px; background:var(--card-bg); color:var(--text-main); font-size:var(--fs-body); font-weight:600; }
    .pl-medios button span { font-size:var(--fs-xs); font-weight:500; color:var(--text-muted); }
    .pl-medios button.on { border-color:var(--action); box-shadow:0 0 0 1px var(--action); }
    .pl-medios button:focus-visible, .pl-hoja summary:focus-visible { outline:2px solid var(--action-ring); outline-offset:2px; }
    .pl-hoja { margin-top:.5rem; border-top:1px solid var(--border-color); padding-top:.4rem; font-size:var(--fs-xs); }
    .pl-hoja summary { min-height:2.75rem; display:flex; align-items:center; gap:.3rem; cursor:pointer; font-weight:600; font-size:var(--fs-body); }
    .pl-hoja-r { display:flex; justify-content:space-between; gap:.5rem; padding:.3rem 0; border-bottom:1px solid var(--border-color); }
    .pl-hoja-t { font-weight:600; }
    .pl-hoja-v { margin:.35rem 0; font-weight:600; }
    .pl-hoja-v.bad { color:var(--bad-fg); }
    .pl-pago label { display:flex; flex-direction:column; gap:.2rem; font-size:var(--fs-xs); color:var(--text-muted); }
    .pl-pago .pl-q { margin-bottom:0; }
    .pl-sheet .pl-go { margin-top:1rem; }
    .pl-sheet .pl-src { margin:.6rem 0; }
    .pl-go.bad-bg { background:var(--bad-fg); }
    .pl-link { display:block; margin:.75rem auto 0; border:0; background:transparent; color:var(--text-muted); text-decoration:underline; font-size:var(--fs-sm); min-height:2.5rem; }
    .pl-entregar:focus-visible, .pl-seg button:focus-visible, .pl-link:focus-visible, .pl-q:focus-visible, .pl-lines summary:focus-visible { outline:2px solid var(--action-ring); outline-offset:2px; }
    .num, .mono { font-family:var(--font-mono); font-variant-numeric:tabular-nums; white-space:nowrap; }
    .muted { color:var(--text-muted); }
  `],
})
export class PresaleLoadComponent implements OnInit {
  private readonly api = inject(PresaleLoadService);
  private readonly destroyRef = inject(DestroyRef);
  private sub: Subscription | null = null;

  /** `[MCP.80]` Va dentro de «Pedidos» (el vendedor). Sin esto es la pantalla completa del repartidor, igual que siempre. */
  readonly enPedidos = input(false);
  /** `[MCP.91]` El día que se está viendo en «Pedidos» (`YYYY-MM-DD`); `null` = hoy, la pantalla completa. */
  readonly dia = input<string | null>(null);
  /** `[MCP.80]` Cambió una guía o una entrega: la lista de «Pedidos» se vuelve a pedir. */
  readonly cambio = output<void>();

  readonly money = money;
  readonly dm = dm;

  readonly loading = signal(false);
  readonly err = signal<string | null>(null);
  readonly msg = signal<{ texto: string; mal: boolean } | null>(null);
  readonly data = signal<PresaleFieldResponse | null>(null);
  readonly sel = signal<Set<string>>(new Set());
  readonly q = signal('');
  /** `[MCP.91]` Lo que ella quitó viendo otro día. Va aparte de `sel`: lo de otro día no se suma a lo marcado en «Hoy». */
  private readonly fueraDelDia = signal<ReadonlySet<string>>(new Set());
  /**
   * `[MCP.91]` Lo cobrado que se levantó el día que se ve y no va en ninguna guía, sin importar cuántos días tenga (David,
   * 2026-12-30). El día es el mismo que agrupa la lista de «Pedidos»: el de captura, en hora de México.
   */
  readonly cobradosDelDia = computed<PresaleOrderRow[]>(() => {
    const dia = this.dia();
    if (!dia) return [];
    return juntarGrupos((this.data()?.available ?? []).filter((p) => p.stage === 'cobrado' && hoyMx(new Date(p.created_at)) === dia));
  });
  /** Lo que se va a la guía al tocar el botón: en «Hoy», lo marcado; en otro día, lo cobrado de ese día menos lo que quitó. */
  readonly elegidos = computed<ReadonlySet<string>>(() => !this.dia() ? this.sel()
    : new Set(this.cobradosDelDia().filter((p) => !this.fueraDelDia().has(p.id)).slice(0, MAX_POR_VEZ).map((p) => p.id)));
  readonly ocupado = signal<'cargar' | 'quitar' | 'detalle' | 'entregar' | 'no' | null>(null);

  // [MCP.40.4.7] Sucursal a la que da servicio quien reparte para varias.
  /** Las de su alcance. `null` = no se supo (sin señal o falló): la lista sale como antes, recortada por el servidor. */
  readonly sucursales = signal<SucursalDeReparto[] | null>(null);
  /** La que eligió. Sólo se llena cuando tiene varias: con una, el servidor ya recorta a ésa. */
  readonly sucursal = signal<string | null>(null);
  /** Entre que cambia de sucursal y llega la lista nueva: no se le muestra la de la sucursal anterior. */
  readonly cambiando = signal(false);
  readonly nombreSucursal = warehouseName;
  readonly opcionesSucursal = computed(() =>
    (this.sucursales() ?? []).map((s) => ({ value: s.value, label: this.nombreDe(s) })));
  /** Reparte por sucursal (no sólo lo suyo) y le tocan varias: elige. */
  readonly eligeSucursal = computed(() => this.data()?.source === 'sucursal' && (this.sucursales()?.length ?? 0) > 1);
  readonly faltaElegir = computed(() => this.eligeSucursal() && !this.sucursal());
  readonly fuenteTexto = computed(() => {
    const d = this.data();
    if (!d || d.source === 'propios') return 'Pedidos que tú levantaste.';
    const s = this.sucursales();
    if (s === null) return 'Pedidos de las sucursales que te tocan.';
    if (!s.length) return 'No tienes sucursal asignada: pide en oficina que te la asignen.';
    if (s.length === 1) return 'Pedidos de ' + this.nombreDe(s[0]) + '.';
    const elegida = s.find((x) => x.value === this.sucursal());
    return elegida ? 'Pedidos de ' + this.nombreDe(elegida) + '.' : '';
  });
  readonly vacioTexto = computed(() => {
    const s = this.sucursales();
    const una = s?.length === 1 ? s[0] : s?.find((x) => x.value === this.sucursal());
    return 'No hay pedidos de preventa para llevar' + (una && this.data()?.source === 'sucursal' ? ' en ' + this.nombreDe(una) : '') + '.';
  });

  // [MCP.6] Hoja de entrega.
  readonly entregaId = signal<string | null>(null);
  readonly detalle = signal<PresaleFieldOrderDetail | null>(null);
  readonly errEntrega = signal<string | null>(null);
  readonly modo = signal<'entregar' | 'no'>('entregar');
  readonly folio = signal<string | null>(null);
  readonly outcome = signal<'completo' | 'con_diferencia'>('completo');
  readonly nota = signal('');
  /** Importes: empiezan VACÍOS a propósito. Lo cobrado lo escribe quien entrega (un 0 se escribe). */
  readonly efectivo = signal<number | string | null>(null);
  readonly transf = signal<number | string | null>(null);
  readonly ref = signal('');
  /** `[MCP.79]` R2 Tarjeta, crédito y cheque: también vacíos hasta que la vendedora los escribe o toca un medio. */
  readonly medios = signal<Partial<Record<MedioEnEntrega, number | string | null>>>({});
  /** Qué tocó en «¿Cómo te pagó?»: un medio por el total del ticket, o «parte y parte» (escribe cada importe). */
  readonly pagoCon = signal<'efectivo' | MedioEnEntrega | 'partes' | null>(null);
  /** Los medios que la caja recibe en la ruta (los manda el servidor; sin él, sólo efectivo y transferencia). */
  readonly mediosRuta = computed<MedioEnEntrega[]>(() =>
    (this.data()?.payment_media ?? []).filter((m): m is MedioEnEntrega => m in MEDIO_EN_ENTREGA_TXT));
  readonly mediosHoja: MedioEnEntrega[] = ['tarjeta', 'creditos', 'cheques'];
  /** La hoja de cada guía: lo que entrega en caja, por medio. Una sola suma, la de contracts. */
  readonly hojas = computed(() => new Map([...(this.data()?.mine ?? []), ...(this.guiasHalladas()?.data ?? [])].map((g) => [g.id, hojaDeLiquidacion(g.orders)] as const)));
  /** Los importes por medio, ya validados. `mal` = alguno no es un importe. */
  readonly mediosNum = computed<{ ok: MediosDeclarados; mal: boolean }>(() => {
    const ok: MediosDeclarados = {};
    let mal = false;
    for (const [k, v] of Object.entries(this.medios()) as Array<[MedioEnEntrega, number | string | null]>) {
      if (this.vacio(v)) continue;
      const n = importeEstricto(v);
      if (n === null) mal = true;
      else if (n > 0) ok[k] = n;
    }
    return { ok, mal };
  });
  readonly motivo = signal('');
  private subDet: Subscription | null = null;
  private regresarFoco: HTMLElement | null = null;
  private readonly sheetTitle = viewChild<ElementRef<HTMLElement>>('sheetTitle');

  /**
   * Documentos para elegir. Si la caja ya ligó uno, SÓLO ése: cualquier otro lo rechazaría el
   * servidor (la liga se corrige en la mesa, no en la calle). Si no hay liga, los candidatos.
   */
  readonly opciones = computed<PresaleCandidate[]>(() => {
    const d = this.detalle();
    if (!d) return [];
    const link = d.order.link;
    if (!link) return d.candidates;
    const mismo = d.candidates.find((c) => c.folio_digital === link.folio_digital);
    return [mismo ?? { ...link, cashier_name: null, shared_products: 0, order_products: 0, linked_to_order_code: null }];
  });
  readonly totalDoc = computed(() => this.opciones().find((c) => c.folio_digital === this.folio())?.total ?? null);
  private readonly escribio = computed(() => this.vacio(this.efectivo()) === false || this.vacio(this.transf()) === false
    || Object.values(this.medios()).some((v) => !this.vacio(v)));
  /** Lo que falta para poder confirmar; `null` = listo. Es el texto del botón. */
  readonly faltaEntrega = computed<string | null>(() => {
    if (!this.folio()) return 'Elige el documento';
    if (this.outcome() === 'con_diferencia' && this.nota().trim().length < 5) return 'Escribe qué fue diferente';
    if (!this.escribio()) return this.totalDoc() && this.pagoCon() !== 'partes' ? 'Elige cómo te pagó' : 'Escribe lo que cobraste (0 si nada)';
    const e = this.num(this.efectivo());
    const t = this.num(this.transf());
    if (!Number.isFinite(e) || !Number.isFinite(t) || e < 0 || t < 0 || e > 9999999.99 || t > 9999999.99) return 'Revisa los importes';
    if (this.mediosNum().mal) return 'Revisa los importes';
    if (t > 0 && !this.ref().trim()) return 'Falta la referencia';
    return null;
  });
  /** Cuadre contra el documento: avisa, no bloquea (puede haber diferencia real o pago a cuenta). */
  readonly cuadreTexto = computed<{ texto: string; mal: boolean } | null>(() => {
    const doc = this.totalDoc();
    const e = this.num(this.efectivo());
    const t = this.num(this.transf());
    if (doc === null || !this.escribio() || !Number.isFinite(e) || !Number.isFinite(t) || this.mediosNum().mal) return null;
    const cobrado = Math.round((e + t + sumaMedios(this.mediosNum().ok)) * 100) / 100;
    const dif = Math.round((cobrado - doc) * 100) / 100;
    if (Math.abs(dif) < 0.01) return { texto: 'Cobrado completo: ' + money(cobrado) + '.', mal: false };
    return { texto: 'Cobras ' + money(cobrado) + ' de un documento de ' + money(doc) + (dif < 0 ? ' (faltan ' + money(-dif) + ').' : ' (sobran ' + money(dif) + ').'), mal: true };
  });

  readonly visibles = computed<PresaleOrderRow[]>(() =>
    (this.data()?.available ?? []).filter((p) =>
      coincideBusqueda(this.q(), p.customer_name, p.code, p.sales_route, p.customer_erp_code)),
  );
  /** `[MCP.80]` Lo más reciente arriba; las partes de un pedido agrupado, juntas. */
  private readonly recientes = computed(() => juntarGrupos([...this.visibles()].sort((a, b) =>
    (b.requested_delivery_date ?? '').localeCompare(a.requested_delivery_date ?? '') || a.code.localeCompare(b.code))));
  readonly listos = computed(() => separar(this.recientes(), this.data()?.today ?? '').listos);
  readonly pedidosPrimero = computed(() => this.enPedidos() && (!!this.data()?.available.length || !this.data()?.mine.length));
  readonly enAlmacen = computed(() => separar(this.recientes(), this.data()?.today ?? '').enAlmacen);
  /** `[MCP.81]` Lo viejo, aparte (sin la búsqueda de aquí): lo pinta «Rezagados». */
  readonly rezagados = computed(() => {
    const s = separar(this.data()?.available ?? [], this.data()?.today ?? '');
    return { vencidos: s.vencidos, cobrados: s.cobradosSinLlevar };
  });
  // [MCP.84] Buscador de mis guías de cualquier día.
  readonly qGuia = signal('');
  readonly buscandoGuias = computed(() => this.enPedidos() && normalizarBusqueda(this.qGuia()).replace(/[^a-z0-9]/g, '').length >= 2);
  readonly guiasHalladas = signal<PresaleGuideSearchResponse | null>(null);
  readonly errGuias = signal<string | null>(null);
  private readonly pedirGuias = new Subject<number>();
  /** `[MCP.81]` Lo que ella desmarcó: al actualizar no se le vuelve a marcar. */
  private readonly desmarcados = signal<ReadonlySet<string>>(new Set());
  /** `[MCP.81]` El pedido del que se está confirmando «cobré en efectivo». */
  readonly confirmando = signal<string | null>(null);
  readonly grupos = computed(() => {
    const m = new Map<string, PresaleOrderRow[]>();
    for (const p of this.visibles()) {
      const k = p.sales_route || 'Sin ruta';
      m.set(k, [...(m.get(k) ?? []), p]);
    }
    // [MCP.3.13] Las partes de un pedido agrupado, juntas (el principal primero).
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([ruta, pedidos]) => ({ ruta, pedidos: juntarGrupos(pedidos) }));
  });
  /** `[MCP.3.13]` Lo que falta recoger en otras sucursales (partes de pedidos agrupados), por sucursal. */
  readonly porRecolectar = computed(() => recoleccion(this.data()?.mine ?? []));
  readonly aviso = avisoGrupo;
  readonly totalSel = computed(() =>
    (this.data()?.available ?? []).filter((p) => this.elegidos().has(p.id)).reduce((t, p) => t + (p.link?.total ?? p.total), 0),
  );

  ngOnInit(): void {
    this.pedirGuias.pipe(
      switchMap((espera) => timer(espera)),
      switchMap(() => !this.buscandoGuias() ? EMPTY : this.api.buscarGuias(this.qGuia().trim()).pipe(
        catchError((e: HttpErrorResponse) => {
          this.errGuias.set(esSinSenal(e) ? 'Para buscar guías necesitas señal.' : 'No se pudo buscar.');
          return EMPTY;
        }))),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe((r) => { this.errGuias.set(null); this.guiasHalladas.set(r); });
    this.destroyRef.onDestroy(() => { this.sub?.unsubscribe(); this.subDet?.unsubscribe(); });
    // [MCP.40.4.7] Primero sus sucursales, para pedir la lista ya de la que le toca: la que eligió la vez pasada y,
    // si no, la de su ficha; las dos, sólo si están en su alcance. Si no se pueden leer, la lista sale como antes:
    // el servidor la recorta igual a su alcance.
    this.loading.set(true);
    forkJoin({
      s: this.api.misSucursales(),
      ficha: this.api.miSucursalDeFicha().pipe(catchError(() => of(null))),
    }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: ({ s, ficha }) => {
        this.sucursales.set(s);
        const inicial = [this.leerGuardada(), ficha].find((v) => !!v && s.some((x) => x.value === v));
        if (s.length > 1 && inicial) this.sucursal.set(inicial);
        this.reload();
      },
      error: () => this.reload(),
    });
  }

  /** `[MCP.40.4.7]` Cambia la sucursal a la que da servicio: la lista se vuelve a pedir de ésa. */
  elegirSucursal(valor: string | null): void {
    if (!valor || valor === this.sucursal()) return;
    this.sucursal.set(valor);
    try { localStorage.setItem(SUCURSAL_GUARDADA, valor); } catch { /* sin almacenamiento: se vuelve a preguntar */ }
    // Lo elegido de la otra sucursal no se carga en ésta.
    this.sel.set(new Set());
    this.msg.set(null);
    this.cambiando.set(true);
    this.reload();
  }

  buscarGuia(q: string): void {
    this.qGuia.set(q);
    this.guiasHalladas.set(null);
    this.errGuias.set(null);
    this.pedirGuias.next(300);
  }

  /** Lo mismo otra vez: al reintentar, o porque cambió una guía. */
  rebuscarGuias(): void { this.pedirGuias.next(0); }

  fechaGuia(v: string): string { return dm(v) + '/' + v.slice(0, 4); }

  estadoGuia(g: LoadGuide): string {
    return g.status === 'liquidada' ? 'Liquidada' : g.status === 'impresa' ? 'Impresa' : 'Por imprimir';
  }

  reload(): void {
    this.loading.set(true);
    this.err.set(null);
    this.sub?.unsubscribe();
    this.sub = this.api.campo(this.sucursal()).subscribe({
      next: (d) => this.aplicar(d),
      error: (e: HttpErrorResponse) => {
        this.loading.set(false);
        this.cambiando.set(false);
        // [VTK.16] Sin señal también es el 504 sin cuerpo del service worker (en el navegador).
        this.err.set(esSinSenal(e) ? 'Sin conexión: revisa tu señal y actualiza.' : e?.status === 403 ? 'Tu usuario no tiene permiso para llevar pedidos.' : 'No se pudieron cargar los pedidos. Actualiza en un momento.');
      },
    });
  }

  /**
   * `[MCP.3.13]` Las partes de un pedido agrupado se llevan juntas o ninguna (el servidor también lo
   * exige): elegir o soltar una mueve a todas las que hay para llevar.
   */
  toggle(id: string): void {
    const disponibles = this.data()?.available ?? [];
    const p = disponibles.find((x) => x.id === id);
    const ids = p ? companeros(p, disponibles) : [id];
    if (this.dia()) {
      const fuera = new Set(this.fueraDelDia());
      const quita = this.elegidos().has(id);
      for (const x of ids) { if (quita) fuera.add(x); else fuera.delete(x); }
      this.fueraDelDia.set(fuera);
      return;
    }
    const s = new Set(this.sel());
    const quitar = s.has(id);
    const d = new Set(this.desmarcados());
    for (const x of ids) { if (quitar) { s.delete(x); d.add(x); } else { s.add(x); d.delete(x); } }
    this.desmarcados.set(d);
    this.sel.set(s);
  }

  /** `[MCP.3.13]` En «Mis guías»: de qué pedido es la parte y dónde se recoge (la sucursal es la de la guía). */
  avisoGuia(o: LoadGuideOrderRow, g: LoadGuide): string | null {
    if (!esDeGrupo(o)) return null;
    if (o.group_main_branch && o.group_main_branch !== g.branch) return 'Parte de ' + (o.group_code ?? 'un pedido agrupado') + ': recolectar en ' + warehouseName(g.branch);
    const otras = (o.group_branches ?? []).filter((b) => b !== g.branch);
    return otras.length ? 'Parte de este pedido sale de ' + otras.map((b) => warehouseName(b)).join(', ') : null;
  }

  llevar(ids: string[] = [...this.elegidos()]): void {
    if (!ids.length || this.ocupado()) return;
    this.ocupado.set('cargar');
    this.msg.set(null);
    this.api.cargar(ids, this.sucursal()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => {
        this.ocupado.set(null);
        this.aplicar(d);
        this.cambio.emit();
        this.msg.set({ texto: ids.length + (ids.length === 1 ? ' pedido quedó' : ' pedidos quedaron') + ' en tu guía. Pide en caja que la impriman.', mal: false });
      },
      error: (e: HttpErrorResponse) => { this.ocupado.set(null); this.msg.set({ texto: this.errorTexto(e, 'No se pudieron cargar los pedidos.'), mal: true }); this.reload(); },
    });
  }

  quitar(orderId: string): void {
    this.ocupado.set('quitar');
    this.msg.set(null);
    this.api.quitar(orderId, this.sucursal()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => { this.ocupado.set(null); this.noMarcar(orderId); this.aplicar(d); this.cambio.emit(); },
      error: (e: HttpErrorResponse) => { this.ocupado.set(null); this.msg.set({ texto: this.errorTexto(e, 'No se pudo quitar el pedido.'), mal: true }); this.reload(); },
    });
  }

  etapa(s: PresaleStage): string | null { return ETAPA[s] ?? null; }

  // ─────────────────────────────────────────────── entrega (MCP.6) ──

  abrirEntrega(orderId: string): void {
    this.regresarFoco = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.entregaId.set(orderId);
    this.detalle.set(null);
    this.errEntrega.set(null);
    this.modo.set('entregar');
    this.folio.set(null);
    this.outcome.set('completo');
    this.nota.set('');
    this.efectivo.set(null);
    this.transf.set(null);
    this.ref.set('');
    this.medios.set({});
    this.pagoCon.set(null);
    this.motivo.set('');
    // El foco entra a la hoja: quien usa lector de pantalla o teclado sabe dónde quedó.
    setTimeout(() => this.sheetTitle()?.nativeElement.focus());
    this.subDet?.unsubscribe();
    this.subDet = this.api.detalle(orderId).subscribe({
      next: (d) => {
        if (this.entregaId() !== orderId) return;
        this.detalle.set(d);
        // Preselección PRUDENTE: el ligado en caja, el único candidato, o el primero si comparte
        // productos con el pedido. Uno que no comparte nada lo tiene que elegir el repartidor.
        const ops = this.opciones();
        const libres = ops.filter((c) => !c.linked_to_order_code);
        const elegido = d.order.link
          ? ops[0]
          : libres.length === 1 ? libres[0] : libres[0]?.shared_products > 0 ? libres[0] : undefined;
        if (elegido) this.elegirDocumento(elegido.folio_digital);
      },
      error: (e: HttpErrorResponse) => this.errEntrega.set(this.errorTexto(e, 'No se pudo abrir el pedido. Actualiza en un momento.')),
    });
  }

  @HostListener('document:keydown.escape')
  cerrarEntrega(): void {
    if (!this.entregaId() || this.ocupado() === 'entregar' || this.ocupado() === 'no') return;
    this.subDet?.unsubscribe();
    this.entregaId.set(null);
    this.detalle.set(null);
    const foco = this.regresarFoco;
    this.regresarFoco = null;
    if (foco?.isConnected) setTimeout(() => foco.focus());
  }

  /** Elegir el documento NO llena importes: lo cobrado lo declara quien entrega. */
  elegirDocumento(folio: string): void {
    const antes = this.folio();
    this.folio.set(folio);
    if (antes === folio || this.pagoCon() === 'partes') return;
    // [MCP.79] R2 Un toque de «¿Cómo te pagó?» puso el total del OTRO ticket, o lo escrito sin documento se
    // escondería ahora que hay total (se mandaría sin verse): se borra para que lo vuelva a elegir.
    if (this.pagoCon() !== null || this.totalDoc() !== null) {
      this.pagoCon.set(null);
      this.efectivo.set(null);
      this.transf.set(null);
      this.ref.set('');
      this.medios.set({});
    }
  }

  /** `[MCP.79]` R2 Lo que quedó registrado con un toque, dicho en una frase. */
  pagoTexto(): string {
    const p = this.pagoCon();
    const t = money(this.totalDoc());
    if (p === 'efectivo') return 'Te pagó ' + t + ' en efectivo.';
    if (p === 'creditos') return 'Te quedó a deber ' + t + ' a crédito (firmó la nota).';
    if (p === 'tarjeta' || p === 'cheques') return 'Te pagó ' + t + ' con ' + MEDIO_EN_ENTREGA_TXT[p].toLowerCase() + '.';
    return '';
  }

  /**
   * `[MCP.79]` R2 Un toque: le pagó TODO el ticket con un medio. Es un acto de la vendedora (como el atajo
   * «Cobré el total en efectivo» de MCP.6): nada se llena sin que lo toque.
   */
  pagoTodo(medio: 'efectivo' | MedioEnEntrega, total: number): void {
    this.pagoCon.set(medio);
    this.efectivo.set(medio === 'efectivo' ? total : 0);
    this.transf.set(0);
    this.ref.set('');
    this.medios.set(medio === 'efectivo' ? {} : { [medio]: total });
  }

  /** Parte y parte (u otro medio): escribe cada importe; empiezan vacíos. */
  pagoPartes(): void {
    this.pagoCon.set('partes');
    this.efectivo.set(null);
    this.transf.set(null);
    this.ref.set('');
    this.medios.set({});
  }

  setMedio(m: MedioEnEntrega, v: number | string | null): void {
    this.medios.update((x) => ({ ...x, [m]: v }));
  }

  medioHoja(m: MedioEnEntrega): string {
    return MEDIO_EN_ENTREGA_TXT[m];
  }

  /** Lo que dice la hoja contra los tickets de Kepler. Con un ticket sin total no se afirma nada (ADR-056). */
  veredictoHoja(h: HojaLiquidacion): string {
    if (h.diferencia === null) return 'No se puede comparar: ' + h.tickets_sin_total + (h.tickets_sin_total === 1 ? ' ticket no trae' : ' tickets no traen') + ' total en Kepler.';
    if (h.diferencia === 0) return 'Lo que entregas cuadra con tus tickets.';
    return h.diferencia < 0 ? 'Te faltan ' + money(-h.diferencia) + ' contra tus tickets.' : 'Llevas ' + money(h.diferencia) + ' de más contra tus tickets.';
  }

  /** `[MCP.81]` Lo que ella sacó de la guía no se le vuelve a marcar solo. */
  private noMarcar(orderId: string): void {
    this.desmarcados.set(new Set([...this.desmarcados(), orderId]));
  }

  verboGuia(): string {
    return this.data()?.mine.some((g) => g.status === 'abierta') ? 'Agregar a tu guía' : 'Generar guía';
  }

  /** `[MCP.81]` ¿Se puede cerrar aquí mismo? Sólo con el ticket ya ligado en caja y con su total: nada se adivina. */
  cobroDirecto(o: LoadGuideOrderRow): number | null {
    return this.enPedidos() && o.folio_digital && o.document_total ? o.document_total : null;
  }

  /** `[MCP.81]` El caso común: entregó completo y le pagaron todo el ticket en efectivo. */
  entregarEnEfectivo(o: LoadGuideOrderRow): void {
    const total = this.cobroDirecto(o);
    if (!total || !o.folio_digital || this.ocupado()) return;
    this.ocupado.set('entregar');
    this.msg.set(null);
    this.api.entregar({ order_id: o.order_id, folio_digital: o.folio_digital, outcome: 'completo', cash_amount: total, transfer_amount: 0 }, this.sucursal())
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (d) => {
          this.ocupado.set(null);
          this.confirmando.set(null);
          this.aplicar(d);
          this.cambio.emit();
        },
        error: (e: HttpErrorResponse) => {
          this.ocupado.set(null);
          this.confirmando.set(null);
          this.msg.set({ texto: this.errorTexto(e, 'No se registró la entrega. Actualiza y revisa antes de repetirla.'), mal: true });
        },
      });
  }

  confirmarEntrega(): void {
    const orderId = this.entregaId();
    const folio = this.folio();
    if (!orderId || !folio || this.faltaEntrega()) return;
    const t = this.num(this.transf());
    this.ocupado.set('entregar');
    this.errEntrega.set(null);
    this.api.entregar({
      order_id: orderId,
      folio_digital: folio,
      outcome: this.outcome(),
      note: this.nota().trim() || undefined,
      cash_amount: this.num(this.efectivo()),
      transfer_amount: t,
      transfer_ref: t > 0 ? this.ref().trim() : undefined,
      ...(Object.keys(this.mediosNum().ok).length ? { declared_media: this.mediosNum().ok } : {}),
    }, this.sucursal()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => {
        this.ocupado.set(null);
        this.aplicar(d);
        this.cerrarEntrega();
        this.cambio.emit();
        this.msg.set({ texto: 'Entrega registrada con el documento ' + folio + '.', mal: false });
      },
      error: (e: HttpErrorResponse) => { this.ocupado.set(null); this.errEntrega.set(this.errorTexto(e, 'No se pudo registrar la entrega.')); },
    });
  }

  confirmarNoEntregado(): void {
    const orderId = this.entregaId();
    const reason = this.motivo().trim();
    if (!orderId || reason.length < 5) return;
    this.ocupado.set('no');
    this.errEntrega.set(null);
    this.api.noEntregado({ order_id: orderId, reason }, this.sucursal()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => {
        this.ocupado.set(null);
        this.noMarcar(orderId);
        this.aplicar(d);
        this.cerrarEntrega();
        this.cambio.emit();
        this.msg.set({ texto: 'Quedó registrado que no se entregó. El pedido queda libre para otro día.', mal: false });
      },
      error: (e: HttpErrorResponse) => { this.ocupado.set(null); this.errEntrega.set(this.errorTexto(e, 'No se pudo registrar.')); },
    });
  }

  sinDocumentoTexto(d: PresaleFieldOrderDetail): string {
    const ojo = ' Si sí lo entregaste, NO marques «No se pudo entregar»: avisa en caja.';
    if (d.order.link_block === 'cliente_sin_clave') return 'El cliente no tiene clave de Kepler: no hay documento con qué registrar la entrega.' + ojo;
    if (d.order.link_block) return 'No se pueden buscar documentos de Kepler para este cliente.' + ojo;
    return 'Todavía no aparece ningún documento de Kepler de este cliente (puede tardar unos minutos en llegar). Actualiza en un momento.' + ojo;
  }

  cobroTexto(efectivo: number | null, transferencia: number | null, medios?: MediosDeclarados | null): string {
    const partes: string[] = [];
    if (efectivo) partes.push(money(efectivo) + ' efectivo');
    if (transferencia) partes.push(money(transferencia) + ' transf.');
    for (const m of this.mediosHoja) if (medios?.[m]) partes.push(money(medios[m]) + ' ' + MEDIO_EN_ENTREGA_TXT[m].toLowerCase());
    return partes.length ? partes.join(' + ') : 'sin cobro';
  }

  /** Lo que falta entregar primero; lo entregado y lo que volvió, al final. */
  ordenados(orders: LoadGuideOrderRow[]): LoadGuideOrderRow[] {
    const peso = (o: LoadGuideOrderRow) => (o.status === 'cargado' ? 0 : o.status === 'entregado' ? 1 : 2);
    return [...orders].sort((a, b) => peso(a) - peso(b));
  }

  /** Pedidos que siguen en la carga (en camino o entregados); lo que volvió no cuenta. */
  enCarga(orders: LoadGuideOrderRow[]): number {
    return orders.filter((o) => o.status === 'cargado' || o.status === 'entregado').length;
  }

  entregados(orders: LoadGuideOrderRow[]): number {
    return orders.filter((o) => o.status === 'entregado').length;
  }

  /** El botón de actualizar también borra el aviso anterior. */
  actualizar(): void {
    this.msg.set(null);
    this.reload();
  }

  pendientesTexto(orders: LoadGuideOrderRow[]): string {
    const faltan = orders.filter((o) => o.status === 'cargado').length;
    const volvieron = orders.filter((o) => o.status === 'no_entregado' || o.status === 'regreso').length;
    if (faltan) return (faltan === 1 ? 'Te falta 1' : 'Te faltan ' + faltan) + ' por entregar.';
    return volvieron ? 'Terminaste: ' + volvieron + (volvieron === 1 ? ' no se entregó.' : ' no se entregaron.') : 'Todo entregado.';
  }

  num(v: number | string | null | undefined): number {
    if (this.vacio(v)) return 0;
    return Number(v);
  }

  private vacio(v: number | string | null | undefined): boolean {
    return v === null || v === undefined || String(v).trim() === '';
  }

  private aplicar(d: PresaleFieldResponse): void {
    this.data.set(d);
    this.loading.set(false);
    this.cambiando.set(false);
    // La selección sólo conserva lo que sigue disponible.
    const libres = new Set(d.available.map((p) => p.id));
    const sel = new Set([...this.sel()].filter((id) => libres.has(id)));
    // [MCP.81] Dentro de «Pedidos», lo cobrado va marcado de entrada: ella quita lo que no se lleva. Hasta el tope de una vez.
    if (this.enPedidos()) {
      for (const p of separar(d.available, d.today).listos) if (sel.size < MAX_POR_VEZ && !this.desmarcados().has(p.id)) sel.add(p.id);
    }
    this.sel.set(sel);
    if (this.buscandoGuias()) this.rebuscarGuias();
  }

  /** La sucursal por su nombre (`warehouseName`, el de toda la app); si no la conoce, el que dio el servidor. */
  private nombreDe(s: SucursalDeReparto): string {
    const n = warehouseName(s.value);
    return n && n !== s.value ? n : s.label || s.value;
  }

  private leerGuardada(): string | null {
    try { return localStorage.getItem(SUCURSAL_GUARDADA); } catch { return null; }
  }

  private errorTexto(e: HttpErrorResponse, defecto: string): string {
    const m = (e?.error as { message?: string | string[] } | null)?.message;
    return Array.isArray(m) ? m.join(' ') : m || defecto;
  }

}
