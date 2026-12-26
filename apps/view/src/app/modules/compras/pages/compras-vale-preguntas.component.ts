import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, OnInit, afterNextRender, computed, effect, inject, signal, viewChild } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { Subscription } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import {
  claveRenglonOc, factorManualValido,
  type ConfirmarAvisoEntregaDto, type ErrorDeEleccion, type FacturaDelAviso, type PropuestaAvisoEntrega, type RenglonDelAviso, type RenglonOcDelAviso,
} from '@megadulces/contracts/http/supplier-delivery-notice';
import type { HasUnsavedChanges } from '../../../core/guards/unsaved-changes.guard';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { CfdiVisorComponent } from '../../../shared/components/cfdi-visor/cfdi-visor.component';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { AvisosEntregaService, errorLegible, motivoAviso } from '../avisos-entrega.service';
import { folioDeFactura } from '../components/oc-facturas-proveedor.component';
import {
  PARECIDO_MIN, candidatosDe, cuantas, decisionDe, descripcionLimpia, diasDespues, diferenciaDePrecio, factorSugerido, llegoCompleta, netoDe, numero, pesos,
  preguntasDe, resumenDe, unidadEnPalabras, unidadesPorUna, vieneDeMas, type Pregunta, type Respuesta,
} from '../vale-preguntas';
import { leerFactor } from './compras-aviso-entrega.component';

/** Una respuesta dada, con lo que había antes en sus conceptos para poder cambiarla. */
interface Hecha { conceptos: number[]; antes: [number, Respuesta | undefined][]; texto: string; producto?: boolean; nombres?: string[] }
/** Tras cambiar la pregunta, un clic en este lapso es el segundo de un doble clic: contestaría algo que no se ha leído. */
const PAUSA_MS = 400;
/** El producto que se está eligiendo: falta decir cuántas unidades de la orden trae cada una facturada. */
interface Eligiendo { oc: RenglonOcDelAviso; factor: string }

/**
 * `[PQ.112.5]` N2.4 — **Registrar el vale de entrada en preguntas** (captura; anexo R, ficha N2.4). Pregunta: «¿qué recibo
 * de esta factura?». Una duda a la vez, con botones; lo que ya cuadra no se enseña hasta el resumen. Al final, el vale
 * como ticket y un solo botón.
 *
 * Las preguntas salen de `vale-preguntas.ts`; cada respuesta se evalúa en el servidor sin guardar (`evaluar`), que puede
 * traer otra duda (al reconocer un producto se descubre que viene de más). Confirmar vuelve a evaluar todo allá. No escribe
 * en Kepler. La tabla completa sigue en «Ver todos los renglones» (`compras-aviso-entrega`).
 */
@Component({
  selector: 'app-compras-vale-preguntas',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, FormsModule, RouterLink, ButtonModule, InputTextModule, SelectModule, LoadStateComponent, SidePeekComponent, CfdiVisorComponent, SucursalPipe],
  host: { '(window:beforeunload)': 'alCerrarVentana($event)', '(document:keydown)': 'tecla($event)' },
  template: `
    <div class="surf-page in vp">
      <header class="surf-page-head">
        <div class="surf-page-head-text"><h1>Vale de entrada</h1></div>
        <a pButton class="p-button-text p-button-sm" routerLink="/compras/vale-entrada" [queryParams]="{ sucursal: volverA }" aria-label="Volver a Por registrar">
          <i class="pi pi-arrow-left" aria-hidden="true"></i><span class="p-button-label">Volver</span>
        </a>
      </header>

      <app-load-state [loading]="cargando()" [error]="error()" [isEmpty]="false" [skeletonRows]="6"
                      errorTitle="No se pudo abrir la factura" (retry)="cargar()">
        @if (factura(); as fa) {
          <div class="vp-hoja">
            <div class="vp-quien">
              <p><strong>{{ proveedorNombre() }}</strong> · factura {{ folio(fa) }}</p>
              <p class="vp-sub">Para {{ sucursal | sucursal }} · emitida el {{ fa.invoice_date | date:'dd/MM/yy' }}</p>
              @if (fa.sat_status === 'cancelado') { <p class="vp-err" role="alert">El SAT dice que esta factura está cancelada.</p> }
              @else if (fa.sat_status !== 'vigente') { <p class="vp-sub">El SAT no ha confirmado que siga vigente.</p> }
              @if (urlFactura()) { <button pButton type="button" class="p-button-outlined p-button-sm vp-ver" aria-haspopup="dialog" (click)="viendo.set(true)"><i class="pi pi-file" aria-hidden="true"></i><span class="p-button-label">Ver la factura</span></button> }
            </div>

            @if (propuesta()?.live_notice_id; as id) {
              <section class="vp-paso">
                <h2 #titulo tabindex="-1">Esta factura ya está confirmada</h2>
                <div class="vp-ops"><a pButton [routerLink]="['/compras/avisos-entrega', id]" [queryParams]="desde"><span class="p-button-label">Ver lo confirmado</span></a></div>
              </section>
            } @else if (!propuesta()?.supplier_code) {
              <section class="vp-paso">
                <h2 #titulo tabindex="-1">¿De qué proveedor es?</h2>
                @if (!propuesta()?.supplier_candidates?.length) { <p>Ningún proveedor de Kepler tiene el RFC {{ fa.issuer_rfc }}. Revisa su alta.</p> }
                <div class="vp-ops">
                  @for (c of propuesta()?.supplier_candidates; track c.supplier_code) {
                    <button type="button" class="vp-op" data-op [disabled]="!c.has_open_oc" (click)="elegirProveedor(c.supplier_code)">
                      <b>{{ c.name || c.supplier_code }}</b><small>{{ c.has_open_oc ? 'Con órdenes abiertas aquí' : 'Sin órdenes abiertas aquí' }}</small>
                    </button>
                  }
                </div>
              </section>
            } @else if (esperando()) {
              <section class="vp-paso">
                @if (errorEvaluar(); as e) {
                  <h2 #titulo tabindex="-1">No se pudieron revisar tus respuestas</h2>
                  <p class="vp-err" role="alert">{{ e }}</p>
                  <div class="vp-ops"><button pButton type="button" (click)="evaluarAhora()"><span class="p-button-label">Reintentar</span></button>
                    <button pButton type="button" class="p-button-outlined" (click)="cambiar(hechas().length - 1)"><span class="p-button-label">Deshacer la anterior</span></button></div>
                } @else { <h2 #titulo tabindex="-1" aria-live="polite">Revisando tus respuestas…</h2> }
              </section>
            } @else if (pregunta(); as p) {
              <!-- ═══ Una duda ═══ -->
              <section class="vp-paso">
                <p class="vp-cuenta" aria-live="polite">{{ preguntas().length === 1 ? 'Queda 1 pregunta' : 'Quedan ' + preguntas().length + ' preguntas' }}</p>
                @switch (p.tipo) {
                  @case ('producto') {
                    @if (eligiendo(); as el) {
                      <h2 #titulo tabindex="-1">{{ palabra(el.oc.unit, 2).endsWith('as') || palabra(el.oc.unit, 2) === 'unidades' ? '¿Cuántas' : '¿Cuántos' }} {{ palabra(el.oc.unit, 2) }} trae cada {{ palabra(p.linea.invoiced_unit) }}?</h2>
                      <dl class="vp-par">
                        <div><dt>La factura dice</dt><dd>{{ limpia(p.linea.description) }}</dd><dd class="vp-sub">{{ cuantas(p.linea.invoiced_quantity, p.linea.invoiced_unit) }}</dd></div>
                        <div><dt>De tu orden {{ el.oc.folio }}</dt><dd>{{ el.oc.name || el.oc.sku }}</dd><dd class="vp-sub">{{ espera(el.oc) }}</dd></div>
                      </dl>
                      <form class="vp-factor" (ngSubmit)="usarProducto(p.linea, el)">
                        @if (p.aviso) { <p class="vp-err" role="alert">{{ sinPrefijo(p.aviso) }}</p> }
                        <label for="vp-factor">{{ mayus(palabra(el.oc.unit, 2)) }} por {{ palabra(p.linea.invoiced_unit) }}</label>
                        <input pInputText id="vp-factor" name="factor" inputmode="decimal" autocomplete="off" [value]="el.factor"
                               (input)="elegido.set({ oc: el.oc, factor: $any($event.target).value })" aria-describedby="vp-factor-da" [attr.aria-invalid]="!!el.factor.trim() && !factorDe(el)" />
                        <p id="vp-factor-da" class="vp-da" aria-live="polite">{{ loQueDa(p.linea, el) }}</p>
                        <div class="vp-ops">
                          <button pButton type="submit" [disabled]="!factorDe(el)"><span class="p-button-label">Usar este producto</span></button>
                          <button pButton type="button" class="p-button-outlined" (click)="soltarProducto()"><span class="p-button-label">Elegir otro</span></button>
                        </div>
                      </form>
                    } @else {
                      <h2 #titulo tabindex="-1">¿Qué producto de tus órdenes es?</h2>
                      <dl class="vp-par vp-par--uno">
                        <div><dt>La factura dice</dt><dd class="vp-grande">{{ limpia(p.linea.description) || 'Sin descripción' }}</dd>
                          <dd class="vp-sub">{{ cuantas(p.linea.invoiced_quantity, p.linea.invoiced_unit) }} · {{ pesos(neto(p.linea)) }} sin impuestos @if (p.linea.supplier_item_code) { · código {{ p.linea.supplier_item_code }} }</dd></div>
                      </dl>
                      @if (p.aviso) { <p class="vp-err" role="alert">{{ sinPrefijo(p.aviso) }}</p> }
                      @if (parecidos().length) {
                        <div class="vp-ops vp-ops--lista" role="group" aria-label="Productos parecidos de tus órdenes">
                          @for (c of parecidos(); track c.sku; let i = $index) {
                            <button type="button" class="vp-op" data-op (click)="elegirProducto(p.linea, c.oc)">
                              <kbd aria-hidden="true">{{ i + 1 }}</kbd><b>{{ c.oc.name || c.sku }}</b><small>Orden {{ c.oc.folio }}, del {{ c.oc.oc_date | date:'dd/MM/yy' }}{{ despues(c.oc) }}: {{ espera(c.oc).toLowerCase() }}</small><small>{{ pesos(c.oc.price_before_tax) }} por {{ palabra(c.oc.unit) }}, sin impuestos</small>
                            </button>
                          }
                        </div>
                      } @else { <p>Ningún producto de tus órdenes se le parece.</p> }
                      <div class="vp-otros">
                        <p-select inputId="vp-buscar" [options]="todos()" optionLabel="label" optionValue="value" [filter]="true" filterBy="label" appendTo="body"
                                  [ngModel]="null" (ngModelChange)="elegirPorClave(p.linea, $event)" placeholder="Buscar otro producto" ariaLabel="Buscar otro producto de tus órdenes" class="vp-buscar" />
                        <button type="button" class="vp-op" data-op (click)="fuera(p, 'No lo pedimos: ' + limpia(p.linea.description))">
                          <kbd aria-hidden="true">{{ parecidos().length + 1 }}</kbd><b>No lo pedimos</b><small>No entra al vale</small>
                        </button>
                      </div>
                    }
                  }
                  @case ('orden') {
                    <h2 #titulo tabindex="-1">¿De cuál orden es?</h2>
                    <dl class="vp-par vp-par--uno">
                      <div><dt>Facturan</dt><dd class="vp-grande">{{ p.actual.name || limpia(p.linea.description) }}</dd><dd class="vp-sub">{{ cuantas(p.linea.oc_quantity!, p.actual.unit) }} · {{ pesos(neto(p.linea)) }} sin impuestos</dd></div>
                    </dl>
                    <div class="vp-ops vp-ops--lista">
                      <button type="button" class="vp-op" data-op (click)="cambiarOrden(p.linea, p.otra, p.actual)"><kbd aria-hidden="true">1</kbd><b>Orden {{ p.otra.folio }}, del {{ p.otra.oc_date | date:'dd/MM/yy' }}{{ despues(p.otra) }}</b><small>{{ esperaEn(p.otra, p.actual) }}</small></button>
                      <button type="button" class="vp-op" data-op (click)="recibirDeMas([p.linea.concepto], (p.actual.name || limpia(p.linea.description)) + ': de la orden ' + p.actual.folio)"><kbd aria-hidden="true">2</kbd><b>Orden {{ p.actual.folio }}, del {{ p.actual.oc_date | date:'dd/MM/yy' }}{{ despues(p.actual) }}</b><small>{{ falta(p.linea, p.actual) }}</small></button>
                      <button type="button" class="vp-op" data-op (click)="fuera(p, (p.actual.name || limpia(p.linea.description)) + ': no entra')"><kbd aria-hidden="true">3</kbd><b>De ninguna</b><small>No entra al vale</small></button>
                    </div>
                  }
                  @case ('cantidad') {
                    <h2 #titulo tabindex="-1">{{ p.lineas.length === 1 ? '¿Recibes este producto?' : '¿Recibes estos ' + p.lineas.length + ' productos?' }}</h2>
                    <p>{{ p.yaLlego ? 'Su orden ya no espera más. Revisa en Kepler que esta factura no tenga ya su vale.' : 'Facturan más de lo que falta por llegar.' }}</p>
                    <ul class="vp-lista">
                      @for (x of p.lineas; track x.linea.concepto) {
                        <li><span>{{ x.oc.name || limpia(x.linea.description) }}</span><span class="vp-sub">Facturan {{ cuantas(x.linea.oc_quantity!, x.oc.unit) }}; {{ falta(x.linea, x.oc).toLowerCase() }}</span></li>
                      }
                    </ul>
                    <div class="vp-ops">
                      @for (o of p.yaLlego ? ['fuera', 'todo'] : ['todo', 'fuera']; track o; let i = $index) {
                        @if (o === 'todo') {
                          <button type="button" class="vp-op" data-op (click)="recibirDeMas(p.conceptos, textoCantidad(p, true), p)"><kbd aria-hidden="true">{{ i + 1 }}</kbd><b>{{ p.yaLlego ? 'Recibir de todos modos' : 'Recibir todo' }}</b><small>{{ pesos(netoDeLineas(p)) }} sin impuestos</small></button>
                        } @else {
                          <button type="button" class="vp-op" data-op (click)="fuera(p, textoCantidad(p, false))"><kbd aria-hidden="true">{{ i + 1 }}</kbd><b>{{ p.lineas.length === 1 ? 'Dejarlo fuera' : 'Dejarlos fuera' }}</b><small>{{ p.lineas.length === 1 ? 'No entra' : 'No entran' }} al vale</small></button>
                        }
                      }
                      @if (p.lineas.length > 1) { <button type="button" class="vp-op" data-op (click)="unoPorUno(p.id)"><kbd aria-hidden="true">3</kbd><b>Decidir uno por uno</b><small>{{ p.lineas.length }} preguntas</small></button> }
                    </div>
                  }
                }
                <div class="vp-pie">
                  @if (hechas().length) { <button pButton type="button" class="p-button-text p-button-sm" (click)="cambiar(hechas().length - 1)"><span class="p-button-label">Deshacer la anterior</span></button> }
                  @if (preguntas().length > 1 && !eligiendo()) { <button pButton type="button" class="p-button-text p-button-sm vp-luego" (click)="posponer(p.id)"><span class="p-button-label">Dejar para después</span></button> }
                </div>
              </section>
            } @else {
              <!-- ═══ Así queda ═══ -->
              <section class="vp-paso">
                <h2 #titulo tabindex="-1">Así queda el vale</h2>
                @if (resumen(); as r) {
                  <ul class="vp-lista vp-lista--res">
                    @if (posteriores(); as ps) { @if (ps.length) {
                      <li><details><summary>{{ ps.length === 1 ? '1 va a una orden hecha' : ps.length + ' van a una orden hecha' }} después de la factura</summary>
                        <ul class="vp-elegidos">@for (x of ps; track x.l.concepto) { <li><span>{{ nombre(x.l) }} <span class="vp-sub">Orden {{ x.oc.folio }}, del {{ x.oc.oc_date | date:'dd/MM/yy' }}{{ despues(x.oc) }}</span></span><button pButton type="button" class="p-button-text p-button-sm" (click)="sacar(x.l)" [attr.aria-label]="'Dejar fuera ' + nombre(x.l)"><span class="p-button-label">Dejar fuera</span></button></li> }</ul></details><small class="vp-sub">Revisa que no sea un pedido nuevo que todavía no llega.</small></li>
                    } }
                    @if (r.cuadran) {
                      <li><details><summary>{{ r.cuadran === 1 ? '1 producto cuadra' : r.cuadran + ' productos cuadran' }} con su orden</summary>
                        <ul class="vp-elegidos">@for (l of grupo('cuadran'); track l.concepto) { <li><span>{{ nombre(l) }} <span class="vp-sub">{{ cuantas(l.oc_quantity!, unidad(l)) }}</span></span><button pButton type="button" class="p-button-text p-button-sm" (click)="sacar(l)" [attr.aria-label]="'Dejar fuera ' + nombre(l)"><span class="p-button-label">Dejar fuera</span></button></li> }</ul></details></li>
                    }
                    @if (plegadas().length) {
                      <li><details><summary>{{ plegadas().length }} productos que elegiste</summary>
                        <ul class="vp-elegidos">@for (h of plegadas(); track h.i) { <li><span>{{ h.texto }}</span><button pButton type="button" class="p-button-text p-button-sm" (click)="cambiar(h.i)" [attr.aria-label]="'Cambiar: ' + h.texto"><span class="p-button-label">Cambiar</span></button></li> }</ul></details></li>
                    }
                    @for (h of sueltas(); track h.i) {
                      <li>@if (h.nombres; as ns) { <details><summary>{{ h.texto }}</summary><ul>@for (n of ns; track $index) { <li>{{ n }}</li> }</ul></details> } @else { <span>{{ h.texto }}</span> }
                        <button pButton type="button" class="p-button-text p-button-sm" (click)="cambiar(h.i)" [attr.aria-label]="'Cambiar: ' + h.texto"><span class="p-button-label">Cambiar</span></button></li>
                    }
                    @if (r.masCaros.n) {
                      <li><details><summary>{{ r.masCaros.n === 1 ? '1 viene más caro' : r.masCaros.n + ' vienen más caros' }} que su orden: {{ pesos(r.masCaros.monto) }} de más, sin impuestos</summary>
                        <ul class="vp-elegidos">@for (l of grupo('caros'); track l.concepto) { <li><span>{{ nombre(l) }} <span class="vp-sub">{{ pesos(dif(l)) }} de más</span></span><button pButton type="button" class="p-button-text p-button-sm" (click)="sacar(l)" [attr.aria-label]="'Dejar fuera ' + nombre(l)"><span class="p-button-label">Dejar fuera</span></button></li> }</ul></details><small class="vp-sub">Entran al precio facturado. Compras decide el costo en la aplicación.</small></li>
                    }
                    @if (r.masBaratos.n) {
                      <li><details><summary>{{ r.masBaratos.n === 1 ? '1 viene más barato' : r.masBaratos.n + ' vienen más baratos' }} que su orden: {{ pesos(r.masBaratos.monto) }} de menos, sin impuestos</summary>
                        <ul class="vp-elegidos">@for (l of grupo('baratos'); track l.concepto) { <li><span>{{ nombre(l) }} <span class="vp-sub">{{ pesos(-dif(l)) }} de menos</span></span><button pButton type="button" class="p-button-text p-button-sm" (click)="sacar(l)" [attr.aria-label]="'Dejar fuera ' + nombre(l)"><span class="p-button-label">Dejar fuera</span></button></li> }</ul></details></li>
                    }
                    @if (r.sinOrden.length) {
                      <li><details><summary>{{ r.sinOrden.length === 1 ? '1 no está' : r.sinOrden.length + ' no están' }} en ninguna orden abierta: no {{ r.sinOrden.length === 1 ? 'entra' : 'entran' }}</summary>
                        <ul class="vp-elegidos">@for (l of r.sinOrden; track l.concepto) { <li><span>{{ limpia(l.description) }} <span class="vp-sub">{{ pesos(neto(l)) }} sin impuestos</span></span><button pButton type="button" class="p-button-text p-button-sm" (click)="preguntarPor(l)" [attr.aria-label]="'Elegir producto para ' + limpia(l.description)"><span class="p-button-label">Elegir producto</span></button></li> }</ul></details></li>
                    }
                    @if (r.sinMedir) { <li><span>{{ r.sinMedir === 1 ? '1 entra' : r.sinMedir + ' entran' }} sin medir: falta el dato de su cantidad o de lo que esperaba su orden</span></li> }
                  </ul>
                  <dl class="vp-ticket">
                    <div><dt>Subtotal de la factura, sin impuestos</dt><dd>{{ pesos(ticket().subtotal) }}</dd></div>
                    @if (ticket().descuento) { <div><dt>Descuento</dt><dd>−{{ pesos(ticket().descuento) }}</dd></div> }
                    <div><dt>Impuestos</dt><dd>{{ ticket().impuestos == null ? 'Sin dato' : pesos(ticket().impuestos!) }}</dd></div>
                    <div><dt>Total de la factura, con impuestos</dt><dd>{{ ticket().total == null ? 'Sin dato' : pesos(ticket().total!) }}</dd></div>
                    @if (r.noEntra) { <div><dt>No entra al vale, sin impuestos</dt><dd>{{ pesos(r.noEntra) }}</dd></div> }
                    <div class="vp-entra"><dt>Entra al vale, sin impuestos</dt><dd>{{ pesos(r.entra) }}</dd></div>
                  </dl>
                  @if (errorConfirmar(); as e) { <p class="vp-err" role="alert">{{ e }}</p> }
                  <div class="vp-confirma">
                    <p class="vp-sub" aria-live="polite">{{ porQueNo() || ('Productos que entran: ' + r.entran + ' de ' + r.conceptos + '. Después captúralo en Kepler.') }}</p>
                    <button pButton type="button" [disabled]="!!porQueNo() || confirmando()" (click)="confirmar()"><span class="p-button-label">{{ confirmando() ? 'Confirmando…' : 'Confirmar vale' }}</span></button>
                  </div>
                }
              </section>
            }

            <div class="vp-extra">
              @if (propuesta()?.supplier_code && !propuesta()?.live_notice_id) {
                <a pButton class="p-button-text p-button-sm" routerLink="/compras/avisos-entrega/emparejar" [queryParams]="paramsTabla()"><span class="p-button-label">Ver todos los renglones</span></a>
                <button pButton type="button" class="p-button-text p-button-sm" (click)="bajarXml(fa)" [disabled]="bajando()"><span class="p-button-label">Bajar la factura (XML)</span></button>
              }
              @if (errorXml(); as e) { <span class="vp-err" role="alert">{{ e }}</span> }
            </div>
          </div>
        }
      </app-load-state>
    </div>
    @if (factura(); as fa) {
      <app-side-peek [(open)]="viendo" [width]="720" title="Factura" [subtitle]="proveedorNombre() + ' · ' + folio(fa)">
        @if (viendo()) { <app-cfdi-visor [uuid]="fa.uuid" [xmlUrl]="urlFactura()" [conDescarga]="false" avisoSinXml="El XML de esta factura todavía no llega. Vuelve a intentarlo más tarde." /> }
      </app-side-peek>
    }
  `,
  styles: [`
    :host { display: block; }
    .vp-hoja { max-width: 46rem; background: var(--card-bg); border: 1px solid var(--border-color); border-radius: var(--r-md); container-type: inline-size; }
    .vp-quien { padding: var(--sp-4) var(--sp-6); border-bottom: 1px solid var(--border-color); }
    .vp-ver { margin-top: var(--sp-3); }
    .vp-quien p { margin: 0; font-size: var(--fs-h3); color: var(--text-main); overflow-wrap: anywhere; }
    .vp-hoja .vp-sub { font-size: var(--fs-body); color: var(--text-muted); }
    .vp-paso { padding: var(--sp-6); font-size: var(--fs-h3); color: var(--text-main); }
    .vp-paso h2 { margin: 0 0 var(--sp-4); font-size: var(--fs-h2); font-weight: var(--fw-bold); line-height: 1.25; text-wrap: balance; }
    .vp-paso h2:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 4px; border-radius: var(--r-sm); }
    .vp-paso p { margin: 0 0 var(--sp-3); }
    .vp-cuenta { font-size: var(--fs-body); color: var(--text-muted); }
    .vp-par { display: grid; grid-template-columns: 1fr 1fr; gap: var(--sp-6); margin: 0 0 var(--sp-5); }
    .vp-par--uno { grid-template-columns: 1fr; }
    .vp-par dt { font-size: var(--fs-body); color: var(--text-muted); }
    .vp-par dd { margin: 0; font-weight: var(--fw-medium); overflow-wrap: anywhere; }
    .vp-par dd.vp-sub { font-weight: var(--fw-regular); }
    .vp-par dd.vp-grande { font-size: var(--fs-lg); font-weight: var(--fw-bold); }
    .vp-ops { display: flex; flex-wrap: wrap; gap: var(--sp-3); }
    .vp-ops--lista { flex-direction: column; }
    .vp-op { position: relative; flex: 1 1 12rem; min-height: 56px; padding: var(--sp-3) var(--sp-10) var(--sp-3) var(--sp-4); text-align: left; font: inherit; color: var(--text-main);
      background: var(--card-bg); border: 1px solid var(--text-muted); border-radius: var(--r-md); cursor: pointer; font-variant-numeric: tabular-nums; }
    .vp-ops--lista .vp-op { flex: none; }
    .vp-op:disabled { color: var(--text-muted); border-color: var(--border-color); cursor: default; }
    .vp-op:hover:not(:disabled) { background: var(--overlay-hover); }
    .vp-op:active { background: var(--overlay-active); }
    .vp-op:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .vp-op b { display: block; font-weight: var(--fw-bold); }
    .vp-op small { display: block; font-size: var(--fs-body); color: var(--text-muted); }
    .vp-op kbd { position: absolute; right: var(--sp-3); top: var(--sp-3); font: inherit; font-size: var(--fs-sm); color: var(--text-muted); }
    .vp-otros { display: flex; flex-wrap: wrap; gap: var(--sp-3); margin-top: var(--sp-3); }
    .vp-buscar { flex: 1 1 14rem; min-height: 56px; align-items: center; }
    .vp-factor label { display: block; margin-bottom: var(--sp-1); font-size: var(--fs-body); color: var(--text-muted); }
    .vp-factor input { width: 9rem; font-size: var(--fs-h2); font-variant-numeric: tabular-nums; }
    .vp-factor .vp-da { margin: var(--sp-3) 0 var(--sp-5); min-height: 3em; }
    .vp-lista { list-style: none; margin: 0 0 var(--sp-5); padding: 0; border-top: 1px solid var(--border-color); font-variant-numeric: tabular-nums; }
    .vp-lista > li { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: var(--sp-1) var(--sp-4); min-height: 44px; padding: var(--sp-2) 0; border-bottom: 1px solid var(--border-color); }
    .vp-lista > li > span:first-child, .vp-lista details { flex: 1 1 18rem; overflow-wrap: anywhere; }
    .vp-lista--res > li > span:first-child, .vp-lista--res > li > details { flex: 1 1 0; min-width: 0; }
    .vp-lista--res > li > small { flex-basis: 100%; }
    .vp-lista summary { min-height: 44px; display: list-item; align-content: center; cursor: pointer; }
    .vp-lista summary:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .vp-lista details ul { margin: 0 0 var(--sp-2); padding-left: var(--sp-6); font-size: var(--fs-body); }
    .vp-elegidos { list-style: none; }
    .vp-lista .vp-elegidos { padding-left: 0; }
    .vp-elegidos li { display: flex; justify-content: space-between; align-items: center; gap: var(--sp-3); min-height: 36px; overflow-wrap: anywhere; }
    .vp-ticket { margin: 0 0 var(--sp-5); font-variant-numeric: tabular-nums; }
    .vp-ticket > div { display: flex; justify-content: space-between; gap: var(--sp-4); padding: var(--sp-1) 0; }
    .vp-ticket dd { margin: 0; white-space: nowrap; }
    .vp-ticket .vp-entra { margin-top: var(--sp-2); padding-top: var(--sp-3); border-top: 1px solid var(--border-color); font-size: var(--fs-h2); font-weight: var(--fw-bold); }
    .vp-confirma { position: sticky; bottom: 0; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--sp-3);
      padding: var(--sp-3) 0 calc(var(--sp-3) + env(safe-area-inset-bottom)); background: var(--card-bg); border-top: 1px solid var(--border-color); }
    .vp-confirma p { flex: 1 1 14rem; margin: 0; }
    .vp-confirma button, .vp-factor .vp-ops button { min-height: 48px; }
    .vp-pie { display: flex; min-height: 44px; margin-top: var(--sp-4); }
    .vp-luego { margin-left: auto; }
    .vp-extra { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); padding: var(--sp-2) var(--sp-4); border-top: 1px solid var(--border-color); }
    .vp-err { color: var(--bad-soft-fg); }
    @container (max-width: 34rem) {
      .vp-quien, .vp-paso { padding-left: var(--sp-4); padding-right: var(--sp-4); }
      .vp-par { grid-template-columns: 1fr; gap: var(--sp-3); }
      .vp-confirma button { width: 100%; }
    }
    @media (pointer: coarse) { .vp-op kbd { display: none; } .vp-op { padding-right: var(--sp-4); } .vp-hoja a[pButton], .vp-hoja button[pButton] { min-height: 44px; } }
  `],
})
export class ComprasValePreguntasComponent implements OnInit, HasUnsavedChanges {
  private readonly api = inject(AvisosEntregaService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly titulo = viewChild<ElementRef<HTMLElement>>('titulo');

  private readonly q = this.route.snapshot.queryParamMap;
  private readonly uuid = this.q.get('uuid') ?? '';
  readonly sucursal = this.q.get('sucursal') ?? '';
  private proveedor = this.q.get('proveedor') || null;
  readonly volverA = this.q.get('from_branch') ?? '';
  readonly desde = { from: this.q.get('from') ?? 'vale-entrada', from_branch: this.volverA };

  readonly cargando = signal(true);
  readonly error = signal<string | null>(null);
  readonly propuesta = signal<PropuestaAvisoEntrega | null>(null);
  readonly factura = computed(() => this.propuesta()?.invoice ?? null);
  readonly proveedorNombre = computed(() => {
    const p = this.propuesta();
    return p?.invoice.issuer_name || p?.supplier_candidates.find((c) => c.supplier_code === p.supplier_code)?.name || 'Proveedor sin nombre';
  });

  readonly respuestas = signal<ReadonlyMap<number, Respuesta>>(new Map());
  readonly hechas = signal<readonly Hecha[]>([]);
  /** Muchos productos elegidos se pliegan: el resumen se lee de un vistazo y cada uno sigue a un clic. */
  private readonly conLugar = computed(() => this.hechas().map((h, i) => ({ ...h, i })));
  readonly plegadas = computed(() => { const ps = this.conLugar().filter((h) => h.producto); return ps.length > 3 ? ps : []; });
  readonly sueltas = computed(() => { const ps = this.plegadas(); return this.conLugar().filter((h) => !ps.length || !h.producto); });
  private readonly pospuestas = signal<readonly string[]>([]);
  private readonly unaPorUna = signal<ReadonlySet<string>>(new Set());
  /** `undefined` = lo que traiga la pregunta; `null` = la persona quiso elegir otro producto. */
  readonly elegido = signal<Eligiendo | null | undefined>(undefined);
  readonly eligiendo = computed<Eligiendo | null>(() => {
    const e = this.elegido(), p = this.pregunta();
    if (e !== undefined || p?.tipo !== 'producto' || !p.oc) return e ?? null;
    const f = this.respuestas().get(p.linea.concepto)?.factor ?? factorSugerido(p.linea, p.oc);
    return { oc: p.oc, factor: f == null ? '' : String(f) };
  });

  private readonly evaluado = signal<{ lineas: ReadonlyMap<number, RenglonDelAviso>; errores: ReadonlyMap<number, ErrorDeEleccion>; decisiones: ReadonlyMap<number, string>; llave: string } | null>(null);
  readonly evaluando = signal(false);
  readonly errorEvaluar = signal<string | null>(null);
  private evalSub?: Subscription;
  readonly confirmando = signal(false);
  readonly errorConfirmar = signal<string | null>(null);
  private confirmado = false;
  /** La factura abierta a un lado, sin perder las respuestas. */
  readonly viendo = signal(false);
  readonly urlFactura = computed(() => {
    const fa = this.factura(), proveedor = this.propuesta()?.supplier_code;
    return fa && proveedor ? this.api.xmlUrl(fa.uuid, this.sucursal, proveedor) : null;
  });
  readonly bajando = signal(false);
  readonly errorXml = signal<string | null>(null);

  readonly cuantas = cuantas; readonly pesos = pesos; readonly neto = netoDe; readonly limpia = descripcionLimpia; readonly palabra = unidadEnPalabras;

  private cambioEn = -PAUSA_MS;
  private vistaAnterior: string | null = null;
  constructor() {
    // La pregunta cambió, sea por la persona o porque el servidor contestó: el foco va a la nueva y se ignora el segundo clic.
    effect(() => {
      const e = this.eligiendo(), vista = this.cargando() ? null : this.esperando() ? 'revisando' : `${e ? `empaque:${claveRenglonOc(e.oc)}` : ''}${this.pregunta()?.id ?? 'resumen'}`;
      if (vista === this.vistaAnterior) return;
      const primera = this.vistaAnterior === null;
      this.vistaAnterior = vista;
      if (primera || vista === null) return;
      this.cambioEn = performance.now();
      this.enfocar(e && !this.esperando() ? '#vp-factor' : undefined);
    });
    const frenar = (ev: Event): void => {
      if (performance.now() - this.cambioEn < PAUSA_MS && (ev.target as HTMLElement | null)?.closest?.('.vp-paso button')) { ev.preventDefault(); ev.stopPropagation(); }
    };
    this.el.nativeElement.addEventListener('click', frenar, true);
  }
  ngOnInit(): void { this.cargar(); }

  cargar(): void {
    if (!this.uuid || !/^\d{2}$/.test(this.sucursal)) {
      this.error.set('Falta la factura o la sucursal. Ábrela desde Por registrar.');
      this.cargando.set(false);
      return;
    }
    this.cargando.set(true);
    this.error.set(null);
    this.api.propuesta(this.uuid, this.sucursal, this.proveedor).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (p) => {
        this.propuesta.set(p);
        this.respuestas.set(new Map()); this.hechas.set([]); this.pospuestas.set([]); this.unaPorUna.set(new Set()); this.elegido.set(undefined);
        this.evaluado.set(null); this.errorEvaluar.set(null); this.errorConfirmar.set(null);
        this.cargando.set(false);
      },
      error: (e) => { this.error.set(motivoAviso(e, 'abrir la factura')); this.cargando.set(false); },
    });
  }

  elegirProveedor(code: string): void {
    this.proveedor = code;
    this.router.navigate([], { relativeTo: this.route, queryParams: { proveedor: code }, queryParamsHandling: 'merge', replaceUrl: true });
    this.cargar();
  }

  // ── Las dudas ────────────────────────────────────────────────────────────────────────────────

  private readonly porClave = computed(() => new Map((this.propuesta()?.oc_lines ?? []).map((o) => [claveRenglonOc(o), o] as const)));

  /** Lo que se manda al servidor: cada concepto con su renglón de orden o ninguno. */
  readonly dto = computed<ConfirmarAvisoEntregaDto | null>(() => {
    const p = this.propuesta();
    if (!p?.supplier_code) return null;
    return { uuid: p.invoice.uuid, sucursal: p.sucursal, supplier_code: p.supplier_code, lines: p.lines.map((l) => {
      const d = decisionDe(l, this.respuestas().get(l.concepto));
      const o = d.liga ? this.porClave().get(d.liga) : undefined;
      return { concepto: l.concepto, oc_line: o ? { subtipo: o.subtipo, folio: o.folio, renglon: o.renglon } : null, kepler_factor: d.factor };
    }) };
  });
  private readonly llave = computed(() => JSON.stringify(this.dto()?.lines ?? []));
  private readonly llavePropuesta = computed(() => JSON.stringify((this.propuesta()?.lines ?? []).map((l) => ({
    concepto: l.concepto, oc_line: l.oc_line ? { subtipo: l.oc_line.subtipo, folio: l.oc_line.folio, renglon: l.oc_line.renglon } : null, kepler_factor: null }))));
  /** Nada cambió lo propuesto: lo propuesto ES lo que daría confirmar, y no hace falta preguntarle al servidor. */
  private readonly comoPropuesto = computed(() => this.llave() === this.llavePropuesta());

  /** Cada concepto como quedaría hoy; el que cambió y todavía no vuelve del servidor no está. */
  private readonly actuales = computed(() => {
    const ev = this.evaluado(), m = new Map<number, RenglonDelAviso>(), errores = new Map<number, ErrorDeEleccion>();
    const ahora = new Map((this.dto()?.lines ?? []).map((l) => [l.concepto, JSON.stringify(l)] as const));
    for (const base of this.propuesta()?.lines ?? []) {
      const c = base.concepto;
      if (!this.comoPropuesto() && ev && ev.decisiones.get(c) === ahora.get(c)) {
        const l = ev.lineas.get(c), e = ev.errores.get(c);
        if (l) m.set(c, l);
        if (e) errores.set(c, e);
      } else if (this.respuestas().get(c)?.liga === undefined) m.set(c, base);
    }
    return { lineas: m, errores };
  });

  readonly preguntas = computed<Pregunta[]>(() => {
    const p = this.propuesta();
    if (!p?.supplier_code || p.live_notice_id) return [];
    const a = this.actuales();
    const todas = preguntasDe(p.lines, a.lineas, a.errores, p.oc_lines, this.respuestas(), this.unaPorUna());
    const luego = this.pospuestas();
    return [...todas.filter((x) => !luego.includes(x.id)), ...todas.filter((x) => luego.includes(x.id)).sort((x, y) => luego.indexOf(x.id) - luego.indexOf(y.id))];
  });
  readonly pregunta = computed(() => this.preguntas()[0] ?? null);
  private readonly alDia = computed(() => this.comoPropuesto() || this.evaluado()?.llave === this.llave());
  /** Qué producto es no depende de lo que diga el servidor; todo lo demás sí, y no se enseña hasta que conteste. */
  readonly esperando = computed(() => !this.alDia() && this.pregunta()?.tipo !== 'producto' && !!this.propuesta()?.supplier_code);

  private readonly candidatos = computed(() => { const p = this.pregunta(); return p?.tipo === 'producto' ? candidatosDe(p.linea, this.propuesta()?.oc_lines ?? []) : []; });
  readonly parecidos = computed(() => this.candidatos().filter((c) => c.parecido >= PARECIDO_MIN).slice(0, 3));
  readonly todos = computed(() => this.candidatos().map((c) => ({ value: claveRenglonOc(c.oc), label: `${c.oc.name ?? ''} · ${c.sku}` })).sort((a, b) => a.label.localeCompare(b.label, 'es')));

  // ── Contestar ────────────────────────────────────────────────────────────────────────────────

  elegirPorClave(l: RenglonDelAviso, clave: string | null): void {
    const oc = clave ? this.porClave().get(clave) : undefined;
    if (oc) this.elegirProducto(l, oc);
  }
  elegirProducto(l: RenglonDelAviso, oc: RenglonOcDelAviso): void {
    const f = factorSugerido(l, oc);
    // Misma unidad y precio de la misma unidad: una caja es una caja, no hay nada que preguntar.
    if (f === 1 && unidadEnPalabras(l.invoiced_unit) === unidadEnPalabras(oc.unit) && unidadEnPalabras(oc.unit) !== 'unidad') return this.ligar(l, oc, 1);
    this.elegido.set({ oc, factor: f == null ? '' : String(f) });
  }
  soltarProducto(): void { this.elegido.set(null); }
  factorDe(e: Eligiendo): number | null { const f = leerFactor(e.factor.trim()); return f != null && factorManualValido(f) ? f : null; }
  usarProducto(l: RenglonDelAviso, e: Eligiendo): void {
    const f = this.factorDe(e), antes = this.respuestas().get(l.concepto);
    // Repetir el mismo empaque después del aviso es insistir: entra, y el resumen dice que quedó sin medir.
    if (f != null) this.ligar(l, e.oc, f, antes?.liga === claveRenglonOc(e.oc) && antes.factor === f);
  }
  private ligar(l: RenglonDelAviso, oc: RenglonOcDelAviso, factor: number, sinMedir = false): void {
    this.contestar([l.concepto], () => ({ liga: claveRenglonOc(oc), factor, sinMedir }), `${descripcionLimpia(l.description)} es ${oc.name ?? oc.sku}, de la orden ${oc.folio}`, { producto: true });
  }
  /** La otra orden puede venir en otra unidad (cajas contra paquetes): el factor que dijo la persona se lleva a ella. */
  cambiarOrden(l: RenglonDelAviso, oc: RenglonOcDelAviso, actual: RenglonOcDelAviso): void {
    const por = unidadesPorUna(oc, actual);
    this.contestar([l.concepto], (r) => ({ liga: claveRenglonOc(oc), factor: r?.factor && por ? r.factor / por : null }), `${oc.name ?? oc.sku}: de la orden ${oc.folio}`);
  }
  recibirDeMas(conceptos: number[], texto: string, p?: Pregunta): void {
    this.contestar(conceptos, (r) => ({ ...r, recibeDeMas: true }), texto, { nombres: p?.tipo === 'cantidad' && p.lineas.length > 1 ? this.nombresDe(p) : undefined });
  }
  fuera(p: Pregunta, texto: string): void { this.contestar(p.conceptos, () => ({ liga: '' }), texto, { nombres: p.tipo === 'cantidad' && p.lineas.length > 1 ? this.nombresDe(p) : undefined }); }
  /** Lo que nadie preguntó también se decide: sacar un renglón del vale o decir qué producto es uno sin orden. */
  sacar(l: RenglonDelAviso): void { this.contestar([l.concepto], () => ({ liga: '' }), `${this.nombre(l)}: no entra`); }
  preguntarPor(l: RenglonDelAviso): void { this.aplicar(new Map(this.respuestas()).set(l.concepto, { preguntar: true })); }
  private nombresDe(p: Extract<Pregunta, { tipo: 'cantidad' }>): string[] { return p.lineas.map((x) => x.oc.name || descripcionLimpia(x.linea.description)); }

  private contestar(conceptos: number[], como: (antes: Respuesta | undefined) => Respuesta, texto: string, mas: Pick<Hecha, 'producto' | 'nombres'> = {}): void {
    const m = new Map(this.respuestas());
    const antes = conceptos.map((c) => [c, m.get(c)] as [number, Respuesta | undefined]);
    for (const c of conceptos) m.set(c, como(m.get(c)));
    this.hechas.set([...this.hechas(), { conceptos, antes, texto, ...mas }]);
    this.aplicar(m);
  }
  /** Vuelve a preguntar una respuesta: deshace esa y las posteriores de los mismos conceptos. */
  cambiar(i: number): void {
    const hs = this.hechas(), h = hs[i];
    if (!h) return;
    const suyos = new Set(h.conceptos);
    const m = new Map(this.respuestas());
    const quitar = new Set<number>([i]);
    for (let k = hs.length - 1; k > i; k--) if (hs[k].conceptos.some((c) => suyos.has(c))) quitar.add(k);
    for (const k of [...quitar].sort((a, b) => b - a)) for (const [c, r] of hs[k].antes) { if (r) m.set(c, r); else m.delete(c); }
    this.hechas.set(hs.filter((_, k) => !quitar.has(k)));
    this.pospuestas.set([]);
    this.aplicar(m);
  }
  unoPorUno(id: string): void { this.unaPorUna.set(new Set([...this.unaPorUna(), id])); }
  posponer(id: string): void { this.pospuestas.set([...this.pospuestas().filter((x) => x !== id), id]); this.elegido.set(undefined); }

  private aplicar(m: ReadonlyMap<number, Respuesta>): void {
    this.respuestas.set(m);
    this.elegido.set(undefined);
    this.errorConfirmar.set(null);
    // La evaluación de una respuesta que ya cambió no debe llegar a pisar la nueva.
    this.evalSub?.unsubscribe();
    this.evaluando.set(false);
    this.errorEvaluar.set(null);
    if (this.comoPropuesto()) this.evaluado.set(null);
    else if (this.evaluado()?.llave !== this.llave()) this.evaluarAhora();
  }
  evaluarAhora(): void {
    const dto = this.dto(), llave = this.llave();
    if (!dto) return;
    this.evalSub?.unsubscribe();
    this.evaluando.set(true);
    this.errorEvaluar.set(null);
    this.evalSub = this.api.evaluar(dto).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (e) => {
        this.evaluado.set({ llave, decisiones: new Map(dto.lines.map((l) => [l.concepto, JSON.stringify(l)] as const)),
          lineas: new Map(e.lines.map((l) => [l.concepto, l] as const)), errores: new Map(e.errors.map((x) => [x.concepto, x] as const)) });
        this.evaluando.set(false);
      },
      error: (e) => { this.evaluando.set(false); this.errorEvaluar.set(motivoAviso(e, 'revisar tus respuestas')); },
    });
  }

  // ── El vale ──────────────────────────────────────────────────────────────────────────────────

  readonly resumen = computed(() => resumenDe(this.propuesta()?.lines ?? [], this.actuales().lineas, this.respuestas()));
  /** Lo que entra al vale contra una orden hecha después de la factura. */
  readonly posteriores = computed(() => {
    const fecha = this.factura()?.invoice_date, respuestas = this.respuestas(), lineas = this.actuales().lineas, porClave = this.porClave();
    return (this.propuesta()?.lines ?? []).flatMap((base) => {
      const l = lineas.get(base.concepto) ?? base;
      const oc = decisionDe(base, respuestas.get(base.concepto)).liga && l.oc_line ? porClave.get(claveRenglonOc(l.oc_line)) : null;
      return oc && fecha && diasDespues(fecha, oc.oc_date) ? [{ l, oc }] : [];
    });
  });
  readonly ticket = computed(() => {
    const ls = this.propuesta()?.lines ?? [], total = this.factura()?.total_with_tax ?? null;
    const subtotal = ls.reduce((a, l) => a + Number(l.amount_before_tax), 0), descuento = ls.reduce((a, l) => a + Number(l.discount_before_tax ?? 0), 0);
    return { subtotal, descuento, impuestos: total == null ? null : Number(total) - (subtotal - descuento), total };
  });
  grupo(g: 'cuadran' | 'caros' | 'baratos'): RenglonDelAviso[] {
    return [...this.actuales().lineas.values()].filter((l) => {
      if (!l.oc_line || this.respuestas().get(l.concepto)?.liga === '') return false;
      const d = diferenciaDePrecio(l) ?? 0;
      return g === 'caros' ? d > 0 : g === 'baratos' ? d < 0 : d === 0 && l.comparison === 'igual' && vieneDeMas(l) === false;
    });
  }
  /** Por qué todavía no se puede confirmar; `null` = se puede. */
  readonly porQueNo = computed<string | null>(() => {
    if (this.evaluando()) return 'Revisando tus respuestas…';
    if (!this.alDia()) return 'Falta revisar tus respuestas.';
    if (!this.resumen().entran) return 'Ningún producto entra. Revisa si la factura ya tiene su vale en Kepler o aclárala con el proveedor.';
    return null;
  });
  confirmar(): void {
    const dto = this.dto();
    if (!dto || this.confirmando() || this.pregunta() || this.porQueNo()) return;
    this.confirmando.set(true);
    this.errorConfirmar.set(null);
    this.api.confirmar(dto).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (a) => { this.confirmado = true; this.router.navigate(['/compras/avisos-entrega', a.id], { replaceUrl: true, queryParams: { nuevo: 1, ...this.desde } }); },
      error: (e) => {
        this.confirmando.set(false);
        // Ya está confirmada (otra persona, o esta misma y se perdió la respuesta): se enseña lo confirmado, no un error.
        if (e?.status === 409) { this.cargar(); return; }
        this.errorConfirmar.set(motivoAviso(e, 'confirmar el vale'));
      },
    });
  }

  // ── Textos ───────────────────────────────────────────────────────────────────────────────────

  folio(fa: FacturaDelAviso): string { return folioDeFactura(fa); }
  mayus(s: string): string { return s.charAt(0).toUpperCase() + s.slice(1); }
  sinPrefijo(m: string): string { return m.replace(/^Concepto \d+: /, ''); }
  unidad(l: RenglonDelAviso): string | null { return (l.oc_line && this.porClave().get(claveRenglonOc(l.oc_line))?.unit) || null; }
  nombre(l: RenglonDelAviso): string { return (l.oc_line && this.porClave().get(claveRenglonOc(l.oc_line))?.name) || descripcionLimpia(l.description); }
  dif(l: RenglonDelAviso): number { return diferenciaDePrecio(l) ?? 0; }
  netoDeLineas(p: Extract<Pregunta, { tipo: 'cantidad' }>): number { return p.lineas.reduce((a, x) => a + netoDe(x.linea), 0); }
  private faltan(n: number | null, oc: RenglonOcDelAviso): string {
    if (n == null) return 'Sin dato de cuánto falta';
    if (n <= 0.001) return llegoCompleta(oc) ? 'Ya llegó completa' : 'Ya no falta nada';
    return `${n === 1 ? 'Falta' : 'Faltan'} ${cuantas(n, oc.unit)}`;
  }
  /** « (13 días después de la factura)» cuando la orden se hizo después; vacío si ya existía. */
  despues(oc: RenglonOcDelAviso): string {
    const d = diasDespues(this.factura()?.invoice_date ?? oc.oc_date, oc.oc_date);
    return d ? ` (${d === 1 ? '1 día' : d + ' días'} después de la factura)` : '';
  }
  espera(oc: RenglonOcDelAviso): string { return this.faltan(oc.pending_quantity, oc); }
  /** Lo que espera otra orden y, si viene en otra unidad, cuánto es en la que se está comparando. */
  esperaEn(oc: RenglonOcDelAviso, actual: RenglonOcDelAviso): string {
    const por = unidadesPorUna(oc, actual);
    return this.espera(oc) + (por && oc.unit !== actual.unit && oc.pending_quantity ? `, que son ${cuantas(oc.pending_quantity * por, actual.unit)}` : '');
  }
  falta(l: RenglonDelAviso, oc: RenglonOcDelAviso): string { return this.faltan(l.pending_before, oc); }
  textoCantidad(p: Extract<Pregunta, { tipo: 'cantidad' }>, entra: boolean): string {
    const uno = p.lineas.length === 1, quien = uno ? p.lineas[0].oc.name || descripcionLimpia(p.lineas[0].linea.description) : `${p.lineas.length} productos ${p.yaLlego ? 'cuya orden ya no espera más' : 'que traen de más'}`;
    return `${quien}: ${entra ? (uno ? 'se recibe todo' : 'se reciben completos') : (uno ? 'no entra' : 'no entran')}`;
  }
  /** Lo que resulta del número tecleado, para notar un dedazo antes de guardar. */
  loQueDa(l: RenglonDelAviso, e: Eligiendo): string {
    const f = this.factorDe(e);
    if (f == null) return e.factor.trim() ? 'Escribe solo el número, como 24.' : 'Revisa el empaque: el precio no alcanza para sugerirlo.';
    const u = unidadEnPalabras(e.oc.unit), n = l.invoiced_quantity * f;
    return `Son ${numero(n)} ${unidadEnPalabras(e.oc.unit, n)}. Cada ${u} sale en ${pesos(netoDe(l) / n)}; en tu orden, ${pesos(e.oc.price_before_tax)}, sin impuestos.`;
  }

  // ── Teclado, foco y salir ────────────────────────────────────────────────────────────────────

  /** Los números contestan la pregunta, menos cuando se escribe o hay una lista abierta. */
  tecla(e: KeyboardEvent): void {
    if (this.viendo() || !/^[1-9]$/.test(e.key) || e.ctrlKey || e.altKey || e.metaKey || e.repeat) return;
    const t = e.target as HTMLElement | null;
    if (t?.closest?.('input, textarea, select, p-select, .p-select-overlay, [contenteditable=true]')) return;
    const b = this.el.nativeElement.querySelectorAll<HTMLButtonElement>('button[data-op]')[Number(e.key) - 1];
    if (b) { e.preventDefault(); b.click(); }
  }
  /** El foco pasa a la pregunta nueva, para que el lector la diga y el teclado siga ahí. */
  enfocar(selector?: string): void {
    afterNextRender(() => {
      const x = selector ? this.el.nativeElement.querySelector<HTMLInputElement>(selector) : this.titulo()?.nativeElement;
      x?.focus();
      if (x instanceof HTMLInputElement) x.select();
    }, { injector: this.injector });
  }

  bajarXml(fa: FacturaDelAviso): void {
    const proveedor = this.propuesta()?.supplier_code;
    if (this.bajando() || !proveedor) return;
    this.bajando.set(true);
    this.errorXml.set(null);
    this.api.xml(fa.uuid, this.sucursal, proveedor).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob), a = document.createElement('a');
        a.href = url;
        a.download = `factura-${folioDeFactura(fa).replace(/[^0-9A-Za-z-]/g, '')}.xml`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        this.bajando.set(false);
      },
      error: (e) => { this.bajando.set(false); void errorLegible(e).then((x) => this.errorXml.set(motivoAviso(x, 'bajar la factura'))); },
    });
  }
  paramsTabla(): Record<string, string | null> {
    return { uuid: this.uuid, sucursal: this.sucursal, proveedor: this.propuesta()?.supplier_code ?? null, ...this.desde };
  }

  hasUnsavedChanges(): boolean { return !this.confirmado && this.hechas().length > 0; }
  alCerrarVentana(e: BeforeUnloadEvent): void { if (this.hasUnsavedChanges()) e.preventDefault(); }
}
